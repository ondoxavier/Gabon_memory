package expo.modules.ayemexpress

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import expo.modules.ayemexpress.wake.WakeWordService
import java.lang.ref.WeakReference

/**
 * Fenêtre Ayem : activité transparente, dans sa propre tâche, au-dessus de l'écran
 * en cours (et de l'écran verrouillé : le déverrouillage n'est demandé qu'au moment
 * de confirmer une opération). Elle affiche le composant JavaScript « express », dans
 * le même moteur que l'application, donc avec la même session.
 */
class ExpressActivity : ReactActivity() {
  override fun getMainComponentName(): String = "express"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onCreate(savedInstanceState: Bundle?) {
    ExpressLaunch.remember(intent, notify = false)
    super.onCreate(null)
    current = WeakReference(this)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
    // Le mot d'éveil libère le micro tant que la fenêtre est ouverte (après le mot
    // d'éveil, la fenêtre récupère d'abord la fin de phrase déjà entendue).
    if (ExpressLaunch.current()?.get("trigger") != "wakeword") WakeWordService.pause(this)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    ExpressLaunch.remember(intent, notify = true)
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
    WakeWordService.resume(this)
  }

  /**
   * Retour : la fenêtre se ferme, sans passer par JavaScript. Le moteur est partagé avec
   * l'application : la navigation de l'application capterait sinon la touche retour.
   */
  @Suppress("OVERRIDE_DEPRECATION")
  override fun onBackPressed() {
    finishAndRemoveTask()
  }

  companion object {
    /** Fenêtre ouverte, que JavaScript peut fermer même quand l'application est au premier plan. */
    @Volatile var current: WeakReference<ExpressActivity>? = null
  }
}
