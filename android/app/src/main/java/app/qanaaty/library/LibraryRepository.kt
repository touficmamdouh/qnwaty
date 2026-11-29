package app.qanaaty.library

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.time.Instant
import java.util.UUID
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

data class ChannelRecord(val id: String, val title: String, val lastFetched: Long)

data class VideoRecord(
    val id: String,
    val title: String,
    val channelId: String?,
    val channelTitle: String,
    val publishedAt: String,
    val addedAt: String,
    val watched: Boolean = false,
    val watchLater: Boolean = false,
    val kind: String? = "video",
    val datePrecision: String? = null,
    val duration: Int? = null,
)

data class PortableMediaSource(
    val id: String,
    val title: String,
    val quality: Int,
    val file: File,
    val bytes: Long,
)

data class DownloadTaskRecord(
    val id: String,
    val title: String,
    val quality: Int,
)

data class CompletedDownload(
    val id: String,
    val file: File,
    val quality: Int,
    val bytes: Long,
)

data class PortableSnapshot(
    val library: JSONObject,
    val management: JSONObject,
    val playbackProgress: JSONArray,
    val media: List<PortableMediaSource>,
)

class LibraryRepository(context: Context) : Closeable {
    private val helper = LibraryDatabase.open(context)
    private val lock = ReentrantLock()
    private val downloadsDirectory = File(context.applicationContext.filesDir, "downloads").apply {
        mkdirs()
    }

    override fun close() = helper.close()

    fun saveChannel(channel: ChannelRecord, videos: List<VideoRecord>) = write {
        saveChannelUnlocked(channel, videos)
    }

    fun addCatalogChannel(
        channel: ChannelRecord,
        videos: List<VideoRecord>,
        groupIds: JSONArray? = null,
    ): JSObject = write {
        val checked = checkedChannel(channel)
        val checkedVideos = videos.map(::checkedVideo)
        if (checkedVideos.any { it.channelId != checked.id })
            throw IllegalArgumentException("Video does not belong to this channel.")
        saveChannelUnlocked(checked, checkedVideos)

        val previousStatus = channelStatus(checked.id)
        when (previousStatus) {
            "trashed" -> restoreChannel(checked.id)
            "purged" -> writableDatabase().delete("channel_state", "id=?", arrayOf(checked.id))
        }
        if (previousStatus == "purged")
            checkedVideos.forEach { writableDatabase().delete("video_state", "id=?", arrayOf(it.id)) }
        writableDatabase().execSQL(
            "INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES (?,'followed','followed',0,'') ON CONFLICT(id) DO UPDATE SET status='followed',previous_status='followed',deleted_at=0,batch_id=''",
            arrayOf<Any?>(checked.id),
        )
        if (groupIds != null) {
            setChannelGroups(JSONObject().put("id", checked.id).put("groupIds", groupIds))
        }
        managedLibraryUnlocked()
    }

    private fun saveChannelUnlocked(channel: ChannelRecord, videos: List<VideoRecord>) {
        val checked = checkedChannel(channel)
        val checkedVideos = videos.map(::checkedVideo)
        if (checkedVideos.any { it.channelId != checked.id })
            throw IllegalArgumentException("Video does not belong to this channel.")
        val exists = exists("channels", checked.id)
        if (!exists && scalar("SELECT COUNT(*) FROM channels WHERE owner_id='local'") >= 200)
            throw IllegalArgumentException("Channel limit reached.")
        writableDatabase().execSQL(
            "INSERT INTO channels(owner_id,id,title,last_fetched) VALUES ('local',?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,last_fetched=excluded.last_fetched",
            arrayOf<Any?>(checked.id, checked.title, checked.lastFetched),
        )
        checkedVideos.forEach { saveVideoUnlocked(it) }
    }

    fun saveVideo(video: VideoRecord) = write {
        saveVideoUnlocked(checkedVideo(video))
    }

    fun importYouTubePlaylistSnapshot(
        title: String,
        videos: List<VideoRecord>,
        skippedCount: Int,
    ): JSObject = write {
        val checkedTitle = text(title, 500)
        if (videos.size > 10_000 || skippedCount !in 0..10_000)
            throw IllegalArgumentException("Invalid YouTube playlist size.")
        val unique = linkedMapOf<String, VideoRecord>()
        for (input in videos) {
            val checked = checkedVideo(input)
            if (!unique.containsKey(checked.id))
                unique[checked.id] = preservePlaylistMetadata(checked)
        }
        if (scalar("SELECT COUNT(*) FROM playlists WHERE owner_id='local'") >= 100)
            throw IllegalArgumentException("The limit is 100 groups and 100 playlists.")

        val playlistId = UUID.randomUUID().toString()
        unique.values.forEach { video ->
            saveVideoUnlocked(video)
            writableDatabase().delete("video_state", "id=?", arrayOf(video.id))
        }
        writableDatabase().execSQL(
            "INSERT INTO playlists(owner_id,id,name) VALUES ('local',?,?)",
            arrayOf<Any?>(playlistId, checkedTitle),
        )
        unique.keys.forEachIndexed { position, id ->
            writableDatabase().execSQL(
                "INSERT INTO entries(owner_id,playlist_id,video_id,position) VALUES ('local',?,?,?)",
                arrayOf<Any?>(playlistId, id, position),
            )
        }

        managedLibraryUnlocked()
            .put("playlistId", playlistId)
            .put("title", checkedTitle)
            .put("importedCount", unique.size)
            .put("skippedCount", skippedCount)
    }

    fun <T> withPortableSnapshot(includeMedia: Boolean, operation: (PortableSnapshot) -> T): T =
        lock.withLock {
            val db = writableDatabase()
            db.beginTransactionNonExclusive()
            try {
                val result = operation(portableSnapshotUnlocked(includeMedia))
                db.setTransactionSuccessful()
                result
            } finally {
                db.endTransaction()
            }
        }

    fun existingDownloadIds(): Set<String> = read {
        val ids = mutableSetOf<String>()
        query("SELECT id FROM downloads") { c -> ids.add(c.getString(0)) }
        ids
    }

    fun mergePortable(manifest: JSONObject, importedFiles: JSONArray): JSObject = write {
        val backup = manifest.optJSONObject("backup")
            ?: throw IllegalArgumentException("Invalid archive backup.")
        val backupVersion = exactInteger(backup.opt("version"), "backup version")
        if (backup.opt("format") != "qanaaty" || backupVersion !in 1..2)
            throw IllegalArgumentException("Unsupported archive backup.")
        val parts = when (backupVersion) {
            1 -> listOf(backup)
            2 -> {
                val values = requiredArray(backup, "parts")
                if (values.length() == 0 || values.length() > 100_000)
                    throw IllegalArgumentException("Invalid archive backup parts.")
                (0 until values.length()).map { values.getJSONObject(it) }
            }
            else -> throw IllegalArgumentException("Unsupported archive backup.")
        }

        val incomingChannels = mutableSetOf<String>()
        val incomingVideos = linkedMapOf<String, String?>()
        val incomingVideoPayloads = mutableMapOf<String, String>()
        for (part in parts) {
            if (part.opt("format") != "qanaaty" || exactInteger(part.opt("version"), "part version") != 1)
                throw IllegalArgumentException("Invalid archive backup part.")
            val channels = requiredArray(part, "channels")
            for (index in 0 until channels.length())
                incomingChannels.add(checkedChannelId(text(channels.getJSONObject(index), "id", 24)))
            val videos = requiredArray(part, "videos")
            for (index in 0 until videos.length()) {
                val source = videos.getJSONObject(index)
                val id = checkedVideoId(text(source, "id", 11))
                val channelId = when {
                    !source.has("channelId") -> throw IllegalArgumentException("Missing channelId.")
                    source.isNull("channelId") -> null
                    else -> checkedChannelId(source.get("channelId") as? String
                        ?: throw IllegalArgumentException("Invalid channelId."))
                }
                val payload = source.toString()
                if (incomingVideos.containsKey(id)) {
                    if (incomingVideos[id] != channelId || incomingVideoPayloads[id] != payload)
                        throw IllegalArgumentException("Archive contains conflicting copies of a video.")
                } else {
                    incomingVideos[id] = channelId
                    incomingVideoPayloads[id] = payload
                }
            }
        }
        if (incomingChannels.size > 10_000 || incomingVideos.size > 100_000)
            throw IllegalArgumentException("Archive library exceeds the allowed limit.")

        val management = manifest.optJSONObject("management")
        val channelMarks = parsePortableChannelMarks(management, incomingChannels)
        val videoMarks = parsePortableVideoMarks(management, incomingVideos.keys, channelMarks, incomingVideos)
        val progress = parsePortableProgress(manifest, incomingVideos.keys)
        validatePortableFiles(importedFiles, incomingVideos.keys)

        val existingChannels = tableIds("channels")
        val existingVideos = tableIds("videos")
        val localChannels = mutableMapOf<String, ChannelMark>()
        query("SELECT id,status,previous_status,deleted_at,batch_id FROM channel_state") { c ->
            localChannels[c.getString(0)] = ChannelMark(c.getString(1), c.getString(2), c.getLong(3), c.getString(4))
        }

        for (part in parts) importLibraryPart(part, archive = true)

        val remappedBatches = mutableMapOf<String, String>()
        fun remapBatch(batch: String): String = if (batch.isEmpty()) "" else
            remappedBatches.getOrPut(batch) { UUID.randomUUID().toString().replace("-", "") }

        channelMarks.forEach { mark ->
            if (mark.id !in existingChannels) {
                writableDatabase().execSQL(
                    "INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING",
                    arrayOf<Any?>(mark.id, mark.status, mark.previousStatus, mark.deletedAt, remapBatch(mark.batchId)),
                )
            }
        }
        videoMarks.forEach { mark ->
            if (mark.id !in existingVideos) {
                writableDatabase().execSQL(
                    "INSERT INTO video_state(id,deleted_at,batch_id,purged) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
                    arrayOf<Any?>(mark.id, mark.deletedAt, remapBatch(mark.batchId), if (mark.purged) 1 else 0),
                )
            }
        }
        for ((videoId, channelId) in incomingVideos) {
            if (videoId in existingVideos || channelId == null) continue
            val local = localChannels[channelId] ?: continue
            if (local.status !in listOf("trashed", "purged")) continue
            writableDatabase().execSQL(
                "INSERT INTO video_state(id,deleted_at,batch_id,purged) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
                arrayOf<Any?>(videoId, local.deletedAt, local.batchId, if (local.status == "purged") 1 else 0),
            )
            if (local.status == "purged")
                writableDatabase().delete("videos", "owner_id='local' AND id=?", arrayOf(videoId))
        }

        progress.forEach { item ->
            val id = item.getString("id")
            val position = item.getDouble("position")
            val duration = item.getDouble("duration")
            if (position < 1 || isNearlyComplete(position, duration) || !exists("videos", id)) return@forEach
            writableDatabase().execSQL(
                "INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local',?,?,?,?) ON CONFLICT(owner_id,video_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at WHERE excluded.updated_at>playback_progress.updated_at",
                arrayOf<Any?>(id, position, duration, item.getLong("updatedAt")),
            )
        }

        for (index in 0 until importedFiles.length()) {
            val item = importedFiles.getJSONObject(index)
            val id = item.getString("id")
            if (downloadRow(id) != null) continue
            val filename = text(item, "filename", 120)
            val file = safeDownloadFile(filename)
                ?: throw IllegalArgumentException("Invalid imported media path.")
            val bytes = item.getLong("bytes")
            if (!file.isFile || file.length() != bytes)
                throw IllegalArgumentException("Imported media file is missing or incomplete.")
            writableDatabase().execSQL(
                "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created,error) VALUES (?,?, 'complete',100,?,?,?,?, '') ON CONFLICT DO NOTHING",
                arrayOf<Any?>(id, text(item, "title", 500), filename, bytes, exactInteger(item.opt("quality"), "quality"), System.currentTimeMillis()),
            )
        }
        JSObject().put("ok", true)
    }

