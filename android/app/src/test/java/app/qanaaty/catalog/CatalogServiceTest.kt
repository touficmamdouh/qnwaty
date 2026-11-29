package app.qanaaty.catalog

import android.content.Context
import app.qanaaty.library.ChannelRecord
import app.qanaaty.library.LibraryDatabase
import app.qanaaty.library.LibraryRepository
import app.qanaaty.library.VideoRecord
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class CatalogServiceTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private lateinit var repository: LibraryRepository

    @Before
    fun setUp() {
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
        repository = LibraryRepository(context)
    }

    @After
    fun tearDown() = repository.close()

    @Test
    fun refreshStoresTwentyRegularVideosAndNeverStoresSourceIdentifiedShorts() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(ChannelRecord(channelId, "Old title", 100), emptyList())
        val entries = JSONArray()
        repeat(22) { index ->
            entries.put(
                JSONObject()
                    .put("id", videoId(index))
                    .put("title", "Video $index")
                    .put("timestamp", 1764000000L + index),
            )
        }
        entries.put(1, JSONObject().put("id", "s0000000001").put("kind", "short").put("duration", 10))
        val service = service { _, _, _, _ -> catalog(channelId, "Updated title", entries) }

        val result = service.refreshChannels(JSONArray().put(channelId), force = true)
        val state = result.getJSONObject("state")
        val videos = state.getJSONArray("videos")

        assertEquals(20, videos.length())
        assertEquals("Updated title", state.getJSONArray("channels").getJSONObject(0).getString("title"))
        assertEquals(2000L, state.getJSONArray("channels").getJSONObject(0).getLong("lastFetched"))
        for (index in 0 until videos.length()) assertTrue(videos.getJSONObject(index).getString("kind") != "short")
    }

    @Test
    fun failedRefreshReturnsWarningWithoutChangingExistingVideosOrLastFetched() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(ChannelRecord(channelId, "Saved title", 100), listOf(video("M7lc1UVf-VE", channelId)))
        val service = service { _, _, _, _ -> throw IllegalStateException("network down") }

        val result = service.refreshChannels(JSONArray().put(channelId), force = true)
        val state = result.getJSONObject("state")

        assertEquals(1, result.getJSONArray("warnings").length())
        assertEquals("Saved title", state.getJSONArray("channels").getJSONObject(0).getString("title"))
        assertEquals(100L, state.getJSONArray("channels").getJSONObject(0).getLong("lastFetched"))
        assertEquals("M7lc1UVf-VE", state.getJSONArray("videos").getJSONObject(0).getString("id"))
    }

    @Test
    fun unfollowedChannelsCannotBeRefreshed() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(ChannelRecord(channelId, "Channel", 100), listOf(video("M7lc1UVf-VE", channelId)))
        repository.mutateLibrary(JSONObject().put("type", "channel.unfollow").put("id", channelId))
        val service = service { _, _, _, _ -> error("extractor should not run") }

        assertThrows(IllegalArgumentException::class.java) {
            service.refreshChannels(JSONArray().put(channelId), force = true)
        }
    }

    @Test
    fun importsAYouTubePlaylistAsAnOrderedLocalSnapshot() {
        val entries = JSONArray()
            .put(JSONObject().put("id", "dQw4w9WgXcQ").put("title", "First"))
            .put(JSONObject().put("id", "s0000000001").put("kind", "short"))
            .put(JSONObject().put("id", "M7lc1UVf-VE").put("title", "Second"))
        val service = service { url, mode, start, end ->
            assertEquals("https://www.youtube.com/playlist?list=PLRPUpQa70I6A", url)
            assertEquals("playlist", mode)
            assertEquals(1, start)
            assertEquals(PlaylistSource.FETCH_LIMIT, end)
            JSONObject().put("title", "Imported list").put("entries", entries)
        }

        val result = service.importYouTubePlaylist("https://youtube.com/playlist?list=PLRPUpQa70I6A&si=ignored")

        assertEquals("Imported list", result.getString("title"))
        assertEquals(2, result.getInt("importedCount"))
        assertEquals(1, result.getInt("skippedCount"))
        val playlistId = result.getString("playlistId")
        val entryOrder = result.getJSONObject("state").getJSONArray("entries")
        assertEquals("dQw4w9WgXcQ", entryOrder.getJSONObject(0).getString("videoId"))
        assertEquals("M7lc1UVf-VE", entryOrder.getJSONObject(1).getString("videoId"))
        assertEquals(playlistId, entryOrder.getJSONObject(0).getString("playlistId"))
    }

    private fun service(block: (String, String, Int, Int) -> JSONObject) = CatalogService(
        repository,
        object : CatalogExtractor {
            override fun extract(url: String, mode: String, start: Int, end: Int) = block(url, mode, start, end)
        },
    ) { 2000L }

    private fun catalog(channelId: String, title: String, entries: JSONArray) =
        JSONObject().put("channel_id", channelId).put("title", title).put("entries", entries)

    private fun video(id: String, channelId: String) = VideoRecord(
        id = id,
        title = "Saved video",
        channelId = channelId,
        channelTitle = "Saved title",
        publishedAt = "2026-01-01T00:00:00Z",
        addedAt = "2026-01-01T00:00:00Z",
    )

    private fun videoId(index: Int) = "v${index.toString().padStart(10, '0')}"
}
