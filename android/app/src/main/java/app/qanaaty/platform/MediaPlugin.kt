package app.qanaaty.platform

import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.graphics.Rect
import android.os.Build
import android.util.Rational
import app.qanaaty.media.AndroidJavascriptRuntime
import app.qanaaty.media.PlaybackCommandSink
import app.qanaaty.media.PlaybackController
import app.qanaaty.media.PlaybackEventBus
import app.qanaaty.media.PlaybackEventListener
import app.qanaaty.media.PlaybackRequest
import app.qanaaty.media.PlaybackPresentation
import app.qanaaty.media.PlaybackService
import app.qanaaty.media.PlaybackServiceRegistry
import app.qanaaty.media.PlaybackSnapshot
import app.qanaaty.media.PlayerPresentation
import app.qanaaty.media.PlayerSurfaceBounds
import app.qanaaty.media.PlayerViewHost
import app.qanaaty.media.ResolvedSource
import app.qanaaty.media.VideoSource
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "QanaatyMedia")
class MediaPlugin : Plugin(), PlaybackEventListener {
    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var playerViewHost: PlayerViewHost? = null
    @Volatile private var latestBounds = PlayerSurfaceBounds(0.0, 0.0, 0.0, 0.0, false)

    override fun load() {
        activePlugin = this
        PlaybackEventBus.addListener(this)
    }

    private fun dispatch(call: PluginCall, operation: () -> JSObject) {
        executor.execute {
            try {
                call.resolve(operation())
            } catch (error: Throwable) {
                call.reject(error.message ?: "Could not control Android playback.")
            }
        }
    }

