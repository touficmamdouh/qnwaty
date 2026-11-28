import { AppError } from "./types.ts";
import type {
  Database,
  Statement,
  LibraryState,
  VideoInput,
  ChannelResult,
  Video,
} from "./types.ts";
import { CHANNEL_ID, VIDEO_ID } from "./youtube.ts";

function ownerRequired(owner: string) {
  if (!owner) throw new AppError("سجّل الدخول للوصول إلى مكتبتك.", 401);
}
function object(value: unknown): Record<string, any> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new AppError("البيانات غير صالحة.");
  return value;
}
export function text(value: unknown, max = 100): string {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new AppError(`أدخل نصًا من 1 إلى ${max} حرف.`);
  return value.trim();
}
function identifier(value: unknown): string {
  const id = text(value, 80);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new AppError("المعرّف غير صالح.");
  return id;
}
function channelId(value: unknown): string {
  if (typeof value !== "string" || !CHANNEL_ID.test(value))
    throw new AppError("معرّف القناة غير صالح.");
  return value;
}
function videoId(value: unknown): string {
  if (typeof value !== "string" || !VIDEO_ID.test(value))
    throw new AppError("معرّف الفيديو غير صالح.");
  return value;
}
function date(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 40 ||
    !Number.isFinite(Date.parse(value))
  )
    throw new AppError("تاريخ الفيديو غير صالح.");
  return new Date(value).toISOString();
}
function bool(value: unknown): boolean {
  if (typeof value !== "boolean") throw new AppError("القيمة غير صالحة.");
  return value;
}
function checkedVideo(value: unknown): VideoInput {
  const v = object(value);
  if (v.kind !== undefined && !["video", "short"].includes(v.kind))
    throw new AppError("نوع الفيديو غير صالح.");
  if (
    v.datePrecision !== undefined &&
    !["approximate", "unknown"].includes(v.datePrecision)
  )
    throw new AppError("دقة التاريخ غير صالحة.");
  if (
    v.duration !== undefined &&
    v.duration !== null &&
    (!Number.isSafeInteger(v.duration) || v.duration <= 0 || v.duration > 604800)
  )
    throw new AppError("مدة الفيديو غير صالحة.");
  return {
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.datePrecision ? { datePrecision: v.datePrecision } : {}),
    ...(typeof v.duration === "number" ? { duration: v.duration } : {}),
    id: videoId(v.id),
    title: text(v.title, 500),
    channelId: v.channelId === null ? null : channelId(v.channelId),
    channelTitle: text(v.channelTitle, 200),
    publishedAt: date(v.publishedAt),
  };
}

