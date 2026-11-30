import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, stat, rm } from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { join, extname, basename } from "node:path";
import { staticFile } from "./runtime.ts";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { openStore } from "./store.ts";
import { createHandlers } from "../lib/http.ts";
import {
  loadLibrary,
  saveChannel,
  saveVideo,
  mutateLibrary,
  text,
} from "../lib/library.ts";
import { VIDEO_ID, fetchVideo } from "../lib/youtube.ts";
import {
  createDownloads,
  resolveStream,
  rangeFor,
  streamUrlAllowed,
  fetchStream,
} from "./media.ts";
import type { Tools } from "./media.ts";
import { fetchRecentChannel } from "./channel-catalog.ts";
import {
  playbackMode,
  startupPlaybackMode,
  savedPlaybackQuality,
  isPlaybackQuality,
} from "./playback.ts";
import type { PlaybackMode } from "./playback.ts";
import { exportPortable, importPortable } from "./portable.ts";
import { swapPlaylistEntries } from "./local-library.ts";
import {
  MANAGEMENT_COMMANDS,
  readManagedLibrary,
  manageLibrary,
} from "./management.ts";
import { rawVideo, videoForDownload } from "./download-video.ts";
import { readStorage } from "./storage.ts";
import type { VideoInput } from "../lib/types.ts";
import { fetchYouTubePlaylist } from "./youtube-playlist.ts";
import { saveYouTubePlaylistSnapshot } from "./local-playlist-import.ts";
import {
  injectAccessibilityPreferences,
  isAccessibilityPreference,
  readAccessibilityPreferences,
  saveAccessibilityPreferences,
} from "./accessibility.ts";
import {
  injectThemePreference,
  isThemePreference,
  readThemePreference,
  saveThemePreference,
} from "./theme-preferences.ts";
export type ServerOptions = {
  dataDir: string;
  staticDir: string;
  schema: string;
  tools: Tools;
  port?: number;
  activePlaybackMode?: PlaybackMode;
  openFolder?: (kind: "library" | "downloads") => Promise<void>;
  youtubePlaylistFetcher?: (
    input: string,
    tools: Tools,
  ) => Promise<{ title: string; videos: VideoInput[]; skippedCount: number }>;
  videoFetcher?: typeof fetchVideo;
  streamResolver?: typeof resolveStream;
};
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
function isYouTubeShortUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return (
      url.protocol === "https:" &&
      ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(
        url.hostname,
      ) &&
      /^\/shorts\/[A-Za-z0-9_-]{11}(?:\/|$)/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}
