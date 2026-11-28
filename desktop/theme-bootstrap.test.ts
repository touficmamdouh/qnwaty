import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const bootstrap = await readFile(new URL("../public/theme-bootstrap.js", import.meta.url), "utf8");

function start(savedTheme: string | null, systemPrefersDark: boolean) {
  const document = {
    documentElement: {
      dataset: savedTheme ? { theme: savedTheme } : {} as Record<string, string>,
      style: {} as Record<string, string>,
    },
  };
  const context = {
    document,
    matchMedia: () => ({ matches: systemPrefersDark }),
  };
  runInNewContext(bootstrap, context);
  return document.documentElement.dataset.theme;
}

test("early appearance bootstrap uses Dark when no saved choice exists", () => {
  assert.equal(start(null, false), "dark");
});

test("early appearance bootstrap applies saved Light and Dark choices", () => {
  assert.equal(start("light", true), "light");
  assert.equal(start("dark", false), "dark");
});

test("early appearance bootstrap resolves System using the OS preference", () => {
  assert.equal(start("system", false), "light");
  assert.equal(start("system", true), "dark");
});

test("early appearance bootstrap ignores unknown or unavailable saved data", () => {
  assert.equal(start("sepia", false), "dark");
  const document = {
    documentElement: {
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
    },
  };
  runInNewContext(bootstrap, {
    document,
    matchMedia: () => ({ matches: false }),
  });
  assert.equal(document.documentElement.dataset.theme, "dark");
});
