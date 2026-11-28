import test from "node:test";
import assert from "node:assert/strict";
import type { Video } from "../lib/types.ts";
import {
  formatDuration,
  newlyAddedFirst,
  watchState,
} from "./video-presentation.ts";

const video = (id: string, addedAt: string, publishedAt = addedAt): Video => ({
  id,
  title: id,
  channelId: null,
  channelTitle: "Channel",
  addedAt,
  publishedAt,
  watched: false,
  watchLater: false,
});

test("recently added section sorts by library arrival, not upload date", () => {
  const items = [
    video("older-added", "2026-11-01T00:00:00.000Z", "2026-11-28T00:00:00.000Z"),
    video("newly-added", "2026-11-28T00:00:00.000Z", "2024-01-01T00:00:00.000Z"),
  ];

  assert.deepEqual(newlyAddedFirst(items).map(({ id }) => id), [
    "newly-added",
    "older-added",
  ]);
  assert.deepEqual(items.map(({ id }) => id), ["older-added", "newly-added"]);
});

test("watch state distinguishes watched, in-progress and not-started videos", () => {
  assert.equal(watchState(true, undefined), "watched");
  assert.equal(
    watchState(false, { position: 120, duration: 900 }),
    "in-progress",
  );
  assert.equal(watchState(false, undefined), "not-started");
  assert.equal(watchState(false, { position: 0, duration: 900 }), "not-started");
  assert.equal(watchState(false, { position: 900, duration: 900 }), "not-started");
});

test("video durations display as m:ss or h:mm:ss without inventing missing values", () => {
  assert.equal(formatDuration(45), "0:45");
  assert.equal(formatDuration(125), "2:05");
  assert.equal(formatDuration(3661), "1:01:01");
  assert.equal(formatDuration(undefined), null);
  assert.equal(formatDuration(Number.NaN), null);
  assert.equal(formatDuration(0), null);
});
