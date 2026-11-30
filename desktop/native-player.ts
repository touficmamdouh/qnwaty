import type { NativePlaybackSnapshot, NativePlayerBounds } from "./platform.ts";

export type PlayerRectangle = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export function canReuseNativePlayer(
  snapshot: NativePlaybackSnapshot | null,
  request: { videoId: string; quality: number; sourceHeight: number; offline: boolean },
): boolean {
  return Boolean(
    snapshot &&
      snapshot.id === request.videoId &&
      snapshot.playbackState !== 1 &&
      snapshot.playbackState !== 4 &&
      !snapshot.error &&
      snapshot.height === request.sourceHeight &&
      snapshot.quality === request.quality &&
      snapshot.offline === request.offline,
  );
}

export function nativePlayerBounds(
  rect: PlayerRectangle,
  viewport: { width: number; height: number },
  clippingRectangles: PlayerRectangle[] = [],
): NativePlayerBounds {
  const roundingTolerance = 1;
  const contained = (clip: Pick<PlayerRectangle, "left" | "top" | "right" | "bottom">) =>
    rect.left >= clip.left - roundingTolerance &&
    rect.top >= clip.top - roundingTolerance &&
    rect.right <= clip.right + roundingTolerance &&
    rect.bottom <= clip.bottom + roundingTolerance;

  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    visible:
      rect.width > 0 &&
      rect.height > 0 &&
      contained({ left: 0, top: 0, right: viewport.width, bottom: viewport.height }) &&
      clippingRectangles.every(contained),
  };
}
