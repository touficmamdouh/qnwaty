package app.qanaaty.download

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.webkit.WebSettings
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.qanaaty.catalog.ChaquopyVideoSourceExtractor
import app.qanaaty.library.DownloadTaskRecord
import app.qanaaty.library.LibraryRepository
import app.qanaaty.media.ResolvedSource
import app.qanaaty.media.VideoSource
import com.touficmamdouh.qanaaty.MainActivity
import com.touficmamdouh.qanaaty.R
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.ArrayDeque
import java.util.LinkedHashSet
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.regex.Pattern
import javax.net.ssl.HttpsURLConnection

class DownloadService : Service() {
    private val pending = ArrayDeque<String>()
    private val pendingSet = LinkedHashSet<String>()
    private val jobs = ConcurrentHashMap<String, ActiveDownload>()
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private var runningId: String? = null
    private var foreground = false
    @Volatile private var stopping = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForeground()
        when (intent?.action) {
            ACTION_ENQUEUE -> {
                intent.getStringArrayListExtra(EXTRA_IDS).orEmpty().forEach(::addPending)
                beginNext()
            }
            ACTION_CANCEL -> {
                intent.getStringExtra(EXTRA_ID)?.let(::cancel)
                if (runningId == null && pending.isEmpty()) stopWhenIdle(startId)
            }
            else -> worker.execute {
                val ids = try { LibraryRepository(applicationContext).use { it.activeDownloadIds() } }
                catch (_: Exception) { emptyList() }
                runOnUiThread {
                    ids.forEach(::addPending)
                    beginNext()
                }
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureForeground() {
        if (foreground) return
        startForeground(NOTIFICATION_ID, buildNotification("Preparing downloads", null))
        foreground = true
    }

    private fun addPending(id: String) {
        if (!VIDEO_ID.matches(id) || id == runningId || !pendingSet.add(id)) return
        pending.addLast(id)
    }

    private fun beginNext() {
        if (stopping || runningId != null) return
        val id = pending.pollFirst()
        if (id == null) {
            stopWhenIdle()
            return
        }
        pendingSet.remove(id)
        runningId = id
        val job = ActiveDownload()
        jobs[id] = job
        worker.execute { performDownload(id, job) }
    }

    private fun performDownload(id: String, job: ActiveDownload) {
        var repository: LibraryRepository? = null
        var partial: File? = null
        try {
            repository = LibraryRepository(applicationContext)
            val task = repository.markDownloadRunning(id) ?: return
            checkActive(job)
            partial = repository.downloadPartialFile(id)
            showDownload(task.title, progress = null)
            val quality = resolveAndTransfer(task, partial, job, repository)
            check(!job.cancelled.get()) { "cancelled" }
            if (!looksLikeMp4(partial)) {
                partial.delete()
                throw IllegalStateException("The server did not return a playable MP4 file.")
            }
            repository.completeDownload(id, partial, quality)
        } catch (error: Throwable) {
            if (job.interrupted.get()) {
                // The service is shutting down; retain the partial file for the next run.
            } else if (job.cancelled.get() || error.message == "cancelled") {
                partial?.delete()
            } else {
                try {
                    val bytes = partial?.length() ?: 0L
                    repository?.failDownload(id, "Download failed. Check the connection and try again.", bytes)
                } catch (_: Exception) {
                    // Keep the original library state if failure reporting also fails.
                }
            }
        } finally {
            job.connection?.disconnect()
            jobs.remove(id, job)
            repository?.close()
            runOnUiThread {
                if (!stopping) {
                    if (runningId == id) runningId = null
                    beginNext()
                }
            }
        }
    }

    private fun resolveAndTransfer(
        task: DownloadTaskRecord,
        partial: File,
        job: ActiveDownload,
        repository: LibraryRepository,
    ): Int {
        var lastExpiry: Throwable? = null
        repeat(2) { attempt ->
            checkActive(job)
            val source = VideoSource(ChaquopyVideoSourceExtractor(applicationContext))
                .resolve(task.id, task.quality)
            try {
                return transfer(task, source, partial, job, repository)
            } catch (error: ExpiredStreamException) {
                lastExpiry = error
                partial.delete()
                if (attempt == 1) throw error
            }
        }
        throw lastExpiry ?: IllegalStateException("Could not resolve the video source.")
    }

    private fun transfer(
        task: DownloadTaskRecord,
        source: ResolvedSource,
        partial: File,
        job: ActiveDownload,
        repository: LibraryRepository,
    ): Int {
        val existingBytes = partial.length()
        val connection = openConnection(source, existingBytes, job)
        job.connection = connection
        try {
            val code = connection.responseCode
            if (code == 403 || code == 410) throw ExpiredStreamException()
            require(code == HttpURLConnection.HTTP_OK || code == HttpURLConnection.HTTP_PARTIAL) {
                "The video server returned HTTP $code."
            }
            val append = existingBytes > 0 && code == HttpURLConnection.HTTP_PARTIAL
            if (append) {
                val rangeStart = parseRangeStart(connection.getHeaderField("Content-Range"))
                require(rangeStart == existingBytes) { "The partial download no longer matches the source." }
            }
            val initialBytes = if (append) existingBytes else 0L
            val contentLength = connection.contentLengthLong
            val totalBytes = parseRangeTotal(connection.getHeaderField("Content-Range"))
                ?: contentLength.takeIf { it > 0 }?.let { it + initialBytes }
                ?: -1L
            var bytes = initialBytes
            var lastSavedAt = System.currentTimeMillis()
            var lastProgress = -1
            connection.inputStream.use { input ->
                FileOutputStream(partial, append).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        checkActive(job)
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                        bytes += count
                        val now = System.currentTimeMillis()
                        if (now - lastSavedAt >= PROGRESS_SAVE_INTERVAL_MS) {
                            val progress = if (totalBytes > 0) (bytes * 100.0 / totalBytes).coerceIn(0.0, 99.0) else 0.0
                            repository.updateDownloadProgress(task.id, progress, bytes)
                            val rounded = progress.toInt()
                            if (rounded != lastProgress) {
                                showDownload(task.title, rounded.takeIf { totalBytes > 0 })
                                lastProgress = rounded
                            }
                            lastSavedAt = now
                        }
                    }
                    output.fd.sync()
                }
            }
            repository.updateDownloadProgress(task.id, if (totalBytes > 0) 99.0 else 0.0, bytes)
            return source.height
        } finally {
            job.connection = null
            connection.disconnect()
        }
    }

