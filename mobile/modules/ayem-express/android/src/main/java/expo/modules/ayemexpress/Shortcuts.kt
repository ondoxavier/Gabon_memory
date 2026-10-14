package expo.modules.ayemexpress

import android.content.Context
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/** Raccourcis de l'icône (appui long sur Moov Assist) : chacun ouvre la fenêtre Ayem. */
object Shortcuts {
  private data class Entry(val id: String, val intent: String, val short: Int, val long: Int, val icon: Int)

  private val ENTRIES = listOf(
    Entry("ayem_talk", "talk", R.string.ayem_shortcut_talk, R.string.ayem_shortcut_talk, R.drawable.ayem_shortcut_talk),
    Entry("ayem_send", "send", R.string.ayem_shortcut_send, R.string.ayem_shortcut_send_long, R.drawable.ayem_shortcut_send),
    Entry("ayem_withdraw", "withdraw", R.string.ayem_shortcut_withdraw, R.string.ayem_shortcut_withdraw_long, R.drawable.ayem_shortcut_withdraw),
    Entry("ayem_balance", "balance", R.string.ayem_shortcut_balance, R.string.ayem_shortcut_balance, R.drawable.ayem_shortcut_balance),
  )

  fun install(context: Context) {
    val shortcuts = ENTRIES.mapIndexed { rank, e ->
      ShortcutInfoCompat.Builder(context, e.id)
        .setShortLabel(context.getString(e.short))
        .setLongLabel(context.getString(e.long))
        .setIcon(IconCompat.createWithResource(context, e.icon))
        .setIntent(ExpressLaunch.intent(context, "shortcut", e.intent))
        .setRank(rank)
        .build()
    }
    runCatching { ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts) }
  }
}
