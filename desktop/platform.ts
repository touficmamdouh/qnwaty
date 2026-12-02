import { Capacitor, registerPlugin } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";
import type { AccessibilityPreferences } from "./accessibility.ts";
import type { ManagementState } from "./management-types.ts";
import type { PlaybackMode } from "./playback.ts";
import type { ThemePreference } from "./theme.ts";
import type { Channel, LibraryState, Video } from "../lib/types.ts";
import type { Download } from "./store.ts";
import type { StorageInfo } from "./storage.ts";

export type LibraryResult = {
  state: LibraryState;
  management: ManagementState;
  apiEnabled: boolean;
  warnings?: string[];
  fileRemovalFailures?: number;
  importedCount?: number;
  skippedCount?: number;
};

export type PlaybackPreferences = {
  language: "ar" | "en";
  playbackMode: PlaybackMode;
  activePlaybackMode: PlaybackMode;
  playbackQuality: number;
  playerBackend: "youtube" | "custom";
  theme: ThemePreference;
} & AccessibilityPreferences;

export type PlaybackProgress = {
  id: string;
  position: number;
  duration: number;
  updatedAt: number;
};
export type LanSharingStatus = {
  enabled: boolean;
  urls: string[];
  pairingCode: string | null;
  pairingRequired: boolean;
};

export type DownloadItem = Download & { video: Video };
export type DownloadResult = { downloads: DownloadItem[] };
export type ResolveInput = { id: string; quality?: number };
export type ResolvedVideo = {
  src: string;
  height: number;
  offline: boolean;
  compatible?: boolean;
  headers?: Record<string, string>;
  expiresAt?: number | null;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  audioSrc?: string;
  audioHeaders?: Record<string, string>;
  audioExt?: string;
  audioVcodec?: string;
  audioAcodec?: string;
  mode?: "progressive" | "dash" | "merged";
};
export type NativePlaybackSnapshot = {
  id: string | null;
  title: string | null;
  position: number;
  duration: number;
  bufferedPosition: number;
  isPlaying: boolean;
  playbackState: number;
  height: number | null;
  quality: number;
  speed: number;
  offline: boolean;
  error: string | null;
};
export type NativePlayerBounds = {
  left: number;
  top: number;
  width: number;
  height: number;
  visible: boolean;
};
export type LibraryCommand = Record<string, unknown>;
export type DownloadCommand = Record<string, unknown>;
export type StorageCommand = Record<string, unknown>;
export type TakeoutCsvResult = {
  cancelled: boolean;
  name?: string;
  text?: string;
  error?: "too-large" | "not-csv" | "invalid-utf8" | "unreadable";
};

export type NativeLibraryPlugin = {
  loadLibrary(): Promise<LibraryResult>;
  mutateLibrary(options: { command: LibraryCommand }): Promise<LibraryResult>;
  getPreferences(): Promise<PlaybackPreferences>;
  patchPreferences(options: {
    patch: Partial<PlaybackPreferences>;
  }): Promise<PlaybackPreferences>;
  getPlaybackProgress(): Promise<{ progress: PlaybackProgress[] }>;
  savePlaybackProgress(options: {
    progress: Omit<PlaybackProgress, "updatedAt">;
  }): Promise<{ ok: boolean }>;
  getDownloads(): Promise<DownloadResult>;
  mutateDownloads(options: { command: DownloadCommand }): Promise<DownloadResult>;
  getStorage(): Promise<StorageInfo>;
  mutateStorage(options: { command: StorageCommand }): Promise<StorageInfo>;
  refreshChannels(options: {
    ids: string[];
    force: boolean;
  }): Promise<LibraryResult>;
  importYouTubePlaylist(options: { input: string }): Promise<LibraryResult>;
  resolveVideo(options: ResolveInput): Promise<ResolvedVideo>;
  startDownload(options: {
    id: string;
    quality: number;
  }): Promise<DownloadResult>;
  cancelDownload(options: { id: string }): Promise<DownloadResult>;
  importPortable(): Promise<{ ok?: boolean; cancelled: boolean }>;
  exportPortable(options: { includeMedia: boolean }): Promise<{ uri?: string; cancelled: boolean }>;
  pickTakeoutCsv(): Promise<TakeoutCsvResult>;
};