    private fun openConnection(
        source: ResolvedSource,
        existingBytes: Long,
        job: ActiveDownload,
    ): HttpsURLConnection {
        var current = URI(source.uri)
        repeat(MAX_REDIRECTS + 1) { redirects ->
            checkActive(job)
            require(isTrustedStream(current)) { "The video redirect is not trusted." }
            val connection = URL(current.toASCIIString()).openConnection() as? HttpsURLConnection
                ?: throw IllegalStateException("The video source did not use HTTPS.")
            connection.instanceFollowRedirects = false
            connection.connectTimeout = CONNECT_TIMEOUT_MS
            connection.readTimeout = READ_TIMEOUT_MS
            connection.setRequestProperty(
                "User-Agent",
                source.headers.entries.firstOrNull { it.key.equals("User-Agent", true) }?.value
                    ?: WebSettings.getDefaultUserAgent(applicationContext),
            )
            source.headers.forEach { (name, value) ->
                if (!name.equals("User-Agent", true)) connection.setRequestProperty(name, value)
            }
            if (existingBytes > 0) connection.setRequestProperty("Range", "bytes=$existingBytes-")
            job.connection = connection
            val code = connection.responseCode
            if (code in REDIRECT_CODES) {
                val location = connection.getHeaderField("Location")
                    ?: throw IllegalStateException("The video server returned an invalid redirect.")
                connection.disconnect()
                require(redirects < MAX_REDIRECTS) { "The video source redirected too many times." }
                current = current.resolve(location)
            } else {
                return connection
            }
        }
        throw IllegalStateException("The video source redirected too many times.")
    }

    private fun isTrustedStream(uri: URI): Boolean {
        val host = uri.host?.lowercase().orEmpty()
        return uri.scheme == "https" &&
            (host == "googlevideo.com" || host.endsWith(".googlevideo.com")) &&
            uri.userInfo == null && (uri.port == -1 || uri.port == 443) && uri.fragment == null
    }