    fun loadLibrary(): JSObject = read { managedLibraryUnlocked() }

    fun mutateLibrary(command: JSONObject): JSObject = write {
        when (text(command, "type", 40)) {
            "group.create" -> createNamedList("groups", command)
            "playlist.create" -> createNamedList("playlists", command)
            "group.rename", "playlist.rename" -> renameNamedList(command)
            "group.delete", "playlist.delete" -> deleteNamedList(command)
            "channel.groups" -> setChannelGroups(command)
            "channel.delete" -> mutateLifecycle("channel.trash", command)
            "channel.follow", "channel.unfollow", "channel.trash", "video.trash",
            "trash.restore", "trash.purge" -> mutateLifecycle(command.getString("type"), command)
            "video.flags" -> setVideoFlags(command)
            "playlist.entry" -> setPlaylistEntry(command)
            "playlist.swap" -> swapPlaylistEntries(command)
            "import" -> importLibraryPart(command.optJSONObject("data")
                ?: throw IllegalArgumentException("Invalid library import."))
            "channel.add", "video.add", "refresh", "playlist.import" ->
                throw UnsupportedOperationException("This YouTube operation is handled by the catalog service.")
            else -> throw IllegalArgumentException("Unknown library command.")
        }
        managedLibraryUnlocked()
    }

    fun getPreferences(): JSObject = read { preferencesUnlocked() }

    fun patchPreferences(patch: JSONObject): JSObject = write {
        val names = patch.keys().asSequence().toList()
        if (names.isEmpty()) throw IllegalArgumentException("No preference supplied.")
        val accepted = setOf(
            "language", "playbackMode", "playbackQuality", "playerBackend", "theme",
            "textScale", "highContrast", "reduceMotion", "strongFocus",
        )
        if (names.any { it !in accepted }) throw IllegalArgumentException("Invalid preference.")
        for (key in names) {
            val value = patch.opt(key)
            val saved: String = when (key) {
                "language" -> preferenceString(value, setOf("ar", "en"))
                "playbackMode" -> preferenceString(value, setOf("compatible", "hardware"))
                "playbackQuality" -> {
                    val number = value as? Number ?: invalidPreference()
                    val quality = number.toInt()
                    if (!number.toDouble().isFinite() || number.toDouble() != quality.toDouble())
                        invalidPreference()
                    if (quality !in listOf(0, 360, 480, 720, 1080)) invalidPreference()
                    quality.toString()
                }
                "playerBackend" -> preferenceString(value, setOf("youtube", "custom"))
                "theme" -> preferenceString(value, setOf("light", "dark", "system"))
                "textScale" -> preferenceString(value, setOf("100", "125", "150", "200"))
                "highContrast", "reduceMotion", "strongFocus" -> {
                    if (value !is Boolean) invalidPreference()
                    value.toString()
                }
                else -> invalidPreference()
            }
            putPreference(key, saved)
        }
        preferencesUnlocked()
    }

    fun getPlaybackProgress(): JSObject = read {
        val rows = JSONArray()
        query(
            "SELECT video_id,position,duration,updated_at FROM playback_progress WHERE owner_id='local' ORDER BY updated_at DESC",
        ) { cursor ->
            rows.put(
                JSObject()
                    .put("id", cursor.getString(0))
                    .put("position", cursor.getDouble(1))
                    .put("duration", cursor.getDouble(2))
                    .put("updatedAt", cursor.getLong(3)),
            )
        }
        JSObject().put("progress", rows)
    }

    fun savePlaybackProgress(id: String, position: Double, duration: Double): JSObject = write {
        val videoId = checkedVideoId(id)
        if (!position.isFinite() || !duration.isFinite() || position < 0 || duration <= 0 || duration > 604800 || position > duration + 2)
            throw IllegalArgumentException("Invalid playback progress.")
        requireExists("videos", videoId)
        writableDatabase().execSQL(
            "UPDATE videos SET duration_seconds=COALESCE(duration_seconds,?) WHERE owner_id='local' AND id=?",
            arrayOf<Any?>(duration.toInt(), videoId),
        )
        if ((position >= duration * 0.95 && duration - position <= 30) || position < 1) {
            writableDatabase().delete("playback_progress", "owner_id='local' AND video_id=?", arrayOf(videoId))
        } else {
            writableDatabase().execSQL(
                "INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local',?,?,?,?) ON CONFLICT(owner_id,video_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at",
                arrayOf<Any?>(videoId, minOf(position, duration), duration, System.currentTimeMillis()),
            )
        }
        JSObject().put("ok", true)
    }

    fun getDownloads(): JSObject = read { downloadsUnlocked() }

    fun activeDownloadIds(): List<String> = read {
        val ids = mutableListOf<String>()
        query("SELECT id FROM downloads WHERE status IN ('queued','running') ORDER BY created,id") { c ->
            ids.add(c.getString(0))
        }
        ids
    }

    fun markDownloadRunning(id: String): DownloadTaskRecord? = write {
        val checkedId = checkedVideoId(id)
        val row = downloadRow(checkedId) ?: return@write null
        if (row.optString("status") !in listOf("queued", "running")) return@write null
        writableDatabase().execSQL(
            "UPDATE downloads SET status='running',error='' WHERE id=?",
            arrayOf<Any?>(checkedId),
        )
        DownloadTaskRecord(checkedId, row.optString("title"), row.optInt("quality"))
    }

    fun downloadPartialFile(id: String): File {
        val checkedId = checkedVideoId(id)
        return File(downloadsDirectory, "$checkedId.mp4.part").also { file ->
            require(file.canonicalFile.parentFile == downloadsDirectory.canonicalFile) {
                "Invalid download path."
            }
        }
    }

    fun updateDownloadProgress(id: String, progress: Double, bytes: Long) = write {
        val checkedId = checkedVideoId(id)
        require(progress.isFinite() && progress in 0.0..100.0 && bytes >= 0) {
            "Invalid download progress."
        }
        writableDatabase().execSQL(
            "UPDATE downloads SET progress=?,bytes=? WHERE id=? AND status='running'",
            arrayOf<Any?>(progress, bytes, checkedId),
        )
    }