export async function createDesktopServer(options: ServerOptions) {
  const activePlaybackMode =
    options.activePlaybackMode ?? startupPlaybackMode(options.dataDir);
  const store = openStore(options.dataDir, options.schema),
    downloads = createDownloads(store, options.tools);
  const secret = randomBytes(32).toString("hex"),
    sessions = new Set<string>(),
    streams = new Map<
      string,
      { url: string; headers: Record<string, string>; expires: number }
    >();
  const handlers = createHandlers({
    getOwner: async () => "local",
    getDatabase: () => store.db,
    getApiKey: () => undefined,
    channelFetcher: (input) => fetchRecentChannel(input, options.tools),
  });
  let origin = "",
    sequence = Promise.resolve(),
    exporting = 0;
  const server = createServer(async (req, res) => {
    let release: (() => void) | undefined;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' https://www.youtube.com; style-src 'self' 'unsafe-inline'; img-src 'self' https://i.ytimg.com data:; media-src 'self' blob:; connect-src 'self'; frame-src https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    const json = (value: unknown, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    try {
      if (req.headers.host !== new URL(origin).host) {
        json({ error: "Invalid host" }, 403);
        return;
      }
      const url = new URL(req.url ?? "/", origin);
      if (
        req.method === "GET" &&
        url.pathname === "/" &&
        url.searchParams.get("key") === secret
      ) {
        const token = randomBytes(32).toString("hex");
        sessions.add(token);
        res.writeHead(302, {
          "Set-Cookie": `qanaaty_session=${token}; HttpOnly; SameSite=Strict; Path=/`,
          Location: "/",
        });
        res.end();
        return;
      }
      const cookie = /\bqanaaty_session=([a-f0-9]{64})(?:;|$)/.exec(
        req.headers.cookie ?? "",
      )?.[1];
      if (!cookie || !sessions.has(cookie)) {
        json({ error: "Open Qanaaty from the application launcher." }, 401);
        return;
      }
      if (!["GET", "HEAD", "POST"].includes(req.method ?? "")) {
        json({ error: "Method not allowed" }, 405);
        return;
      }
      if (
        req.method === "POST" &&
        (req.headers.origin !== origin ||
          req.headers["sec-fetch-site"] === "cross-site")
      ) {
        json({ error: "Invalid origin" }, 403);
        return;
      }
      if (
        url.pathname === "/api/library" ||
        (url.pathname === "/api/storage" && req.method === "POST") ||
        (url.pathname === "/api/portable" && req.method === "POST")
      ) {
        const prior = sequence;
        sequence = new Promise<void>((resolve) => {
          release = resolve;
        });
        await prior;
      }
      if (req.method === "POST" && url.pathname === "/api/portable") {
        const file = join(store.dataDir, `upload-${randomUUID()}`);
        let size = 0;
        try {
          await pipeline(
            req,
            new Transform({
              transform(chunk, _, done) {
                size += chunk.length;
                done(
                  size > 100_000_000_000
                    ? new Error("Archive exceeds 100 GB")
                    : null,
                  chunk,
                );
              },
            }),
            createWriteStream(file, { flags: "wx", mode: 0o600 }),
          );
          await importPortable(store, file);
          json({ ok: true });
        } finally {
          await rm(file, { force: true });
        }
        return;
      }
      let body: Buffer | undefined;
      if (req.method === "POST") {
        if (!req.headers["content-type"]?.startsWith("application/json")) {
          json({ error: "JSON required" }, 415);
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 2_000_000) throw new Error("Request too large");
          chunks.push(Buffer.from(chunk));
        }
        body = Buffer.concat(chunks);
      }
      if (url.pathname === "/api/preferences") {
        if (body) {
          const {
            language,
            playbackMode: mode,
            playbackQuality: quality,
            playerBackend,
            theme,
            textScale,
            highContrast,
            reduceMotion,
            strongFocus,
          } = JSON.parse(body.toString());
          if (language !== undefined && !["ar", "en"].includes(language))
            throw new Error("Invalid language");
          if (mode !== undefined && !["compatible", "hardware"].includes(mode))
            throw new Error("Invalid playback mode");
          if (quality !== undefined && !isPlaybackQuality(quality))
            throw new Error("Invalid playback quality");
          if (
            playerBackend !== undefined &&
            !["youtube", "custom"].includes(playerBackend)
          )
            throw new Error("Invalid player");
          if (theme !== undefined && !isThemePreference(theme))
            throw new Error("Invalid theme");
          for (const [key, value] of [
            ["textScale", textScale],
            ["highContrast", highContrast],
            ["reduceMotion", reduceMotion],
            ["strongFocus", strongFocus],
          ] as const)
            if (value !== undefined && !isAccessibilityPreference(key, value))
              throw new Error("Invalid accessibility preference");
          if (
            language === undefined &&
            mode === undefined &&
            quality === undefined &&
            playerBackend === undefined &&
            theme === undefined &&
            textScale === undefined &&
            highContrast === undefined &&
            reduceMotion === undefined &&
            strongFocus === undefined
          )
            throw new Error("No preference supplied");
          for (const [key, value] of [
            ["language", language],
            ["playbackMode", mode],
            ["playerBackend", playerBackend],
            [
              "playbackQuality",
              quality === undefined ? undefined : String(quality),
            ],
          ])
            if (value !== undefined)
              store.sql
                .prepare(
                  "INSERT INTO preferences(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                )
                .run(key, value);
          if (theme !== undefined) saveThemePreference(store.sql, theme);
          if (
            textScale !== undefined ||
            highContrast !== undefined ||
            reduceMotion !== undefined ||
            strongFocus !== undefined
          )
            saveAccessibilityPreferences(store.sql, {
              ...(textScale !== undefined ? { textScale } : {}),
              ...(highContrast !== undefined ? { highContrast } : {}),
              ...(reduceMotion !== undefined ? { reduceMotion } : {}),
              ...(strongFocus !== undefined ? { strongFocus } : {}),
            });
        }
        const pref = (key: string) =>
          (
            store.sql
              .prepare("SELECT value FROM preferences WHERE key=?")
              .get(key) as { value: string } | undefined
          )?.value;
        json({
          language: pref("language") ?? "ar",
          playbackMode: playbackMode(pref("playbackMode")),
          activePlaybackMode,
          playbackQuality: savedPlaybackQuality(pref("playbackQuality")),
          playerBackend:
            pref("playerBackend") === "youtube" ? "youtube" : "custom",
          theme: readThemePreference(store.sql),
          ...readAccessibilityPreferences(store.sql),
        });
        return;
      }
      if (url.pathname === "/api/playback-progress") {
        if (req.method === "GET") {
          const rows = store.sql
            .prepare(
              "SELECT video_id AS id,position,duration,updated_at AS updatedAt FROM playback_progress WHERE owner_id='local' ORDER BY updated_at DESC",
            )
            .all() as {
            id: string;
            position: number;
            duration: number;
            updatedAt: number;
          }[];
          json({ progress: rows });
          return;
        }
        if (req.method === "POST") {
          const { id, position, duration } = JSON.parse(body!.toString());
          if (
            typeof id !== "string" ||
            !VIDEO_ID.test(id) ||
            !Number.isFinite(position) ||
            !Number.isFinite(duration) ||
            position < 0 ||
            duration <= 0 ||
            duration > 604800 ||
            position > duration + 2
          )
            throw new Error("Invalid playback progress");
          if (
            !store.sql
              .prepare("SELECT id FROM videos WHERE owner_id='local' AND id=?")
              .get(id)
          )
            throw new Error("Video not in library");
          store.sql
            .prepare(
              "UPDATE videos SET duration_seconds=COALESCE(duration_seconds,?) WHERE owner_id='local' AND id=?",
            )
            .run(Math.floor(duration), id);
          if (
            (position >= duration * 0.95 && duration - position <= 30) ||
            position < 1
          ) {
            store.sql
              .prepare(
                "DELETE FROM playback_progress WHERE owner_id='local' AND video_id=?",
              )
              .run(id);
          } else {
            store.sql
              .prepare(
                "INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local',?,?,?,?) ON CONFLICT(owner_id,video_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at",
              )
              .run(id, Math.min(position, duration), duration, Date.now());
          }
          json({ ok: true });
          return;
        }
      }
      if (url.pathname === "/api/library") {
        if (!body) {
          json(await readManagedLibrary(store));
          return;
        }
        if (body) {
          const command = JSON.parse(body.toString());
          if (command.type === "playlist.import") {
            const input = text(command.input, 500);
            const snapshot = await (
              options.youtubePlaylistFetcher ?? fetchYouTubePlaylist
            )(input, options.tools);
            const imported = await saveYouTubePlaylistSnapshot(store, snapshot);
            json({
              ...(await readManagedLibrary(store)),
              playlistId: imported.playlistId,
              importedCount: imported.importedCount,
              skippedCount: imported.skippedCount,
            });
            return;
          }
          if (command.type === "channel.delete") command.type = "channel.trash";
          if (MANAGEMENT_COMMANDS.has(command.type)) {
            if (command.removeFiles && exporting)
              throw Error(
                "Wait for the export to finish before removing files",
              );
            const affected = manageLibrary(store, command);
            let fileRemovalFailures = 0;
            if (command.removeFiles)
              for (const id of affected) {
                try {
                  await downloads.discard(id);
                } catch {
                  fileRemovalFailures++;
                }
              }
            json({ ...(await readManagedLibrary(store)), fileRemovalFailures });
            return;
          }
          if (command.type === "channel.add") {
            const before = await loadLibrary(store.db, "local");
            const c = await fetchRecentChannel(
              text(command.input, 500),
              options.tools,
            );
            if (
              !before.channels.some((v) => v.id === c.id) &&
              before.channels.length >= 200
            )
              throw Error("Channel limit reached");
            await saveChannel(store.db, "local", c);
            const mark = store.sql
              .prepare("SELECT status FROM channel_state WHERE id=?")
              .get(c.id) as { status: string } | undefined;
            if (mark?.status === "trashed")
              manageLibrary(store, {
                type: "trash.restore",
                kind: "channel",
                ids: [c.id],
              });
            if (mark?.status === "purged")
              store.sql
                .prepare("DELETE FROM channel_state WHERE id=?")
                .run(c.id);
            manageLibrary(store, { type: "channel.follow", id: c.id });
            if (command.groupIds)
              await mutateLibrary(store.db, "local", {
                type: "channel.groups",
                id: c.id,
                groupIds: command.groupIds,
              });
            json(await readManagedLibrary(store));
            return;
          }
          if (command.type === "video.add") {
            const input = text(command.input, 500);
            if (isYouTubeShortUrl(input))
              throw Error("لا يدعم قنواتي إضافة فيديوهات Shorts.");
            const v = await (options.videoFetcher ?? fetchVideo)(input);
            await saveVideo(store.db, "local", v);
            store.sql.prepare("DELETE FROM video_state WHERE id=?").run(v.id);
            json(await readManagedLibrary(store));
            return;
          }
          if (command.type === "refresh") {
            const managed = await readManagedLibrary(store);
            if (
              !Array.isArray(command.ids) ||
              command.ids.some(
                (id: string) => managed.management.channels[id] !== "followed",
              )
            )
              throw Error("Only followed channels can be refreshed");
          }
          if (command.type === "playlist.swap") {
            await swapPlaylistEntries(
              store,
              command.playlistId,
              command.firstId,
              command.secondId,
            );
            json(await readManagedLibrary(store));
            return;
          }
        }
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers))
          if (v) headers.set(k, Array.isArray(v) ? v.join(",") : v);
        const request = new Request(origin + url.pathname, {
          method: req.method,
          headers,
          ...(body ? { body: body.toString("utf8") } : {}),
        });
        const result = await (req.method === "POST"
          ? handlers.POST(request)
          : handlers.GET(request));
        const data = (await result.json()) as any;
        if (req.headers["x-language"] === "en") {
          if (data.error)
            data.error =
              "Could not complete the library operation. Check the input, connection, and library limits, then retry.";
          if (data.warnings?.length)
            data.warnings = [
              "Some channels could not be refreshed. Your library is preserved; retry the refresh.",
            ];
        }
        json(
          result.ok ? { ...data, ...(await readManagedLibrary(store)) } : data,
          result.status,
        );
        return;
      }
      if (url.pathname === "/api/storage") {
        if (body) {
          const command = JSON.parse(body.toString());
          if (command.action === "open") {
            if (
              !options.openFolder ||
              !["library", "downloads"].includes(command.kind)
            )
              throw Error("Folder access unavailable");
            await options.openFolder(command.kind);
          } else if (command.action === "clean-stopped") {
            if (exporting)
              throw Error(
                "Wait for the export to finish before removing files",
              );
            if (
              !Array.isArray(command.ids) ||
              !command.ids.length ||
              command.ids.length > 10000 ||
              command.ids.some(
                (id: unknown) => typeof id !== "string" || !VIDEO_ID.test(id),
              )
            )
              throw Error("Invalid selection");
            const jobs = store.downloads();
            if (
              command.ids.some(
                (id: string) =>
                  !jobs.some(
                    (j) =>
                      j.id === id && ["failed", "cancelled"].includes(j.status),
                  ),
              )
            )
              throw Error("Download state changed; reload before cleaning");
            for (const id of new Set<string>(command.ids))
              await downloads.discard(id);
          } else throw Error("Unknown storage operation");
        }
        json(await readStorage(store, !!options.openFolder));
        return;
      }
      if (url.pathname === "/api/downloads") {
        if (req.method === "POST") {
          const command = JSON.parse(body!.toString());
          if (typeof command.id !== "string" || !VIDEO_ID.test(command.id))
            throw Error("Invalid video ID");
          const job = store.downloads().find((d) => d.id === command.id),
            video =
              rawVideo(store, command.id) ??
              (job ? videoForDownload(job, []) : undefined);
          if (command.action === "add") {
            if (!video) throw Error("Video not found in your library");
            downloads.add(video.id, video.title, command.quality);
          } else if (command.action === "cancel") downloads.cancel(command.id);
          else if (command.action === "remove") {
            if (exporting)
              throw new Error(
                "Wait for the library export to finish before removing a download",
              );
            await downloads.discard(command.id);
          } else throw new Error("Unknown download action");
        }
        json({
          downloads: store.downloads().map((d) => ({
            ...d,
            filename: undefined,
            video: videoForDownload(
              d,
              rawVideo(store, d.id) ? [rawVideo(store, d.id)!] : [],
            ),
            error: d.error
              ? "Download failed or was interrupted. Retry; check your connection and available disk space."
              : "",
          })),
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/resolve") {
        const { id, quality: requestedQuality } = JSON.parse(body!.toString());
        if (
          requestedQuality !== undefined &&
          !isPlaybackQuality(requestedQuality)
        )
          throw new Error("Invalid playback quality");
        const storedQuality = (
          store.sql
            .prepare(
              "SELECT value FROM preferences WHERE key='playbackQuality'",
            )
            .get() as { value: string } | undefined
        )?.value;
        const playbackQuality =
          requestedQuality ?? savedPlaybackQuality(storedQuality);
        if (typeof id !== "string" || !VIDEO_ID.test(id))
          throw new Error("Invalid video ID");
        const offline = store
          .downloads()
          .find((d) => d.id === id && d.status === "complete");
        if (offline) {
          json({
            src: `/media/file/${id}`,
            offline: true,
            height: offline.quality,
          });
          return;
        }
        if (
          !rawVideo(store, id) ||
          store.sql
            .prepare("SELECT id FROM video_state WHERE id=? AND purged=1")
            .get(id)
        )
          throw Error("Video not in library");
        const stream = await (options.streamResolver ?? resolveStream)(
            id,
            options.tools,
            activePlaybackMode === "compatible",
            playbackQuality,
          );
        for (const [key, value] of streams)
          if (value.expires < Date.now()) streams.delete(key);
        const registerStream = (url: string, headers: Record<string, string>) => {
          const token = randomBytes(24).toString("hex");
          streams.set(token, {
            url,
            headers,
            expires: Date.now() + 2 * 60 * 60_000,
          });
          return `/media/stream/${token}`;
        };
        json({
          src: registerStream(stream.url, stream.headers),
          ...(stream.audioUrl
            ? {
                audioSrc: registerStream(
                  stream.audioUrl,
                  stream.audioHeaders ?? stream.headers,
                ),
              }
            : {}),
          height: stream.height,
          offline: false,
          compatible: activePlaybackMode === "compatible",
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/portable") {
        res.setHeader("Content-Type", "application/octet-stream");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="qanaaty-library.qanaaty"',
        );
        exporting++;
        try {
          await pipeline(
            Readable.from(
              exportPortable(store, url.searchParams.get("media") === "1"),
            ),
            res,
          );
        } finally {
          exporting--;
        }
        return;
      }
      if (url.pathname.startsWith("/media/file/")) {
        const id = url.pathname.slice(12),
          d = store
            .downloads()
            .find((d) => d.id === id && d.status === "complete");
        if (!d?.filename || basename(d.filename) !== d.filename) {
          json({ error: "Saved video not found" }, 404);
          return;
        }
        const path = join(store.mediaDir, d.filename),
          file = await stat(path);
        let range;
        try {
          range = rangeFor(req.headers.range, file.size);
        } catch {
          res.writeHead(416, { "Content-Range": `bytes */${file.size}` });
          res.end();
          return;
        }
        res.writeHead(range ? 206 : 200, {
          "Content-Type": "video/mp4",
          "Accept-Ranges": "bytes",
          "Content-Length": range ? range.end - range.start + 1 : file.size,
          ...(range
            ? {
                "Content-Range": `bytes ${range.start}-${range.end}/${file.size}`,
              }
            : {}),
        });
        if (req.method === "HEAD") res.end();
        else await pipeline(createReadStream(path, range ?? {}), res);
        return;
      }
      if (url.pathname.startsWith("/media/stream/")) {
        const stream = streams.get(url.pathname.slice(14));
        if (!stream || stream.expires < Date.now()) {
          json({ error: "Stream expired; reopen the video" }, 410);
          return;
        }
        if (!streamUrlAllowed(stream.url))
          throw new Error("Invalid stream host");
        const controller = new AbortController();
        res.on("close", () => controller.abort());
        const upstream = await fetchStream(
          stream,
          req.headers.range,
          controller.signal,
        );
        if (![200, 206].includes(upstream.status) || !upstream.body)
          throw new Error(
            "Stream unavailable. Reopen the video or try a download.",
          );
        for (const h of [
          "content-type",
          "content-length",
          "content-range",
          "accept-ranges",
        ])
          if (upstream.headers.has(h))
            res.setHeader(h, upstream.headers.get(h)!);
        res.writeHead(upstream.status);
        await pipeline(Readable.fromWeb(upstream.body as any), res);
        return;
      }
      if (req.method === "POST") {
        json({ error: "Not found" }, 404);
        return;
      }
      const path = staticFile(options.staticDir, url.pathname);
      if (!path) {
        json({ error: "Not found" }, 404);
        return;
      }
      const data = await readFile(path);
      const responseData = extname(path) === ".html"
        ? Buffer.from(
            injectAccessibilityPreferences(
              injectThemePreference(data.toString("utf8"), readThemePreference(store.sql)),
              readAccessibilityPreferences(store.sql),
            ),
          )
        : data;
      res.writeHead(200, {
        "Content-Type": MIME[extname(path)] ?? "application/octet-stream",
      });
      res.end(req.method === "HEAD" ? undefined : responseData);
    } catch (e) {
      if (!res.headersSent)
        json(
          { error: e instanceof Error ? e.message : "Operation failed" },
          400,
        );
      else res.destroy();
    } finally {
      release?.();
    }
  });
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("No local address");
  origin = `http://127.0.0.1:${address.port}`;
  downloads.start();
  return {
    url: `${origin}/?key=${secret}`,
    store,
    async close() {
      await downloads.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      store.close();
    },
  };
}