export async function loadLibrary(
  db: Database,
  owner: string,
): Promise<LibraryState> {
  ownerRequired(owner);
  const results = await Promise.all([
    db
      .prepare(
        "SELECT id, title, last_fetched AS lastFetched FROM channels WHERE owner_id = ? ORDER BY title",
      )
      .bind(owner)
      .all(),
    db
      .prepare(
        "SELECT id, title, kind, date_precision AS datePrecision, duration_seconds AS duration, channel_id AS channelId, channel_title AS channelTitle, published_at AS publishedAt, added_at AS addedAt, watched, watch_later AS watchLater FROM videos WHERE owner_id = ? ORDER BY published_at DESC",
      )
      .bind(owner)
      .all(),
    db
      .prepare("SELECT id, name FROM groups WHERE owner_id = ? ORDER BY name")
      .bind(owner)
      .all(),
    db
      .prepare(
        "SELECT id, name FROM playlists WHERE owner_id = ? ORDER BY name",
      )
      .bind(owner)
      .all(),
    db
      .prepare(
        "SELECT group_id AS groupId, channel_id AS channelId FROM memberships WHERE owner_id = ?",
      )
      .bind(owner)
      .all(),
    db
      .prepare(
        "SELECT playlist_id AS playlistId, video_id AS videoId, position FROM entries WHERE owner_id = ? ORDER BY position",
      )
      .bind(owner)
      .all(),
  ]);
  return {
    channels: results[0].results,
    videos: results[1].results.map((v) => ({
      ...Object.fromEntries(
        Object.entries(v).filter(
          ([key, value]) =>
            !["kind", "datePrecision", "duration"].includes(key) || value !== null,
        ),
      ),
      watched: Boolean(v.watched),
      watchLater: Boolean(v.watchLater),
    })),
    groups: results[2].results,
    playlists: results[3].results,
    memberships: results[4].results,
    entries: results[5].results,
  } as LibraryState;
}
function videoStatement(db: Database, owner: string, v: VideoInput): Statement {
  return db
    .prepare(
      `INSERT INTO videos (owner_id,id,title,channel_id,channel_title,published_at,added_at,kind,date_precision,duration_seconds) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,channel_id=COALESCE(excluded.channel_id,videos.channel_id),channel_title=excluded.channel_title,kind=COALESCE(excluded.kind,videos.kind),duration_seconds=COALESCE(excluded.duration_seconds,videos.duration_seconds),published_at=CASE WHEN excluded.date_precision IS NULL OR videos.date_precision IS NOT NULL THEN excluded.published_at ELSE videos.published_at END,date_precision=CASE WHEN excluded.date_precision IS NULL OR videos.date_precision IS NOT NULL THEN excluded.date_precision ELSE videos.date_precision END`,
    )
    .bind(
      owner,
      v.id,
      v.title,
      v.channelId,
      v.channelTitle,
      v.publishedAt,
      new Date().toISOString(),
      v.kind ?? null,
      v.datePrecision ?? null,
      v.duration ?? null,
    );
}
export async function saveChannel(
  db: Database,
  owner: string,
  input: ChannelResult,
) {
  ownerRequired(owner);
  const id = channelId(input.id),
    title = text(input.title, 500);
  const videos = input.videos.map(checkedVideo);
  if (videos.some((v) => v.channelId !== id))
    throw new AppError("بيانات الفيديو لا تتبع القناة.");
  await db.batch([
    db
      .prepare(
        "INSERT INTO channels (owner_id,id,title,last_fetched) VALUES (?,?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET title=excluded.title,last_fetched=excluded.last_fetched",
      )
      .bind(owner, id, title, Date.now()),
    ...videos.map((v) => videoStatement(db, owner, v)),
  ]);
}
export async function saveVideo(
  db: Database,
  owner: string,
  input: VideoInput,
) {
  ownerRequired(owner);
  await videoStatement(db, owner, checkedVideo(input)).run();
}
async function exists(
  db: Database,
  owner: string,
  table: "channels" | "videos" | "groups" | "playlists",
  id: string,
) {
  if (
    !(await db
      .prepare(`SELECT id FROM ${table} WHERE owner_id = ? AND id = ?`)
      .bind(owner, id)
      .first())
  )
    throw new AppError(
      "العنصر غير موجود في مكتبتك. حدّث الصفحة وحاول مرة أخرى.",
      404,
    );
}
function array(value: unknown, max: number): any[] {
  if (!Array.isArray(value) || value.length > max)
    throw new AppError("النسخة غير صالحة أو تتجاوز حجم الاستيراد المسموح.");
  return value;
}
function unique<T extends { id: string }>(items: T[]): T[] {
  if (new Set(items.map((i) => i.id)).size !== items.length)
    throw new AppError("النسخة تحتوي على معرّفات مكررة.");
  return items;
}
export function validateImport(
  input: unknown,
  largeArchive = false,
  channelLimit = 200,
): LibraryState {
  const raw = object(input);
  if (raw.format !== "qanaaty" || raw.version !== 1)
    throw new AppError("اختر نسخة JSON مُصدّرة من قنواتي (الإصدار 1).");
  const channels = unique(
    array(raw.channels, channelLimit).map((v) => {
      const c = object(v);
      return { id: channelId(c.id), title: text(c.title, 500), lastFetched: 0 };
    }),
  );
  const videos: Video[] = unique(
    array(raw.videos, largeArchive ? Infinity : 2000).map((v) => ({
      ...checkedVideo(v),
      watched: bool(v.watched),
      watchLater: bool(v.watchLater),
      addedAt: date(v.addedAt),
    })),
  );
  const lists = (value: unknown) =>
    unique(
      array(value, 100).map((v) => ({
        id: identifier(object(v).id),
        name: text(v.name),
      })),
    );
  const groups = lists(raw.groups),
    playlists = lists(raw.playlists);
  const memberships = array(
    raw.memberships,
    largeArchive ? Infinity : 2000,
  ).map((v) => ({
    groupId: identifier(object(v).groupId),
    channelId: channelId(v.channelId),
  }));
  const entries = array(raw.entries, largeArchive ? Infinity : 5000).map(
    (v) => {
      if (!Number.isSafeInteger(object(v).position) || v.position < 0)
        throw new AppError("ترتيب القائمة غير صالح.");
      return {
        playlistId: identifier(v.playlistId),
        videoId: videoId(v.videoId),
        position: v.position,
      };
    },
  );
  if (
    memberships.some(
      (m) =>
        !channels.some((c) => c.id === m.channelId) ||
        !groups.some((g) => g.id === m.groupId),
    ) ||
    entries.some(
      (e) =>
        !playlists.some((p) => p.id === e.playlistId) ||
        !videos.some((v) => v.id === e.videoId),
    )
  )
    throw new AppError("النسخة تحتوي على روابط لقنوات أو فيديوهات غير موجودة.");
  return { channels, videos, groups, playlists, memberships, entries };
}
function importStatements(
  db: Database,
  owner: string,
  data: LibraryState,
): Statement[] {
  const out: Statement[] = [];
  const rows = (
    table: string,
    columns: string[],
    values: (string | number | null)[][],
    conflict: string,
  ) => {
    for (let i = 0; i < values.length; i += 10) {
      const chunk = values.slice(i, i + 10);
      out.push(
        db
          .prepare(
            `INSERT INTO ${table} (${columns.join(",")}) VALUES ${chunk.map(() => `(${columns.map(() => "?").join(",")})`).join(",")} ${conflict}`,
          )
          .bind(...chunk.flat()),
      );
    }
  };
  rows(
    "channels",
    ["owner_id", "id", "title", "last_fetched"],
    data.channels.map((c) => [owner, c.id, c.title, 0]),
    "ON CONFLICT(owner_id,id) DO NOTHING",
  );
  rows(
    "groups",
    ["owner_id", "id", "name"],
    data.groups.map((g) => [owner, g.id, g.name]),
    "ON CONFLICT(owner_id,id) DO NOTHING",
  );
  rows(
    "playlists",
    ["owner_id", "id", "name"],
    data.playlists.map((p) => [owner, p.id, p.name]),
    "ON CONFLICT(owner_id,id) DO NOTHING",
  );
  rows(
    "videos",
    [
      "owner_id",
      "id",
      "title",
      "channel_id",
      "channel_title",
      "published_at",
      "added_at",
      "watched",
      "watch_later",
      "kind",
      "date_precision",
      "duration_seconds",
    ],
    data.videos.map((v) => [
      owner,
      v.id,
      v.title,
      v.channelId,
      v.channelTitle,
      v.publishedAt,
      v.addedAt,
      +v.watched,
      +v.watchLater,
      v.kind ?? null,
      v.datePrecision ?? null,
      v.duration ?? null,
    ]),
    "ON CONFLICT(owner_id,id) DO UPDATE SET watched=MAX(videos.watched,excluded.watched),watch_later=MAX(videos.watch_later,excluded.watch_later),kind=COALESCE(videos.kind,excluded.kind),duration_seconds=COALESCE(videos.duration_seconds,excluded.duration_seconds)",
  );
  rows(
    "memberships",
    ["owner_id", "group_id", "channel_id"],
    data.memberships.map((m) => [owner, m.groupId, m.channelId]),
    "ON CONFLICT DO NOTHING",
  );
  rows(
    "entries",
    ["owner_id", "playlist_id", "video_id", "position"],
    data.entries.map((e) => [owner, e.playlistId, e.videoId, e.position]),
    "ON CONFLICT DO NOTHING",
  );
  return out;
}
export async function mutateLibrary(
  db: Database,
  owner: string,
  input: unknown,
  channelLimit = 200,
): Promise<void> {
  ownerRequired(owner);
  const command = object(input),
    type = text(command.type, 40);
  if (["group.create", "playlist.create"].includes(type)) {
    const table = type.startsWith("group") ? "groups" : "playlists";
    const count = await db
      .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE owner_id=?`)
      .bind(owner)
      .first<{ count: number }>();
    if (count && count.count >= 100)
      throw new AppError("الحد الأقصى 100 مجموعة و100 قائمة مشاهدة.");
    await db
      .prepare(`INSERT INTO ${table} (owner_id,id,name) VALUES (?,?,?)`)
      .bind(owner, crypto.randomUUID(), text(command.name))
      .run();
  } else if (
    [
      "group.rename",
      "group.delete",
      "playlist.rename",
      "playlist.delete",
    ].includes(type)
  ) {
    const table = type.startsWith("group") ? "groups" : "playlists",
      id = identifier(command.id);
    await exists(db, owner, table, id);
    if (type.endsWith("rename"))
      await db
        .prepare(`UPDATE ${table} SET name=? WHERE owner_id=? AND id=?`)
        .bind(text(command.name), owner, id)
        .run();
    else
      await db.batch([
        db
          .prepare(
            `DELETE FROM ${table === "groups" ? "memberships" : "entries"} WHERE owner_id=? AND ${table === "groups" ? "group_id" : "playlist_id"}=?`,
          )
          .bind(owner, id),
        db
          .prepare(`DELETE FROM ${table} WHERE owner_id=? AND id=?`)
          .bind(owner, id),
      ]);
  } else if (type === "channel.groups") {
    const id = channelId(command.id),
      ids = [...new Set(array(command.groupIds, 100).map(identifier))];
    await exists(db, owner, "channels", id);
    for (const group of ids) await exists(db, owner, "groups", group);
    await db.batch([
      db
        .prepare("DELETE FROM memberships WHERE owner_id=? AND channel_id=?")
        .bind(owner, id),
      ...ids.map((group) =>
        db
          .prepare(
            "INSERT INTO memberships (owner_id,group_id,channel_id) VALUES (?,?,?)",
          )
          .bind(owner, group, id),
      ),
    ]);
  } else if (type === "channel.delete") {
    const id = channelId(command.id);
    await exists(db, owner, "channels", id);
    await db.batch([
      db
        .prepare("DELETE FROM memberships WHERE owner_id=? AND channel_id=?")
        .bind(owner, id),
      db
        .prepare("DELETE FROM channels WHERE owner_id=? AND id=?")
        .bind(owner, id),
    ]);
  } else if (type === "video.flags") {
    const id = videoId(command.id);
    await exists(db, owner, "videos", id);
    const fields: string[] = [],
      values: number[] = [];
    if (command.watched !== undefined) {
      fields.push("watched=?");
      values.push(+bool(command.watched));
    }
    if (command.watchLater !== undefined) {
      fields.push("watch_later=?");
      values.push(+bool(command.watchLater));
    }
    if (!fields.length) throw new AppError("اختر حالة الفيديو.");
    await db
      .prepare(
        `UPDATE videos SET ${fields.join(",")} WHERE owner_id=? AND id=?`,
      )
      .bind(...values, owner, id)
      .run();
  } else if (type === "playlist.entry") {
    const id = identifier(command.playlistId),
      vid = videoId(command.videoId),
      saved = bool(command.saved);
    await exists(db, owner, "playlists", id);
    await exists(db, owner, "videos", vid);
    if (saved)
      await db
        .prepare(
          "INSERT INTO entries (owner_id,playlist_id,video_id,position) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
        )
        .bind(owner, id, vid, Date.now())
        .run();
    else
      await db
        .prepare(
          "DELETE FROM entries WHERE owner_id=? AND playlist_id=? AND video_id=?",
        )
        .bind(owner, id, vid)
        .run();
  } else if (type === "import") {
    const imported = validateImport(command.data, false, channelLimit);
    const current = await loadLibrary(db, owner);
    for (const [existing, incoming, limit] of [
      [current.channels, imported.channels, channelLimit],
      [current.groups, imported.groups, 100],
      [current.playlists, imported.playlists, 100],
    ] as const) {
      if (
        new Set([...existing, ...incoming].map((item) => item.id)).size > limit
      )
        throw new AppError(
          "دمج النسخة يتجاوز حد القنوات أو المجموعات أو القوائم. لم يتم حفظ هذا الجزء.",
        );
    }
    const statements = importStatements(db, owner, imported);
    if (statements.length) await db.batch(statements);
  } else throw new AppError("العملية المطلوبة غير معروفة.");
}
