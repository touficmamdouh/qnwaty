import { app, BrowserWindow, shell, session } from "electron";
import type { WebContents } from "electron";
import { readFile } from "node:fs/promises";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDesktopServer } from "./server.ts";
import { bundledTools } from "./runtime.ts";
import { startupPlaybackMode } from "./playback.ts";
const root = dirname(fileURLToPath(import.meta.url));
app.setName("Qanaaty");
const smokeTest = process.argv.includes("--smoke-test");
if (smokeTest) {
  const appData =
    process.env.QANAATY_TEST_APPDATA ??
    mkdtempSync(join(tmpdir(), "qanaaty-smoke-"));
  mkdirSync(appData, { recursive: true });
  app.setPath("appData", appData);
}
app.setPath("userData", join(app.getPath("appData"), "Qanaaty"));
const activePlaybackMode = process.argv.includes("--disable-gpu")
  ? "compatible"
  : startupPlaybackMode(join(app.getPath("userData"), "library"));
if (activePlaybackMode === "compatible") app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let window: BrowserWindow | null = null,
    service: Awaited<ReturnType<typeof createDesktopServer>> | null = null,
    quitting = false;
  app.on("second-instance", () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      const dataDir = join(app.getPath("userData"), "library");
      service = await createDesktopServer({
        dataDir,
        activePlaybackMode,
        staticDir: join(root, "client"),
        schema: await readFile(join(root, "schema.sql"), "utf8"),
        openFolder: async (kind) => {
          const error = await shell.openPath(
            kind === "downloads" ? join(dataDir, "downloads") : dataDir,
          );
          if (error) throw new Error(error);
        },
        tools: bundledTools(root),
      });
      const origin = new URL(service.url).origin;
      const allowFullscreen = (
        contents: WebContents | null,
        permission: string,
        requestingUrl: string | undefined,
        isMainFrame: boolean,
      ) => {
        if (
          permission !== "fullscreen" ||
          !window ||
          contents !== window.webContents ||
          !requestingUrl
        )
          return false;
        try {
          const requestingOrigin = new URL(requestingUrl).origin;
          return (
            new URL(contents.getURL()).origin === origin &&
            (isMainFrame
              ? requestingOrigin === origin
              : requestingOrigin === "https://www.youtube-nocookie.com")
          );
        } catch {
          return false;
        }
      };
      session.defaultSession.setPermissionRequestHandler(
        (contents, permission, callback, details) =>
          callback(
            allowFullscreen(
              contents,
              permission,
              details.requestingUrl,
              details.isMainFrame,
            ),
          ),
      );
      session.defaultSession.setPermissionCheckHandler(
        (contents, permission, requestingOrigin, details) =>
          allowFullscreen(
            contents,
            permission,
            requestingOrigin,
            details.isMainFrame,
          ) &&
          allowFullscreen(
            contents,
            permission,
            details.requestingUrl,
            details.isMainFrame,
          ),
      );
      session.defaultSession.on("will-download", (_event, item) => {
        item.setSaveDialogOptions({
          defaultPath: join(app.getPath("downloads"), item.getFilename()),
        });
      });
      window = new BrowserWindow({
        width: 1320,
        height: 850,
        minWidth: 720,
        minHeight: 520,
        title: "Qanaaty",
        backgroundColor: "#f5f6f8",
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
        },
      });
      window.webContents.setWindowOpenHandler(({ url }) => {
        try {
          const parsed = new URL(url);
          if (
            parsed.protocol === "https:" &&
            ["www.youtube.com", "youtube.com", "takeout.google.com"].includes(
              parsed.hostname,
            )
          )
            void shell.openExternal(url);
        } catch {}
        return { action: "deny" };
      });
      window.webContents.on("will-navigate", (event, url) => {
        if (new URL(url).origin !== origin) event.preventDefault();
      });
      window.once("ready-to-show", () => window?.show());
      let responseCode = 0;
      if (smokeTest)
        window.webContents.on("did-navigate", (_event, _url, code) => {
          responseCode = code;
        });
      await window.loadURL(service.url);
      if (smokeTest) {
        if (responseCode !== 200)
          throw new Error(`Renderer returned HTTP ${responseCode}`);
        let ready = false;
        for (let attempt = 0; attempt < 100; attempt++) {
          ready = await window.webContents.executeJavaScript(
            'Boolean(document.querySelector("main h1") && document.querySelector("select"))',
          );
          if (ready) break;
          await pause(100);
        }
        if (!ready)
          throw new Error("Renderer did not initialize the library interface");
        if (activePlaybackMode === "compatible") {
          if (app.isHardwareAccelerationEnabled())
            throw new Error(
              "Compatibility mode did not disable hardware acceleration",
            );
          console.log(
            "PASS: compatibility mode runs with hardware acceleration disabled",
          );
        }
        console.log(
          "PASS: packaged Electron window loaded the authenticated local renderer",
        );
        app.quit();
      }
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (service && !quitting) {
      event.preventDefault();
      quitting = true;
      void service.close().finally(() => {
        service = null;
        app.quit();
      });
    }
  });
}
