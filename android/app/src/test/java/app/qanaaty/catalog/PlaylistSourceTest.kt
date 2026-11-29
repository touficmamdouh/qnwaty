package app.qanaaty.catalog

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class PlaylistSourceTest {
    @Test
    fun canonicalizesPublicAndUnlistedPlaylistLinksWithoutKeepingTrackingParameters() {
        assertEquals(
            "https://www.youtube.com/playlist?list=PLRPUpQa70I6A",
            PlaylistSource.canonicalPlaylistUrl("https://www.youtube.com/playlist?list=PLRPUpQa70I6A&si=tracking"),
        )
        assertEquals(
            "https://www.youtube.com/playlist?list=PLRPUpQa70I6A",
            PlaylistSource.canonicalPlaylistUrl("https://m.youtube.com/watch?v=M7lc1UVf-VE&list=PLRPUpQa70I6A"),
        )
    }

    @Test
    fun keepsSourceOrderAndSkipsUnavailableShortAndMalformedEntries() {
        val entries = JSONArray()
            .put(video("M7lc1UVf-VE", "First"))
            .put(JSONObject().put("id", "deleted"))
            .put(JSONObject().put("id", "s0000000001").put("kind", "short").put("duration", 20))
            .put(video("dQw4w9WgXcQ", "Second"))
            .put(JSONObject().put("id", "BaW_jenozKc").put("availability", "private"))
            .put(video("aqz-KE-bpKQ", "Third"))
            .put(video("M7lc1UVf-VE", "Duplicate"))

        val result = PlaylistSource.parseCatalog(catalog("Saved videos", entries))

        assertEquals("Saved videos", result.title)
        assertEquals(listOf("M7lc1UVf-VE", "dQw4w9WgXcQ", "aqz-KE-bpKQ"), result.videos.map { it.id })
        assertEquals(3, result.skippedCount)
    }

    @Test
    fun shortUrlClassificationDoesNotInferShortsFromDurationAndUnknownMetadataSurvives() {
        val entries = JSONArray()
            .put(JSONObject().put("id", "M7lc1UVf-VE").put("title", "Brief regular video").put("duration", 25))
            .put(JSONObject().put("id", "dQw4w9WgXcQ").put("url", "/shorts/dQw4w9WgXcQ"))

        val result = PlaylistSource.parseCatalog(catalog("Short and regular", entries))

        assertEquals(listOf("M7lc1UVf-VE"), result.videos.map { it.id })
        assertEquals(25, result.videos.single().duration)
        assertEquals("unknown", result.videos.single().datePrecision)
        assertEquals(1, result.skippedCount)
    }

    @Test
    fun rejectsUnsupportedPrivateAndOversizedPlaylistSources() {
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.canonicalPlaylistUrl("http://youtube.com/playlist?list=PLRPUpQa70I6A")
        }
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.canonicalPlaylistUrl("https://example.com/playlist?list=PLRPUpQa70I6A")
        }
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.parseCatalog(catalog("Private list", JSONArray()).put("availability", "private"))
        }

        val oversized = JSONArray()
        repeat(10_001) { oversized.put(JSONObject()) }
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.parseCatalog(catalog("Too large", oversized))
        }
    }

    @Test
    fun rejectsMalformedCatalogsBeforeSavingAnything() {
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.parseCatalog(JSONObject().put("title", "No entries"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            PlaylistSource.parseCatalog(catalog(" ", JSONArray()))
        }
    }

    private fun catalog(title: String, entries: JSONArray) =
        JSONObject().put("title", title).put("entries", entries)

    private fun video(id: String, title: String) = JSONObject()
        .put("id", id)
        .put("title", title)
        .put("channel_id", "UC1234567890123456789012")
        .put("channel", "Channel")
        .put("timestamp", 1764000000)
}
