import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDesktopServer } from "./server.ts";
const root = dirname(fileURLToPath(import.meta.url));
const dataIndex = process.argv.indexOf("--data-dir");
const dataDir =
  dataIndex >= 0
    ? process.argv[dataIndex + 1]
    : join(
        process.env.XDG_CONFIG_HOME ?? join(process.env.HOME ?? ".", ".config"),
        "Qanaaty",
        "library",
      );
const toolRoot = process.env.QANAATY_TOOL_DIR ?? join(root, "tools");
const service = await createDesktopServer({
  dataDir,
  staticDir: join(root, "client"),
  schema: await readFile(join(root, "schema.sql"), "utf8"),
  tools: {
    ytDlp: join(toolRoot, "yt-dlp"),
    deno: join(toolRoot, "deno"),
    ffmpeg: join(toolRoot, "ffmpeg"),
  },
});
console.log(`Qanaaty local: ${service.url}`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    void service.close().finally(() => process.exit());
  });
