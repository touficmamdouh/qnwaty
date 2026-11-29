package app.qanaaty.archive

import android.content.Context
import app.qanaaty.library.LibraryRepository
import app.qanaaty.library.PortableMediaSource
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.util.UUID

class PortableArchive(
    context: Context,
    private val repository: LibraryRepository,
) {
    private val mediaDirectory = File(context.applicationContext.filesDir, "downloads")
    private val stagingDirectory = context.applicationContext.cacheDir

    fun export(destination: OutputStream, includeMedia: Boolean) {
        repository.withPortableSnapshot(includeMedia) { snapshot ->
            val files = snapshot.media.map(::describeMedia)
            val manifest = JSONObject()
                .put("backup", createBackup(snapshot.library))
                .put("management", snapshot.management)
                .put("playbackProgress", snapshot.playbackProgress)
                .put("files", JSONArray().apply { files.forEach { put(it.metadata()) } })
            val header = manifest.toString().toByteArray(Charsets.UTF_8)
            requireArchive(header.size in 2..MAX_HEADER, "Library metadata is too large for a portable archive.")
            val totalLength = files.fold(PREFIX.size.toLong() + 4 + header.size) { total, file ->
                if (file.bytes <= 0 || file.bytes > MAX_FILE_BYTES || total > MAX_ARCHIVE_BYTES - file.bytes)
                    throw IllegalArgumentException("Archive exceeds the allowed size.")
                total + file.bytes
            }
            requireArchive(totalLength <= MAX_ARCHIVE_BYTES, "Archive exceeds the allowed size.")

            val output = BufferedOutputStream(destination)
            output.write(PREFIX)
            writeInt(output, header.size)
            output.write(header)
            for (file in files) writeMedia(file, output)
            output.flush()
        }
    }

    fun import(source: InputStream, sourceName: String) {
        if (!sourceName.lowercase().endsWith(".qanaaty"))
            throw IllegalArgumentException("Choose a .qanaaty library archive.")
        val stage = File(stagingDirectory, "qanaaty-import-${UUID.randomUUID()}")
        if (!stage.mkdirs()) throw IllegalStateException("Unable to prepare archive import.")
        val created = mutableListOf<File>()
        try {
            source.use { input ->
                val (manifest, headerBytes) = readManifest(input)
                val backupVideoIds = backupVideoIds(manifest.optJSONObject("backup")
                    ?: throw IllegalArgumentException("Invalid archive backup."))
                val entries = parseFiles(manifest, backupVideoIds)
                var total = PREFIX.size.toLong() + 4 + headerBytes
                val staged = entries.map { entry ->
                    if (entry.bytes > MAX_ARCHIVE_BYTES - total)
                        throw IllegalArgumentException("Archive exceeds the allowed size.")
                    total += entry.bytes
                    val file = File(stage, entry.id)
                    copyAndVerify(input, file, entry)
                    StagedMedia(entry, file)
                }
                if (input.read() != -1) throw IllegalArgumentException("Archive has unexpected trailing data.")

                mediaDirectory.mkdirs()
                val existing = repository.existingDownloadIds()
                val importedFiles = JSONArray()
                for ((entry, stagedFile) in staged) {
                    if (entry.id in existing) continue
                    val name = "${entry.id}-${UUID.randomUUID()}.mp4"
                    val destination = File(mediaDirectory, name)
                    moveStaged(stagedFile, destination)
                    created.add(destination)
                    importedFiles.put(
                        JSONObject()
                            .put("id", entry.id)
                            .put("title", entry.title)
                            .put("quality", entry.quality)
                            .put("bytes", entry.bytes)
                            .put("sha256", entry.sha256)
                            .put("filename", name),
                    )
                }
                repository.mergePortable(manifest, importedFiles)
            }
        } catch (error: Throwable) {
            created.forEach { it.delete() }
            if (error is IllegalArgumentException || error is IllegalStateException) throw error
            throw IllegalArgumentException("Invalid or truncated Qanaaty archive.", error)
        } finally {
            stage.deleteRecursively()
        }
    }

    private fun readManifest(input: InputStream): Pair<JSONObject, Int> {
        val prefix = readFully(input, PREFIX.size + 4)
        val magic = prefix.copyOfRange(0, PREFIX.size)
        if (!magic.contentEquals(PREFIX) && !magic.contentEquals(LEGACY_PREFIX))
            throw IllegalArgumentException("Invalid Qanaaty archive header.")
        val length = readInt(prefix, PREFIX.size)
        if (length !in 2..MAX_HEADER) throw IllegalArgumentException("Invalid archive header size.")
        val encoded = readFully(input, length)
        val manifest = try {
            JSONObject(String(encoded, Charsets.UTF_8))
        } catch (error: Exception) {
            throw IllegalArgumentException("Invalid archive manifest.", error)
        }
        if (manifest.optJSONObject("backup") == null || manifest.optJSONArray("files") == null)
            throw IllegalArgumentException("Invalid archive manifest.")
        return manifest to length
    }

    private fun backupVideoIds(backup: JSONObject): Set<String> {
        val version = exactInt(backup.opt("version"), "backup version")
        if (backup.opt("format") != "qanaaty" || version !in 1..2)
            throw IllegalArgumentException("Unsupported archive backup.")
        val parts = when (version) {
            1 -> listOf(backup)
            2 -> {
                val values = backup.optJSONArray("parts")
                    ?: throw IllegalArgumentException("Invalid archive backup parts.")
                if (values.length() == 0 || values.length() > 100_000)
                    throw IllegalArgumentException("Invalid archive backup parts.")
                (0 until values.length()).map { values.getJSONObject(it) }
            }
            else -> emptyList()
        }
        val ids = mutableSetOf<String>()
        for (part in parts) {
            if (part.opt("format") != "qanaaty" || exactInt(part.opt("version"), "part version") != 1)
                throw IllegalArgumentException("Invalid archive backup part.")
            val videos = part.optJSONArray("videos") ?: throw IllegalArgumentException("Invalid archive videos.")
            for (index in 0 until videos.length()) {
                val id = videos.getJSONObject(index).opt("id") as? String
                    ?: throw IllegalArgumentException("Invalid archive video ID.")
                if (!VIDEO_ID.matches(id)) throw IllegalArgumentException("Invalid archive video ID.")
                ids.add(id)
            }
        }
        return ids
    }

    private fun parseFiles(manifest: JSONObject, videoIds: Set<String>): List<ArchiveFile> {
        val files = manifest.optJSONArray("files")
            ?: throw IllegalArgumentException("Invalid media manifest.")
        if (files.length() > MAX_FILES) throw IllegalArgumentException("Invalid media manifest.")
        val seen = mutableSetOf<String>()
        return (0 until files.length()).map { index ->
            val item = files.getJSONObject(index)
            val id = item.opt("id") as? String ?: throw IllegalArgumentException("Invalid media ID.")
            val title = item.opt("title") as? String ?: throw IllegalArgumentException("Invalid media title.")
            val quality = exactInt(item.opt("quality"), "media quality")
            val bytes = exactLong(item.opt("bytes"), "media size")
            val sha256 = item.opt("sha256") as? String ?: throw IllegalArgumentException("Invalid media checksum.")
            if (!VIDEO_ID.matches(id) || id !in videoIds || !seen.add(id) || title.length > 500 ||
                quality !in MEDIA_QUALITIES || bytes <= 0 || bytes > MAX_FILE_BYTES ||
                !SHA256.matches(sha256) || item.has("filename"))
                throw IllegalArgumentException("Invalid media entry.")
            ArchiveFile(id, title, quality, bytes, sha256)
        }
    }

    private fun copyAndVerify(input: InputStream, destination: File, entry: ArchiveFile) {
        val digest = MessageDigest.getInstance("SHA-256")
        var remaining = entry.bytes
        val buffer = ByteArray(BUFFER_SIZE)
        BufferedOutputStream(FileOutputStream(destination)).use { output ->
            while (remaining > 0) {
                val read = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
                if (read < 0) throw IllegalArgumentException("Truncated archive media.")
                if (read == 0) continue
                digest.update(buffer, 0, read)
                output.write(buffer, 0, read)
                remaining -= read
            }
        }
        if (!digest.digest().toHex().equals(entry.sha256, ignoreCase = false))
            throw IllegalArgumentException("Archive media checksum mismatch.")
    }

    private fun moveStaged(source: File, destination: File) {
        if (source.renameTo(destination)) return
        try {
            BufferedInputStream(FileInputStream(source)).use { input ->
                BufferedOutputStream(FileOutputStream(destination)).use { output -> input.copyTo(output) }
            }
        } catch (error: Throwable) {
            destination.delete()
            throw error
        }
        if (!source.delete()) {
            destination.delete()
            throw IllegalStateException("Unable to clear staged archive media.")
        }
    }

    private fun createBackup(library: JSONObject): JSONObject {
        val channels = library.getJSONArray("channels")
        val videos = library.getJSONArray("videos")
        val groups = library.getJSONArray("groups")
        val playlists = library.getJSONArray("playlists")
        val memberships = library.getJSONArray("memberships")
        val entries = library.getJSONArray("entries")
        val context = JSONObject()
            .put("channels", channels)
            .put("groups", groups)
            .put("playlists", playlists)
        fun part(
            partVideos: JSONArray = JSONArray(),
            partMemberships: JSONArray = JSONArray(),
            partEntries: JSONArray = JSONArray(),
        ) = JSONObject()
            .put("format", "qanaaty")
            .put("version", 1)
            .put("channels", context.getJSONArray("channels"))
            .put("groups", context.getJSONArray("groups"))
            .put("playlists", context.getJSONArray("playlists"))
            .put("videos", partVideos)
            .put("memberships", partMemberships)
            .put("entries", partEntries)

        val parts = JSONArray()
        val membershipsPerPart = 1000
        if (memberships.length() == 0) parts.put(part())
        else for (start in 0 until memberships.length() step membershipsPerPart) {
            val chunk = JSONArray()
            for (index in start until minOf(start + membershipsPerPart, memberships.length()))
                chunk.put(memberships.getJSONObject(index))
            parts.put(part(partMemberships = chunk))
        }
        val entriesByVideo = mutableMapOf<String, MutableList<JSONObject>>()
        for (index in 0 until entries.length()) {
            val entry = entries.getJSONObject(index)
            entriesByVideo.getOrPut(entry.getString("videoId")) { mutableListOf() }.add(entry)
        }
        val videosPerPart = 100
        for (start in 0 until videos.length() step videosPerPart) {
            val videoChunk = JSONArray()
            val entryChunk = mutableListOf<JSONObject>()
            for (index in start until minOf(start + videosPerPart, videos.length())) {
                val video = videos.getJSONObject(index)
                videoChunk.put(video)
                entryChunk.addAll(entriesByVideo[video.getString("id")] ?: emptyList())
            }
            if (entryChunk.isEmpty()) {
                parts.put(part(partVideos = videoChunk))
            } else {
                for (entryStart in entryChunk.indices step 1000) {
                    val chunk = JSONArray()
                    entryChunk.drop(entryStart).take(1000).forEach(chunk::put)
                    parts.put(part(partVideos = videoChunk, partEntries = chunk))
                }
            }
        }
        return JSONObject()
            .put("format", "qanaaty")
            .put("version", 2)
            .put("exportedAt", java.time.Instant.now().toString())
            .put("parts", parts)
    }

    private fun describeMedia(source: PortableMediaSource): EncodedMedia {
        if (!source.file.isFile || source.bytes <= 0 || source.file.length() != source.bytes || source.quality !in MEDIA_QUALITIES)
            throw IllegalArgumentException("Downloaded file changed during archive export.")
        val digest = MessageDigest.getInstance("SHA-256")
        FileInputStream(source.file).use { input ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return EncodedMedia(
            source.id,
            source.title,
            source.quality,
            source.bytes,
            digest.digest().toHex(),
            source.file,
        )
    }

    private fun writeMedia(media: EncodedMedia, output: OutputStream) {
        val digest = MessageDigest.getInstance("SHA-256")
        var bytes = 0L
        FileInputStream(media.file).use { input ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
                output.write(buffer, 0, read)
                bytes += read
            }
        }
        if (bytes != media.bytes || digest.digest().toHex() != media.sha256)
            throw IllegalArgumentException("Downloaded file changed during archive export.")
    }

    private fun readFully(input: InputStream, size: Int): ByteArray {
        val result = ByteArray(size)
        var offset = 0
        while (offset < size) {
            val read = input.read(result, offset, size - offset)
            if (read < 0) throw IllegalArgumentException("Truncated archive.")
            if (read > 0) offset += read
        }
        return result
    }

    private fun exactInt(value: Any?, label: String): Int {
        val number = value as? Number ?: throw IllegalArgumentException("Invalid $label.")
        val result = number.toDouble()
        if (!result.isFinite() || result % 1.0 != 0.0 || result < Int.MIN_VALUE || result > Int.MAX_VALUE)
            throw IllegalArgumentException("Invalid $label.")
        return result.toInt()
    }

    private fun exactLong(value: Any?, label: String): Long {
        val number = value as? Number ?: throw IllegalArgumentException("Invalid $label.")
        val result = number.toDouble()
        if (!result.isFinite() || result < 0 || result % 1.0 != 0.0 || result > MAX_SAFE_INTEGER)
            throw IllegalArgumentException("Invalid $label.")
        return result.toLong()
    }

    private fun writeInt(output: OutputStream, value: Int) {
        output.write((value ushr 24) and 0xff)
        output.write((value ushr 16) and 0xff)
        output.write((value ushr 8) and 0xff)
        output.write(value and 0xff)
    }

    private fun readInt(bytes: ByteArray, offset: Int): Int =
        ((bytes[offset].toInt() and 0xff) shl 24) or
            ((bytes[offset + 1].toInt() and 0xff) shl 16) or
            ((bytes[offset + 2].toInt() and 0xff) shl 8) or
            (bytes[offset + 3].toInt() and 0xff)

    private fun requireArchive(condition: Boolean, message: String) {
        if (!condition) throw IllegalArgumentException(message)
    }

    private data class ArchiveFile(val id: String, val title: String, val quality: Int, val bytes: Long, val sha256: String)
    private data class StagedMedia(val entry: ArchiveFile, val file: File)
    private data class EncodedMedia(
        val id: String,
        val title: String,
        val quality: Int,
        val bytes: Long,
        val sha256: String,
        val file: File,
    ) {
        fun metadata() = JSONObject()
            .put("id", id)
            .put("title", title)
            .put("quality", quality)
            .put("bytes", bytes)
            .put("sha256", sha256)
    }

    companion object {
        private val PREFIX = "QANAATY4\n".toByteArray(Charsets.US_ASCII)
        private val LEGACY_PREFIX = "QANAATY3\n".toByteArray(Charsets.US_ASCII)
        private val VIDEO_ID = Regex("^[A-Za-z0-9_-]{11}$")
        private val SHA256 = Regex("^[a-f0-9]{64}$")
        private val MEDIA_QUALITIES = setOf(360, 720, 1080)
        private const val MAX_HEADER = 8_000_000
        private const val MAX_FILE_BYTES = 100_000_000_000L
        private const val MAX_ARCHIVE_BYTES = 100_000_000_000L
        private const val MAX_FILES = 100_000
        private const val MAX_SAFE_INTEGER = 9_007_199_254_740_991.0
        private const val BUFFER_SIZE = 128 * 1024
    }
}

private fun ByteArray.toHex(): String = joinToString("") { "%02x".format(it) }
