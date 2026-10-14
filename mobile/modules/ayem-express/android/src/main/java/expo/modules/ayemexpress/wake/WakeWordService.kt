package expo.modules.ayemexpress.wake

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import expo.modules.ayemexpress.ExpressLaunch
import expo.modules.ayemexpress.R
import java.io.File
import kotlin.math.max

/**
 * « Ok Ayem » : écoute du mot d'éveil en service au premier plan (notification
 * permanente, indicateur du micro allumé). La détection se fait sur le téléphone ;
 * aucun son ne sort tant que le mot n'est pas reconnu. Ensuite, la fenêtre Ayem
 * s'ouvre et reçoit la fin de phrase déjà entendue (« … envoie 5 000 à Maman »).
 *
 * Expérimental (lot 3) : activé seulement à la demande de la personne, après trois
 * prononciations enregistrées ; arrêt depuis la notification ou l'application.
 */
class WakeWordService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private var worker: Thread? = null
  @Volatile private var listening = false
  @Volatile private var paused = false
  private var model: WakeWordModel? = null

  private val handoffLock = Any()
  private var handoff: ArrayList<FloatArray>? = null
  private var handoffUntil = 0L
  private var cooldownUntil = 0L

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    instance = this
    channels(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      setEnabled(this, false)
      stopSelf()
      return START_NOT_STICKY
    }
    val loaded = WakeWordModel.load(modelFile(this))
    if (loaded == null || !loaded.ready || !hasMic(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        listeningNotification(),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0,
      )
    } catch (e: Exception) {
      // Démarrage refusé hors de l'application (Android 14) : on réessaiera à la prochaine ouverture.
      Log.w(TAG, "service au premier plan refusé : ${e.javaClass.simpleName}")
      stopSelf()
      return START_NOT_STICKY
    }
    model = loaded
    if (!paused) startLoop()
    return START_STICKY
  }

  override fun onDestroy() {
    stopLoop()
    instance = null
    super.onDestroy()
  }

  private fun startLoop() {
    if (listening) return
    listening = true
    worker = Thread({ loop() }, "ayem-wake").apply { start() }
  }

  private fun stopLoop() {
    listening = false
    worker?.join(600)
    worker = null
  }

  private fun pauseListening() {
    paused = true
    stopLoop()
  }

  private fun resumeListening() {
    paused = false
    synchronized(handoffLock) { handoff = null }
    if (model != null) startLoop()
  }

  /** Fin de phrase entendue après « Ok Ayem », remise à la fenêtre ; le micro est libéré. */
  private fun takeHandoff(): FloatArray? {
    val frames = synchronized(handoffLock) {
      val h = handoff
      handoff = null
      h
    }
    pauseListening()
    if (frames.isNullOrEmpty()) return null
    val out = FloatArray(frames.sumOf { it.size })
    var offset = 0
    for (f in frames) {
      System.arraycopy(f, 0, out, offset, f.size)
      offset += f.size
    }
    return out
  }

  @SuppressLint("MissingPermission")
  private fun loop() {
    val current = model ?: return
    val minBuffer = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val recorder = try {
      AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(minBuffer, RATE / 5))
    } catch (e: Exception) {
      listening = false
      return
    }
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder.release()
      listening = false
      return
    }
    val detector = WakeWordDetector(current)
    val buffer = ShortArray(FRAME)
    try {
      recorder.startRecording()
      while (listening) {
        val read = recorder.read(buffer, 0, FRAME)
        if (read <= 0) continue
        val frame = FloatArray(read) { buffer[it] / 32768f }
        val now = SystemClock.elapsedRealtime()
        if (collectHandoff(frame, now)) continue
        if (now < cooldownUntil) continue
        if (detector.push(frame)) {
          Log.i(TAG, "mot d'éveil reconnu (écart ${"%.2f".format(detector.lastScore)})")
          cooldownUntil = now + COOLDOWN_MS
          synchronized(handoffLock) {
            handoff = ArrayList()
            handoffUntil = now + HANDOFF_MS
          }
          main.post { openAyem() }
        }
      }
    } finally {
      runCatching { recorder.stop() }
      recorder.release()
    }
  }

  /** Vrai si la trame part vers la fenêtre Ayem (fin de phrase après le mot d'éveil). */
  private fun collectHandoff(frame: FloatArray, now: Long): Boolean = synchronized(handoffLock) {
    val h = handoff ?: return@synchronized false
    if (now < handoffUntil) {
      h.add(frame)
      true
    } else {
      // La fenêtre ne l'a pas réclamée : on reprend l'écoute du mot d'éveil.
      handoff = null
      false
    }
  }

  private fun openAyem() {
    val intent = ExpressLaunch.intent(this, "wakeword")
    // Ouverture depuis l'arrière-plan : permise avec l'autorisation « par-dessus les autres
    // applications ». Sans elle, une notification invite à toucher pour parler.
    if (Settings.canDrawOverlays(this)) {
      runCatching { startActivity(intent) }.onSuccess { return }
    }
    val heard = NotificationCompat.Builder(this, CHANNEL_HEARD)
      .setSmallIcon(R.drawable.ayem_mic)
      .setContentTitle(getString(R.string.ayem_label))
      .setContentText(getString(R.string.ayem_wake_heard))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setAutoCancel(true)
      .setTimeoutAfter(15_000)
      .setContentIntent(ExpressLaunch.pendingIntent(this, "wakeword", "talk", 30))
      .build()
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED ||
      Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
    ) {
      getSystemService(NotificationManager::class.java).notify(HEARD_ID, heard)
    }
  }

  private fun listeningNotification(): Notification {
    val stop = PendingIntent.getService(
      this,
      40,
      Intent(this, WakeWordService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    return NotificationCompat.Builder(this, CHANNEL_LISTENING)
      .setSmallIcon(R.drawable.ayem_mic)
      .setContentTitle(getString(R.string.ayem_wake_channel))
      .setContentText(getString(R.string.ayem_wake_notification))
      .setOngoing(true)
      .setSilent(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setContentIntent(ExpressLaunch.pendingIntent(this, "wakeword", "talk", 31))
      .addAction(0, getString(R.string.ayem_wake_stop), stop)
      .build()
  }

  companion object {
    private const val TAG = "AyemWake"
    const val RATE = 16000
    const val FRAME = 160
    private const val NOTIFICATION_ID = 7201
    private const val HEARD_ID = 7202
    private const val CHANNEL_LISTENING = "ayem_wake"
    private const val CHANNEL_HEARD = "ayem_wake_heard"
    private const val ACTION_STOP = "expo.modules.ayemexpress.WAKE_STOP"
    private const val PREFS = "ayem_wake"
    private const val COOLDOWN_MS = 4000L
    private const val HANDOFF_MS = 5000L

    @Volatile private var instance: WakeWordService? = null

    val running: Boolean get() = instance != null

    fun modelFile(context: Context): File = File(context.filesDir, "ayem/wakeword.bin")

    fun hasMic(context: Context): Boolean =
      ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    fun isEnabled(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", false)

    fun setEnabled(context: Context, enabled: Boolean) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", enabled).apply()
    }

    fun start(context: Context): Boolean {
      val model = WakeWordModel.load(modelFile(context))
      if (model == null || !model.ready || !hasMic(context)) return false
      setEnabled(context, true)
      return runCatching { ContextCompat.startForegroundService(context, Intent(context, WakeWordService::class.java)) }.isSuccess
    }

    fun stop(context: Context) {
      setEnabled(context, false)
      context.stopService(Intent(context, WakeWordService::class.java))
    }

    fun pause(context: Context) {
      instance?.pauseListening()
    }

    fun resume(context: Context) {
      instance?.resumeListening()
    }

    fun takeHandoff(): FloatArray? = instance?.takeHandoff()

    fun channels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_LISTENING, context.getString(R.string.ayem_wake_channel), NotificationManager.IMPORTANCE_LOW).apply {
          setShowBadge(false)
        },
      )
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_HEARD, context.getString(R.string.ayem_label), NotificationManager.IMPORTANCE_HIGH),
      )
    }
  }
}
