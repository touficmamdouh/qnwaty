package app.qanaaty.media

import java.util.concurrent.CopyOnWriteArraySet

enum class PlayerPresentation { EXPANDED, MINI, HIDDEN }

data class PlaybackRequest(
    val videoId: String,
    val title: String,
    val source: ResolvedSource,
    val startPositionMs: Long = 0,
    val speed: Float = 1f,
    val maxHeight: Int = 0,
    val playWhenReady: Boolean = true,
)

data class PlaybackSnapshot(
    val videoId: String? = null,
    val title: String? = null,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val bufferedPositionMs: Long = 0,
    val isPlaying: Boolean = false,
    val playbackState: Int = 1,
    val actualHeight: Int? = null,
    val quality: Int = 0,
    val speed: Float = 1f,
    val offline: Boolean = false,
    val error: String? = null,
)

interface PlaybackCommandSink {
    fun play(request: PlaybackRequest)
    fun pause()
    fun seekTo(positionMs: Long)
    fun setSpeed(speed: Float)
    fun setPresentation(presentation: PlayerPresentation)
    fun stop()
}

class PlaybackController(private val sink: PlaybackCommandSink) {
    fun play(request: PlaybackRequest) {
        require(VIDEO_ID.matches(request.videoId)) { "Invalid video ID." }
        require(request.title.isNotBlank() && request.title.length <= MAX_TITLE_LENGTH) { "Invalid video title." }
        require(request.startPositionMs >= 0) { "Invalid playback position." }
        require(request.maxHeight in QUALITIES) { "Invalid playback quality." }
        require(request.speed.isFinite() && request.speed in MIN_SPEED..MAX_SPEED) { "Invalid playback speed." }
        require(request.source.height > 0 && (request.maxHeight == 0 || request.source.height <= request.maxHeight)) {
            "The video source exceeds the selected quality."
        }
        sink.play(request)
    }

    fun pause() = sink.pause()

    fun seekTo(positionMs: Long) {
        require(positionMs >= 0) { "Invalid playback position." }
        sink.seekTo(positionMs)
    }

    fun setSpeed(speed: Float) {
        require(speed.isFinite() && speed in MIN_SPEED..MAX_SPEED) { "Invalid playback speed." }
        sink.setSpeed(speed)
    }

    fun setPresentation(presentation: PlayerPresentation) = sink.setPresentation(presentation)

    fun stop() = sink.stop()

    companion object {
        const val MIN_SPEED = 0.5f
        const val MAX_SPEED = 2f
        const val MAX_TITLE_LENGTH = 500
        val QUALITIES = setOf(0, 360, 480, 720, 1080)
        private val VIDEO_ID = Regex("^[A-Za-z0-9_-]{11}$")
    }
}

fun interface PlaybackEventListener {
    fun onPlaybackSnapshot(snapshot: PlaybackSnapshot)
}

object PlaybackEventBus {
    private val listeners = CopyOnWriteArraySet<PlaybackEventListener>()

    fun addListener(listener: PlaybackEventListener) {
        listeners.add(listener)
    }

    fun removeListener(listener: PlaybackEventListener) {
        listeners.remove(listener)
    }

    fun publish(snapshot: PlaybackSnapshot) {
        listeners.forEach { listener -> listener.onPlaybackSnapshot(snapshot) }
    }
}
