package app.qanaaty.files

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import app.qanaaty.archive.PortableArchive
import com.getcapacitor.JSObject

/** SAF bridge helpers kept separate from the Capacitor plugin so picker outcomes are testable. */
class ArchivePlugin(
    private val context: Context,
    private val archive: PortableArchive,
) {
    fun import(uri: Uri): JSObject {
        val name = displayName(uri) ?: uri.lastPathSegment.orEmpty()
        val input = context.contentResolver.openInputStream(uri)
            ?: throw IllegalArgumentException("Could not open the selected archive.")
        input.use { archive.import(it, name) }
        return JSObject().put("ok", true).put("cancelled", false)
    }

    fun export(uri: Uri, includeMedia: Boolean): JSObject {
        val output = context.contentResolver.openOutputStream(uri, "w")
            ?: throw IllegalArgumentException("Could not create the archive file.")
        try {
            output.use { archive.export(it, includeMedia) }
        } catch (error: Throwable) {
            runCatching { DocumentsContract.deleteDocument(context.contentResolver, uri) }
            throw error
        }
        return JSObject().put("uri", uri.toString()).put("cancelled", false)
    }

    private fun displayName(uri: Uri): String? = runCatching {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor -> if (cursor.moveToFirst()) cursor.getString(0) else null }
    }.getOrNull()

    companion object {
        fun openIntent(): Intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/octet-stream", "application/x-qanaaty"))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        fun createIntent(): Intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/octet-stream"
            putExtra(Intent.EXTRA_TITLE, "qanaaty-library.qanaaty")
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

    }
}
