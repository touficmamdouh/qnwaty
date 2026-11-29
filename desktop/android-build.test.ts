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

test("launch splash presents Qanaaty's slogan and LightWeb2 lighthouse credit", async () => {
  const html = await readFile(new URL("./index.html", import.meta.url), "utf8");
  const lighthouse = await readFile(
    new URL("../public/lightweb2-lighthouse.svg", import.meta.url),
    "utf8",
  );

  assert.match(html, /id=["']startup-splash["']/);
  assert.match(html, /مساحة للمشاهدة، بترتيبك أنت\./);
  assert.match(html, /قنواتي أحد مشاريع/);
  assert.match(html, /LightWeb2/);
  assert.match(html, /alt=["']شعار الفنار["']/);
  assert.match(lighthouse, /<svg[\s>]/);
});

test("Android launch uses the Qanaaty app mark and branded native splash", async () => {
  const activity = await readFile(
    new URL("../android/app/src/main/java/com/touficmamdouh/qanaaty/MainActivity.java", import.meta.url),
    "utf8",
  );
  const styles = await readFile(
    new URL("../android/app/src/main/res/values/styles.xml", import.meta.url),
    "utf8",
  );
  const icon = await readFile(
    new URL("../android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml", import.meta.url),
    "utf8",
  );
  const background = await readFile(
    new URL("../android/app/src/main/res/values/ic_launcher_background.xml", import.meta.url),
    "utf8",
  );

  assert.match(activity, /SplashScreen\.installSplashScreen\(this\)/);
  assert.match(styles, /windowSplashScreenAnimatedIcon/);
  assert.match(styles, /windowSplashScreenBackground/);
  assert.match(styles, /postSplashScreenTheme/);
  assert.match(icon, /#E34B55/i);
  assert.match(icon, /#FFFFFF/i);
  assert.match(background, /#1B1E25/i);
});

test("Android APK release version follows the desktop release and is included in GitHub assets", async () => {
  const version = JSON.parse(
    await readFile(new URL("./version.json", import.meta.url), "utf8"),
  ).version;
  const gradle = await readFile(
    new URL("../android/app/build.gradle", import.meta.url),
    "utf8",
  );
  const workflow = await readFile(
    new URL("../.github/workflows/desktop-release.yml", import.meta.url),
    "utf8",
  );

  assert.match(gradle, new RegExp(`versionName\\s+"${version}"`));
  assert.match(workflow, /assembleDebug/);
  assert.match(workflow, /Qanaaty-\$\{APP_VERSION\}-android\.apk/);
  assert.match(workflow, /android-release\/\*/);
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
