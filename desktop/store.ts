import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Database, Statement } from "../lib/types.ts";

export type Download = {
  id: string;
  title: string;
  status: string;
  progress: number;
  filename: string | null;
  bytes: number;
  quality: number;
  created: number;
  error: string;
};
export function openStore(dataDir: string, schema: string) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const mediaDir = join(dataDir, "downloads");
  mkdirSync(mediaDir, { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(join(dataDir, "library.sqlite"));
  sql.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
  );
  const existing = !!sql
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='channels'",
    )
    .get();
  let backedUp = false;
  if (!existing) sql.exec(schema);
  sql.exec(
    "CREATE TABLE IF NOT EXISTS downloads(id TEXT PRIMARY KEY,title TEXT NOT NULL,status TEXT NOT NULL,progress REAL NOT NULL DEFAULT 0,filename TEXT,bytes INTEGER NOT NULL DEFAULT 0,quality INTEGER NOT NULL,created INTEGER NOT NULL,error TEXT NOT NULL DEFAULT '')",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
  );
  if (
    !sql
      .prepare("SELECT name FROM sqlite_master WHERE name='video_state'")
      .get()
  ) {
    if (existing) {
      const backupDir = join(dataDir, "backups");
      mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      sql
        .prepare("VACUUM INTO ?")
        .run(join(backupDir, `library-before-0.2-${Date.now()}.sqlite`));
      backedUp = true;
    }
    sql.exec("BEGIN IMMEDIATE");
    try {
      sql.exec(
        "CREATE TABLE channel_state(id TEXT PRIMARY KEY,status TEXT NOT NULL CHECK(status IN ('followed','unfollowed','trashed','purged')),previous_status TEXT NOT NULL DEFAULT 'followed',deleted_at INTEGER NOT NULL DEFAULT 0,batch_id TEXT NOT NULL DEFAULT ''); CREATE TABLE video_state(id TEXT PRIMARY KEY,deleted_at INTEGER NOT NULL,batch_id TEXT NOT NULL,purged INTEGER NOT NULL DEFAULT 0 CHECK(purged IN (0,1)))",
      );
      const orphaned = sql
        .prepare(
          "SELECT channel_id AS id,MIN(channel_title) AS title FROM videos WHERE owner_id='local' AND channel_id IS NOT NULL AND channel_id NOT IN (SELECT id FROM channels WHERE owner_id='local') GROUP BY channel_id",
        )
        .all() as { id: string; title: string }[];
      for (const c of orphaned)
        if (/^UC[A-Za-z0-9_-]{22}$/.test(c.id)) {
          sql
            .prepare(
              "INSERT INTO channels(owner_id,id,title,last_fetched) VALUES ('local',?,?,0)",
            )
            .run(c.id, c.title);
          sql
            .prepare(
              "INSERT INTO channel_state(id,status) VALUES (?,'unfollowed')",
            )
            .run(c.id);
        }
      sql.exec("PRAGMA user_version=2; COMMIT");
    } catch (e) {
      sql.exec("ROLLBACK");
      sql.close();
      throw e;
    }
  }
  const columns = sql.prepare("PRAGMA table_info(videos)").all() as {
    name: string;
  }[];
  if (!columns.some((c) => c.name === "kind")) {
    if (existing && !backedUp) {
      const backupDir = join(dataDir, "backups");
      mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      sql
        .prepare("VACUUM INTO ?")
        .run(
          join(backupDir, `library-before-classification-${Date.now()}.sqlite`),
        );
    }
    sql.exec("BEGIN IMMEDIATE");
    try {
      sql.exec(
        "ALTER TABLE videos ADD COLUMN kind TEXT CHECK(kind IN ('video','short')); ALTER TABLE videos ADD COLUMN date_precision TEXT CHECK(date_precision IN ('approximate','unknown')); PRAGMA user_version=3; COMMIT",
      );
    } catch (e) {
      sql.exec("ROLLBACK");
      sql.close();
      throw e;
    }
  }
  if (!columns.some((c) => c.name === "duration_seconds")) {
    if (existing && !backedUp) {
      const backupDir = join(dataDir, "backups");
      mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      sql
        .prepare("VACUUM INTO ?")
        .run(join(backupDir, `library-before-video-duration-${Date.now()}.sqlite`));
    }
    sql.exec("BEGIN IMMEDIATE");
    try {
      sql.exec(
        "ALTER TABLE videos ADD COLUMN duration_seconds INTEGER CHECK(duration_seconds IS NULL OR duration_seconds > 0); PRAGMA user_version=4; COMMIT",
      );
    } catch (e) {
      sql.exec("ROLLBACK");
      sql.close();
      throw e;
    }
  }
  sql.exec(
    "CREATE TABLE IF NOT EXISTS playback_progress(owner_id TEXT NOT NULL,video_id TEXT NOT NULL,position REAL NOT NULL,duration REAL NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner_id,video_id),FOREIGN KEY(owner_id,video_id) REFERENCES videos(owner_id,id) ON DELETE CASCADE)",
  );
  sql
    .prepare(
      "UPDATE downloads SET status='failed',error='interrupted' WHERE status='running'",
    )
    .run();
  const runners = new WeakMap<Statement, () => unknown>();
  const prepare = (query: string): Statement => {
    const stmt = sql.prepare(query);
    let values: (string | number | null)[] = [];
    const bound: Statement = {
      bind(...params) {
        values = params;
        return bound;
      },
      async all<T>() {
        return { results: stmt.all(...values) as T[] };
      },
      async first<T>() {
        return (stmt.get(...values) ?? null) as T | null;
      },
      async run() {
        return stmt.run(...values);
      },
    };
    runners.set(bound, () => stmt.run(...values));
    return bound;
  };
  const db: Database = {
    prepare,
    async batch(statements) {
      const outer = sql.isTransaction;
      if (!outer) sql.exec("BEGIN IMMEDIATE");
      try {
        const result = [];
        for (const stmt of statements) {
          const run = runners.get(stmt);
          if (!run) throw new Error("Statement belongs to another database");
          result.push(run());
        }
        if (!outer) sql.exec("COMMIT");
        return result;
      } catch (e) {
        if (!outer) sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return {
    sql,
    db,
    dataDir,
    mediaDir,
    downloads: () =>
      sql
        .prepare("SELECT * FROM downloads ORDER BY created DESC")
        .all() as Download[],
    close: () => sql.close(),
  };
}
export type Store = ReturnType<typeof openStore>;
