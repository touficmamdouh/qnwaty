import test from "node:test";
import assert from "node:assert/strict";
import { bundledTools, serverDataDir } from "./runtime.ts";

test("Windows tools and data paths support spaces and Arabic without shell quoting", () => {
  assert.deepEqual(
    bundledTools("C:\\Users\\مستخدم\\Qanaaty App\\dist", "win32"),
    {
      ytDlp: "C:\\Users\\مستخدم\\Qanaaty App\\dist\\tools\\yt-dlp.exe",
      deno: "C:\\Users\\مستخدم\\Qanaaty App\\dist\\tools\\deno.exe",
      ffmpeg: "C:\\Users\\مستخدم\\Qanaaty App\\dist\\tools\\ffmpeg.exe",
    },
  );
  assert.equal(
    serverDataDir(
      "win32",
      { APPDATA: "C:\\Users\\مستخدم\\AppData\\Roaming" },
      "unused",
    ),
    "C:\\Users\\مستخدم\\AppData\\Roaming\\Qanaaty\\library",
  );
});

test("Linux retains executable and XDG library paths", () => {
  assert.equal(
    bundledTools("/opt/Qanaaty/dist", "linux").ytDlp,
    "/opt/Qanaaty/dist/tools/yt-dlp",
  );
  assert.equal(
    serverDataDir("linux", { XDG_CONFIG_HOME: "/home/me/config" }, "/home/me"),
    "/home/me/config/Qanaaty/library",
  );
  assert.equal(
    serverDataDir("linux", {}, "/home/me"),
    "/home/me/.config/Qanaaty/library",
  );
});

test("static files stay inside the client directory on Windows and Linux", async () => {
  const { staticFile } = await import("./runtime.ts");
  assert.equal(
    staticFile("C:\\Program Files\\قنواتي\\client", "/", "win32"),
    "C:\\Program Files\\قنواتي\\client\\index.html",
  );
  assert.equal(
    staticFile(
      "C:\\Program Files\\قنواتي\\client",
      "/assets/index.js",
      "win32",
    ),
    "C:\\Program Files\\قنواتي\\client\\assets\\index.js",
  );
  assert.equal(
    staticFile("/opt/qanaaty/client", "/assets/index.js", "linux"),
    "/opt/qanaaty/client/assets/index.js",
  );
  for (const platform of ["win32", "linux"] as const) {
    const root = platform === "win32" ? "C:\\app\\client" : "/app/client";
    for (const path of [
      "/../schema.sql",
      "/..%2fschema.sql",
      "/%5c..%5cschema.sql",
      "/../client-other/secret",
      "/%00",
    ])
      assert.equal(
        staticFile(root, path, platform),
        null,
        `${platform}: ${path}`,
      );
  }
});
