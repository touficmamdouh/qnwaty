package app.qanaaty.catalog

import app.qanaaty.library.ChannelRecord
import app.qanaaty.library.LibraryRepository
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject

class CatalogService(
    private val repository: LibraryRepository,
    private val extractor: CatalogExtractor,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    fun addChannel(command: JSONObject): JSObject {
        val language = language()
        val input = command.optString("input").trim()
        val url = try {
            if (input.isEmpty() || input.length > 500) throw IllegalArgumentException()
            ChannelSource.urlForInput(input)
        } catch (_: Exception) {
            throw IllegalArgumentException(message(language, "invalid-channel"))
        }
        val page = readChannel(url, language)
        return repository.addCatalogChannel(
            page.channel.copy(lastFetched = clock()),
            page.videos,
            command.optJSONArray("groupIds"),
        )
    }

    fun refreshChannels(ids: JSONArray?, force: Boolean): JSObject {
        val language = language()
        if (ids == null || ids.length() > MAX_REFRESH_BATCH)
            throw IllegalArgumentException(message(language, "invalid-selection"))
        val requested = (0 until ids.length()).map { index ->
            val id = ids.optString(index)
            if (!CHANNEL_ID.matches(id)) throw IllegalArgumentException(message(language, "invalid-selection"))
            id
        }.distinct()
        val before = repository.loadLibrary()
        val state = before.optJSONObject("state") ?: throw IllegalStateException(message(language, "refresh-failed"))
        val management = before.optJSONObject("management") ?: JSONObject()
        val statuses = management.optJSONObject("channels") ?: JSONObject()
        val channels = mutableMapOf<String, JSONObject>()
        val sourceChannels = state.optJSONArray("channels") ?: JSONArray()
        for (index in 0 until sourceChannels.length()) {
            val channel = sourceChannels.optJSONObject(index) ?: continue
            channels[channel.optString("id")] = channel
        }
        for (id in requested) {
            if (channels[id] == null || statuses.optString(id) != "followed")
                throw IllegalArgumentException(message(language, "followed-only"))
        }

        var failed = false
        for (id in requested) {
            val previous = channels.getValue(id)
            val lastFetched = previous.optLong("lastFetched", 0L)
            if (!force && lastFetched > 0 && clock() - lastFetched in 0 until REFRESH_COOLDOWN_MS) continue
            try {
                val page = readChannel(ChannelSource.urlForInput(id), language, id)
                repository.saveChannel(page.channel.copy(lastFetched = clock()), page.videos)
            } catch (_: Exception) {
                failed = true
            }
        }

        val result = repository.loadLibrary()
        if (failed) result.put("warnings", JSONArray().put(message(language, "some-refresh-failed")))
        return result
    }

    fun importYouTubePlaylist(input: String): JSObject {
        val language = language()
        val url = try {
            PlaylistSource.canonicalPlaylistUrl(input)
        } catch (_: Exception) {
            throw IllegalArgumentException(message(language, "invalid-playlist"))
        }
        val catalog = try {
            extractor.extract(url, "playlist", 1, PlaylistSource.FETCH_LIMIT)
        } catch (_: Exception) {
            throw IllegalArgumentException(message(language, "playlist-failed"))
        }
        val snapshot = try {
            PlaylistSource.parseCatalog(catalog)
        } catch (error: IllegalArgumentException) {
            val key = if (error.message == "playlist-too-large") "playlist-too-large" else "playlist-failed"
            throw IllegalArgumentException(message(language, key))
        } catch (_: Exception) {
            throw IllegalArgumentException(message(language, "playlist-failed"))
        }
        return repository.importYouTubePlaylistSnapshot(snapshot.title, snapshot.videos, snapshot.skippedCount)
    }

    private fun readChannel(url: String, language: String, expectedId: String? = null): ChannelPage {
        try {
            val catalog = extractor.extract(url, "channel", 1, ChannelSource.FETCH_WINDOW)
            return ChannelSource.parseCatalog(catalog, expectedId)
        } catch (_: Exception) {
            throw IllegalArgumentException(message(language, "refresh-failed"))
        }
    }

    private fun language(): String = repository.getPreferences().optString("language", "ar")

    private fun message(language: String, key: String): String = if (language == "en") {
        when (key) {
            "invalid-channel" -> "Enter a valid YouTube channel link or channel ID."
            "invalid-selection" -> "Select up to three channels to refresh."
            "followed-only" -> "Only followed channels can be refreshed."
            "some-refresh-failed" -> "Some channels could not be refreshed. Your library is preserved; retry the refresh."
            "invalid-playlist" -> "Use a public or unlisted YouTube playlist link."
            "playlist-too-large" -> "The YouTube playlist exceeds the 10,000 video limit."
            "playlist-failed" -> "Could not import this YouTube playlist. Check the link and connection, then try again."
            else -> "Could not refresh channel videos. Your existing library is saved; try again."
        }
    } else {
        when (key) {
            "invalid-channel" -> "أدخل رابط قناة YouTube أو معرّف قناة صحيحًا."
            "invalid-selection" -> "اختر حتى ثلاث قنوات للتحديث."
            "followed-only" -> "يمكن تحديث القنوات التي تتابعها فقط."
            "some-refresh-failed" -> "تعذّر تحديث بعض القنوات. مكتبتك محفوظة؛ حاول التحديث مرة أخرى."
            "invalid-playlist" -> "استخدم رابط قائمة YouTube عامة أو غير مدرجة."
            "playlist-too-large" -> "قائمة YouTube أكبر من الحد المسموح (10,000 فيديو)."
            "playlist-failed" -> "تعذّر استيراد قائمة YouTube. تحقق من الرابط والاتصال ثم حاول مرة أخرى."
            else -> "تعذّر جلب فيديوهات القناة. مكتبتك الحالية محفوظة؛ حاول مرة أخرى."
        }
    }

    companion object {
        private const val MAX_REFRESH_BATCH = 3
        private const val REFRESH_COOLDOWN_MS = 15 * 60 * 1000L
        private val CHANNEL_ID = Regex("^UC[A-Za-z0-9_-]{22}$")
    }
}
