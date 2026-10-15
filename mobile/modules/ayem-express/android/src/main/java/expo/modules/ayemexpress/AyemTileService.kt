package expo.modules.ayemexpress

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Tuile « Ayem » des réglages rapides : un glissement depuis le haut, une touche, Ayem écoute. */
class AyemTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    qsTile?.apply {
      state = Tile.STATE_INACTIVE
      label = getString(R.string.ayem_label)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) subtitle = getString(R.string.ayem_tile_subtitle)
      updateTile()
    }
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  override fun onClick() {
    super.onClick()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      startActivityAndCollapse(ExpressLaunch.pendingIntent(this, "tile", "talk", 1))
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(ExpressLaunch.intent(this, "tile"))
    }
  }
}
