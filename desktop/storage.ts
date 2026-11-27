import { readdir, stat } from "node:fs/promises";
import { join, basename } from "node:path";
import type { Store } from "./store.ts";

export type StorageInfo = {
  dataDir: string;
  mediaDir: string;
  completeBytes: number;
  completeCount: number;
  stoppedBytes: number;
  stoppedIds: string[];
  backupCount: number;
  backupBytes: number;
  canOpenFolders: boolean;
};
export async function readStorage(
  store: Store,
  canOpenFolders = false,
): Promise<StorageInfo> {
  const data: StorageInfo = {
    dataDir: store.dataDir,
    mediaDir: store.mediaDir,
    completeBytes: 0,
    completeCount: 0,
    stoppedBytes: 0,
    stoppedIds: [],
    backupCount: 0,
    backupBytes: 0,
    canOpenFolders,
  };
  const files = await readdir(store.mediaDir);
  for (const d of store.downloads()) {
    if (["failed", "cancelled"].includes(d.status)) data.stoppedIds.push(d.id);
    if (!d.filename || basename(d.filename) !== d.filename) continue;
    const prefix = d.filename.replace(/\.mp4$/, "") + ".";
    for (const file of files.filter(
      (f) => f === d.filename || f.startsWith(prefix),
    )) {
      const info = await stat(join(store.mediaDir, file)).catch(() => null);
      if (!info?.isFile()) continue;
      if (d.status === "complete" && file === d.filename) {
        data.completeBytes += info.size;
        data.completeCount++;
      } else if (["failed", "cancelled"].includes(d.status))
        data.stoppedBytes += info.size;
    }
  }
  for (const file of await readdir(join(store.dataDir, "backups")).catch(
    () => [],
  )) {
    const info = await stat(join(store.dataDir, "backups", file)).catch(
      () => null,
    );
    if (info?.isFile()) {
      data.backupCount++;
      data.backupBytes += info.size;
    }
  }
  return data;
}
