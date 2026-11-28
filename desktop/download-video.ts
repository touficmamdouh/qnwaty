import type { Video } from "../lib/types.ts";
import type { Download, Store } from "./store.ts";

export function rawVideo(store: Store, id: string): Video | undefined {
  const row = store.sql
    .prepare(
      "SELECT id,title,kind,date_precision AS datePrecision,duration_seconds AS duration,channel_id AS channelId,channel_title AS channelTitle,published_at AS publishedAt,added_at AS addedAt,watched,watch_later AS watchLater FROM videos WHERE owner_id='local' AND id=?",
    )
    .get(id) as unknown as Video | undefined;
  return row
    ? {
        ...row,
        kind: row.kind ?? undefined,
        datePrecision: row.datePrecision ?? undefined,
        watched: !!row.watched,
        watchLater: !!row.watchLater,
      }
    : undefined;
}

export function videoForDownload(job: Download, videos: Video[]): Video {
  return (
    videos.find((v) => v.id === job.id) ?? {
      id: job.id,
      title: job.title,
      channelId: null,
      channelTitle: "Downloaded video",
      publishedAt: new Date(job.created).toISOString(),
      addedAt: new Date(job.created).toISOString(),
      watched: false,
      watchLater: false,
    }
  );
}
