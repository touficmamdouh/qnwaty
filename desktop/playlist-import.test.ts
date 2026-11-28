import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadLibrary, mutateLibrary, saveVideo } from "../lib/library.ts";
import type { VideoInput } from "../lib/types.ts";
import { manageLibrary, readManagedLibrary } from "./management.ts";
import { exportPortable, importPortable } from "./portable.ts";
import { openStore } from "./store.ts";
import type { Store } from "./store.ts";

type SnapshotSource = {
  title: string;
  videos: VideoInput[];
  skippedCount: number;
};
type SnapshotResult = {
  playlistId: string;
  title: string;
  importedCount: number;
  skippedCount: number;
};
type Importer = (store: Store, source: SnapshotSource) => Promise<SnapshotResult>;

async function importer(): Promise<Importer> {
  const modulePath = "./local-playlist-import.ts";
  const loaded = (await import(modulePath).catch(() => undefined)) as
    | { saveYouTubePlaylistSnapshot?: Importer }
    | undefined;
  assert.equal(
    typeof loaded?.saveYouTubePlaylistSnapshot,
    "function",
    "saveYouTubePlaylistSnapshot is exported",
  );
  return loaded!.saveYouTubePlaylistSnapshot!;
}

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);
const video = (id: string, title = id): VideoInput => ({
  id,
  title,
  channelId: null,
  channelTitle: "YouTube",
  publishedAt: "2026-11-20T00:00:00Z",
});

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-playlist-import-"));
  const store = openStore(join(dir, "data"), schema);
  return {
    dir,
    store,
    async close() {
      store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("imports unique videos in source order and reuses existing watched records", async () => {
  const saveSnapshot = await importer();
  const f = await fixture();
  try {
    await saveVideo(f.store.db, "local", video("M7lc1UVf-VE", "Old title"));
    await mutateLibrary(f.store.db, "local", {
      type: "video.flags",
      id: "M7lc1UVf-VE",
      watched: true,
      watchLater: true,
    });
    manageLibrary(f.store, { type: "video.trash", ids: ["M7lc1UVf-VE"] });

    const result = await saveSnapshot(f.store, {
      title: "Saved videos",
      videos: [
        video("M7lc1UVf-VE", "Updated title"),
        video("BaW_jenozKc", "Second video"),
        video("M7lc1UVf-VE", "Duplicate title"),
      ],
      skippedCount: 2,
    });
    const library = await loadLibrary(f.store.db, "local");
    const managed = await readManagedLibrary(f.store);
    const entries = library.entries
      .filter((entry) => entry.playlistId === result.playlistId)
      .sort((a, b) => a.position - b.position);
    const existing = library.videos.find((item) => item.id === "M7lc1UVf-VE");

    assert.equal(result.title, "Saved videos");
    assert.equal(result.importedCount, 2);
    assert.equal(result.skippedCount, 2);
    assert.deepEqual(
      entries.map((entry) => [entry.position, entry.videoId]),
      [
        [0, "M7lc1UVf-VE"],
        [1, "BaW_jenozKc"],
      ],
    );
    assert.equal(existing?.title, "Updated title");
    assert.equal(existing?.watched, true);
    assert.equal(existing?.watchLater, true);
    assert.equal(managed.state.videos.some((item) => item.id === "M7lc1UVf-VE"), true);
    assert.equal(f.store.sql.prepare("SELECT COUNT(*) AS count FROM video_state").get()?.count, 0);
  } finally {
    await f.close();
  }
});

test("sparse playlist metadata does not replace richer metadata already in the library", async () => {
  const saveSnapshot = await importer();
  const f = await fixture();
  try {
    const known: VideoInput = {
      ...video("M7lc1UVf-VE", "Known title"),
      channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
      channelTitle: "Google for Developers",
      publishedAt: "2024-06-01T12:00:00.000Z",
      datePrecision: "approximate",
      duration: 543,
    };
    await saveVideo(f.store.db, "local", known);

    await saveSnapshot(f.store, {
      title: "Sparse metadata",
      videos: [
        {
          ...video("M7lc1UVf-VE"),
          title: "M7lc1UVf-VE",
          publishedAt: "1970-01-01T00:00:00.000Z",
          datePrecision: "unknown",
        },
      ],
      skippedCount: 0,
    });

    const saved = (await loadLibrary(f.store.db, "local")).videos.find(
      (item) => item.id === known.id,
    );
    assert.equal(saved?.title, "Known title");
    assert.equal(saved?.channelId, known.channelId);
    assert.equal(saved?.channelTitle, known.channelTitle);
    assert.equal(saved?.publishedAt, known.publishedAt);
    assert.equal(saved?.datePrecision, "approximate");
    assert.equal(saved?.duration, 543);
  } finally {
    await f.close();
  }
});

test("rejects a full playlist library and more than 10,000 source videos without writes", async () => {
  const saveSnapshot = await importer();
  const f = await fixture();
  try {
    const insert = f.store.sql.prepare(
      "INSERT INTO playlists (owner_id,id,name) VALUES ('local',?,?)",
    );
    for (let index = 0; index < 100; index++)
      insert.run(`existing-${index}`, `Existing ${index}`);

    await assert.rejects(
      saveSnapshot(f.store, {
        title: "Too many playlists",
        videos: [video("M7lc1UVf-VE")],
        skippedCount: 0,
      }),
      /100/,
    );
    assert.equal((await loadLibrary(f.store.db, "local")).videos.length, 0);
    assert.equal((await loadLibrary(f.store.db, "local")).playlists.length, 100);

    f.store.sql.prepare("DELETE FROM playlists").run();
    const tooMany = Array.from({ length: 10_001 }, (_, index) =>
      video(String(index + 1).padStart(11, "0")),
    );
    await assert.rejects(
      saveSnapshot(f.store, {
        title: "Too many videos",
        videos: tooMany,
        skippedCount: 0,
      }),
      /10,000/,
    );
    assert.equal((await loadLibrary(f.store.db, "local")).videos.length, 0);
    assert.equal((await loadLibrary(f.store.db, "local")).playlists.length, 0);
  } finally {
    await f.close();
  }
});

test("a portable archive keeps an imported playlist and its order", async () => {
  const saveSnapshot = await importer();
  const root = await mkdtemp(join(tmpdir(), "qanaaty-playlist-archive-"));
  const source = openStore(join(root, "source"), schema);
  const target = openStore(join(root, "target"), schema);
  const path = join(root, "library.qanaaty");
  try {
    const result = await saveSnapshot(source, {
      title: "Archive order",
      videos: [video("BaW_jenozKc"), video("M7lc1UVf-VE")],
      skippedCount: 0,
    });
    const chunks: Buffer[] = [];
    for await (const chunk of exportPortable(source, false)) chunks.push(chunk);
    await writeFile(path, Buffer.concat(chunks));
    await importPortable(target, path);

    const library = await loadLibrary(target.db, "local");
    const restoredList = library.playlists.find((item) => item.id === result.playlistId);
    assert.equal(restoredList?.name, "Archive order");
    assert.deepEqual(
      library.entries
        .filter((entry) => entry.playlistId === result.playlistId)
        .sort((a, b) => a.position - b.position)
        .map((entry) => entry.videoId),
      ["BaW_jenozKc", "M7lc1UVf-VE"],
    );
  } finally {
    source.close();
    target.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("rolls back videos, playlist entries, and trash cleanup when an invalid video fails validation", async () => {
  const saveSnapshot = await importer();
  const f = await fixture();
  try {
    await saveVideo(f.store.db, "local", video("M7lc1UVf-VE", "Keep hidden"));
    manageLibrary(f.store, { type: "video.trash", ids: ["M7lc1UVf-VE"] });
    const before = await loadLibrary(f.store.db, "local");
    await assert.rejects(
      saveSnapshot(f.store, {
        title: "Must roll back",
        videos: [
          video("BaW_jenozKc", "Inserted before failure"),
          video("M7lc1UVf-VE", "Restored before failure"),
          { ...video("jNQXAC9IVRw"), channelId: "not-a-channel-id" },
        ],
        skippedCount: 0,
      }),
    );

    assert.deepEqual(await loadLibrary(f.store.db, "local"), before);
    assert.equal((await readManagedLibrary(f.store)).state.videos.length, 0);
    assert.equal(
      f.store.sql.prepare("SELECT COUNT(*) AS count FROM video_state").get()?.count,
      1,
    );
  } finally {
    await f.close();
  }
});
