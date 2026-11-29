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
    val audioUri: String? = null,
    val audioHeaders: Map<String, String> = emptyMap(),
    val dash: Boolean = false,
)

fun interface VideoSourceExtractor {
    fun resolve(videoId: String, maxHeight: Int): JSONObject
    fun resolvePlayback(videoId: String, maxHeight: Int): JSONObject = resolve(videoId, maxHeight)
}

class VideoSource(private val extractor: VideoSourceExtractor) {
    fun resolve(videoId: String, maxHeight: Int): ResolvedSource =
        parseResolved(videoId, maxHeight, extractor.resolve(videoId, maxHeight))

    fun resolvePlayback(videoId: String, maxHeight: Int): ResolvedSource =
        parsePlaybackResolved(videoId, maxHeight, extractor.resolvePlayback(videoId, maxHeight))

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
            val (uri, expiresAtMillis) = validateStreamUri(rawUrl, nowMillis)

            val rawHeight = result.opt("height") as? Number
            val heightValue = rawHeight?.toDouble() ?: Double.NaN
            val height = heightValue.toInt()
            require(heightValue.isFinite() && heightValue == height.toDouble()) { "The video quality is invalid." }
            val qualityLimit = maxHeight.takeIf { it > 0 } ?: 720
            require(height in 1..4320 && height <= qualityLimit) {
                "No supported video quality is available."
            }
            require(result.optString("ext") == "mp4" &&
                result.optString("vcodec").startsWith("avc1") &&
                result.optString("acodec").startsWith("mp4a")) {
                "No compatible combined video and audio stream is available."
            }

            val headers = parseHeaders(result.optJSONObject("http_headers"))
            return ResolvedSource(uri.toASCIIString(), height, "video/mp4", headers, expiresAtMillis)
        }

        fun parsePlaybackResolved(
            videoId: String,
            maxHeight: Int,
            result: JSONObject,
            nowMillis: Long = System.currentTimeMillis(),
        ): ResolvedSource {
            if (result.optString("mode") == "dash") {
                require(videoIdPattern.matches(videoId)) { "Invalid video ID." }
                require(maxHeight in qualities) { "Invalid playback quality." }
                val (uri, expiresAtMillis) = validateStreamUri(result.optString("url"), nowMillis)
                val rawHeight = result.opt("height") as? Number
                val heightValue = rawHeight?.toDouble() ?: Double.NaN
                val height = heightValue.toInt()
                require(heightValue.isFinite() && heightValue == height.toDouble()) { "The video quality is invalid." }
                val qualityLimit = maxHeight.takeIf { it > 0 } ?: 720
                require(height in 1..4320 && height <= qualityLimit) {
                    "No supported video quality is available."
                }
                require(result.optString("ext") == "mpd" &&
                    result.optString("vcodec").startsWith("avc1") &&
                    result.optString("acodec").startsWith("mp4a")) {
                    "No compatible adaptive video and audio streams are available."
                }
                return ResolvedSource(
                    uri.toASCIIString(),
                    height,
                    "application/dash+xml",
                    parseHeaders(result.optJSONObject("http_headers")),
                    expiresAtMillis,
                    dash = true,
                )
            }
            if (!result.has("audio_url")) return parseResolved(videoId, maxHeight, result, nowMillis)

            val video = parseResolved(videoId, maxHeight, result, nowMillis)
            require(result.optString("audio_ext") == "m4a" && result.optString("audio_vcodec") == "none" &&
                result.optString("acodec").startsWith("mp4a")) {
                "No compatible AAC audio stream is available."
            }
            val audioUrl = result.optString("audio_url")
            val (audioUri, _) = validateStreamUri(audioUrl, nowMillis)
            return video.copy(
                audioUri = audioUri.toASCIIString(),
                audioHeaders = parseHeaders(result.optJSONObject("audio_http_headers")),
            )
        }

        private fun validateStreamUri(rawUrl: String, nowMillis: Long): Pair<URI, Long?> {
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
            return uri to expiresAtMillis
        }

        private fun parseHeaders(source: JSONObject?): Map<String, String> {
            val headers = linkedMapOf<String, String>()
            source?.let {
                val keys = it.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    if (!headerNamePattern.matches(key) || key.lowercase() !in forwardedHeaders) continue
                    val value = it.optString(key)
                    require(value.length <= 2_000 && !value.contains('\r') && !value.contains('\n')) {
                        "The video source headers are invalid."
                    }
                    headers[key] = value
                }
            }
            return headers
        }
    }
}
