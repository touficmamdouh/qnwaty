import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDesktopServer } from "./server.ts";
import { bundledTools, serverDataDir } from "./runtime.ts";
const root = dirname(fileURLToPath(import.meta.url));
const dataIndex = process.argv.indexOf("--data-dir");
const dataDir = dataIndex >= 0 ? process.argv[dataIndex + 1] : serverDataDir();
const tools = bundledTools(root);
if (process.env.QANAATY_TOOL_DIR) {
  for (const key of Object.keys(tools) as (keyof typeof tools)[])
    tools[key] = join(
      process.env.QANAATY_TOOL_DIR,
      tools[key].split(/[\\/]/).at(-1)!,
    );
}
const service = await createDesktopServer({
  dataDir,
  staticDir: join(root, "client"),
  schema: await readFile(join(root, "schema.sql"), "utf8"),
  tools,
});
console.log(`Qanaaty local: ${service.url}`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    void service.close().finally(() => process.exit());
  });
