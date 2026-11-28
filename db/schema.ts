import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  foreignKey,
  index,
} from "drizzle-orm/sqlite-core";

export const channels = sqliteTable(
  "channels",
  {
    ownerId: text("owner_id").notNull(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    lastFetched: integer("last_fetched").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.id] })],
);
export const videos = sqliteTable(
  "videos",
  {
    ownerId: text("owner_id").notNull(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    channelId: text("channel_id"),
    kind: text("kind", { enum: ["video", "short"] }),
    datePrecision: text("date_precision", { enum: ["approximate", "unknown"] }),
    channelTitle: text("channel_title").notNull(),
    publishedAt: text("published_at").notNull(),
    addedAt: text("added_at").notNull(),
    duration: integer("duration_seconds"),
    watched: integer("watched").notNull().default(0),
    watchLater: integer("watch_later").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.id] }),
    index("videos_owner_date").on(t.ownerId, t.publishedAt),
  ],
);
export const groups = sqliteTable(
  "groups",
  {
    ownerId: text("owner_id").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.id] })],
);
export const playlists = sqliteTable(
  "playlists",
  {
    ownerId: text("owner_id").notNull(),
    id: text("id").notNull(),
    name: text("name").notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.id] })],
);
export const memberships = sqliteTable(
  "memberships",
  {
    ownerId: text("owner_id").notNull(),
    groupId: text("group_id").notNull(),
    channelId: text("channel_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.groupId, t.channelId] }),
    foreignKey({
      columns: [t.ownerId, t.groupId],
      foreignColumns: [groups.ownerId, groups.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.ownerId, t.channelId],
      foreignColumns: [channels.ownerId, channels.id],
    }).onDelete("cascade"),
  ],
);
export const entries = sqliteTable(
  "entries",
  {
    ownerId: text("owner_id").notNull(),
    playlistId: text("playlist_id").notNull(),
    videoId: text("video_id").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.playlistId, t.videoId] }),
    foreignKey({
      columns: [t.ownerId, t.playlistId],
      foreignColumns: [playlists.ownerId, playlists.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.ownerId, t.videoId],
      foreignColumns: [videos.ownerId, videos.id],
    }).onDelete("cascade"),
  ],
);
