package app.qanaaty.media

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.webkit.WebSettings
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import app.qanaaty.catalog.ChaquopyVideoSourceExtractor
import app.qanaaty.library.LibraryRepository
import java.util.LinkedHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class PlaybackService : MediaSessionService(), PlaybackCommandSink {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val workExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    private lateinit var httpFactory: DefaultHttpDataSource.Factory
    private lateinit var mediaSourceFactory: DefaultMediaSourceFactory
    private lateinit var trackSelector: DefaultTrackSelector
    private lateinit var player: ExoPlayer
    private var mediaSession: MediaSession? = null
    private var sourceRefreshAttempted = false
    private var lastProgressSaveAt = 0L
    private val progressTicker = object : Runnable {
        override fun run() {
            if (!::player.isInitialized) return
            publishSnapshot()
            maybeSaveProgress(force = !player.isPlaying)
            mainHandler.postDelayed(this, 5_000)
        }
    }

    @Volatile private var snapshot = PlaybackSnapshot()

    override fun onCreate() {
        super.onCreate()
        httpFactory = DefaultHttpDataSource.Factory()
            .setUserAgent(WebSettings.getDefaultUserAgent(applicationContext))
            .setConnectTimeoutMs(20_000)
            .setReadTimeoutMs(30_000)
            .setAllowCrossProtocolRedirects(false)
        val upstream = DefaultDataSource.Factory(this, httpFactory)
        val resolving = ResolvingDataSource.Factory(upstream) { spec: DataSpec ->
            val headers = StreamHeaderCache.get(spec.uri.toString())
                .filterKeys { it.lowercase() != "user-agent" }
            if (headers.isEmpty()) spec else spec.withAdditionalHeaders(headers)
        }
        mediaSourceFactory = DefaultMediaSourceFactory(resolving)
        trackSelector = DefaultTrackSelector(this)
        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(mediaSourceFactory)
            .setTrackSelector(trackSelector)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .build()
        player.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                applyRequestedQuality()
                publishSnapshot()
            }

            override fun onEvents(player: Player, events: Player.Events) {
                publishSnapshot()
                maybeSaveProgress(force = !player.isPlaying)
            }

            override fun onPlayerError(error: PlaybackException) {
                recoverExpiredSource(error)
            }
        })
        mediaSession = MediaSession.Builder(this, player).build()
        PlaybackServiceRegistry.publish(this)
        publishSnapshot()
        mainHandler.postDelayed(progressTicker, 1_000)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun play(request: PlaybackRequest) {
        sourceRefreshAttempted = false
        playInternal(request)
    }

    private fun playInternal(request: PlaybackRequest) {
        mainHandler.post {
            val qualityLimit = request.maxHeight.takeIf { it > 0 } ?: 720
            trackSelector.setParameters(
                trackSelector.buildUponParameters()
                    .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                    .setPreferredVideoMimeType(MimeTypes.VIDEO_H264)
                    .setMaxVideoSize(Int.MAX_VALUE, qualityLimit)
                    .build(),
            )
            val userAgent = request.source.headers.entries
                .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) }?.value
                ?: WebSettings.getDefaultUserAgent(applicationContext)
            httpFactory.setUserAgent(userAgent)
            StreamHeaderCache.beginPlayback(request.source.headers)
            StreamHeaderCache.put(request.source.uri, request.source.headers)
            request.source.audioUri?.let { StreamHeaderCache.put(it, request.source.audioHeaders) }
            val metadata = MediaMetadata.Builder()
                .setTitle(request.title)
                .setArtist("Qanaaty")
                .build()
            val videoItem = MediaItem.Builder()
                .setMediaId(request.videoId)
                .setUri(request.source.uri)
                .setMimeType(request.source.mimeType)
                .setMediaMetadata(metadata)
                .setTag(request)
                .build()
            val audioUri = request.source.audioUri
            if (audioUri == null) {
                player.setMediaItem(videoItem, request.startPositionMs)
            } else {
                val audioItem = MediaItem.Builder()
                    .setMediaId(request.videoId)
                    .setUri(audioUri)
                    .setMimeType("audio/mp4")
                    .setMediaMetadata(metadata)
                    .setTag(request)
                    .build()
                player.setMediaSource(
                    MergingMediaSource(
                        true,
                        mediaSourceFactory.createMediaSource(videoItem),
                        mediaSourceFactory.createMediaSource(audioItem),
                    ),
                    request.startPositionMs,
                )
            }
            player.setPlaybackParameters(PlaybackParameters(request.speed))
            player.playWhenReady = request.playWhenReady
            player.prepare()
        }
    }

    override fun pause() {
        mainHandler.post { player.pause() }
    }

    override fun seekTo(positionMs: Long) {
        mainHandler.post { player.seekTo(positionMs) }
    }

    override fun setSpeed(speed: Float) {
        mainHandler.post { player.setPlaybackParameters(PlaybackParameters(speed)) }
    }

    override fun setPresentation(presentation: PlayerPresentation) {
        PlaybackPresentation.current = presentation
    }

    override fun stop() {
        mainHandler.post {
            maybeSaveProgress(force = true)
            player.stop()
            player.clearMediaItems()
            publishSnapshot()
        }
    }

    fun currentSnapshot(): PlaybackSnapshot = snapshot

    fun currentPlayer(): Player = player

    private fun applyRequestedQuality() {
        val request = player.currentMediaItem?.localConfiguration?.tag as? PlaybackRequest ?: return
        if (request.maxHeight <= 0 || request.source.offline) return

        val groups = player.currentTracks.groups
        val candidates = groups.flatMapIndexed { groupIndex, group ->
            if (group.type != C.TRACK_TYPE_VIDEO) return@flatMapIndexed emptyList()
            (0 until group.length).map { trackIndex ->
                val format = group.getTrackFormat(trackIndex)
                VideoTrackCandidate(
                    groupIndex = groupIndex,
                    trackIndex = trackIndex,
                    height = format.height,
                    supported = group.isTrackSupported(trackIndex),
                )
            }
        }
        val choice = VideoQualitySelection.choose(request.maxHeight, candidates) ?: return
        val group = groups[choice.groupIndex]
        val override = TrackSelectionOverride(group.mediaTrackGroup, choice.trackIndices)
        if (trackSelector.parameters.overrides[group.mediaTrackGroup] == override) return

        trackSelector.setParameters(
            trackSelector.buildUponParameters()
                .setOverrideForType(override)
                .build(),
        )
    }

    private fun recoverExpiredSource(error: PlaybackException) {
        val responseCode = error.findResponseCode()
        val request = player.currentMediaItem?.localConfiguration?.tag as? PlaybackRequest
        if (responseCode !in setOf(403, 410) || request == null || sourceRefreshAttempted) {
            publishSnapshot(error.message ?: "Playback failed.")
            return
        }

        sourceRefreshAttempted = true
        val position = player.currentPosition.coerceAtLeast(0)
        val resume = player.playWhenReady
        workExecutor.execute {
            try {
                val fresh = VideoSource(ChaquopyVideoSourceExtractor(applicationContext))
                    .resolve(request.videoId, request.maxHeight)
                playInternal(request.copy(source = fresh, startPositionMs = position))
                if (!resume) pause()
            } catch (failure: Throwable) {
                mainHandler.post { publishSnapshot(failure.message ?: "Could not refresh the video source.") }
            }
        }
    }

    private fun publishSnapshot(error: String? = null) {
        val item = player.currentMediaItem
        val request = item?.localConfiguration?.tag as? PlaybackRequest
        val duration = player.duration.takeIf { it > 0 } ?: 0L
        snapshot = PlaybackSnapshot(
            videoId = item?.mediaId,
            title = item?.mediaMetadata?.title?.toString() ?: request?.title,
            positionMs = player.currentPosition.coerceAtLeast(0),
            durationMs = duration,
            bufferedPositionMs = player.bufferedPosition.coerceAtLeast(0),
            isPlaying = player.isPlaying,
            playbackState = player.playbackState,
            actualHeight = selectedVideoHeight() ?: request?.source?.height,
            quality = request?.maxHeight ?: 0,
            speed = player.playbackParameters.speed,
            offline = request?.source?.offline == true,
            error = error,
        )
        PlaybackEventBus.publish(snapshot)
    }

    private fun selectedVideoHeight(): Int? = player.currentTracks.groups
        .asSequence()
        .filter { it.type == C.TRACK_TYPE_VIDEO }
        .flatMap { group ->
            (0 until group.length).asSequence()
                .filter { group.isTrackSelected(it) }
                .map { group.getTrackFormat(it).height }
        }
        .filter { it > 0 }
        .maxOrNull()

    private fun maybeSaveProgress(force: Boolean) {
        val request = player.currentMediaItem?.localConfiguration?.tag as? PlaybackRequest ?: return
        val durationMs = player.duration
        val now = System.currentTimeMillis()
        if (durationMs <= 0 || (!force && now - lastProgressSaveAt < 5_000)) return
        lastProgressSaveAt = now
        val position = player.currentPosition.coerceIn(0, durationMs) / 1000.0
        val duration = durationMs / 1000.0
        workExecutor.execute {
            try {
                LibraryRepository(applicationContext).use { repository ->
                    repository.savePlaybackProgress(request.videoId, position, duration)
                }
            } catch (_: Exception) {
                // Playback remains available even if a video was removed from the library.
            }
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(progressTicker)
        if (::player.isInitialized) {
            maybeSaveProgress(force = true)
            player.release()
        }
        mediaSession?.release()
        mediaSession = null
        workExecutor.shutdown()
        PlaybackServiceRegistry.clear(this)
        super.onDestroy()
    }

    private fun PlaybackException.findResponseCode(): Int? {
        var cause: Throwable? = this
        while (cause != null) {
            if (cause is HttpDataSource.InvalidResponseCodeException) return cause.responseCode
            cause = cause.cause
        }
        return null
    }
}

