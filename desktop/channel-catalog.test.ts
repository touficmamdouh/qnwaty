import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
test("reads the Videos tab without requesting Shorts and skips explicit Shorts defensively", async () => {
  const urls: string[] = [];
  const entries = [
    { ...uploads.entries[0], url: `https://www.youtube.com/shorts/${id(1)}` },
    { ...uploads.entries[1], is_short: true },
    ...uploads.entries.slice(2),
  ];
  const result = await fetchRecentChannel(cid, tools, {
    fetchFeed: async () => feed,
    readCatalog: async (url) => {
      urls.push(url);
      return { ...uploads, entries };
    },
  });
  assert.equal(result.videos.length, 20);
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /\/channel\/UC[A-Za-z0-9_-]{22}\/videos$/);
  assert.equal(urls.some((url) => url.includes("/shorts")), false);
  assert.deepEqual(
    result.videos.map((v) => v.id),
    Array.from({ length: 20 }, (_, i) => id(i + 3)),
  );
  assert.ok(result.videos.every((video) => video.kind === "video"));
  assert.equal(
    result.videos[0].publishedAt,
    new Date((1795694400 - 2 * 86400) * 1000).toISOString(),
  );
  assert.equal(result.videos[0].duration, 126);
});
test("uses explicit short metadata rather than duration when filtering channel uploads", async () => {
  const result = await fetchRecentChannel(cid, tools, {
    fetchFeed: async () => feed,
    readCatalog: async () => ({
      ...uploads,
      entries: [
        { ...uploads.entries[0], kind: "short", duration: 900 },
        { ...uploads.entries[1], kind: "video", duration: 30 },
        ...uploads.entries.slice(2),
      ],
    }),
  });
  assert.equal(result.videos.some((video) => video.id === id(1)), false);
  assert.equal(result.videos[0]?.id, id(2));
  assert.equal(result.videos[0]?.kind, "video");
});

test("requests a bounded upload window larger than 20 to replace skipped Shorts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "qanaaty-channel-reader-"));
  const executable = join(directory, "fake-ytdlp.sh");
  const argsPath = join(directory, "args.txt");
  await writeFile(
    executable,
    `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(argsPath)}\nprintf '%s' '${JSON.stringify(uploads)}'\n`,
  );
  await chmod(executable, 0o700);
  try {
    const result = await fetchRecentChannel(cid, { ...tools, ytDlp: executable }, {
      fetchFeed: async () => feed,
    });
    const args = (await readFile(argsPath, "utf8")).trimEnd().split("\n");
    assert.equal(args[args.indexOf("--playlist-items") + 1], "1:100");
    assert.equal(result.videos.length, 20);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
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
