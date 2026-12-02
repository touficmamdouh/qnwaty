import assert from "node:assert/strict";
import test from "node:test";
import { buildTvYouTubeEmbedUrl } from "./tv-youtube.ts";

test("YouTube embed uses the local page origin and resumes at saved progress", () => {
  const url = new URL(
    buildTvYouTubeEmbedUrl("HQ8yCE6lTzA", "ar", 427, "http://192.168.1.46:37209"),
  );

  assert.equal(url.origin, "https://www.youtube-nocookie.com");
  assert.equal(url.pathname, "/embed/HQ8yCE6lTzA");
  assert.equal(url.searchParams.get("enablejsapi"), "1");
  assert.equal(url.searchParams.get("controls"), "1");
  assert.equal(url.searchParams.get("origin"), "http://192.168.1.46:37209");
  assert.equal(url.searchParams.get("start"), "427");
  assert.equal(url.searchParams.get("hl"), "ar");
});

test("new videos start at the beginning without a stale resume timestamp", () => {
  const url = new URL(
    buildTvYouTubeEmbedUrl("BaW_jenozKc", "en", 0, "http://192.168.1.46:37209"),
  );

  assert.equal(url.pathname, "/embed/BaW_jenozKc");
  assert.equal(url.searchParams.has("start"), false);
  assert.equal(url.searchParams.get("hl"), "en");
});
