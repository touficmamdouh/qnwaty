package app.qanaaty.archive

import android.content.Context
import app.qanaaty.library.ChannelRecord
import app.qanaaty.library.LibraryDatabase
import app.qanaaty.library.LibraryRepository
import app.qanaaty.library.VideoRecord
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class PortableArchiveTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private lateinit var repository: LibraryRepository
    private lateinit var archive: PortableArchive
    private val channelId = "UC1234567890123456789012"

    @Before
    fun setUp() {
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
        File(context.filesDir, "downloads").deleteRecursively()
        File(context.filesDir, "downloads").mkdirs()
        context.cacheDir.listFiles()?.filter { it.name.startsWith("qanaaty-import-") }?.forEach { it.deleteRecursively() }
        repository = LibraryRepository(context)
        archive = PortableArchive(context, repository)
    }

    @After
    fun tearDown() {
        repository.close()
    }

    @Test
    fun importsV4ManifestProgressPlaylistAndChecksummedMediaFixture() {
        archive.import(fixture("portable-v4.qanaaty"), "portable-v4.qanaaty")

        val result = repository.loadLibrary()
        val state = result.getJSONObject("state")
        val video = state.getJSONArray("videos").getJSONObject(0)
        assertEquals("Portable fixture video", video.getString("title"))
        assertTrue(video.getBoolean("watched"))
        assertTrue(video.getBoolean("watchLater"))
        assertEquals("unfollowed", result.getJSONObject("management").getJSONObject("channels").getString(channelId))
        assertEquals(1, state.getJSONArray("entries").length())
        assertEquals(42.0, repository.getPlaybackProgress().getJSONArray("progress").getJSONObject(0).getDouble("position"), 0.001)
        val download = repository.getDownloads().getJSONArray("downloads").getJSONObject(0)
        assertEquals("complete", download.getString("status"))
        assertEquals("qanaaty-fixture-media-v4", File(context.filesDir, "downloads/${download.getString("filename")}").readText())
    }

    @Test
    fun importsLegacyV3AndKeepsExistingFollowAndTrashChoices() {
        repository.saveChannel(
            ChannelRecord(channelId, "Local title", 5),
            listOf(video("M7lc1UVf-VE", "Local video")),
        )
        repository.mutateLibrary(command("type" to "channel.unfollow", "id" to channelId))

        archive.import(fixture("portable-v3.qanaaty"), "legacy.qanaaty")

        val result = repository.loadLibrary()
        assertEquals("unfollowed", result.getJSONObject("management").getJSONObject("channels").getString(channelId))
        assertEquals("Local title", result.getJSONObject("state").getJSONArray("channels").getJSONObject(0).getString("title"))
        assertEquals(0, repository.getDownloads().getJSONArray("downloads").length())
    }

    @Test
    fun invalidArchivesNeverChangeTheLibraryOrLeaveStagedMedia() {
        val valid = fixtureBytes("portable-v4.qanaaty")
        val checksumFailure = valid.copyOf().also { it[it.lastIndex] = (it.last().toInt() xor 1).toByte() }
        val truncatedHeader = valid.copyOf(6)
        val truncatedBody = valid.copyOf(valid.size - 1)
        val oversizedHeader = ByteArray(13).apply {
            "QANAATY4\n".toByteArray().copyInto(this)
            writeInt(8_000_001, 9)
        }

        listOf(checksumFailure, truncatedHeader, truncatedBody, oversizedHeader).forEach { bytes ->
            assertThrows(IllegalArgumentException::class.java) {
                archive.import(ByteArrayInputStream(bytes), "broken.qanaaty")
            }
            assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("videos").length())
            assertTrue(File(context.filesDir, "downloads").listFiles().isNullOrEmpty())
        }
        assertTrue(context.cacheDir.listFiles()?.none { it.name.startsWith("qanaaty-import-") } == true)
    }

    @Test
    fun duplicateIdsAndUnsafeMediaNamesAreRejectedBeforeDatabaseWrites() {
        val duplicate = rewriteFixture("portable-v4.qanaaty") { manifest ->
            val part = manifest.getJSONObject("backup").getJSONArray("parts").getJSONObject(0)
            val channels = part.getJSONArray("channels")
            channels.put(JSONObject(channels.getJSONObject(0).toString()))
        }
        assertThrows(IllegalArgumentException::class.java) {
            archive.import(ByteArrayInputStream(duplicate), "duplicate.qanaaty")
        }

        val unsafeName = rewriteFixture("portable-v4.qanaaty") { manifest ->
            manifest.getJSONArray("files").getJSONObject(0).put("filename", "../outside.mp4")
        }
        assertThrows(IllegalArgumentException::class.java) {
            archive.import(ByteArrayInputStream(unsafeName), "unsafe.qanaaty")
        }
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("videos").length())
        assertTrue(File(context.filesDir, "downloads").listFiles().isNullOrEmpty())
        assertFalse(File(context.filesDir, "outside.mp4").exists())
    }

    @Test
    fun repeatedVideoInSeparateDesktopEntryPartsRemainsImportable() {
        val splitParts = rewriteFixture("portable-v4.qanaaty") { manifest ->
            val parts = manifest.getJSONObject("backup").getJSONArray("parts")
            val repeated = JSONObject(parts.getJSONObject(0).toString())
                .put("entries", JSONArray())
            parts.put(repeated)
        }

        archive.import(ByteArrayInputStream(splitParts), "split-parts.qanaaty")

        val state = repository.loadLibrary().getJSONObject("state")
        assertEquals(1, state.getJSONArray("videos").length())
        assertEquals(1, state.getJSONArray("entries").length())
    }

    @Test
    fun exportIncludesOrOmitsMediaAndProducesTheDesktopArchiveEnvelope() {
        repository.saveChannel(
            ChannelRecord(channelId, "Fixture channel", 1),
            listOf(video("M7lc1UVf-VE", "Portable fixture video")),
        )
        val downloadFile = File(context.filesDir, "downloads/M7lc1UVf-VE-local.mp4")
        downloadFile.writeText("small media")
        LibraryDatabase.open(context).use { helper ->
            helper.writableDatabase.execSQL(
                "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created,error) VALUES ('M7lc1UVf-VE','Portable fixture video','complete',100,'M7lc1UVf-VE-local.mp4',11,360,123,'')",
            )
        }

        val withMedia = ByteArrayOutputStream().also { archive.export(it, true) }.toByteArray()
        val parsedWithMedia = decodeManifest(withMedia)
        assertEquals("QANAATY4", String(withMedia, 0, 8, Charsets.US_ASCII))
        assertEquals(1, parsedWithMedia.getJSONArray("files").length())
        assertEquals("small media", String(withMedia.copyOfRange(13 + headerLength(withMedia), withMedia.size)))

        val withoutMedia = ByteArrayOutputStream().also { archive.export(it, false) }.toByteArray()
        val parsedWithoutMedia = decodeManifest(withoutMedia)
        assertEquals(0, parsedWithoutMedia.getJSONArray("files").length())
        assertEquals(13 + headerLength(withoutMedia), withoutMedia.size)

        repository.close()
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
        File(context.filesDir, "downloads").deleteRecursively()
        repository = LibraryRepository(context)
        archive = PortableArchive(context, repository)
        archive.import(ByteArrayInputStream(withMedia), "android-export.qanaaty")
        assertEquals(1, repository.loadLibrary().getJSONObject("state").getJSONArray("videos").length())
        val importedDownloads = repository.getDownloads().getJSONArray("downloads")
        assertEquals(1, importedDownloads.length())
        val importedFile = importedDownloads.getJSONObject(0).getString("filename")
        assertEquals("small media", File(context.filesDir, "downloads/$importedFile").readText())
    }

    @Test
    fun exportSerializesACommittedSnapshotAgainstConcurrentLibraryMutations() {
        repository.saveVideo(video("M7lc1UVf-VE", "Before export"))
        val enteredOutput = CountDownLatch(1)
        val releaseOutput = CountDownLatch(1)
        val output = object : OutputStream() {
            private var firstWrite = true
            private val bytes = ByteArrayOutputStream()
            override fun write(value: Int) {
                if (firstWrite) {
                    firstWrite = false
                    enteredOutput.countDown()
                    check(releaseOutput.await(5, TimeUnit.SECONDS))
                }
                bytes.write(value)
            }
            override fun write(source: ByteArray, offset: Int, length: Int) {
                for (index in offset until offset + length) write(source[index].toInt())
            }
            fun toByteArray() = bytes.toByteArray()
        }
        val executor = Executors.newFixedThreadPool(2)
        try {
            val exporting = executor.submit { archive.export(output, false) }
            assertTrue(enteredOutput.await(5, TimeUnit.SECONDS))
            val mutationStarted = CountDownLatch(1)
            val mutation = executor.submit {
                mutationStarted.countDown()
                repository.saveVideo(video("dQw4w9WgXcQ", "During export"))
            }
            assertTrue(mutationStarted.await(5, TimeUnit.SECONDS))
            Thread.sleep(100)
            assertFalse(mutation.isDone)
            releaseOutput.countDown()
            exporting.get(10, TimeUnit.SECONDS)
            mutation.get(10, TimeUnit.SECONDS)
            val data = decodeManifest(output.toByteArray()).getJSONObject("backup").getJSONArray("parts")
            val exportedVideoIds = (0 until data.length()).flatMap { index ->
                val videos = data.getJSONObject(index).getJSONArray("videos")
                (0 until videos.length()).map { videoIndex -> videos.getJSONObject(videoIndex).getString("id") }
            }
            assertEquals(listOf("M7lc1UVf-VE"), exportedVideoIds)
        } finally {
            releaseOutput.countDown()
            executor.shutdownNow()
        }
    }

    @Test
    fun importMergesAConcurrentLibraryEditAfterMediaIsStaged() {
        val bytes = fixtureBytes("portable-v4.qanaaty")
        val payloadOffset = 13 + headerLength(bytes)
        val payloadReady = CountDownLatch(1)
        val resumeImport = CountDownLatch(1)
        val input = object : InputStream() {
            private val source = ByteArrayInputStream(bytes)
            private var position = 0
            private var paused = false

            private fun awaitPayload() {
                if (position >= payloadOffset && !paused) {
                    paused = true
                    payloadReady.countDown()
                    check(resumeImport.await(5, TimeUnit.SECONDS))
                }
            }

            override fun read(): Int {
                awaitPayload()
                return source.read().also { if (it >= 0) position++ }
            }

            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                awaitPayload()
                return source.read(buffer, offset, length).also { if (it > 0) position += it }
            }
        }
        val executor = Executors.newFixedThreadPool(2)
        try {
            val importing = executor.submit { archive.import(input, "concurrent.qanaaty") }
            assertTrue(payloadReady.await(5, TimeUnit.SECONDS))
            val mutation = executor.submit { repository.saveVideo(video("dQw4w9WgXcQ", "Concurrent edit")) }
            mutation.get(5, TimeUnit.SECONDS)
            resumeImport.countDown()
            importing.get(10, TimeUnit.SECONDS)

            val videos = repository.loadLibrary().getJSONObject("state").getJSONArray("videos")
            assertEquals(2, videos.length())
            assertTrue((0 until videos.length()).any { videos.getJSONObject(it).getString("id") == "dQw4w9WgXcQ" })
            assertTrue((0 until videos.length()).any { videos.getJSONObject(it).getString("id") == "M7lc1UVf-VE" })
        } finally {
            resumeImport.countDown()
            executor.shutdownNow()
        }
    }

    private fun fixture(name: String) = ByteArrayInputStream(fixtureBytes(name))

    private fun fixtureBytes(name: String) = File("../../desktop/fixtures/$name").readBytes()

    private fun rewriteFixture(name: String, edit: (JSONObject) -> Unit): ByteArray {
        val original = fixtureBytes(name)
        val header = headerLength(original)
        val manifest = JSONObject(String(original, 13, header, Charsets.UTF_8))
        edit(manifest)
        val encoded = manifest.toString().toByteArray(Charsets.UTF_8)
        return ByteArrayOutputStream().apply {
            write(original, 0, 9)
            writeInt(encoded.size)
            write(encoded)
            write(original, 13 + header, original.size - 13 - header)
        }.toByteArray()
    }

    private fun decodeManifest(archive: ByteArray): JSONObject =
        JSONObject(String(archive, 13, headerLength(archive), Charsets.UTF_8))

    private fun headerLength(archive: ByteArray): Int =
        ((archive[9].toInt() and 0xff) shl 24) or
            ((archive[10].toInt() and 0xff) shl 16) or
            ((archive[11].toInt() and 0xff) shl 8) or
            (archive[12].toInt() and 0xff)

    private fun ByteArrayOutputStream.writeInt(value: Int) {
        write((value ushr 24) and 0xff)
        write((value ushr 16) and 0xff)
        write((value ushr 8) and 0xff)
        write(value and 0xff)
    }

    private fun ByteArray.writeInt(value: Int, offset: Int) {
        this[offset] = (value ushr 24).toByte()
        this[offset + 1] = (value ushr 16).toByte()
        this[offset + 2] = (value ushr 8).toByte()
        this[offset + 3] = value.toByte()
    }

    private fun video(id: String, title: String) = VideoRecord(
        id = id,
        title = title,
        channelId = if (id == "M7lc1UVf-VE") channelId else null,
        channelTitle = "Fixture channel",
        publishedAt = "2026-11-20T00:00:00.000Z",
        addedAt = "2026-11-21T00:00:00.000Z",
        watched = false,
        watchLater = false,
    )

    private fun command(vararg pairs: Pair<String, Any?>) = JSONObject().apply {
        pairs.forEach { (key, value) -> put(key, value) }
    }
}
