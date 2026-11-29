package app.qanaaty.library

import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class LibraryDatabaseTest {
    private val context: Context = RuntimeEnvironment.getApplication()

    @Before
    fun clearDatabase() {
        context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
    }

    @Test
    fun createsTheCurrentSchemaWithForeignKeys() {
        val helper = LibraryDatabase.open(context)
        val database = helper.writableDatabase
        try {
            assertEquals(LibraryDatabase.SCHEMA_VERSION, database.version)
            listOf(
                "channels", "videos", "groups", "memberships", "playlists",
                "entries", "downloads", "preferences", "channel_state",
                "video_state", "playback_progress",
            ).forEach { table -> assertTrue(hasTable(database, table)) }
            listOf("kind", "date_precision", "duration_seconds").forEach {
                assertTrue(hasColumn(database, "videos", it))
            }
            val foreignKeys = database.rawQuery("PRAGMA foreign_keys", null)
            try {
                assertTrue(foreignKeys.moveToFirst())
                assertEquals(1, foreignKeys.getInt(0))
            } finally {
                foreignKeys.close()
            }
        } finally {
            helper.close()
        }
    }

    @Test
    fun upgradesRepresentativeVersionsWithoutLosingLibraryRows() {
        for (version in 1..4) {
            context.deleteDatabase(LibraryDatabase.DATABASE_NAME)
            createLegacyDatabase(version)
            val helper = LibraryDatabase.open(context)
            val database = helper.writableDatabase
            try {
                assertEquals(LibraryDatabase.SCHEMA_VERSION, database.version)
                assertEquals(1, scalar(database, "SELECT COUNT(*) FROM channels"))
                assertEquals(2, scalar(database, "SELECT COUNT(*) FROM entries"))
                assertEquals(
                    "dQw4w9WgXcQ,M7lc1UVf-VE",
                    text(database, "SELECT group_concat(video_id, ',') FROM (SELECT video_id FROM entries ORDER BY position)"),
                )
                assertEquals(1, scalar(database, "SELECT watched FROM videos WHERE id='M7lc1UVf-VE'"))
                assertEquals(1, scalar(database, "SELECT watch_later FROM videos WHERE id='M7lc1UVf-VE'"))
                assertEquals(1, scalar(database, "SELECT COUNT(*) FROM downloads WHERE id='M7lc1UVf-VE' AND status='complete'"))
                assertEquals(720, scalar(database, "SELECT value FROM preferences WHERE key='playbackQuality'"))
                assertEquals(42, scalar(database, "SELECT position FROM playback_progress WHERE video_id='M7lc1UVf-VE'"))
                assertTrue(hasColumn(database, "videos", "kind"))
                assertTrue(hasColumn(database, "videos", "date_precision"))
                assertTrue(hasColumn(database, "videos", "duration_seconds"))
                if (version >= 2) {
                    assertEquals("trashed", text(database, "SELECT status FROM channel_state WHERE id='UC1234567890123456789012'"))
                    assertEquals("video-delete", text(database, "SELECT batch_id FROM video_state WHERE id='M7lc1UVf-VE'"))
                }
                if (version >= 3)
                    assertEquals("video", text(database, "SELECT kind FROM videos WHERE id='M7lc1UVf-VE'"))
                if (version >= 4)
                    assertEquals(180, scalar(database, "SELECT duration_seconds FROM videos WHERE id='M7lc1UVf-VE'"))
            } finally {
                helper.close()
            }
        }
    }

    @Test
    fun failedUpgradeRollsBackAndCanBeRetriedWithoutDuplicateSchema() {
        createLegacyDatabase(1, conflictWithLifecycleUpgrade = true)
        assertThrows(SQLiteException::class.java) {
            LibraryDatabase.open(context).writableDatabase
        }

        val raw = SQLiteDatabase.openDatabase(
            context.getDatabasePath(LibraryDatabase.DATABASE_NAME).path,
            null,
            SQLiteDatabase.OPEN_READWRITE,
        )
        try {
            assertEquals(1, raw.version)
            assertFalse(hasTable(raw, "channel_state"))
            assertFalse(hasColumn(raw, "videos", "kind"))
            raw.execSQL("DROP TABLE video_state")
        } finally {
            raw.close()
        }

        val helper = LibraryDatabase.open(context)
        try {
            assertEquals(LibraryDatabase.SCHEMA_VERSION, helper.writableDatabase.version)
            assertEquals(0, scalar(helper.writableDatabase, "SELECT COUNT(*) FROM channel_state"))
            assertTrue(hasColumn(helper.writableDatabase, "videos", "duration_seconds"))
        } finally {
            helper.close()
        }
    }

    private fun createLegacyDatabase(version: Int, conflictWithLifecycleUpgrade: Boolean = false) {
        val path = context.getDatabasePath(LibraryDatabase.DATABASE_NAME)
        path.parentFile?.mkdirs()
        val database = SQLiteDatabase.openOrCreateDatabase(path, null)
        try {
            database.execSQL("PRAGMA foreign_keys=ON")
            createBaseTables(database, version)
            database.execSQL("INSERT INTO channels(owner_id,id,title,last_fetched) VALUES ('local','UC1234567890123456789012','Channel',123)")
            database.execSQL("INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at,watched,watch_later${if (version >= 3) ",kind,date_precision" else ""}${if (version >= 4) ",duration_seconds" else ""}) VALUES ('local','M7lc1UVf-VE','Newest','UC1234567890123456789012','Channel','2026-01-02T00:00:00.000Z','2026-01-03T00:00:00.000Z',1,1${if (version >= 3) ",'video','unknown'" else ""}${if (version >= 4) ",180" else ""})")
            database.execSQL("INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at) VALUES ('local','dQw4w9WgXcQ','Older','UC1234567890123456789012','Channel','2025-01-02T00:00:00.000Z','2025-01-03T00:00:00.000Z')")
            database.execSQL("INSERT INTO groups(owner_id,id,name) VALUES ('local','g1','Group')")
            database.execSQL("INSERT INTO memberships(owner_id,group_id,channel_id) VALUES ('local','g1','UC1234567890123456789012')")
            database.execSQL("INSERT INTO playlists(owner_id,id,name) VALUES ('local','p1','Playlist')")
            database.execSQL("INSERT INTO entries(owner_id,playlist_id,video_id,position) VALUES ('local','p1','M7lc1UVf-VE',8)")
            database.execSQL("INSERT INTO entries(owner_id,playlist_id,video_id,position) VALUES ('local','p1','dQw4w9WgXcQ',2)")
            database.execSQL("INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created,error) VALUES ('M7lc1UVf-VE','Newest','complete',100,'M7lc1UVf-VE.mp4',1024,720,1,'')")
            database.execSQL("INSERT INTO preferences(key,value) VALUES ('playbackQuality','720')")
            database.execSQL("INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local','M7lc1UVf-VE',42,180,99)")
            if (version >= 2) {
                database.execSQL("INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES ('UC1234567890123456789012','trashed','followed',77,'channel-delete')")
                database.execSQL("INSERT INTO video_state(id,deleted_at,batch_id,purged) VALUES ('M7lc1UVf-VE',77,'video-delete',0)")
            }
            if (conflictWithLifecycleUpgrade)
                database.execSQL("CREATE TABLE video_state(id TEXT PRIMARY KEY)")
            database.version = version
        } finally {
            database.close()
        }
    }

    private fun createBaseTables(database: SQLiteDatabase, version: Int) {
        database.execSQL("CREATE TABLE channels(owner_id TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,last_fetched INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner_id,id))")
        database.execSQL("CREATE TABLE videos(owner_id TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,channel_id TEXT,channel_title TEXT NOT NULL,published_at TEXT NOT NULL,added_at TEXT NOT NULL,watched INTEGER NOT NULL DEFAULT 0,watch_later INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner_id,id))")
        if (version >= 3) {
            database.execSQL("ALTER TABLE videos ADD COLUMN kind TEXT")
            database.execSQL("ALTER TABLE videos ADD COLUMN date_precision TEXT")
        }
        if (version >= 4) database.execSQL("ALTER TABLE videos ADD COLUMN duration_seconds INTEGER")
        database.execSQL("CREATE TABLE groups(owner_id TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(owner_id,id))")
        database.execSQL("CREATE TABLE playlists(owner_id TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,PRIMARY KEY(owner_id,id))")
        database.execSQL("CREATE TABLE memberships(owner_id TEXT NOT NULL,group_id TEXT NOT NULL,channel_id TEXT NOT NULL,PRIMARY KEY(owner_id,group_id,channel_id),FOREIGN KEY(owner_id,group_id) REFERENCES groups(owner_id,id) ON DELETE CASCADE,FOREIGN KEY(owner_id,channel_id) REFERENCES channels(owner_id,id) ON DELETE CASCADE)")
        database.execSQL("CREATE TABLE entries(owner_id TEXT NOT NULL,playlist_id TEXT NOT NULL,video_id TEXT NOT NULL,position INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(owner_id,playlist_id,video_id),FOREIGN KEY(owner_id,playlist_id) REFERENCES playlists(owner_id,id) ON DELETE CASCADE,FOREIGN KEY(owner_id,video_id) REFERENCES videos(owner_id,id) ON DELETE CASCADE)")
        database.execSQL("CREATE TABLE downloads(id TEXT PRIMARY KEY,title TEXT NOT NULL,status TEXT NOT NULL,progress REAL NOT NULL DEFAULT 0,filename TEXT,bytes INTEGER NOT NULL DEFAULT 0,quality INTEGER NOT NULL,created INTEGER NOT NULL,error TEXT NOT NULL DEFAULT '')")
        database.execSQL("CREATE TABLE preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL)")
        database.execSQL("CREATE TABLE playback_progress(owner_id TEXT NOT NULL,video_id TEXT NOT NULL,position REAL NOT NULL,duration REAL NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner_id,video_id),FOREIGN KEY(owner_id,video_id) REFERENCES videos(owner_id,id) ON DELETE CASCADE)")
        if (version >= 2) {
            createLifecycleTables(database)
        }
    }

    private fun createLifecycleTables(database: SQLiteDatabase) {
        database.execSQL("CREATE TABLE channel_state(id TEXT PRIMARY KEY,status TEXT NOT NULL,previous_status TEXT NOT NULL DEFAULT 'followed',deleted_at INTEGER NOT NULL DEFAULT 0,batch_id TEXT NOT NULL DEFAULT '')")
        database.execSQL("CREATE TABLE video_state(id TEXT PRIMARY KEY,deleted_at INTEGER NOT NULL,batch_id TEXT NOT NULL,purged INTEGER NOT NULL DEFAULT 0)")
    }

    private fun hasTable(database: SQLiteDatabase, name: String): Boolean =
        scalar(database, "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='$name'") > 0

    private fun hasColumn(database: SQLiteDatabase, table: String, name: String): Boolean =
        database.rawQuery("PRAGMA table_info($table)", null).use { cursor ->
            val index = cursor.getColumnIndex("name")
            while (cursor.moveToNext()) if (cursor.getString(index) == name) return@use true
            false
        }

    private fun scalar(database: SQLiteDatabase, sql: String): Long =
        database.rawQuery(sql, null).use { cursor ->
            assertTrue("No value from query: $sql", cursor.moveToFirst())
            cursor.getLong(0)
        }

    private fun text(database: SQLiteDatabase, sql: String): String =
        database.rawQuery(sql, null).use { cursor ->
            assertTrue("No value from query: $sql", cursor.moveToFirst())
            cursor.getString(0)
        }
}