export type NativeMediaPlugin = {
  playVideo(options: {
    id: string;
    title: string;
    source: ResolvedVideo;
    quality: number;
    startPosition: number;
    speed: number;
    playWhenReady: boolean;
  }): Promise<{ ok: boolean }>;
  pause(): Promise<{ ok: boolean }>;
  seekTo(options: { position: number }): Promise<{ ok: boolean }>;
  setSpeed(options: { speed: number }): Promise<{ ok: boolean }>;
  setPresentation(options: { mode: "expanded" | "mini" | "hidden" }): Promise<{ ok: boolean }>;
  setPlayerBounds(options: NativePlayerBounds): Promise<{ ok: boolean }>;
  getPlaybackState(): Promise<NativePlaybackSnapshot>;
  attachPlayerView(): Promise<{ attached: boolean }>;
  stop(): Promise<{ ok: boolean }>;
  enterPictureInPicture(): Promise<{ entered: boolean }>;
  supportsPictureInPicture(): Promise<{ supported: boolean }>;
  addListener(
    eventName: "playbackState",
    listener: (snapshot: NativePlaybackSnapshot) => void,
  ): Promise<PluginListenerHandle>;
};

export type PlatformGateway = {
  isAndroid: boolean;
  loadLibrary(): Promise<LibraryResult>;
  mutateLibrary(command: LibraryCommand): Promise<LibraryResult>;
  getPreferences(): Promise<PlaybackPreferences>;
  patchPreferences(patch: Partial<PlaybackPreferences>): Promise<PlaybackPreferences>;
  getLanSharing(): Promise<LanSharingStatus>;
  setLanSharing(
    enabled: boolean,
    pairingRequired?: boolean,
  ): Promise<LanSharingStatus>;
  getPlaybackProgress(): Promise<{ progress: PlaybackProgress[] }>;
  savePlaybackProgress(
    progress: Omit<PlaybackProgress, "updatedAt">,
  ): Promise<{ ok: boolean }>;
  getDownloads(): Promise<DownloadResult>;
  mutateDownloads(command: DownloadCommand): Promise<DownloadResult>;
  getStorage(): Promise<StorageInfo>;
  mutateStorage(command: StorageCommand): Promise<StorageInfo>;
  refreshChannels(ids: string[], force: boolean): Promise<LibraryResult>;
  importYouTubePlaylist(input: string): Promise<LibraryResult>;
  resolveVideo(input: ResolveInput): Promise<ResolvedVideo>;
  startDownload(input: { id: string; quality: number }): Promise<DownloadResult>;
  cancelDownload(id: string): Promise<DownloadResult>;
  importPortable(source: Blob | string): Promise<void>;
  importPortableFromPicker(): Promise<boolean>;
  pickTakeoutCsv(): Promise<Omit<TakeoutCsvResult, "cancelled"> | null>;
  exportPortable(includeMedia: boolean): Promise<Blob | string | null>;
  playNativeVideo(input: Parameters<NativeMediaPlugin["playVideo"]>[0]): Promise<void>;
  pauseNativePlayback(): Promise<void>;
  seekNativePlayback(position: number): Promise<void>;
  setNativePlaybackSpeed(speed: number): Promise<void>;
  setNativePresentation(mode: "expanded" | "mini" | "hidden"): Promise<void>;
  setNativePlayerBounds(bounds: NativePlayerBounds): Promise<void>;
  getNativePlaybackState(): Promise<NativePlaybackSnapshot | null>;
  attachNativePlayerView(): Promise<boolean>;
  stopNativePlayback(): Promise<void>;
  enterNativePictureInPicture(): Promise<boolean>;
  nativePictureInPictureSupported(): Promise<boolean>;
  addNativePlaybackListener(listener: (snapshot: NativePlaybackSnapshot) => void): Promise<() => void>;
};

