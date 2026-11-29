package app.qanaaty.catalog

import android.content.Context
import android.webkit.WebSettings
import app.qanaaty.media.AndroidJavascriptRuntime
import app.qanaaty.media.VideoSourceExtractor
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONObject

interface CatalogExtractor {
    fun extract(url: String, mode: String, start: Int, end: Int): JSONObject
}

class ChaquopyCatalogExtractor(context: Context) : CatalogExtractor {
    private val appContext = context.applicationContext

    override fun extract(url: String, mode: String, start: Int, end: Int): JSONObject {
        synchronized(pythonLock) {
            if (!Python.isStarted()) Python.start(AndroidPlatform(appContext))
        }
        val result = Python.getInstance()
            .getModule("qanaaty_catalog")
            .callAttr("extract_json", url, mode, start, end)
            .toString()
        if (result.length > MAX_JSON_CHARS) throw IllegalStateException("Catalog response is too large.")
        return JSONObject(result)
    }

    companion object {
        private const val MAX_JSON_CHARS = 16_000_000
        internal val pythonLock = Any()
    }
}

class ChaquopyVideoSourceExtractor(context: Context) : VideoSourceExtractor {
    private val appContext = context.applicationContext

    override fun resolve(videoId: String, maxHeight: Int): JSONObject {
        return callResolver("resolve_json", videoId, maxHeight)
    }

    override fun resolvePlayback(videoId: String, maxHeight: Int): JSONObject {
        return callResolver("resolve_playback_json", videoId, maxHeight)
    }

    private fun callResolver(method: String, videoId: String, maxHeight: Int): JSONObject {
        AndroidJavascriptRuntime.attach(appContext)
        synchronized(ChaquopyCatalogExtractor.pythonLock) {
            if (!Python.isStarted()) Python.start(AndroidPlatform(appContext))
        }
        val result = Python.getInstance()
            .getModule("qanaaty_jsc_android")
            .callAttr(method, videoId, maxHeight, WebSettings.getDefaultUserAgent(appContext))
            .toString()
        if (result.length > 32_000) throw IllegalStateException("The video source response is too large.")
        return JSONObject(result)
    }
}
