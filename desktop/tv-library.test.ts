import assert from "node:assert/strict";
import test from "node:test";
import type { LibraryState } from "../lib/types.ts";
import { filterViewerLibrary } from "./tv-library.ts";

const state: LibraryState = {
  channels: [
    { id: "channel-1", title: "عالم الفـلك", lastFetched: 0 },
  ],
  videos: [
    {
      id: "M7lc1UVf-VE",
      title: "مُحَمَّد والنجوم",
      channelId: "channel-1",
      channelTitle: "القناة القديمة",
      publishedAt: "2026-11-28T00:00:00.000Z",
      addedAt: "2026-11-28T00:00:00.000Z",
      watched: false,
      watchLater: false,
    },
    {
      id: "BaW_jenozKc",
      title: "A Quiet Evening",
      channelId: null,
      channelTitle: "Independent",
      publishedAt: "2026-11-27T00:00:00.000Z",
      addedAt: "2026-11-27T00:00:00.000Z",
      watched: false,
      watchLater: false,
    },
  ],
  groups: [],
  playlists: [{ id: "playlist-1", name: "مساء هادئ" }],
  memberships: [],
  entries: [{ playlistId: "playlist-1", videoId: "BaW_jenozKc", position: 0 }],
};

test("viewer search matches titles without regard to Latin letter case", () => {
  assert.deepEqual(
    filterViewerLibrary(state, "QUIET").map((video) => video.id),
    ["BaW_jenozKc"],
  );
});

test("viewer search ignores Arabic diacritics and tatweel", () => {
  assert.deepEqual(
    filterViewerLibrary(state, "محمد").map((video) => video.id),
    ["M7lc1UVf-VE"],
  );
  assert.deepEqual(
    filterViewerLibrary(state, "الفلك").map((video) => video.id),
    ["M7lc1UVf-VE"],
  );
});

test("viewer search matches the current channel title", () => {
  assert.deepEqual(
    filterViewerLibrary(state, "عالم الفلك").map((video) => video.id),
    ["M7lc1UVf-VE"],
  );
});

test("viewer search matches the name of a playlist containing the video", () => {
  assert.deepEqual(
    filterViewerLibrary(state, "مساء هادئ").map((video) => video.id),
    ["BaW_jenozKc"],
  );
});
