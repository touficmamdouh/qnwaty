package app.qanaaty.library

import android.content.Context
import org.json.JSONObject
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class LibraryRepositoryTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private lateinit var repository: LibraryRepository

    @Before
    fun setUp() {
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
        repository = LibraryRepository(context)
    }

    @After
    fun tearDown() {
        repository.close()
    }

    @Test
    fun savesAndUpdatesChannelsAndVideosWithoutErasingUserFlags() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Original channel", 100),
            listOf(video("M7lc1UVf-VE", "First", channelId)),
        )
        repository.mutateLibrary(command("type" to "video.flags", "id" to "M7lc1UVf-VE", "watched" to true, "watchLater" to true))
        repository.saveChannel(
            ChannelRecord(channelId, "Updated channel", 200),
            listOf(video("M7lc1UVf-VE", "Updated title", channelId, duration = 180)),
        )
        repository.saveVideo(video("dQw4w9WgXcQ", "Standalone", null))

        val state = repository.loadLibrary().getJSONObject("state")
        assertEquals("Updated channel", state.getJSONArray("channels").getJSONObject(0).getString("title"))
        val saved = find(state.getJSONArray("videos"), "M7lc1UVf-VE")
        assertEquals("Updated title", saved.getString("title"))
        assertTrue(saved.getBoolean("watched"))
        assertTrue(saved.getBoolean("watchLater"))
        assertEquals(180, saved.getInt("duration"))
        assertEquals(2, state.getJSONArray("videos").length())
    }

    @Test
    fun addingACatalogChannelMarksItFollowedAndRestoresPreviouslyDeletedRows() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Old title", 100),
            listOf(video("M7lc1UVf-VE", "Old video", channelId)),
        )
        repository.mutateLibrary(command("type" to "channel.trash", "id" to channelId))

        val result = repository.addCatalogChannel(
            ChannelRecord(channelId, "New title", 200),
            listOf(video("M7lc1UVf-VE", "Updated video", channelId)),
        )
        val state = result.getJSONObject("state")
        assertEquals("followed", result.getJSONObject("management").getJSONObject("channels").getString(channelId))
        assertEquals("New title", state.getJSONArray("channels").getJSONObject(0).getString("title"))
        assertEquals("Updated video", state.getJSONArray("videos").getJSONObject(0).getString("title"))
        assertEquals(0, result.getJSONObject("management").getJSONObject("trash").getJSONArray("channels").length())
    }

    @Test
    fun explicitlyAddingAPurgedChannelRemovesTheOldLifecycleTombstone() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Old title", 100),
            listOf(video("M7lc1UVf-VE", "Old video", channelId)),
        )
        repository.mutateLibrary(command("type" to "channel.trash", "id" to channelId))
        repository.mutateLibrary(command("type" to "trash.purge", "kind" to "channel", "ids" to listOf(channelId)))

        val result = repository.addCatalogChannel(
            ChannelRecord(channelId, "Re-added", 300),
            listOf(video("M7lc1UVf-VE", "New video", channelId)),
        )

        assertEquals(1, result.getJSONObject("state").getJSONArray("channels").length())
        assertEquals("followed", result.getJSONObject("management").getJSONObject("channels").getString(channelId))
        assertEquals(1, result.getJSONObject("state").getJSONArray("videos").length())
    }

    @Test
    fun addingAChannelDoesNotRestoreAVideoTheUserDeletedSeparately() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Channel", 100),
            listOf(video("M7lc1UVf-VE", "Video", channelId)),
        )
        repository.mutateLibrary(command("type" to "video.trash", "ids" to listOf("M7lc1UVf-VE")))
        repository.mutateLibrary(command("type" to "channel.trash", "id" to channelId))

        val result = repository.addCatalogChannel(
            ChannelRecord(channelId, "Channel", 200),
            listOf(video("M7lc1UVf-VE", "Video", channelId)),
        )

        assertEquals(0, result.getJSONObject("state").getJSONArray("videos").length())
        assertEquals(1, result.getJSONObject("management").getJSONObject("trash").getJSONArray("videos").length())
    }

    @Test
    fun orderedPlaylistsGroupsWatchFlagsAndTrashRestorePurgeStayConsistent() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Channel", 1),
            listOf(
                video("M7lc1UVf-VE", "First", channelId),
                video("dQw4w9WgXcQ", "Second", channelId),
            ),
        )
        var state = repository.mutateLibrary(command("type" to "group.create", "name" to "Essays")).getJSONObject("state")
        val groupId = state.getJSONArray("groups").getJSONObject(0).getString("id")
        state = repository.mutateLibrary(command("type" to "playlist.create", "name" to "Watch next")).getJSONObject("state")
        val playlistId = state.getJSONArray("playlists").getJSONObject(0).getString("id")

        repository.mutateLibrary(command("type" to "channel.groups", "id" to channelId, "groupIds" to listOf(groupId)))
        repository.mutateLibrary(command("type" to "playlist.entry", "playlistId" to playlistId, "videoId" to "M7lc1UVf-VE", "saved" to true))
        repository.mutateLibrary(command("type" to "playlist.entry", "playlistId" to playlistId, "videoId" to "dQw4w9WgXcQ", "saved" to true))
        repository.mutateLibrary(command("type" to "playlist.swap", "playlistId" to playlistId, "firstId" to "M7lc1UVf-VE", "secondId" to "dQw4w9WgXcQ"))
        repository.mutateLibrary(command("type" to "video.flags", "id" to "M7lc1UVf-VE", "watched" to true, "watchLater" to true))

        state = repository.loadLibrary().getJSONObject("state")
        assertEquals("dQw4w9WgXcQ,M7lc1UVf-VE", entryOrder(state, playlistId))
        assertEquals(1, state.getJSONArray("memberships").length())
        val watched = find(state.getJSONArray("videos"), "M7lc1UVf-VE")
        assertTrue(watched.getBoolean("watched"))
        assertTrue(watched.getBoolean("watchLater"))

        repository.mutateLibrary(command("type" to "video.trash", "ids" to listOf("M7lc1UVf-VE")))
        state = repository.loadLibrary().getJSONObject("state")
        assertNull(findOrNull(state.getJSONArray("videos"), "M7lc1UVf-VE"))
        assertEquals(1, state.getJSONArray("entries").length())
        repository.mutateLibrary(command("type" to "trash.restore", "kind" to "video", "ids" to listOf("M7lc1UVf-VE")))

        repository.mutateLibrary(command("type" to "channel.trash", "id" to channelId))
        val trashed = repository.loadLibrary()
        state = trashed.getJSONObject("state")
        assertEquals(0, state.getJSONArray("channels").length())
        assertEquals(0, state.getJSONArray("videos").length())
        assertEquals(1, trashed.getJSONObject("management").getJSONObject("trash").getJSONArray("channels").length())
        repository.mutateLibrary(command("type" to "trash.restore", "kind" to "channel", "ids" to listOf(channelId)))
        state = repository.loadLibrary().getJSONObject("state")
        assertEquals(2, state.getJSONArray("videos").length())
        assertEquals(2, state.getJSONArray("entries").length())

        repository.mutateLibrary(command("type" to "video.trash", "ids" to listOf("dQw4w9WgXcQ")))
        repository.mutateLibrary(command("type" to "trash.purge", "kind" to "video", "ids" to listOf("dQw4w9WgXcQ")))
        state = repository.loadLibrary().getJSONObject("state")
        assertEquals(1, state.getJSONArray("videos").length())
        assertEquals(1, state.getJSONArray("entries").length())
    }

    @Test
    fun preferencesAndPlaybackProgressValidateAndPersist() {
        val videoId = "M7lc1UVf-VE"
        repository.saveVideo(video(videoId, "Playable", null))
        val defaults = repository.getPreferences()
        assertEquals("ar", defaults.getString("language"))
        assertEquals("custom", defaults.getString("playerBackend"))

        repository.patchPreferences(command("playerBackend" to "youtube"))
        assertEquals("youtube", repository.getPreferences().getString("playerBackend"))
        assertEquals("dark", defaults.getString("theme"))

        repository.patchPreferences(
            command(
                "language" to "en",
                "playbackQuality" to 720,
                "playerBackend" to "custom",
                "theme" to "light",
                "textScale" to "150",
                "highContrast" to true,
                "reduceMotion" to true,
                "strongFocus" to true,
            ),
        )
        val preferences = repository.getPreferences()
        assertEquals("en", preferences.getString("language"))
        assertEquals(720, preferences.getInt("playbackQuality"))
        assertEquals("custom", preferences.getString("playerBackend"))
        assertEquals("150", preferences.getString("textScale"))
        assertTrue(preferences.getBoolean("highContrast"))
        assertThrows(IllegalArgumentException::class.java) {
            repository.patchPreferences(command("playbackQuality" to 999))
        }
        assertThrows(IllegalArgumentException::class.java) {
            repository.patchPreferences(command("playbackQuality" to 720.5))
        }

        repository.savePlaybackProgress(videoId, 42.0, 180.0)
        var progress = repository.getPlaybackProgress().getJSONArray("progress")
        assertEquals(1, progress.length())
        assertEquals(42.0, progress.getJSONObject(0).getDouble("position"), 0.001)
        assertEquals(180, find(repository.loadLibrary().getJSONObject("state").getJSONArray("videos"), videoId).getInt("duration"))
        repository.savePlaybackProgress(videoId, 175.0, 180.0)
        progress = repository.getPlaybackProgress().getJSONArray("progress")
        assertEquals(0, progress.length())
    }

    @Test
    fun importRejectsDuplicateIdsAndDanglingRelationshipsAtomically() {
        val channelId = "UC1234567890123456789012"
        val duplicateChannels = importPart().put(
            "channels",
            JSONArray()
                .put(JSONObject().put("id", channelId).put("title", "Channel"))
                .put(JSONObject().put("id", channelId).put("title", "Duplicate")),
        )
        assertThrows(IllegalArgumentException::class.java) {
            repository.mutateLibrary(command("type" to "import", "data" to duplicateChannels))
        }
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("channels").length())

        repository.mutateLibrary(command("type" to "group.create", "name" to "Existing"))
        val groupId = repository.loadLibrary().getJSONObject("state").getJSONArray("groups")
            .getJSONObject(0).getString("id")
        val danglingMembership = importPart().put(
            "memberships",
            JSONArray().put(JSONObject().put("groupId", groupId).put("channelId", channelId)),
        )
        assertThrows(IllegalArgumentException::class.java) {
            repository.mutateLibrary(command("type" to "import", "data" to danglingMembership))
        }
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("channels").length())
    }

    @Test
    fun importRejectsCombinedListLimitsWithoutPartialWrites() {
        val groups = JSONArray()
        repeat(100) { index ->
            groups.put(JSONObject().put("id", "group_$index").put("name", "Group $index"))
        }
        repository.mutateLibrary(command("type" to "import", "data" to importPart().put("groups", groups)))
        val extra = JSONArray().put(JSONObject().put("id", "one_more").put("name", "One more"))
        assertThrows(IllegalArgumentException::class.java) {
            repository.mutateLibrary(command("type" to "import", "data" to importPart().put("groups", extra)))
        }
        assertEquals(100, repository.loadLibrary().getJSONObject("state").getJSONArray("groups").length())
    }

    @Test
    fun importRequiresTheCompleteVersionedBackupShape() {
        val incomplete = JSONObject().put("format", "qanaaty").put("version", 1)
        assertThrows(IllegalArgumentException::class.java) {
            repository.mutateLibrary(command("type" to "import", "data" to incomplete))
        }
        val coercedVersion = importPart().put("version", "1")
        assertThrows(IllegalArgumentException::class.java) {
            repository.mutateLibrary(command("type" to "import", "data" to coercedVersion))
        }
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("groups").length())
    }

    @Test
    fun importsOrderedPlaylistSnapshotPreservingExistingMetadataAndReopenOrder() {
        val channelId = "UC1234567890123456789012"
        repository.saveVideo(
            video("M7lc1UVf-VE", "Known title", channelId, duration = 180).copy(
                channelTitle = "Google for Developers",
                publishedAt = "2026-01-02T00:00:00.000Z",
                kind = "video",
                datePrecision = "approximate",
            ),
        )
        repository.mutateLibrary(command("type" to "video.flags", "id" to "M7lc1UVf-VE", "watched" to true, "watchLater" to true))
        repository.mutateLibrary(command("type" to "video.trash", "ids" to listOf("M7lc1UVf-VE")))
        val sparseExisting = VideoRecord(
            id = "M7lc1UVf-VE",
            title = "M7lc1UVf-VE",
            channelId = null,
            channelTitle = "YouTube",
            publishedAt = "1970-01-01T00:00:00.000Z",
            addedAt = "2026-01-03T00:00:00.000Z",
            kind = null,
            datePrecision = "unknown",
        )

        val result = repository.importYouTubePlaylistSnapshot(
            "Imported once",
            listOf(video("dQw4w9WgXcQ", "Second", null), sparseExisting, sparseExisting),
            skippedCount = 3,
        )
        val playlistId = result.getString("playlistId")!!
        assertEquals(2, result.getInt("importedCount"))
        assertEquals(3, result.getInt("skippedCount"))
        assertEquals("dQw4w9WgXcQ,M7lc1UVf-VE", entryOrder(result.getJSONObject("state"), playlistId))
        val restored = find(result.getJSONObject("state").getJSONArray("videos"), "M7lc1UVf-VE")
        assertEquals("Known title", restored.getString("title"))
        assertEquals(channelId, restored.getString("channelId"))
        assertEquals("Google for Developers", restored.getString("channelTitle"))
        assertEquals("2026-01-02T00:00:00Z", restored.getString("publishedAt"))
        assertEquals(180, restored.getInt("duration"))
        assertTrue(restored.getBoolean("watched"))
        assertTrue(restored.getBoolean("watchLater"))
        assertEquals(0, result.getJSONObject("management").getJSONObject("trash").getJSONArray("videos").length())
        assertFalse(result.getJSONObject("state").getJSONArray("playlists").getJSONObject(0).has("sourceUrl"))

        repository.close()
        repository = LibraryRepository(context)
        assertEquals("dQw4w9WgXcQ,M7lc1UVf-VE", entryOrder(repository.loadLibrary().getJSONObject("state"), playlistId))
    }

    @Test
    fun rejectsInvalidPlaylistSnapshotsBeforeCreatingRows() {
        val invalidVideo = video("bad", "Invalid", null)
        assertThrows(IllegalArgumentException::class.java) {
            repository.importYouTubePlaylistSnapshot("Must roll back", listOf(invalidVideo), skippedCount = 0)
        }
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("playlists").length())
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("videos").length())
    }

    @Test
    fun concurrentPlaylistSwapsAndTrashRestoreKeepReferencesValid() {
        val channelId = "UC1234567890123456789012"
        repository.saveChannel(
            ChannelRecord(channelId, "Channel", 1),
            listOf(
                video("M7lc1UVf-VE", "First", channelId),
                video("dQw4w9WgXcQ", "Second", channelId),
            ),
        )
        val playlist = repository.mutateLibrary(command("type" to "playlist.create", "name" to "Concurrent"))
            .getJSONObject("state").getJSONArray("playlists").getJSONObject(0).getString("id")
        repository.mutateLibrary(command("type" to "playlist.entry", "playlistId" to playlist, "videoId" to "M7lc1UVf-VE", "saved" to true))
        repository.mutateLibrary(command("type" to "playlist.entry", "playlistId" to playlist, "videoId" to "dQw4w9WgXcQ", "saved" to true))

        val gate = CountDownLatch(1)
        val executor = Executors.newFixedThreadPool(2)
        try {
            val reorder = executor.submit {
                gate.await()
                repeat(12) {
                    repository.mutateLibrary(command("type" to "playlist.swap", "playlistId" to playlist, "firstId" to "M7lc1UVf-VE", "secondId" to "dQw4w9WgXcQ"))
                }
            }
            val lifecycle = executor.submit {
                gate.await()
                repeat(6) {
                    repository.mutateLibrary(command("type" to "video.trash", "ids" to listOf("M7lc1UVf-VE")))
                    repository.mutateLibrary(command("type" to "trash.restore", "kind" to "video", "ids" to listOf("M7lc1UVf-VE")))
                }
            }
            gate.countDown()
            reorder.get(20, TimeUnit.SECONDS)
            lifecycle.get(20, TimeUnit.SECONDS)
        } finally {
            executor.shutdownNow()
        }

        val state = repository.loadLibrary().getJSONObject("state")
        assertEquals(2, state.getJSONArray("videos").length())
        assertEquals(2, state.getJSONArray("entries").length())
        assertEquals(2, entryOrder(state, playlist).split(',').toSet().size)
    }

    @Test
    fun downloadStateProgressAndCompletedMediaSurviveRepositoryReopen() {
        val id = "dQw4w9WgXcQ"
        repository.saveVideo(video(id, "Download me", null))
        repository.mutateDownloads(command("action" to "add", "id" to id, "quality" to 360))

        val task = repository.markDownloadRunning(id)!!
        assertEquals("Download me", task.title)
        assertEquals(360, task.quality)
        val partial = repository.downloadPartialFile(id)
        partial.writeBytes(ByteArray(32) { it.toByte() })
        repository.updateDownloadProgress(id, progress = 37.5, bytes = partial.length())
        assertEquals(37.5, repository.getDownloads().getJSONArray("downloads")
            .getJSONObject(0).getDouble("progress"), 0.01)

        repository.completeDownload(id, partial, actualQuality = 360)
        val completed = repository.completedDownload(id)!!
        assertEquals(360, completed.quality)
        assertEquals(32L, completed.file.length())
        assertFalse(partial.exists())

        repository.close()
        repository = LibraryRepository(context)
        assertEquals("complete", repository.getDownloads().getJSONArray("downloads")
            .getJSONObject(0).getString("status"))
        assertEquals(completed.file.name, repository.completedDownload(id)!!.file.name)
    }

    @Test
    fun cancellingAndRemovingDownloadsCleanPrivatePartialFiles() {
        val id = "M7lc1UVf-VE"
        repository.saveVideo(video(id, "Cancel me", null))
        repository.mutateDownloads(command("action" to "add", "id" to id, "quality" to 360))
        val partial = repository.downloadPartialFile(id)
        partial.writeBytes(ByteArray(8))

        repository.mutateDownloads(command("action" to "cancel", "id" to id))
        assertFalse(partial.exists())

        repository.mutateDownloads(command("action" to "add", "id" to id, "quality" to 360))
        partial.writeBytes(ByteArray(8))
        repository.mutateDownloads(command("action" to "remove", "id" to id))
        assertFalse(partial.exists())
        assertEquals(0, repository.getDownloads().getJSONArray("downloads").length())
    }

    @Test
    fun interruptedDownloadsReturnToQueueAndKeepPartialMediaForResume() {
        val id = "M7lc1UVf-VE"
        repository.saveVideo(video(id, "Resume me", null))
        repository.mutateDownloads(command("action" to "add", "id" to id, "quality" to 720))
        repository.markDownloadRunning(id)
        val partial = repository.downloadPartialFile(id)
        partial.writeBytes(ByteArray(32) { it.toByte() })
        repository.updateDownloadProgress(id, progress = 18.0, bytes = partial.length())

        repository.requeueInterruptedDownloads()

        val download = repository.getDownloads().getJSONArray("downloads").getJSONObject(0)
        assertEquals("queued", download.getString("status"))
        assertEquals("interrupted", download.getString("error"))
        assertTrue(partial.isFile)
        assertEquals(32L, partial.length())
        assertEquals(listOf(id), repository.activeDownloadIds())
    }

    private fun video(
        id: String,
        title: String,
        channelId: String?,
        duration: Int? = null,
    ) = VideoRecord(
        id = id,
        title = title,
        channelId = channelId,
        channelTitle = if (channelId == null) "Unknown channel" else "Channel",
        publishedAt = "2026-01-02T00:00:00.000Z",
        addedAt = "2026-01-03T00:00:00.000Z",
        watched = false,
        watchLater = false,
        kind = "video",
        datePrecision = null,
        duration = duration,
    )

    private fun command(vararg pairs: Pair<String, Any?>): JSONObject =
        JSONObject().apply {
            pairs.forEach { (key, value) ->
                put(key, if (value is List<*>) JSONArray(value) else value)
            }
        }

    private fun importPart() = JSONObject()
        .put("format", "qanaaty")
        .put("version", 1)
        .put("channels", JSONArray())
        .put("videos", JSONArray())
        .put("groups", JSONArray())
        .put("playlists", JSONArray())
        .put("memberships", JSONArray())
        .put("entries", JSONArray())

    private fun find(array: org.json.JSONArray, id: String): JSONObject =
        findOrNull(array, id) ?: throw AssertionError("Missing item $id")

    private fun findOrNull(array: org.json.JSONArray, id: String): JSONObject? {
        for (index in 0 until array.length()) {
            val item = array.getJSONObject(index)
            if (item.optString("id") == id) return item
        }
        return null
    }

    private fun entryOrder(state: JSONObject, playlistId: String): String {
        val ids = mutableListOf<String>()
        val entries = state.getJSONArray("entries")
        for (index in 0 until entries.length()) {
            val entry = entries.getJSONObject(index)
            if (entry.getString("playlistId") == playlistId)
                ids.add(entry.getString("videoId"))
        }
        return ids.joinToString(",")
    }
}
