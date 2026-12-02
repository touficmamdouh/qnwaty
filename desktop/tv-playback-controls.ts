export type SeekableYouTubePlayer = {
  getDuration(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
};

export type VolumeYouTubePlayer = {
  setVolume(volume: number): void;
};

export function formatPlaybackTime(seconds: number): string {
  const safeSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  if (hours > 0)
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export function seekPlayerTo(
  player: SeekableYouTubePlayer,
  seconds: number,
  allowSeekAhead = true,
): number {
  const duration = player.getDuration();
  const max = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY;
  const target = Number.isFinite(seconds) ? Math.min(max, Math.max(0, seconds)) : 0;
  player.seekTo(target, allowSeekAhead);
  return target;
}

export function setPlayerVolume(player: VolumeYouTubePlayer, volume: number): number {
  const target = Number.isFinite(volume) ? Math.round(Math.min(100, Math.max(0, volume))) : 0;
  player.setVolume(target);
  return target;
}
