import { posix, win32 } from "node:path";
import { homedir } from "node:os";
import type { Tools } from "./media.ts";

export function staticFile(
  root: string,
  pathname: string,
  platform = process.platform,
): string | null {
  const path = platform === "win32" ? win32 : posix;
  const decoded = decodeURIComponent(
    pathname === "/" ? "/index.html" : pathname,
  );
  if (
    !decoded.startsWith("/") ||
    decoded.includes("\\") ||
    decoded.includes("\0")
  )
    return null;
  const candidate = path.resolve(root, "." + decoded);
  const relative = path.relative(path.resolve(root), candidate);
  if (
    !relative ||
    relative === ".." ||
    relative.startsWith(".." + path.sep) ||
    path.isAbsolute(relative)
  )
    return null;
  return candidate;
}

export function bundledTools(root: string, platform = process.platform): Tools {
  const path = platform === "win32" ? win32 : posix;
  const suffix = platform === "win32" ? ".exe" : "";
  return {
    ytDlp: path.join(root, "tools", `yt-dlp${suffix}`),
    deno: path.join(root, "tools", `deno${suffix}`),
    ffmpeg: path.join(root, "tools", `ffmpeg${suffix}`),
  };
}

export function serverDataDir(
  platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
) {
  if (platform === "win32")
    return win32.join(
      env.APPDATA ?? win32.join(home, "AppData", "Roaming"),
      "Qanaaty",
      "library",
    );
  return posix.join(
    env.XDG_CONFIG_HOME ?? posix.join(home, ".config"),
    "Qanaaty",
    "library",
  );
}