    fun completeDownload(id: String, partialFile: File, actualQuality: Int): CompletedDownload = write {
        val checkedId = checkedVideoId(id)
        require(actualQuality in 1..4320) { "Invalid downloaded video quality." }
        val row = downloadRow(checkedId) ?: throw IllegalArgumentException("Download not found.")
        require(row.optString("status") == "running") { "Download is no longer active." }
        val part = partialFile.canonicalFile
        require(part.parentFile == downloadsDirectory.canonicalFile && part == downloadPartialFile(checkedId).canonicalFile) {
            "Invalid download path."
        }
        require(part.isFile && part.length() > 0) { "The downloaded file is empty." }
        val bytes = part.length()
        val filename = "$checkedId.mp4"
        val destination = safeDownloadFile(filename) ?: throw IllegalArgumentException("Invalid download path.")
        if (destination.exists() && !destination.delete()) throw IllegalStateException("Unable to replace the downloaded file.")
        require(part.renameTo(destination)) { "Unable to save the downloaded file." }
        try {
            writableDatabase().execSQL(
                "UPDATE downloads SET status='complete',progress=100,filename=?,bytes=?,quality=?,error='' WHERE id=? AND status='running'",
                arrayOf<Any?>(filename, bytes, actualQuality, checkedId),
            )
        } catch (error: Throwable) {
            destination.renameTo(part)
            throw error
        }
        CompletedDownload(checkedId, destination, actualQuality, bytes)
    }

    fun completedDownload(id: String): CompletedDownload? = read {
        val row = downloadRow(checkedVideoId(id)) ?: return@read null
        if (row.optString("status") != "complete") return@read null
        val file = safeDownloadFile(row.optString("filename")) ?: return@read null
        if (!file.isFile || file.length() <= 0) return@read null
        CompletedDownload(id, file, row.optInt("quality"), file.length())
    }

    fun failDownload(id: String, error: String, bytes: Long) = write {
        val checkedId = checkedVideoId(id)
        require(bytes >= 0) { "Invalid downloaded byte count." }
        val message = error.replace(Regex("[\\r\\n\\u0000-\\u001f]"), " ").take(300)
        writableDatabase().execSQL(
            "UPDATE downloads SET status='failed',bytes=?,error=? WHERE id=? AND status='running'",
            arrayOf<Any?>(bytes, message.ifBlank { "Download failed." }, checkedId),
        )
    }

    fun requeueInterruptedDownloads() = write {
        writableDatabase().execSQL(
            "UPDATE downloads SET status='queued',error='interrupted' WHERE status='running'",
        )
    }

    fun mutateDownloads(command: JSONObject): JSObject = write {
        val action = text(command, "action", 30)
        val id = checkedVideoId(text(command, "id", 11))
        val existing = downloadRow(id)
        when (action) {
            "add" -> {
                val video = videoById(id)
                if (video == null && existing == null)
                    throw IllegalArgumentException("Video not found in your library.")
                val quality = command.optInt("quality", existing?.optInt("quality") ?: 360)
                if (quality !in listOf(0, 360, 480, 720, 1080))
                    throw IllegalArgumentException("Invalid download quality.")
                if (existing?.optString("status") != "complete") {
                    if (existing != null && existing.optInt("quality") != quality)
                        removePartialDownload(id)
                    writableDatabase().execSQL(
                        "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created,error) VALUES (?,?, 'queued',0,NULL,0,?,?, '') ON CONFLICT(id) DO UPDATE SET title=excluded.title,status='queued',progress=0,filename=NULL,bytes=0,quality=excluded.quality,error=''",
                        arrayOf<Any?>(id, video?.title ?: existing?.optString("title"), quality, existing?.optLong("created") ?: System.currentTimeMillis()),
                    )
                }
            }
            "cancel" -> {
                if (existing == null) throw IllegalArgumentException("Download not found.")
                writableDatabase().execSQL(
                    "UPDATE downloads SET status='cancelled',error='cancelled' WHERE id=? AND status IN ('queued','running')",
                    arrayOf<Any?>(id),
                )
                removePartialDownload(id)
            }
            "remove" -> {
                if (existing == null) throw IllegalArgumentException("Download not found.")
                removeDownloadFiles(existing.optString("filename"))
                removePartialDownload(id)
                writableDatabase().delete("downloads", "id=?", arrayOf(id))
            }
            else -> throw IllegalArgumentException("Unknown download action.")
        }
        downloadsUnlocked()
    }

    fun getStorage(): JSObject = read { storageUnlocked() }

    fun mutateStorage(command: JSONObject): JSObject = write {
        when (text(command, "action", 30)) {
            "clean-stopped" -> {
                val ids = command.optJSONArray("ids")
                    ?: throw IllegalArgumentException("Invalid selection.")
                if (ids.length() == 0 || ids.length() > 10000)
                    throw IllegalArgumentException("Invalid selection.")
                for (index in 0 until ids.length()) {
                    val id = checkedVideoId(ids.getString(index))
                    val row = downloadRow(id)
                        ?: throw IllegalArgumentException("Download state changed; reload and retry.")
                    if (row.optString("status") !in listOf("failed", "cancelled"))
                        throw IllegalArgumentException("Download state changed; reload and retry.")
                }
                for (index in 0 until ids.length()) {
                    val id = ids.getString(index)
                    downloadRow(id)?.let { removeDownloadFiles(it.optString("filename")) }
                    removePartialDownload(id)
                    writableDatabase().delete("downloads", "id=?", arrayOf(id))
                }
            }
            "open" -> throw UnsupportedOperationException("Android manages app storage privately.")
            else -> throw IllegalArgumentException("Unknown storage operation.")
        }
        storageUnlocked()
    }

    private fun managedLibraryUnlocked(): JSObject {
        val raw = rawStateUnlocked()
        val channelMarks = mutableMapOf<String, ChannelMark>()
        query("SELECT id,status,previous_status,deleted_at,batch_id FROM channel_state") { c ->
            channelMarks[c.getString(0)] = ChannelMark(c.getString(1), c.getString(2), c.getLong(3), c.getString(4))
        }
        val videoMarks = mutableMapOf<String, VideoMark>()
        query("SELECT id,deleted_at,batch_id,purged FROM video_state") { c ->
            videoMarks[c.getString(0)] = VideoMark(c.getLong(1), c.getString(2), c.getInt(3) == 1)
        }

        val visibleChannels = JSONArray()
        val visibleChannelIds = mutableSetOf<String>()
        for (index in 0 until raw.channels.length()) {
            val channel = raw.channels.getJSONObject(index)
            val status = channelMarks[channel.getString("id")]?.status
            if (status != "trashed" && status != "purged") {
                visibleChannels.put(channel)
                visibleChannelIds.add(channel.getString("id"))
            }
        }
        val visibleVideos = JSONArray()
        val visibleVideoIds = mutableSetOf<String>()
        val rawVideos = mutableListOf<JSONObject>()
        for (index in 0 until raw.videos.length()) {
            val video = raw.videos.getJSONObject(index)
            rawVideos.add(video)
            if (!videoMarks.containsKey(video.getString("id"))) {
                visibleVideos.put(video)
                visibleVideoIds.add(video.getString("id"))
            }
        }
        val memberships = JSONArray()
        for (index in 0 until raw.memberships.length()) {
            val item = raw.memberships.getJSONObject(index)
            if (item.getString("channelId") in visibleChannelIds) memberships.put(item)
        }
        val entries = JSONArray()
        for (index in 0 until raw.entries.length()) {
            val item = raw.entries.getJSONObject(index)
            if (item.getString("videoId") in visibleVideoIds) entries.put(item)
        }

        val channelModes = JSObject()
        for (index in 0 until visibleChannels.length()) {
            val id = visibleChannels.getJSONObject(index).getString("id")
            channelModes.put(id, if (channelMarks[id]?.status == "unfollowed") "unfollowed" else "followed")
        }
        val trashChannels = JSONArray()
        for ((id, mark) in channelMarks) {
            if (mark.status != "trashed") continue
            val channel = raw.channelsObject(id) ?: continue
            val videoIds = JSONArray()
            for (video in rawVideos) {
                val videoMark = videoMarks[video.getString("id")]
                if (video.optString("channelId") == id && videoMark?.batchId == mark.batchId && !videoMark.purged)
                    videoIds.put(video.getString("id"))
            }
            channel.put("deletedAt", mark.deletedAt).put("batchId", mark.batchId).put("videoIds", videoIds)
            trashChannels.put(channel)
        }
        val trashVideos = JSONArray()
        for ((id, mark) in videoMarks) {
            if (mark.purged) continue
            val video = rawVideos.firstOrNull { it.getString("id") == id } ?: continue
            val playlistCount = scalar("SELECT COUNT(*) FROM entries WHERE owner_id='local' AND video_id=?", id)
            video.put("deletedAt", mark.deletedAt).put("batchId", mark.batchId).put("playlistCount", playlistCount)
            trashVideos.put(video)
        }
        return JSObject()
            .put(
                "state",
                JSObject()
                    .put("channels", visibleChannels)
                    .put("videos", visibleVideos)
                    .put("groups", raw.groups)
                    .put("playlists", raw.playlists)
                    .put("memberships", memberships)
                    .put("entries", entries),
            )
            .put(
                "management",
                JSObject().put(
                    "channels",
                    channelModes,
                ).put(
                    "trash",
                    JSObject().put("channels", trashChannels).put("videos", trashVideos),
                ),
            )
            .put("apiEnabled", false)
    }

