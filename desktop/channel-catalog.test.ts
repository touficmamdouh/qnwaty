import test from "node:test";
import assert from "node:assert/strict";
import { fetchRecentChannel } from "./channel-catalog.ts";
const cid = "UC_x5XG1OV2P6uZZ5FSM9Ttw";
const tools = { ytDlp: "unused", deno: "unused", ffmpeg: "unused" };
const id = (n: number) => String(n).padStart(11, "0");
const feed = {
  id: cid,
  title: "Example",
  videos: [
    {
      id: id(1),
      title: "Exact title",
      channelId: cid,
      channelTitle: "Example",
      publishedAt: "2026-11-26T18:00:00Z",
    },
  ],
};
const uploads = {
  channel_id: cid,
  entries: Array.from({ length: 25 }, (_, i) => ({
    id: id(i + 1),
    title: `Upload ${i + 1}`,
    duration: i === 0 ? 40 : 126,
    timestamp: 1795694400 - i * 86400,
    url: `https://www.youtube.com/watch?v=${id(i + 1)}`,
  })),
};
test("gets the latest twenty combined uploads and uses Shorts membership, never duration", async () => {
  const result = await fetchRecentChannel(cid, tools, {
    fetchFeed: async () => feed,
    readCatalog: async (url) =>
      url.includes("/shorts")
        ? { channel_id: cid, entries: [{ id: id(2) }] }
        : uploads,
  });
  assert.equal(result.videos.length, 20);
  assert.deepEqual(
    result.videos.map((v) => v.id),
    Array.from({ length: 20 }, (_, i) => id(i + 1)),
  );
  assert.equal(result.videos[0].kind, "video");
  assert.equal(result.videos[1].kind, "short");
  assert.equal(result.videos[0].publishedAt, feed.videos[0].publishedAt);
  assert.equal(result.videos[0].duration, 40);
  assert.equal(result.videos[1].duration, 126);
  assert.equal(result.videos[0].datePrecision, undefined);
  assert.equal(result.videos[1].datePrecision, "approximate");
});
test("a channel without a Shorts tab is valid; network failure must not classify Shorts as videos", async () => {
  const deps = {
    fetchFeed: async () => feed,
    readCatalog: async (url: string) => {
      if (url.includes("/shorts"))
        throw Object.assign(Error("missing"), {
          stderr: "ERROR: This channel does not have a shorts tab",
        });
      return uploads;
    },
  };
  assert.ok(
    (await fetchRecentChannel(cid, tools, deps)).videos.every(
      (v) => v.kind === "video",
    ),
  );
  await assert.rejects(
    fetchRecentChannel(cid, tools, {
      ...deps,
      readCatalog: async (url: string) => {
        if (url.includes("/shorts")) throw Error("connection failed");
        return uploads;
      },
    }),
    /connection failed/,
  );
});
test("rejects another channel and malformed catalog rather than silently saving bad data", async () => {
  await assert.rejects(
    fetchRecentChannel(cid, tools, {
      fetchFeed: async () => feed,
      readCatalog: async () => ({
        ...uploads,
        channel_id: "UC0000000000000000000000",
      }),
    }),
  );
  await assert.rejects(
    fetchRecentChannel(cid, tools, {
      fetchFeed: async () => feed,
      readCatalog: async () => ({}),
    }),
  );
});
