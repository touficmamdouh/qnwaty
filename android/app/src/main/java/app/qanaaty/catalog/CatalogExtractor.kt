package app.qanaaty.catalog

import android.content.Context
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
        private val pythonLock = Any()
    }
}
