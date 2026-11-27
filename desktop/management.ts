import { randomUUID } from "node:crypto";
import { loadLibrary } from "../lib/library.ts";
import { CHANNEL_ID, VIDEO_ID } from "../lib/youtube.ts";
import type { Store } from "./store.ts";
import type {
  ManagementState,
  ChannelMark,
  VideoMark,
  ManagementBackup,
} from "./management-types.ts";

export const MANAGEMENT_COMMANDS = new Set([
  "channel.unfollow",
  "channel.follow",
  "channel.trash",
  "video.trash",
  "trash.restore",
  "trash.purge",
]);
export function managementBackup(store: Store): ManagementBackup {
  return {
    version: 1,
    channels: store.sql
      .prepare("SELECT * FROM channel_state")
      .all() as ChannelMark[],
    videos: store.sql.prepare("SELECT * FROM video_state").all() as VideoMark[],
  };
}
export async function readManagedLibrary(store: Store) {
  const raw = await loadLibrary(store.db, "local"),
    marks = managementBackup(store);
  const channels = new Map(marks.channels.map((c) => [c.id, c])),
    videos = new Map(marks.videos.map((v) => [v.id, v]));
  const state = {
    ...raw,
    channels: raw.channels.filter(
      (c) =>
        !["trashed", "purged"].includes(
          channels.get(c.id)?.status ?? "followed",
        ),
    ),
    videos: raw.videos.filter((v) => !videos.has(v.id)),
  };
  const channelIds = new Set(state.channels.map((c) => c.id)),
    videoIds = new Set(state.videos.map((v) => v.id));
  state.memberships = raw.memberships.filter((m) =>
    channelIds.has(m.channelId),
  );
  state.entries = raw.entries.filter((e) => videoIds.has(e.videoId));
  const management: ManagementState = {
    channels: Object.fromEntries(
      state.channels.map((c) => [
        c.id,
        channels.get(c.id)?.status === "unfollowed" ? "unfollowed" : "followed",
      ]),
    ),
    trash: {
      channels: raw.channels
        .filter((c) => channels.get(c.id)?.status === "trashed")
        .map((c) => {
          const mark = channels.get(c.id)!;
          return {
            ...c,
            deletedAt: mark.deleted_at,
            batchId: mark.batch_id,
            videoIds: raw.videos
              .filter(
                (v) =>
                  v.channelId === c.id &&
                  videos.get(v.id)?.batch_id === mark.batch_id &&
                  !videos.get(v.id)?.purged,
              )
              .map((v) => v.id),
          };
        })
        .sort((a, b) => b.deletedAt - a.deletedAt),
      videos: raw.videos
        .filter((v) => videos.has(v.id) && !videos.get(v.id)!.purged)
        .map((v) => ({
          ...v,
          deletedAt: videos.get(v.id)!.deleted_at,
          batchId: videos.get(v.id)!.batch_id,
          playlistCount: raw.entries.filter((e) => e.videoId === v.id).length,
        }))
        .sort((a, b) => b.deletedAt - a.deletedAt),
    },
  };
  return { state, management, apiEnabled: false };
}
function ids(raw: unknown, channel = false): string[] {
  if (
    !Array.isArray(raw) ||
    !raw.length ||
    raw.length > 10000 ||
    raw.some(
      (id) =>
        typeof id !== "string" || !(channel ? CHANNEL_ID : VIDEO_ID).test(id),
    )
  )
    throw Error("Invalid selection");
  return [...new Set(raw)];
}
export function manageLibrary(store: Store, raw: unknown): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Invalid command");
  const c = raw as Record<string, unknown>,
    type = c.type;
  if (typeof type !== "string" || !MANAGEMENT_COMMANDS.has(type))
    throw Error("Unknown management command");
  if (c.removeFiles !== undefined && typeof c.removeFiles !== "boolean")
    throw Error("Invalid file choice");
  const isChannel = type.startsWith("channel.") || c.kind === "channel";
  if (
    type.startsWith("trash.") &&
    !["channel", "video"].includes(c.kind as string)
  )
    throw Error("Invalid trash kind");
  const selected = ids(type.startsWith("channel.") ? [c.id] : c.ids, isChannel);
  const markChannel = store.sql.prepare(
      "SELECT * FROM channel_state WHERE id=?",
    ),
    markVideo = store.sql.prepare("SELECT * FROM video_state WHERE id=?");
  for (const id of selected) {
    const exists = store.sql
      .prepare(
        `SELECT id FROM ${isChannel ? "channels" : "videos"} WHERE owner_id='local' AND id=?`,
      )
      .get(id);
    const mark = (isChannel ? markChannel : markVideo).get(id) as
      ChannelMark | VideoMark | undefined;
    if (
      !exists ||
      (isChannel && (mark as ChannelMark)?.status === "purged") ||
      (!isChannel && (mark as VideoMark)?.purged)
    )
      throw Error("Item not found");
    if (
      type.startsWith("trash.") &&
      (isChannel ? (mark as ChannelMark)?.status !== "trashed" : !mark)
    )
      throw Error("Item is not in trash");
  }
  const affected = new Set<string>(),
    now = Date.now(),
    batch = randomUUID();
  store.sql.exec("BEGIN IMMEDIATE");
  try {
    if (type === "channel.unfollow" || type === "channel.follow") {
      for (const id of selected) {
        const mark = markChannel.get(id) as ChannelMark | undefined;
        if (mark?.status === "trashed")
          throw Error("Restore the channel first");
        store.sql
          .prepare(
            "INSERT INTO channel_state(id,status) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status",
          )
          .run(id, type === "channel.follow" ? "followed" : "unfollowed");
      }
    } else if (type === "channel.trash") {
      for (const id of selected) {
        const mark = markChannel.get(id) as ChannelMark | undefined;
        if (mark?.status === "trashed") continue;
        store.sql
          .prepare(
            "INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES (?,'trashed',?,?,?) ON CONFLICT(id) DO UPDATE SET status='trashed',previous_status=excluded.previous_status,deleted_at=excluded.deleted_at,batch_id=excluded.batch_id",
          )
          .run(id, mark?.status ?? "followed", now, batch);
        const items = store.sql
          .prepare(
            "SELECT id FROM videos WHERE owner_id='local' AND channel_id=? AND id NOT IN (SELECT id FROM video_state)",
          )
          .all(id) as { id: string }[];
        for (const v of items) {
          store.sql
            .prepare(
              "INSERT INTO video_state(id,deleted_at,batch_id) VALUES (?,?,?)",
            )
            .run(v.id, now, batch);
          affected.add(v.id);
        }
      }
    } else if (type === "video.trash") {
      for (const id of selected) {
        if (markVideo.get(id)) continue;
        store.sql
          .prepare(
            "INSERT INTO video_state(id,deleted_at,batch_id) VALUES (?,?,?)",
          )
          .run(id, now, batch);
        affected.add(id);
      }
    } else {
      const restoring = type === "trash.restore";
      for (const id of selected) {
        if (isChannel) {
          const mark = markChannel.get(id) as ChannelMark;
          const items = store.sql
            .prepare(
              "SELECT s.id FROM video_state s JOIN videos v ON v.id=s.id AND v.owner_id='local' WHERE s.batch_id=? AND s.purged=0 AND v.channel_id=?",
            )
            .all(mark.batch_id, id) as { id: string }[];
          for (const v of items) affected.add(v.id);
          if (restoring) {
            for (const v of items)
              store.sql.prepare("DELETE FROM video_state WHERE id=?").run(v.id);
            store.sql
              .prepare(
                "UPDATE channel_state SET status=previous_status,deleted_at=0,batch_id='' WHERE id=?",
              )
              .run(id);
          } else {
            for (const v of items) purgeVideo(store, v.id);
            store.sql
              .prepare("DELETE FROM channels WHERE owner_id='local' AND id=?")
              .run(id);
            store.sql
              .prepare("UPDATE channel_state SET status='purged' WHERE id=?")
              .run(id);
          }
        } else {
          affected.add(id);
          if (restoring)
            store.sql.prepare("DELETE FROM video_state WHERE id=?").run(id);
          else purgeVideo(store, id);
        }
      }
    }
    store.sql.exec("COMMIT");
    return [...affected];
  } catch (e) {
    store.sql.exec("ROLLBACK");
    throw e;
  }
}
function purgeVideo(store: Store, id: string) {
  store.sql
    .prepare("DELETE FROM videos WHERE owner_id='local' AND id=?")
    .run(id);
  store.sql.prepare("UPDATE video_state SET purged=1 WHERE id=?").run(id);
}

