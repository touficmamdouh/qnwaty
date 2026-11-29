package app.qanaaty.media

import org.json.JSONObject
import java.net.URI

data class ResolvedSource(
    val uri: String,
    val height: Int,
    val mimeType: String,
    val headers: Map<String, String>,
    val expiresAtMillis: Long?,
    val offline: Boolean = false,
)

fun interface VideoSourceExtractor {
    fun resolve(videoId: String, maxHeight: Int): JSONObject
}

class VideoSource(private val extractor: VideoSourceExtractor) {
    fun resolve(videoId: String, maxHeight: Int): ResolvedSource =
        parseResolved(videoId, maxHeight, extractor.resolve(videoId, maxHeight))

    companion object {
        private val videoIdPattern = Regex("^[A-Za-z0-9_-]{11}$")
        private val headerNamePattern = Regex("^[A-Za-z0-9-]{1,100}$")
        private val qualities = setOf(0, 360, 480, 720, 1080)
        private val forwardedHeaders = setOf("user-agent", "referer", "origin", "accept", "accept-language")

        fun parseResolved(
            videoId: String,
            maxHeight: Int,
            result: JSONObject,
            nowMillis: Long = System.currentTimeMillis(),
        ): ResolvedSource {
            require(videoIdPattern.matches(videoId)) { "Invalid video ID." }
            require(maxHeight in qualities) { "Invalid playback quality." }

            val rawUrl = result.optString("url")
            require(rawUrl.length in 1..8_192) { "The video source URL is invalid." }
            val uri = try { URI(rawUrl) } catch (_: Exception) { null }
                ?: throw IllegalArgumentException("The video source is invalid.")
            val host = uri.host?.lowercase().orEmpty()
            require(
                uri.scheme == "https" &&
                    (host == "googlevideo.com" || host.endsWith(".googlevideo.com")) &&
                    uri.userInfo == null && (uri.port == -1 || uri.port == 443) &&
                    uri.fragment == null,
            ) { "The video source is not trusted." }

            val expiry = uri.rawQuery.orEmpty().split('&').firstNotNullOfOrNull { pair ->
                val separator = pair.indexOf('=')
                if (separator <= 0 || pair.substring(0, separator) != "expire") return@firstNotNullOfOrNull null
                pair.substring(separator + 1).toLongOrNull()
            }
            val expiresAtMillis = expiry?.let { seconds ->
                require(seconds > 0 && seconds <= Long.MAX_VALUE / 1000) { "The video source expiry is invalid." }
                seconds * 1000
            }
            require(expiresAtMillis == null || expiresAtMillis > nowMillis) { "The video source has expired." }

            val rawHeight = result.opt("height") as? Number
            val heightValue = rawHeight?.toDouble() ?: Double.NaN
            val height = heightValue.toInt()
            require(heightValue.isFinite() && heightValue == height.toDouble()) { "The video quality is invalid." }
            require(height in 1..4320 && (maxHeight == 0 || height <= maxHeight)) {
                "No supported video quality is available."
            }
            require(result.optString("ext") == "mp4" &&
                result.optString("vcodec").startsWith("avc1") &&
                result.optString("acodec").startsWith("mp4a")) {
                "No compatible combined video and audio stream is available."
            }

            val headers = linkedMapOf<String, String>()
            result.optJSONObject("http_headers")?.let { source ->
                val keys = source.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    if (!headerNamePattern.matches(key) || key.lowercase() !in forwardedHeaders) continue
                    val value = source.optString(key)
                    require(value.length <= 2_000 && !value.contains('\r') && !value.contains('\n')) {
                        "The video source headers are invalid."
                    }
                    headers[key] = value
                }
            }
            return ResolvedSource(uri.toASCIIString(), height, "video/mp4", headers, expiresAtMillis)
        }
    }
}
