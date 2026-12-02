import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPlaybackTime,
  seekPlayerTo,
  setPlayerVolume,
} from "./tv-playback-controls.ts";

test("playback time labels are safe for unknown duration and show hours when needed", () => {
  assert.equal(formatPlaybackTime(Number.NaN), "0:00");
  assert.equal(formatPlaybackTime(65.9), "1:05");
  assert.equal(formatPlaybackTime(3661), "1:01:01");
});

test("seek control forwards a clamped position to the YouTube player", () => {
  const calls: Array<[number, boolean]> = [];
  const player = {
    getDuration: () => 80,
    seekTo: (position: number, allowSeekAhead: boolean) => calls.push([position, allowSeekAhead]),
  };

  assert.equal(seekPlayerTo(player, 99), 80);
  assert.equal(seekPlayerTo(player, -4, false), 0);
  assert.deepEqual(calls, [[80, true], [0, false]]);
});

test("volume control clamps to YouTube's 0-100 range", () => {
  const calls: number[] = [];
  const player = { setVolume: (volume: number) => calls.push(volume) };

  assert.equal(setPlayerVolume(player, 120), 100);
  assert.equal(setPlayerVolume(player, -10), 0);
  assert.deepEqual(calls, [100, 0]);
});
