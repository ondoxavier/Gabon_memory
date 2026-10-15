package expo.modules.ayemexpress

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.StatusBarManager
import android.app.role.RoleManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.ayemexpress.wake.Mfcc
import expo.modules.ayemexpress.wake.WakeWordDetector
import expo.modules.ayemexpress.wake.WakeWordModel
import expo.modules.ayemexpress.wake.WakeWordService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max

/**
 * Pont JavaScript de la fenêtre Ayem (voir `modules/ayem-express/index.ts`) :
 * lancement, déverrouillage, tuile, widget, rôle d'assistant du téléphone, mot d'éveil.
 */
class AyemExpressModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AyemExpress")
    Events("onLaunch")

    OnCreate {
      ExpressLaunch.listener = { bundle -> sendEvent("onLaunch", bundle) }
      appContext.reactContext?.let { ctx ->
        Shortcuts.install(ctx)
        // Mot d'éveil choisi par la personne : il reprend à l'ouverture de l'application.
        if (WakeWordService.isEnabled(ctx) && !WakeWordService.running) WakeWordService.start(ctx)
      }
    }

    OnDestroy {
      ExpressLaunch.listener = null
    }

    Function("getLaunch") { ExpressLaunch.current() }

    Function("isLocked") {
      context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked ?: false
    }

    AsyncFunction("requestUnlock") { promise: Promise ->
      val activity = appContext.currentActivity
      val keyguard = context.getSystemService(KeyguardManager::class.java)
      when {
        keyguard == null || !keyguard.isKeyguardLocked -> promise.resolve(true)
        activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O -> promise.resolve(false)
        else -> keyguard.requestDismissKeyguard(
          activity,
          object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = promise.resolve(true)
            override fun onDismissCancelled() = promise.resolve(false)
            override fun onDismissError() = promise.resolve(false)
          },
        )
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("close") {
      ExpressActivity.current?.get()?.finishAndRemoveTask()
    }.runOnQueue(Queues.MAIN)

    Function("openApp") { path: String? ->
      val ctx = context
      val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return@Function
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (!path.isNullOrBlank()) {
        launch.action = Intent.ACTION_VIEW
        launch.data = Uri.parse("moovassist://${path.trimStart('/')}")
      }
      ctx.startActivity(launch)
    }

    Function("openExpress") { intent: String ->
      context.startActivity(ExpressLaunch.intent(context, "app", intent))
    }

    Function("isDefaultAssistant") {
      val ctx = context
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ctx.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) ?: false
      } else {
        Settings.Secure.getString(ctx.contentResolver, "assistant")?.contains(ctx.packageName) ?: false
      }
    }

    Function("openAssistantSettings") {
      val ctx = context
      val intents = listOf(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS), Intent(Settings.ACTION_VOICE_INPUT_SETTINGS), Intent(Settings.ACTION_SETTINGS))
      for (intent in intents) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (runCatching { ctx.startActivity(intent) }.isSuccess) break
      }
    }

    Function("canRequestTile") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU }

    AsyncFunction("requestAddTile") { promise: Promise ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        promise.resolve("unsupported")
        return@AsyncFunction
      }
      val ctx = context
      val manager = ctx.getSystemService(StatusBarManager::class.java)
      if (manager == null) {
        promise.resolve("unsupported")
        return@AsyncFunction
      }
      manager.requestAddTileService(
        ComponentName(ctx, AyemTileService::class.java),
        ctx.getString(R.string.ayem_label),
        Icon.createWithResource(ctx, R.drawable.ayem_mic),
        ContextCompat.getMainExecutor(ctx),
      ) { result ->
        promise.resolve(
          when (result) {
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "already"
            StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "refused"
            else -> "unsupported"
          },
        )
      }
    }.runOnQueue(Queues.MAIN)

    Function("canPinWidget") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported
    }

    AsyncFunction("requestPinWidget") { promise: Promise ->
      val ctx = context
      val manager = AppWidgetManager.getInstance(ctx)
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !manager.isRequestPinAppWidgetSupported) {
        promise.resolve(false)
      } else {
        promise.resolve(manager.requestPinAppWidget(ComponentName(ctx, AyemWidgetProvider::class.java), null, null))
      }
    }.runOnQueue(Queues.MAIN)

    // ——— Mot d'éveil « Ok Ayem » (lot 3, expérimental) ———

    Function("wakeWordStatus") {
      val ctx = context
      mapOf(
        "running" to WakeWordService.running,
        "samples" to (WakeWordModel.load(WakeWordService.modelFile(ctx))?.templates?.size ?: 0),
        "canShowFromBackground" to Settings.canDrawOverlays(ctx),
      )
    }

    AsyncFunction("enrollWakeWord") {
      val ctx = context
      if (!WakeWordService.hasMic(ctx)) return@AsyncFunction mapOf("ok" to false, "samples" to 0, "reason" to "micro")
      WakeWordService.pause(ctx)
      try {
        val file = WakeWordService.modelFile(ctx)
        val model = WakeWordModel.load(file) ?: WakeWordModel()
        val audio = record(ctx, ENROLL_SECONDS)
          ?: return@AsyncFunction mapOf("ok" to false, "samples" to model.templates.size, "reason" to "micro")
        val (segment, reason) = WakeWordDetector.enrollmentSegment(audio)
        if (segment == null) return@AsyncFunction mapOf("ok" to false, "samples" to model.templates.size, "reason" to reason)
        model.add(Mfcc().features(segment))
        model.save(file)
        mapOf("ok" to true, "samples" to model.templates.size)
      } finally {
        WakeWordService.resume(ctx)
      }
    }

    Function("resetWakeWord") {
      val ctx = context
      WakeWordService.stop(ctx)
      WakeWordService.modelFile(ctx).delete()
    }

    AsyncFunction("startWakeWord") { WakeWordService.start(context) }

    Function("stopWakeWord") { WakeWordService.stop(context) }

    Function("openOverlaySettings") {
      val ctx = context
      ctx.startActivity(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
      )
    }

    /** Fin de phrase entendue après « Ok Ayem » (PCM 16 bits, 16 kHz, base64), une seule fois. */
    Function("takeWakeAudio") {
      val audio = WakeWordService.takeHandoff() ?: return@Function null
      val bytes = ByteBuffer.allocate(audio.size * 2).order(ByteOrder.LITTLE_ENDIAN)
      for (s in audio) bytes.putShort((s.coerceIn(-1f, 1f) * 32767).toInt().toShort())
      Base64.encodeToString(bytes.array(), Base64.NO_WRAP)
    }
  }

  @SuppressLint("MissingPermission")
  private fun record(ctx: Context, seconds: Float): FloatArray? {
    if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) return null
    val rate = WakeWordService.RATE
    val minBuffer = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val recorder = runCatching {
      AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(minBuffer, rate / 5))
    }.getOrNull() ?: return null
    if (recorder.state != AudioRecord.STATE_INITIALIZED) {
      recorder.release()
      return null
    }
    val total = (rate * seconds).toInt()
    val samples = ShortArray(total)
    var read = 0
    try {
      recorder.startRecording()
      while (read < total) {
        val n = recorder.read(samples, read, minOf(WakeWordService.FRAME * 10, total - read))
        if (n <= 0) break
        read += n
      }
    } finally {
      runCatching { recorder.stop() }
      recorder.release()
    }
    return FloatArray(read) { samples[it] / 32768f }
  }

  companion object {
    private const val ENROLL_SECONDS = 2.5f
  }
}