    private fun rawStateUnlocked(): RawState = RawState(
        channels = jsonArray(
            "SELECT id,title,last_fetched FROM channels WHERE owner_id='local' ORDER BY title COLLATE NOCASE",
        ) { c -> JSObject().put("id", c.getString(0)).put("title", c.getString(1)).put("lastFetched", c.getLong(2)) },
        videos = jsonArray(
            "SELECT id,title,kind,date_precision,duration_seconds,channel_id,channel_title,published_at,added_at,watched,watch_later FROM videos WHERE owner_id='local' ORDER BY published_at DESC,added_at DESC",
        ) { c ->
            JSObject()
                .put("id", c.getString(0))
                .put("title", c.getString(1))
                .putOptional("kind", c.getStringOrNull(2))
                .putOptional("datePrecision", c.getStringOrNull(3))
                .putOptional("duration", c.getIntOrNull(4))
                .put("channelId", c.getStringOrNull(5) ?: JSONObject.NULL)
                .put("channelTitle", c.getString(6))
                .put("publishedAt", c.getString(7))
                .put("addedAt", c.getString(8))
                .put("watched", c.getInt(9) == 1)
                .put("watchLater", c.getInt(10) == 1)
        },
        groups = jsonArray("SELECT id,name FROM groups WHERE owner_id='local' ORDER BY name COLLATE NOCASE") { c -> JSObject().put("id", c.getString(0)).put("name", c.getString(1)) },
        playlists = jsonArray("SELECT id,name FROM playlists WHERE owner_id='local' ORDER BY name COLLATE NOCASE") { c -> JSObject().put("id", c.getString(0)).put("name", c.getString(1)) },
        memberships = jsonArray("SELECT group_id,channel_id FROM memberships WHERE owner_id='local' ORDER BY group_id,channel_id") { c -> JSObject().put("groupId", c.getString(0)).put("channelId", c.getString(1)) },
        entries = jsonArray("SELECT playlist_id,video_id,position FROM entries WHERE owner_id='local' ORDER BY playlist_id,position,rowid") { c -> JSObject().put("playlistId", c.getString(0)).put("videoId", c.getString(1)).put("position", c.getLong(2)) },
    )

    private fun createNamedList(table: String, command: JSONObject) {
        val name = text(command, "name", 100)
        if (scalar("SELECT COUNT(*) FROM $table WHERE owner_id='local'") >= 100)
            throw IllegalArgumentException("The limit is 100 groups and 100 playlists.")
        writableDatabase().execSQL(
            "INSERT INTO $table(owner_id,id,name) VALUES ('local',?,?)",
            arrayOf<Any?>(UUID.randomUUID().toString(), name),
        )
    }

    private fun renameNamedList(command: JSONObject) {
        val type = command.getString("type")
        val table = if (type.startsWith("group.")) "groups" else "playlists"
        val id = checkedIdentifier(text(command, "id", 80))
        val name = text(command, "name", 100)
        requireExists(table, id)
        writableDatabase().execSQL("UPDATE $table SET name=? WHERE owner_id='local' AND id=?", arrayOf<Any?>(name, id))
    }

    private fun deleteNamedList(command: JSONObject) {
        val type = command.getString("type")
        val table = if (type.startsWith("group.")) "groups" else "playlists"
        val id = checkedIdentifier(text(command, "id", 80))
        requireExists(table, id)
        writableDatabase().delete(table, "owner_id='local' AND id=?", arrayOf(id))
    }

    private fun setChannelGroups(command: JSONObject) {
        val channelId = checkedChannelId(text(command, "id", 24))
        requireExists("channels", channelId)
        val groupIds = command.optJSONArray("groupIds") ?: throw IllegalArgumentException("Invalid groups.")
        if (groupIds.length() > 100) throw IllegalArgumentException("Too many groups.")
        val checked = (0 until groupIds.length()).map { checkedIdentifier(groupIds.getString(it)) }.distinct()
        checked.forEach { requireExists("groups", it) }
        writableDatabase().delete("memberships", "owner_id='local' AND channel_id=?", arrayOf(channelId))
        checked.forEach { id ->
            writableDatabase().execSQL(
                "INSERT INTO memberships(owner_id,group_id,channel_id) VALUES ('local',?,?)",
                arrayOf<Any?>(id, channelId),
            )
        }
    }

    private fun setVideoFlags(command: JSONObject) {
        val id = checkedVideoId(text(command, "id", 11))
        requireExists("videos", id)
        val hasWatched = command.has("watched")
        val hasLater = command.has("watchLater")
        if (!hasWatched && !hasLater) throw IllegalArgumentException("Choose a video state.")
        if ((hasWatched && command.opt("watched") !is Boolean) || (hasLater && command.opt("watchLater") !is Boolean))
            throw IllegalArgumentException("Invalid video state.")
        val sets = mutableListOf<String>()
        val values = mutableListOf<Any>()
        if (hasWatched) {
            sets.add("watched=?")
            values.add(if (command.getBoolean("watched")) 1 else 0)
        }
        if (hasLater) {
            sets.add("watch_later=?")
            values.add(if (command.getBoolean("watchLater")) 1 else 0)
        }
        values.add(id)
        writableDatabase().execSQL("UPDATE videos SET ${sets.joinToString(",")} WHERE owner_id='local' AND id=?", values.toTypedArray())
    }

    private fun setPlaylistEntry(command: JSONObject) {
        val playlistId = checkedIdentifier(text(command, "playlistId", 80))
        val videoId = checkedVideoId(text(command, "videoId", 11))
        if (!command.has("saved") || command.opt("saved") !is Boolean)
            throw IllegalArgumentException("Invalid playlist choice.")
        requireExists("playlists", playlistId)
        requireExists("videos", videoId)
        if (command.getBoolean("saved")) {
            val position = scalar("SELECT COALESCE(MAX(position),-1)+1 FROM entries WHERE owner_id='local' AND playlist_id=?", playlistId)
            writableDatabase().execSQL(
                "INSERT INTO entries(owner_id,playlist_id,video_id,position) VALUES ('local',?,?,?) ON CONFLICT DO NOTHING",
                arrayOf<Any?>(playlistId, videoId, position),
            )
        } else {
            writableDatabase().delete("entries", "owner_id='local' AND playlist_id=? AND video_id=?", arrayOf(playlistId, videoId))
            compactPlaylist(playlistId)
        }
    }

    private fun swapPlaylistEntries(command: JSONObject) {
        val playlistId = checkedIdentifier(text(command, "playlistId", 80))
        val first = checkedVideoId(text(command, "firstId", 11))
        val second = checkedVideoId(text(command, "secondId", 11))
        if (first == second) return
        requireExists("playlists", playlistId)
        val firstPosition = entryPosition(playlistId, first)
            ?: throw IllegalArgumentException("Playlist changed; reload and retry.")
        val secondPosition = entryPosition(playlistId, second)
            ?: throw IllegalArgumentException("Playlist changed; reload and retry.")
        writableDatabase().execSQL("UPDATE entries SET position=? WHERE owner_id='local' AND playlist_id=? AND video_id=?", arrayOf<Any?>(secondPosition, playlistId, first))
        writableDatabase().execSQL("UPDATE entries SET position=? WHERE owner_id='local' AND playlist_id=? AND video_id=?", arrayOf<Any?>(firstPosition, playlistId, second))
    }

    private fun mutateLifecycle(type: String, command: JSONObject) {
        val isChannel = type.startsWith("channel.") || command.optString("kind") == "channel"
        val ids = if (type.startsWith("channel.")) {
            listOf(checkedChannelId(text(command, "id", 24)))
        } else {
            val rawIds = command.optJSONArray("ids")
                ?: throw IllegalArgumentException("Invalid selection.")
            if (rawIds.length() == 0 || rawIds.length() > 10000)
                throw IllegalArgumentException("Invalid selection.")
            (0 until rawIds.length()).map {
                if (isChannel) checkedChannelId(rawIds.getString(it)) else checkedVideoId(rawIds.getString(it))
            }.distinct()
        }
        val trashOperation = type.startsWith("trash.")
        if (trashOperation && command.optString("kind") !in listOf("channel", "video"))
            throw IllegalArgumentException("Invalid trash kind.")
        ids.forEach { id ->
            requireExists(if (isChannel) "channels" else "videos", id)
            if (isChannel && channelStatus(id) == "purged") throw IllegalArgumentException("Item not found.")
            if (!isChannel && videoPurged(id)) throw IllegalArgumentException("Item not found.")
            if (trashOperation) {
                val inTrash = if (isChannel) channelStatus(id) == "trashed" else videoMarkExists(id)
                if (!inTrash) throw IllegalArgumentException("Item is not in trash.")
            }
        }
        when (type) {
            "channel.follow", "channel.unfollow" -> ids.forEach { id ->
                if (channelStatus(id) == "trashed") throw IllegalArgumentException("Restore the channel first.")
                val status = if (type == "channel.follow") "followed" else "unfollowed"
                writableDatabase().execSQL(
                    "INSERT INTO channel_state(id,status) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status",
                    arrayOf<Any?>(id, status),
                )
            }
            "channel.trash" -> ids.forEach { id -> trashChannel(id) }
            "video.trash" -> ids.forEach { id -> trashVideo(id) }
            "trash.restore" -> ids.forEach { id -> if (isChannel) restoreChannel(id) else restoreVideo(id) }
            "trash.purge" -> ids.forEach { id -> if (isChannel) purgeChannel(id) else purgeVideo(id) }
            else -> throw IllegalArgumentException("Unknown management command.")
        }
    }

