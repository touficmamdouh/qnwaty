import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.ts";
import * as media from "./media.ts";
const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);
test("compatibility streaming requires H.264/AAC at 480p or below", () => {
  assert.equal(
    typeof media.streamArgs,
    "function",
    "Streaming must choose a compatibility-specific format",
  );
  const args = media.streamArgs(
    "M7lc1UVf-VE",
    { ytDlp: "tool", deno: "deno", ffmpeg: "ffmpeg" },
    true,
  );
  const format = args[args.indexOf("-f") + 1];
  assert.ok(format.includes("[height<=480]"));
  for (const choice of format.split("/")) {
    assert.ok(choice.includes("[vcodec^=avc1]"));
    assert.ok(choice.includes("[acodec^=mp4a]"));
  }
  assert.deepEqual(args.slice(-2), [
    "--",
    "https://www.youtube.com/watch?v=M7lc1UVf-VE",
  ]);
});
test("startup remembers compatibility choice independently of library transfers", async () => {
  const { startupPlaybackMode, defaultPlaybackMode } =
    await import("./playback.ts");
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-playback-"));
  const store = openStore(dir, schema);
  try {
    assert.equal(defaultPlaybackMode("linux"), "compatible");
    assert.equal(defaultPlaybackMode("win32"), "hardware");
    assert.equal(startupPlaybackMode(dir, "linux"), "compatible");
    store.sql
      .prepare("INSERT INTO preferences VALUES ('playbackMode','hardware')")
      .run();
    assert.equal(startupPlaybackMode(dir, "linux"), "hardware");
    store.sql
      .prepare(
        "UPDATE preferences SET value='invalid' WHERE key='playbackMode'",
      )
      .run();
    assert.equal(startupPlaybackMode(dir, "linux"), "compatible");
    store.sql
      .prepare(
        "UPDATE preferences SET value='compatible' WHERE key='playbackMode'",
      )
      .run();
    assert.equal(startupPlaybackMode(dir, "win32"), "compatible");
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("a per-video quality choice stays bounded and keeps the compatible codec", () => {
  const args = media.streamArgs(
    "M7lc1UVf-VE",
    { ytDlp: "tool", deno: "deno", ffmpeg: "ffmpeg" },
    true,
    720,
  );
  const format = args[args.indexOf("-f") + 1];
  assert.ok(format.includes("[height<=720]"));
  assert.ok(format.includes("[vcodec^=avc1]"));
  assert.throws(() =>
    media.streamArgs(
      "M7lc1UVf-VE",
      { ytDlp: "tool", deno: "deno", ffmpeg: "ffmpeg" },
      false,
      999,
    ),
  );
});

test("quality selection can resolve separate video and audio tracks", () => {
  const args = media.streamArgs(
    "M7lc1UVf-VE",
    { ytDlp: "tool", deno: "deno", ffmpeg: "ffmpeg" },
    false,
    720,
  );
  const format = args[args.indexOf("-f") + 1];
  assert.match(
    format,
    /^bv\*\[height<=720\]\[vcodec\^=avc1\]\+ba\[acodec\^=mp4a\]\//,
  );
});

test("stream parsing retains a separate audio URL and its request headers", () => {
  const videoUrl = "https://rr1.googlevideo.com/video?itag=136";
  const audioUrl = "https://rr1.googlevideo.com/audio?itag=140";
  const info = {
    url: videoUrl,
    height: 720,
    requested_formats: [
      {
        url: videoUrl,
        height: 720,
        vcodec: "avc1.4d401f",
        acodec: "none",
        http_headers: { "User-Agent": "video-agent" },
      },
      {
        url: audioUrl,
        vcodec: "none",
        acodec: "mp4a.40.2",
        http_headers: { "User-Agent": "audio-agent" },
      },
    ],
  };
  const source = media.parseResolvedStreamInfo(JSON.stringify(info));
  assert.equal(source.url, videoUrl);
  assert.equal(source.height, 720);
  assert.equal(source.audioUrl, audioUrl);
  assert.equal(source.audioHeaders?.["User-Agent"], "audio-agent");
});
