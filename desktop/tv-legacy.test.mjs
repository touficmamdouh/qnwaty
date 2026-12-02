import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { parse } from "acorn";

test("TV page includes a classic-script fallback for browsers without modules", async () => {
  const html = await readFile(new URL("./tv.html", import.meta.url), "utf8");
  assert.match(html, /<script nomodule src="\/tv-legacy-player\.js"><\/script>/);
  assert.match(html, /<script nomodule src="\/tv-legacy\.js"><\/script>/);
  assert.match(html, /id="tv-legacy"/);
});

test("legacy TV script parses as ECMAScript 5", async () => {
  const script = await readFile(new URL("../public/tv-legacy.js", import.meta.url), "utf8");
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
});

test("legacy player embed URL enables YouTube controls, captions and API access", async () => {
  const source = await readFile(new URL("../public/tv-legacy-player.js", import.meta.url), "utf8");
  const context = { window: {} };
  runInNewContext(source, context);

  const url = new URL(context.window.QanaatyLegacyPlayer.buildEmbedUrl("abc123", "http://192.168.1.46:37209", true, "ar", 45));
  assert.equal(url.hostname, "www.youtube.com");
  assert.equal(url.searchParams.get("controls"), "1");
  assert.equal(url.searchParams.get("enablejsapi"), "1");
  assert.equal(url.searchParams.get("cc_load_policy"), "1");
  assert.equal(url.searchParams.get("cc_lang_pref"), "ar");
  assert.equal(url.searchParams.get("hl"), "ar");
  assert.equal(url.searchParams.get("origin"), "http://192.168.1.46:37209");
  assert.equal(url.searchParams.get("start"), "45");
});

test("turning captions off leaves the player controls available without forcing captions on", async () => {
  const source = await readFile(new URL("../public/tv-legacy-player.js", import.meta.url), "utf8");
  const context = { window: {} };
  runInNewContext(source, context);
  const url = new URL(context.window.QanaatyLegacyPlayer.buildEmbedUrl("abc123", "http://localhost:37209", false, "en", 0));

  assert.equal(url.searchParams.get("controls"), "1");
  assert.equal(url.searchParams.get("cc_load_policy"), null);
  assert.equal(url.searchParams.get("cc_lang_pref"), "en");
});

test("YouTube's native controls stay enabled when the iframe API initializes", async () => {
  const source = await readFile(new URL("../public/tv-legacy-player.js", import.meta.url), "utf8");
  const controller = await readFile(new URL("../public/tv-legacy.js", import.meta.url), "utf8");
  const context = { window: {} };
  runInNewContext(source, context);
  const playerVars = context.window.QanaatyLegacyPlayer.buildPlayerVars(false, "ar");

  assert.equal(playerVars.controls, 1);
  assert.equal(playerVars.disablekb, 0);
  assert.equal(playerVars.fs, 1);
  assert.equal(playerVars.cc_load_policy, undefined);
  assert.match(controller, /playerVars:\s*playerTools\.buildPlayerVars\(captionsEnabled,\s*language\)/);
  assert.match(controller, /var captionsEnabled = false;/);
  assert.match(controller, /tabindex="0"/);
  assert.match(controller, /اضغط OK\/Enter فوق الفيديو لإظهار أدوات YouTube/);
});

test("legacy fullscreen gives the player the full viewport and hides surrounding controls", async () => {
  const html = await readFile(new URL("./tv.html", import.meta.url), "utf8");
  const script = await readFile(new URL("../public/tv-legacy.js", import.meta.url), "utf8");

  assert.match(html, /\.legacy-player:fullscreen[^{]*\{[^}]*width:\s*100vw[^}]*height:\s*100vh/s);
  assert.match(html, /\.legacy-player:fullscreen[^{}]*\.legacy-iframe\s*\{[^}]*width:\s*100vw[^}]*height:\s*100vh/s);
  assert.match(html, /\.legacy-player:fullscreen[^{}]*\.legacy-player-controls[^{}]*\{[^}]*display:\s*none/s);
  assert.match(script, /request\.call\(playerElement\)/);
});

test("legacy player paging bounds rendered videos to the requested count", async () => {
  const source = await readFile(new URL("../public/tv-legacy-player.js", import.meta.url), "utf8");
  const context = { window: {} };
  runInNewContext(source, context);
  const videos = Array.from({ length: 400 }, (_, id) => id);

  assert.deepEqual(Array.from(context.window.QanaatyLegacyPlayer.visiblePage(videos, 24)), videos.slice(0, 24));
});

test("legacy fallback exposes playback, seek, volume and caption toggle controls", async () => {
  const script = await readFile(new URL("../public/tv-legacy.js", import.meta.url), "utf8");

  assert.match(script, /id="legacy-play-pause"/);
  assert.match(script, /id="legacy-seek"/);
  assert.match(script, /id="legacy-volume"/);
  assert.match(script, /id="legacy-toggle-captions"/);
  assert.match(script, /aria-pressed=/);
});
