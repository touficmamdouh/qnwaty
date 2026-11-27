import type { Channel, Video } from "../lib/types.ts";

export type ChannelMode = "followed" | "unfollowed";
export type TrashVideo = Video & {
  deletedAt: number;
  batchId: string;
  playlistCount: number;
};
export type TrashChannel = Channel & {
  deletedAt: number;
  batchId: string;
  videoIds: string[];
};
export type ManagementState = {
  channels: Record<string, ChannelMode>;
  trash: { channels: TrashChannel[]; videos: TrashVideo[] };
};
export const EMPTY_MANAGEMENT: ManagementState = {
  channels: {},
  trash: { channels: [], videos: [] },
};
export type ChannelMark = {
  id: string;
  status: "followed" | "unfollowed" | "trashed" | "purged";
  previous_status: string;
  deleted_at: number;
  batch_id: string;
};
export type VideoMark = {
  id: string;
  deleted_at: number;
  batch_id: string;
  purged: number;
};
export type ManagementBackup = {
  version: 1;
  channels: ChannelMark[];
  videos: VideoMark[];
};
