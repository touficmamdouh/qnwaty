import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "./store.ts";
import { loadLibrary, saveChannel } from "../lib/library.ts";
import { exportPortable, importPortable } from "./portable.ts";
const root = dirname(fileURLToPath(import.meta.url)),
  dir = await mkdtemp(join(tmpdir(), "qanaaty-selftest-")),
  schema = await readFile(join(root, "schema.sql"), "utf8");
const a = openStore(join(dir, "a"), schema),
  b = openStore(join(dir, "b"), schema);
try {
  await saveChannel(a.db, "local", {
    id: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
    title: "Self test",
    videos: [],
  });
  const chunks = [];
  for await (const chunk of exportPortable(a, false)) chunks.push(chunk);
  await writeFile(join(dir, "backup"), Buffer.concat(chunks));
  await importPortable(b, join(dir, "backup"));
  assert.equal((await loadLibrary(b.db, "local")).channels.length, 1);
  for (const [tool, args] of [
    ["yt-dlp", ["--version"]],
    ["deno", ["--version"]],
    ["ffmpeg", ["-version"]],
  ] as const) {
    const result = execFileSync(join(root, "tools", tool), [...args], {
      encoding: "utf8",
      timeout: 20_000,
    });
    console.log(result.split("\n")[0]);
  }
  console.log(
    "PASS: packaged SQLite, library persistence, portable transfer and bundled playback tools",
  );
} finally {
  a.close();
  b.close();
  await rm(dir, { recursive: true, force: true });
}
