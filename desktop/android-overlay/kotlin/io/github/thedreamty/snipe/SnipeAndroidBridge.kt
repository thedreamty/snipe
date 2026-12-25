package io.github.thedreamty.snipe

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class SnipeAndroidBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    private val updateBusy = AtomicBoolean(false)
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .build()

    @JavascriptInterface
    fun canDrawOverlays(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(activity)
    }

    @JavascriptInterface
    fun requestOverlayPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(activity)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${activity.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
        }
    }

    @JavascriptInterface
    fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4101)
            }
        }
    }

    @JavascriptInterface
    fun isIgnoringBatteryOptimizations(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(activity.packageName)
    }

    @SuppressLint("BatteryLife")
    @JavascriptInterface
    fun requestIgnoreBatteryOptimizations() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (pm.isIgnoringBatteryOptimizations(activity.packageName)) return
        val direct = Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:${activity.packageName}")
        ).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { activity.startActivity(direct) }.onFailure {
            runCatching {
                activity.startActivity(
                    Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
            }
        }
    }

    @JavascriptInterface
    fun canRequestPackageInstalls(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            activity.packageManager.canRequestPackageInstalls()
    }

    @JavascriptInterface
    fun requestInstallPackagesPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !activity.packageManager.canRequestPackageInstalls()
        ) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${activity.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { activity.startActivity(intent) }
        }
    }

    @JavascriptInterface
    fun isServiceRunning(): Boolean {
        return SnipeOverlayService.isRunning
    }

    @JavascriptInterface
    fun startService(configJson: String) {
        if (!canDrawOverlays()) return
        val intent = Intent(activity, SnipeOverlayService::class.java).apply {
            action = SnipeOverlayService.ACTION_START
            putExtra(SnipeOverlayService.EXTRA_CONFIG, configJson)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.startForegroundService(intent)
        } else {
            activity.startService(intent)
        }
    }

    @JavascriptInterface
    fun updateConfig(configJson: String) {
        if (!canDrawOverlays()) return
        if (SnipeOverlayService.isRunning) {
            val intent = Intent(activity, SnipeOverlayService::class.java).apply {
                action = SnipeOverlayService.ACTION_UPDATE_CONFIG
                putExtra(SnipeOverlayService.EXTRA_CONFIG, configJson)
            }
            activity.startService(intent)
        } else {
            startService(configJson)
        }
    }

    @JavascriptInterface
    fun showTestOverlay(payloadJson: String) {
        if (!canDrawOverlays()) return
        val intent = Intent(activity, SnipeOverlayService::class.java).apply {
            action = SnipeOverlayService.ACTION_TEST_OVERLAY
            putExtra(SnipeOverlayService.EXTRA_PAYLOAD, payloadJson)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.startForegroundService(intent)
        } else {
            activity.startService(intent)
        }
    }

    @JavascriptInterface
    fun skipOverlay() {
        if (!SnipeOverlayService.isRunning) return
        val intent = Intent(activity, SnipeOverlayService::class.java).apply {
            action = SnipeOverlayService.ACTION_SKIP
        }
        activity.startService(intent)
    }

    @JavascriptInterface
    fun clearQueue() {
        if (!SnipeOverlayService.isRunning) return
        val intent = Intent(activity, SnipeOverlayService::class.java).apply {
            action = SnipeOverlayService.ACTION_CLEAR
        }
        activity.startService(intent)
    }

    @JavascriptInterface
    fun stopService() {
        val intent = Intent(activity, SnipeOverlayService::class.java).apply {
            action = SnipeOverlayService.ACTION_STOP
        }
        if (SnipeOverlayService.isRunning) {
            runCatching { activity.startService(intent) }
        } else {
            runCatching { activity.stopService(intent) }
        }
    }

    private fun isAllowedUpdateUrl(url: String): Boolean {
        return url.startsWith("https://github.com/") ||
            url.startsWith("https://objects.githubusercontent.com/") ||
            url.startsWith("https://release-assets.githubusercontent.com/") ||
            url.startsWith("https://github-releases.githubusercontent.com/")
    }

    private fun emitJsEvent(eventName: String, detailJson: String) {
        val script = "window.dispatchEvent(new CustomEvent(${JSONObject.quote(eventName)}, { detail: $detailJson }));"
        activity.runOnUiThread {
            runCatching { webView.evaluateJavascript(script, null) }
        }
    }

    private fun emitUpdateProgress(stage: String, downloaded: Long, total: Long?) {
        val obj = JSONObject().apply {
            put("stage", stage)
            put("downloaded", downloaded)
            if (total != null && total > 0L) {
                put("total", total)
                put("percent", ((downloaded * 100L) / total).coerceIn(0L, 100L).toInt())
            } else {
                put("total", JSONObject.NULL)
                put("percent", JSONObject.NULL)
            }
        }
        emitJsEvent("snipe:android-update-progress", obj.toString())
    }

    private fun emitUpdateDone(error: String?) {
        val obj = JSONObject().apply {
            put("ok", error == null)
            put("error", error ?: JSONObject.NULL)
        }
        emitJsEvent("snipe:android-update-done", obj.toString())
    }

    @JavascriptInterface
    fun downloadAndInstallUpdate(downloadUrl: String) {
        if (!isAllowedUpdateUrl(downloadUrl)) {
            emitUpdateDone("Refusing to download update from untrusted host")
            return
        }
        if (!updateBusy.compareAndSet(false, true)) return

        Thread {
            val maxBytes = 150L * 1024L * 1024L
            val tmpFile = File(activity.cacheDir, "snipe-update.apk.tmp")
            val apkFile = File(activity.cacheDir, "snipe-update.apk")
            try {
                emitUpdateProgress("connecting", 0L, null)
                val req = Request.Builder()
                    .url(downloadUrl)
                    .header("User-Agent", "snipe-android")
                    .build()

                httpClient.newCall(req).execute().use { resp ->
                    if (!isAllowedUpdateUrl(resp.request.url.toString())) {
                        throw IllegalStateException("Update redirect pointed to an untrusted host")
                    }
                    if (!resp.isSuccessful) {
                        throw IllegalStateException("Download failed with HTTP ${resp.code}")
                    }
                    val body = resp.body ?: throw IllegalStateException("Empty response body")
                    val total = body.contentLength().takeIf { it > 0L }
                    if (total != null && total > maxBytes) {
                        throw IllegalStateException("Update APK exceeds maximum allowed size")
                    }

                    emitUpdateProgress("downloading", 0L, total)
                    var downloaded = 0L
                    var lastEmitMs = System.currentTimeMillis()
                    var lastPct = -1

                    tmpFile.delete()
                    FileOutputStream(tmpFile).use { out ->
                        val buf = ByteArray(16 * 1024)
                        val input = body.byteStream()
                        while (true) {
                            val read = input.read(buf)
                            if (read <= 0) break
                            downloaded += read.toLong()
                            if (downloaded > maxBytes) {
                                throw IllegalStateException("Update APK exceeds maximum allowed size")
                            }
                            out.write(buf, 0, read)
                            val now = System.currentTimeMillis()
                            val pct = if (total != null && total > 0L) {
                                ((downloaded * 100L) / total).coerceIn(0L, 100L).toInt()
                            } else {
                                -1
                            }
                            if (now - lastEmitMs >= 80L || pct != lastPct) {
                                emitUpdateProgress("downloading", downloaded, total)
                                lastEmitMs = now
                                lastPct = pct
                            }
                        }
                        out.fd.sync()
                    }

                    val finalTotal = total ?: downloaded
                    emitUpdateProgress("downloading", downloaded, finalTotal)
                    emitUpdateProgress("verifying", downloaded, finalTotal)

                    if (downloaded < 100L) {
                        throw IllegalStateException("Downloaded APK is too small or corrupted")
                    }
                    val header = ByteArray(4)
                    tmpFile.inputStream().use { ins ->
                        if (ins.read(header) != 4 ||
                            header[0] != 0x50.toByte() ||
                            header[1] != 0x4B.toByte() ||
                            header[2] != 0x03.toByte() ||
                            header[3] != 0x04.toByte()
                        ) {
                            throw IllegalStateException("Downloaded file is not a valid APK")
                        }
                    }

                    emitUpdateProgress("preparing", downloaded, finalTotal)
                    apkFile.delete()
                    if (!tmpFile.renameTo(apkFile)) {
                        tmpFile.copyTo(apkFile, overwrite = true)
                        tmpFile.delete()
                    }

                    val uri = FileProvider.getUriForFile(
                        activity,
                        "${activity.packageName}.fileprovider",
                        apkFile
                    )

                    emitUpdateProgress("restarting", downloaded, finalTotal)
                    activity.runOnUiThread {
                        val installIntent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(uri, "application/vnd.android.package-archive")
                            addFlags(
                                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                                    Intent.FLAG_ACTIVITY_NEW_TASK
                            )
                        }
                        try {
                            activity.startActivity(installIntent)
                            emitUpdateDone(null)
                        } catch (err: Throwable) {
                            emitUpdateDone(err.message ?: "Failed to open APK installer")
                        }
                    }
                }
            } catch (e: Throwable) {
                tmpFile.delete()
                emitUpdateDone(e.message ?: "Failed to download APK")
            } finally {
                updateBusy.set(false)
            }
        }.start()
    }
}
