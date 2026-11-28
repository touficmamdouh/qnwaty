import test from "node:test";
import assert from "node:assert/strict";
import { ar, en } from "./i18n.ts";
import {
  applyThemePreference,
  resolveTheme,
  subscribeToSystemTheme,
} from "./theme.ts";

test("appearance resolves explicit choices and the operating-system preference", () => {
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("dark", true), "dark");
  assert.equal(resolveTheme("light", false), "light");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("system", true), "dark");
});

test("applying an appearance updates the root scheme", () => {
  const root = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  assert.equal(
    applyThemePreference("system", true, root),
    "dark",
  );
  assert.deepEqual(root.dataset, { theme: "dark" });
  assert.deepEqual(root.style, { colorScheme: "dark" });
});

test("System appearance follows changes and removes its listener", () => {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  const media = {
    addEventListener(_: "change", listener: (event: { matches: boolean }) => void) {
      listeners.add(listener);
    },
    removeEventListener(_: "change", listener: (event: { matches: boolean }) => void) {
      listeners.delete(listener);
    },
  };
  const observed: string[] = [];
  const unsubscribe = subscribeToSystemTheme(media, (theme) => observed.push(theme));
  for (const listener of listeners) listener({ matches: true });
  for (const listener of listeners) listener({ matches: false });
  unsubscribe();
  for (const listener of listeners) listener({ matches: true });
  assert.deepEqual(observed, ["dark", "light"]);
  assert.equal(listeners.size, 0);
});

test("System appearance supports older media-query listener APIs", () => {
  let listener: ((event: { matches: boolean }) => void) | undefined;
  let removed = false;
  const media = {
    addListener(callback: (event: { matches: boolean }) => void) {
      listener = callback;
    },
    removeListener(callback: (event: { matches: boolean }) => void) {
      removed = callback === listener;
      listener = undefined;
    },
  };
  const observed: string[] = [];
  const unsubscribe = subscribeToSystemTheme(media, (theme) => observed.push(theme));
  listener?.({ matches: true });
  unsubscribe();
  assert.deepEqual(observed, ["dark"]);
  assert.equal(removed, true);
});

test("appearance labels keep Arabic and English dictionaries in sync", () => {
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
});
