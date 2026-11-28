import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fetchChannel, VIDEO_ID } from "../lib/youtube.ts";
import { AppError } from "../lib/types.ts";
import type { ChannelResult, VideoInput } from "../lib/types.ts";
import type { Tools } from "./media.ts";
const exec = promisify(execFile);
type Entry = {
  id?: string;
  title?: string;
  timestamp?: number;
  duration?: number;
};
type Catalog = { channel_id?: string; entries?: Entry[] };
type Dependencies = {
  fetchFeed?: typeof fetchChannel;
  readCatalog?: (url: string) => Promise<Catalog>;
};
async function readCatalog(url: string, tools: Tools): Promise<Catalog> {
  const { stdout } = await exec(
    tools.ytDlp,
    [
      "--ignore-config",
      "--flat-playlist",
      "--dump-single-json",
      "--skip-download",
      "--playlist-items",
      "1:20",
      "--socket-timeout",
      "20",
      "--retries",
      "1",
      "--extractor-args",
      "youtubetab:approximate_date",
      "--",
      url,
    ],
    { timeout: 90_000, maxBuffer: 8_000_000, windowsHide: true },
  );
  return JSON.parse(stdout);
}
function entries(catalog: Catalog, channelId: string): Entry[] {
  if (
    !catalog ||
    !Array.isArray(catalog.entries) ||
    (catalog.channel_id && catalog.channel_id !== channelId)
  )
    throw new AppError("تعذّر قراءة قائمة فيديوهات القناة. حاول مرة أخرى.", 502);
  return catalog.entries.filter(
    (e) => e && typeof e.id === "string" && VIDEO_ID.test(e.id),
  );
}
export async function fetchRecentChannel(
  input: string,
  tools: Tools,
  deps: Dependencies = {},
): Promise<ChannelResult> {
  const feed = await (deps.fetchFeed ?? fetchChannel)(input);
  const read = deps.readCatalog ?? ((url: string) => readCatalog(url, tools));
  const shortsUrl = `https://www.youtube.com/channel/${feed.id}/shorts`;
  const [uploads, shorts] = await Promise.all([
    read(`https://www.youtube.com/playlist?list=UU${feed.id.slice(2)}`),
    read(shortsUrl).catch((e: unknown) => {
      const stderr = (e as { stderr?: string })?.stderr;
      if (
        typeof stderr === "string" &&
        /This channel does not have a shorts tab\b/.test(stderr)
      )
        return { entries: [] };
      throw e;
    }),
  ]);
  const shortIds = new Set(entries(shorts, feed.id).map((e) => e.id));
  const exact = new Map(feed.videos.map((v) => [v.id, v]));
  const seen = new Set<string>();
  const videos: VideoInput[] = [];
  for (const entry of entries(uploads, feed.id)) {
    const id = entry.id!;
    if (seen.has(id)) continue;
    seen.add(id);
    const known = exact.get(id);
    const timestamp =
      typeof entry.timestamp === "number" &&
      Number.isFinite(entry.timestamp) &&
      entry.timestamp > 0 &&
      entry.timestamp < 8_640_000_000_000
        ? entry.timestamp
        : undefined;
    const duration =
      typeof entry.duration === "number" &&
      Number.isFinite(entry.duration) &&
      entry.duration > 0 &&
      entry.duration <= 604800
        ? Math.floor(entry.duration)
        : undefined;
    videos.push({
      id,
      title:
        known?.title ?? (typeof entry.title === "string" ? entry.title : id),
      channelId: feed.id,
      channelTitle: feed.title,
      publishedAt:
        known?.publishedAt ?? new Date((timestamp ?? 0) * 1000).toISOString(),
      kind: shortIds.has(id) ? "short" : "video",
      ...(duration ? { duration } : {}),
      ...(!known
        ? {
            datePrecision: timestamp
              ? ("approximate" as const)
              : ("unknown" as const),
          }
        : {}),
    });
    if (videos.length === 20) break;
  }
  return { id: feed.id, title: feed.title, videos };
}