    private fun looksLikeMp4(file: File): Boolean = try {
        if (!file.isFile || file.length() < 12) return false
        RandomAccessFile(file, "r").use { input ->
            input.seek(4)
            val brand = ByteArray(4)
            input.readFully(brand)
            String(brand, Charsets.US_ASCII) == "ftyp"
        }
    } catch (_: Exception) {
        false
    }

    private fun parseRangeStart(value: String?): Long? = value?.let {
        val matcher = RANGE_PATTERN.matcher(it)
        if (matcher.matches()) matcher.group(1)?.toLongOrNull() else null
    }

    private fun parseRangeTotal(value: String?): Long? = value?.let {
        val matcher = RANGE_PATTERN.matcher(it)
        if (matcher.matches()) matcher.group(3)?.toLongOrNull() else null
    }

    private fun showDownload(title: String, progress: Int?) {
        val notification = buildNotification(title, progress)
        runOnUiThread { if (foreground) getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification) }
    }

    private fun buildNotification(title: String, progress: Int?): Notification =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(title.ifBlank { "Downloading video" })
            .setSubText(progress?.let { "$it%" } ?: "Downloading")
            .setContentIntent(PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, progress ?: 0, progress == null)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .build()

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(CHANNEL_ID, "Video downloads", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows progress for videos you chose to download."
            setShowBadge(false)
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    private fun cancel(id: String) {
        pending.remove(id)
        pendingSet.remove(id)
        jobs[id]?.let { active ->
            active.cancelled.set(true)
            active.connection?.disconnect()
        }
    }

    private fun checkActive(job: ActiveDownload) {
        check(!job.cancelled.get()) { "cancelled" }
        check(!job.interrupted.get()) { "interrupted" }
    }

    private fun stopWhenIdle(startId: Int = 0) {
        if (runningId != null || pending.isNotEmpty()) return
        if (foreground) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            foreground = false
        }
        if (startId > 0) stopSelfResult(startId) else stopSelf()
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        stopping = true
        jobs.values.forEach { active ->
            active.interrupted.set(true)
            active.connection?.disconnect()
        }
        stopSelf(startId)
    }

    override fun onDestroy() {
        stopping = true
        jobs.values.forEach { active ->
            active.interrupted.set(true)
            active.connection?.disconnect()
        }
        if (runningId != null) {
            try { LibraryRepository(applicationContext).use { it.requeueInterruptedDownloads() } }
            catch (_: Exception) { }
        }
        worker.shutdownNow()
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    private fun runOnUiThread(block: () -> Unit) {
        android.os.Handler(mainLooper).post(block)
    }

    private class ActiveDownload {
        val cancelled = AtomicBoolean(false)
        val interrupted = AtomicBoolean(false)
        @Volatile var connection: HttpURLConnection? = null
    }

    private class ExpiredStreamException : IllegalStateException("The video source expired.")

    companion object {
        private const val CHANNEL_ID = "video-downloads"
        private const val NOTIFICATION_ID = 72_403
        private const val ACTION_ENQUEUE = "app.qanaaty.download.ENQUEUE"
        private const val ACTION_CANCEL = "app.qanaaty.download.CANCEL"
        private const val EXTRA_IDS = "ids"
        private const val EXTRA_ID = "id"
        private const val MAX_REDIRECTS = 5
        private const val CONNECT_TIMEOUT_MS = 20_000
        private const val READ_TIMEOUT_MS = 30_000
        private const val PROGRESS_SAVE_INTERVAL_MS = 750L
        private val VIDEO_ID = Regex("^[A-Za-z0-9_-]{11}$")
        private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)
        private val RANGE_PATTERN = Pattern.compile("^bytes (\\d+)-(\\d+)/(\\d+|\\*)$")

        fun enqueue(context: Context, ids: List<String>) {
            if (ids.isEmpty()) return
            val intent = Intent(context, DownloadService::class.java)
                .setAction(ACTION_ENQUEUE)
                .putStringArrayListExtra(EXTRA_IDS, ArrayList(ids))
            ContextCompat.startForegroundService(context, intent)
        }

        fun cancel(context: Context, id: String) {
            if (!VIDEO_ID.matches(id)) return
            val intent = Intent(context, DownloadService::class.java)
                .setAction(ACTION_CANCEL)
                .putExtra(EXTRA_ID, id)
            ContextCompat.startForegroundService(context, intent)
        }
    }
}
