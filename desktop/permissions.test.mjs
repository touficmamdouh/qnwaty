import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

test("desktop grants video fullscreen only to its own local window and frame", async () => {
  const dir = await mkdtemp(join(tmpdir(), "qanaaty-permissions-"));
  const electron = `
    export let requestHandler, checkHandler, window;
    let loaded;
    export const initialized = new Promise(resolve => loaded = resolve);
    export const app = {setName(){},setPath(){},getPath(){return '/tmp'},requestSingleInstanceLock(){return true},on(){},whenReady:async()=>{},quit(){}};
    export const session = {defaultSession:{
      setPermissionRequestHandler(handler){requestHandler=handler},
      setPermissionCheckHandler(handler){checkHandler=handler},on(){}
    }};
    export const shell = {openExternal(){throw Error('Unexpected external navigation')}};
    export class BrowserWindow {
      constructor(){window=this;this.webContents={getURL:()=> 'http://127.0.0.1:43210/',setWindowOpenHandler(){},on(){}}}
      once(){} async loadURL(){loaded()}
    }
  `;
  try {
    const outfile = join(dir, "main-test.mjs");
    await build({
      stdin: {
        contents: 'import "./main.ts"; export * from "electron";',
        resolveDir: dirname(fileURLToPath(import.meta.url)),
      },
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      plugins: [
        {
          name: "electron-boundary",
          setup(b) {
            b.onResolve({ filter: /^electron$/ }, () => ({
              path: "electron",
              namespace: "fixture",
            }));
            b.onResolve({ filter: /\/server\.ts$|^\.\/server\.ts$/ }, () => ({
              path: "server",
              namespace: "fixture",
            }));
            b.onResolve({ filter: /^node:fs\/promises$/ }, () => ({
              path: "fs",
              namespace: "fixture",
            }));
            b.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
              contents:
                path === "electron"
                  ? electron
                  : path === "fs"
                    ? 'export async function readFile(){return ""}'
                    : 'export async function createDesktopServer(){return {url:"http://127.0.0.1:43210/?key=fixture",close:async()=>{}}}',
            }));
          },
        },
      ],
    });
    const runtime = await import(pathToFileURL(outfile).href);
    await runtime.initialized;
    const local = "http://127.0.0.1:43210/";
    const request = (contents, permission, url, isMainFrame = true) => {
      let result;
      runtime.requestHandler(
        contents,
        permission,
        (value) => {
          result = value;
        },
        { requestingUrl: url, isMainFrame },
      );
      return result;
    };
    assert.equal(
      request(runtime.window.webContents, "fullscreen", local),
      true,
      "The video fullscreen request from the application is denied",
    );
    assert.equal(typeof runtime.checkHandler, "function");
    assert.equal(
      runtime.checkHandler(
        runtime.window.webContents,
        "fullscreen",
        new URL(local).origin,
        { requestingUrl: local, isMainFrame: true },
      ),
      true,
    );
    assert.equal(
      runtime.checkHandler(runtime.window.webContents, "fullscreen", local, {
        requestingUrl: local,
        isMainFrame: true,
      }),
      true,
      "Electron origin URLs with a trailing slash must allow fullscreen",
    );
    for (const permission of [
      "media",
      "geolocation",
      "notifications",
      "display-capture",
      "automatic-fullscreen",
    ]) {
      assert.equal(
        request(runtime.window.webContents, permission, local),
        false,
      );
      assert.equal(
        runtime.checkHandler(
          runtime.window.webContents,
          permission,
          new URL(local).origin,
          { requestingUrl: local, isMainFrame: true },
        ),
        false,
      );
    }
    for (const url of [
      "https://evil.example/",
      "http://127.0.0.1:43211/",
      "file:///tmp/index.html",
      "invalid",
    ]) {
      assert.equal(
        request(runtime.window.webContents, "fullscreen", url),
        false,
      );
      assert.equal(
        runtime.checkHandler(runtime.window.webContents, "fullscreen", url, {
          requestingUrl: url,
          isMainFrame: true,
        }),
        false,
      );
    }
    assert.equal(
      request(runtime.window.webContents, "fullscreen", local, false),
      false,
    );
    assert.equal(request(null, "fullscreen", local), false);
    assert.equal(request({ getURL: () => local }, "fullscreen", local), false);
    assert.equal(
      runtime.checkHandler(null, "fullscreen", local, {
        requestingUrl: local,
        isMainFrame: true,
      }),
      false,
    );
    assert.equal(
      runtime.checkHandler(runtime.window.webContents, "fullscreen", local, {
        requestingUrl: local,
        isMainFrame: false,
      }),
      false,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
