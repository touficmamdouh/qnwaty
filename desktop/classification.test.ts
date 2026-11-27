import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChannelResult } from "../lib/types.ts";
import { openStore } from "./store.ts";
import { saveChannel, mutateLibrary } from "../lib/library.ts";
import { readManagedLibrary, manageLibrary } from "./management.ts";
import { exportPortable, importPortable } from "./portable.ts";
const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);
const cid = "UC_x5XG1OV2P6uZZ5FSM9Ttw";
const channel: ChannelResult = {
  id: cid,
  title: "Channel",
  videos: [
    {
      id: "M7lc1UVf-VE",
      title: "A normal 40-second video",
      channelId: cid,
      channelTitle: "Channel",
      publishedAt: "2026-11-20T10:00:00Z",
      kind: "video",
    },
    {
      id: "jNQXAC9IVRw",
      title: "A 126-second Short",
      channelId: cid,
      channelTitle: "Channel",
      publishedAt: "2026-11-21T10:00:00Z",
      kind: "short",
    },
  ],
};
test("classification survives save, flags, refresh, trash and portable transfer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-kind-"));
  const a = openStore(join(dir, "a"), schema),
    b = openStore(join(dir, "b"), schema);
  try {
    await saveChannel(a.db, "local", channel);
    let data = await readManagedLibrary(a);
    assert.equal(
      data.state.videos.find((v) => v.id === "jNQXAC9IVRw")?.kind,
      "short",
    );
    assert.equal(
      data.state.videos.find((v) => v.id === "M7lc1UVf-VE")?.kind,
      "video",
    );
    await mutateLibrary(a.db, "local", {
      type: "video.flags",
      id: "jNQXAC9IVRw",
      watchLater: true,
    });
    manageLibrary(a, { type: "video.trash", ids: ["jNQXAC9IVRw"] });
    await saveChannel(a.db, "local", {
      ...channel,
      videos: channel.videos.map(({ kind, ...v }) => v),
    });
    data = await readManagedLibrary(a);
    assert.equal(data.state.videos.length, 1);
    assert.equal(data.management.trash.videos[0].kind, "short");
    assert.equal(data.management.trash.videos[0].watchLater, true);
    const chunks = [];
    for await (const c of exportPortable(a, false)) chunks.push(c);
    const path = join(dir, "backup.qanaaty");
    await writeFile(path, Buffer.concat(chunks));
    await importPortable(b, path);
    const restored = await readManagedLibrary(b);
    assert.equal(restored.management.trash.videos[0].kind, "short");
    assert.equal(restored.state.videos[0].kind, "video");
  } finally {
    a.close();
    b.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("older libraries upgrade once; unknown refreshes never erase a known type or exact date", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-kind-upgrade-"));
  const { DatabaseSync } = await import("node:sqlite");
  const raw = new DatabaseSync(join(dir, "library.sqlite"));
  raw.exec(schema);
  raw.close();
  let store = openStore(dir, schema);
  try {
    await saveChannel(store.db, "local", channel);
    await saveChannel(store.db, "local", {
      ...channel,
      videos: channel.videos.map(({ kind, ...v }) => ({
        ...v,
        publishedAt: "2026-11-01T00:00:00Z",
        datePrecision: "approximate" as const,
      })),
    });
    const items = (await readManagedLibrary(store)).state.videos;
    assert.equal(items.find((v) => v.id === "jNQXAC9IVRw")?.kind, "short");
    assert.equal(
      items.find((v) => v.id === "jNQXAC9IVRw")?.publishedAt,
      "2026-11-21T10:00:00.000Z",
    );
    assert.equal(
      items.find((v) => v.id === "jNQXAC9IVRw")?.datePrecision,
      undefined,
    );
    const { readdir } = await import("node:fs/promises");
    const before = await readdir(join(dir, "backups"));
    assert.equal(before.length, 1);
    store.close();
    store = openStore(dir, schema);
    assert.deepEqual(await readdir(join(dir, "backups")), before);
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
