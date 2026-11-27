import type { Store } from "./store.ts";
import { VIDEO_ID } from "../lib/youtube.ts";
export async function swapPlaylistEntries(
  store: Store,
  playlistId: string,
  firstId: string,
  secondId: string,
) {
  if (
    !/^[A-Za-z0-9_-]{1,80}$/.test(playlistId) ||
    !VIDEO_ID.test(firstId) ||
    !VIDEO_ID.test(secondId) ||
    firstId === secondId
  )
    throw new Error("Invalid playlist move");
  const entries = store.sql
    .prepare(
      "SELECT video_id FROM entries WHERE owner_id='local' AND playlist_id=? ORDER BY position,video_id",
    )
    .all(playlistId) as { video_id: string }[];
  const first = entries.findIndex((e) => e.video_id === firstId),
    second = entries.findIndex((e) => e.video_id === secondId);
  if (first < 0 || second < 0) throw new Error("Playlist entry not found");
  [entries[first], entries[second]] = [entries[second], entries[first]];
  await store.db.batch(
    entries.map((entry, index) =>
      store.db
        .prepare(
          "UPDATE entries SET position=? WHERE owner_id='local' AND playlist_id=? AND video_id=?",
        )
        .bind(index, playlistId, entry.video_id),
    ),
  );
}
