package expo.modules.ayemexpress

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * Ouverture de la fenêtre Ayem et ce qui l'a déclenchée. L'activité est ouverte au
 * système (appui long, commande vocale du casque) : seules des valeurs connues passent
 * à JavaScript, jamais de texte libre qui parlerait à la place de la personne.
 */
object ExpressLaunch {
  const val ACTION_OPEN = "expo.modules.ayemexpress.OPEN"
  private const val EXTRA_TRIGGER = "ayem.trigger"
  private const val EXTRA_INTENT = "ayem.intent"
  private val TRIGGERS = setOf("tile", "widget", "shortcut", "assist", "keyguard", "wakeword", "app")
  private val INTENTS = setOf("talk", "send", "withdraw", "balance")

  @Volatile private var last: Bundle? = null

  /** Module JavaScript à prévenir d'un nouveau déclenchement, fenêtre déjà ouverte. */
  @Volatile var listener: ((Bundle) -> Unit)? = null

  fun intent(context: Context, trigger: String, intent: String = "talk"): Intent =
    Intent(context, ExpressActivity::class.java)
      .setAction(ACTION_OPEN)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(EXTRA_TRIGGER, trigger)
      .putExtra(EXTRA_INTENT, intent)

  fun pendingIntent(context: Context, trigger: String, intent: String, requestCode: Int): PendingIntent =
    PendingIntent.getActivity(
      context,
      requestCode,
      intent(context, trigger, intent),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  fun remember(intent: Intent?, notify: Boolean) {
    val trigger = intent?.getStringExtra(EXTRA_TRIGGER)?.takeIf { it in TRIGGERS }
      ?: when (intent?.action) {
        Intent.ACTION_ASSIST, Intent.ACTION_VOICE_COMMAND -> "assist"
        else -> "unknown"
      }
    val what = intent?.getStringExtra(EXTRA_INTENT)?.takeIf { it in INTENTS } ?: "talk"
    val bundle = Bundle().apply {
      putString("trigger", trigger)
      putString("intent", what)
    }
    last = bundle
    if (notify) listener?.invoke(bundle)
  }

  fun current(): Map<String, String?>? = last?.let { mapOf("trigger" to it.getString("trigger"), "intent" to it.getString("intent")) }
}
