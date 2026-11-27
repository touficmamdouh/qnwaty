import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
const root = fileURLToPath(new URL(".", import.meta.url));
execFileSync(
  process.execPath,
  [
    join(root, "../node_modules/vite/bin/vite.js"),
    "build",
    "--config",
    join(root, "vite.config.ts"),
  ],
  { stdio: "inherit", cwd: join(root, "..") },
);
await mkdir(join(root, "dist"), { recursive: true });
for (const entry of ["main", "serve", "self-test"]) {
  await build({
    entryPoints: [join(root, `${entry}.ts`)],
    outfile: join(root, `dist/${entry}.mjs`),
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    external: ["electron"],
    logLevel: "info",
  });
}
await copyFile(
  join(root, "../drizzle/0000_same_reaper.sql"),
  join(root, "dist/schema.sql"),
);
