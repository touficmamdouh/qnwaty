package app.qanaaty.catalog

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ChannelSourceTest {
    private val channelId = "UC1234567890123456789012"

    @Test
    fun mapsRegularVideosAndExcludesShortsIdentifiedBySourceMetadata() {
        val page = ChannelSource.parseCatalog(
            JSONObject(
                """{"channel_id":"$channelId","title":"Channel","entries":[
                    {"id":"M7lc1UVf-VE","title":"A short","kind":"short","duration":35},
                    {"id":"dQw4w9WgXcQ","title":"A regular video","duration":35,"timestamp":1764000000}
                ]}""",
            ),
        )

        assertEquals(channelId, page.channel.id)
        assertEquals("Channel", page.channel.title)
        assertEquals(listOf("dQw4w9WgXcQ"), page.videos.map { it.id })
        assertEquals("video", page.videos.single().kind)
        assertEquals(35, page.videos.single().duration)
    }

    @Test
    fun retainsItemsWhenDurationOrDateIsUnknown() {
        val page = ChannelSource.parseCatalog(
            JSONObject(
                """{"channel_id":"$channelId","title":"Channel","entries":[{"id":"M7lc1UVf-VE","title":"Unknown metadata"}]}""",
            ),
        )

        assertEquals(1, page.videos.size)
        assertNull(page.videos.single().duration)
        assertEquals("unknown", page.videos.single().datePrecision)
        assertEquals("1970-01-01T00:00:00.000Z", page.videos.single().publishedAt)
    }

    @Test
    fun ignoresUnavailableAndMalformedItemsAndKeepsFirstDuplicate() {
        val page = ChannelSource.parseCatalog(
            JSONObject(
                """{"channel_id":"$channelId","title":"Channel","entries":[
                    {"id":"M7lc1UVf-VE","title":"First"},
                    {"id":"M7lc1UVf-VE","title":"Duplicate"},
                    {"id":"deleted","title":"Removed"},
                    {"id":"dQw4w9WgXcQ","title":"Private","availability":"private"}
                ]}""",
            ),
        )

        assertEquals(listOf("M7lc1UVf-VE"), page.videos.map { it.id })
        assertEquals("First", page.videos.single().title)
    }

    @Test
    fun limitsPageToTwentyNonShortVideosAndReturnsContinuationOffset() {
        val entries = (0 until 25).joinToString(",") { index ->
            val id = "v${index.toString().padStart(10, '0')}"
            """{"id":"$id","title":"Video $index"}"""
        }
        val page = ChannelSource.parseCatalog(
            JSONObject(
                """{"channel_id":"$channelId","title":"Channel","playlist_count":140,"entries":[$entries]}""",
            ),
        )

        assertEquals(20, page.videos.size)
        assertEquals("v0000000000", page.videos.first().id)
        assertEquals("v0000000019", page.videos.last().id)
        assertEquals("100", page.nextPage)
    }

    @Test
    fun buildsSafeVideosUrlsFromChannelIdsHandlesAndYoutubeLinks() {
        assertEquals(
            "https://www.youtube.com/channel/$channelId/videos",
            ChannelSource.urlForInput(channelId),
        )
        assertEquals(
            "https://www.youtube.com/@example/videos",
            ChannelSource.urlForInput("@example"),
        )
        assertEquals(
            "https://www.youtube.com/channel/$channelId/videos",
            ChannelSource.urlForInput("https://youtube.com/channel/$channelId"),
        )
        assertThrows(IllegalArgumentException::class.java) {
            ChannelSource.urlForInput("http://youtube.com/@example")
        }
        assertThrows(IllegalArgumentException::class.java) {
            ChannelSource.urlForInput("https://example.com/@example")
        }
    }

    @Test
    fun rejectsMalformedOrMismatchedChannelCatalogs() {
        assertThrows(IllegalArgumentException::class.java) {
            ChannelSource.parseCatalog(JSONObject("""{"channel_id":"UCwrong","entries":[]}"""))
        }
        assertThrows(IllegalArgumentException::class.java) {
            ChannelSource.parseCatalog(JSONObject("""{"channel_id":"$channelId","entries":null}"""))
        }
    }
}
