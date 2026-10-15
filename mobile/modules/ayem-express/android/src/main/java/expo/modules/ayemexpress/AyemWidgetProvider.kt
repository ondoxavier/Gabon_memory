package expo.modules.ayemexpress

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.widget.RemoteViews

/** Widget « Parler à Ayem » de l'écran d'accueil (et de l'écran verrouillé quand il l'accepte). */
class AyemWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) manager.updateAppWidget(id, views(context))
  }

  companion object {
    fun views(context: Context): RemoteViews =
      RemoteViews(context.packageName, R.layout.ayem_widget).apply {
        setOnClickPendingIntent(R.id.ayem_widget_root, ExpressLaunch.pendingIntent(context, "widget", "talk", 10))
        setOnClickPendingIntent(R.id.ayem_widget_mic, ExpressLaunch.pendingIntent(context, "widget", "talk", 11))
      }
  }
}
