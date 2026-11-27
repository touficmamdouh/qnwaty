import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { openStore } from "./store.ts";
import { loadLibrary, saveChannel } from "../lib/library.ts";
import { exportPortable, importPortable } from "./portable.ts";
import { bundledTools } from "./runtime.ts";
const root = dirname(fileURLToPath(import.meta.url)),
  dir = await mkdtemp(join(tmpdir(), "qanaaty-selftest-")),
  schema = await readFile(join(root, "schema.sql"), "utf8");
const a = openStore(join(dir, "a"), schema),
  b = openStore(join(dir, "b"), schema);
try {
  const tools = bundledTools(root);
  await saveChannel(a.db, "local", {
    id: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
    title: "Self test",
    videos: [
      {
        id: "M7lc1UVf-VE",
        title: "اختبار / Media test",
        channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
        channelTitle: "Self test",
        publishedAt: "2026-11-20T00:00:00Z",
      },
    ],
  });
  const filename = "M7lc1UVf-VE-test.mp4";
  execFileSync(
    tools.ffmpeg,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=160x90:d=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      "-shortest",
      join(a.mediaDir, filename),
    ],
    { timeout: 30_000, windowsHide: true },
  );
  const media = await readFile(join(a.mediaDir, filename));
  a.sql
    .prepare(
      "INSERT INTO downloads(id,title,status,progress,filename,bytes,quality,created) VALUES (?,?,'complete',100,?,?,360,?)",
    )
    .run(
      "M7lc1UVf-VE",
      "اختبار / Media test",
      filename,
      media.length,
      Date.now(),
    );
  const chunks = [];
  for await (const chunk of exportPortable(a, true)) chunks.push(chunk);
  await writeFile(join(dir, "backup"), Buffer.concat(chunks));
  await importPortable(b, join(dir, "backup"));
  assert.equal((await loadLibrary(b.db, "local")).channels.length, 1);
  assert.deepEqual(
    await readFile(join(b.mediaDir, b.downloads()[0].filename!)),
    media,
  );
  for (const [tool, args] of [
    [tools.ytDlp, ["--version"]],
    [tools.deno, ["--version"]],
    [tools.ffmpeg, ["-version"]],
  ] as const) {
    const result = execFileSync(tool, [...args], {
      encoding: "utf8",
      timeout: 20_000,
      windowsHide: true,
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
