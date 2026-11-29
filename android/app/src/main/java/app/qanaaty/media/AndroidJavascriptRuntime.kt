package app.qanaaty.media

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import org.json.JSONTokener
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Isolated, browser-compatible JS execution for yt-dlp's bundled YouTube challenge solver. */
object AndroidJavascriptRuntime {
    private const val MAX_SOURCE_CHARS = 8_000_000
    private const val TIMEOUT_SECONDS = 90L
    private const val ERROR_PREFIX = "__QANAATY_JS_ERROR__:"
    private val main = Handler(Looper.getMainLooper())
    private val pending = ArrayDeque<PendingEvaluation>()
    @Volatile private var appContext: Context? = null
    private var webView: WebView? = null
    private var ready = false
    private var initializationFailure: Throwable? = null

    fun attach(context: Context) {
        appContext = context.applicationContext
        main.post { ensureWebView() }
    }

    @JvmStatic
    fun evaluate(source: String): String {
        require(source.length <= MAX_SOURCE_CHARS) { "YouTube's challenge script is too large." }
        check(appContext != null) { "The JavaScript runtime is not initialized." }

        val latch = CountDownLatch(1)
        val result = AtomicReference<String?>()
        val failure = AtomicReference<Throwable?>()
        val evaluation = PendingEvaluation(source, latch, result, failure)
        main.post {
            try {
                initializationFailure?.let { throw it }
                ensureWebView()
                if (ready) evaluateNow(evaluation) else pending.addLast(evaluation)
            } catch (error: Throwable) {
                evaluation.failure.set(error)
                evaluation.latch.countDown()
            }
        }
        if (!latch.await(TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
            main.post { pending.remove(evaluation) }
            throw IllegalStateException("YouTube's JavaScript challenge timed out.")
        }
        failure.get()?.let { throw IllegalStateException("YouTube's JavaScript challenge failed.", it) }
        val encoded = result.get() ?: throw IllegalStateException("The JavaScript engine returned no result.")
        val value = try { JSONTokener(encoded).nextValue() } catch (_: Exception) { null }
        val text = value as? String ?: throw IllegalStateException("The JavaScript engine returned an invalid result.")
        if (text.startsWith(ERROR_PREFIX)) throw IllegalStateException(text.removePrefix(ERROR_PREFIX).take(500))
        return text
    }

    fun shutdown() {
        appContext = null
        main.post {
            ready = false
            initializationFailure = null
            webView?.let { view ->
                view.stopLoading()
                view.loadUrl("about:blank")
                view.removeAllViews()
                view.destroy()
            }
            webView = null
            while (pending.isNotEmpty()) {
                val request = pending.removeFirst()
                request.failure.set(IllegalStateException("The JavaScript runtime was closed."))
                request.latch.countDown()
            }
        }
    }

    private fun ensureWebView() {
        if (webView != null) return
        val context = appContext ?: return
        try {
            val view = WebView(context)
            view.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = false
                allowFileAccess = false
                allowContentAccess = false
            }
            view.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView, url: String) {
                    if (view !== webView) return
                    ready = true
                    while (pending.isNotEmpty()) evaluateNow(pending.removeFirst())
                }
            }
            webView = view
            view.loadDataWithBaseURL(null, "<!doctype html><html><body></body></html>", "text/html", "UTF-8", null)
        } catch (error: Throwable) {
            initializationFailure = error
            while (pending.isNotEmpty()) {
                val request = pending.removeFirst()
                request.failure.set(error)
                request.latch.countDown()
            }
        }
    }

    private fun evaluateNow(request: PendingEvaluation) {
        val view = webView ?: run {
            request.failure.set(IllegalStateException("The JavaScript engine is unavailable."))
            request.latch.countDown()
            return
        }
        val code = """
            (function() {
              let output = null;
              const logger = { log: (...values) => { output = values.map(String).join(' '); } };
              try {
                new Function('console', ${JSONObject.quote(request.source)})(logger);
                return output;
              } catch (error) {
                return ${JSONObject.quote(ERROR_PREFIX)} + String(error && (error.stack || error.message) || error);
              }
            })()
        """.trimIndent()
        view.evaluateJavascript(code) { encoded ->
            if (encoded == null) request.failure.set(IllegalStateException("The JavaScript engine returned no value."))
            else request.result.set(encoded)
            request.latch.countDown()
        }
    }

    private data class PendingEvaluation(
        val source: String,
        val latch: CountDownLatch,
        val result: AtomicReference<String?>,
        val failure: AtomicReference<Throwable?>,
    )
}
