import test from "node:test";
import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  writeFile,
  mkdir,
  rm,
  access,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.ts";
import { loadLibrary, mutateLibrary, saveChannel } from "../lib/library.ts";
import { exportPortable, importPortable } from "./portable.ts";
import {
  rangeFor,
  streamUrlAllowed,
  downloadArgs,
  createDownloads,
} from "./media.ts";
import { swapPlaylistEntries } from "./local-library.ts";
import { ar, en } from "./i18n.ts";
import { createDesktopServer } from "./server.ts";

type PlaylistHttpReply = {
  state: {
    playlists: Array<{ name: string }>;
    entries: Array<{ position: number; videoId: string }>;
  };
  management: unknown;
  importedCount?: number;
  skippedCount?: number;
};

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);
const channel = {
  id: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
  title: "Google",
  videos: [
    {
      id: "M7lc1UVf-VE",
      title: "Video",
      channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
      channelTitle: "Google",
      publishedAt: "2026-11-20T00:00:00Z",
    },
  ],
};

test("downloads persist failures/cancellation and remove only their own partial files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-jobs-")),
    s = openStore(join(dir, "data"), schema),
    fake = join(dir, "fake-downloader.cjs");
  await writeFile(
    fake,
    `const fs=require('node:fs'); const a=process.argv; const p=a[a.indexOf('-o')+1]; fs.writeFileSync(p+'.part','partial'); console.log('QANAATY 20%'); if(a.at(-1).includes('jNQXAC9IVRw')) {console.error('fixture failure');process.exit(2);} setTimeout(()=>{fs.writeFileSync(p,'complete');fs.unlinkSync(p+'.part');},a.at(-1).includes('M7lc1UVf-VE')?10000:250);`,
  );
  const queue = createDownloads(
    s,
    {
      ytDlp: fake,
      deno: "unused",
      ffmpeg: "unused",
    },
    (file, args, options) => spawn(process.execPath, [file, ...args], options),
  );
  const wait = async (condition: () => boolean) => {
    for (let i = 0; i < 150; i++) {
      if (condition()) return;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("Job did not settle: " + JSON.stringify(s.downloads()));
  };
  try {
    queue.add("M7lc1UVf-VE", "A", 360);
    queue.add("jNQXAC9IVRw", "B", 720);
    await wait(
      () => s.downloads().find((d) => d.id === "M7lc1UVf-VE")?.progress === 20,
    );
    queue.cancel("M7lc1UVf-VE");
    await wait(
      () =>
        s.downloads().find((d) => d.id === "jNQXAC9IVRw")?.status === "failed",
    );
    const cancelled = s.downloads().find((d) => d.id === "M7lc1UVf-VE")!;
    assert.equal(cancelled.status, "cancelled");
    await writeFile(join(s.mediaDir, "unrelated.mp4.part"), "keep");
    await queue.remove(cancelled.id);
    await assert.rejects(
      access(join(s.mediaDir, cancelled.filename! + ".part")),
    );
    assert.equal(
      await readFile(join(s.mediaDir, "unrelated.mp4.part"), "utf8"),
      "keep",
    );
    queue.add("BaW_jenozKc", "C", 360);
    await wait(
      () =>
        s.downloads().find((d) => d.id === "BaW_jenozKc")?.status ===
        "complete",
    );
    assert.equal(s.downloads().find((d) => d.id === "BaW_jenozKc")?.bytes, 8);
    queue.add("M7lc1UVf-VE", "A", 360);
    await wait(
      () => s.downloads().find((d) => d.id === "M7lc1UVf-VE")?.progress === 20,
    );
    await queue.discard("M7lc1UVf-VE");
    assert.equal(
      s.downloads().some((d) => d.id === "M7lc1UVf-VE"),
      false,
    );
    assert.equal(
      await readFile(join(s.mediaDir, "unrelated.mp4.part"), "utf8"),
      "keep",
    );
  } finally {
    await queue.close();
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("cancelling a download also stops its transcoder descendants", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty عمليات "));
  const s = openStore(join(dir, "data"), schema);
  const fake = join(dir, "downloader.cjs"),
    heartbeat = join(dir, "heartbeat"),
    pidfile = join(dir, "pid");
  await writeFile(
    fake,
    `
    const fs = require('node:fs'), {spawn} = require('node:child_process');
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(`setInterval(()=>require('node:fs').writeFileSync(${JSON.stringify(heartbeat)},String(Date.now())),30)`)}], {stdio:'ignore',windowsHide:true});
    fs.writeFileSync(${JSON.stringify(pidfile)},String(child.pid));
    setInterval(()=>console.log('QANAATY 20%'),30);
  `,
  );
  const queue = createDownloads(
    s,
    { ytDlp: fake, deno: "unused", ffmpeg: "unused" },
    (file, args, options) => spawn(process.execPath, [file, ...args], options),
  );
  const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
  try {
    queue.add("M7lc1UVf-VE", "Child process", 360);
    for (let i = 0; i < 30; i++) {
      if (await readFile(heartbeat, "utf8").catch(() => "")) break;
      await pause();
    }
    assert.ok(await readFile(heartbeat, "utf8"));
    queue.cancel("M7lc1UVf-VE");
    await queue.close();
    await pause();
    const stopped = await readFile(heartbeat, "utf8");
    await pause();
    assert.equal(
      await readFile(heartbeat, "utf8"),
      stopped,
      "A transcoder continued after cancellation",
    );
  } finally {
    await queue.close();
    const pid = Number(await readFile(pidfile, "utf8").catch(() => "0"));
    if (pid) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("playlist swaps preserve hidden entries and both languages cover every interface key", async () => {
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-order-")),
    s = openStore(dir, schema);
  try {
    await saveChannel(s.db, "local", {
      ...channel,
      videos: [
        channel.videos[0],
        { ...channel.videos[0], id: "jNQXAC9IVRw", title: "Other" },
      ],
    });
    await mutateLibrary(s.db, "local", {
      type: "playlist.create",
      name: "Order",
    });
    const id = (await loadLibrary(s.db, "local")).playlists[0].id;
    for (const videoId of ["M7lc1UVf-VE", "jNQXAC9IVRw"])
      await mutateLibrary(s.db, "local", {
        type: "playlist.entry",
        playlistId: id,
        videoId,
        saved: true,
      });
    await swapPlaylistEntries(s, id, "M7lc1UVf-VE", "jNQXAC9IVRw");
    assert.equal(
      (await loadLibrary(s.db, "local")).entries[0].videoId,
      "jNQXAC9IVRw",
    );
    await assert.rejects(
      swapPlaylistEntries(s, "missing", "M7lc1UVf-VE", "jNQXAC9IVRw"),
    );
  } finally {
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
});
test("local SQLite survives reopening and rolls back a failed batch", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-db-"));
  try {
    let s = openStore(dir, schema);
    await saveChannel(s.db, "local", channel);
    await assert.rejects(
      s.db.batch([
        s.db.prepare("DELETE FROM videos").bind(),
        s.db
          .prepare("INSERT INTO channels(owner_id,id,title) VALUES (?,?,?)")
          .bind("local", channel.id, "duplicate"),
      ]),
    );
    s.close();
    s = openStore(dir, schema);
    assert.equal((await loadLibrary(s.db, "local")).channels.length, 1);
    s.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("concurrent SQLite batches commit independently when another batch fails", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-concurrent-"));
  const s = openStore(dir, schema);
  const insert = (id: string) =>
    s.db
      .prepare("INSERT INTO channels(owner_id,id,title) VALUES (?,?,?)")
      .bind("local", id, id);
  try {
    const result = await Promise.allSettled([
      s.db.batch([insert("a"), insert("a")]),
      s.db.batch([insert("b")]),
    ]);
    assert.deepEqual(
      result.map((r) => r.status),
      ["rejected", "fulfilled"],
    );
    assert.deepEqual(
      s.sql
        .prepare("SELECT id FROM channels")
        .all()
        .map((r) => r.id),
      ["b"],
    );
  } finally {
    s.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("media boundaries reject traversal, foreign hosts, invalid ranges and command injection", () => {
  assert.deepEqual(rangeFor("bytes=2-5", 10), { start: 2, end: 5 });
  assert.deepEqual(rangeFor("bytes=-3", 10), { start: 7, end: 9 });
  for (const v of ["bytes=20-", "bytes=4-1", "bytes=0-1,3-4", "garbage"])
    assert.throws(() => rangeFor(v, 10));
  assert.equal(
    streamUrlAllowed("https://r1---sn.example.googlevideo.com/videoplayback"),
    true,
  );
  for (const v of [
    "http://googlevideo.com/a",
    "https://googlevideo.com.evil.test/a",
    "https://user:pass@googlevideo.com/a",
    "https://googlevideo.com:444/a",
  ])
    assert.equal(streamUrlAllowed(v), false);
  assert.throws(() =>
    downloadArgs("x;touch /tmp/no", 720, "/tmp/file.mp4", {
      ytDlp: "yt-dlp",
      deno: "deno",
      ffmpeg: "ffmpeg",
    }),
  );
  const args = downloadArgs(channel.videos[0].id, 720, "/tmp/file.mp4", {
    ytDlp: "yt-dlp",
    deno: "deno",
    ffmpeg: "ffmpeg",
  });
  assert.ok(args.includes("--ignore-config"));
  assert.equal(args.at(-1), "https://www.youtube.com/watch?v=M7lc1UVf-VE");
});
test("portable archives transfer metadata and media, reject corruption, and merge idempotently", async () => {
  const root = await mkdtemp(join(tmpdir(), "qanaaty-archive-"));
  const a = openStore(join(root, "a"), schema),
    b = openStore(join(root, "b"), schema);
  try {
    await saveChannel(a.db, "local", {
      ...channel,
      videos: channel.videos.map((video) => ({ ...video, duration: 103 })),
    });
    await mutateLibrary(a.db, "local", {
      type: "video.flags",
      id: "M7lc1UVf-VE",
      watched: true,
    });
    await writeFile(
      join(a.mediaDir, "fixture.mp4"),
      Buffer.from("test media bytes"),
    );
    a.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?, 'complete',100,?,16,360,0)",
      )
      .run("M7lc1UVf-VE", "Video", "fixture.mp4");
    const buffers = [];
    for await (const chunk of exportPortable(a, true)) buffers.push(chunk);
    const archive = Buffer.concat(buffers),
      path = join(root, "backup.qanaaty");
    await writeFile(path, archive);
    await importPortable(b, path);
    await importPortable(b, path);
    assert.equal((await loadLibrary(b.db, "local")).videos[0].watched, true);
    assert.equal((await loadLibrary(b.db, "local")).videos[0].duration, 103);
    assert.equal(b.downloads().length, 1);
    assert.equal(
      (await readFile(join(b.mediaDir, b.downloads()[0].filename!))).toString(),
      "test media bytes",
    );
    const broken = Buffer.from(archive);
    broken[broken.length - 1] ^= 1;
    await writeFile(path, broken);
    await assert.rejects(importPortable(b, path));
    assert.equal(b.downloads().length, 1);
    await writeFile(path, archive.subarray(0, archive.length - 2));
    await assert.rejects(importPortable(b, path));
  } finally {
    a.close();
    b.close();
    await rm(root, { recursive: true, force: true });
  }
});
test("local service rejects unauthenticated/foreign-origin access and serves saved byte ranges", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-http-"));
  await mkdir(join(dir, "static"));
  await writeFile(join(dir, "static/index.html"), "<h1>Qanaaty</h1>");
  const videoFetcherInputs: string[] = [];
  const server = await createDesktopServer({
    dataDir: join(dir, "data"),
    staticDir: join(dir, "static"),
    schema,
    tools: { ytDlp: "not-used", deno: "not-used", ffmpeg: "not-used" },
    streamResolver: async () => ({
      url: "https://rr1.googlevideo.com/video?itag=136",
      height: 720,
      headers: {},
      audioUrl: "https://rr1.googlevideo.com/audio?itag=140",
      audioHeaders: { "User-Agent": "Qanaaty test" },
    }),
    videoFetcher: async (input) => {
      videoFetcherInputs.push(input);
      return {
        id: "M7lc1UVf-VE",
        title: "Short",
        channelId: null,
        channelTitle: "Example",
        publishedAt: "2026-11-28T00:00:00Z",
      };
    },
  });
  try {
    const base = new URL(server.url).origin;
    assert.equal((await fetch(base + "/api/library")).status, 401);
    const boot = await fetch(server.url, { redirect: "manual" });
    const cookie = boot.headers.get("set-cookie")!.split(";")[0];
    const page = await fetch(base + "/", { headers: { cookie } });
    assert.equal(page.status, 200);
    assert.equal(await page.text(), "<h1>Qanaaty</h1>");
    const shortVideo = await fetch(base + "/api/library", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({
        type: "video.add",
        input: "https://www.youtube.com/shorts/M7lc1UVf-VE",
      }),
    });
    assert.equal(shortVideo.status, 400);
    assert.deepEqual(videoFetcherInputs, []);
    assert.equal((await loadLibrary(server.store.db, "local")).videos.length, 0);
    assert.notEqual(
      (await fetch(base + "/%5c..%5cschema.sql", { headers: { cookie } }))
        .status,
      200,
    );
    const slowUpload = httpRequest(base + "/api/portable", {
      method: "POST",
      headers: {
        cookie,
        origin: base,
        "content-type": "application/octet-stream",
      },
    });
    slowUpload.on("error", () => {});
    slowUpload.write("Q");
    await new Promise((r) => setTimeout(r, 50));
    try {
      const status = await fetch(base + "/api/downloads", {
        headers: { cookie },
        signal: AbortSignal.timeout(1000),
      });
      assert.equal(status.status, 200);
    } finally {
      slowUpload.destroy();
    }
    const preference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ language: "en" }),
    });
    assert.equal(preference.status, 200);
    assert.equal(
      (
        (await (
          await fetch(base + "/api/preferences", { headers: { cookie } })
        ).json()) as { language: string }
      ).language,
      "en",
    );
    const playbackPreference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playbackMode: "compatible" }),
    });
    assert.equal(playbackPreference.status, 200);
    const playbackData = await playbackPreference.json();
    assert.equal(playbackData.playbackMode, "compatible");
    assert.equal(playbackData.playerBackend, "custom");
    const youtubeBackend = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playerBackend: "youtube" }),
    });
    assert.equal(youtubeBackend.status, 200);
    assert.equal((await youtubeBackend.json()).playerBackend, "youtube");
    const backendPreference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playerBackend: "custom" }),
    });
    assert.equal(backendPreference.status, 200);
    assert.equal((await backendPreference.json()).playerBackend, "custom");
    const invalidBackend = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playerBackend: "other", language: "ar" }),
    });
    assert.equal(invalidBackend.status, 400);
    assert.equal(playbackData.language, "en");
    const invalidPreference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playbackMode: "anything" }),
    });
    assert.equal(invalidPreference.status, 400);
    const qualityPreference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ playbackQuality: 720 }),
    });
    assert.equal(qualityPreference.status, 200);
    const qualityData = await qualityPreference.json();
    assert.equal(qualityData.playbackQuality, 720);
    assert.equal(qualityData.playbackMode, "compatible");
    assert.equal(qualityData.language, "en");
    assert.equal(qualityData.playerBackend, "custom");
    const accessibilityPreference = await fetch(base + "/api/preferences", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({
        textScale: "150",
        highContrast: true,
        reduceMotion: true,
        strongFocus: true,
      }),
    });
    assert.equal(accessibilityPreference.status, 200);
    const accessibilityData = await accessibilityPreference.json();
    assert.equal(accessibilityData.textScale, "150");
    assert.equal(accessibilityData.highContrast, true);
    assert.equal(accessibilityData.reduceMotion, true);
    assert.equal(accessibilityData.strongFocus, true);
    const invalidAccessibilityPreference = await fetch(
      base + "/api/preferences",
      {
        method: "POST",
        headers: { cookie, origin: base, "content-type": "application/json" },
        body: JSON.stringify({ textScale: "300" }),
      },
    );
    assert.equal(invalidAccessibilityPreference.status, 400);
    const invalidQuality = await fetch(base + "/api/resolve", {
      method: "POST",
      headers: { cookie, origin: base, "content-type": "application/json" },
      body: JSON.stringify({ id: "M7lc1UVf-VE", quality: 999 }),
    });
    assert.equal(invalidQuality.status, 400);

    const reread = openStore(server.store.dataDir, schema);
    assert.equal(
      (
        reread.sql
          .prepare("SELECT value FROM preferences WHERE key='language'")
          .get() as { value: string }
      ).value,
      "en",
    );
    reread.close();
    assert.equal(
      (await fetch(base + "/api/library", { headers: { cookie } })).status,
      200,
    );
    assert.equal(
      (
        await fetch(base + "/api/library", {
          method: "POST",
          headers: {
            cookie,
            origin: "https://evil.example",
            "content-type": "application/json",
          },
          body: '{"type":"group.create","name":"bad"}',
        })
      ).status,
      403,
    );
    await writeFile(join(server.store.mediaDir, "test.mp4"), "0123456789");
    server.store.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,filename,bytes,quality,created) VALUES (?,?,'complete',?,10,360,0)",
      )
      .run("M7lc1UVf-VE", "Test", "test.mp4");
    const res = await fetch(base + "/media/file/M7lc1UVf-VE", {
      headers: { cookie, range: "bytes=2-5" },
    });
    assert.equal(res.status, 206);
    assert.equal(await res.text(), "2345");
    assert.equal(
      (
        await fetch(base + "/media/file/M7lc1UVf-VE", {
          headers: { cookie, range: "bytes=30-" },
        })
      ).status,
      416,
    );
    await saveChannel(server.store.db, "local", channel);
    await saveChannel(server.store.db, "local", {
      ...channel,
      videos: [
        ...channel.videos,
        { ...channel.videos[0], id: "dQw4w9WgXcQ", title: "Stream" },
      ],
    });
    const post = async (path: string, data: unknown) =>
      fetch(base + path, {
        method: "POST",
        headers: { cookie, origin: base, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    const resolvedVideo = await post("/api/resolve", {
      id: "dQw4w9WgXcQ",
      quality: 720,
    });
    assert.equal(resolvedVideo.status, 200);
    const resolvedVideoData = await resolvedVideo.json();
    assert.equal(resolvedVideoData.height, 720);
    assert.match(resolvedVideoData.src, /^\/media\/stream\/[a-f0-9]{48}$/);
    assert.match(resolvedVideoData.audioSrc, /^\/media\/stream\/[a-f0-9]{48}$/);
    assert.equal(
      (
        await post("/api/library", {
          type: "video.trash",
          ids: ["dQw4w9WgXcQ"],
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await post("/api/library", {
          type: "trash.purge",
          kind: "video",
          ids: ["dQw4w9WgXcQ"],
        })
      ).status,
      200,
    );
    const durationUpdate = await post("/api/playback-progress", {
      id: "M7lc1UVf-VE",
      position: 0,
      duration: 125,
    });
    assert.equal(durationUpdate.status, 200);
    assert.equal(
      (await loadLibrary(server.store.db, "local")).videos.find(
        (video) => video.id === "M7lc1UVf-VE",
      )?.duration,
      125,
    );
    assert.equal(
      (
        await post("/api/library", {
          type: "video.trash",
          ids: ["M7lc1UVf-VE"],
        })
      ).status,
      200,
    );
    const managed = (await (
      await fetch(base + "/api/library", { headers: { cookie } })
    ).json()) as any;
    assert.equal(managed.state.videos.length, 0);
    assert.equal(managed.management.trash.videos.length, 1);
    assert.equal(
      (
        await post("/api/library", {
          type: "trash.purge",
          kind: "video",
          ids: ["M7lc1UVf-VE"],
        })
      ).status,
      200,
    );
    const jobs = (await (
      await fetch(base + "/api/downloads", { headers: { cookie } })
    ).json()) as any;
    assert.equal(jobs.downloads[0].video.id, "M7lc1UVf-VE");
    const playable = await post("/api/resolve", { id: "M7lc1UVf-VE" });
    assert.equal(playable.status, 200);
    assert.equal(((await playable.json()) as any).offline, true);
    const storage = (await (
      await fetch(base + "/api/storage", { headers: { cookie } })
    ).json()) as any;
    assert.equal(storage.completeBytes, 10);
    assert.equal(
      (await post("/api/downloads", { action: "remove", id: "M7lc1UVf-VE" }))
        .status,
      200,
    );
    assert.equal(server.store.downloads().length, 0);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("imports YouTube playlist snapshots through the authenticated library mutation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-playlist-http-"));
  await mkdir(join(dir, "static"));
  await writeFile(join(dir, "static/index.html"), "<h1>Qanaaty</h1>");
  let shouldFail = false;
  const fetchedInputs: string[] = [];
  const server = await createDesktopServer({
    dataDir: join(dir, "data"),
    staticDir: join(dir, "static"),
    schema,
    tools: { ytDlp: "not-used", deno: "not-used", ffmpeg: "not-used" },
    youtubePlaylistFetcher: async (input) => {
      fetchedInputs.push(input);
      if (shouldFail) throw new Error("Source is unavailable");
      return {
        title: "Imported order",
        videos: [
          {
            id: "BaW_jenozKc",
            title: "First",
            channelId: null,
            channelTitle: "YouTube",
            publishedAt: "2026-11-20T00:00:00.000Z",
          },
          {
            id: "M7lc1UVf-VE",
            title: "Second",
            channelId: null,
            channelTitle: "YouTube",
            publishedAt: "2026-11-20T00:00:00.000Z",
          },
        ],
        skippedCount: 1,
      };
    },
  });
  try {
    const boot = await fetch(server.url, { redirect: "manual" });
    const cookie = boot.headers.get("set-cookie")!.split(";")[0]!;
    const base = new URL(server.url).origin;
    const postImport = (input: unknown) =>
      fetch(base + "/api/library", {
        method: "POST",
        headers: { cookie, origin: base, "content-type": "application/json" },
        body: JSON.stringify({ type: "playlist.import", input }),
      });

    const malformed = await postImport(42);
    assert.equal(malformed.status, 400);
    assert.equal(fetchedInputs.length, 0);

    const before = (await (
      await fetch(base + "/api/library", { headers: { cookie } })
    ).json()) as PlaylistHttpReply;
    shouldFail = true;
    const failed = await postImport("https://www.youtube.com/playlist?list=PL1234567890abcdefghijk");
    assert.equal(failed.status, 400);
    const afterFailure = (await (
      await fetch(base + "/api/library", { headers: { cookie } })
    ).json()) as PlaylistHttpReply;
    assert.deepEqual(afterFailure.state, before.state);
    assert.deepEqual(afterFailure.management, before.management);

    shouldFail = false;
    const response = await postImport(
      " https://www.youtube.com/playlist?list=PL1234567890abcdefghijk ",
    );
    assert.equal(response.status, 200);
    const result = (await response.json()) as PlaylistHttpReply;
    assert.equal(result.importedCount, 2);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.state.playlists[0].name, "Imported order");
    assert.deepEqual(
      [...result.state.entries]
        .sort((a, b) => a.position - b.position)
        .map((entry) => entry.videoId),
      ["BaW_jenozKc", "M7lc1UVf-VE"],
    );
    assert.deepEqual(fetchedInputs, [
      "https://www.youtube.com/playlist?list=PL1234567890abcdefghijk",
      "https://www.youtube.com/playlist?list=PL1234567890abcdefghijk",
    ]);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("LAN sharing pairs viewers, limits them to playback, validates peers, and revokes sessions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-lan-http-"));
  await mkdir(join(dir, "static", "fonts"), { recursive: true });
  await mkdir(join(dir, "static", "assets"), { recursive: true });
  await writeFile(join(dir, "static/tv.html"), "<h1>TV viewer</h1>");
  await writeFile(join(dir, "static/tv-legacy-player.js"), "console.log('legacy tv player')");
  await writeFile(join(dir, "static/tv-legacy.js"), "console.log('legacy tv')");
  await writeFile(join(dir, "static/favicon.svg"), "<svg />");
  await writeFile(join(dir, "static/fonts/readex-pro-latin.woff2"), "font");
  await writeFile(join(dir, "static/assets/tv-app.js"), "console.log('tv')");
  let peerAddress = "192.168.1.25";
  const server = await createDesktopServer({
    dataDir: join(dir, "data"),
    staticDir: join(dir, "static"),
    schema,
    tools: { ytDlp: "not-used", deno: "not-used", ffmpeg: "not-used" },
    lanNetworkDiscovery: () => [
      {
        address: "192.168.1.10",
        netmask: "255.255.255.0",
        prefixLength: 24,
        host: "192.168.1.10",
      },
    ],
    lanBindAddress: "127.0.0.1",
    lanPeerAddress: () => peerAddress,
    streamResolver: async () => ({
      url: "https://rr1.googlevideo.com/video?itag=136",
      height: 360,
      headers: {},
    }),
    streamFetcher: async () =>
      new Response("stream bytes", {
        status: 200,
        headers: { "content-type": "video/mp4" },
      }),
  });
  try {
    const localOrigin = new URL(server.url).origin;
    const boot = await fetch(server.url, { redirect: "manual" });
    const desktopCookie = boot.headers.get("set-cookie")!.split(";")[0]!;
    const localPost = (path: string, value: unknown) =>
      fetch(localOrigin + path, {
        method: "POST",
        headers: {
          cookie: desktopCookie,
          origin: localOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify(value),
      });

    const disabled = await fetch(localOrigin + "/api/lan-sharing", {
      headers: { cookie: desktopCookie },
    });
    assert.deepEqual(await disabled.json(), {
      enabled: false,
      urls: [],
      pairingCode: null,
      pairingRequired: false,
    });
    await Promise.all([
      server.setLanSharing(true),
      server.setLanSharing(false),
    ]);
    assert.equal(server.getLanSharingStatus().enabled, false);

    const enabled = await localPost("/api/lan-sharing", {
      enabled: true,
      pairingRequired: false,
    });
    assert.equal(enabled.status, 200);
    const status = (await enabled.json()) as {
      enabled: boolean;
      urls: string[];
      pairingCode: string | null;
      pairingRequired: boolean;
    };
    assert.equal(status.enabled, true);
    assert.equal(status.pairingRequired, false);
    assert.equal(status.pairingCode, null);
    const viewerUrl = new URL(status.urls[0]!);
    const testOrigin = `http://127.0.0.1:${viewerUrl.port}`;
    const lanRequest = (path: string, init: RequestInit = {}) =>
      fetch(testOrigin + path, {
        ...init,
        headers: {
          host: viewerUrl.host,
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    const pair = (code: string, origin = status.urls[0]!.replace(/\/tv$/, "")) =>
      lanRequest("/api/lan/pair", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });

    const tvPage = await lanRequest("/tv");
    assert.equal(tvPage.status, 200, await tvPage.text());
    const csp = tvPage.headers.get("content-security-policy") ?? "";
    assert.match(csp, /script-src 'self' https:\/\/www\.youtube\.com/);
    assert.match(csp, /frame-src https:\/\/www\.youtube\.com https:\/\/www\.youtube-nocookie\.com/);
    assert.equal((await lanRequest("/tv.html")).status, 200);
    const legacyPlayerScript = await lanRequest("/tv-legacy-player.js");
    assert.equal(legacyPlayerScript.status, 200);
    assert.match(legacyPlayerScript.headers.get("content-type") ?? "", /javascript/);
    const legacyScript = await lanRequest("/tv-legacy.js");
    assert.equal(legacyScript.status, 200);
    assert.match(legacyScript.headers.get("content-type") ?? "", /javascript/);
    assert.equal((await lanRequest("/assets/tv-app.js")).status, 200);
    assert.equal((await lanRequest("/fonts/readex-pro-latin.woff2")).status, 200);
    assert.equal((await lanRequest("/favicon.svg")).status, 200);
    assert.equal((await lanRequest("/index.html")).status, 403);
    assert.equal((await lanRequest("/api/lan/library")).status, 200);
    assert.equal((await lanRequest("/api/library")).status, 403);
    assert.equal((await pair("not-a-code")).status, 409);

    const pairedMode = await localPost("/api/lan-sharing", {
      enabled: true,
      pairingRequired: true,
    });
    assert.equal(pairedMode.status, 200);
    const pairedStatus = (await pairedMode.json()) as typeof status;
    assert.equal(pairedStatus.pairingRequired, true);
    assert.match(pairedStatus.pairingCode ?? "", /^\d{8}$/);
    Object.assign(status, pairedStatus);

    assert.equal((await pair("not-a-code")).status, 400);
    const wrongHostStatus = await new Promise<number>((resolve, reject) => {
      const request = httpRequest(testOrigin + "/api/lan/pair", {
        method: "POST",
        headers: {
          host: "elsewhere.example",
          origin: "http://elsewhere.example",
          "content-type": "application/json",
        },
      }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      request.once("error", reject);
      request.end(JSON.stringify({ code: status.pairingCode ?? "" }));
    });
    assert.equal(wrongHostStatus, 403);
    assert.equal((await pair("00000000", "https://outside.example")).status, 403);
    for (let attempt = 0; attempt < 4; attempt++)
      assert.equal((await pair("00000000")).status, 401);
    assert.equal((await pair("00000000")).status, 429);

    peerAddress = "192.168.1.26";
    const paired = await pair(status.pairingCode!);
    assert.equal(paired.status, 200);
    const viewerCookie = paired.headers.get("set-cookie")!.split(";")[0]!;
    const viewerGet = (path: string, cookie = viewerCookie) =>
      lanRequest(path, { headers: { cookie } });
    assert.equal((await viewerGet("/index.html")).status, 403);
    assert.equal((await viewerGet("/fonts/../index.html")).status, 403);
    const viewerPost = (path: string, data: unknown) =>
      lanRequest(path, {
        method: "POST",
        headers: {
          cookie: viewerCookie,
          origin: status.urls[0]!.replace(/\/tv$/, ""),
          "content-type": "application/json",
        },
        body: JSON.stringify(data),
      });

    await saveChannel(server.store.db, "local", {
      ...channel,
      videos: [
        ...channel.videos,
        {
          ...channel.videos[0]!,
          id: "BaW_jenozKc",
          title: "Trashed video",
        },
      ],
    });
    server.store.sql
      .prepare(
        "INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local',?,20,100,1)",
      )
      .run("BaW_jenozKc");
    assert.equal(
      (
        await localPost("/api/library", {
          type: "video.trash",
          ids: ["BaW_jenozKc"],
        })
      ).status,
      200,
    );
    const library = (await (await viewerGet("/api/lan/library")).json()) as any;
    assert.equal(library.state.videos[0].id, "M7lc1UVf-VE");
    assert.equal(library.state.videos.some((video: any) => video.id === "BaW_jenozKc"), false);
    assert.equal("management" in library, false);
    assert.equal("trash" in library, false);
    assert.equal((await viewerGet("/api/preferences")).status, 200);
    const progressBeforeResume = (await (
      await viewerGet("/api/playback-progress")
    ).json()) as { progress: Array<{ id: string }> };
    assert.equal(
      progressBeforeResume.progress.some((item) => item.id === "BaW_jenozKc"),
      false,
    );
    assert.equal(
      (await viewerPost("/api/playback-progress", {
        id: "M7lc1UVf-VE",
        position: 12,
        duration: 120,
      })).status,
      200,
    );
    const resolved = await viewerPost("/api/resolve", { id: "M7lc1UVf-VE" });
    assert.equal(resolved.status, 200);
    const source = (await resolved.json() as { src: string }).src;
    const stream = await viewerGet(source);
    assert.equal(stream.status, 200);
    assert.equal(await stream.text(), "stream bytes");

    await writeFile(join(server.store.mediaDir, "lan-video.mp4"), "saved bytes");
    server.store.sql
      .prepare(
        "INSERT INTO downloads(id,title,status,filename,bytes,quality,created) VALUES (?,?,'complete',?,11,360,0)",
      )
      .run("M7lc1UVf-VE", "Online video", "lan-video.mp4");
    const offline = await viewerPost("/api/resolve", { id: "M7lc1UVf-VE" });
    assert.equal(offline.status, 200);
    const offlineSource = (await offline.json()) as {
      offline: boolean;
      src: string;
    };
    assert.equal(offlineSource.offline, true);
    const saved = await viewerGet(offlineSource.src);
    assert.equal(saved.status, 200);
    assert.equal(await saved.text(), "saved bytes");

    for (const path of [
      "/api/library",
      "/api/downloads",
      "/api/storage",
      "/api/portable",
    ])
      assert.equal((await viewerGet(path)).status, 403, path);
    for (const [path, data] of [
      ["/api/library", { type: "video.trash", ids: ["M7lc1UVf-VE"] }],
      ["/api/downloads", { action: "add", id: "M7lc1UVf-VE" }],
      ["/api/storage", { action: "clean-stopped", ids: ["M7lc1UVf-VE"] }],
      ["/api/portable", { invalid: true }],
    ] as const)
      assert.equal((await viewerPost(path, data)).status, 403, path);
    assert.equal(
      (await viewerPost("/api/preferences", { language: "en" })).status,
      403,
    );
    assert.equal(
      (await lanRequest("/api/lan/library", {
        headers: { host: viewerUrl.host, cookie: viewerCookie },
      })).status,
      200,
    );

    peerAddress = "10.0.0.4";
    assert.equal((await viewerGet("/api/lan/library")).status, 403);
    peerAddress = "203.0.113.4";
    assert.equal((await viewerGet("/api/lan/library")).status, 403);
    peerAddress = "192.168.1.26";
    const directMode = await localPost("/api/lan-sharing", {
      enabled: true,
      pairingRequired: false,
    });
    assert.equal(directMode.status, 200);
    const directStatus = (await directMode.json()) as typeof status;
    assert.equal(directStatus.pairingRequired, false);
    assert.equal(directStatus.pairingCode, null);
    assert.equal((await lanRequest("/api/lan/library")).status, 200);
    assert.equal((await localPost("/api/lan-sharing", {
      enabled: false,
      pairingRequired: false,
    })).status, 200);
    await assert.rejects(viewerGet("/api/lan/library"));
    assert.equal((await server.setLanSharing(false)).enabled, false);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("LAN sharing reports a recoverable error when no local interface is available", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-lan-no-interface-"));
  await mkdir(join(dir, "static"));
  await writeFile(join(dir, "static/index.html"), "<h1>Qanaaty</h1>");
  const server = await createDesktopServer({
    dataDir: join(dir, "data"),
    staticDir: join(dir, "static"),
    schema,
    tools: { ytDlp: "not-used", deno: "not-used", ffmpeg: "not-used" },
    lanNetworkDiscovery: () => [],
  });
  try {
    const boot = await fetch(server.url, { redirect: "manual" });
    const cookie = boot.headers.get("set-cookie")!.split(";")[0]!;
    const base = new URL(server.url).origin;
    const status = await fetch(base + "/api/lan-sharing", { headers: { cookie } });
    assert.deepEqual(await status.json(), {
      enabled: false,
      urls: [],
      pairingCode: null,
      pairingRequired: false,
    });
    const response = await fetch(base + "/api/lan-sharing", {
      method: "POST",
      headers: {
        cookie,
        origin: base,
        "content-type": "application/json",
      },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /No private local network interface/);
    assert.equal(server.getLanSharingStatus().enabled, false);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
