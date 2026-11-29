package app.qanaaty.platform

import androidx.activity.result.ActivityResult
import app.qanaaty.archive.PortableArchive
import app.qanaaty.catalog.ChaquopyCatalogExtractor
import app.qanaaty.catalog.CatalogService
import app.qanaaty.catalog.ChaquopyVideoSourceExtractor
import app.qanaaty.files.ArchivePlugin
import app.qanaaty.files.ImportFilePlugin
import app.qanaaty.library.LibraryRepository
import app.qanaaty.media.VideoSource
import app.qanaaty.download.DownloadService
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.util.concurrent.Executors

@CapacitorPlugin(name = "QanaatyLibrary")
class LibraryPlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    private val repositoryLock = Any()
    private val catalogLock = Any()
    @Volatile private var libraryRepository: LibraryRepository? = null
    @Volatile private var catalogService: CatalogService? = null

    private fun repository(): LibraryRepository = libraryRepository ?: synchronized(repositoryLock) {
        libraryRepository ?: LibraryRepository(context).also { libraryRepository = it }
    }

    private fun catalog(): CatalogService = catalogService ?: synchronized(catalogLock) {
        catalogService ?: CatalogService(repository(), ChaquopyCatalogExtractor(context)).also { catalogService = it }
    }

    override fun load() {
        super.load()
        executor.execute {
            try {
                repository().requeueInterruptedDownloads()
                val ids = repository().activeDownloadIds()
                if (ids.isNotEmpty()) DownloadService.enqueue(context, ids)
            } catch (_: Exception) {
                // Keep library startup available if a prior download row is damaged.
            }
        }
    }

    private fun dispatch(call: PluginCall, operation: () -> Any?) {
        executor.execute {
            try {
                val result = operation()
                if (result == null) call.resolve() else call.resolve(result as com.getcapacitor.JSObject)
            } catch (error: Throwable) {
                call.reject(error.message ?: "Could not complete the library operation.")
            }
        }
    }

    private fun objectOption(call: PluginCall, key: String): JSONObject =
        call.getObject(key) ?: throw IllegalArgumentException("Invalid $key.")

    @PluginMethod
    fun loadLibrary(call: PluginCall) = dispatch(call) { repository().loadLibrary() }

    @PluginMethod
    fun mutateLibrary(call: PluginCall) = dispatch(call) {
        val command = objectOption(call, "command")
        if (command.optString("type") == "channel.add") catalog().addChannel(command)
        else repository().mutateLibrary(command)
    }

    @PluginMethod
    fun getPreferences(call: PluginCall) = dispatch(call) { repository().getPreferences() }

    @PluginMethod
    fun patchPreferences(call: PluginCall) = dispatch(call) {
        repository().patchPreferences(objectOption(call, "patch"))
    }

    @PluginMethod
    fun getPlaybackProgress(call: PluginCall) = dispatch(call) { repository().getPlaybackProgress() }

    @PluginMethod
    fun savePlaybackProgress(call: PluginCall) = dispatch(call) {
        val progress = objectOption(call, "progress")
        repository().savePlaybackProgress(
            progress.getString("id"),
            progress.getDouble("position"),
            progress.getDouble("duration"),
        )
    }

    @PluginMethod
    fun getDownloads(call: PluginCall) = dispatch(call) { repository().getDownloads() }

    @PluginMethod
    fun mutateDownloads(call: PluginCall) = dispatch(call) {
        repository().mutateDownloads(objectOption(call, "command"))
    }

    @PluginMethod
    fun getStorage(call: PluginCall) = dispatch(call) { repository().getStorage() }

    @PluginMethod
    fun mutateStorage(call: PluginCall) = dispatch(call) {
        repository().mutateStorage(objectOption(call, "command"))
    }

    @PluginMethod
    fun refreshChannels(call: PluginCall) = dispatch(call) {
        catalog().refreshChannels(call.getArray("ids"), call.getBoolean("force") == true)
    }

    @PluginMethod
    fun importYouTubePlaylist(call: PluginCall) = dispatch(call) {
        catalog().importYouTubePlaylist(call.getString("input") ?: "")
    }

    @PluginMethod
    fun resolveVideo(call: PluginCall) = dispatch(call) {
        val videoId = call.getString("id") ?: ""
        val quality = call.getInt("quality", 0) ?: 0
        repository().completedDownload(videoId)?.let { local ->
            return@dispatch JSObject()
                .put("src", local.file.toURI().toString())
                .put("height", local.quality)
                .put("offline", true)
                .put("compatible", true)
                .put("ext", "mp4")
                .put("vcodec", "avc1")
                .put("acodec", "mp4a")
                .put("headers", JSONObject())
                .put("expiresAt", JSONObject.NULL)
        }
        val source = VideoSource(ChaquopyVideoSourceExtractor(context)).resolvePlayback(videoId, quality)
        val result = JSObject()
            .put("src", source.uri)
            .put("height", source.height)
            .put("offline", false)
            .put("compatible", true)
            .put("mode", when {
                source.dash -> "dash"
                source.audioUri != null -> "merged"
                else -> "progressive"
            })
            .put("ext", if (source.dash) "mpd" else "mp4")
            .put("vcodec", "avc1")
            .put("acodec", "mp4a")
            .put("headers", JSONObject(source.headers))
            .put("expiresAt", source.expiresAtMillis ?: JSONObject.NULL)
        if (source.audioUri != null) {
            result.put("audioSrc", source.audioUri)
                .put("audioHeaders", JSONObject(source.audioHeaders))
                .put("audioExt", "m4a")
                .put("audioVcodec", "none")
                .put("audioAcodec", "mp4a")
        }
        result
    }

    @PluginMethod
    fun startDownload(call: PluginCall) = dispatch(call) {
        val id = call.getString("id") ?: throw IllegalArgumentException("Invalid video ID.")
        val command = com.getcapacitor.JSObject()
            .put("action", "add")
            .put("id", id)
            .put("quality", call.getInt("quality", 360))
        val result = repository().mutateDownloads(command)
        DownloadService.enqueue(context, listOf(id))
        result
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) = dispatch(call) {
        val id = call.getString("id") ?: throw IllegalArgumentException("Invalid video ID.")
        val command = com.getcapacitor.JSObject()
            .put("action", "cancel")
            .put("id", id)
        val result = repository().mutateDownloads(command)
        DownloadService.cancel(context, id)
        result
    }

    @PluginMethod
    fun importPortable(call: PluginCall) {
        startActivityForResult(call, ArchivePlugin.openIntent(), "portableImportSelected")
    }

    @PluginMethod
    fun pickTakeoutCsv(call: PluginCall) {
        startActivityForResult(call, ImportFilePlugin.openIntent(), "takeoutCsvSelected")
    }

    @ActivityCallback
    fun takeoutCsvSelected(call: PluginCall, result: ActivityResult) {
        val selected = ImportFilePlugin.handlePickedDocument(result.resultCode, result.data?.data) { uri ->
            dispatch(call) { ImportFilePlugin.read(context, uri) }
        }
        if (!selected) call.resolve(JSObject().put("cancelled", true))
    }

    @ActivityCallback
    fun portableImportSelected(call: PluginCall, result: ActivityResult) {
        val selected = ArchivePlugin.handlePickedDocument(result.resultCode, result.data?.data) { uri ->
            dispatch(call) {
                ArchivePlugin(context, PortableArchive(context, repository())).import(uri)
            }
        }
        if (!selected) call.resolve(JSObject().put("cancelled", true))
    }

    @PluginMethod
    fun exportPortable(call: PluginCall) {
        startActivityForResult(call, ArchivePlugin.createIntent(), "portableExportSelected")
    }

    @ActivityCallback
    fun portableExportSelected(call: PluginCall, result: ActivityResult) {
        val selected = ArchivePlugin.handlePickedDocument(result.resultCode, result.data?.data) { uri ->
            val includeMedia = call.getBoolean("includeMedia") == true
            dispatch(call) {
                ArchivePlugin(context, PortableArchive(context, repository())).export(uri, includeMedia)
            }
        }
        if (!selected) call.resolve(JSObject().put("cancelled", true))
    }
}
