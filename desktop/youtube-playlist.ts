import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { AppError } from "../lib/types.ts";
import type { VideoInput } from "../lib/types.ts";
import { CHANNEL_ID, VIDEO_ID } from "../lib/youtube.ts";
import type { Tools } from "./media.ts";

const exec = promisify(execFile);
const MAX_ENTRIES = 10_000;
const MAX_OUTPUT_BYTES = 32_000_000;
const UNKNOWN_DATE = "1970-01-01T00:00:00.000Z";
const PLAYLIST_ID = /^[A-Za-z0-9_-]{2,100}$/;

export type Catalog = { title?: unknown; entries?: unknown };
type Dependencies = {
  readCatalog?: (url: string) => Promise<Catalog>;
};
type RawEntry = {
  id?: unknown;
  title?: unknown;
  channel_id?: unknown;
  channel?: unknown;
  uploader_id?: unknown;
  uploader?: unknown;
  timestamp?: unknown;
  duration?: unknown;
  is_short?: unknown;
  kind?: unknown;
  availability?: unknown;
  url?: unknown;
  webpage_url?: unknown;
};

function canonicalPlaylistUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new AppError("أدخل رابط قائمة YouTube صحيحًا.");
  }
  const supportedHosts = new Set([
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
  ]);
  const ids = url.searchParams.getAll("list");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !supportedHosts.has(url.hostname) ||
    ids.length !== 1 ||
    !PLAYLIST_ID.test(ids[0] ?? "")
  )
    throw new AppError("استخدم رابط قائمة عامة أو غير مدرجة من YouTube.");

  const canonical = new URL("https://www.youtube.com/playlist");
  canonical.searchParams.set("list", ids[0]!);
  return canonical.toString();
}

export function youtubePlaylistArgs(url: string): string[] {
  return [
    "--ignore-config",
    "--no-warnings",
    "--flat-playlist",
    "--dump-single-json",
    "--skip-download",
    "--playlist-items",
    "1:10001",
    "--socket-timeout",
    "20",
    "--retries",
    "1",
    "--",
    url,
  ];
}

async function readCatalog(url: string, tools: Tools): Promise<Catalog> {
  try {
    const { stdout } = await exec(
      tools.ytDlp,
      youtubePlaylistArgs(url),
      {
        timeout: 90_000,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
      },
    );
    return JSON.parse(stdout) as Catalog;
  } catch {
    throw new AppError(
      "تعذّر قراءة قائمة YouTube. تأكد أنها عامة أو غير مدرجة ثم حاول مرة أخرى.",
      502,
    );
  }
}

function validTimestamp(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value < 8_640_000_000
    ? value
    : undefined;
}

function validDuration(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= 604_800
    ? Math.floor(value)
    : undefined;
}

function isShort(entry: RawEntry): boolean {
  if (entry.kind === "short" || entry.is_short === true) return true;
  return [entry.url, entry.webpage_url].some((value) => {
    if (typeof value !== "string") return false;
    try {
      const url = new URL(value, "https://www.youtube.com");
      return (
        ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(
          url.hostname,
        ) && /^\/shorts\/[A-Za-z0-9_-]{11}(?:\/|$)/i.test(url.pathname)
      );
    } catch {
      return false;
    }
  });
}

function isUnavailable(entry: RawEntry): boolean {
  return (
    typeof entry.availability === "string" &&
    !["public", "unlisted"].includes(entry.availability)
  );
}

function metadata(entry: RawEntry, id: string): VideoInput {
  const timestamp = validTimestamp(entry.timestamp);
  const channelId = [entry.channel_id, entry.uploader_id].find(
    (value): value is string =>
      typeof value === "string" && CHANNEL_ID.test(value),
  );
  const channelTitle = [entry.channel, entry.uploader].find(
    (value): value is string =>
      typeof value === "string" && value.trim().length > 0,
  );
  const kind =
    entry.kind === "video" || entry.kind === "short"
      ? entry.kind
      : typeof entry.is_short === "boolean"
        ? entry.is_short
          ? "short"
          : "video"
        : undefined;
  const title =
    typeof entry.title === "string" && entry.title.trim()
      ? entry.title.trim().slice(0, 500)
      : id;
  const duration = validDuration(entry.duration);

  return {
    id,
    title,
    channelId: channelId ?? null,
    channelTitle: (channelTitle?.trim() || "YouTube").slice(0, 200),
    publishedAt: timestamp
      ? new Date(timestamp * 1000).toISOString()
      : UNKNOWN_DATE,
    datePrecision: timestamp ? "approximate" : "unknown",
    ...(duration ? { duration } : {}),
    ...(kind ? { kind } : {}),
  };
}

export async function fetchYouTubePlaylist(
  input: string,
  tools: Tools,
  deps: Dependencies = {},
): Promise<{ title: string; videos: VideoInput[]; skippedCount: number }> {
  const url = canonicalPlaylistUrl(input);
  const catalog = await (deps.readCatalog ?? ((value) => readCatalog(value, tools)))(
    url,
  );
  if (
    !catalog ||
    typeof catalog.title !== "string" ||
    !catalog.title.trim() ||
    !Array.isArray(catalog.entries)
  )
    throw new AppError("تعذّر قراءة تفاصيل قائمة YouTube.", 502);
  if (catalog.entries.length > MAX_ENTRIES)
    throw new AppError(
      `قائمة YouTube أكبر من الحد المسموح (${MAX_ENTRIES.toLocaleString("en-US")} فيديو).`,
      413,
    );

  const videos: VideoInput[] = [];
  const seen = new Set<string>();
  let skippedCount = 0;
  for (const rawEntry of catalog.entries) {
    if (!rawEntry || typeof rawEntry !== "object") {
      skippedCount++;
      continue;
    }
    const entry = rawEntry as RawEntry;
    if (typeof entry.id !== "string" || !VIDEO_ID.test(entry.id)) {
      skippedCount++;
      continue;
    }
    if (seen.has(entry.id)) continue;
    if (isShort(entry) || isUnavailable(entry)) {
      skippedCount++;
      continue;
    }
    seen.add(entry.id);
    videos.push(metadata(entry, entry.id));
  }

  return {
    title: catalog.title.trim().slice(0, 500),
    videos,
    skippedCount,
  };
}
