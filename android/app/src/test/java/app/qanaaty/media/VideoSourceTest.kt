package app.qanaaty.media

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class VideoSourceTest {
    private val now = 1_800_000_000_000L
    private val valid = JSONObject(
        """{"url":"https://rr1---sn.googlevideo.com/videoplayback?expire=1800003600","height":360,"ext":"mp4","vcodec":"avc1.64001e","acodec":"mp4a.40.2","http_headers":{"User-Agent":"Qanaaty Android"}}""",
    )

    @Test
    fun acceptsCombinedH264AacStreamAndReportsItsActualQuality() {
        val source = VideoSource.parseResolved("dQw4w9WgXcQ", 720, valid, now)

        assertEquals("https://rr1---sn.googlevideo.com/videoplayback?expire=1800003600", source.uri)
        assertEquals(360, source.height)
        assertEquals("video/mp4", source.mimeType)
        assertEquals("Qanaaty Android", source.headers["User-Agent"])
        assertEquals(1_800_003_600_000L, source.expiresAtMillis)
    }

    @Test
    fun qualityZeroMeansAutomaticAndHigherQualityCannotExceedTheSelectedMaximum() {
        assertEquals(360, VideoSource.parseResolved("dQw4w9WgXcQ", 0, valid, now).height)
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 360, JSONObject(valid.toString().replace("360", "480")), now)
        }
    }

    @Test
    fun rejectsSeparateAudioOnlyAndNonMp4Streams() {
        val noAudio = JSONObject(valid.toString()).put("acodec", "none")
        val separateVideo = JSONObject(valid.toString()).put("ext", "webm")

        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 720, noAudio, now)
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 720, separateVideo, now)
        }
    }

    @Test
    fun rejectsExpiredUrlsAndUntrustedOrMalformedHosts() {
        val expired = JSONObject(valid.toString().replace("1800003600", "1799999999"))
        val insecure = JSONObject(valid.toString()).put("url", valid.optString("url").replace("https://", "http://"))
        val untrusted = JSONObject(valid.toString()).put("url", valid.optString("url").replace("rr1---sn.googlevideo.com", "googlevideo.com.example.org"))
        val nonstandardPort = JSONObject(valid.toString()).put("url", valid.optString("url").replace("googlevideo.com/videoplayback", "googlevideo.com:444/videoplayback"))

        for ((name, value) in listOf(
            "expired" to expired,
            "insecure" to insecure,
            "untrusted" to untrusted,
            "port" to nonstandardPort,
        )) {
            try {
                VideoSource.parseResolved("dQw4w9WgXcQ", 720, value, now)
                throw AssertionError("Accepted $name source")
            } catch (_: IllegalArgumentException) {
                // Expected.
            }
        }
    }

    @Test
    fun rejectsInvalidVideoIdsQualityAndExpiredBoundary() {
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("bad", 720, valid, now)
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 1081, valid, now)
        }
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 720, valid, 1_800_003_600_000L)
        }
    }

    @Test
    fun filtersUnexpectedHeadersAndRejectsHeaderInjection() {
        val extra = JSONObject(valid.toString()).put(
            "http_headers",
            JSONObject().put("User-Agent", "Qanaaty").put("Cookie", "secret=1"),
        )
        assertEquals(mapOf("User-Agent" to "Qanaaty"), VideoSource.parseResolved("dQw4w9WgXcQ", 720, extra, now).headers)

        val injected = JSONObject(valid.toString()).put(
            "http_headers",
            JSONObject().put("Referer", "https://youtube.com\r\nAuthorization: secret"),
        )
        assertThrows(IllegalArgumentException::class.java) {
            VideoSource.parseResolved("dQw4w9WgXcQ", 720, injected, now)
        }
    }
}
