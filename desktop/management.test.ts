import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openStore } from "./store.ts";
import { saveChannel, mutateLibrary, loadLibrary } from "../lib/library.ts";
import { readManagedLibrary, manageLibrary } from "./management.ts";
import { exportPortable, importPortable } from "./portable.ts";
import { writeFile } from "node:fs/promises";

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);
const channelId = "UC_x5XG1OV2P6uZZ5FSM9Ttw",
  otherId = "UC0000000000000000000000";
const video = (id: string, cid = channelId) => ({
  id,
  title: id,
  channelId: cid,
  channelTitle: cid,
  publishedAt: "2026-11-20T00:00:00Z",
});
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-management-")),
    store = openStore(dir, schema);
  await saveChannel(store.db, "local", {
    id: channelId,
    title: "First",
    videos: [video("M7lc1UVf-VE"), video("jNQXAC9IVRw")],
  });
  await saveChannel(store.db, "local", {
    id: otherId,
    title: "Other",
    videos: [video("BaW_jenozKc", otherId)],
  });
  return {
    store,
    dir,
    async close() {
      store.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test("channel trash hides its videos without touching another channel; restore preserves individual trash", async () => {
  const f = await fixture();
  try {
    manageLibrary(f.store, { type: "video.trash", ids: ["jNQXAC9IVRw"] });
    manageLibrary(f.store, { type: "channel.trash", id: channelId });
    let data = await readManagedLibrary(f.store);
    assert.deepEqual(
      data.state.videos.map((v) => v.id),
      ["BaW_jenozKc"],
    );
    assert.equal(data.management.trash.channels.length, 1);
    assert.equal(data.management.trash.videos.length, 2);
    manageLibrary(f.store, {
      type: "trash.restore",
      kind: "channel",
      ids: [channelId],
    });
    data = await readManagedLibrary(f.store);
    assert.deepEqual(
      new Set(data.state.videos.map((v) => v.id)),
      new Set(["M7lc1UVf-VE", "BaW_jenozKc"]),
    );
    assert.deepEqual(
      data.management.trash.videos.map((v) => v.id),
      ["jNQXAC9IVRw"],
    );
    manageLibrary(f.store, {
      type: "trash.restore",
      kind: "video",
      ids: ["jNQXAC9IVRw"],
    });
    assert.equal((await readManagedLibrary(f.store)).state.videos.length, 3);
  } finally {
    await f.close();
  }
});

test("unfollow retains library content and trash tombstones suppress refreshed and purged videos", async () => {
  const f = await fixture();
  try {
    manageLibrary(f.store, { type: "channel.unfollow", id: channelId });
    let data = await readManagedLibrary(f.store);
    assert.equal(data.management.channels[channelId], "unfollowed");
    assert.equal(data.state.videos.length, 3);
    manageLibrary(f.store, { type: "video.trash", ids: ["M7lc1UVf-VE"] });
    await saveChannel(f.store.db, "local", {
      id: channelId,
      title: "First",
      videos: [video("M7lc1UVf-VE")],
    });
    assert.equal((await readManagedLibrary(f.store)).state.videos.length, 2);
    manageLibrary(f.store, {
      type: "trash.purge",
      kind: "video",
      ids: ["M7lc1UVf-VE"],
    });
    assert.equal(
      (await loadLibrary(f.store.db, "local")).videos.some(
        (v) => v.id === "M7lc1UVf-VE",
      ),
      false,
    );
    await saveChannel(f.store.db, "local", {
      id: channelId,
      title: "First",
      videos: [video("M7lc1UVf-VE")],
    });
    data = await readManagedLibrary(f.store);
    assert.equal(data.state.videos.length, 2);
    assert.equal(data.management.trash.videos.length, 0);
    manageLibrary(f.store, { type: "channel.follow", id: channelId });
    assert.equal(
      (await readManagedLibrary(f.store)).management.channels[channelId],
      "followed",
    );
  } finally {
    await f.close();
  }
});

test("bulk validation is atomic and playlists survive trash/restore but lose only purged entries", async () => {
  const f = await fixture();
  try {
    await mutateLibrary(f.store.db, "local", {
      type: "playlist.create",
      name: "Keep order",
    });
    const id = (await loadLibrary(f.store.db, "local")).playlists[0].id;
    for (const videoId of ["M7lc1UVf-VE", "BaW_jenozKc"])
      await mutateLibrary(f.store.db, "local", {
        type: "playlist.entry",
        playlistId: id,
        videoId,
        saved: true,
      });
    assert.throws(() =>
      manageLibrary(f.store, {
        type: "video.trash",
        ids: ["M7lc1UVf-VE", "invalid"],
      }),
    );
    assert.equal((await readManagedLibrary(f.store)).state.videos.length, 3);
    manageLibrary(f.store, { type: "video.trash", ids: ["M7lc1UVf-VE"] });
    assert.equal((await readManagedLibrary(f.store)).state.entries.length, 1);
    manageLibrary(f.store, {
      type: "trash.restore",
      kind: "video",
      ids: ["M7lc1UVf-VE"],
    });
    assert.equal((await readManagedLibrary(f.store)).state.entries.length, 2);
    manageLibrary(f.store, { type: "video.trash", ids: ["M7lc1UVf-VE"] });
    manageLibrary(f.store, {
      type: "trash.purge",
      kind: "video",
      ids: ["M7lc1UVf-VE"],
    });
    assert.equal((await loadLibrary(f.store.db, "local")).entries.length, 1);
  } finally {
    await f.close();
  }
});

test("migration backs up existing data once and recovers previously removed channels as unfollowed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-migration-"));
  try {
    const old = new DatabaseSync(join(dir, "library.sqlite"));
    old.exec(schema);
    old
      .prepare(
        "INSERT INTO videos(owner_id,id,title,channel_id,channel_title,published_at,added_at,watched,watch_later) VALUES ('local',?,'Legacy',?,'Old channel','2026-11-20','2026-11-20',1,1)",
      )
      .run("M7lc1UVf-VE", channelId);
    old.close();
    let s = openStore(dir, schema);
    let data = await readManagedLibrary(s);
    assert.equal(data.state.videos[0].watched, true);
    assert.equal(data.state.videos[0].watchLater, true);
    assert.equal(data.state.channels[0].id, channelId);
    assert.equal(data.management.channels[channelId], "unfollowed");
    s.close();
    const backups = await readdir(join(dir, "backups"));
    assert.equal(backups.length, 1);
    s = openStore(dir, schema);
    s.close();
    assert.deepEqual(await readdir(join(dir, "backups")), backups);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("portable transfer preserves trash, follow state and tombstones without overriding local choices", async () => {
  const a = await fixture(),
    b = await fixture();
  try {
    manageLibrary(a.store, { type: "channel.unfollow", id: otherId });
    manageLibrary(a.store, { type: "video.trash", ids: ["jNQXAC9IVRw"] });
    manageLibrary(a.store, { type: "channel.trash", id: channelId });
    const chunks = [];
    for await (const c of exportPortable(a.store, false)) chunks.push(c);
    const path = join(a.dir, "state.qanaaty");
    await writeFile(path, Buffer.concat(chunks));
    const emptyDir = await mkdtemp(join(tmpdir(), "qanaaty-transfer-")),
      s = openStore(emptyDir, schema);
    try {
      await importPortable(s, path);
      const data = await readManagedLibrary(s);
      assert.equal(data.management.channels[otherId], "unfollowed");
      assert.equal(data.management.trash.channels.length, 1);
      assert.equal(data.management.trash.videos.length, 2);
      manageLibrary(s, {
        type: "trash.restore",
        kind: "channel",
        ids: [channelId],
      });
      assert.deepEqual(
        (await readManagedLibrary(s)).management.trash.videos.map((v) => v.id),
        ["jNQXAC9IVRw"],
      );
    } finally {
      s.close();
      await rm(emptyDir, { recursive: true, force: true });
    }
    await importPortable(b.store, path);
    const data = await readManagedLibrary(b.store);
    assert.equal(data.state.videos.length, 3);
    assert.equal(data.management.trash.channels.length, 0);
    assert.equal(data.management.channels[otherId], "followed");
  } finally {
    await a.close();
    await b.close();
  }
});

test("portable metadata is validated before writes, accepts old archives, and keeps purged downloads hidden", async () => {
  const f = await fixture(),
    dir = await mkdtemp(join(tmpdir(), "qanaaty-compat-")),
    target = openStore(dir, schema);
  try {
    const id = "M7lc1UVf-VE",
      filename = id + "-retained.mp4";
    await writeFile(join(f.store.mediaDir, filename), "retained-media");
    f.store.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?,'complete',100,?,14,360,?)",
      )
      .run(id, "Retained", filename, Date.now());
    manageLibrary(f.store, { type: "video.trash", ids: [id] });
    manageLibrary(f.store, { type: "trash.purge", kind: "video", ids: [id] });
    const chunks = [];
    for await (const c of exportPortable(f.store, true)) chunks.push(c);
    const archive = Buffer.concat(chunks),
      length = archive.readUInt32BE(9),
      manifest = JSON.parse(archive.subarray(13, 13 + length).toString());
    const path = join(f.dir, "transfer.qanaaty");
    const bad = {
      ...manifest,
      management: {
        ...manifest.management,
        videos: [{ ...manifest.management.videos[0], batch_id: "../bad" }],
      },
    };
    const metadata = Buffer.from(JSON.stringify(bad)),
      prefix = Buffer.alloc(13);
    prefix.write("QANAATY4\n");
    prefix.writeUInt32BE(metadata.length, 9);
    await writeFile(
      path,
      Buffer.concat([prefix, metadata, archive.subarray(13 + length)]),
    );
    await assert.rejects(importPortable(target, path), /lifecycle/);
    assert.equal((await loadLibrary(target.db, "local")).videos.length, 0);
    assert.deepEqual(await readdir(target.mediaDir), []);
    await writeFile(path, archive);
    await importPortable(target, path);
    assert.equal(
      (await readManagedLibrary(target)).state.videos.some((v) => v.id === id),
      false,
    );
    assert.equal(target.downloads()[0].id, id);
    assert.equal(
      await readFile(
        join(target.mediaDir, target.downloads()[0].filename ?? "missing"),
        "utf8",
      ),
      "retained-media",
    );
    // Version 3 has no lifecycle state and remains importable.
    delete manifest.management;
    const old = Buffer.from(JSON.stringify(manifest));
    prefix.write("QANAATY3\n");
    prefix.writeUInt32BE(old.length, 9);
    await writeFile(
      path,
      Buffer.concat([prefix, old, archive.subarray(13 + length)]),
    );
    await importPortable(target, path);
    assert.equal(
      (await readManagedLibrary(target)).state.videos.some((v) => v.id === id),
      false,
    );
  } finally {
    target.close();
    await rm(dir, { recursive: true, force: true });
    await f.close();
  }
});

