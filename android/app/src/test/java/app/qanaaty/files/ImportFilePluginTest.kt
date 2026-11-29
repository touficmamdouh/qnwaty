package app.qanaaty.files

import android.app.Activity
import android.content.Intent
import android.net.Uri
import org.junit.runner.RunWith
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.InputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ImportFilePluginTest {
    @Test
    fun usesTheSystemDocumentPickerForCsvFiles() {
        val intent = ImportFilePlugin.openIntent()

        assertEquals(Intent.ACTION_OPEN_DOCUMENT, intent.action)
        assertTrue(intent.categories?.contains(Intent.CATEGORY_OPENABLE) == true)
        assertTrue(intent.type == "*/*")
        assertTrue(intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.contains("text/csv") == true)
    }

    @Test
    fun cancellationDoesNotReturnASelectedUri() {
        var selected: Uri? = null

        val handled = ImportFilePlugin.handlePickedDocument(Activity.RESULT_CANCELED, null) {
            selected = it
        }

        assertFalse(handled)
        assertEquals(null, selected)
    }

    @Test
    fun acceptsUtf8CsvContentAndStripsNoDataFromIt() {
        val csv = "Channel Id,Channel Url,Channel Title\nUC123,https://youtube.com/channel/UC123,قناة"

        assertEquals(
            csv,
            ImportFilePlugin.readCsv(
                ByteArrayInputStream(csv.toByteArray()),
                "subscriptions.csv",
                csv.toByteArray().size.toLong(),
            ),
        )
    }

    @Test
    fun rejectsOversizedDeclaredFilesBeforeReadingThem() {
        val input = NeverReadInputStream()

        val error = runCatching {
            ImportFilePlugin.readCsv(input, "subscriptions.csv", ImportFilePlugin.MAX_CSV_BYTES + 1L)
        }.exceptionOrNull() as ImportFilePlugin.CsvReadException

        assertEquals(ImportFilePlugin.CsvError.TOO_LARGE, error.reason)
        assertEquals(0, input.readCount)
    }

    @Test
    fun boundsUnknownSizeStreamsAndRejectsBadUtf8() {
        val oversized = CountingInputStream(ByteArray(ImportFilePlugin.MAX_CSV_BYTES + 20) { 'a'.code.toByte() })
        val tooLarge = runCatching {
            ImportFilePlugin.readCsv(oversized, "subscriptions.csv", null)
        }.exceptionOrNull() as ImportFilePlugin.CsvReadException
        assertEquals(ImportFilePlugin.CsvError.TOO_LARGE, tooLarge.reason)
        assertTrue(oversized.readCount <= ImportFilePlugin.MAX_CSV_BYTES + 1)

        val invalidUtf8 = runCatching {
            ImportFilePlugin.readCsv(ByteArrayInputStream(byteArrayOf(0xc3.toByte(), 0x28)), "subscriptions.csv", 2)
        }.exceptionOrNull() as ImportFilePlugin.CsvReadException
        assertEquals(ImportFilePlugin.CsvError.INVALID_UTF8, invalidUtf8.reason)
    }

    @Test
    fun rejectsFilesWhichAreNotCsv() {
        val error = runCatching {
            ImportFilePlugin.readCsv(ByteArrayInputStream(byteArrayOf()), "library.json", 0)
        }.exceptionOrNull() as ImportFilePlugin.CsvReadException

        assertEquals(ImportFilePlugin.CsvError.NOT_CSV, error.reason)
    }

    private class NeverReadInputStream : InputStream() {
        var readCount = 0
        override fun read(): Int {
            readCount++
            return -1
        }
    }

    private class CountingInputStream(private val bytes: ByteArray) : InputStream() {
        var readCount = 0
        override fun read(): Int {
            if (readCount >= bytes.size) return -1
            return bytes[readCount++].toInt() and 0xff
        }

        override fun read(target: ByteArray, offset: Int, length: Int): Int {
            if (readCount >= bytes.size) return -1
            val count = minOf(length, bytes.size - readCount)
            bytes.copyInto(target, offset, readCount, readCount + count)
            readCount += count
            return count
        }
    }
}
