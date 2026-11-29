package app.qanaaty.media

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class PlaybackControllerTest {
    private val sink = FakeSink()
    private val controller = PlaybackController(sink)
    private val request = PlaybackRequest(
        videoId = "dQw4w9WgXcQ",
        title = "Video",
        source = ResolvedSource(
            "https://rr1---sn.googlevideo.com/videoplayback?expire=1800003600",
            360,
            "video/mp4",
            mapOf("User-Agent" to "Qanaaty"),
            1_800_003_600_000L,
        ),
        startPositionMs = 5_000,
        speed = 1.25f,
    )

    @Test
    fun playsAndForwardsSessionCommandsToTheSingleTransport() {
        controller.play(request)
        controller.seekTo(12_000)
        controller.setSpeed(1.5f)
        controller.pause()
        controller.setPresentation(PlayerPresentation.MINI)

        assertEquals(
            listOf("play:dQw4w9WgXcQ:5000", "seek:12000", "speed:1.5", "pause", "presentation:MINI"),
            sink.calls,
        )
    }

    @Test
    fun rejectsInvalidMediaAndCommandsBeforeTheyReachThePlayer() {
        assertThrows(IllegalArgumentException::class.java) {
            controller.play(request.copy(videoId = "bad"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            controller.play(request.copy(title = " "))
        }
        assertThrows(IllegalArgumentException::class.java) {
            controller.play(request.copy(startPositionMs = -1))
        }
        assertThrows(IllegalArgumentException::class.java) { controller.seekTo(-1) }
        assertThrows(IllegalArgumentException::class.java) { controller.setSpeed(0f) }

        assertEquals(emptyList<String>(), sink.calls)
    }

    private class FakeSink : PlaybackCommandSink {
        val calls = mutableListOf<String>()
        override fun play(request: PlaybackRequest) { calls += "play:${request.videoId}:${request.startPositionMs}" }
        override fun pause() { calls += "pause" }
        override fun seekTo(positionMs: Long) { calls += "seek:$positionMs" }
        override fun setSpeed(speed: Float) { calls += "speed:$speed" }
        override fun setPresentation(presentation: PlayerPresentation) { calls += "presentation:$presentation" }
        override fun stop() { calls += "stop" }
    }
}