test("portable migration export retains more than 200 recovered historical channels", async () => {
  const f = await fixture(),
    dir = await mkdtemp(join(tmpdir(), "qanaaty-many-")),
    target = openStore(dir, schema);
  try {
    for (let i = 1; i <= 201; i++)
      f.store.sql
        .prepare(
          "INSERT INTO channels(owner_id,id,title,last_fetched) VALUES ('local',?,?,0)",
        )
        .run("UC" + String(i).padStart(22, "0"), "Recovered " + i);
    const chunks = [];
    for await (const c of exportPortable(f.store, false)) chunks.push(c);
    const path = join(f.dir, "many.qanaaty");
    await writeFile(path, Buffer.concat(chunks));
    await importPortable(target, path);
    assert.equal((await loadLibrary(target.db, "local")).channels.length, 203);
  } finally {
    target.close();
    await rm(dir, { recursive: true, force: true });
    await f.close();
  }
});

test("imported new videos respect a locally trashed or purged channel", async () => {
  for (const purge of [false, true]) {
    const source = await fixture(),
      target = await fixture();
    try {
      await saveChannel(source.store.db, "local", {
        id: channelId,
        title: "First",
        videos: [video("a1234567890")],
      });
      manageLibrary(target.store, { type: "channel.trash", id: channelId });
      if (purge)
        manageLibrary(target.store, {
          type: "trash.purge",
          kind: "channel",
          ids: [channelId],
        });
      const chunks = [];
      for await (const c of exportPortable(source.store, false)) chunks.push(c);
      const path = join(source.dir, "merge.qanaaty");
      await writeFile(path, Buffer.concat(chunks));
      await importPortable(target.store, path);
      let data = await readManagedLibrary(target.store);
      assert.equal(
        data.state.videos.some((v) => v.id === "a1234567890"),
        false,
      );
      if (!purge) {
        manageLibrary(target.store, {
          type: "trash.restore",
          kind: "channel",
          ids: [channelId],
        });
        data = await readManagedLibrary(target.store);
        assert.equal(
          data.state.videos.some((v) => v.id === "a1234567890"),
          true,
        );
      }
    } finally {
      await source.close();
      await target.close();
    }
  }
});

