import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VideoInput } from "../lib/types.ts";
import type { Tools } from "./media.ts";

type Catalog = {
  title?: string;
  entries?: Array<Record<string, unknown> | null>;
};
type PlaylistSnapshot = {
  title: string;
  videos: VideoInput[];
  skippedCount: number;
};
type Reader = (
  input: string,
  tools: Tools,
  deps?: { readCatalog?: (url: string) => Promise<Catalog> },
) => Promise<PlaylistSnapshot>;

async function reader(): Promise<Reader> {
  const modulePath = "./youtube-playlist.ts";
  const loaded = (await import(modulePath).catch(() => undefined)) as
    | { fetchYouTubePlaylist?: Reader }
    | undefined;
  assert.equal(
    typeof loaded?.fetchYouTubePlaylist,
    "function",
    "fetchYouTubePlaylist is exported",
  );
  return loaded!.fetchYouTubePlaylist!;
}

const tools: Tools = { ytDlp: "unused", deno: "unused", ffmpeg: "unused" };
const playlistId = "PL1234567890abcdefghijk";
const catalog = { title: "Saved videos", entries: [] };

test("accepts supported YouTube hosts and passes only a canonical playlist URL", async () => {
  const fetchPlaylist = await reader();
  for (const input of [
    `https://youtube.com/playlist?list=${playlistId}&feature=shared`,
    `https://www.youtube.com/watch?v=M7lc1UVf-VE&list=${playlistId}`,
    `https://m.youtube.com/playlist?list=${playlistId}`,
    `https://music.youtube.com/playlist?list=${playlistId}`,
    `https://youtu.be/M7lc1UVf-VE?list=${playlistId}`,
  ]) {
    let received = "";
    await fetchPlaylist(input, tools, {
      readCatalog: async (url) => {
        received = url;
        return catalog;
      },
    });
    assert.equal(
      received,
      `https://www.youtube.com/playlist?list=${playlistId}`,
    );
  }
});

test("rejects non-YouTube, insecure, credentialed, and missing/invalid playlist URLs before extraction", async () => {
  const fetchPlaylist = await reader();
  for (const input of [
    "https://example.com/playlist?list=PL1234567890",
    "http://youtube.com/playlist?list=PL1234567890",
    "https://youtube.com/playlist?list=bad%20id",
    "https://youtube.com/playlist",
    "https://user:pass@youtube.com/playlist?list=PL1234567890",
    "https://youtube.com:8443/playlist?list=PL1234567890",
    "https://youtu.be/M7lc1UVf-VE",
    "https://www.youtu.be/M7lc1UVf-VE?list=PL1234567890",
  ]) {
    let extracted = false;
    await assert.rejects(
      fetchPlaylist(input, tools, {
        readCatalog: async () => {
          extracted = true;
          return catalog;
        },
      }),
    );
    assert.equal(extracted, false, input);
  }
});

test("maps ordinary videos and skips Shorts explicitly identified by the source", async () => {
  const fetchPlaylist = await reader();
  const result = await fetchPlaylist(
    `https://youtube.com/playlist?list=${playlistId}`,
    tools,
    {
      readCatalog: async () => ({
        title: "Saved videos",
        entries: [
          {
            id: "M7lc1UVf-VE",
            title: "A video",
            channel_id: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
            channel: "Google for Developers",
            timestamp: 1795694400,
            duration: 42,
            is_short: false,
          },
          {
            id: "BaW_jenozKc",
            title: "Another video",
            channel: "Example channel",
            duration: 45,
          },
          {
            id: "jNQXAC9IVRw",
            title: "Identified Short",
            is_short: true,
            duration: 900,
          },
          {
            id: "aqz-KE-bpKQ",
            title: "Short URL",
            url: "https://www.youtube.com/shorts/aqz-KE-bpKQ",
          },
          {
            id: "9bZkp7q19f0",
            title: "Private video",
            availability: "private",
          },
          {
            id: "kJQP7kiw5Fk",
            title: "Members-only video",
            availability: "subscriber_only",
          },
        ],
      }),
    },
  );

  assert.equal(result.title, "Saved videos");
  assert.deepEqual(
    result.videos.map(({ id }) => id),
    ["M7lc1UVf-VE", "BaW_jenozKc"],
  );
  assert.deepEqual(result.videos[0], {
    id: "M7lc1UVf-VE",
    title: "A video",
    channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
    channelTitle: "Google for Developers",
    publishedAt: new Date(1795694400 * 1000).toISOString(),
    datePrecision: "approximate",
    duration: 42,
    kind: "video",
  });
  assert.equal(result.videos[1]?.datePrecision, "unknown");
  assert.equal(result.videos[1]?.kind, undefined);
  assert.equal(result.skippedCount, 4);
});

test("deduplicates by first occurrence and counts entries without valid video IDs as skipped", async () => {
  const fetchPlaylist = await reader();
  const result = await fetchPlaylist(
    `https://youtube.com/playlist?list=${playlistId}`,
    tools,
    {
      readCatalog: async () => ({
        title: "Duplicates",
        entries: [
          { id: "M7lc1UVf-VE", title: "First title" },
          { id: "M7lc1UVf-VE", title: "Duplicate title" },
          null,
          { id: "not-a-video-id" },
          { title: "Missing ID" },
        ],
      }),
    },
  );
  assert.equal(result.videos.length, 1);
  assert.equal(result.videos[0]?.title, "First title");
  assert.equal(result.skippedCount, 3);
});

test("rejects malformed extractor output and source playlists larger than 10,000 entries", async () => {
  const fetchPlaylist = await reader();
  const input = `https://youtube.com/playlist?list=${playlistId}`;
  await assert.rejects(
    fetchPlaylist(input, tools, { readCatalog: async () => ({ title: "Bad" }) }),
  );
  await assert.rejects(
    fetchPlaylist(input, tools, {
      readCatalog: async () => ({
        title: "Too large",
        entries: Array.from({ length: 10_001 }, (_, index) => ({
          id: String(index + 1).padStart(11, "0"),
        })),
      }),
    }),
    /10,000/,
  );
});

test("uses bounded flat yt-dlp extraction and never forwards the raw URL", async () => {
  const fetchPlaylist = await reader();
  const directory = await mkdtemp(join(tmpdir(), "qanaaty-playlist-reader-"));
  const executable = join(directory, "fake-ytdlp.sh");
  const argsPath = join(directory, "args.json");
  await writeFile(
    executable,
    `#!/bin/sh\nprintf '%s\\n' "$@" > ${JSON.stringify(argsPath)}\nprintf '%s' '{"title":"Fake","entries":[]}'\n`,
  );
  await chmod(executable, 0o700);
  try {
    const raw = `https://m.youtube.com/watch?v=M7lc1UVf-VE&list=${playlistId}&feature=shared`;
    await fetchPlaylist(raw, { ...tools, ytDlp: executable });
    const args = (await readFile(argsPath, "utf8")).trimEnd().split("\n");
    assert.ok(args.includes("--flat-playlist"));
    assert.ok(args.includes("--dump-single-json"));
    assert.ok(args.includes("--skip-download"));
    assert.equal(args[args.indexOf("--playlist-items") + 1], "1:10001");
    assert.equal(args.at(-2), "--");
    assert.equal(
      args.at(-1),
      `https://www.youtube.com/playlist?list=${playlistId}`,
    );
    assert.equal(args.includes(raw), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