type GatewayOptions = {
  platform: "desktop" | "android";
  native?: Partial<NativeLibraryPlugin>;
  media?: Partial<NativeMediaPlugin>;
  fetch?: typeof globalThis.fetch;
  getLanguage?: () => string;
};

function errorMessage(value: unknown): string {
  if (value instanceof Error && value.message) return value.message;
  if (typeof value === "string" && value) return value;
  if (value && typeof value === "object" && "message" in value) {
    const message = value.message;
    if (typeof message === "string" && message) return message;
  }
  return "Could not complete the operation.";
}

export function createPlatformGateway(options: GatewayOptions): PlatformGateway {
  const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
  const request = async <T>(path: string, body?: unknown): Promise<T> => {
    const response = await fetcher(path, {
      headers: {
        "X-Language": options.getLanguage?.() ?? "ar",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined
        ? {}
        : { method: "POST", body: JSON.stringify(body) }),
    });
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      data = undefined;
    }
    if (!response.ok) {
      const message =
        data && typeof data === "object" && "error" in data
          ? data.error
          : undefined;
      throw new Error(
        typeof message === "string" && message
          ? message
          : "Could not complete the operation.",
      );
    }
    return data as T;
  };
  const invoke = async <K extends keyof NativeLibraryPlugin>(
    method: K,
    ...args: Parameters<NativeLibraryPlugin[K]>
  ): Promise<Awaited<ReturnType<NativeLibraryPlugin[K]>>> => {
    const implementation = options.native?.[method];
    if (typeof implementation !== "function")
      throw new Error("Android native library service is unavailable.");
    try {
      return await (implementation as (...input: Parameters<NativeLibraryPlugin[K]>) => ReturnType<NativeLibraryPlugin[K]>)(...args);
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  };
  const invokeMedia = async <K extends keyof NativeMediaPlugin>(
    method: K,
    ...args: Parameters<NativeMediaPlugin[K]>
  ): Promise<Awaited<ReturnType<NativeMediaPlugin[K]>>> => {
    const implementation = options.media?.[method];
    if (typeof implementation !== "function")
      throw new Error("Android media service is unavailable.");
    try {
      return await (implementation as (...input: Parameters<NativeMediaPlugin[K]>) => ReturnType<NativeMediaPlugin[K]>)(...args);
    } catch (error) {
      throw new Error(errorMessage(error));
    }
  };
  const call = <T>(method: string, path: string, body?: unknown) =>
    options.platform === "android"
      ? (invoke(method as keyof NativeLibraryPlugin, ...(body === undefined ? [] : [body] as never)) as Promise<T>)
      : request<T>(path, body);

  return {
    isAndroid: options.platform === "android",
    loadLibrary: () => call("loadLibrary", "/api/library"),
    mutateLibrary: (command) => call("mutateLibrary", "/api/library", options.platform === "android" ? { command } : command),
    getPreferences: () => call("getPreferences", "/api/preferences"),
    patchPreferences: (patch) => call("patchPreferences", "/api/preferences", options.platform === "android" ? { patch } : patch),
    getLanSharing: () =>
      options.platform === "android"
        ? Promise.resolve({ enabled: false, urls: [], pairingCode: null, pairingRequired: false })
        : request("/api/lan-sharing"),
    setLanSharing: (enabled, pairingRequired) =>
      options.platform === "android"
        ? Promise.reject(new Error("Local network sharing is available on desktop only."))
        : request("/api/lan-sharing", {
            enabled,
            ...(pairingRequired === undefined ? {} : { pairingRequired }),
          }),
    getPlaybackProgress: () => call("getPlaybackProgress", "/api/playback-progress"),
    savePlaybackProgress: (progress) => call("savePlaybackProgress", "/api/playback-progress", options.platform === "android" ? { progress } : progress),
    getDownloads: () => call("getDownloads", "/api/downloads"),
    mutateDownloads: (command) => call("mutateDownloads", "/api/downloads", options.platform === "android" ? { command } : command),
    getStorage: () => call("getStorage", "/api/storage"),
    mutateStorage: (command) => call("mutateStorage", "/api/storage", options.platform === "android" ? { command } : command),
    refreshChannels: (ids, force) =>
      options.platform === "android"
        ? invoke("refreshChannels", { ids, force })
        : request("/api/library", { type: "refresh", ids, force }),
    importYouTubePlaylist: (input) =>
      options.platform === "android"
        ? invoke("importYouTubePlaylist", { input })
        : request("/api/library", { type: "playlist.import", input }),
    resolveVideo: (input) => call("resolveVideo", "/api/resolve", input),
    startDownload: (input) =>
      options.platform === "android"
        ? invoke("startDownload", input)
        : request("/api/downloads", { action: "add", ...input }),
    cancelDownload: (id) =>
      options.platform === "android"
        ? invoke("cancelDownload", { id })
        : request("/api/downloads", { action: "cancel", id }),
    importPortable: async (source) => {
      if (options.platform === "android") {
        throw new Error("Choose the archive using the Android file picker.");
      }
      const response = await fetcher("/api/portable", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: source,
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: unknown;
        };
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Could not import the library archive.",
        );
      }
    },
    importPortableFromPicker: async () => {
      if (options.platform !== "android") return false;
      return !(await invoke("importPortable")).cancelled;
    },
    pickTakeoutCsv: async () => {
      if (options.platform !== "android") return null;
      const result = await invoke("pickTakeoutCsv");
      if (result.cancelled) return null;
      const { cancelled, ...selected } = result;
      return selected;
    },
    exportPortable: async (includeMedia) => {
      if (options.platform === "android") {
        const result = await invoke("exportPortable", { includeMedia });
        return result.cancelled ? null : result.uri ?? null;
      }
      const response = await fetcher(
        `/api/portable?media=${includeMedia ? "1" : "0"}`,
      );
      if (!response.ok) throw new Error("Could not export the library archive.");
      return response.blob();
    },
    playNativeVideo: async (input) => {
      if (options.platform === "android") await invokeMedia("playVideo", input);
    },
    pauseNativePlayback: async () => {
      if (options.platform === "android") await invokeMedia("pause");
    },
    seekNativePlayback: async (position) => {
      if (options.platform === "android") await invokeMedia("seekTo", { position });
    },
    setNativePlaybackSpeed: async (speed) => {
      if (options.platform === "android") await invokeMedia("setSpeed", { speed });
    },
    setNativePresentation: async (mode) => {
      if (options.platform === "android") await invokeMedia("setPresentation", { mode });
    },
    setNativePlayerBounds: async (bounds) => {
      if (options.platform === "android") await invokeMedia("setPlayerBounds", bounds);
    },
    getNativePlaybackState: async () => {
      if (options.platform !== "android") return null;
      return invokeMedia("getPlaybackState");
    },
    attachNativePlayerView: async () => {
      if (options.platform !== "android") return false;
      return (await invokeMedia("attachPlayerView")).attached;
    },
    stopNativePlayback: async () => {
      if (options.platform === "android") await invokeMedia("stop");
    },
    enterNativePictureInPicture: async () => {
      if (options.platform !== "android") return false;
      return (await invokeMedia("enterPictureInPicture")).entered;
    },
    nativePictureInPictureSupported: async () => {
      if (options.platform !== "android") return false;
      return (await invokeMedia("supportsPictureInPicture")).supported;
    },
    addNativePlaybackListener: async (listener) => {
      if (options.platform !== "android") return () => {};
      const handle = await invokeMedia("addListener", "playbackState", listener);
      return () => void handle.remove();
    },
  };
}

const nativePlugin = registerPlugin<NativeLibraryPlugin>("QanaatyLibrary");
const nativeMediaPlugin = registerPlugin<NativeMediaPlugin>("QanaatyMedia");
export const platformGateway = createPlatformGateway({
  platform: Capacitor.isNativePlatform() ? "android" : "desktop",
  native: nativePlugin,
  media: nativeMediaPlugin,
  getLanguage: () => document.documentElement.lang,
});
