import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("web bundle and Capacitor assets include the app and Readex Pro fonts", async () => {
  for (const path of [
    "desktop/dist/client/index.html",
    "desktop/dist/client/fonts/readex-pro-arabic.woff2",
    "desktop/dist/client/fonts/readex-pro-latin.woff2",
    "android/app/src/main/assets/public/index.html",
    "android/app/src/main/assets/public/fonts/readex-pro-arabic.woff2",
    "android/app/src/main/assets/public/fonts/readex-pro-latin.woff2",
  ])
    await assert.doesNotReject(access(resolve(root, path)), `${path} was not emitted`);
});