export function validateManagement(
  raw: unknown,
  channelIds: Set<string>,
  videoIds: Set<string>,
  videoChannels: Map<string, string | null> = new Map(),
): ManagementBackup {
  if (raw === undefined) return { version: 1, channels: [], videos: [] };
  if (!raw || typeof raw !== "object")
    throw Error("Invalid lifecycle metadata");
  const value = raw as ManagementBackup;
  if (
    value.version !== 1 ||
    !Array.isArray(value.channels) ||
    !Array.isArray(value.videos) ||
    value.channels.length > 10000 ||
    value.videos.length > 100000
  )
    throw Error("Invalid lifecycle metadata");
  const seenChannels = new Set<string>(),
    seenVideos = new Set<string>();
  const time = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const batch = (v: unknown) =>
    typeof v === "string" && v.length <= 80 && /^[A-Za-z0-9_-]*$/.test(v);
  const channelBatches = new Map<string, string>();
  for (const c of value.channels) {
    if (
      !c ||
      !CHANNEL_ID.test(c.id) ||
      seenChannels.has(c.id) ||
      !["followed", "unfollowed", "trashed", "purged"].includes(c.status) ||
      !["followed", "unfollowed"].includes(c.previous_status) ||
      !time(c.deleted_at) ||
      !batch(c.batch_id) ||
      ((c.status === "trashed" || c.status === "purged") &&
        (!c.deleted_at || !c.batch_id)) ||
      (c.status !== "purged" && !channelIds.has(c.id))
    )
      throw Error("Invalid channel lifecycle metadata");
    if (c.status === "trashed" || c.status === "purged") {
      if (channelBatches.has(c.batch_id))
        throw Error("Invalid shared channel batch");
      channelBatches.set(c.batch_id, c.id);
    }
    seenChannels.add(c.id);
  }
  for (const v of value.videos) {
    if (
      !v ||
      !VIDEO_ID.test(v.id) ||
      seenVideos.has(v.id) ||
      !time(v.deleted_at) ||
      !v.deleted_at ||
      !batch(v.batch_id) ||
      !v.batch_id ||
      ![0, 1].includes(v.purged) ||
      (!v.purged && !videoIds.has(v.id))
    )
      throw Error("Invalid video lifecycle metadata");
    const batchChannel = channelBatches.get(v.batch_id);
    if (
      batchChannel &&
      videoChannels.has(v.id) &&
      videoChannels.get(v.id) !== batchChannel
    )
      throw Error("Invalid video channel batch");
    seenVideos.add(v.id);
  }
  return value;
}
