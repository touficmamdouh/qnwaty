import type { LibraryState } from "./types.ts";
import { AppError } from "./types.ts";
import { validateImport } from "./library.ts";

type Part = LibraryState & { format: "qanaaty"; version: 1 };
type Backup = {
  format: "qanaaty";
  version: 2;
  exportedAt: string;
  parts: Part[];
};
function partsFor(state: LibraryState): Part[] {
  const context = {
    channels: state.channels,
    groups: state.groups,
    playlists: state.playlists,
  };
  const part = (data: Partial<LibraryState>): Part => ({
    format: "qanaaty",
    version: 1,
    ...context,
    videos: [],
    memberships: [],
    entries: [],
    ...data,
  });
  const parts: Part[] = [];
  for (let i = 0; i < state.memberships.length; i += 1000)
    parts.push(part({ memberships: state.memberships.slice(i, i + 1000) }));
  if (!parts.length) parts.push(part({}));
  const byVideo = new Map<string, LibraryState["entries"]>();
  for (const entry of state.entries) {
    const entries = byVideo.get(entry.videoId) ?? [];
    entries.push(entry);
    byVideo.set(entry.videoId, entries);
  }
  for (let i = 0; i < state.videos.length; i += 100) {
    const videos = state.videos.slice(i, i + 100),
      entries = videos.flatMap((v) => byVideo.get(v.id) ?? []);
    if (!entries.length) parts.push(part({ videos }));
    for (let j = 0; j < entries.length; j += 1000)
      parts.push(part({ videos, entries: entries.slice(j, j + 1000) }));
  }
  return parts;
}
export function createBackup(state: LibraryState): Backup {
  return {
    format: "qanaaty",
    version: 2,
    exportedAt: new Date().toISOString(),
    parts: partsFor(state),
  };
}
export function prepareImport(raw: unknown, channelLimit = 200): Part[] {
  if (!raw || typeof raw !== "object")
    throw new AppError("ملف النسخة غير صالح.");
  const source = raw as Record<string, unknown>;
  if (source.format !== "qanaaty")
    throw new AppError("اختر نسخة مُصدّرة من قنواتي.");
  if (source.version === 1)
    return partsFor(validateImport(raw, true, channelLimit));
  if (
    source.version !== 2 ||
    !Array.isArray(source.parts) ||
    !source.parts.length
  )
    throw new AppError("إصدار النسخة غير مدعوم.");
  return source.parts.map((value) => ({
    format: "qanaaty",
    version: 1,
    ...validateImport(value, false, channelLimit),
  }));
}
