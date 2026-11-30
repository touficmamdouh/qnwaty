import assert from "node:assert/strict";
import { test } from "node:test";
import { canReuseNativePlayer, nativePlayerBounds } from "./native-player.ts";

test("native player bounds stay visible only when fully inside the viewport", () => {
  assert.deepEqual(
    nativePlayerBounds(
      { left: 24, top: 48, right: 424, bottom: 273, width: 400, height: 225 },
      { width: 800, height: 600 },
    ),
    { left: 24, top: 48, width: 400, height: 225, visible: true },
  );
  assert.equal(
    nativePlayerBounds(
      { left: 24, top: 48, right: 424, bottom: 273, width: 400, height: 225 },
      { width: 400, height: 600 },
    ).visible,
    false,
  );
});

test("native player bounds also honor scroll-container clipping", () => {
  assert.equal(
    nativePlayerBounds(
      { left: 24, top: 48, right: 424, bottom: 273, width: 400, height: 225 },
      { width: 800, height: 600 },
      [{ left: 0, top: 60, right: 800, bottom: 600, width: 800, height: 540 }],
    ).visible,
    false,
  );
});

test("native player bounds tolerate fractional CSS pixels at clip edges", () => {
  assert.equal(
    nativePlayerBounds(
      {
        left: 12.727272987365723,
        top: 268.1590881347656,
        right: 380,
        bottom: 474.75,
        width: 367.2727355957031,
        height: 206.59091186523438,
      },
      { width: 393, height: 873 },
      [{ left: 13, top: 196.6136474609375, right: 380, bottom: 762.6136474609375, width: 367, height: 566 }],
    ).visible,
    true,
  );
});

test("native player reconnect requires the same requested quality even when the source height matches", () => {
  const snapshot = {
    id: "dQw4w9WgXcQ", title: "Video", position: 12, duration: 60,
    bufferedPosition: 24, isPlaying: true, playbackState: 3, height: 360,
    quality: 360, speed: 1, offline: false, error: null,
  };

  assert.equal(canReuseNativePlayer(snapshot, {
    videoId: "dQw4w9WgXcQ", quality: 720, sourceHeight: 360, offline: false,
  }), false);
  assert.equal(canReuseNativePlayer(snapshot, {
    videoId: "dQw4w9WgXcQ", quality: 360, sourceHeight: 360, offline: false,
  }), true);
});
