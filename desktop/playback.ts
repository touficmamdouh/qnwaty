import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
export type PlaybackMode = "compatible" | "hardware";
export function defaultPlaybackMode(platform = process.platform): PlaybackMode {
  return platform === "linux" ? "compatible" : "hardware";
}
export function playbackMode(
  value: unknown,
  platform = process.platform,
): PlaybackMode {
  return value === "compatible" || value === "hardware"
    ? value
    : defaultPlaybackMode(platform);
}
export function startupPlaybackMode(
  dataDir: string,
  platform = process.platform,
): PlaybackMode {
  const path = join(dataDir, "library.sqlite");
  if (!existsSync(path)) return defaultPlaybackMode(platform);
  let sql: DatabaseSync | undefined;
  try {
    sql = new DatabaseSync(path, { readOnly: true });
    const row = sql
      .prepare("SELECT value FROM preferences WHERE key='playbackMode'")
      .get() as { value: string } | undefined;
    return playbackMode(row?.value, platform);
  } catch {
    return defaultPlaybackMode(platform);
  } finally {
    sql?.close();
  }
}

export const PLAYBACK_QUALITIES = [0, 360, 480, 720, 1080];
export function isPlaybackQuality(value: unknown): value is number {
  return typeof value === "number" && PLAYBACK_QUALITIES.includes(value);
}
export function savedPlaybackQuality(value: unknown): number {
  const quality =
    typeof value === "string" && value.trim() ? Number(value) : value;
  return isPlaybackQuality(quality) ? quality : 360;
}
