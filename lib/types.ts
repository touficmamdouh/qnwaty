export type Statement = {
  bind(...values: (string | number | null)[]): Statement;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
};
export type Database = {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
};
export type VideoKind = "video" | "short";
export type VideoInput = {
  id: string;
  title: string;
  channelId: string | null;
  channelTitle: string;
  publishedAt: string;
  duration?: number;
  kind?: VideoKind;
  datePrecision?: "approximate" | "unknown";
};
export type Video = VideoInput & {
  watched: boolean;
  watchLater: boolean;
  addedAt: string;
};
export type Channel = { id: string; title: string; lastFetched: number };
export type NamedList = { id: string; name: string };
export type LibraryState = {
  channels: Channel[];
  videos: Video[];
  groups: NamedList[];
  playlists: NamedList[];
  memberships: { groupId: string; channelId: string }[];
  entries: { playlistId: string; videoId: string; position: number }[];
};
export type ChannelResult = {
  id: string;
  title: string;
  videos: VideoInput[];
  nextPage?: string;
};
export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