    private fun trashChannel(id: String) {
        if (channelStatus(id) == "trashed") return
        val previous = channelStatus(id) ?: "followed"
        val now = System.currentTimeMillis()
        val batch = UUID.randomUUID().toString().replace("-", "")
        writableDatabase().execSQL(
            "INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES (?,'trashed',?,?,?) ON CONFLICT(id) DO UPDATE SET status='trashed',previous_status=excluded.previous_status,deleted_at=excluded.deleted_at,batch_id=excluded.batch_id",
            arrayOf<Any?>(id, if (previous == "unfollowed") "unfollowed" else "followed", now, batch),
        )
        query("SELECT id FROM videos WHERE owner_id='local' AND channel_id=?", id) { c ->
            val videoId = c.getString(0)
            if (!videoMarkExists(videoId))
                writableDatabase().execSQL(
                    "INSERT INTO video_state(id,deleted_at,batch_id) VALUES (?,?,?)",
                    arrayOf<Any?>(videoId, now, batch),
                )
        }
    }

    private fun trashVideo(id: String) {
        if (videoMarkExists(id)) return
        writableDatabase().execSQL(
            "INSERT INTO video_state(id,deleted_at,batch_id) VALUES (?,?,?)",
            arrayOf<Any?>(id, System.currentTimeMillis(), UUID.randomUUID().toString().replace("-", "")),
        )
    }

    private fun restoreChannel(id: String) {
        val mark = channelMark(id) ?: throw IllegalArgumentException("Item is not in trash.")
        if (mark.status != "trashed") throw IllegalArgumentException("Item is not in trash.")
        val ids = mutableListOf<String>()
        query("SELECT s.id FROM video_state s JOIN videos v ON v.id=s.id AND v.owner_id='local' WHERE s.batch_id=? AND s.purged=0 AND v.channel_id=?", mark.batchId, id) { c -> ids.add(c.getString(0)) }
        ids.forEach { writableDatabase().delete("video_state", "id=?", arrayOf(it)) }
        writableDatabase().execSQL(
            "UPDATE channel_state SET status=previous_status,deleted_at=0,batch_id='' WHERE id=?",
            arrayOf<Any?>(id),
        )
    }

    private fun restoreVideo(id: String) {
        if (!videoMarkExists(id)) throw IllegalArgumentException("Item is not in trash.")
        writableDatabase().delete("video_state", "id=?", arrayOf(id))
    }

    private fun purgeChannel(id: String) {
        val mark = channelMark(id) ?: throw IllegalArgumentException("Item is not in trash.")
        val batchVideos = mutableListOf<String>()
        query("SELECT s.id FROM video_state s JOIN videos v ON v.id=s.id AND v.owner_id='local' WHERE s.batch_id=? AND s.purged=0 AND v.channel_id=?", mark.batchId, id) { c -> batchVideos.add(c.getString(0)) }
        batchVideos.forEach { purgeVideo(it) }
        writableDatabase().delete("channels", "owner_id='local' AND id=?", arrayOf(id))
        writableDatabase().execSQL("UPDATE channel_state SET status='purged' WHERE id=?", arrayOf<Any?>(id))
    }

    private fun purgeVideo(id: String) {
        writableDatabase().delete("videos", "owner_id='local' AND id=?", arrayOf(id))
        writableDatabase().execSQL("UPDATE video_state SET purged=1 WHERE id=?", arrayOf<Any?>(id))
    }

    private fun portableSnapshotUnlocked(includeMedia: Boolean): PortableSnapshot {
        val raw = rawStateUnlocked()
        val media = mutableListOf<PortableMediaSource>()
        if (includeMedia) {
            query("SELECT id,title,filename,quality,created FROM downloads WHERE status='complete' ORDER BY created,id") { c ->
                val id = checkedVideoId(c.getString(0))
                val filename = c.getStringOrNull(2)
                    ?: throw IllegalArgumentException("A downloaded file has no stored name.")
                val file = safeDownloadFile(filename)
                    ?: throw IllegalArgumentException("Invalid downloaded file path.")
                if (!file.isFile) throw IllegalArgumentException("A downloaded file is missing.")
                media.add(PortableMediaSource(id, c.getString(1), c.getInt(3), file, file.length()))
                if ((0 until raw.videos.length()).none { raw.videos.getJSONObject(it).optString("id") == id }) {
                    val date = Instant.ofEpochMilli(c.getLong(4)).toString()
                    raw.videos.put(
                        JSObject()
                            .put("id", id)
                            .put("title", c.getString(1))
                            .put("channelId", JSONObject.NULL)
                            .put("channelTitle", "Downloaded video")
                            .put("publishedAt", date)
                            .put("addedAt", date)
                            .put("watched", false)
                            .put("watchLater", false),
                    )
                }
            }
        }
        val channelMarks = JSONArray()
        query("SELECT id,status,previous_status,deleted_at,batch_id FROM channel_state ORDER BY id") { c ->
            channelMarks.put(
                JSObject()
                    .put("id", c.getString(0))
                    .put("status", c.getString(1))
                    .put("previous_status", c.getString(2))
                    .put("deleted_at", c.getLong(3))
                    .put("batch_id", c.getString(4)),
            )
        }
        val videoMarks = JSONArray()
        query("SELECT id,deleted_at,batch_id,purged FROM video_state ORDER BY id") { c ->
            videoMarks.put(
                JSObject()
                    .put("id", c.getString(0))
                    .put("deleted_at", c.getLong(1))
                    .put("batch_id", c.getString(2))
                    .put("purged", c.getInt(3)),
            )
        }
        return PortableSnapshot(
            library = JSObject()
                .put("channels", raw.channels)
                .put("videos", raw.videos)
                .put("groups", raw.groups)
                .put("playlists", raw.playlists)
                .put("memberships", raw.memberships)
                .put("entries", raw.entries),
            management = JSObject().put("version", 1).put("channels", channelMarks).put("videos", videoMarks),
            playbackProgress = getPlaybackProgress().getJSONArray("progress"),
            media = media,
        )
    }

    private fun tableIds(table: String): Set<String> {
        val ids = mutableSetOf<String>()
        query("SELECT id FROM $table WHERE owner_id='local'") { c -> ids.add(c.getString(0)) }
        return ids
    }

    private fun parsePortableChannelMarks(
        management: JSONObject?,
        channelIds: Set<String>,
    ): List<PortableChannelMark> {
        if (management == null) return emptyList()
        if (exactInteger(management.opt("version"), "lifecycle version") != 1)
            throw IllegalArgumentException("Invalid lifecycle metadata.")
        val source = requiredArray(management, "channels")
        if (source.length() > 10_000) throw IllegalArgumentException("Invalid lifecycle metadata.")
        val seen = mutableSetOf<String>()
        val batches = mutableSetOf<String>()
        return (0 until source.length()).map { index ->
            val item = source.getJSONObject(index)
            val id = checkedChannelId(text(item, "id", 24))
            val status = text(item, "status", 16)
            val previous = text(item, "previous_status", 16)
            val deletedAt = safeLongNumber(item.opt("deleted_at"), "deleted_at")
            val batchId = batchIdentifier(item.opt("batch_id"), allowEmpty = true)
            if (!seen.add(id) || status !in listOf("followed", "unfollowed", "trashed", "purged") ||
                previous !in listOf("followed", "unfollowed") ||
                ((status == "trashed" || status == "purged") && (deletedAt == 0L || batchId.isEmpty())) ||
                (status != "purged" && id !in channelIds))
                throw IllegalArgumentException("Invalid channel lifecycle metadata.")
            if ((status == "trashed" || status == "purged") && !batches.add(batchId))
                throw IllegalArgumentException("Invalid shared channel batch.")
            PortableChannelMark(id, status, previous, deletedAt, batchId)
        }
    }

    private fun parsePortableVideoMarks(
        management: JSONObject?,
        videoIds: Set<String>,
        channelMarks: List<PortableChannelMark>,
        videoChannels: Map<String, String?>,
    ): List<PortableVideoMark> {
        if (management == null) return emptyList()
        val source = requiredArray(management, "videos")
        if (source.length() > 100_000) throw IllegalArgumentException("Invalid lifecycle metadata.")
        val seen = mutableSetOf<String>()
        val batches = channelMarks.filter { it.status == "trashed" || it.status == "purged" }
            .associate { it.batchId to it.id }
        return (0 until source.length()).map { index ->
            val item = source.getJSONObject(index)
            val id = checkedVideoId(text(item, "id", 11))
            val deletedAt = safeLongNumber(item.opt("deleted_at"), "deleted_at")
            val batchId = batchIdentifier(item.opt("batch_id"), allowEmpty = false)
            val purged = exactInteger(item.opt("purged"), "purged")
            if (!seen.add(id) || deletedAt == 0L || purged !in 0..1 || (purged == 0 && id !in videoIds))
                throw IllegalArgumentException("Invalid video lifecycle metadata.")
            val batchChannel = batches[batchId]
            if (batchChannel != null && videoChannels.containsKey(id) && videoChannels[id] != batchChannel)
                throw IllegalArgumentException("Invalid video channel batch.")
            PortableVideoMark(id, deletedAt, batchId, purged == 1)
        }
    }