test("archive rejects shared channel batches and restores cannot affect a different channel even with corrupt local marks", async () => {
  const f = await fixture(),
    dir = await mkdtemp(join(tmpdir(), "qanaaty-batches-")),
    target = openStore(dir, schema);
  try {
    manageLibrary(f.store, { type: "channel.trash", id: channelId });
    manageLibrary(f.store, { type: "channel.trash", id: otherId });
    f.store.sql
      .prepare(
        "UPDATE channel_state SET batch_id=(SELECT batch_id FROM channel_state WHERE id=?) WHERE id=?",
      )
      .run(channelId, otherId);
    f.store.sql
      .prepare(
        "UPDATE video_state SET batch_id=(SELECT batch_id FROM channel_state WHERE id=?) WHERE id=?",
      )
      .run(channelId, "BaW_jenozKc");
    const chunks = [];
    for await (const c of exportPortable(f.store, false)) chunks.push(c);
    const path = join(f.dir, "bad-batch.qanaaty");
    await writeFile(path, Buffer.concat(chunks));
    await assert.rejects(importPortable(target, path), /batch/);
    manageLibrary(f.store, {
      type: "trash.purge",
      kind: "channel",
      ids: [channelId],
    });
    const raw = await loadLibrary(f.store.db, "local");
    assert.equal(
      raw.videos.some((v) => v.id === "BaW_jenozKc"),
      true,
    );
  } finally {
    target.close();
    await rm(dir, { recursive: true, force: true });
    await f.close();
  }
});

test("media import keeps an existing stopped job manageable instead of orphaning its partial file", async () => {
  const source = await fixture(),
    target = await fixture(),
    id = "M7lc1UVf-VE";
  try {
    const complete = id + "-complete.mp4",
      partial = id + "-old.mp4";
    await writeFile(join(source.store.mediaDir, complete), "whole");
    await writeFile(join(target.store.mediaDir, partial + ".part"), "partial");
    source.store.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?,'complete',100,?,5,360,?)",
      )
      .run(id, "Whole", complete, Date.now());
    target.store.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?,'cancelled',0,?,0,360,?)",
      )
      .run(id, "Stopped", partial, Date.now());
    const chunks = [];
    for await (const c of exportPortable(source.store, true)) chunks.push(c);
    const path = join(source.dir, "media.qanaaty");
    await writeFile(path, Buffer.concat(chunks));
    await importPortable(target.store, path);
    assert.equal(target.store.downloads()[0].status, "cancelled");
    assert.equal(target.store.downloads()[0].filename, partial);
    assert.deepEqual(await readdir(target.store.mediaDir), [partial + ".part"]);
  } finally {
    await source.close();
    await target.close();
  }
});
