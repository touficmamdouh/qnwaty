package app.qanaaty.catalog

import app.qanaaty.library.VideoRecord
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.time.Instant

data class PlaylistSnapshot(
    val title: String,
    val videos: List<VideoRecord>,
    val skippedCount: Int,
)

object PlaylistSource {
    const val MAX_ENTRIES = 10_000
    const val FETCH_LIMIT = MAX_ENTRIES + 1
    private const val UNKNOWN_DATE = "1970-01-01T00:00:00.000Z"
    private val videoIdPattern = Regex("^[A-Za-z0-9_-]{11}$")
    private val channelIdPattern = Regex("^UC[A-Za-z0-9_-]{22}$")
    private val playlistIdPattern = Regex("^[A-Za-z0-9_-]{2,100}$")
    private val allowedHosts = setOf("youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be")

    fun canonicalPlaylistUrl(input: String): String {
        if (input.length > 2000) throw IllegalArgumentException("invalid-playlist")
        val uri = try {
            URI(input.trim())
        } catch (_: Exception) {
            throw IllegalArgumentException("invalid-playlist")
        }
        if (uri.scheme != "https" || uri.host?.lowercase() !in allowedHosts ||
            uri.userInfo != null || uri.port != -1 || uri.fragment != null
        ) throw IllegalArgumentException("invalid-playlist")

        val values = mutableListOf<String>()
        for (part in uri.rawQuery.orEmpty().split('&')) {
            if (part.isEmpty()) continue
            val separator = part.indexOf('=')
            val rawKey = if (separator < 0) part else part.substring(0, separator)
            val rawValue = if (separator < 0) "" else part.substring(separator + 1)
            val key = decode(rawKey)
            if (key == "list") values.add(decode(rawValue))
        }
        if (values.size != 1 || !playlistIdPattern.matches(values.single()))
            throw IllegalArgumentException("invalid-playlist")
        return "https://www.youtube.com/playlist?list=${values.single()}"
    }

    fun parseCatalog(catalog: JSONObject): PlaylistSnapshot {
        val availability = catalog.optString("availability")
        if (availability.isNotEmpty() && availability !in setOf("public", "unlisted"))
            throw IllegalArgumentException("invalid-playlist")
        val title = catalog.optString("title").trim().take(500)
            .takeIf(String::isNotEmpty) ?: throw IllegalArgumentException("invalid-playlist")
        val entries = catalog.optJSONArray("entries") ?: throw IllegalArgumentException("invalid-playlist")
        if (entries.length() > MAX_ENTRIES) throw IllegalArgumentException("playlist-too-large")

        val seen = mutableSetOf<String>()
        val videos = mutableListOf<VideoRecord>()
        var skipped = 0
        for (index in 0 until entries.length()) {
            val entry = entries.optJSONObject(index)
            if (entry == null) {
                skipped++
                continue
            }
            val id = entry.optString("id")
            if (!videoIdPattern.matches(id)) {
                skipped++
                continue
            }
            if (id in seen) continue
            if (ChannelSource.isShortEntry(entry) || ChannelSource.isUnavailableEntry(entry)) {
                skipped++
                continue
            }
            seen.add(id)

            val timestamp = ChannelSource.timestampOrNull(entry.opt("timestamp"))
            val channelId = sequenceOf("channel_id", "uploader_id")
                .map(entry::optString)
                .firstOrNull(channelIdPattern::matches)
            val channelTitle = sequenceOf("channel", "uploader")
                .map(entry::optString)
                .map(String::trim)
                .firstOrNull(String::isNotEmpty)
                ?.take(200) ?: "YouTube"
            val kind = when {
                entry.optString("kind") == "video" -> "video"
                entry.opt("is_short") == false -> "video"
                else -> null
            }
            videos.add(
                VideoRecord(
                    id = id,
                    title = entry.optString("title").trim().take(500).ifEmpty { id },
                    channelId = channelId,
                    channelTitle = channelTitle,
                    publishedAt = timestamp?.let(ChannelSource::publishedAt) ?: UNKNOWN_DATE,
                    addedAt = Instant.now().toString(),
                    kind = kind,
                    datePrecision = if (timestamp == null) "unknown" else "approximate",
                    duration = ChannelSource.durationOrNull(entry.opt("duration")),
                ),
            )
        }

        return PlaylistSnapshot(title, videos, skipped)
    }

    private fun decode(value: String): String = try {
        URLDecoder.decode(value, StandardCharsets.UTF_8.name())
    } catch (_: Exception) {
        throw IllegalArgumentException("invalid-playlist")
    }
}
