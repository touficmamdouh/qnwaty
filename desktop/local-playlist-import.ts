import { randomUUID } from "node:crypto";
import { AppError, type VideoInput } from "../lib/types.ts";
import { saveVideo, text } from "../lib/library.ts";
import type { Store } from "./store.ts";

const MAX_ENTRIES = 10_000;
const MAX_PLAYLISTS = 100;
const UNKNOWN_DATE = "1970-01-01T00:00:00.000Z";

type ExistingVideo = {
  title: string;
  channel_id: string | null;
  channel_title: string;
  published_at: string;
  kind: VideoInput["kind"] | null;
  date_precision: VideoInput["datePrecision"] | null;
  duration_seconds: number | null;
};

function preserveKnownMetadata(store: Store, video: VideoInput): VideoInput {
  const existing = store.sql
    .prepare(
      "SELECT title,channel_id,channel_title,published_at,kind,date_precision,duration_seconds FROM videos WHERE owner_id=? AND id=?",
    )
    .get("local", video.id) as ExistingVideo | undefined;
  if (!existing) return video;

  const hasKnownDate =
    existing.published_at !== UNKNOWN_DATE &&
    existing.date_precision !== "unknown";
  return {
    ...video,
    ...(video.title === video.id ? { title: existing.title } : {}),
    channelId: video.channelId ?? existing.channel_id,
    ...(video.channelTitle === "YouTube"
      ? { channelTitle: existing.channel_title }
      : {}),
    ...(video.datePrecision === "unknown" && hasKnownDate
      ? {
          publishedAt: existing.published_at,
          datePrecision: existing.date_precision ?? undefined,
        }
      : {}),
    kind: video.kind ?? existing.kind ?? undefined,
    duration: video.duration ?? existing.duration_seconds ?? undefined,
  };
}

export async function saveYouTubePlaylistSnapshot(
  store: Store,
  source: { title: string; videos: VideoInput[]; skippedCount: number },
): Promise<{
  playlistId: string;
  title: string;
  importedCount: number;
  skippedCount: number;
}> {
  const title = text(source.title, 500);
  if (!Array.isArray(source.videos) || source.videos.length > MAX_ENTRIES)
    throw new AppError(
      `قائمة YouTube أكبر من الحد المسموح (${MAX_ENTRIES.toLocaleString("en-US")} فيديو).`,
      413,
    );
  if (
    !Number.isSafeInteger(source.skippedCount) ||
    source.skippedCount < 0 ||
    source.skippedCount > MAX_ENTRIES
  )
    throw new AppError("عدد الفيديوهات المتخطاة غير صالح.");

  const seen = new Set<string>();
  const videos: VideoInput[] = [];
  for (const video of source.videos) {
    if (!video || typeof video !== "object")
      throw new AppError("بيانات أحد فيديوهات القائمة غير صالحة.");
    if (typeof video.id !== "string" || seen.has(video.id)) continue;
    seen.add(video.id);
    videos.push(video);
  }

  const playlistId = randomUUID();
  store.sql.exec("BEGIN IMMEDIATE");
  try {
    const playlistCount = store.sql
      .prepare("SELECT COUNT(*) AS count FROM playlists WHERE owner_id=?")
      .get("local") as { count: number };
    if (playlistCount.count >= MAX_PLAYLISTS)
      throw new AppError("الحد الأقصى 100 قائمة مشاهدة.");

    for (const video of videos) {
      await saveVideo(store.db, "local", preserveKnownMetadata(store, video));
      store.sql.prepare("DELETE FROM video_state WHERE id=?").run(video.id);
    }
    store.sql
      .prepare("INSERT INTO playlists (owner_id,id,name) VALUES (?,?,?)")
      .run("local", playlistId, title);
    const insertEntry = store.sql.prepare(
      "INSERT INTO entries (owner_id,playlist_id,video_id,position) VALUES ('local',?,?,?)",
    );
    for (const [position, video] of videos.entries())
      insertEntry.run(playlistId, video.id, position);

    store.sql.exec("COMMIT");
    return {
      playlistId,
      title,
      importedCount: videos.length,
      skippedCount: source.skippedCount,
    };
  } catch (error) {
    if (store.sql.isTransaction) store.sql.exec("ROLLBACK");
    throw error;
  }
}
