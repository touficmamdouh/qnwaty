import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.ts";
import {
  DEFAULT_ACCESSIBILITY_PREFERENCES,
  injectAccessibilityPreferences,
  readAccessibilityPreferences,
  saveAccessibilityPreferences,
} from "./accessibility.ts";

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);

test("accessibility preferences default safely and persist validated values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-accessibility-")),
    store = openStore(dir, schema);
  try {
    assert.deepEqual(
      readAccessibilityPreferences(store.sql),
      DEFAULT_ACCESSIBILITY_PREFERENCES,
    );
    assert.deepEqual(
      saveAccessibilityPreferences(store.sql, {
        textScale: "150",
        highContrast: true,
        reduceMotion: true,
        strongFocus: true,
      }),
      {
        textScale: "150",
        highContrast: true,
        reduceMotion: true,
        strongFocus: true,
      },
    );
    assert.equal(
      readAccessibilityPreferences(store.sql).highContrast,
      true,
    );
    assert.throws(
      () => saveAccessibilityPreferences(store.sql, { textScale: "300" as never }),
      /Invalid accessibility preference/,
    );
    assert.throws(
      () => saveAccessibilityPreferences(store.sql, { reduceMotion: "yes" as never }),
      /Invalid accessibility preference/,
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("saved accessibility values are available before first paint", () => {
  const html = '<html lang="ar" dir="rtl" data-theme="dark"><head></head></html>';
  assert.equal(
    injectAccessibilityPreferences(html, {
      textScale: "200",
      highContrast: true,
      reduceMotion: true,
      strongFocus: false,
    }),
    '<html lang="ar" dir="rtl" data-theme="dark" data-text-scale="200" data-contrast="high" data-reduced-motion="true" data-strong-focus="false"><head></head></html>',
  );
});
