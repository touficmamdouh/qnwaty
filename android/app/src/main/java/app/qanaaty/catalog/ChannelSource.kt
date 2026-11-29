package app.qanaaty.catalog

import app.qanaaty.library.ChannelRecord
import app.qanaaty.library.VideoRecord
import org.json.JSONObject
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.time.Instant

data class ChannelPage(
    val channel: ChannelRecord,
    val videos: List<VideoRecord>,
    val nextPage: String?,
)

object ChannelSource {
    const val FETCH_WINDOW = 100
    const val VIDEO_LIMIT = 20
    private const val UNKNOWN_DATE = "1970-01-01T00:00:00.000Z"
    private val channelIdPattern = Regex("^UC[A-Za-z0-9_-]{22}$")
    private val videoIdPattern = Regex("^[A-Za-z0-9_-]{11}$")
    private val handlePattern = Regex("^@[\\p{L}\\p{N}_.-]{3,30}$")
    private val allowedHosts = setOf("youtube.com", "www.youtube.com", "m.youtube.com")

    fun urlForInput(raw: String): String {
        val input = raw.trim()
        if (channelIdPattern.matches(input)) return channelUrl(input)
        if (handlePattern.matches(input)) return handleUrl(input)

        val uri = try {
            URI(input)
        } catch (_: Exception) {
            throw IllegalArgumentException("invalid-channel")
        }
        if (uri.scheme != "https" || uri.host?.lowercase() !in allowedHosts ||
            uri.userInfo != null || uri.port != -1 || uri.fragment != null
        ) throw IllegalArgumentException("invalid-channel")

        val parts = uri.path.split('/').filter(String::isNotEmpty)
        val path = when {
            parts.size in 2..3 && parts[0] == "channel" && channelIdPattern.matches(parts[1]) &&
                (parts.size == 2 || parts[2] == "videos") -> channelUrl(parts[1])
            parts.size in 1..2 -> {
                val handle = try {
                    URLDecoder.decode(parts[0], StandardCharsets.UTF_8.name())
                } catch (_: Exception) {
                    throw IllegalArgumentException("invalid-channel")
                }
                if (!handlePattern.matches(handle) || (parts.size == 2 && parts[1] != "videos"))
                    throw IllegalArgumentException("invalid-channel")
                handleUrl(handle)
            }
            else -> throw IllegalArgumentException("invalid-channel")
        }
        return path
    }

    fun parseCatalog(catalog: JSONObject, expectedChannelId: String? = null): ChannelPage {
        val channelId = catalog.optString("channel_id").takeIf(channelIdPattern::matches)
            ?: catalog.optString("uploader_id").takeIf(channelIdPattern::matches)
            ?: throw IllegalArgumentException("invalid-catalog")
        if (expectedChannelId != null && channelId != expectedChannelId)
            throw IllegalArgumentException("invalid-catalog")

        val title = catalog.optString("title").trim().take(200).ifEmpty { channelId }
        val source = catalog.optJSONArray("entries") ?: throw IllegalArgumentException("invalid-catalog")
        if (source.length() > FETCH_WINDOW)
            throw IllegalArgumentException("invalid-catalog")

        val channel = ChannelRecord(channelId, title, 0)
        val seen = mutableSetOf<String>()
        val videos = mutableListOf<VideoRecord>()
        for (index in 0 until source.length()) {
            val entry = source.optJSONObject(index) ?: continue
            val id = entry.optString("id")
            if (!videoIdPattern.matches(id) || !seen.add(id) || isShortEntry(entry) || isUnavailableEntry(entry)) continue
            videos.add(
                VideoRecord(
                    id = id,
                    title = entry.optString("title").trim().take(500).ifEmpty { id },
                    channelId = channelId,
                    channelTitle = title,
                    publishedAt = publishedAt(entry.opt("timestamp")),
                    addedAt = Instant.now().toString(),
                    kind = "video",
                    datePrecision = if (timestampOrNull(entry.opt("timestamp")) == null) "unknown" else "approximate",
                    duration = durationOrNull(entry.opt("duration")),
                ),
            )
            if (videos.size == VIDEO_LIMIT) break
        }

        val count = integer(catalog.opt("playlist_count"))
        val nextPage = count?.takeIf { it > FETCH_WINDOW }?.let { FETCH_WINDOW.toString() }
        return ChannelPage(channel, videos, nextPage)
    }

    private fun channelUrl(id: String) = "https://www.youtube.com/channel/$id/videos"
    private fun handleUrl(handle: String) = "https://www.youtube.com/$handle/videos"

    internal fun isShortEntry(entry: JSONObject): Boolean {
        if (entry.optString("kind") == "short" || entry.optBoolean("is_short", false)) return true
        return listOf("url", "webpage_url").any { key ->
            val raw = entry.optString(key)
            if (raw.isEmpty()) return@any false
            try {
                val url = URI("https://www.youtube.com").resolve(raw)
                url.host?.lowercase() in allowedHosts &&
                    Regex("^/shorts/[A-Za-z0-9_-]{11}(?:/|$)").containsMatchIn(url.path)
            } catch (_: Exception) {
                false
            }
        }
    }

    internal fun isUnavailableEntry(entry: JSONObject): Boolean {
        val availability = entry.optString("availability")
        return availability.isNotEmpty() && availability !in setOf("public", "unlisted")
    }

    internal fun timestampOrNull(value: Any?): Long? {
        val number = value as? Number ?: return null
        val seconds = number.toDouble()
        if (!seconds.isFinite() || seconds <= 0 || seconds > 8_640_000_000.0 || seconds % 1.0 != 0.0)
            return null
        return seconds.toLong()
    }

    internal fun publishedAt(value: Any?): String = timestampOrNull(value)?.let {
        try {
            Instant.ofEpochSecond(it).toString()
        } catch (_: Exception) {
            null
        }
    } ?: UNKNOWN_DATE

    internal fun durationOrNull(value: Any?): Int? {
        val number = value as? Number ?: return null
        val seconds = number.toDouble()
        if (!seconds.isFinite() || seconds <= 0 || seconds > 604_800 || seconds % 1.0 != 0.0)
            return null
        return seconds.toInt()
    }

    private fun integer(value: Any?): Int? {
        val number = value as? Number ?: return null
        val count = number.toDouble()
        if (!count.isFinite() || count < 0 || count > Int.MAX_VALUE || count % 1.0 != 0.0)
            return null
        return count.toInt()
    }
}
