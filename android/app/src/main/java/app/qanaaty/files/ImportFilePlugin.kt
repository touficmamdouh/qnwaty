package app.qanaaty.files

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import android.provider.OpenableColumns
import com.getcapacitor.JSObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

/** SAF helpers for the extracted Google Takeout subscriptions CSV. */
object ImportFilePlugin {
    const val MAX_CSV_BYTES = 5_000_000
    private val MIME_TYPES = arrayOf(
        "text/csv",
        "text/comma-separated-values",
        "application/csv",
        "application/vnd.ms-excel",
        "text/plain",
        "application/octet-stream",
    )

    enum class CsvError {
        TOO_LARGE,
        NOT_CSV,
        INVALID_UTF8,
    }

    class CsvReadException(val reason: CsvError) : IllegalArgumentException(reason.name)

    fun openIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
        addCategory(Intent.CATEGORY_OPENABLE)
        type = "*/*"
        putExtra(Intent.EXTRA_MIME_TYPES, MIME_TYPES)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    fun handlePickedDocument(
        resultCode: Int,
        uri: Uri?,
        onSelected: (Uri) -> Unit,
    ): Boolean {
        if (resultCode != Activity.RESULT_OK || uri == null) return false
        onSelected(uri)
        return true
    }

    fun read(context: Context, uri: Uri): JSObject {
        val metadata = readMetadata(context, uri)
        val mimeType = runCatching { context.contentResolver.getType(uri) }.getOrNull()
        if (!isCsvDocument(metadata.name, mimeType)) return failure("not-csv")
        if (metadata.size != null && metadata.size > MAX_CSV_BYTES) return failure("too-large")

        val input = try {
            context.contentResolver.openInputStream(uri) ?: return failure("unreadable")
        } catch (_: Exception) {
            return failure("unreadable")
        }

        return try {
            val csvName = metadata.name?.takeIf { it.endsWith(".csv", ignoreCase = true) }
                ?: "subscriptions.csv"
            val text = input.use { readCsv(it, csvName, metadata.size) }
            JSObject()
                .put("cancelled", false)
                .put("name", metadata.name ?: csvName)
                .put("text", text)
        } catch (error: CsvReadException) {
            failure(error.reason.toCode())
        } catch (_: Exception) {
            failure("unreadable")
        }
    }

    fun readCsv(input: InputStream, fileName: String?, declaredSize: Long?): String {
        if (fileName != null && !fileName.endsWith(".csv", ignoreCase = true)) {
            throw CsvReadException(CsvError.NOT_CSV)
        }
        if (declaredSize != null && declaredSize > MAX_CSV_BYTES) {
            throw CsvReadException(CsvError.TOO_LARGE)
        }

        val initialCapacity = declaredSize
            ?.takeIf { it in 0..MAX_CSV_BYTES.toLong() }
            ?.toInt()
            ?: 8192
        val output = ByteArrayOutputStream(initialCapacity)
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
            val count = input.read(buffer, 0, minOf(buffer.size, MAX_CSV_BYTES + 1 - total))
            if (count < 0) break
            if (count == 0) {
                val nextByte = input.read()
                if (nextByte < 0) break
                output.write(nextByte)
                total++
                if (total > MAX_CSV_BYTES) throw CsvReadException(CsvError.TOO_LARGE)
                continue
            }
            output.write(buffer, 0, count)
            total += count
            if (total > MAX_CSV_BYTES) throw CsvReadException(CsvError.TOO_LARGE)
        }

        return try {
            StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(output.toByteArray()))
                .toString()
        } catch (_: CharacterCodingException) {
            throw CsvReadException(CsvError.INVALID_UTF8)
        }
    }

    private data class Metadata(val name: String?, val size: Long?)

    private fun readMetadata(context: Context, uri: Uri): Metadata {
        val cursor: Cursor? = runCatching {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null,
            )
        }.getOrNull()
        return cursor?.use {
            if (!it.moveToFirst()) return@use Metadata(null, null)
            val nameColumn = it.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            val sizeColumn = it.getColumnIndex(OpenableColumns.SIZE)
            val name = if (nameColumn >= 0) it.getString(nameColumn) else null
            val size = if (sizeColumn >= 0 && !it.isNull(sizeColumn)) {
                it.getLong(sizeColumn).takeIf { value -> value >= 0 }
            } else null
            Metadata(name, size)
        } ?: Metadata(null, null)
    }

    private fun isCsvDocument(name: String?, mimeType: String?): Boolean {
        if (name?.endsWith(".csv", ignoreCase = true) == true) return true
        return mimeType?.substringBefore(';')?.trim()?.lowercase()?.let { it in MIME_TYPES } == true
    }

    private fun failure(code: String) = JSObject()
        .put("cancelled", false)
        .put("error", code)

    private fun CsvError.toCode() = when (this) {
        CsvError.TOO_LARGE -> "too-large"
        CsvError.NOT_CSV -> "not-csv"
        CsvError.INVALID_UTF8 -> "invalid-utf8"
    }
}
