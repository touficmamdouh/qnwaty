import type { LibraryState, Video } from "../lib/types.ts";

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0640]/g, "")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function filterViewerLibrary(
  state: LibraryState,
  query: string,
): Video[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [...state.videos];

  const channels = new Map(state.channels.map((channel) => [channel.id, channel.title]));
  const playlists = new Map(state.playlists.map((playlist) => [playlist.id, playlist.name]));
  const videoPlaylists = new Map<string, string[]>();
  for (const entry of state.entries) {
    const name = playlists.get(entry.playlistId);
    if (!name) continue;
    const names = videoPlaylists.get(entry.videoId) ?? [];
    names.push(name);
    videoPlaylists.set(entry.videoId, names);
  }

  return state.videos.filter((video) => {
    const fields = [
      video.title,
      video.channelTitle,
      ...(video.channelId ? [channels.get(video.channelId) ?? ""] : []),
      ...(videoPlaylists.get(video.id) ?? []),
    ];
    return fields.some((field) =>
      normalizeSearchText(field).includes(normalizedQuery),
    );
  });
}