    private fun parsePortableProgress(manifest: JSONObject, videoIds: Set<String>): List<JSONObject> {
        val source = if (!manifest.has("playbackProgress") || manifest.isNull("playbackProgress")) JSONArray()
            else requiredArray(manifest, "playbackProgress")
        if (source.length() > 100_000) throw IllegalArgumentException("Invalid playback progress.")
        val seen = mutableSetOf<String>()
        return (0 until source.length()).map { index ->
            val item = source.getJSONObject(index)
            val id = checkedVideoId(text(item, "id", 11))
            val position = finiteNumber(item.opt("position"), "position")
            val duration = finiteNumber(item.opt("duration"), "duration")
            val updatedAt = safeLongNumber(item.opt("updatedAt"), "updatedAt")
            if (!seen.add(id) || id !in videoIds || position < 0 || duration <= 0 || duration > 604800 || position > duration + 2)
                throw IllegalArgumentException("Invalid playback progress.")
            JSONObject().put("id", id).put("position", position).put("duration", duration).put("updatedAt", updatedAt)
        }
    }

    private fun validatePortableFiles(files: JSONArray, videoIds: Set<String>) {
        if (files.length() > 100_000) throw IllegalArgumentException("Invalid media manifest.")
        val seen = mutableSetOf<String>()
        for (index in 0 until files.length()) {
            val item = files.getJSONObject(index)
            val id = checkedVideoId(text(item, "id", 11))
            val title = text(item, "title", 500)
            val quality = exactInteger(item.opt("quality"), "quality")
            val bytes = safeLongNumber(item.opt("bytes"), "bytes")
            val digest = text(item, "sha256", 64)
            val filename = if (item.has("filename")) text(item, "filename", 120) else null
            if (!seen.add(id) || id !in videoIds || title.isEmpty() ||
                quality !in listOf(360, 720, 1080) || bytes <= 0 || bytes > 100_000_000_000L ||
                !Regex("^[a-f0-9]{64}$").matches(digest) ||
                (filename != null && safeDownloadFile(filename) == null))
                throw IllegalArgumentException("Invalid media entry.")
        }
    }

    private fun exactInteger(value: Any?, name: String): Int {
        val number = value as? Number ?: throw IllegalArgumentException("Invalid $name.")
        val double = number.toDouble()
        if (!double.isFinite() || double % 1.0 != 0.0 || double < Int.MIN_VALUE || double > Int.MAX_VALUE)
            throw IllegalArgumentException("Invalid $name.")
        return double.toInt()
    }

    private fun safeLongNumber(value: Any?, name: String): Long {
        val number = value as? Number ?: throw IllegalArgumentException("Invalid $name.")
        val double = number.toDouble()
        if (!double.isFinite() || double < 0 || double % 1.0 != 0.0 || double > 9_007_199_254_740_991.0)
            throw IllegalArgumentException("Invalid $name.")
        return double.toLong()
    }

    private fun finiteNumber(value: Any?, name: String): Double {
        val number = value as? Number ?: throw IllegalArgumentException("Invalid $name.")
        val double = number.toDouble()
        if (!double.isFinite()) throw IllegalArgumentException("Invalid $name.")
        return double
    }

    private fun batchIdentifier(value: Any?, allowEmpty: Boolean): String {
        val batch = value as? String ?: throw IllegalArgumentException("Invalid batch ID.")
        if (batch.length > 80 || (!allowEmpty && batch.isEmpty()) || !Regex("^[A-Za-z0-9_-]*$").matches(batch))
            throw IllegalArgumentException("Invalid batch ID.")
        return batch
    }

    private fun isNearlyComplete(position: Double, duration: Double) =
        position >= duration * 0.95 && duration - position <= 30

    private fun importLibraryPart(data: JSONObject, archive: Boolean = false) {
        val version = data.opt("version") as? Number
        if (data.opt("format") != "qanaaty" || version?.toDouble() != 1.0)
            throw IllegalArgumentException("Unsupported library backup.")
        val channels = requiredArray(data, "channels")
        val videos = requiredArray(data, "videos")
        val groups = requiredArray(data, "groups")
        val playlists = requiredArray(data, "playlists")
        val channelLimit = if (archive) 10_000 else 200
        val videoLimit = if (archive) 100_000 else 2000
        if (channels.length() > channelLimit ||
            videos.length() > videoLimit ||
            groups.length() > 100 || playlists.length() > 100)
            throw IllegalArgumentException("Library backup exceeds the allowed limit.")
        val parsedChannels = (0 until channels.length()).map { index ->
            val channel = channels.getJSONObject(index)
            ChannelRecord(
                checkedChannelId(text(channel, "id", 24)),
                text(channel, "title", 500),
                0,
            )
        }
        val parsedGroups = (0 until groups.length()).map { index ->
            val group = groups.getJSONObject(index)
            checkedIdentifier(text(group, "id", 80)) to text(group, "name", 100)
        }
        val parsedPlaylists = (0 until playlists.length()).map { index ->
            val playlist = playlists.getJSONObject(index)
            checkedIdentifier(text(playlist, "id", 80)) to text(playlist, "name", 100)
        }
        val parsedVideos = (0 until videos.length()).map { index ->
            val source = videos.getJSONObject(index)
            val channelId = when {
                !source.has("channelId") -> throw IllegalArgumentException("Missing channelId.")
                source.isNull("channelId") -> null
                else -> checkedChannelId(source.get("channelId") as? String
                    ?: throw IllegalArgumentException("Invalid channelId."))
            }
            checkedVideo(
                VideoRecord(
                    id = text(source, "id", 11),
                    title = text(source, "title", 500),
                    channelId = channelId,
                    channelTitle = text(source, "channelTitle", 200),
                    publishedAt = text(source, "publishedAt", 40),
                    addedAt = text(source, "addedAt", 40),
                    watched = jsonBoolean(source, "watched"),
                    watchLater = jsonBoolean(source, "watchLater"),
                    kind = source.optString("kind").takeUnless { it == "" || it == "null" },
                    datePrecision = source.optString("datePrecision").takeUnless { it == "" || it == "null" },
                    duration = optionalJsonInt(source, "duration"),
                ),
            )
        }
        ensureUnique(parsedChannels.map { it.id }, "channels")
        ensureUnique(parsedVideos.map { it.id }, "videos")
        ensureUnique(parsedGroups.map { it.first }, "groups")
        ensureUnique(parsedPlaylists.map { it.first }, "playlists")
        ensureCombinedLimit("channels", parsedChannels.map { it.id }.toSet(), if (archive) 10_000 else 200)
        ensureCombinedLimit("groups", parsedGroups.map { it.first }.toSet(), 100)
        ensureCombinedLimit("playlists", parsedPlaylists.map { it.first }.toSet(), 100)

        val channelIds = parsedChannels.map { it.id }.toSet()
        val groupIds = parsedGroups.map { it.first }.toSet()
        val videoIds = parsedVideos.map { it.id }.toSet()
        val playlistIds = parsedPlaylists.map { it.first }.toSet()
        val memberships = requiredArray(data, "memberships")
        val membershipLimit = if (archive) 100_000 else 2000
        if (memberships.length() > membershipLimit) throw IllegalArgumentException("Too many memberships.")
        val parsedMemberships = (0 until memberships.length()).map { index ->
            val item = memberships.getJSONObject(index)
            checkedIdentifier(text(item, "groupId", 80)) to checkedChannelId(text(item, "channelId", 24))
        }
        if (parsedMemberships.any { (groupId, channelId) -> groupId !in groupIds || channelId !in channelIds })
            throw IllegalArgumentException("Backup has memberships without matching groups or channels.")

        val entries = requiredArray(data, "entries")
        val entryLimit = if (archive) 200_000 else 5000
        if (entries.length() > entryLimit) throw IllegalArgumentException("Too many playlist entries.")
        val parsedEntries = (0 until entries.length()).map { index ->
            val item = entries.getJSONObject(index)
            val position = safeNonNegativeLong(item, "position")
            Triple(
                checkedIdentifier(text(item, "playlistId", 80)),
                checkedVideoId(text(item, "videoId", 11)),
                position,
            )
        }
        if (parsedEntries.any { (playlistId, videoId, _) -> playlistId !in playlistIds || videoId !in videoIds })
            throw IllegalArgumentException("Backup has playlist entries without matching playlists or videos.")

        for (channel in parsedChannels) {
            writableDatabase().execSQL(
                "INSERT INTO channels(owner_id,id,title,last_fetched) VALUES ('local',?,?,0) ON CONFLICT(owner_id,id) DO NOTHING",
                arrayOf<Any?>(channel.id, channel.title),
            )
        }
        for ((id, name) in parsedGroups) {
            writableDatabase().execSQL(
                "INSERT INTO groups(owner_id,id,name) VALUES ('local',?,?) ON CONFLICT(owner_id,id) DO NOTHING",
                arrayOf<Any?>(id, name),
            )
        }
        for ((id, name) in parsedPlaylists) {
            writableDatabase().execSQL(
                "INSERT INTO playlists(owner_id,id,name) VALUES ('local',?,?) ON CONFLICT(owner_id,id) DO NOTHING",
                arrayOf<Any?>(id, name),
            )
        }
        parsedVideos.forEach(::saveImportedVideo)
        for ((group, channel) in parsedMemberships) {
            writableDatabase().execSQL(
                "INSERT INTO memberships(owner_id,group_id,channel_id) VALUES ('local',?,?) ON CONFLICT DO NOTHING",
                arrayOf<Any?>(group, channel),
            )
        }
        for ((playlist, video, position) in parsedEntries) {
            writableDatabase().execSQL(
                "INSERT INTO entries(owner_id,playlist_id,video_id,position) VALUES ('local',?,?,?) ON CONFLICT DO NOTHING",
                arrayOf<Any?>(playlist, video, position),
            )
        }
    }

