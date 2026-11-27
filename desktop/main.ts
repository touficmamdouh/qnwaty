import { app, BrowserWindow, shell, session } from "electron";
import type { WebContents } from "electron";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createDesktopServer } from "./server.ts";
const root = dirname(fileURLToPath(import.meta.url));
app.setName("Qanaaty");
app.setPath("userData", join(app.getPath("appData"), "Qanaaty"));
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
        staticDir: join(root, "client"),
        schema: await readFile(join(root, "schema.sql"), "utf8"),
        openFolder: async (kind) => {
          const error = await shell.openPath(
            kind === "downloads" ? join(dataDir, "downloads") : dataDir,
          );
          if (error) throw new Error(error);
        },
        tools: {
          ytDlp: join(root, "tools/yt-dlp"),
          deno: join(root, "tools/deno"),
          ffmpeg: join(root, "tools/ffmpeg"),
        },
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
          !isMainFrame ||
          !requestingUrl
        )
          return false;
        try {
          return (
            new URL(requestingUrl).origin === origin &&
            new URL(contents.getURL()).origin === origin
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
      await window.loadURL(service.url);
    })
    .catch((error) => {
      console.error(error);
      app.quit();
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