object PlaybackServiceRegistry {
    @Volatile private var service: PlaybackService? = null
    @Volatile private var serviceReady = CountDownLatch(1)

    fun current(): PlaybackService? = service

    fun getOrStart(context: Context): PlaybackService {
        service?.let { return it }
        val ready = serviceReady
        context.startService(Intent(context, PlaybackService::class.java))
        if (!ready.await(10, TimeUnit.SECONDS)) throw IllegalStateException("The Android media service did not start.")
        return service ?: throw IllegalStateException("The Android media service stopped during startup.")
    }

    internal fun publish(value: PlaybackService) {
        service = value
        serviceReady.countDown()
    }

    internal fun clear(value: PlaybackService) {
        synchronized(this) {
            if (service === value) {
                service = null
                serviceReady = CountDownLatch(1)
            }
        }
    }
}

object PlaybackPresentation {
    @Volatile var current: PlayerPresentation = PlayerPresentation.HIDDEN
}

private object StreamHeaderCache {
    private val values = object : LinkedHashMap<String, Map<String, String>>(8, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Map<String, String>>?): Boolean = size > 8
    }
    private var fallbackHeaders: Map<String, String> = emptyMap()

    @Synchronized fun beginPlayback(headers: Map<String, String>) {
        values.clear()
        fallbackHeaders = headers.toMap()
    }

    @Synchronized fun put(uri: String, headers: Map<String, String>) {
        values[uri] = headers.toMap()
    }

    @Synchronized fun get(uri: String): Map<String, String> = values[uri] ?: fallbackHeaders
}