    private fun ensureUnique(values: List<String>, name: String) {
        if (values.toSet().size != values.size)
            throw IllegalArgumentException("Backup contains duplicate $name IDs.")
    }

    private fun requiredArray(source: JSONObject, key: String): JSONArray =
        source.optJSONArray(key) ?: throw IllegalArgumentException("Invalid $key.")

    private fun ensureCombinedLimit(table: String, incoming: Set<String>, maximum: Int) {
        val existing = mutableSetOf<String>()
        query("SELECT id FROM $table WHERE owner_id='local'") { c -> existing.add(c.getString(0)) }
        if ((existing + incoming).size > maximum)
            throw IllegalArgumentException("Library backup exceeds the allowed combined limit.")
    }

    private fun jsonBoolean(source: JSONObject, key: String): Boolean {
        val value = source.opt(key)
        return value as? Boolean ?: throw IllegalArgumentException("Invalid $key.")
    }

    private fun optionalJsonInt(source: JSONObject, key: String): Int? {
        if (!source.has(key) || source.isNull(key)) return null
        val value = source.get(key) as? Number ?: throw IllegalArgumentException("Invalid $key.")
        val number = value.toDouble()
        if (!number.isFinite() || number % 1.0 != 0.0 || number < Int.MIN_VALUE || number > Int.MAX_VALUE)
            throw IllegalArgumentException("Invalid $key.")
        return number.toInt()
    }

    private fun safeNonNegativeLong(source: JSONObject, key: String): Long {
        val value = source.opt(key) as? Number ?: throw IllegalArgumentException("Invalid $key.")
        val number = value.toDouble()
        if (!number.isFinite() || number < 0 || number % 1.0 != 0.0 || number > 9007199254740991.0)
            throw IllegalArgumentException("Invalid $key.")
        return number.toLong()
    }

    private fun saveImportedVideo(video: VideoRecord) {
        writableDatabase().execSQL(
            "INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at,watched,watch_later,kind,date_precision,duration_seconds) VALUES ('local',?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET watched=MAX(videos.watched,excluded.watched),watch_later=MAX(videos.watch_later,excluded.watch_later),kind=COALESCE(videos.kind,excluded.kind),duration_seconds=COALESCE(videos.duration_seconds,excluded.duration_seconds)",
            arrayOf<Any?>(video.id, video.title, video.channelId, video.channelTitle, video.publishedAt, video.addedAt, if (video.watched) 1 else 0, if (video.watchLater) 1 else 0, video.kind, video.datePrecision, video.duration),
        )
    }

    private fun preferencesUnlocked(): JSObject {
        fun pref(key: String, fallback: String) = scalarString("SELECT value FROM preferences WHERE key=?", key) ?: fallback
        val mode = pref("playbackMode", "hardware")
        val quality = pref("playbackQuality", "360").toIntOrNull()?.takeIf { it in listOf(0, 360, 480, 720, 1080) } ?: 360
        val scale = pref("textScale", "100").takeIf { it in listOf("100", "125", "150", "200") } ?: "100"
        return JSObject()
            .put("language", pref("language", "ar").takeIf { it == "ar" || it == "en" } ?: "ar")
            .put("playbackMode", mode.takeIf { it == "compatible" || it == "hardware" } ?: "hardware")
            .put("activePlaybackMode", mode.takeIf { it == "compatible" || it == "hardware" } ?: "hardware")
            .put("playbackQuality", quality)
            .put("playerBackend", pref("playerBackend", "custom").takeIf { it == "youtube" || it == "custom" } ?: "custom")
            .put("theme", pref("theme", "dark").takeIf { it == "dark" || it == "light" || it == "system" } ?: "dark")
            .put("textScale", scale)
            .put("highContrast", pref("highContrast", "false") == "true")
            .put("reduceMotion", pref("reduceMotion", "false") == "true")
            .put("strongFocus", pref("strongFocus", "false") == "true")
    }

    private fun downloadsUnlocked(): JSObject {
        val downloads = JSONArray()
        query("SELECT id,title,status,progress,filename,bytes,quality,created,error FROM downloads ORDER BY created DESC") { c ->
            val id = c.getString(0)
            val video = videoById(id) ?: VideoRecord(
                id = id,
                title = c.getString(1),
                channelId = null,
                channelTitle = "Unknown channel",
                publishedAt = Instant.ofEpochMilli(c.getLong(7)).toString(),
                addedAt = Instant.ofEpochMilli(c.getLong(7)).toString(),
            )
            downloads.put(
                JSObject()
                    .put("id", id)
                    .put("title", c.getString(1))
                    .put("status", c.getString(2))
                    .put("progress", c.getDouble(3))
                    .put("filename", c.getStringOrNull(4) ?: JSONObject.NULL)
                    .put("bytes", c.getLong(5))
                    .put("quality", c.getInt(6))
                    .put("created", c.getLong(7))
                    .put("error", c.getString(8))
                    .put("video", video.toJson()),
            )
        }
        return JSObject().put("downloads", downloads)
    }

    private fun storageUnlocked(): JSObject {
        var completeBytes = 0L
        var completeCount = 0
        var stoppedBytes = 0L
        val stoppedIds = JSONArray()
        query("SELECT id,status,filename FROM downloads") { c ->
            val status = c.getString(1)
            val file = safeDownloadFile(c.getStringOrNull(2))
            if (status == "complete" && file?.isFile == true) {
                completeCount++
                completeBytes += file.length()
            } else if (status == "failed" || status == "cancelled") {
                stoppedIds.put(c.getString(0))
                if (file?.isFile == true) stoppedBytes += file.length()
            }
        }
        return JSObject()
            .put("dataDir", helper.readableDatabase.path)
            .put("mediaDir", downloadsDirectory.absolutePath)
            .put("completeBytes", completeBytes)
            .put("completeCount", completeCount)
            .put("stoppedBytes", stoppedBytes)
            .put("stoppedIds", stoppedIds)
            .put("backupCount", 0)
            .put("backupBytes", 0)
            .put("canOpenFolders", false)
    }

    private fun videoById(id: String): VideoRecord? {
        var video: VideoRecord? = null
        query("SELECT id,title,channel_id,channel_title,published_at,added_at,watched,watch_later,kind,date_precision,duration_seconds FROM videos WHERE owner_id='local' AND id=?", id) { c ->
            video = VideoRecord(
                id = c.getString(0), title = c.getString(1), channelId = c.getStringOrNull(2),
                channelTitle = c.getString(3), publishedAt = c.getString(4), addedAt = c.getString(5),
                watched = c.getInt(6) == 1, watchLater = c.getInt(7) == 1, kind = c.getStringOrNull(8),
                datePrecision = c.getStringOrNull(9), duration = c.getIntOrNull(10),
            )
        }
        return video
    }

    private fun saveVideoUnlocked(video: VideoRecord) {
        writableDatabase().execSQL(
            "INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at,watched,watch_later,kind,date_precision,duration_seconds) VALUES ('local',?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,channel_id=COALESCE(excluded.channel_id,videos.channel_id),channel_title=excluded.channel_title,kind=COALESCE(excluded.kind,videos.kind),duration_seconds=COALESCE(excluded.duration_seconds,videos.duration_seconds),published_at=CASE WHEN excluded.date_precision IS NULL OR videos.date_precision IS NOT NULL THEN excluded.published_at ELSE videos.published_at END,date_precision=CASE WHEN excluded.date_precision IS NULL OR videos.date_precision IS NOT NULL THEN excluded.date_precision ELSE videos.date_precision END",
            arrayOf<Any?>(video.id, video.title, video.channelId, video.channelTitle, video.publishedAt, video.addedAt, if (video.watched) 1 else 0, if (video.watchLater) 1 else 0, video.kind, video.datePrecision, video.duration),
        )
    }

    private fun preservePlaylistMetadata(video: VideoRecord): VideoRecord {
        val existing = videoById(video.id) ?: return video
        val hasKnownDate = existing.publishedAt != "1970-01-01T00:00:00.000Z" &&
            existing.datePrecision != "unknown"
        return video.copy(
            title = if (video.title == video.id) existing.title else video.title,
            channelId = video.channelId ?: existing.channelId,
            channelTitle = if (video.channelTitle == "YouTube") existing.channelTitle else video.channelTitle,
            publishedAt = if (video.datePrecision == "unknown" && hasKnownDate) existing.publishedAt else video.publishedAt,
            datePrecision = if (video.datePrecision == "unknown" && hasKnownDate) existing.datePrecision else video.datePrecision,
            kind = video.kind ?: existing.kind,
            duration = video.duration ?: existing.duration,
        )
    }

    private fun checkedChannel(channel: ChannelRecord): ChannelRecord {
        return ChannelRecord(checkedChannelId(channel.id), text(channel.title, 500), channel.lastFetched)
    }

