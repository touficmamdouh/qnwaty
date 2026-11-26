import test from "node:test";
import assert from "node:assert/strict";
import { createBackup, prepareImport } from "../lib/backup.ts";
import { validateImport } from "../lib/library.ts";
import type { LibraryState } from "../lib/types.ts";

const library: LibraryState = {
  channels: [],
  groups: [],
  playlists: [],
  memberships: [],
  entries: [],
  videos: Array.from({ length: 2001 }, (_, i) => ({
    id: `v${String(i).padStart(10, "0")}`,
    title: `Video ${i}`,
    channelId: null,
    channelTitle: "Added video",
    publishedAt: "2026-11-20T10:00:00Z",
    addedAt: "2026-11-20T10:00:00Z",
    watched: false,
    watchLater: true,
  })),
};
test("every exported video can be restored beyond a single request limit", () => {
  const backup = createBackup(library);
  const parts = prepareImport(JSON.parse(JSON.stringify(backup)));
  assert.equal(parts.flatMap((p) => p.videos).length, 2001);
  for (const part of parts) {
    assert.doesNotThrow(() => validateImport(part));
    assert.ok(
      new TextEncoder().encode(JSON.stringify(part)).length < 2_000_000,
    );
  }
});
test("large legacy exports also restore in bounded requests", () => {
  const parts = prepareImport({ format: "qanaaty", version: 1, ...library });
  assert.equal(parts.flatMap((p) => p.videos).length, 2001);
});
test("validates every backup page before returning any import work", () => {
  const backup = createBackup(library);
  backup.parts.push({
    ...backup.parts[0],
    memberships: [
      { groupId: "missing", channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw" },
    ],
  });
  assert.throws(() => prepareImport(backup));
});
