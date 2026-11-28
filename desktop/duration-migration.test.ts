import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLibrary, saveVideo } from "../lib/library.ts";
import { openStore } from "./store.ts";

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);

test("adds duration to an existing library after making a safety backup", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-duration-migration-")),
    database = new DatabaseSync(join(dir, "library.sqlite"));
  database.exec(schema);
  database.exec(
    "ALTER TABLE videos ADD COLUMN kind TEXT; ALTER TABLE videos ADD COLUMN date_precision TEXT; CREATE TABLE channel_state(id TEXT PRIMARY KEY,status TEXT NOT NULL,previous_status TEXT NOT NULL DEFAULT 'followed',deleted_at INTEGER NOT NULL DEFAULT 0,batch_id TEXT NOT NULL DEFAULT ''); CREATE TABLE video_state(id TEXT PRIMARY KEY,deleted_at INTEGER NOT NULL,batch_id TEXT NOT NULL,purged INTEGER NOT NULL DEFAULT 0);",
  );
  database
    .prepare(
      "INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at,watched,watch_later,kind,date_precision) VALUES ('local','M7lc1UVf-VE','Video',NULL,'YouTube','2026-11-20','2026-11-20',0,0,'video',NULL)",
    )
    .run();
  database.close();

  const store = openStore(dir, schema);
  try {
    const migrated = await loadLibrary(store.db, "local");
    assert.equal(migrated.videos[0].id, "M7lc1UVf-VE");
    assert.equal(migrated.videos[0].duration, undefined);
    const backups = await readdir(join(dir, "backups"));
    assert.ok(backups.some((name) => name.startsWith("library-before-video-duration-")));

    await saveVideo(store.db, "local", {
      id: "jNQXAC9IVRw",
      title: "A short clip",
      channelId: null,
      channelTitle: "YouTube",
      publishedAt: "2026-11-28T00:00:00.000Z",
      duration: 48,
    });
    const saved = await loadLibrary(store.db, "local");
    assert.equal(saved.videos.find((video) => video.id === "jNQXAC9IVRw")?.duration, 48);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