    private fun checkedVideo(video: VideoRecord): VideoRecord {
        val id = checkedVideoId(video.id)
        val channel = video.channelId?.let { checkedChannelId(it) }
        if (video.kind != null && video.kind !in listOf("video", "short"))
            throw IllegalArgumentException("Invalid video kind.")
        if (video.datePrecision != null && video.datePrecision !in listOf("approximate", "unknown"))
            throw IllegalArgumentException("Invalid date precision.")
        if (video.duration != null && video.duration !in 1..604800)
            throw IllegalArgumentException("Invalid video duration.")
        return video.copy(
            id = id,
            title = text(video.title, 500),
            channelId = channel,
            channelTitle = text(video.channelTitle, 200),
            publishedAt = date(video.publishedAt),
            addedAt = date(video.addedAt),
        )
    }

    private fun checkedChannelId(id: String) =
        id.takeIf { CHANNEL_ID.matches(it) } ?: throw IllegalArgumentException("Invalid channel ID.")

    private fun checkedVideoId(id: String) =
        id.takeIf { VIDEO_ID.matches(it) } ?: throw IllegalArgumentException("Invalid video ID.")

    private fun checkedIdentifier(id: String) =
        id.takeIf { it.length in 1..80 && IDENTIFIER.matches(it) }
            ?: throw IllegalArgumentException("Invalid identifier.")

    private fun date(input: String): String {
        if (input.length > 40) throw IllegalArgumentException("Invalid date.")
        return try {
            Instant.parse(input).toString()
        } catch (_: Exception) {
            throw IllegalArgumentException("Invalid date.")
        }
    }

    private fun text(input: String, maximum: Int): String =
        input.trim().takeIf { it.isNotEmpty() && it.length <= maximum }
            ?: throw IllegalArgumentException("Text length must be from 1 to $maximum.")

    private fun text(obj: JSONObject, key: String, maximum: Int): String {
        if (!obj.has(key) || obj.isNull(key)) throw IllegalArgumentException("Missing $key.")
        return text(obj.get(key) as? String ?: throw IllegalArgumentException("Invalid $key."), maximum)
    }

    private fun preferenceString(value: Any?, choices: Set<String>): String {
        val text = value as? String ?: invalidPreference()
        if (text !in choices) invalidPreference()
        return text
    }

    private fun invalidPreference(): Nothing = throw IllegalArgumentException("Invalid preference.")

    private fun putPreference(key: String, value: String) {
        writableDatabase().execSQL(
            "INSERT INTO preferences(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            arrayOf<Any?>(key, value),
        )
    }

    private fun requireExists(table: String, id: String) {
        if (!exists(table, id)) throw IllegalArgumentException("Item not found in your library.")
    }

    private fun exists(table: String, id: String): Boolean =
        scalar("SELECT COUNT(*) FROM $table WHERE owner_id='local' AND id=?", id) > 0

    private fun channelStatus(id: String): String? = scalarString("SELECT status FROM channel_state WHERE id=?", id)

    private fun channelMark(id: String): ChannelMark? {
        var mark: ChannelMark? = null
        query("SELECT status,previous_status,deleted_at,batch_id FROM channel_state WHERE id=?", id) { c ->
            mark = ChannelMark(c.getString(0), c.getString(1), c.getLong(2), c.getString(3))
        }
        return mark
    }

    private fun videoMarkExists(id: String): Boolean = scalar("SELECT COUNT(*) FROM video_state WHERE id=?", id) > 0
    private fun videoPurged(id: String): Boolean = scalar("SELECT COALESCE(MAX(purged),0) FROM video_state WHERE id=?", id) == 1L
    private fun entryPosition(playlistId: String, videoId: String): Long? = scalarNullable("SELECT position FROM entries WHERE owner_id='local' AND playlist_id=? AND video_id=?", playlistId, videoId)

    private fun compactPlaylist(playlistId: String) {
        val rows = mutableListOf<String>()
        query("SELECT video_id FROM entries WHERE owner_id='local' AND playlist_id=? ORDER BY position,rowid", playlistId) { c -> rows.add(c.getString(0)) }
        rows.forEachIndexed { index, id ->
            writableDatabase().execSQL("UPDATE entries SET position=? WHERE owner_id='local' AND playlist_id=? AND video_id=?", arrayOf<Any?>(index, playlistId, id))
        }
    }

    private fun downloadRow(id: String): JSONObject? {
        var row: JSONObject? = null
        query("SELECT id,title,status,progress,filename,bytes,quality,created,error FROM downloads WHERE id=?", id) { c ->
            row = JSObject().put("id", c.getString(0)).put("title", c.getString(1)).put("status", c.getString(2)).put("progress", c.getDouble(3)).put("filename", c.getStringOrNull(4) ?: JSONObject.NULL).put("bytes", c.getLong(5)).put("quality", c.getInt(6)).put("created", c.getLong(7)).put("error", c.getString(8))
        }
        return row
    }

    private fun removeDownloadFiles(filename: String?) {
        val file = safeDownloadFile(filename) ?: return
        if (file.exists() && !file.delete()) throw IllegalStateException("Unable to remove downloaded file.")
    }

    private fun removePartialDownload(id: String) {
        val file = downloadPartialFile(id)
        if (file.exists() && !file.delete()) throw IllegalStateException("Unable to remove the partial download.")
    }

    private fun safeDownloadFile(filename: String?): File? {
        if (filename.isNullOrBlank() || File(filename).name != filename) return null
        val file = File(downloadsDirectory, filename)
        return file.takeIf { it.canonicalFile.parentFile == downloadsDirectory.canonicalFile }
    }

    private fun query(sql: String, vararg args: Any?, consume: (android.database.Cursor) -> Unit) {
        val cursor = writableDatabase().rawQuery(sql, args.map { it?.toString() }.toTypedArray())
        cursor.use { while (it.moveToNext()) consume(it) }
    }

    private fun jsonArray(sql: String, consume: (android.database.Cursor) -> JSONObject): JSONArray {
        val output = JSONArray()
        val cursor = writableDatabase().rawQuery(sql, null)
        cursor.use { while (it.moveToNext()) output.put(consume(it)) }
        return output
    }

    private fun scalar(sql: String, vararg args: Any?): Long {
        val cursor = writableDatabase().rawQuery(sql, args.map { it?.toString() }.toTypedArray())
        cursor.use { return if (it.moveToFirst()) it.getLong(0) else 0L }
    }

    private fun scalarNullable(sql: String, vararg args: Any?): Long? {
        val cursor = writableDatabase().rawQuery(sql, args.map { it?.toString() }.toTypedArray())
        cursor.use { return if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }
    }

    private fun scalarString(sql: String, vararg args: Any?): String? {
        val cursor = writableDatabase().rawQuery(sql, args.map { it?.toString() }.toTypedArray())
        cursor.use { return if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null }
    }

    private fun writableDatabase(): SQLiteDatabase = helper.writableDatabase

    private inline fun <T> read(block: () -> T): T = lock.withLock(block)

    private inline fun <T> write(crossinline block: () -> T): T = lock.withLock {
        val db = writableDatabase()
        db.beginTransaction()
        try {
            val result = block()
            db.setTransactionSuccessful()
            result
        } finally {
            db.endTransaction()
        }
    }

    private data class RawState(
        val channels: JSONArray,
        val videos: JSONArray,
        val groups: JSONArray,
        val playlists: JSONArray,
        val memberships: JSONArray,
        val entries: JSONArray,
    ) {
        fun channelsObject(id: String): JSONObject? {
            for (index in 0 until channels.length()) {
                val channel = channels.getJSONObject(index)
                if (channel.getString("id") == id) return JSONObject(channel.toString())
            }
            return null
        }
    }

    private data class ChannelMark(val status: String, val previousStatus: String, val deletedAt: Long, val batchId: String)
    private data class VideoMark(val deletedAt: Long, val batchId: String, val purged: Boolean)
    private data class PortableChannelMark(
        val id: String,
        val status: String,
        val previousStatus: String,
        val deletedAt: Long,
        val batchId: String,
    )
    private data class PortableVideoMark(
        val id: String,
        val deletedAt: Long,
        val batchId: String,
        val purged: Boolean,
    )

    companion object {
        private val CHANNEL_ID = Regex("^UC[A-Za-z0-9_-]{22}$")
        private val VIDEO_ID = Regex("^[A-Za-z0-9_-]{11}$")
        private val IDENTIFIER = Regex("^[A-Za-z0-9_-]+$")
    }
}

private fun android.database.Cursor.getStringOrNull(index: Int): String? =
    if (isNull(index)) null else getString(index)

private fun android.database.Cursor.getIntOrNull(index: Int): Int? =
    if (isNull(index)) null else getInt(index)

private fun JSObject.putOptional(key: String, value: Any?): JSObject =
    if (value == null) this else put(key, value)

private fun VideoRecord.toJson(): JSObject = JSObject()
    .put("id", id)
    .put("title", title)
    .put("channelId", channelId ?: JSONObject.NULL)
    .put("channelTitle", channelTitle)
    .put("publishedAt", publishedAt)
    .put("addedAt", addedAt)
    .put("watched", watched)
    .put("watchLater", watchLater)
    .putOptional("kind", kind)
    .putOptional("datePrecision", datePrecision)
    .putOptional("duration", duration)
