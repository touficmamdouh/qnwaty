import { spawn, execFile, execFileSync } from "node:child_process";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { promisify } from "node:util";
import { stat, rm, readdir } from "node:fs/promises";
import { join, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { isPlaybackQuality } from "./playback.ts";
import { VIDEO_ID } from "../lib/youtube.ts";
import type { Store, Download } from "./store.ts";
export type Tools = { ytDlp: string; deno: string; ffmpeg: string };
const exec = promisify(execFile);
const streamRangeChunkBytes = 1024 * 1024;
function boundedOpenRange(range: string | undefined) {
  const match = range && /^bytes=(\d+)-$/.exec(range);
  if (!match) return range;
  const start = Number(match[1]);
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start > Number.MAX_SAFE_INTEGER - streamRangeChunkBytes
  )
    return range;
  return `bytes=${start}-${start + streamRangeChunkBytes - 1}`;
}
function checkId(id: string) {
  if (!VIDEO_ID.test(id)) throw new Error("Invalid video ID");
  return id;
}
const common = (tools: Tools) => [
  "--ignore-config",
  "--no-playlist",
  "--no-warnings",
  "--js-runtimes",
  `deno:${tools.deno}`,
  "--socket-timeout",
  "20",
  "--retries",
  "2",
];
export function downloadArgs(
  id: string,
  quality: number,
  path: string,
  tools: Tools,
) {
  checkId(id);
  if (![360, 720, 1080].includes(quality)) throw new Error("Invalid quality");
  return [
    ...common(tools),
    "--ffmpeg-location",
    tools.ffmpeg,
    "--newline",
    "--progress-template",
    "download:QANAATY %(progress._percent_str)s",
    "-f",
    `bv*[height<=${quality}][vcodec^=avc1]+ba[acodec^=mp4a]/b[height<=${quality}][ext=mp4]/b[height<=${quality}]`,
    "--merge-output-format",
    "mp4",
    "--remux-video",
    "mp4",
    "-o",
    path,
    "--",
    `https://www.youtube.com/watch?v=${id}`,
  ];
}
export function streamUrlAllowed(raw: string) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      (u.hostname === "googlevideo.com" ||
        u.hostname.endsWith(".googlevideo.com"))
    );
  } catch {
    return false;
  }
}
export async function fetchStream(
  stream: { url: string; headers: Record<string, string> },
  range: string | undefined,
  signal: AbortSignal,
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
) {
  let url = stream.url;
  const upstreamRange = boundedOpenRange(range);
  for (let redirects = 0; ; redirects++) {
    if (!streamUrlAllowed(url)) throw new Error("Invalid stream host");
    const response = await request(url, {
      headers: {
        "User-Agent": stream.headers["User-Agent"] ?? "Mozilla/5.0",
        ...(upstreamRange ? { Range: upstreamRange } : {}),
      },
      redirect: "manual",
      signal,
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || redirects >= 3)
      throw new Error("Video stream redirect limit reached");
    url = new URL(location, url).href;
  }
}
export function rangeFor(header: string | undefined, size: number) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1] && !m[2])) throw new Error("Invalid range");
  let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  let end = m[1]
    ? m[2]
      ? Math.min(Number(m[2]), size - 1)
      : size - 1
    : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    start >= size
  )
    throw new Error("Invalid range");
  return { start, end };
}
export function streamArgs(
  id: string,
  tools: Tools,
  compatible = false,
  quality = 0,
) {
  checkId(id);
  if (!isPlaybackQuality(quality)) throw new Error("Invalid playback quality");
  const maxHeight = quality || (compatible ? 480 : 1080);
  const formats = [
    `bv*[height<=${maxHeight}][vcodec^=avc1]+ba[acodec^=mp4a]`,
    `b[height<=${maxHeight}][ext=mp4][vcodec^=avc1][acodec^=mp4a]`,
    ...(compatible
      ? []
      : [
          `b[height<=${maxHeight}][ext=mp4][vcodec!=none][acodec!=none]`,
          `b[height<=${maxHeight}][vcodec!=none][acodec!=none]`,
        ]),
  ];
  return [
    ...common(tools),
    "--dump-single-json",
    "--skip-download",
    "-f",
    formats.join("/"),
    "--",
    `https://www.youtube.com/watch?v=${id}`,
  ];
}
export function parseResolvedStreamInfo(stdout: string) {
  const info = JSON.parse(stdout) as Record<string, any>;
  const formats = Array.isArray(info.requested_formats)
    ? (info.requested_formats as Record<string, any>[])
    : [];
  const video = formats.find(
    (format) => format?.vcodec && format.vcodec !== "none" && format.acodec === "none",
  );
  const audio = formats.find(
    (format) => format?.acodec && format.acodec !== "none" && format.vcodec === "none",
  );
  const url = video?.url ?? info.url;
  const audioUrl = audio?.url;
  if (typeof url !== "string" || !streamUrlAllowed(url))
    throw new Error(
      "No browser-compatible stream is available. Try downloading the video instead.",
    );
  if (audio && (typeof audioUrl !== "string" || !streamUrlAllowed(audioUrl)))
    throw new Error("YouTube returned an invalid audio stream.");
  const headers =
    video?.http_headers ?? info.http_headers ?? {};
  const audioHeaders =
    audio?.http_headers ?? info.http_headers ?? {};
  return {
    url,
    height: (video?.height ?? info.height) as number | undefined,
    headers: headers as Record<string, string>,
    ...(audio
      ? {
          audioUrl: audioUrl as string,
          audioHeaders: audioHeaders as Record<string, string>,
        }
      : {}),
  };
}
export async function resolveStream(
  id: string,
  tools: Tools,
  compatible = false,
  quality = 0,
) {
  const { stdout } = await exec(
    tools.ytDlp,
    streamArgs(id, tools, compatible, quality),
    { timeout: 90_000, maxBuffer: 16_000_000, windowsHide: true },
  );
  return parseResolvedStreamInfo(stdout);
}
type LaunchDownloader = (
  file: string,
  args: string[],
  options: SpawnOptions,
) => ChildProcess;
export function createDownloads(
  store: Store,
  tools: Tools,
  launch: LaunchDownloader = spawn,
) {
  let active: { id: string; child: ChildProcess } | null = null,
    closed = false;
  const children = new Set<ChildProcess>();
  function stop(child: ChildProcess, signal: NodeJS.Signals) {
    try {
      if (process.platform === "win32" && child.pid) {
        execFileSync(
          join(
            process.env.SystemRoot ?? "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/PID", String(child.pid), "/T", "/F"],
          {
            windowsHide: true,
            stdio: "ignore",
            timeout: 5000,
          },
        );
      } else if (process.platform === "linux" && child.pid)
        process.kill(-child.pid, signal);
      else child.kill(signal);
    } catch {
      child.kill(signal);
    }
  }
  function update(id: string, status: string, progress = 0, error = "") {
    store.sql
      .prepare("UPDATE downloads SET status=?,progress=?,error=? WHERE id=?")
      .run(status, progress, error, id);
  }
  function pump() {
    if (closed || active) return;
    const job = store
      .downloads()
      .reverse()
      .find((d) => d.status === "queued");
    if (!job) return;
    const filename = job.filename ?? `${job.id}-${randomUUID()}.mp4`;
    store.sql
      .prepare("UPDATE downloads SET filename=? WHERE id=?")
      .run(filename, job.id);
    update(job.id, "running");
    const child = launch(
      tools.ytDlp,
      downloadArgs(job.id, job.quality, join(store.mediaDir, filename), tools),
      {
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
        windowsHide: true,
        detached: process.platform === "linux",
      },
    );
    active = { id: job.id, child };
    children.add(child);
    let stderr = "",
      pending = "";
    child.stdout?.on("data", (chunk) => {
      pending += chunk.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        const m = /QANAATY\s+([\d.]+)%/.exec(line);
        if (
          m &&
          !closed &&
          store.downloads().find((d) => d.id === job.id)?.status === "running"
        )
          update(job.id, "running", Math.min(99, Number(m[1])));
      }
    });
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on("error", () => {
      stderr = "Could not start the bundled downloader.";
    });
    child.on("close", async (code) => {
      children.delete(child);
      if (closed) return;
      const current = store.downloads().find((d) => d.id === job.id);
      try {
        if (current?.status === "running") {
          if (code === 0) {
            const file = await stat(join(store.mediaDir, filename));
            if (!file.size) throw new Error("Empty download");
            store.sql
              .prepare(
                "UPDATE downloads SET status='complete',progress=100,bytes=?,error='' WHERE id=?",
              )
              .run(file.size, job.id);
          } else update(job.id, "failed", 0, stderr || "Download failed");
        }
      } catch (e) {
        update(job.id, "failed", 0, String(e));
      }
      active = null;
      pump();
    });
  }
  return {
    add(id: string, title: string, quality: number) {
      checkId(id);
      if (![360, 720, 1080].includes(quality))
        throw new Error("Invalid quality");
      const prior = store.downloads().find((d) => d.id === id);
      if (prior && ["complete", "running", "queued"].includes(prior.status))
        return;
      store.sql
        .prepare(
          "INSERT INTO downloads(id,title,status,quality,created) VALUES (?,?,'queued',?,?) ON CONFLICT(id) DO UPDATE SET status='queued',quality=excluded.quality,error='',progress=0",
        )
        .run(id, title.slice(0, 500), quality, Date.now());
      pump();
    },
    cancel(id: string) {
      checkId(id);
      const d = store.downloads().find((d) => d.id === id);
      if (!d || !["queued", "running"].includes(d.status)) return;
      update(id, "cancelled");
      if (active?.id === id) stop(active.child, "SIGTERM");
    },
    async remove(id: string) {
      checkId(id);
      const d = store.downloads().find((d) => d.id === id);
      if (!d || ["running", "queued"].includes(d.status) || active?.id === id)
        throw new Error("Cancel the download first");
      if (d.filename && basename(d.filename) === d.filename) {
        const prefix = d.filename.replace(/\.mp4$/, "") + ".";
        for (const filename of await readdir(store.mediaDir)) {
          if (filename === d.filename || filename.startsWith(prefix))
            await rm(join(store.mediaDir, filename), { force: true });
        }
      }
      store.sql.prepare("DELETE FROM downloads WHERE id=?").run(id);
    },
    async discard(id: string) {
      checkId(id);
      if (!store.downloads().some((d) => d.id === id)) return;
      this.cancel(id);
      const child = active?.id === id ? active.child : null;
      if (child)
        await new Promise<void>((resolve, reject) => {
          const kill = setTimeout(() => stop(child, "SIGKILL"), 2000);
          const limit = setTimeout(() => {
            cleanup();
            reject(new Error("Download process did not stop"));
          }, 5000);
          const cleanup = () => {
            clearTimeout(kill);
            clearTimeout(limit);
          };
          child.once("close", () => {
            cleanup();
            resolve();
          });
        });
      await this.remove(id);
    },
    start: pump,
    async close() {
      closed = true;
      await Promise.all(
        [...children].map(
          (child) =>
            new Promise<void>((resolve) => {
              child.once("close", () => resolve());
              stop(child, "SIGTERM");
              const timer = setTimeout(() => {
                stop(child, "SIGKILL");
                resolve();
              }, 2000);
              timer.unref();
            }),
        ),
      );
    },
  };
}
