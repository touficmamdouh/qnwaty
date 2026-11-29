package app.qanaaty.platform

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "QanaatyLibrary")
class LibraryPlugin : Plugin() {
    private fun unavailable(call: PluginCall) {
        call.reject("Android library storage is not available yet.")
    }

    @PluginMethod
    fun loadLibrary(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun mutateLibrary(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun getPreferences(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun patchPreferences(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun getPlaybackProgress(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun savePlaybackProgress(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun getDownloads(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun mutateDownloads(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun getStorage(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun mutateStorage(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun refreshChannels(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun importYouTubePlaylist(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun resolveVideo(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun startDownload(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun cancelDownload(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun importPortable(call: PluginCall) = unavailable(call)

    @PluginMethod
    fun exportPortable(call: PluginCall) = unavailable(call)
}
