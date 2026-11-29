package app.qanaaty.media

import android.app.Activity
import android.view.TextureView
import androidx.coordinatorlayout.widget.CoordinatorLayout
import org.junit.Assert.assertTrue
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31])
class PlayerViewHostTest {
    @Test
    fun embeddedPlayerUsesTextureViewWithinWebViewLayer() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()

        val playerView = PlayerViewHost.createPlayerView(activity)

        assertTrue(playerView.videoSurfaceView is TextureView)
    }

    @Test
    fun overlayUsesLayoutParamsAcceptedByCapacitorContainer() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val container = CoordinatorLayout(activity)

        val params = PlayerViewHost.playerLayoutParams(container, 320, 180, 12, 24)

        assertTrue(params is CoordinatorLayout.LayoutParams)
        val coordinatorParams = params as CoordinatorLayout.LayoutParams
        assertEquals(12, coordinatorParams.leftMargin)
        assertEquals(24, coordinatorParams.topMargin)
    }
}
