package app.qanaaty.media

import android.app.Activity
import android.graphics.Color
import android.view.LayoutInflater
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.coordinatorlayout.widget.CoordinatorLayout
import com.touficmamdouh.qanaaty.R
import kotlin.math.roundToInt

data class PlayerSurfaceBounds(
    val left: Double,
    val top: Double,
    val width: Double,
    val height: Double,
    val visible: Boolean,
)

class PlayerViewHost(
    private val activity: Activity,
    private val webView: WebView,
    player: Player,
) {
    private val root: ViewGroup = (webView.parent as? CoordinatorLayout)
        ?: activity.findViewById(android.R.id.content)
    private var lastBounds = PlayerSurfaceBounds(0.0, 0.0, 0.0, 0.0, false)
    private var pictureInPicture = false
    private val view = createPlayerView(activity).apply {
        isFocusable = true
        isFocusableInTouchMode = true
        this.player = player
        elevation = 24f * resources.displayMetrics.density
    }

    init {
        root.addView(view, playerLayoutParams(root, 1, 1, 0, 0))
        view.visibility = View.GONE
    }

    fun updateBounds(bounds: PlayerSurfaceBounds) {
        lastBounds = bounds
        webView.post {
            if (pictureInPicture) {
                fillPictureInPictureBounds()
                return@post
            }
            if (!bounds.visible || bounds.width <= 0 || bounds.height <= 0) {
                view.visibility = View.GONE
                return@post
            }

            val density = webView.resources.displayMetrics.density
            val webLocation = IntArray(2)
            val rootLocation = IntArray(2)
            webView.getLocationOnScreen(webLocation)
            root.getLocationOnScreen(rootLocation)
            val left = webLocation[0] - rootLocation[0] + (bounds.left * density).roundToInt()
            val top = webLocation[1] - rootLocation[1] + (bounds.top * density).roundToInt()
            val width = (bounds.width * density).roundToInt().coerceAtLeast(1)
            val height = (bounds.height * density).roundToInt().coerceAtLeast(1)
            view.layoutParams = playerLayoutParams(root, width, height, left, top)
            view.visibility = View.VISIBLE
            view.bringToFront()
        }
    }

    fun setVisible(visible: Boolean) {
        webView.post { view.visibility = if (visible) View.VISIBLE else View.GONE }
    }

    fun setPictureInPictureMode(enabled: Boolean) {
        pictureInPicture = enabled
        webView.post {
            webView.visibility = if (enabled) View.INVISIBLE else View.VISIBLE
            if (enabled) fillPictureInPictureBounds() else updateBounds(lastBounds)
        }
    }

    private fun fillPictureInPictureBounds() {
        view.layoutParams = playerLayoutParams(
            root,
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            0,
        )
        view.visibility = View.VISIBLE
        view.bringToFront()
    }

    fun playerView(): PlayerView = view

    fun destroy() {
        webView.post {
            view.player = null
            (view.parent as? ViewGroup)?.removeView(view)
        }
    }

    companion object {
        internal fun playerLayoutParams(
            parent: ViewGroup,
            width: Int,
            height: Int,
            left: Int,
            top: Int,
        ): ViewGroup.LayoutParams = when (parent) {
            is CoordinatorLayout -> CoordinatorLayout.LayoutParams(width, height).apply {
                gravity = Gravity.TOP or Gravity.LEFT
                leftMargin = left
                topMargin = top
            }
            is FrameLayout -> FrameLayout.LayoutParams(width, height, Gravity.TOP or Gravity.LEFT).apply {
                leftMargin = left
                topMargin = top
            }
            else -> throw IllegalStateException("Unsupported player overlay container.")
        }

        internal fun createPlayerView(activity: Activity): PlayerView =
            (LayoutInflater.from(activity).inflate(R.layout.qanaaty_video_player, null)
                as PlayerView).apply {
                setBackgroundColor(Color.BLACK)
            }
    }
}
