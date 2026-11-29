package app.qanaaty.library

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

class LibraryDatabase private constructor(context: Context) :
    SQLiteOpenHelper(context, DATABASE_NAME, null, SCHEMA_VERSION) {

    init {
        setWriteAheadLoggingEnabled(true)
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        createCoreTables(db)
        createLifecycleTables(db)
        createIndexes(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) createLifecycleTables(db)
        if (oldVersion < 3) {
            db.execSQL(
                "ALTER TABLE videos ADD COLUMN kind TEXT CHECK(kind IN ('video','short'))",
            )
            db.execSQL(
                "ALTER TABLE videos ADD COLUMN date_precision TEXT CHECK(date_precision IN ('approximate','unknown'))",
            )
        }
        if (oldVersion < 4) {
            db.execSQL(
                "ALTER TABLE videos ADD COLUMN duration_seconds INTEGER CHECK(duration_seconds IS NULL OR duration_seconds > 0)",
            )
        }
        createIndexes(db)
    }

    override fun onDowngrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        throw IllegalStateException(
            "Cannot downgrade the Qanaaty library database from $oldVersion to $newVersion.",
        )
    }

    private fun createCoreTables(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE channels (
                owner_id TEXT NOT NULL,
                id TEXT NOT NULL,
                title TEXT NOT NULL,
                last_fetched INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY(owner_id, id)
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE videos (
                owner_id TEXT NOT NULL,
                id TEXT NOT NULL,
                title TEXT NOT NULL,
                channel_id TEXT,
                channel_title TEXT NOT NULL,
                published_at TEXT NOT NULL,
                added_at TEXT NOT NULL,
                watched INTEGER NOT NULL DEFAULT 0 CHECK(watched IN (0,1)),
                watch_later INTEGER NOT NULL DEFAULT 0 CHECK(watch_later IN (0,1)),
                kind TEXT CHECK(kind IN ('video','short')),
                date_precision TEXT CHECK(date_precision IN ('approximate','unknown')),
                duration_seconds INTEGER CHECK(duration_seconds IS NULL OR duration_seconds > 0),
                PRIMARY KEY(owner_id, id)
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE groups (
                owner_id TEXT NOT NULL,
                id TEXT NOT NULL,
                name TEXT NOT NULL,
                PRIMARY KEY(owner_id, id)
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE playlists (
                owner_id TEXT NOT NULL,
                id TEXT NOT NULL,
                name TEXT NOT NULL,
                PRIMARY KEY(owner_id, id)
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE memberships (
                owner_id TEXT NOT NULL,
                group_id TEXT NOT NULL,
                channel_id TEXT NOT NULL,
                PRIMARY KEY(owner_id, group_id, channel_id),
                FOREIGN KEY(owner_id, group_id) REFERENCES groups(owner_id, id) ON DELETE CASCADE,
                FOREIGN KEY(owner_id, channel_id) REFERENCES channels(owner_id, id) ON DELETE CASCADE
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE entries (
                owner_id TEXT NOT NULL,
                playlist_id TEXT NOT NULL,
                video_id TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY(owner_id, playlist_id, video_id),
                FOREIGN KEY(owner_id, playlist_id) REFERENCES playlists(owner_id, id) ON DELETE CASCADE,
                FOREIGN KEY(owner_id, video_id) REFERENCES videos(owner_id, id) ON DELETE CASCADE
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE downloads (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('queued','running','complete','failed','cancelled')),
                progress REAL NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
                filename TEXT,
                bytes INTEGER NOT NULL DEFAULT 0 CHECK(bytes >= 0),
                quality INTEGER NOT NULL,
                created INTEGER NOT NULL,
                error TEXT NOT NULL DEFAULT ''
            )""".trimIndent(),
        )
        db.execSQL(
            "CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
        )
        db.execSQL(
            """CREATE TABLE playback_progress (
                owner_id TEXT NOT NULL,
                video_id TEXT NOT NULL,
                position REAL NOT NULL CHECK(position >= 0),
                duration REAL NOT NULL CHECK(duration > 0),
                updated_at INTEGER NOT NULL,
                PRIMARY KEY(owner_id, video_id),
                FOREIGN KEY(owner_id, video_id) REFERENCES videos(owner_id, id) ON DELETE CASCADE
            )""".trimIndent(),
        )
    }

    private fun createLifecycleTables(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE channel_state (
                id TEXT PRIMARY KEY,
                status TEXT NOT NULL CHECK(status IN ('followed','unfollowed','trashed','purged')),
                previous_status TEXT NOT NULL DEFAULT 'followed',
                deleted_at INTEGER NOT NULL DEFAULT 0,
                batch_id TEXT NOT NULL DEFAULT ''
            )""".trimIndent(),
        )
        db.execSQL(
            """CREATE TABLE video_state (
                id TEXT PRIMARY KEY,
                deleted_at INTEGER NOT NULL,
                batch_id TEXT NOT NULL,
                purged INTEGER NOT NULL DEFAULT 0 CHECK(purged IN (0,1))
            )""".trimIndent(),
        )
    }

    private fun createIndexes(db: SQLiteDatabase) {
        db.execSQL("CREATE INDEX IF NOT EXISTS videos_owner_date ON videos(owner_id, published_at)")
        db.execSQL("CREATE INDEX IF NOT EXISTS entries_playlist_order ON entries(owner_id, playlist_id, position)")
        db.execSQL("CREATE INDEX IF NOT EXISTS downloads_status ON downloads(status, created)")
    }

    companion object {
        const val DATABASE_NAME = "library.sqlite"
        const val SCHEMA_VERSION = 4

        fun open(context: Context): LibraryDatabase =
            LibraryDatabase(context.applicationContext)
    }
}
