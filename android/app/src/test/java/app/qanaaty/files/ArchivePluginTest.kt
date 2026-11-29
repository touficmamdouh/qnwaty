package app.qanaaty.files

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import app.qanaaty.library.LibraryDatabase
import app.qanaaty.library.LibraryRepository
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ArchivePluginTest {
    private val context: Context = RuntimeEnvironment.getApplication()
    private lateinit var repository: LibraryRepository

    @Before
    fun setUp() {
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
        repository = LibraryRepository(context)
    }

    @After
    fun tearDown() {
        repository.close()
    }

    @Test
    fun cancellingTheSystemPickerDoesNotImportOrChangeTheLibrary() {
        var imported = false
        val selected = ArchivePlugin.handlePickedDocument(Activity.RESULT_CANCELED, null) {
            imported = true
        }

        assertFalse(selected)
        assertFalse(imported)
        assertEquals(0, repository.loadLibrary().getJSONObject("state").getJSONArray("videos").length())
    }

    @Test
    fun onlySuccessfulDocumentResultsReachTheImportHandler() {
        var received: Uri? = null
        val uri = Uri.parse("content://provider/archive.qanaaty")
        val selected = ArchivePlugin.handlePickedDocument(Activity.RESULT_OK, uri) { received = it }

        assertTrue(selected)
        assertEquals(uri, received)
    }

    @Test
    fun archiveActionsUseSystemDocumentPickerWithoutBroadStoragePermissions() {
        val open = ArchivePlugin.openIntent()
        val create = ArchivePlugin.createIntent()

        assertEquals(Intent.ACTION_OPEN_DOCUMENT, open.action)
        assertEquals(Intent.CATEGORY_OPENABLE, open.categories?.single())
        assertEquals("application/octet-stream", open.type)
        assertEquals(Intent.ACTION_CREATE_DOCUMENT, create.action)
        assertEquals(Intent.CATEGORY_OPENABLE, create.categories?.single())
        assertEquals("qanaaty-library.qanaaty", create.getStringExtra(Intent.EXTRA_TITLE))
    }
}
