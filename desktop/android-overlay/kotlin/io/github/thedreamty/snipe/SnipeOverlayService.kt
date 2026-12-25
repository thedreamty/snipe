package io.github.thedreamty.snipe

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.PixelFormat
import android.graphics.SurfaceTexture
import android.graphics.Typeface
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.ArrayDeque
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random

class SnipeOverlayService : Service() {

    companion object {
        const val CHANNEL_ID = "snipe_overlay_channel"
        const val NOTIFICATION_ID = 4102

        const val PREFS_NAME = "snipe_overlay_prefs"
        const val KEY_CONFIG = "config_json"
        const val KEY_ENABLED = "service_enabled"

        const val ACTION_START = "io.github.thedreamty.snipe.ACTION_START"
        const val ACTION_UPDATE_CONFIG = "io.github.thedreamty.snipe.ACTION_UPDATE_CONFIG"
        const val ACTION_TEST_OVERLAY = "io.github.thedreamty.snipe.ACTION_TEST_OVERLAY"
        const val ACTION_SKIP = "io.github.thedreamty.snipe.ACTION_SKIP"
        const val ACTION_CLEAR = "io.github.thedreamty.snipe.ACTION_CLEAR"
        const val ACTION_STOP = "io.github.thedreamty.snipe.ACTION_STOP"

        const val EXTRA_CONFIG = "config_json"
        const val EXTRA_PAYLOAD = "payload_json"

        @Volatile
        var isRunning: Boolean = false
    }

    private data class ServiceConfig(
        val serverUrl: String = "",
        val token: String = "",
        val userId: String = "",
        val deviceId: String = "",
        val deviceName: String = "Android",
        val position: String = "top-right",
        val scale: Float = 1.0f,
        val opacity: Float = 1.0f,
        val volume: Float = 0.75f,
        val imageDurationMs: Long = 5000L,
        val cooldownSec: Int = 0,
        val maxQueue: Int = 10,
        val clickToClose: Boolean = false,
        val muted: Boolean = false
    )