    @PluginMethod
    fun playVideo(call: PluginCall) = dispatch(call) {
        val id = call.getString("id") ?: throw IllegalArgumentException("Invalid video ID.")
        val title = call.getString("title") ?: throw IllegalArgumentException("Invalid video title.")
        val quality = call.getInt("quality", 0) ?: 0
        val sourceJson = call.getObject("source") ?: throw IllegalArgumentException("Invalid video source.")
        val source = parseSource(id, quality, sourceJson)
        val startSeconds = call.getDouble("startPosition", 0.0) ?: 0.0
        val speed = call.getFloat("speed", 1f) ?: 1f
        require(startSeconds.isFinite() && startSeconds >= 0 && startSeconds <= 604_800) {
            "Invalid playback position."
        }
        val request = PlaybackRequest(
            videoId = id,
            title = title,
            source = source,
            startPositionMs = (startSeconds * 1000).toLong(),
            speed = speed,
            maxHeight = if (source.offline) source.height else quality,
            playWhenReady = call.getBoolean("playWhenReady", true) == true,
        )
        val service = PlaybackServiceRegistry.getOrStart(context)
        PlaybackController(service).play(request)
        ensurePlayerView(service)
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun pause(call: PluginCall) = dispatch(call) {
        PlaybackServiceRegistry.current()?.pause()
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun seekTo(call: PluginCall) = dispatch(call) {
        val position = call.getDouble("position") ?: throw IllegalArgumentException("Invalid seek position.")
        require(position.isFinite() && position >= 0 && position <= 604_800) { "Invalid seek position." }
        PlaybackServiceRegistry.current()?.seekTo((position * 1000).toLong())
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun setSpeed(call: PluginCall) = dispatch(call) {
        val speed = call.getFloat("speed") ?: throw IllegalArgumentException("Invalid playback speed.")
        PlaybackController(PlaybackServiceRegistry.current() ?: throw IllegalStateException("No video is playing."))
            .setSpeed(speed)
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun setPresentation(call: PluginCall) = dispatch(call) {
        val mode = when (call.getString("mode")) {
            "expanded" -> PlayerPresentation.EXPANDED
            "mini" -> PlayerPresentation.MINI
            "hidden" -> PlayerPresentation.HIDDEN
            else -> throw IllegalArgumentException("Invalid player presentation.")
        }
        PlaybackPresentation.current = mode
        PlaybackServiceRegistry.current()?.setPresentation(mode)
        playerViewHost?.updateBounds(latestBounds.copy(
            visible = latestBounds.visible && mode != PlayerPresentation.HIDDEN,
        ))
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun setPlayerBounds(call: PluginCall) = dispatch(call) {
        val left = call.getDouble("left") ?: 0.0
        val top = call.getDouble("top") ?: 0.0
        val width = call.getDouble("width") ?: 0.0
        val height = call.getDouble("height") ?: 0.0
        require(listOf(left, top, width, height).all { it.isFinite() && kotlin.math.abs(it) <= 100_000 }) {
            "Invalid player bounds."
        }
        val visible = call.getBoolean("visible", false) == true
        val bounds = PlayerSurfaceBounds(left, top, width, height, visible)
        latestBounds = bounds
        playerViewHost?.updateBounds(bounds.copy(
            visible = bounds.visible && PlaybackPresentation.current != PlayerPresentation.HIDDEN,
        ))
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun getPlaybackState(call: PluginCall) = dispatch(call) {
        playbackState(PlaybackServiceRegistry.current()?.currentSnapshot() ?: PlaybackSnapshot())
    }

    @PluginMethod
    fun attachPlayerView(call: PluginCall) = dispatch(call) {
        val service = PlaybackServiceRegistry.current()
            ?: return@dispatch JSObject().put("attached", false)
        ensurePlayerView(service)
        JSObject().put("attached", true)
    }

    @PluginMethod
    fun stop(call: PluginCall) = dispatch(call) {
        PlaybackServiceRegistry.current()?.stop()
        playerViewHost?.setVisible(false)
        JSObject().put("ok", true)
    }

    @PluginMethod
    fun enterPictureInPicture(call: PluginCall) = dispatch(call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            !context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
        ) return@dispatch JSObject().put("entered", false)

        val entered = onUiThread {
            val view = playerViewHost?.playerView() ?: return@onUiThread false
            val bounds = Rect()
            view.getGlobalVisibleRect(bounds)
            if (bounds.width() <= 0 || bounds.height() <= 0) return@onUiThread false
            val params = PictureInPictureParams.Builder()
                .setAspectRatio(Rational(16, 9))
                .setSourceRectHint(bounds)
                .build()
            activity.setPictureInPictureParams(params)
            activity.enterPictureInPictureMode(params)
        }
        JSObject().put("entered", entered)
    }

    @PluginMethod
    fun supportsPictureInPicture(call: PluginCall) = dispatch(call) {
        val supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
        JSObject().put("supported", supported)
    }

    override fun onPlaybackSnapshot(snapshot: PlaybackSnapshot) {
        notifyListeners("playbackState", playbackState(snapshot))
    }

    private fun parseSource(id: String, quality: Int, source: JSONObject): ResolvedSource {
        if (source.optBoolean("offline", false)) {
            val local = app.qanaaty.library.LibraryRepository(context).use { repository ->
                repository.completedDownload(id)
            }
                ?: throw IllegalStateException("The downloaded video file is missing.")
            val downloadsDir = java.io.File(context.applicationContext.filesDir, "downloads").canonicalFile
            val localFile = local.file.canonicalFile
            require(localFile.parentFile == downloadsDir && localFile.isFile) {
                "The downloaded video file is outside app storage."
            }
            return ResolvedSource(localFile.toURI().toString(), local.quality, "video/mp4", emptyMap(), null, offline = true)
        }
        val headers = source.optJSONObject("headers") ?: JSONObject()
        val data = JSONObject()
            .put("url", source.optString("src"))
            .put("height", source.opt("height"))
            .put("ext", source.optString("ext"))
            .put("vcodec", source.optString("vcodec"))
            .put("acodec", source.optString("acodec"))
            .put("mode", source.optString("mode"))
            .put("http_headers", headers)
        source.optString("audioSrc").takeIf { it.isNotBlank() }?.let { data.put("audio_url", it) }
        source.optString("audioExt").takeIf { it.isNotBlank() }?.let { data.put("audio_ext", it) }
        source.optString("audioVcodec").takeIf { it.isNotBlank() }?.let { data.put("audio_vcodec", it) }
        source.optString("audioAcodec").takeIf { it.isNotBlank() }?.let { data.put("audio_acodec", it) }
        source.optJSONObject("audioHeaders")?.let { data.put("audio_http_headers", it) }
        return VideoSource.parsePlaybackResolved(id, quality, data)
    }

    private fun ensurePlayerView(service: PlaybackService) {
        val latch = CountDownLatch(1)
        activity.runOnUiThread {
            try {
                val host = playerViewHost ?: PlayerViewHost(activity, bridge.webView, service.currentPlayer())
                    .also { playerViewHost = it }
                service.setPresentation(PlaybackPresentation.current)
                if (activity.isInPictureInPictureMode) host.setPictureInPictureMode(true)
                else host.updateBounds(latestBounds.copy(
                    visible = latestBounds.visible && PlaybackPresentation.current != PlayerPresentation.HIDDEN,
                ))
            } finally {
                latch.countDown()
            }
        }
        if (!latch.await(5, TimeUnit.SECONDS)) throw IllegalStateException("The Android player view did not attach.")
    }

    private fun onUiThread(operation: () -> Boolean): Boolean {
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return operation()
        val latch = CountDownLatch(1)
        var result = false
        activity.runOnUiThread {
            try {
                result = operation()
            } finally {
                latch.countDown()
            }
        }
        if (!latch.await(5, TimeUnit.SECONDS)) return false
        return result
    }

    private fun playbackState(snapshot: PlaybackSnapshot): JSObject = JSObject()
        .put("id", snapshot.videoId ?: JSONObject.NULL)
        .put("title", snapshot.title ?: JSONObject.NULL)
        .put("position", snapshot.positionMs / 1000.0)
        .put("duration", snapshot.durationMs / 1000.0)
        .put("bufferedPosition", snapshot.bufferedPositionMs / 1000.0)
        .put("isPlaying", snapshot.isPlaying)
        .put("playbackState", snapshot.playbackState)
        .put("height", snapshot.actualHeight ?: JSONObject.NULL)
        .put("quality", snapshot.quality)
        .put("speed", snapshot.speed)
        .put("offline", snapshot.offline)
        .put("error", snapshot.error ?: JSONObject.NULL)

    override fun handleOnDestroy() {
        PlaybackEventBus.removeListener(this)
        playerViewHost?.destroy()
        playerViewHost = null
        if (activePlugin === this) activePlugin = null
        executor.shutdown()
        super.handleOnDestroy()
    }

    fun setPictureInPictureMode(inPictureInPicture: Boolean) {
        playerViewHost?.setPictureInPictureMode(inPictureInPicture)
    }

    companion object {
        @Volatile private var activePlugin: MediaPlugin? = null

        @JvmStatic fun onHostPictureInPictureChanged(inPictureInPicture: Boolean) {
            activePlugin?.setPictureInPictureMode(inPictureInPicture)
        }
    }
}
