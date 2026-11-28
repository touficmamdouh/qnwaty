import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat, mkdir, rename, rm } from "node:fs/promises";
import { join, basename } from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import { createBackup, prepareImport } from "../lib/backup.ts";
import { loadLibrary, mutateLibrary } from "../lib/library.ts";
import { VIDEO_ID } from "../lib/youtube.ts";
import type { Store } from "./store.ts";
import { managementBackup, validateManagement } from "./management.ts";
import { videoForDownload } from "./download-video.ts";
const MAGIC = Buffer.from("QANAATY4\n");
const LEGACY_MAGIC = Buffer.from("QANAATY3\n");
const MAX_HEADER = 8_000_000;
type Entry = {
  id: string;
  title: string;
  quality: number;
  bytes: number;
  sha256: string;
};
async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
export async function* exportPortable(
  store: Store,
  includeMedia: boolean,
): AsyncGenerator<Buffer> {
  const files: Entry[] = [],
    paths: string[] = [];
  for (const d of includeMedia
    ? store.downloads().filter((d) => d.status === "complete")
    : []) {
    if (!d.filename || basename(d.filename) !== d.filename)
      throw new Error("Invalid media file");
    const path = join(store.mediaDir, d.filename),
      file = await stat(path);
    files.push({
      id: d.id,
      title: d.title,
      quality: d.quality,
      bytes: file.size,
      sha256: await digest(path),
    });
    paths.push(path);
  }
  const raw = await loadLibrary(store.db, "local");
  if (includeMedia)
    for (const job of store
      .downloads()
      .filter((d) => d.status === "complete")) {
      if (!raw.videos.some((v) => v.id === job.id))
        raw.videos.push(videoForDownload(job, raw.videos));
    }
  const metadata = Buffer.from(
    JSON.stringify({
      backup: createBackup(raw),
      management: managementBackup(store),
      playbackProgress: store.sql
        .prepare(
          "SELECT video_id AS id,position,duration,updated_at AS updatedAt FROM playback_progress WHERE owner_id='local'",
        )
        .all(),
      files,
    }),
  );
  if (metadata.length > MAX_HEADER)
    throw new Error("Library metadata is too large for a portable archive");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(metadata.length);
  yield MAGIC;
  yield length;
  yield metadata;
  for (const path of paths)
    for await (const chunk of createReadStream(path)) yield Buffer.from(chunk);
}
export async function importPortable(store: Store, path: string) {
  const input = await open(path, "r"),
    created: string[] = [];
  const stage = join(store.dataDir, `import-${randomUUID()}`);
  await mkdir(stage, { mode: 0o700 });
  try {
    const prefix = Buffer.alloc(MAGIC.length + 4);
    const first = await input.read(prefix, 0, prefix.length, 0);
    if (
      first.bytesRead !== prefix.length ||
      (!prefix.subarray(0, MAGIC.length).equals(MAGIC) &&
        !prefix.subarray(0, MAGIC.length).equals(LEGACY_MAGIC))
    )
      throw new Error("Invalid Qanaaty archive");
    const headerLength = prefix.readUInt32BE(MAGIC.length);
    if (headerLength < 2 || headerLength > MAX_HEADER)
      throw new Error("Invalid archive header");
    const header = Buffer.alloc(headerLength);
    if (
      (await input.read(header, 0, headerLength, prefix.length)).bytesRead !==
      headerLength
    )
      throw new Error("Truncated archive");
    const manifest = JSON.parse(header.toString("utf8")),
      parts = prepareImport(manifest.backup, 10000);
    if (!Array.isArray(manifest.files) || manifest.files.length > 100_000)
      throw new Error("Invalid media manifest");
    const files: Entry[] = manifest.files,
      seen = new Set<string>();
    let position = prefix.length + headerLength;
    const videoIds = new Set(parts.flatMap((p) => p.videos.map((v) => v.id)));
    const playbackProgress = manifest.playbackProgress ?? [];
    if (
      !Array.isArray(playbackProgress) ||
      playbackProgress.length > 100_000
    )
      throw new Error("Invalid playback progress");
    const progressIds = new Set<string>();
    for (const item of playbackProgress) {
      if (
        !item ||
        typeof item !== "object" ||
        typeof item.id !== "string" ||
        !VIDEO_ID.test(item.id) ||
        !videoIds.has(item.id) ||
        progressIds.has(item.id) ||
        !Number.isFinite(item.position) ||
        !Number.isFinite(item.duration) ||
        item.position < 0 ||
        item.duration <= 0 ||
        item.duration > 604800 ||
        item.position > item.duration + 2 ||
        !Number.isSafeInteger(item.updatedAt) ||
        item.updatedAt < 0
      )
        throw new Error("Invalid playback progress");
      progressIds.add(item.id);
    }
    const channelIds = new Set(
      parts.flatMap((p) => p.channels.map((c) => c.id)),
    );
    const lifecycle = validateManagement(
      manifest.management,
      channelIds,
      videoIds,
      new Map(
        parts.flatMap((p) => p.videos.map((v) => [v.id, v.channelId] as const)),
      ),
    );
    const batchIds = new Map<string, string>();
    const remapBatch = (batch: string) => {
      if (!batch) return "";
      if (!batchIds.has(batch)) batchIds.set(batch, randomUUID());
      return batchIds.get(batch)!;
    };
    for (const c of lifecycle.channels) c.batch_id = remapBatch(c.batch_id);
    for (const v of lifecycle.videos) v.batch_id = remapBatch(v.batch_id);
    for (const f of files) {
      if (
        !f ||
        !VIDEO_ID.test(f.id) ||
        seen.has(f.id) ||
        !videoIds.has(f.id) ||
        typeof f.title !== "string" ||
        f.title.length > 500 ||
        ![360, 720, 1080].includes(f.quality) ||
        !Number.isSafeInteger(f.bytes) ||
        f.bytes <= 0 ||
        f.bytes > 100_000_000_000 ||
        !/^[a-f0-9]{64}$/.test(f.sha256)
      )
        throw new Error("Invalid media entry");
      seen.add(f.id);
      position += f.bytes;
      if (!Number.isSafeInteger(position)) throw new Error("Archive too large");
    }
    if (position !== (await input.stat()).size)
      throw new Error("Truncated archive or unexpected trailing data");
    position = prefix.length + headerLength;
    for (const f of files) {
      const hash = createHash("sha256");
      await pipeline(
        createReadStream(path, {
          start: position,
          end: position + f.bytes - 1,
        }),
        new Transform({
          transform(chunk, _, done) {
            hash.update(chunk);
            done(null, chunk);
          },
        }),
        createWriteStream(join(stage, f.id), { flags: "wx", mode: 0o600 }),
      );
      if (hash.digest("hex") !== f.sha256)
        throw new Error("Archive checksum mismatch");
      position += f.bytes;
    }
    const existing = await loadLibrary(store.db, "local");
    const existingVideos = new Set(existing.videos.map((v) => v.id)),
      existingChannels = new Set(existing.channels.map((c) => c.id));
    const localChannelMarks = new Map(
      managementBackup(store).channels.map((c) => [c.id, c]),
    );
    const prepared: { entry: Entry; filename: string }[] = [];
    for (const f of files) {
      const prior = store.downloads().find((d) => d.id === f.id);
      if (prior) continue;
      const filename = `${f.id}-${randomUUID()}.mp4`,
        destination = join(store.mediaDir, filename);
      await rename(join(stage, f.id), destination);
      created.push(destination);
      prepared.push({ entry: f, filename });
    }
    store.sql.exec("BEGIN IMMEDIATE");
    try {
      for (const part of parts)
        await mutateLibrary(
          store.db,
          "local",
          { type: "import", data: part },
          10000,
        );
      for (const c of lifecycle.channels)
        if (!existingChannels.has(c.id)) {
          store.sql
            .prepare(
              "INSERT INTO channel_state(id,status,previous_status,deleted_at,batch_id) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING",
            )
            .run(c.id, c.status, c.previous_status, c.deleted_at, c.batch_id);
        }
      for (const v of lifecycle.videos)
        if (!existingVideos.has(v.id)) {
          store.sql
            .prepare(
              "INSERT INTO video_state(id,deleted_at,batch_id,purged) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
            )
            .run(v.id, v.deleted_at, v.batch_id, v.purged);
        }
      for (const v of parts.flatMap((p) => p.videos)) {
        if (existingVideos.has(v.id) || !v.channelId) continue;
        const local = localChannelMarks.get(v.channelId);
        if (!local || !["trashed", "purged"].includes(local.status)) continue;
        store.sql
          .prepare(
            "INSERT INTO video_state(id,deleted_at,batch_id,purged) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
          )
          .run(
            v.id,
            local.deleted_at,
            local.batch_id,
            local.status === "purged" ? 1 : 0,
          );
        if (local.status === "purged")
          store.sql
            .prepare(
              "DELETE FROM videos WHERE owner_id='local' AND id=? AND id IN (SELECT id FROM video_state WHERE purged=1)",
            )
            .run(v.id);
      }
      for (const { entry: f, filename } of prepared) {
        store.sql
          .prepare(
            "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?,'complete',100,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status='complete',progress=100,filename=excluded.filename,bytes=excluded.bytes,error=''",
          )
          .run(f.id, f.title, filename, f.bytes, f.quality, Date.now());
      }
      for (const progress of playbackProgress) {
        if (
          progress.position < 1 ||
          (progress.position >= progress.duration * 0.95 &&
            progress.duration - progress.position <= 30) ||
          !store.sql
            .prepare("SELECT id FROM videos WHERE owner_id='local' AND id=?")
            .get(progress.id)
        )
          continue;
        store.sql
          .prepare(
            "INSERT INTO playback_progress(owner_id,video_id,position,duration,updated_at) VALUES ('local',?,?,?,?) ON CONFLICT(owner_id,video_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at WHERE excluded.updated_at > playback_progress.updated_at",
          )
          .run(
            progress.id,
            progress.position,
            progress.duration,
            progress.updatedAt,
          );
      }
      store.sql.exec("COMMIT");
    } catch (e) {
      store.sql.exec("ROLLBACK");
      throw e;
    }
  } catch (e) {
    await Promise.all(created.map((p) => rm(p, { force: true })));
    throw e;
  } finally {
    await input.close();
    await rm(stage, { recursive: true, force: true });
  }
}