    private data class OverlayItem(
        val mediaUrl: String,
        val mediaKind: String,
        val senderName: String,
        val title: String,
        val volume: Float,
        val imageDurationMs: Long,
        val isTest: Boolean = false
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    private lateinit var windowManager: WindowManager
    private var config = ServiceConfig()
    private var webSocket: WebSocket? = null
    private var activeWsUrl: String = ""
    private var reconnectAttempt = 0
    private var destroyed = false
    private var inForeground = false
    private var wsConnectedState = false

    private var globalMuted = false
    private var deviceMuted = false
    private var lastPlayedAt = 0L

    private val queue = ArrayDeque<OverlayItem>()
    private var isShowing = false
    private var overlayView: View? = null
    private var overlayLp: WindowManager.LayoutParams? = null
    private var randomFx: Float = 0.5f
    private var randomFy: Float = 0.5f
    private var currentCardW: Int = 0
    private var mediaPlayer: MediaPlayer? = null
    private var progressTick: Runnable? = null
    private var finishRunnable: Runnable? = null
    private var playGeneration = 0

    private val reconnectRunnable = Runnable { connectWebSocket() }

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        createNotificationChannel()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Intentionally keep the foreground service running when swiped away from Recents.
        super.onTaskRemoved(rootIntent)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action

        if (action == ACTION_STOP) {
            prefs().edit().putBoolean(KEY_ENABLED, false).apply()
            stopSelfCompletely()
            return START_NOT_STICKY
        }

        // Always promote to foreground immediately for every non-stop command (including null START_STICKY restarts).
        ensureForeground()

        when (action) {
            null -> {
                val p = prefs()
                val saved = p.getString(KEY_CONFIG, null)
                if (!p.getBoolean(KEY_ENABLED, false) || saved.isNullOrBlank() || !canDraw()) {
                    stopSelfCompletely()
                    return START_NOT_STICKY
                }
                applyConfigJson(saved, reconnect = true, persist = false)
                connectWebSocket()
            }
            ACTION_START -> {
                val raw = intent.getStringExtra(EXTRA_CONFIG) ?: prefs().getString(KEY_CONFIG, null)
                if (raw.isNullOrBlank() || !canDraw()) {
                    stopSelfCompletely()
                    return START_NOT_STICKY
                }
                applyConfigJson(raw, reconnect = true, persist = true)
                connectWebSocket()
            }
            ACTION_UPDATE_CONFIG -> {
                val raw = intent.getStringExtra(EXTRA_CONFIG)
                if (raw != null) {
                    applyConfigJson(raw, reconnect = false, persist = true)
                } else if (config.serverUrl.isBlank()) {
                    reloadConfigFromPrefs()
                }
                if (activeWsUrl.isEmpty() || webSocket == null) {
                    connectWebSocket()
                }
            }
            ACTION_TEST_OVERLAY -> {
                if (config.serverUrl.isBlank()) {
                    reloadConfigFromPrefs()
                }
                intent.getStringExtra(EXTRA_PAYLOAD)?.let { jsonStr ->
                    runCatching {
                        val obj = JSONObject(jsonStr)
                        enqueueOverlay(
                            OverlayItem(
                                mediaUrl = obj.optString("mediaUrl"),
                                mediaKind = obj.optString("mediaKind", "image"),
                                senderName = obj.optString("senderName", "SNIPE"),
                                title = obj.optString("title", "Overlay test"),
                                volume = obj.optDouble("volume", config.volume.toDouble()).toFloat().coerceIn(0f, 1f),
                                imageDurationMs = obj.optLong("imageDurationMs", config.imageDurationMs).coerceIn(2000L, 30000L),
                                isTest = true
                            )
                        )
                    }
                }
            }
            ACTION_SKIP -> {
                skipCurrent()
            }
            ACTION_CLEAR -> {
                clearAll()
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        destroyed = true
        isRunning = false
        inForeground = false
        mainHandler.removeCallbacksAndMessages(null)
        disconnectWebSocket()
        clearAll()
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun prefs() = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun reloadConfigFromPrefs() {
        val saved = prefs().getString(KEY_CONFIG, null)
        if (!saved.isNullOrBlank()) {
            applyConfigJson(saved, reconnect = false, persist = false)
        }
    }

    private fun stopSelfCompletely() {
        destroyed = true
        isRunning = false
        inForeground = false
        mainHandler.removeCallbacksAndMessages(null)
        disconnectWebSocket()
        clearAll()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "SNIPE Overlay",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                setShowBadge(false)
                enableLights(false)
                enableVibration(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(statusText: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this, 0, openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val skipIntent = Intent(this, SnipeOverlayService::class.java).apply { action = ACTION_SKIP }
        val skipPending = PendingIntent.getService(
            this, 1, skipIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, SnipeOverlayService::class.java).apply { action = ACTION_STOP }
        val stopPending = PendingIntent.getService(
            this, 2, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("SNIPE")
            .setContentText(statusText)
            .setSmallIcon(R.drawable.ic_stat_snipe)
            .setColor(Color.BLACK)
            .setContentIntent(openPending)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Skip", skipPending).build())
            .addAction(Notification.Action.Builder(null, "Stop", stopPending).build())
            .build()
    }

    private fun ensureForeground() {
        val text = if (wsConnectedState) "Online · Ready for memes" else "Connecting in background..."
        val notif = buildNotification(text)
        if (!inForeground) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notif)
            }
            inForeground = true
            isRunning = true
        }
    }

    private fun updateNotificationStatus() {
        if (!inForeground || destroyed) return
        val text = when {
            globalMuted || deviceMuted -> "Muted"
            wsConnectedState -> "Online · Ready for memes"
            else -> "Reconnecting..."
        }
        runCatching {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIFICATION_ID, buildNotification(text))
        }
    }

    private fun computeCardWidth(position: String, scale: Float): Int {
        val screenW = resources.displayMetrics.widthPixels
        val isEdgeCenter = position == "top-center" || position == "bottom-center"
        return if (isEdgeCenter) {
            (dp(310) * scale).toInt().coerceIn(dp(180), (screenW * 0.90f).toInt())
        } else {
            (dp(280) * scale).toInt().coerceIn(dp(165), (screenW * 0.84f).toInt())
        }
    }

    private fun applyPositionToLayoutParams(lp: WindowManager.LayoutParams, position: String, cardW: Int) {
        if (position == "random") {
            val screenW = resources.displayMetrics.widthPixels
            val screenH = resources.displayMetrics.heightPixels
            val minX = dp(8)
            val maxX = (screenW - cardW - dp(8)).coerceAtLeast(minX)
            val minY = dp(42)
            val estH = dp(240)
            val maxY = (screenH - estH - dp(40)).coerceAtLeast(minY)
            lp.gravity = Gravity.TOP or Gravity.START
            lp.x = minX + ((maxX - minX) * randomFx).toInt()
            lp.y = minY + ((maxY - minY) * randomFy).toInt()
            return
        }
        lp.gravity = when (position) {
            "top-left" -> Gravity.TOP or Gravity.START
            "top-center" -> Gravity.TOP or Gravity.CENTER_HORIZONTAL
            "bottom-left" -> Gravity.BOTTOM or Gravity.START
            "bottom-center" -> Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            "bottom-right" -> Gravity.BOTTOM or Gravity.END
            "center" -> Gravity.CENTER
            else -> Gravity.TOP or Gravity.END
        }
        lp.x = when (position) {
            "center", "top-center", "bottom-center" -> 0
            else -> dp(10)
        }
        lp.y = when (position) {
            "top-left", "top-center", "top-right" -> dp(42)
            "bottom-left", "bottom-center", "bottom-right" -> dp(32)
            else -> 0
        }
    }

    private fun buildLayoutParams(cardW: Int): WindowManager.LayoutParams {
        return WindowManager.LayoutParams(
            cardW,
            WindowManager.LayoutParams.WRAP_CONTENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            else
                @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                (if (!config.clickToClose) WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE else 0),
            PixelFormat.TRANSLUCENT
        ).apply {
            applyPositionToLayoutParams(this, config.position, cardW)
        }
    }

    private fun applyConfigJson(raw: String, reconnect: Boolean, persist: Boolean) {
        runCatching {
            val o = JSONObject(raw)
            val prevServer = config.serverUrl
            val prevToken = config.token
            val prevDeviceId = config.deviceId
            val prevPosition = config.position
            val next = ServiceConfig(
                serverUrl = o.optString("serverUrl", config.serverUrl).trimEnd('/'),
                token = o.optString("token", config.token),
                userId = o.optString("userId", config.userId),
                deviceId = o.optString("deviceId", config.deviceId),
                deviceName = o.optString("deviceName", config.deviceName).ifBlank { "Android" },
                position = o.optString("position", config.position),
                scale = o.optDouble("scale", config.scale.toDouble()).toFloat().coerceIn(0.5f, 1.5f),
                opacity = o.optDouble("opacity", config.opacity.toDouble()).toFloat().coerceIn(0.4f, 1.0f),
                volume = o.optDouble("volume", config.volume.toDouble()).toFloat().coerceIn(0f, 1f),
                imageDurationMs = o.optLong("imageDurationMs", config.imageDurationMs).coerceIn(2000L, 30000L),
                cooldownSec = o.optInt("cooldownSec", config.cooldownSec).coerceIn(0, 120),
                maxQueue = o.optInt("maxQueue", config.maxQueue).coerceIn(1, 50),
                clickToClose = o.optBoolean("clickToClose", config.clickToClose),
                muted = o.optBoolean("muted", config.muted)
            )
            config = next
            deviceMuted = next.muted

            if (persist && next.serverUrl.isNotBlank() && next.token.isNotBlank()) {
                prefs().edit()
                    .putString(KEY_CONFIG, raw)
                    .putBoolean(KEY_ENABLED, true)
                    .apply()
            }

            updateNotificationStatus()

            val connChanged = next.serverUrl != prevServer || next.token != prevToken || next.deviceId != prevDeviceId
            if (reconnect || connChanged) {
                disconnectWebSocket()
                connectWebSocket()
            }
            mediaPlayer?.let { mp ->
                runCatching { mp.setVolume(next.volume, next.volume) }
            }
            val v = overlayView
            val lp = overlayLp
            if (next.position == "random" && prevPosition != "random") {
                randomFx = Random.nextFloat()
                randomFy = Random.nextFloat()
            }
            if (v != null && lp != null) {
                val cw = if (currentCardW > 0) currentCardW else computeCardWidth(next.position, next.scale)
                mainHandler.post {
                    v.alpha = next.opacity
                    applyPositionToLayoutParams(lp, next.position, cw)
                    runCatching { windowManager.updateViewLayout(v, lp) }
                }
            }
        }
    }

    private fun buildWsUrl(): String {
        if (config.serverUrl.isBlank() || config.token.isBlank()) return ""
        val wsBase = config.serverUrl
            .replace(Regex("^http://", RegexOption.IGNORE_CASE), "ws://")
            .replace(Regex("^https://", RegexOption.IGNORE_CASE), "wss://")
        val encToken = Uri.encode(config.token)
        val encId = Uri.encode(config.deviceId)
        val encName = Uri.encode(config.deviceName)
        return "$wsBase/api/ws?token=$encToken&client=mobile&device_id=$encId&device_name=$encName&platform=android"
    }

    private fun disconnectWebSocket() {
        mainHandler.removeCallbacks(reconnectRunnable)
        webSocket?.close(1000, "reconnecting")
        webSocket = null
        activeWsUrl = ""
        wsConnectedState = false
    }

    private fun connectWebSocket() {
        if (destroyed) return
        val url = buildWsUrl()
        if (url.isBlank()) return
        if (webSocket != null && url == activeWsUrl) return

        disconnectWebSocket()
        activeWsUrl = url
        val req = Request.Builder().url(url).build()
        webSocket = httpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                reconnectAttempt = 0
                wsConnectedState = true
                updateNotificationStatus()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleWsMessage(text)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                wsConnectedState = false
                updateNotificationStatus()
                scheduleReconnect(webSocket)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                wsConnectedState = false
                updateNotificationStatus()
                scheduleReconnect(webSocket)
            }
        })
    }

    private fun scheduleReconnect(closedSocket: WebSocket) {
        if (destroyed) return
        if (webSocket === closedSocket) {
            webSocket = null
            activeWsUrl = ""
        }
        val delaySec = (2L shl reconnectAttempt.coerceAtMost(3)).coerceAtMost(15L)
        reconnectAttempt += 1
        mainHandler.removeCallbacks(reconnectRunnable)
        mainHandler.postDelayed(reconnectRunnable, delaySec * 1000L)
    }

    private fun handleWsMessage(raw: String) {
        runCatching {
            val obj = JSONObject(raw)
            when (obj.optString("event")) {
                "presence" -> {
                    val dndArr = obj.optJSONArray("dnd_user_ids")
                    if (dndArr != null && config.userId.isNotBlank()) {
                        var found = false
                        for (i in 0 until dndArr.length()) {
                            if (dndArr.optString(i) == config.userId) {
                                found = true
                                break
                            }
                        }
                        globalMuted = found
                        updateNotificationStatus()
                    }
                }
                "devices_updated" -> {
                    val arr = obj.optJSONArray("devices") ?: return
                    for (i in 0 until arr.length()) {
                        val d = arr.optJSONObject(i) ?: continue
                        if (d.optString("device_id") == config.deviceId) {
                            deviceMuted = d.optBoolean("muted", false)
                            updateNotificationStatus()
                            break
                        }
                    }
                }
                "snipe" -> {
                    val d = obj.optJSONObject("delivery") ?: return
                    val senderId = d.optString("sender_id")
                    val targetUserId = if (d.isNull("target_user_id")) "" else d.optString("target_user_id")
                    val isSelfTest = senderId.isNotBlank() && senderId == config.userId && targetUserId == config.userId

                    if (!isSelfTest) {
                        if (senderId == config.userId) return
                        if (globalMuted || deviceMuted) return
                        val now = System.currentTimeMillis()
                        if (config.cooldownSec > 0 && now - lastPlayedAt < config.cooldownSec * 1000L) return
                    }

                    lastPlayedAt = System.currentTimeMillis()
                    val rawUrl = d.optString("media_url")
                    val absUrl = if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
                        rawUrl
                    } else {
                        config.serverUrl + (if (rawUrl.startsWith("/")) "" else "/") + rawUrl
                    }
                    val item = OverlayItem(
                        mediaUrl = absUrl,
                        mediaKind = d.optString("media_kind", "image"),
                        senderName = d.optString("sender_name", "Friend"),
                        title = d.optString("meme_title", ""),
                        volume = minOf(config.volume, d.optDouble("volume", 1.0).toFloat()).coerceIn(0f, 1f),
                        imageDurationMs = config.imageDurationMs,
                        isTest = isSelfTest
                    )
                    mainHandler.post { enqueueOverlay(item) }
                }
            }
        }
    }

    private fun canDraw(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
    }

    private fun enqueueOverlay(item: OverlayItem) {
        if (!canDraw()) return
        if (queue.size >= config.maxQueue) return
        queue.addLast(item)
        if (!isShowing) {
            showNext()
        }
    }

    private fun skipCurrent() {
        mainHandler.post {
            cleanupCurrentOverlay()
            showNext()
        }
    }

    private fun clearAll() {
        queue.clear()
        cleanupCurrentOverlay()
    }

    private fun cleanupCurrentOverlay() {
        playGeneration += 1
        progressTick?.let { mainHandler.removeCallbacks(it) }
        progressTick = null
        finishRunnable?.let { mainHandler.removeCallbacks(it) }
        finishRunnable = null

        mediaPlayer?.let { mp ->
            runCatching {
                if (mp.isPlaying) mp.stop()
                mp.release()
            }
        }
        mediaPlayer = null

        overlayView?.let { v ->
            runCatching { windowManager.removeView(v) }
        }
        overlayView = null
        overlayLp = null
        currentCardW = 0
        isShowing = false
    }

    private fun showNext() {
        if (destroyed || !canDraw()) {
            cleanupCurrentOverlay()
            return
        }
        val item = queue.pollFirst() ?: run {
            isShowing = false
            return
        }
        isShowing = true
        val gen = ++playGeneration

        ioExecutor.execute {
            val file = downloadToCache(item.mediaUrl)
            mainHandler.post {
                if (gen != playGeneration || destroyed) return@post
                if (file == null) {
                    cleanupCurrentOverlay()
                    showNext()
                    return@post
                }
                renderOverlay(item, file, gen)
            }
        }
    }

    private fun downloadToCache(url: String): File? {
        return runCatching {
            val dir = File(cacheDir, "snipe_media")
            if (!dir.exists()) dir.mkdirs()
            val hash = MessageDigest.getInstance("SHA-256")
                .digest(url.toByteArray())
                .joinToString("") { "%02x".format(it) }
            val ext = url.substringBefore('?').substringAfterLast('.', "").lowercase()
                .takeIf { it.length in 2..5 } ?: "bin"
            val target = File(dir, "$hash.$ext")
            if (target.exists() && target.length() > 0) return target

            val req = Request.Builder().url(url).build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val body = resp.body ?: return null
                val tmp = File(dir, "$hash.tmp")
                tmp.outputStream().use { out -> body.byteStream().copyTo(out) }
                if (!tmp.renameTo(target)) {
                    tmp.copyTo(target, overwrite = true)
                    tmp.delete()
                }
            }
            target
        }.getOrNull()
    }

    private fun dp(v: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            v.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun renderOverlay(item: OverlayItem, file: File, gen: Int) {
        if (!canDraw()) {
            cleanupCurrentOverlay()
            return
        }

        val cardW = computeCardWidth(config.position, config.scale)
        currentCardW = cardW
        if (config.position == "random") {
            randomFx = Random.nextFloat()
            randomFy = Random.nextFloat()
        }

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            alpha = config.opacity
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#F20A0A0A"))
                cornerRadius = dp(14).toFloat()
                setStroke(dp(1), Color.parseColor("#33FFFFFF"))
            }
            clipToOutline = true
        }

        // Top sender bar
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(8), dp(12), dp(6))
        }
        val senderTv = TextView(this).apply {
            text = item.senderName
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        header.addView(senderTv)
        if (queue.isNotEmpty()) {
            val badge = TextView(this).apply {
                text = "+${queue.size}"
                setTextColor(Color.parseColor("#DDDDDD"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f)
                setPadding(dp(6), dp(2), dp(6), dp(2))
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#22FFFFFF"))
                    cornerRadius = dp(6).toFloat()
                }
            }
            header.addView(badge)
        }
        card.addView(header)

        val mediaContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                cardW,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setBackgroundColor(Color.BLACK)
        }
        card.addView(mediaContainer)

        val progressBarTrack = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3))
            setBackgroundColor(Color.parseColor("#262626"))
        }
        val progressFill = View(this).apply {
            layoutParams = FrameLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundColor(Color.WHITE)
        }
        progressBarTrack.addView(progressFill)
        card.addView(progressBarTrack)

        if (config.clickToClose) {
            card.setOnClickListener { skipCurrent() }
        }

        val lp = buildLayoutParams(cardW)
        overlayView = card
        overlayLp = lp
        runCatching { windowManager.addView(card, lp) }.onFailure {
            cleanupCurrentOverlay()
            return
        }

        fun updateProgress(fraction: Float) {
            val f = fraction.coerceIn(0f, 1f)
            val w = (cardW * f).toInt()
            progressFill.layoutParams = FrameLayout.LayoutParams(w, ViewGroup.LayoutParams.MATCH_PARENT)
        }

        when (item.mediaKind) {
            "image" -> {
                val iv = ImageView(this).apply {
                    adjustViewBounds = true
                    maxHeight = dp(280)
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    layoutParams = FrameLayout.LayoutParams(
                        cardW,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                }
                mediaContainer.addView(iv)
                val loaded = runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        val src = ImageDecoder.createSource(file)
                        val drawable = ImageDecoder.decodeDrawable(src)
                        iv.setImageDrawable(drawable)
                        if (drawable is AnimatedImageDrawable) drawable.start()
                    } else {
                        val bmp = BitmapFactory.decodeFile(file.absolutePath)
                        iv.setImageBitmap(bmp)
                    }
                    true
                }.getOrDefault(false)

                if (!loaded) {
                    skipCurrent()
                    return
                }

                val startAt = System.currentTimeMillis()
                val duration = item.imageDurationMs.coerceAtLeast(1500L)
                val ticker = object : Runnable {
                    override fun run() {
                        if (gen != playGeneration) return
                        val p = (System.currentTimeMillis() - startAt).toFloat() / duration.toFloat()
                        updateProgress(p)
                        if (p < 1f) mainHandler.postDelayed(this, 33L)
                    }
                }
                progressTick = ticker
                mainHandler.post(ticker)
                val stopper = Runnable { if (gen == playGeneration) skipCurrent() }
                finishRunnable = stopper
                mainHandler.postDelayed(stopper, duration)
            }
            "video" -> {
                val tv = TextureView(this)
                mediaContainer.addView(tv, FrameLayout.LayoutParams(cardW, (cardW * 9) / 16))
                tv.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
                    override fun onSurfaceTextureAvailable(surfaceTexture: SurfaceTexture, width: Int, height: Int) {
                        if (gen != playGeneration) return
                        val mp = MediaPlayer()
                        mediaPlayer = mp
                        runCatching {
                            mp.setAudioAttributes(
                                AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                                    .build()
                            )
                            mp.setSurface(Surface(surfaceTexture))
                            mp.setDataSource(file.absolutePath)
                            mp.setVolume(item.volume, item.volume)
                            mp.setOnVideoSizeChangedListener { _, vw, vh ->
                                if (vw > 0 && vh > 0 && gen == playGeneration) {
                                    val targetH = ((cardW.toFloat() * vh.toFloat()) / vw.toFloat())
                                        .toInt()
                                        .coerceIn(dp(110), dp(300))
                                    tv.layoutParams = FrameLayout.LayoutParams(cardW, targetH)
                                }
                            }
                            mp.setOnPreparedListener { player ->
                                if (gen != playGeneration) {
                                    player.release()
                                    return@setOnPreparedListener
                                }
                                player.start()
                                val total = player.duration.coerceAtLeast(1)
                                val ticker = object : Runnable {
                                    override fun run() {
                                        if (gen != playGeneration) return
                                        runCatching {
                                            updateProgress(player.currentPosition.toFloat() / total.toFloat())
                                        }
                                        mainHandler.postDelayed(this, 60L)
                                    }
                                }
                                progressTick = ticker
                                mainHandler.post(ticker)
                            }
                            mp.setOnCompletionListener { if (gen == playGeneration) skipCurrent() }
                            mp.setOnErrorListener { _, _, _ ->
                                if (gen == playGeneration) skipCurrent()
                                true
                            }
                            mp.prepareAsync()
                        }.onFailure {
                            skipCurrent()
                        }
                    }

                    override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {}
                    override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean = true
                    override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}
                }
                val safety = Runnable { if (gen == playGeneration) skipCurrent() }
                finishRunnable = safety
                mainHandler.postDelayed(safety, 90_000L)
            }
            else -> {
                val audioRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(dp(14), dp(14), dp(14), dp(14))
                }
                val titleTv = TextView(this).apply {
                    text = item.title.ifBlank { "Audio" }
                    setTextColor(Color.parseColor("#E5E5E5"))
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    maxLines = 2
                    ellipsize = TextUtils.TruncateAt.END
                }
                audioRow.addView(titleTv)
                mediaContainer.addView(audioRow)

                val mp = MediaPlayer()
                mediaPlayer = mp
                runCatching {
                    mp.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    mp.setDataSource(file.absolutePath)
                    mp.setVolume(item.volume, item.volume)
                    mp.setOnPreparedListener { player ->
                        if (gen != playGeneration) {
                            player.release()
                            return@setOnPreparedListener
                        }
                        player.start()
                        val total = player.duration.coerceAtLeast(1)
                        val ticker = object : Runnable {
                            override fun run() {
                                if (gen != playGeneration) return
                                runCatching {
                                    updateProgress(player.currentPosition.toFloat() / total.toFloat())
                                }
                                mainHandler.postDelayed(this, 60L)
                            }
                        }
                        progressTick = ticker
                        mainHandler.post(ticker)
                    }
                    mp.setOnCompletionListener { if (gen == playGeneration) skipCurrent() }
                    mp.setOnErrorListener { _, _, _ ->
                        if (gen == playGeneration) skipCurrent()
                        true
                    }
                    mp.prepareAsync()
                }.onFailure {
                    skipCurrent()
                }
                val safety = Runnable { if (gen == playGeneration) skipCurrent() }
                finishRunnable = safety
                mainHandler.postDelayed(safety, 90_000L)
            }
        }
    }
}
