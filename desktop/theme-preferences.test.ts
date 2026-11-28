import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store.ts";
import {
  injectThemePreference,
  readThemePreference,
  saveThemePreference,
} from "./theme-preferences.ts";

const schema = await readFile(
  new URL("../drizzle/0000_same_reaper.sql", import.meta.url),
  "utf8",
);

test("theme preference defaults dark, persists supported values, and rejects corrupt values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-theme-prefs-"));
  const store = openStore(dir, schema);
  try {
    assert.equal(readThemePreference(store.sql), "dark");

    store.sql
      .prepare(
        "INSERT INTO preferences(key,value) VALUES ('theme','unexpected') ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run();
    assert.equal(readThemePreference(store.sql), "dark");

    assert.equal(saveThemePreference(store.sql, "light"), "light");
    assert.equal(readThemePreference(store.sql), "light");
    assert.equal(saveThemePreference(store.sql, "system"), "system");
    assert.equal(readThemePreference(store.sql), "system");

    assert.throws(() => saveThemePreference(store.sql, "sepia"), /Invalid theme/);
    assert.equal(readThemePreference(store.sql), "system");
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("server HTML embeds the canonical saved appearance before renderer scripts", () => {
  const page = '<html lang="ar" dir="rtl"><head></head><body></body></html>';
  assert.equal(
    injectThemePreference(page, "light"),
    '<html data-theme="light" lang="ar" dir="rtl"><head></head><body></body></html>',
  );
  assert.equal(
    injectThemePreference(page, "system"),
    '<html data-theme="system" lang="ar" dir="rtl"><head></head><body></body></html>',
  );
  assert.equal(
    injectThemePreference(
      '<html lang="ar" dir="rtl" data-theme="dark"><head></head></html>',
      "light",
    ),
    '<html lang="ar" dir="rtl" data-theme="light"><head></head></html>',
  );
});
