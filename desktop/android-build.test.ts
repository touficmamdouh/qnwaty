import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("desktop Vite config emits a standalone Capacitor-compatible client", async () => {
  const vite = await readFile(new URL("./vite.config.ts", import.meta.url), "utf8");

  assert.match(vite, /outDir:\s*["']dist\/client["']/);
  assert.match(vite, /publicDir:\s*fileURLToPath\(new URL\(["']\.\.\/public["']/);
});

test("Capacitor loads the standalone desktop Vite client bundle", async () => {
  const config = await readFile(new URL("../capacitor.config.ts", import.meta.url), "utf8");

  assert.match(config, /webDir\s*:\s*["']desktop\/dist\/client["']/);
  assert.match(config, /appId\s*:\s*["']com\.touficmamdouh\.qanaaty["']/);
});

test("Android supports API 26 PiP on SDK 36", async () => {
  const variables = await readFile(
    new URL("../android/variables.gradle", import.meta.url),
    "utf8",
  );

  assert.match(variables, /minSdkVersion\s*=\s*26\b/);
  assert.match(variables, /compileSdkVersion\s*=\s*36\b/);
  assert.match(variables, /targetSdkVersion\s*=\s*36\b/);
});

test("Android registers the native Qanaaty Capacitor plugin", async () => {
  const plugin = await readFile(
    new URL("../android/app/src/main/java/app/qanaaty/platform/LibraryPlugin.kt", import.meta.url),
    "utf8",
  );
  const activity = await readFile(
    new URL("../android/app/src/main/java/com/touficmamdouh/qanaaty/MainActivity.java", import.meta.url),
    "utf8",
  );

  assert.match(plugin, /@CapacitorPlugin\(name\s*=\s*"QanaatyLibrary"\)/);
  assert.match(activity, /registerPlugin\(LibraryPlugin\.class\)/);
});

test("Android build scripts are available without changing desktop commands", async () => {
  const packageJson = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );

  assert.equal(typeof packageJson.scripts["android:web"], "string");
  assert.match(packageJson.scripts["android:web"], /vite build --config desktop\/vite\.config\.ts/);
  assert.equal(typeof packageJson.scripts["android:sync"], "string");
  assert.match(packageJson.scripts["android:sync"], /cap sync android/);
  assert.equal(typeof packageJson.scripts["android:assembleDebug"], "string");
  assert.match(packageJson.scripts["android:assembleDebug"], /gradlew assembleDebug/);
  assert.equal(packageJson.scripts["desktop:build"], "node desktop/build.mjs");
});
