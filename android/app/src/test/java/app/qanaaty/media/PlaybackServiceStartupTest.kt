package app.qanaaty.media

import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31])
class PlaybackServiceStartupTest {
    @Test
    fun startsAsARegularServiceWhileTheForegroundActivityPreparesPlayback() {
        val context = RecordingContext(RuntimeEnvironment.getApplication())

        val start = assertThrows(StartObserved::class.java) {
            PlaybackServiceRegistry.getOrStart(context)
        }

        assertFalse(start.foreground)
        assertEquals(PlaybackService::class.java.name, start.intent.component?.className)
    }

    private class RecordingContext(base: Context) : ContextWrapper(base) {
        override fun startService(service: Intent): android.content.ComponentName? {
            throw StartObserved(foreground = false, service)
        }

        override fun startForegroundService(service: Intent): android.content.ComponentName? {
            throw StartObserved(foreground = true, service)
        }
    }

    private class StartObserved(val foreground: Boolean, val intent: Intent) : RuntimeException()
}
