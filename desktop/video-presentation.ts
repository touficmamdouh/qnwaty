import type { Video } from "../lib/types.ts";

export type WatchState = "watched" | "in-progress" | "not-started";

export function formatDuration(duration: number | undefined): string | null {
  if (
    typeof duration !== "number" ||
    !Number.isSafeInteger(duration) ||
    duration <= 0
  )
    return null;
  const total = duration,
    hours = Math.floor(total / 3600),
    minutes = Math.floor((total % 3600) / 60),
    seconds = total % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function newlyAddedFirst(videos: Video[]): Video[] {
  return [...videos].sort(
    (a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt),
  );
}

export function watchState(
  watched: boolean,
  progress: { position: number; duration: number } | undefined,
): WatchState {
  if (watched) return "watched";
  if (
    progress &&
    Number.isFinite(progress.position) &&
    Number.isFinite(progress.duration) &&
    progress.position > 0 &&
    progress.position < progress.duration
  )
    return "in-progress";
  return "not-started";
}
