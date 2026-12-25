package io.github.thedreamty.snipe

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings

class SnipeBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }
        runCatching {
            val prefs = context.getSharedPreferences(SnipeOverlayService.PREFS_NAME, Context.MODE_PRIVATE)
            if (!prefs.getBoolean(SnipeOverlayService.KEY_ENABLED, false)) return
            val savedConfig = prefs.getString(SnipeOverlayService.KEY_CONFIG, null)
            if (savedConfig.isNullOrBlank()) return
            val canDraw = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
            if (!canDraw) return

            val serviceIntent = Intent(context, SnipeOverlayService::class.java).apply {
                this.action = SnipeOverlayService.ACTION_START
                putExtra(SnipeOverlayService.EXTRA_CONFIG, savedConfig)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
        }
    }
}
