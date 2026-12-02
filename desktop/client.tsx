import React, { useState, useEffect, useRef, useMemo } from "react";
import type { ReactNode, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Play,
  Plus,
  Download,
  Folder,
  Settings,
  Video as VideoIcon,
  Clock,
  Check,
  RefreshCw,
  History,
  Minimize2,
  Maximize2,
  Fullscreen,
  Minimize,
  Menu,
  X,
  Pencil,
  Trash2,
  ListVideo,
  Sparkles,
  CircleCheck,
  CirclePlay,
  Circle,
  Film,
  Smartphone,
  CircleHelp,
} from "lucide-react";
import { dictionary } from "./i18n";
import type { Language, Key } from "./i18n";
import type { LibraryState, Video, Channel } from "../lib/types";
import type { Download as DownloadJob } from "./store";
import type { PlaybackMode } from "./playback";
import type { ThemePreference } from "./theme";
import type { AccessibilityPreferences, TextScale } from "./accessibility";
import {
  applyResolvedTheme,
  applyThemePreference,
  subscribeToSystemTheme,
} from "./theme";
import { createBackup, prepareImport } from "../lib/backup";
import {
  parseSubscriptionsCsv,
  prepareSubscriptionImport,
} from "../lib/subscriptions";
import "../app/fonts.css";
import "./style.css";
import { EMPTY_MANAGEMENT } from "./management-types";
import type { ManagementState } from "./management-types";
import type { StorageInfo } from "./storage";
import { platformGateway } from "./platform";
import type { LanSharingStatus, NativePlaybackSnapshot, ResolvedVideo } from "./platform";
import { canReuseNativePlayer, nativePlayerBounds } from "./native-player";
import { toggleElementFullscreen } from "./fullscreen";
import {
  SelectionToolbar,
  TrashPanel,
  StoragePanel,
  ManagementDetails,
} from "./management-ui";
import type { ManagementAction } from "./management-ui";
import {
  formatDuration,
  newlyAddedFirst,
  watchState,
} from "./video-presentation";
const EMPTY: LibraryState = {
  channels: [],
  videos: [],
  groups: [],
  playlists: [],
  memberships: [],
  entries: [],
};
type View = {
  kind:
    | "all"
    | "new"
    | "channels"
    | "later"
    | "continue"
    | "watched"
    | "downloads"
    | "settings"
    | "trash"
    | "storage"
    | "group"
    | "playlist";
  id?: string;
};
type Modal =
  | ManagementAction
  | { kind: "add"; entity: "channel" | "video" | "group" | "playlist" }
  | { kind: "playlist-import" }
  | { kind: "rename"; entity: "group" | "playlist"; id: string; name: string }
  | { kind: "confirm"; command: Record<string, unknown>; download?: boolean }
  | { kind: "groups"; channel: Channel }
  | { kind: "play"; video: Video };
function App() {
  const [lang, setLang] = useState<Language>(() => {
      try {
        return localStorage.getItem("qanaaty-language") === "en" ? "en" : "ar";
      } catch {
        return "ar";
      }
    }),
    t = dictionary(lang);
  const [state, setState] = useState(EMPTY),
    [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [view, setView] = useState<View>({ kind: "all" }),
    [query, setQuery] = useState(""),
    [channel, setChannel] = useState("all"),
    [order, setOrder] = useState("newest"),
    [contentType, setContentType] = useState("all"),
    [unwatched, setUnwatched] = useState(false),
    [list, setList] = useState(false),
    [menu, setMenu] = useState(false);
  const [management, setManagement] =
      useState<ManagementState>(EMPTY_MANAGEMENT),
    [storage, setStorage] = useState<StorageInfo | null>(null),
    [selection, setSelection] = useState<string[]>([]),
    [removeFiles, setRemoveFiles] = useState(false),
    [channelStatus, setChannelStatus] = useState("all");
  const [jobs, setJobs] = useState<(DownloadJob & { video: Video })[]>([]),
    [modal, setModal] = useState<Modal | null>(null),
    [activeVideo, setActiveVideo] = useState<Video | null>(null),
    [playerMinimized, setPlayerMinimized] = useState(false),
    [playerFullscreen, setPlayerFullscreen] = useState(false),
    [progress, setProgress] = useState<
      Record<string, { position: number; duration: number; updatedAt: number }>
    >({}),
    [input, setInput] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [modalError, setModalError] = useState(""),
    [csv, setCsv] = useState<ReturnType<typeof parseSubscriptionsCsv> | null>(
      null,
    );
  const [playbackPreferences, setPlaybackPreferences] = useState<{
    playbackMode: PlaybackMode;
    activePlaybackMode: PlaybackMode;
    playbackQuality: number;
    playerBackend: "youtube" | "custom";
    theme: ThemePreference;
  } & AccessibilityPreferences | null>(null);
  const [lanSharing, setLanSharing] = useState<LanSharingStatus | null>(null);
  const [lanBusy, setLanBusy] = useState(false),
    [lanStatusLoaded, setLanStatusLoaded] = useState(false),
    [lanLoadError, setLanLoadError] = useState("");
  const [quality, setQuality] = useState(720),
    [network, setNetwork] = useState(navigator.onLine),
    dialog = useRef<HTMLDialogElement>(null),
    playerShell = useRef<HTMLElement | null>(null),
    lock = useRef(false),
    retryAction = useRef<(() => Promise<unknown>) | null>(null),
    fileToken = useRef(0),
    upload = useRef<HTMLInputElement>(null),
    progressRef = useRef(progress),
    progressSaveTimes = useRef<Record<string, number>>({});
  const nativeRestoreAttempted = useRef(false),
    latestLibraryRef = useRef({ videos: state.videos, jobs });
  latestLibraryRef.current = { videos: state.videos, jobs };
  const activeVideoUsesYouTube = Boolean(
    activeVideo &&
    playbackPreferences?.playerBackend !== "custom" &&
    !jobs.some((job) => job.id === activeVideo.id && job.status === "complete"),
  );
  const n = (v: number) => v.toLocaleString(lang === "ar" ? "ar-EG" : "en-US");
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title = t.title;
    try {
      localStorage.setItem("qanaaty-language", lang);
    } catch {}
  }, [lang]);
  useEffect(() => {
    if (!loaded) return;
    const splash = document.getElementById("startup-splash");
    if (!splash) return;
    splash.classList.add("is-hidden");
    const timeout = window.setTimeout(() => splash.remove(), 200);
    return () => window.clearTimeout(timeout);
  }, [loaded]);
  useEffect(() => {
    const preference = playbackPreferences?.theme;
    if (!preference) return;
    const media =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;
    const root = document.documentElement;
    applyThemePreference(preference, media?.matches ?? true, root);
    if (preference === "system" && media)
      return subscribeToSystemTheme(media, (theme) =>
        applyResolvedTheme(theme, root),
      );
  }, [playbackPreferences?.theme]);
  useEffect(() => {
    const syncFullscreen = () =>
      setPlayerFullscreen(document.fullscreenElement === playerShell.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);
  useEffect(() => {
    if (!playbackPreferences) return;
    const root = document.documentElement;
    root.dataset.textScale = playbackPreferences.textScale;
    root.dataset.contrast = playbackPreferences.highContrast ? "high" : "standard";
    root.dataset.reducedMotion = String(playbackPreferences.reduceMotion);
    root.dataset.strongFocus = String(playbackPreferences.strongFocus);
  }, [playbackPreferences]);
  useEffect(() => {
    if (!loaded || view.kind !== "settings" || platformGateway.isAndroid) return;
    let active = true;
    void platformGateway.getLanSharing()
      .then((status) => {
        if (active) {
          setLanSharing(status);
          setLanLoadError("");
          setLanStatusLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setLanLoadError(t.lanStartError);
          setLanStatusLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [loaded, t.lanStartError, view.kind]);
  async function changeLanSharing(
    enabled: boolean,
    pairingRequired = lanSharing?.pairingRequired ?? false,
  ) {
    setLanBusy(true);
    setError("");
    try {
      setLanSharing(
        await platformGateway.setLanSharing(enabled, pairingRequired),
      );
    } catch (reason) {
      setError(
        reason instanceof Error &&
          reason.message.includes("No private local network interface")
          ? t.lanNoNetwork
          : t.lanStartError,
      );
    } finally {
      setLanBusy(false);
    }
  }
  async function copyLanValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t.lanCopied);
    } catch {
      setNotice(t.lanCopyFailed);
    }
  }
  useEffect(() => {
    if (platformGateway.isAndroid && activeVideo && activeVideoUsesYouTube)
      void platformGateway.stopNativePlayback().catch(() => {});
  }, [activeVideo?.id, activeVideoUsesYouTube]);
  useEffect(() => {
    if (!platformGateway.isAndroid || !loaded || !playbackPreferences || nativeRestoreAttempted.current) return;
    nativeRestoreAttempted.current = true;
    void (async () => {
      const snapshot = await platformGateway.getNativePlaybackState();
      if (!snapshot?.id || snapshot.playbackState === 1 || snapshot.playbackState === 4) return;
      const video = latestLibraryRef.current.videos.find((item) => item.id === snapshot.id);
      if (!video) return;
      if (snapshot.offline) {
        const downloads = await platformGateway.getDownloads();
        const currentJobs = downloads.downloads;
        if (!currentJobs.some((job) => job.id === snapshot.id && job.status === "complete")) return;
        setJobs(currentJobs);
      } else if (playbackPreferences.playerBackend !== "custom") {
        return;
      }
      setActiveVideo(video);
    })().catch(() => {});
  }, [loaded, playbackPreferences?.playerBackend]);
  function updateAccessibility(input: Partial<AccessibilityPreferences>) {
    void run(async () =>
      setPlaybackPreferences(await platformGateway.patchPreferences(input)),
    );
  }
  async function savePlaybackProgress(
    id: string,
    position: number,
    duration: number,
    force = false,
  ) {
    if (
      !Number.isFinite(position) ||
      !Number.isFinite(duration) ||
      duration <= 0
    )
      return;
    const durationSeconds = Math.floor(duration);
    if (durationSeconds > 0)
      setState((current) => {
        if (
          !current.videos.some(
            (video) =>
              video.id === id &&
              (video.duration === undefined || video.duration === null),
          )
        )
          return current;
        return {
          ...current,
          videos: current.videos.map((video) =>
            video.id === id &&
            (video.duration === undefined || video.duration === null)
              ? { ...video, duration: durationSeconds }
              : video,
          ),
        };
      });
    const now = Date.now(),
      complete =
        position >= duration * 0.95 && duration - position <= 30,
      previous = progressRef.current[id],
      next = { ...progressRef.current };
    if (complete || position < 1) delete next[id];
    else
      next[id] = {
        position: Math.min(position, duration),
        duration,
        updatedAt: now,
      };
    progressRef.current = next;
    const progressChanged = complete || position < 1
      ? Boolean(previous)
      : !previous || Math.abs(position - previous.position) >= 5;
    if (progressChanged)
      setProgress(next);
    if (!force && now - (progressSaveTimes.current[id] ?? 0) < 5000) return;
    progressSaveTimes.current[id] = now;
    try {
      await platformGateway.savePlaybackProgress({ id, position, duration });
    } catch {}
  }
  async function load() {
    const data = await platformGateway.loadLibrary();
    setState(data.state);
    setManagement(data.management ?? EMPTY_MANAGEMENT);
    setLoaded(true);
  }
  async function run(
    action: () => Promise<unknown>,
    success: string | (() => string) = t.saved,
    close = false,
  ) {
    if (lock.current) return;
    lock.current = true;
    retryAction.current = action;
    setBusy(true);
    setError("");
    setModalError("");
    setNotice("");
    try {
      await action();
      setNotice(typeof success === "function" ? success() : success);
      if (close) setModal(null);
    } catch (e) {
      const text =
        lang === "ar" && e instanceof Error && /[\u0600-\u06ff]/.test(e.message)
          ? e.message
          : t.error;
      setError(text);
      setModalError(text);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function mutate(command: Record<string, unknown>) {
    const data =
      command.type === "refresh" && Array.isArray(command.ids)
        ? await platformGateway.refreshChannels(
            command.ids.filter((id): id is string => typeof id === "string"),
            command.force === true,
          )
        : command.type === "playlist.import" && typeof command.input === "string"
          ? await platformGateway.importYouTubePlaylist(command.input)
          : await platformGateway.mutateLibrary(command);
    setState(data.state);
    setManagement(data.management ?? EMPTY_MANAGEMENT);
    if (data.warnings?.length) setError(t.upstream);
    if (data.fileRemovalFailures) setError(t.fileRemovalFailure);
    setSelection([]);
    return data;
  }
  async function poll() {
    try {
      setJobs((await platformGateway.getDownloads()).downloads);
    } catch {}
  }
  async function exportLibrary(includeMedia: boolean) {
    const output = await platformGateway.exportPortable(includeMedia);
    if (output instanceof Blob) {
      const url = URL.createObjectURL(output),
        link = document.createElement("a");
      link.href = url;
      link.download = "qanaaty-library.qanaaty";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return output !== null;
  }
  async function runExport(includeMedia: boolean) {
    let saved = false;
    await run(
      async () => {
        saved = await exportLibrary(includeMedia);
      },
      () => (saved ? t.exportSuccess : ""),
    );
  }
  useEffect(() => {
    void run(load, "");
    void platformGateway.getPreferences()
      .then((data) => {
        setPlaybackPreferences(data);
        if (data.language === "ar" || data.language === "en")
          setLang(data.language);
      })
      .catch(() => {});
    void platformGateway.getPlaybackProgress()
      .then((data) => {
        const next = Object.fromEntries(
          (data.progress ?? []).map(
            (item: {
              id: string;
              position: number;
              duration: number;
              updatedAt: number;
            }) => [item.id, item],
          ),
        );
        progressRef.current = next;
        setProgress(next);
      })
      .catch(() => {});
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    const online = () => setNetwork(navigator.onLine);
    window.addEventListener("online", online);
    window.addEventListener("offline", online);
    return () => {
      clearInterval(timer);
      fileToken.current++;
      window.removeEventListener("online", online);
      window.removeEventListener("offline", online);
    };
  }, []);
  useEffect(() => {
    if (modal && !dialog.current?.open) dialog.current?.showModal();
    else if (!modal && dialog.current?.open) dialog.current.close();
  }, [modal]);
  function flushPlaybackProgress(id: string) {
    const last = progressRef.current[id];
    if (last)
      void savePlaybackProgress(id, last.position, last.duration, true);
  }
  function open(next: Modal) {
    if (next.kind === "play") {
      if (activeVideo?.id === next.video.id) {
        setPlayerMinimized(false);
        return;
      }
      if (activeVideo) flushPlaybackProgress(activeVideo.id);
      if (activeVideo && platformGateway.isAndroid)
        void platformGateway.stopNativePlayback().catch(() => {});
      setActiveVideo(next.video);
      setPlayerMinimized(false);
      return;
    }
    setInput(next.kind === "rename" ? next.name : "");
    setModalError("");
    setSelected(
      next.kind === "groups"
        ? state.memberships
            .filter((m) => m.channelId === next.channel.id)
            .map((m) => m.groupId)
        : [],
    );
    setRemoveFiles(false);
    setModal(next);
  }
  function closePlayer() {
    if (activeVideo) flushPlaybackProgress(activeVideo.id);
    if (platformGateway.isAndroid) void platformGateway.stopNativePlayback().catch(() => {});
    setActiveVideo(null);
    setPlayerMinimized(false);
  }
  async function togglePlayerFullscreen() {
    const player = playerShell.current;
    if (!player) return;
    try {
      if (!(await toggleElementFullscreen(player, document)))
        setError(t.fullscreenUnavailable);
    } catch {
      setError(t.fullscreenUnavailable);
    }
  }
  function navigate(next: View) {
    setView(next);
    setSelection([]);
    setChannelStatus("all");
    if (next.kind === "storage") void run(loadStorage, "");
    setQuery("");
    setChannel("all");
    setUnwatched(false);
    setContentType("all");
    setMenu(false);
    setCsv(null);
  }
  async function refresh() {
    await run(async () => {
      const followed = state.channels.filter(
        (c) => management.channels[c.id] === "followed",
      );
      for (let i = 0; i < followed.length; i += 3)
        await mutate({
          type: "refresh",
          ids: followed.slice(i, i + 3).map((c) => c.id),
          force: true,
        });
    });
  }
  async function download(video: Video) {
    await platformGateway.startDownload({ id: video.id, quality });
    await poll();
    setNotice(t.finishDownload);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!modal) return;
    let importedCount: number | undefined;
    let skippedCount: number | undefined;
    await run(
      async () => {
        if (modal.kind === "playlist-import") {
          const result = await mutate({ type: "playlist.import", input });
          importedCount = result.importedCount;
          skippedCount = result.skippedCount;
        } else if (modal.kind === "add")
          await mutate(
            modal.entity === "channel" || modal.entity === "video"
              ? { type: `${modal.entity}.add`, input }
              : { type: `${modal.entity}.create`, name: input },
          );
        else if (modal.kind === "rename")
          await mutate({
            type: `${modal.entity}.rename`,
            id: modal.id,
            name: input,
          });
        else if (modal.kind === "groups")
          await mutate({
            type: "channel.groups",
            id: modal.channel.id,
            groupIds: selected,
          });
        else if (modal.kind === "management") {
          if (modal.action === "clean") {
            setStorage(
              await platformGateway.mutateStorage({
                action: "clean-stopped",
                ids: modal.ids,
              }),
            );
          } else
            await mutate({
              type:
                modal.action === "trash"
                  ? `${modal.entity}.trash`
                  : "trash.purge",
              kind: modal.entity,
              id: modal.ids[0],
              ids: modal.ids,
              removeFiles,
            });
          await poll();
        } else if (modal.kind === "confirm") {
          if (modal.download) {
            await platformGateway.mutateDownloads(modal.command);
            await poll();
          } else {
            await mutate(modal.command);
            if (
              modal.command.type === "group.delete" ||
              modal.command.type === "playlist.delete"
            )
              navigate({ kind: "all" });
          }
        }
      },
      () =>
        importedCount === undefined || skippedCount === undefined
          ? t.saved
          : t.playlistImportResult
              .replace("{count}", String(importedCount))
              .replace("{skipped}", String(skippedCount)),
      true,
    );
  }
  async function importFile(file?: File) {
    const token = ++fileToken.current;
    setCsv(null);
    setError("");
    if (!file) return;
    await run(
      async () => {
        if (file.name.toLowerCase().endsWith(".csv")) {
          if (file.size > 5_000_000) throw new Error(t.csvError);
          const parsed = parseSubscriptionsCsv(await file.text());
          if (token === fileToken.current) setCsv(parsed);
          return;
        }
        if (file.name.toLowerCase().endsWith(".qanaaty")) {
          if (file.size > 100_000_000_000) throw new Error(t.fileLimit);
          await platformGateway.importPortable(file);
          await load();
          await poll();
        } else if (file.name.toLowerCase().endsWith(".json")) {
          if (file.size > 100_000_000) throw new Error(t.fileLimit);
          const parts = prepareImport(JSON.parse(await file.text()));
          for (const part of parts)
            await mutate({ type: "import", data: part });
        } else throw new Error(t.importHelp);
      },
      file.name.toLowerCase().endsWith(".csv") ? "" : t.importSuccess,
    );
    if (upload.current) upload.current.value = "";
  }
  async function importArchiveFromPicker() {
    let imported = false;
    await run(
      async () => {
        imported = await platformGateway.importPortableFromPicker();
        if (imported) {
          await load();
          await poll();
        }
      },
      () => (imported ? t.importSuccess : ""),
    );
  }
  async function importTakeoutCsvFromPicker() {
    const token = ++fileToken.current;
    await run(async () => {
      const picked = await platformGateway.pickTakeoutCsv();
      if (!picked) return;
      setCsv(null);
      if (picked.error) {
        setError(picked.error === "unreadable" ? t.csvReadError : t.csvError);
        return;
      }
      if (typeof picked.text !== "string") {
        setError(t.csvReadError);
        return;
      }
      try {
        const parsed = parseSubscriptionsCsv(picked.text);
        if (token === fileToken.current) setCsv(parsed);
      } catch (error) {
        setError(lang === "en" ? t.csvError : (error as Error).message);
      }
    }, "");
  }
  const csvPlan = useMemo(() => {
    if (!csv) return null;
    try {
      return {
        plan: prepareSubscriptionImport(csv.channels, state.channels),
        error: "",
      };
    } catch (e) {
      return {
        plan: null,
        error: lang === "en" ? t.csvError : (e as Error).message,
      };
    }
  }, [csv, state.channels, lang]);
  const title =
    view.kind === "group"
      ? state.groups.find((g) => g.id === view.id)?.name
      : view.kind === "playlist"
        ? state.playlists.find((p) => p.id === view.id)?.name
        : view.kind === "continue"
          ? t.continueWatching
          : view.kind === "new"
            ? t.newVideos
            : t[view.kind];
  const videos = useMemo(() => {
    let items = state.videos.filter(
      (v) =>
        (view.kind !== "later" || v.watchLater) &&
        (view.kind !== "continue" || Boolean(progress[v.id])) &&
        (view.kind !== "watched" || v.watched) &&
        (!unwatched || !v.watched) &&
        (contentType === "all" || (v.kind ?? "unknown") === contentType) &&
        (channel === "all" ||
          (channel === "unfollowed"
            ? !v.channelId || management.channels[v.channelId] !== "followed"
            : v.channelId === channel)),
    );
    if (view.kind === "group") {
      const ids = new Set(
        state.memberships
          .filter((m) => m.groupId === view.id)
          .map((m) => m.channelId),
      );
      items = items.filter((v) => v.channelId && ids.has(v.channelId));
    }
    if (view.kind === "playlist") {
      const entries = state.entries.filter((e) => e.playlistId === view.id);
      items = items.filter((v) => entries.some((e) => e.videoId === v.id));
    }
    items = items.filter((v) =>
      `${v.title} ${v.channelTitle}`
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
    );
    if (view.kind === "new") return newlyAddedFirst(items);
    return items.sort((a, b) =>
      view.kind === "continue"
        ? (progress[b.id]?.updatedAt ?? 0) -
          (progress[a.id]?.updatedAt ?? 0)
        : order === "title"
        ? a.title.localeCompare(b.title, lang)
        : view.kind === "playlist"
          ? (state.entries.find(
              (e) => e.videoId === a.id && e.playlistId === view.id,
            )?.position ?? 0) -
            (state.entries.find(
              (e) => e.videoId === b.id && e.playlistId === view.id,
            )?.position ?? 0)
          : (order === "oldest" ? 1 : -1) *
            a.publishedAt.localeCompare(b.publishedAt),
    );
  }, [
    state,
    view,
    query,
    channel,
    order,
    unwatched,
    lang,
    management,
    contentType,
    progress,
  ]);
  useEffect(() => {
    setSelection([]);
  }, [query, channel, unwatched, order, contentType]);
  async function loadStorage() {
    setStorage(await platformGateway.getStorage());
  }
  const affectedIds =
    modal?.kind !== "management"
      ? []
      : modal.entity === "video"
        ? modal.ids
        : modal.action === "trash"
          ? state.videos
              .filter((v) => v.channelId && modal.ids.includes(v.channelId))
              .map((v) => v.id)
          : management.trash.channels
              .filter((c) => modal.ids.includes(c.id))
              .flatMap((c) => c.videoIds);
  const affectedJobs = jobs.filter((j) => affectedIds.includes(j.id));
  async function move(video: Video, direction: number) {
    const index = videos.findIndex((v) => v.id === video.id),
      target = videos[index + direction];
    if (!target) return;
    await run(() =>
      mutate({
        type: "playlist.swap",
        playlistId: view.id,
        firstId: video.id,
        secondId: target.id,
      }),
    );
  }
  const navItems: [View["kind"], ReactNode, Key][] = [
    ["all", <VideoIcon />, "all"],
    ["new", <Sparkles />, "newVideos"],
    ["channels", <Folder />, "channels"],
    ["later", <Clock />, "later"],
    ["continue", <History />, "continueWatching"],
    ["watched", <Check />, "watched"],
    ["downloads", <Download />, "downloads"],
    ["trash", <Trash2 />, "trash"],
    ["storage", <Folder />, "storage"],
  ];
  const addList = (entity: "group" | "playlist") =>
    open({ kind: "add", entity });
  return (
    <div className="desktop-app">
      <a className="skip" href="#content">
        {t.skip}
      </a>
      <aside className={menu ? "sidebar expanded" : "sidebar"}>
        <div className="brand">
          <strong>
            {t.brand}
            <span>.</span>
          </strong>
          <p>{t.tagline}</p>
        </div>
        <nav aria-label={t.menu}>
          {navItems.map(([kind, icon, key]) => (
            <button
              key={kind}
              className={view.kind === kind ? "active" : ""}
              onClick={() => navigate({ kind })}
            >
              {icon}
              <span>{t[key]}</span>
              {kind === "downloads" && <small>{n(jobs.length)}</small>}
              {kind === "continue" && (
                <small>{n(Object.keys(progress).length)}</small>
              )}
            </button>
          ))}
        </nav>
        {(["group", "playlist"] as const).map((entity) => (
          <section key={entity} className="side-section">
            <div className="side-heading">
              <h2>{entity === "group" ? t.groups : t.playlists}</h2>
              <button
                aria-label={
                  entity === "group" ? t.createGroup : t.createPlaylist
                }
                disabled={busy}
                onClick={() => addList(entity)}
              >
                <Plus />
              </button>
            </div>
            <nav aria-label={entity === "group" ? t.groups : t.playlists}>
              {(entity === "group" ? state.groups : state.playlists).map(
                (item) => (
                  <div key={item.id} className="side-item">
                    <button
                      className={
                        view.kind === entity && view.id === item.id
                          ? "active"
                          : ""
                      }
                      onClick={() => navigate({ kind: entity, id: item.id })}
                    >
                      {entity === "group" ? <Folder /> : <ListVideo />}
                      <span dir="auto">{item.name}</span>
                    </button>
                    <button
                      className="mini"
                      aria-label={`${t.rename}: ${item.name}`}
                      onClick={() =>
                        open({
                          kind: "rename",
                          entity,
                          id: item.id,
                          name: item.name,
                        })
                      }
                    >
                      <Pencil />
                    </button>
                    <button
                      className="mini"
                      aria-label={`${t.remove}: ${item.name}`}
                      onClick={() =>
                        open({
                          kind: "confirm",
                          command: { type: `${entity}.delete`, id: item.id },
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ),
              )}
            </nav>
          </section>
        ))}
        <button
          className={
            view.kind === "settings" ? "settings-link active" : "settings-link"
          }
          onClick={() => navigate({ kind: "settings" })}
        >
          <Settings />
          {t.settings}
        </button>
        <p className="version">{t.version}</p>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <button
            className="mobile-menu"
            aria-label={t.menu}
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <Menu />
          </button>
          <span>{t.tagline}</span>
          <label className="locale">
            <span>{t.language}</span>
            <select
              aria-label={t.language}
              value={lang}
              onChange={(e) => {
                setLang(e.target.value as Language);
                void platformGateway.patchPreferences({
                  language: e.target.value as Language,
                }).catch(() => setError(t.error));
                setError("");
                setNotice("");
              }}
            >
              <option value="ar">العربية</option>
              <option value="en">English</option>
            </select>
          </label>
        </header>
        <main>
          <div className="page-heading">
            <div>
              <p className="eyebrow">{t.about}</p>
              <h1 id="content" tabIndex={-1} dir="auto">
                {title}
              </h1>
            </div>
            <div className="actions">
              <button
                disabled={busy}
                onClick={() => open({ kind: "add", entity: "video" })}
              >
                {t.addVideo}
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => open({ kind: "add", entity: "channel" })}
              >
                <Plus />
                {t.addChannel}
              </button>
            </div>
          </div>
          {!network && <p className="banner">{t.noNetwork}</p>}
          <div role="status">
            {notice && <p className="banner">{notice}</p>}
          </div>
          <div role="alert">
            {error && (
              <p className="banner error">
                {error}
                <button
                  onClick={() => void run(retryAction.current ?? load, "")}
                >
                  {t.retry}
                </button>
              </p>
            )}
          </div>
          {busy && (
            <p className="busy">
              <progress aria-label={t.working} />
              {t.working}
            </p>
          )}
          {view.kind === "settings" ? (
            <div className="settings-page">
              <section>
                <h2>{t.appearance}</h2>
                {playbackPreferences && (
                  <>
                    <label htmlFor="appearance-theme">{t.theme}</label>
                    <select
                      id="appearance-theme"
                      value={playbackPreferences.theme}
                      disabled={busy}
                      onChange={(e) => {
                        const theme = e.target.value as ThemePreference;
                        void run(async () =>
                          setPlaybackPreferences(
                            await platformGateway.patchPreferences({ theme }),
                          ),
                        );
                      }}
                    >
                      <option value="dark">{t.themeDark}</option>
                      <option value="light">{t.themeLight}</option>
                      <option value="system">{t.themeSystem}</option>
                    </select>
                    <p>{t.themeHelp}</p>
                  </>
                )}
              </section>
              <section>
                <h2>{t.accessibilitySettings}</h2>
                <p>{t.accessibilityIntro}</p>
                {playbackPreferences && (
                  <>
                    <label htmlFor="accessibility-text-scale">
                      {t.textScale}
                    </label>
                    <select
                      id="accessibility-text-scale"
                      value={playbackPreferences.textScale}
                      disabled={busy}
                      onChange={(e) =>
                        updateAccessibility({
                          textScale: e.target.value as TextScale,
                        })
                      }
                    >
                      <option value="100">{t.textScale100}</option>
                      <option value="125">{t.textScale125}</option>
                      <option value="150">{t.textScale150}</option>
                      <option value="200">{t.textScale200}</option>
                    </select>
                    <p>{t.textScaleHelp}</p>
                    <label
                      className="setting-toggle"
                      htmlFor="accessibility-high-contrast"
                    >
                      <input
                        id="accessibility-high-contrast"
                        type="checkbox"
                        checked={playbackPreferences.highContrast}
                        disabled={busy}
                        onChange={(e) =>
                          updateAccessibility({
                            highContrast: e.target.checked,
                          })
                        }
                      />
                      <span>{t.highContrast}</span>
                    </label>
                    <p>{t.highContrastHelp}</p>
                    <label
                      className="setting-toggle"
                      htmlFor="accessibility-reduce-motion"
                    >
                      <input
                        id="accessibility-reduce-motion"
                        type="checkbox"
                        checked={playbackPreferences.reduceMotion}
                        disabled={busy}
                        onChange={(e) =>
                          updateAccessibility({
                            reduceMotion: e.target.checked,
                          })
                        }
                      />
                      <span>{t.reduceMotion}</span>
                    </label>
                    <p>{t.reduceMotionHelp}</p>
                    <label
                      className="setting-toggle"
                      htmlFor="accessibility-strong-focus"
                    >
                      <input
                        id="accessibility-strong-focus"
                        type="checkbox"
                        checked={playbackPreferences.strongFocus}
                        disabled={busy}
                        onChange={(e) =>
                          updateAccessibility({
                            strongFocus: e.target.checked,
                          })
                        }
                      />
                      <span>{t.strongFocus}</span>
                    </label>
                    <p>{t.strongFocusHelp}</p>
                  </>
                )}
              </section>
              <section>
                <h2>{t.storage}</h2>
                <p>{t.localNote}</p>
                <p>{t.limit}</p>
              </section>
              <section>
                <h2>{t.playerSettings}</h2>
                {playbackPreferences && (
                  <>
                    <label htmlFor="player-backend">{t.defaultPlayer}</label>
                    <select
                      id="player-backend"
                      value={playbackPreferences.playerBackend}
                      disabled={busy}
                      aria-describedby="player-backend-help"
                      onChange={(e) => {
                        const playerBackend = e.target.value;
                        void run(async () =>
                          setPlaybackPreferences(
                            await platformGateway.patchPreferences({ playerBackend: playerBackend as "youtube" | "custom" }),
                          ),
                        );
                      }}
                    >
                      <option value="youtube">{t.youtubePlayer}</option>
                      <option value="custom">{t.customPlayer}</option>
                    </select>
                    <p id="player-backend-help">{t.playerBackendHelp}</p>
                    <p>{t.compatibilityHelp}</p>
                    <label htmlFor="playback-mode">{t.playbackMode}</label>
                    <select
                      id="playback-mode"
                      value={playbackPreferences.playbackMode}
                      disabled={busy}
                      onChange={(e) => {
                        const mode = e.target.value as PlaybackMode;
                        void run(async () =>
                          setPlaybackPreferences(
                            await platformGateway.patchPreferences({
                              playbackMode: mode,
                            }),
                          ),
                        );
                      }}
                    >
                      <option value="compatible">{t.compatibleMode}</option>
                      <option value="hardware">{t.hardwareMode}</option>
                    </select>
                    <label htmlFor="default-playback-quality">
                      {t.defaultPlaybackQuality}
                    </label>
                    <select
                      id="default-playback-quality"
                      value={playbackPreferences.playbackQuality}
                      disabled={busy}
                      onChange={(e) => {
                        const quality = Number(e.target.value);
                        void run(async () =>
                          setPlaybackPreferences(
                            await platformGateway.patchPreferences({
                              playbackQuality: quality,
                            }),
                          ),
                        );
                      }}
                    >
                      {[0, 360, 480, 720, 1080].map((q) => (
                        <option key={q} value={q}>
                          {q ? `${q}p` : t.autoQuality}
                        </option>
                      ))}
                    </select>
                    <p>{t.playbackQualityHelp}</p>
                    <p>{t.playbackRestartHelp}</p>
                    {playbackPreferences.playbackMode !==
                      playbackPreferences.activePlaybackMode && (
                      <p className="banner" role="status">
                        {t.playbackRestartRequired}
                      </p>
                    )}
                  </>
                )}
              </section>
              {!platformGateway.isAndroid && (
                <section>
                  <h2>{t.lanSharing}</h2>
                  <p>{t.lanSharingHelp}</p>
                  <p>{t.lanTrustedNotice}</p>
                  {lanStatusLoaded && lanSharing ? (
                    <>
                      <label
                        className="setting-toggle lan-pairing-toggle"
                        htmlFor="lan-require-pairing"
                      >
                        <input
                          id="lan-require-pairing"
                          type="checkbox"
                          checked={lanSharing.pairingRequired}
                          disabled={lanBusy}
                          onChange={(event) =>
                            void changeLanSharing(
                              lanSharing.enabled,
                              event.currentTarget.checked,
                            )
                          }
                        />
                        <span>{t.lanPairingRequired}</span>
                      </label>
                      <p>{t.lanPairingSettingHelp}</p>
                      <button
                        className="button"
                        type="button"
                        disabled={lanBusy}
                        aria-pressed={lanSharing.enabled}
                        onClick={() =>
                          void changeLanSharing(!lanSharing.enabled)
                        }
                      >
                        {lanBusy
                          ? t.working
                          : lanSharing.enabled
                            ? t.lanDisable
                            : t.lanEnable}
                      </button>
                      {lanSharing.enabled && (
                        <div className="lan-sharing-details" aria-live="polite">
                          <h3>{t.lanAddress}</h3>
                          <ul>
                            {lanSharing.urls.map((url) => (
                              <li key={url}>
                                <a href={url} target="_blank" rel="noreferrer">
                                  <code dir="ltr">{url}</code>
                                </a>
                                <button
                                  className="button"
                                  type="button"
                                  aria-label={`${t.lanCopyAddress}: ${url}`}
                                  onClick={() => void copyLanValue(url)}
                                >
                                  {t.lanCopyAddress}
                                </button>
                              </li>
                            ))}
                          </ul>
                          <p>{t.lanDnsHelp}</p>
                          {lanSharing.pairingCode && (
                            <p className="lan-pairing-code">
                              <span>{t.lanPairingCode}</span>
                              <strong dir="ltr">{lanSharing.pairingCode}</strong>
                              <button
                                className="button"
                                type="button"
                                onClick={() =>
                                  void copyLanValue(lanSharing.pairingCode!)
                                }
                              >
                                {t.lanCopyCode}
                              </button>
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p role="status">{lanLoadError || t.loading}</p>
                  )}
                </section>
              )}
              <section>
                <h2>{t.transfer}</h2>
                <p>{t.exportNote}</p>
                <div className="actions">
                  <button
                    className="button"
                    type="button"
                    disabled={busy}
                    onClick={() => void runExport(false)}
                  >
                    {t.export}
                  </button>
                  <button
                    className="button"
                    type="button"
                    disabled={busy}
                    onClick={() => void runExport(true)}
                  >
                    {t.exportMedia}
                  </button>
                </div>
                {platformGateway.isAndroid && (
                  <button
                    className="button"
                    type="button"
                    disabled={busy}
                    onClick={() => void importArchiveFromPicker()}
                  >
                    {t.importArchive}
                  </button>
                )}
                {platformGateway.isAndroid && (
                  <button
                    className="button"
                    type="button"
                    disabled={busy}
                    aria-describedby="import-help"
                    onClick={() => void importTakeoutCsvFromPicker()}
                  >
                    {t.importTakeoutCsv}
                  </button>
                )}
                <label htmlFor="import-file">
                  {platformGateway.isAndroid ? t.importFiles : t.import}
                </label>
                <p id="import-help">
                  {platformGateway.isAndroid ? t.importAndroidHelp : t.importHelp}
                </p>
                <input
                  ref={upload}
                  id="import-file"
                  name="library-import"
                  type="file"
                  accept={
                    platformGateway.isAndroid
                      ? ".json,application/json"
                      : ".csv,.json,.qanaaty"
                  }
                  disabled={busy}
                  aria-describedby="import-help"
                  onChange={(e) => void importFile(e.target.files?.[0])}
                />
                {csv && csvPlan && (
                  <div className="preview">
                    <p role="status" aria-live="polite">
                      {n(csv.channels.length)} {t.importReady} ·{" "}
                      {n(csvPlan.plan?.existingCount ?? 0)} {t.existing} ·{" "}
                      {n(csv.duplicateCount)} {t.duplicate} ·{" "}
                      {n(csv.issues.length)} {t.invalid}
                    </p>
                    <ul>
                      {csv.channels.slice(0, 8).map((c) => (
                        <li key={c.id} dir="auto">
                          {c.title}
                        </li>
                      ))}
                    </ul>
                    {csvPlan.error ? (
                      <p className="error">{csvPlan.error}</p>
                    ) : csvPlan.plan?.data.channels.length ? (
                      <button
                        className="primary"
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await mutate({
                              type: "import",
                              data: csvPlan.plan!.data,
                            });
                            setCsv(null);
                          }, t.importSuccess)
                        }
                      >
                        {t.importChannels} (
                        {n(csvPlan.plan.data.channels.length)})
                      </button>
                    ) : (
                      <p>{t.nothingNew}</p>
                    )}
                  </div>
                )}
              </section>
              <section>
                <h2>{t.takeout}</h2>
                <p>{t.takeoutHelp}</p>
                <a
                  href="https://takeout.google.com/takeout/custom/youtube"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google Takeout
                </a>
              </section>
              <section>
                <h2>{t.updateTools}</h2>
                <p>{t.toolNote}</p>
                <p>{t.refreshNote}</p>
              </section>
            </div>
          ) : view.kind === "trash" ? (
            <TrashPanel
              management={management}
              lang={lang}
              busy={busy}
              confirm={open}
              restore={(entity, ids) =>
                void run(() =>
                  mutate({ type: "trash.restore", kind: entity, ids }),
                )
              }
            />
          ) : view.kind === "storage" ? (
            <StoragePanel
              data={storage}
              lang={lang}
              busy={busy}
              refresh={() => void run(loadStorage, "")}
              openFolder={(kind) =>
                void run(
                  () => platformGateway.mutateStorage({ action: "open", kind }),
                  "",
                )
              }
              clean={() =>
                storage &&
                open({
                  kind: "management",
                  action: "clean",
                  entity: "video",
                  ids: storage.stoppedIds,
                })
              }
            />
          ) : view.kind === "downloads" ? (
            <>
              <p className="subtext">{t.downloadNote}</p>
              {!jobs.length ? (
                <Empty title={t.noDownloads} text={t.noDownloadsText} />
              ) : (
                <ul className="download-list">
                  {jobs.map((job) => (
                    <li key={job.id}>
                      <div>
                        <h2 dir="auto">{job.title}</h2>
                        <p>
                          {t[job.status as Key] ?? job.status} · {job.quality}p{" "}
                          {job.bytes
                            ? `· ${(job.bytes / 1048576).toFixed(1)} MB`
                            : ""}
                        </p>
                        {job.status === "running" && (
                          <progress
                            max={100}
                            value={job.progress}
                            aria-label={`${t.download}: ${job.title}`}
                          />
                        )}{" "}
                        {job.error && (
                          <p className="error">{t.downloadError}</p>
                        )}
                      </div>
                      <div className="actions">
                        {job.status === "complete" ? (
                          <>
                            <button
                              onClick={() => {
                                open({ kind: "play", video: job.video });
                              }}
                            >
                              <Play />
                              {t.play}
                            </button>
                            <button
                              onClick={() =>
                                open({
                                  kind: "confirm",
                                  command: { action: "remove", id: job.id },
                                  download: true,
                                })
                              }
                            >
                              {t.remove}
                            </button>
                          </>
                        ) : ["running", "queued"].includes(job.status) ? (
                          <button
                            onClick={() =>
                              void run(async () => {
                                await platformGateway.cancelDownload(job.id);
                                await poll();
                              })
                            }
                          >
                            {t.cancel}
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() =>
                                void run(async () => {
                                  await platformGateway.startDownload({
                                    id: job.id,
                                    quality: job.quality,
                                  });
                                  await poll();
                                })
                              }
                            >
                              {t.retry}
                            </button>
                            <button
                              onClick={() =>
                                open({
                                  kind: "confirm",
                                  command: { action: "remove", id: job.id },
                                  download: true,
                                })
                              }
                            >
                              {t.remove}
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <div className="library-stats">
                <span>
                  {n(state.channels.length)} {t.channelCount}
                </span>
                <span>
                  {n(state.videos.length)} {t.videos}
                </span>
              </div>
              <div className="filters">
                <label className="search">
                  <span>{t.search}</span>
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </label>
                {view.kind !== "channels" && (
                  <>
                    <label>
                      <span>{t.channels}</span>
                      <select
                        value={channel}
                        onChange={(e) => setChannel(e.target.value)}
                      >
                        <option value="all">{t.allChannels}</option>
                        <option value="unfollowed">{t.unfollowedVideos}</option>
                        {state.channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>{t.contentType}</span>
                      <select
                        value={contentType}
                        onChange={(e) => setContentType(e.target.value)}
                      >
                        <option value="all">{t.allTypes}</option>
                        <option value="video">{t.regularVideo}</option>
                        <option value="short">{t.shortVideo}</option>
                        <option value="unknown">{t.unknownType}</option>
                      </select>
                    </label>
                    {view.kind !== "new" && (
                      <label>
                        <span>{t.byTitle}</span>
                        <select
                          value={order}
                          onChange={(e) => setOrder(e.target.value)}
                        >
                          <option value="newest">{t.newest}</option>
                          <option value="oldest">{t.oldest}</option>
                          <option value="title">{t.byTitle}</option>
                        </select>
                      </label>
                    )}
                  </>
                )}
                <button
                  disabled={
                    busy ||
                    !state.channels.some(
                      (c) => management.channels[c.id] === "followed",
                    )
                  }
                  onClick={() => void refresh()}
                >
                  <RefreshCw />
                  {t.refresh}
                </button>
              </div>
              {view.kind === "channels" ? (
                <>
                  <p className="subtext">{t.unfollowNote}</p>
                  <label className="status-filter" htmlFor="channel-status">
                    {t.channelStatus}
                    <select
                      id="channel-status"
                      value={channelStatus}
                      onChange={(e) => setChannelStatus(e.target.value)}
                    >
                      <option value="all">{t.allStatuses}</option>
                      <option value="followed">{t.followed}</option>
                      <option value="unfollowed">{t.unfollowed}</option>
                    </select>
                  </label>
                  <div className="channel-list">
                    {state.channels
                      .filter(
                        (c) =>
                          c.title.toLowerCase().includes(query.toLowerCase()) &&
                          (channelStatus === "all" ||
                            management.channels[c.id] === channelStatus),
                      )
                      .map((c) => (
                        <article key={c.id}>
                          <div>
                            <h2 dir="auto">{c.title}</h2>
                            <p className="channel-mode">
                              {management.channels[c.id] === "unfollowed"
                                ? t.unfollowed
                                : t.followed}
                            </p>
                            <p>
                              {n(
                                state.videos.filter((v) => v.channelId === c.id)
                                  .length,
                              )}{" "}
                              {t.videos} ·{" "}
                              {c.lastFetched
                                ? new Date(c.lastFetched).toLocaleDateString(
                                    lang,
                                  )
                                : t.notUpdated}
                            </p>
                          </div>
                          <div className="actions">
                            <button
                              onClick={() => {
                                navigate({ kind: "all" });
                                setChannel(c.id);
                              }}
                            >
                              {t.videos}
                            </button>
                            <button
                              onClick={() =>
                                open({ kind: "groups", channel: c })
                              }
                            >
                              {t.groups}
                            </button>
                            <button
                              disabled={busy}
                              onClick={() =>
                                void run(() =>
                                  mutate({
                                    type:
                                      management.channels[c.id] === "followed"
                                        ? "channel.unfollow"
                                        : "channel.follow",
                                    id: c.id,
                                  }),
                                )
                              }
                            >
                              {management.channels[c.id] === "followed"
                                ? t.unfollow
                                : t.follow}
                            </button>
                            <button
                              disabled={busy}
                              aria-label={`${t.trashChannel}: ${c.title}`}
                              onClick={() =>
                                open({
                                  kind: "management",
                                  action: "trash",
                                  entity: "channel",
                                  ids: [c.id],
                                  title: c.title,
                                })
                              }
                            >
                              <Trash2 />
                            </button>
                          </div>
                        </article>
                      ))}
                    {!state.channels.filter(
                      (c) =>
                        c.title.toLowerCase().includes(query.toLowerCase()) &&
                        (channelStatus === "all" ||
                          management.channels[c.id] === channelStatus),
                    ).length && (
                      <Empty
                        title={state.channels.length ? t.noResults : t.empty}
                        text={
                          state.channels.length ? t.noResultsText : t.emptyText
                        }
                      />
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="display-options">
                    <span>
                      {n(videos.length)} {t.videos}
                    </span>
                    <label>
                      <input
                        type="checkbox"
                        checked={unwatched}
                        onChange={(e) => setUnwatched(e.target.checked)}
                      />
                      {t.unwatched}
                    </label>
                    <button aria-pressed={!list} onClick={() => setList(false)}>
                      {t.grid}
                    </button>
                    <button aria-pressed={list} onClick={() => setList(true)}>
                      {t.list}
                    </button>
                  </div>
                  <SelectionToolbar
                    ids={videos.map((v) => v.id)}
                    selected={selection}
                    setSelected={setSelection}
                    busy={busy}
                    lang={lang}
                    onTrash={(ids) =>
                      open({
                        kind: "management",
                        action: "trash",
                        entity: "video",
                        ids,
                      })
                    }
                  />
                  {!loaded ? (
                    <Empty title={t.loading} text="" />
                  ) : !videos.length ? (
                    <Empty
                      title={
                        view.kind === "continue"
                          ? t.noContinueWatching
                          : view.kind === "new"
                            ? t.noNewVideos
                          : state.videos.length
                            ? t.noResults
                            : t.empty
                      }
                      text={
                        view.kind === "continue"
                          ? t.noContinueWatchingText
                          : view.kind === "new"
                            ? t.noNewVideosText
                          : state.videos.length
                            ? t.noResultsText
                            : t.emptyText
                      }
                    />
                  ) : (
                    <ul className={list ? "video-grid list" : "video-grid"}>
                      {videos.map((video) => {
                        const status = watchState(
                          video.watched,
                          progress[video.id],
                        ),
                          StatusIcon =
                            status === "watched"
                              ? CircleCheck
                              : status === "in-progress"
                                ? CirclePlay
                                : Circle,
                          watchLabel =
                            status === "watched"
                              ? t.watched
                              : status === "in-progress"
                                ? t.inProgress
                                : t.notStarted,
                          kind = video.kind ?? "unknown",
                          kindLabel =
                            kind === "short"
                              ? t.shortVideo
                              : kind === "video"
                                ? t.regularVideo
                                : t.unknownType,
                          duration = formatDuration(video.duration);
                        return (
                          <li key={video.id} className="video-card">
                            <div className="thumbnail-frame">
                              <button
                                className="thumbnail"
                                aria-label={`${t.play}: ${video.title}${duration ? ` · ${t.duration}: ${duration}` : ""}`}
                                onClick={() => open({ kind: "play", video })}
                              >
                                <img
                                  src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                                  alt=""
                                  loading="lazy"
                                  width={480}
                                  height={270}
                                />
                                <span>
                                  <Play fill="currentColor" />
                                </span>
                                {progress[video.id] && (
                                  <progress
                                    className="continue-progress"
                                    max={progress[video.id].duration}
                                    value={progress[video.id].position}
                                    aria-label={`${t.continueWatching}: ${video.title}`}
                                  />
                                )}
                                {duration && (
                                  <small className="video-duration">{duration}</small>
                                )}
                                {jobs.some(
                                  (j) =>
                                    j.id === video.id &&
                                    j.status === "complete",
                                ) && (
                                  <small className="offline-badge">
                                    {t.offline}
                                  </small>
                                )}
                              </button>
                              <label
                                className="thumbnail-select"
                                title={`${t.selectVideo}: ${video.title}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selection.includes(video.id)}
                                  disabled={busy}
                                  onChange={(e) =>
                                    setSelection(
                                      e.target.checked
                                        ? [...selection, video.id]
                                        : selection.filter(
                                            (id) => id !== video.id,
                                          ),
                                    )
                                  }
                                />
                                <span className="sr-only">
                                  {t.selectVideo}: {video.title}
                                </span>
                              </label>
                            </div>
                            <div className="video-content">
                              <div className="video-badges">
                                <span
                                  className={`video-badge video-type-icon content-type-${kind}`}
                                  role="img"
                                  aria-label={kindLabel}
                                  title={kindLabel}
                                >
                                  {kind === "short" ? (
                                    <Smartphone aria-hidden="true" />
                                  ) : kind === "video" ? (
                                    <Film aria-hidden="true" />
                                  ) : (
                                    <CircleHelp aria-hidden="true" />
                                  )}
                                </span>
                                <span
                                  className={`video-badge watch-status watch-status-${status}`}
                                >
                                  <StatusIcon aria-hidden="true" />
                                  {watchLabel}
                                </span>
                              </div>
                              <h2>
                                <button
                                  dir="auto"
                                  onClick={() => open({ kind: "play", video })}
                                >
                                  {video.title}
                                </button>
                              </h2>
                              <div className="video-meta">
                                <p dir="auto">{video.channelTitle}</p>
                                <time
                                  dateTime={
                                    video.datePrecision === "unknown"
                                      ? undefined
                                      : video.publishedAt
                                  }
                                >
                                  {video.datePrecision === "approximate" &&
                                    `${t.approximateDate} `}
                                  {video.datePrecision === "unknown"
                                    ? t.unknownDate
                                    : new Date(
                                        video.publishedAt,
                                      ).toLocaleDateString(lang, {
                                        year: "numeric",
                                        month: "short",
                                        day: "numeric",
                                      })}
                                </time>
                              </div>
                              <div className="video-actions">
                              <button
                                disabled={busy}
                                aria-label={`${t.trashAction}: ${video.title}`}
                                onClick={() =>
                                  open({
                                    kind: "management",
                                    action: "trash",
                                    entity: "video",
                                    ids: [video.id],
                                    title: video.title,
                                  })
                                }
                              >
                                <Trash2 />
                              </button>
                              <button
                                aria-label={`${t.later}: ${video.title}`}
                                aria-pressed={video.watchLater}
                                disabled={busy}
                                onClick={() =>
                                  void run(() =>
                                    mutate({
                                      type: "video.flags",
                                      id: video.id,
                                      watchLater: !video.watchLater,
                                    }),
                                  )
                                }
                              >
                                <Clock />
                              </button>
                              <button
                                aria-label={`${t.watched}: ${video.title}`}
                                aria-pressed={video.watched}
                                disabled={busy}
                                onClick={() =>
                                  void run(() =>
                                    mutate({
                                      type: "video.flags",
                                      id: video.id,
                                      watched: !video.watched,
                                    }),
                                  )
                                }
                              >
                                <Check />
                              </button>
                              <details className="playlist-picker">
                                <summary>{t.saveTo}</summary>
                                <div>
                                  {state.playlists.length ? (
                                    state.playlists.map((p) => (
                                      <label key={p.id}>
                                        <input
                                          type="checkbox"
                                          disabled={busy}
                                          checked={state.entries.some(
                                            (e) =>
                                              e.videoId === video.id &&
                                              e.playlistId === p.id,
                                          )}
                                          onChange={(e) =>
                                            void run(() =>
                                              mutate({
                                                type: "playlist.entry",
                                                playlistId: p.id,
                                                videoId: video.id,
                                                saved: e.target.checked,
                                              }),
                                            )
                                          }
                                        />
                                        <span dir="auto">{p.name}</span>
                                      </label>
                                    ))
                                  ) : (
                                    <p>{t.playlistEmpty}</p>
                                  )}
                                </div>
                              </details>
                              {view.kind === "playlist" && (
                                <>
                                  <button
                                    aria-label={`${t.moveUp}: ${video.title}`}
                                    disabled={busy || videos[0].id === video.id}
                                    onClick={() => void move(video, -1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    aria-label={`${t.moveDown}: ${video.title}`}
                                    disabled={
                                      busy || videos.at(-1)?.id === video.id
                                    }
                                    onClick={() => void move(video, 1)}
                                  >
                                    ↓
                                  </button>
                                </>
                              )}
                              </div>
                          </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
        </main>
        <footer>{t.localNote}</footer>
      </div>
      <dialog
        ref={dialog}
        className={modal?.kind === "play" ? "player-modal" : "form-modal"}
        aria-labelledby="dialog-title"
        onClose={() => setModal(null)}
      >
        <div className="dialog-heading">
          <h1 id="dialog-title" dir="auto">
            {modal?.kind === "play"
              ? modal.video.title
              : modal?.kind === "management"
                ? modal.action === "purge"
                  ? t.purgeConfirm
                  : modal.action === "clean"
                    ? t.cleanConfirm
                    : t.trashConfirm
                : modal?.kind === "groups"
                  ? t.memberships
                  : modal?.kind === "rename"
                    ? t.rename
                    : modal?.kind === "confirm"
                      ? modal.download
                        ? t.deleteDownload
                        : t.deleteConfirm
                      : modal?.kind === "playlist-import"
                        ? t.importYoutubePlaylist
                        : modal?.kind === "add"
                          ? {
                              channel: t.addChannel,
                              video: t.addVideo,
                              group: t.createGroup,
                              playlist: t.createPlaylist,
                            }[modal.entity]
                          : ""}
          </h1>
          <button aria-label={t.close} onClick={() => setModal(null)}>
            <X />
          </button>
        </div>
        {modal?.kind === "play" ? (
          <>
            {playbackPreferences?.playerBackend !== "custom" &&
            !jobs.some(
              (job) => job.id === modal.video.id && job.status === "complete",
            ) ? (
              <div className="player-area">
                <iframe
                  title={`${t.youtubePlayer}: ${modal.video.title}`}
                  src={`https://www.youtube-nocookie.com/embed/${modal.video.id}?rel=0&playsinline=1&hl=${lang}`}
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
                <div className="playback-options">
                  <span>{t.youtubePlayer}</span>
                  <button
                    onClick={() => {
                      setModal(null);
                      navigate({ kind: "settings" });
                    }}
                  >
                    {t.playerSettings}
                  </button>
                </div>
              </div>
            ) : (
              <Player
                video={modal.video}
                minimized={false}
                defaultQuality={playbackPreferences?.playbackQuality ?? 360}
                startAt={progress[modal.video.id]?.position ?? 0}
                lang={lang}
                onProgress={savePlaybackProgress}
                onCompatibility={() => {
                  setModal(null);
                  navigate({ kind: "settings" });
                }}
              />
            )}
            <div className="player-toolbar">
              <label>
                {t.quality}
                <select
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                >
                  {[360, 720, 1080].map((q) => (
                    <option key={q} value={q}>
                      {q}p
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="primary"
                disabled={
                  busy ||
                  jobs.some(
                    (j) =>
                      j.id === modal.video.id &&
                      ["complete", "running", "queued"].includes(j.status),
                  )
                }
                onClick={() =>
                  void run(() => download(modal.video), t.finishDownload)
                }
              >
                <Download />
                {t.download}
              </button>
              <button
                disabled={
                  busy || !state.videos.some((v) => v.id === modal.video.id)
                }
                aria-pressed={
                  state.videos.find((v) => v.id === modal.video.id)?.watched ??
                  false
                }
                onClick={() =>
                  void run(() =>
                    mutate({
                      type: "video.flags",
                      id: modal.video.id,
                      watched: !state.videos.find(
                        (v) => v.id === modal.video.id,
                      )?.watched,
                    }),
                  )
                }
              >
                <Check />
                {t.watched}
              </button>
              <a
                href={`https://www.youtube.com/watch?v=${modal.video.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.source}
              </a>
            </div>
            <p className="player-note">
              {playbackPreferences?.playerBackend !== "custom" &&
              !jobs.some(
                (job) => job.id === modal.video.id && job.status === "complete",
              )
                ? t.youtubePlayerHelp
                : t.streamNote}
            </p>
            {modalError && (
              <p className="dialog-error" role="alert">
                {modalError}
              </p>
            )}
          </>
        ) : (
          modal && (
            <form onSubmit={submit}>
              {modal.kind === "playlist-import" ? (
                <div className="playlist-import-form">
                  <label>
                    {t.youtubePlaylistUrl}
                    <input
                      type="url"
                      inputMode="url"
                      dir="ltr"
                      required
                      maxLength={500}
                      autoFocus
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-describedby="playlist-import-help"
                      value={input}
                      disabled={busy}
                      onChange={(event) => setInput(event.target.value)}
                    />
                  </label>
                  <p id="playlist-import-help" className="muted">
                    {t.youtubePlaylistHelp}
                  </p>
                  {busy && (
                    <div className="playlist-import-progress" role="status" aria-live="polite">
                      <progress aria-label={t.fetchingPlaylist} />
                      <p>{t.fetchingPlaylist}</p>
                    </div>
                  )}
                </div>
              ) : modal.kind === "add" || modal.kind === "rename" ? (
                <label>
                  {modal.kind === "add" &&
                  ["channel", "video"].includes(modal.entity)
                    ? t.url
                    : t.name}
                  <input
                    autoFocus
                    required
                    maxLength={500}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                </label>
              ) : modal.kind === "groups" ? (
                <fieldset>
                  <legend dir="auto">{modal.channel.title}</legend>
                  {state.groups.length ? (
                    state.groups.map((g) => (
                      <label key={g.id}>
                        <input
                          type="checkbox"
                          checked={selected.includes(g.id)}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, g.id]
                                : selected.filter((id) => id !== g.id),
                            )
                          }
                        />
                        {g.name}
                      </label>
                    ))
                  ) : (
                    <p>{t.groupEmpty}</p>
                  )}
                </fieldset>
              ) : modal.kind === "management" ? (
                <ManagementDetails
                  action={modal}
                  fileTitles={affectedJobs.map((j) => j.title)}
                  lang={lang}
                  videoCount={affectedIds.length}
                  entryCount={
                    state.entries.filter((e) => affectedIds.includes(e.videoId))
                      .length +
                    management.trash.videos
                      .filter((v) => affectedIds.includes(v.id))
                      .reduce((sum, v) => sum + v.playlistCount, 0)
                  }
                  fileCount={affectedJobs.length}
                  fileBytes={affectedJobs.reduce((sum, j) => sum + j.bytes, 0)}
                  removeFiles={removeFiles}
                  setRemoveFiles={setRemoveFiles}
                />
              ) : (
                <p>
                  {modal.kind === "confirm" && modal.download
                    ? t.deleteDownloadText
                    : t.deleteText}
                </p>
              )}
              {busy && modal.kind !== "playlist-import" && (
                <div
                  className="dialog-operation-progress"
                  role="status"
                  aria-live="polite"
                >
                  <progress
                    aria-label={
                      modal.kind === "add" && modal.entity === "channel"
                        ? t.fetchingChannel
                        : t.working
                    }
                  />
                  <p>
                    {modal.kind === "add" && modal.entity === "channel"
                      ? t.fetchingChannel
                      : t.working}
                  </p>
                </div>
              )}
              {modal.kind === "add" && modal.entity === "playlist" && (
                <div className="playlist-import-entry">
                  <div>
                    <strong>{t.haveYoutubePlaylist}</strong>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open({ kind: "playlist-import" })}
                  >
                    {t.importYoutubePlaylist}
                  </button>
                </div>
              )}
              {modalError && (
                <p role="alert" className="error">
                  {modalError}
                </p>
              )}
              <div className="actions">
                <button
                  type="button"
                  ref={(node) => {
                    if (
                      node &&
                      (modal.kind === "confirm" || modal.kind === "management")
                    )
                      node.setAttribute("autofocus", "");
                  }}
                  onClick={() => setModal(null)}
                >
                  {t.cancel}
                </button>
                <button type="submit" className="primary" disabled={busy}>
                  {modal.kind === "management"
                    ? modal.action === "purge"
                      ? t.purge
                      : modal.action === "clean"
                        ? t.cleanStopped
                        : t.trashAction
                    : modal.kind === "confirm"
                      ? t.remove
                      : modal.kind === "playlist-import"
                        ? t.importYoutubePlaylist
                      : t.save}
                </button>
              </div>
            </form>
          )
        )}
      </dialog>
      {activeVideo && (
        <aside
          className={`floating-player${playerMinimized ? " is-minimized" : ""}`}
          aria-label={t.player}
          ref={playerShell}
        >
          <header className="floating-player-heading">
            <div>
              <h2 dir="auto">{activeVideo.title}</h2>
              <p dir="auto">{activeVideo.channelTitle}</p>
            </div>
            <button
              type="button"
              aria-label={playerFullscreen ? t.exitFullscreen : t.fullscreen}
              title={playerFullscreen ? t.exitFullscreen : t.fullscreen}
              aria-pressed={playerFullscreen}
              onClick={() => void togglePlayerFullscreen()}
            >
              {playerFullscreen ? <Minimize /> : <Fullscreen />}
            </button>
            <button
              type="button"
              aria-label={playerMinimized ? t.expandPlayer : t.minimizePlayer}
              title={playerMinimized ? t.expandPlayer : t.minimizePlayer}
              onClick={() => setPlayerMinimized((minimized) => !minimized)}
            >
              {playerMinimized ? <Maximize2 /> : <Minimize2 />}
            </button>
            <button
              aria-label={t.closePlayer}
              title={t.closePlayer}
              onClick={closePlayer}
            >
              <X />
            </button>
          </header>
          <div className="floating-player-body">
            {playbackPreferences?.playerBackend !== "custom" &&
            !jobs.some(
              (job) => job.id === activeVideo.id && job.status === "complete",
            ) ? (
              <YouTubePlayer
                video={activeVideo}
                lang={lang}
                startAt={progress[activeVideo.id]?.position ?? 0}
                onProgress={savePlaybackProgress}
              />
            ) : (
              <Player
                key={activeVideo.id}
                video={activeVideo}
                minimized={playerMinimized}
                defaultQuality={playbackPreferences?.playbackQuality ?? 360}
                startAt={progress[activeVideo.id]?.position ?? 0}
                lang={lang}
                onProgress={savePlaybackProgress}
                onCompatibility={() => navigate({ kind: "settings" })}
              />
            )}
            <div className="player-toolbar">
              <button onClick={() => navigate({ kind: "settings" })}>
                {t.playerSettings}
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  jobs.some(
                    (job) =>
                      job.id === activeVideo.id &&
                      ["complete", "running", "queued"].includes(job.status),
                  )
                }
                onClick={() =>
                  void run(() => download(activeVideo), t.finishDownload)
                }
              >
                <Download />
                {t.download}
              </button>
              <button
                disabled={
                  busy || !state.videos.some((v) => v.id === activeVideo.id)
                }
                aria-pressed={
                  state.videos.find((v) => v.id === activeVideo.id)?.watched ??
                  false
                }
                onClick={() =>
                  void run(() =>
                    mutate({
                      type: "video.flags",
                      id: activeVideo.id,
                      watched: !state.videos.find(
                        (v) => v.id === activeVideo.id,
                      )?.watched,
                    }),
                  )
                }
              >
                <Check />
                {t.watched}
              </button>
              <a
                href={`https://www.youtube.com/watch?v=${activeVideo.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.source}
              </a>
            </div>
            <p className="player-note">
              {playbackPreferences?.playerBackend !== "custom" &&
              !jobs.some(
                (job) => job.id === activeVideo.id && job.status === "complete",
              )
                ? t.youtubePlayerHelp
                : t.streamNote}
            </p>
          </div>
        </aside>
      )}
    </div>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty">
      <VideoIcon />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}
type YouTubePlayerInstance = {
  destroy(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getIframe(): HTMLIFrameElement;
};
type YouTubeIframeApi = {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      events: {
        onReady: (event: { target: YouTubePlayerInstance }) => void;
        onStateChange: (event: {
          data: number;
          target: YouTubePlayerInstance;
        }) => void;
      };
    },
  ) => YouTubePlayerInstance;
  PlayerState: { ENDED: number; PLAYING: number; PAUSED: number };
};
type YouTubeWindow = Window & {
  YT?: YouTubeIframeApi;
  onYouTubeIframeAPIReady?: () => void;
};
let youtubeApiPromise: Promise<YouTubeIframeApi> | null = null;
function loadYouTubeIframeApi(): Promise<YouTubeIframeApi> {
  const page = window as YouTubeWindow;
  if (page.YT?.Player) return Promise.resolve(page.YT);
  if (!youtubeApiPromise)
    youtubeApiPromise = new Promise((resolve, reject) => {
      const previousReady = page.onYouTubeIframeAPIReady,
        script = document.createElement("script");
      page.onYouTubeIframeAPIReady = () => {
        previousReady?.();
        if (page.YT?.Player) resolve(page.YT);
        else reject(new Error("YouTube player API did not initialize"));
      };
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => reject(new Error("YouTube player API failed"));
      document.head.append(script);
    });
  return youtubeApiPromise;
}
function YouTubePlayer({
  video,
  lang,
  startAt,
  onProgress,
}: {
  video: Video;
  lang: Language;
  startAt: number;
  onProgress: (
    id: string,
    position: number,
    duration: number,
    force?: boolean,
  ) => Promise<void>;
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    onProgressRef = useRef(onProgress),
    [initialStart] = useState(startAt);
  onProgressRef.current = onProgress;
  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    let player: YouTubePlayerInstance | undefined,
      interval = 0,
      ready = false,
      cancelled = false;
    const save = (force = false) => {
      if (!ready || !player) return;
      const position = player.getCurrentTime(),
        duration = player.getDuration();
      if (duration > 0 && Number.isFinite(position))
        void onProgressRef.current(video.id, position, duration, force);
    };
    void loadYouTubeIframeApi()
      .then((api) => {
        if (cancelled) return;
        player = new api.Player(iframe, {
          events: {
            onReady(event) {
              ready = true;
              event.target.getIframe().title = `${dictionary(lang).youtubePlayer}: ${video.title}`;
              save(true);
              interval = window.setInterval(() => {
                if (event.target.getPlayerState() === api.PlayerState.PLAYING)
                  save();
              }, 5000);
            },
            onStateChange(event) {
              if (
                event.data === api.PlayerState.PAUSED ||
                event.data === api.PlayerState.ENDED
              )
                save(true);
            },
          },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      save(true);
      player?.destroy();
    };
  }, [video.id, video.title, lang]);
  const parameters = new URLSearchParams({
    rel: "0",
    playsinline: "1",
    hl: lang,
    enablejsapi: "1",
    origin: window.location.origin,
  });
  if (initialStart > 1) parameters.set("start", String(Math.floor(initialStart)));
  return (
    <div className="player-area youtube-player-area">
      <iframe
        ref={frame}
        title={`${dictionary(lang).youtubePlayer}: ${video.title}`}
        src={`https://www.youtube-nocookie.com/embed/${video.id}?${parameters}`}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      />
    </div>
  );
}
function Player({
  video,
  minimized,
  defaultQuality,
  startAt,
  lang,
  onProgress,
  onCompatibility,
}: {
  video: Video;
  minimized: boolean;
  defaultQuality: number;
  startAt: number;
  lang: Language;
  onProgress: (
    id: string,
    position: number,
    duration: number,
    force?: boolean,
  ) => Promise<void>;
  onCompatibility: () => void;
}) {
  const t = dictionary(lang),
    ref = useRef<HTMLVideoElement>(null),
    audioRef = useRef<HTMLAudioElement>(null),
    surfaceRef = useRef<HTMLDivElement>(null),
    initialStartAt = useRef(startAt),
    speedRef = useRef(1),
    onProgressRef = useRef(onProgress),
    nativeSnapshotRef = useRef<NativePlaybackSnapshot | null>(null),
    nativeResume = useRef<{ time: number; paused: boolean; speed: number } | null>(null),
    lastNativePlaying = useRef(false),
    [source, setSource] = useState<(ResolvedVideo & { requestedQuality: number }) | null>(null),
    [nativeSnapshot, setNativeSnapshot] = useState<NativePlaybackSnapshot | null>(null),
    [canNativePip, setCanNativePip] = useState(false),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0),
    [playbackQuality, setPlaybackQuality] = useState(defaultQuality),
    [speed, setSpeed] = useState(1),
    resume = useRef<{ time: number; paused: boolean; speed: number } | null>(
      null,
    );
  onProgressRef.current = onProgress;
  useEffect(() => {
    let active = true;
    setSource(null);
    setError(false);
    platformGateway.resolveVideo({ id: video.id, quality: playbackQuality })
      .then((s) => {
        if (active) setSource({ ...s, requestedQuality: playbackQuality });
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [video.id, attempt, playbackQuality]);

  useEffect(() => {
    if (!platformGateway.isAndroid) return;
    let active = true;
    const applySnapshot = (snapshot: NativePlaybackSnapshot) => {
      if (!active || snapshot.id !== video.id) return;
      nativeSnapshotRef.current = snapshot;
      setNativeSnapshot(snapshot);
      if (snapshot.error) setError(true);
      if (snapshot.duration > 0) {
        const paused = lastNativePlaying.current && !snapshot.isPlaying;
        void onProgressRef.current(video.id, snapshot.position, snapshot.duration,
          paused || snapshot.playbackState === 4);
      }
      lastNativePlaying.current = snapshot.isPlaying;
    };
    let unsubscribe: (() => void) | undefined;
    void platformGateway.addNativePlaybackListener(applySnapshot).then((remove) => {
      unsubscribe = remove;
      if (!active) remove();
    }).catch(() => {});
    void platformGateway.getNativePlaybackState().then((snapshot) => {
      if (!snapshot) return;
      applySnapshot(snapshot);
      if (snapshot.id === video.id && snapshot.playbackState !== 1 && snapshot.playbackState !== 4)
        void platformGateway.attachNativePlayerView().catch(() => {});
    }).catch(() => {});
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [video.id]);

  useEffect(() => {
    if (!platformGateway.isAndroid) return;
    void platformGateway.setNativePresentation(minimized ? "mini" : "expanded").catch(() => {});
  }, [minimized]);

  useEffect(() => {
    if (!platformGateway.isAndroid) return;
    let active = true;
    void platformGateway.nativePictureInPictureSupported().then((supported) => {
      if (active) setCanNativePip(supported);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!platformGateway.isAndroid || !source || source.requestedQuality !== playbackQuality) return;
    let active = true;
    const resume = nativeResume.current;
    void (async () => {
      const current = nativeSnapshotRef.current;
      const canReconnect = !resume && canReuseNativePlayer(current, {
        videoId: video.id,
        quality: playbackQuality,
        sourceHeight: source.height,
        offline: source.offline,
      });
      if (canReconnect && await platformGateway.attachNativePlayerView()) return;
      await platformGateway.playNativeVideo({
        id: video.id,
        title: video.title,
        source,
        quality: playbackQuality,
        startPosition: resume?.time ?? initialStartAt.current,
        speed: resume?.speed ?? speedRef.current,
        playWhenReady: resume ? !resume.paused : true,
      });
    })().then(() => {
      if (!active) return;
      nativeResume.current = null;
      setError(false);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [video.id, video.title, source, playbackQuality]);

  useEffect(() => {
    if (!platformGateway.isAndroid) return;
    let frame = 0;
    const element = surfaceRef.current;
    if (!element) return;
    const schedule = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = element.getBoundingClientRect();
        const clips: { left: number; top: number; right: number; bottom: number; width: number; height: number }[] = [];
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          if (![style.overflowX, style.overflowY].some((value) => ["auto", "scroll", "hidden", "clip"].includes(value))) continue;
          const box = parent.getBoundingClientRect();
          const left = box.left + parent.clientLeft;
          const top = box.top + parent.clientTop;
          clips.push({
            left, top,
            right: left + parent.clientWidth,
            bottom: top + parent.clientHeight,
            width: parent.clientWidth,
            height: parent.clientHeight,
          });
        }
        const bounds = nativePlayerBounds(rect, { width: window.innerWidth, height: window.innerHeight }, clips);
        bounds.visible = bounds.visible && Boolean(source) && !error;
        void platformGateway.setNativePlayerBounds(bounds).catch(() => {});
      });
    };
    const observer = new ResizeObserver(schedule);
    for (let parent: Element | null = element; parent; parent = parent.parentElement) {
      observer.observe(parent);
      if (parent.classList.contains("floating-player")) break;
    }
    const settlingTimers = [100, 300, 750].map((delay) => window.setTimeout(schedule, delay));
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      settlingTimers.forEach(window.clearTimeout);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      void platformGateway.setNativePlayerBounds({ left: 0, top: 0, width: 0, height: 0, visible: false }).catch(() => {});
    };
  }, [source, error]);

  useEffect(() => {
    return () => {
      if (platformGateway.isAndroid) void platformGateway.setNativePlayerBounds({ left: 0, top: 0, width: 0, height: 0, visible: false }).catch(() => {});
    };
  }, []);

  function updateQuality(nextQuality: number) {
    const element = ref.current;
    if (platformGateway.isAndroid) {
      nativeResume.current = {
        time: nativeSnapshot?.position ?? startAt,
        paused: !(nativeSnapshot?.isPlaying ?? true),
        speed: nativeSnapshot?.speed ?? speedRef.current,
      };
    } else if (element) {
      resume.current = {
        time: element.currentTime,
        paused: element.paused,
        speed: element.playbackRate,
      };
    }
    setPlaybackQuality(nextQuality);
  }

  function syncAudioTrack(forcePosition = false) {
    const video = ref.current,
      audio = audioRef.current;
    if (!video || !audio) return;
    audio.playbackRate = video.playbackRate;
    audio.volume = video.volume;
    audio.muted = video.muted;
    if (
      Number.isFinite(video.currentTime) &&
      audio.readyState >= HTMLMediaElement.HAVE_METADATA
    ) {
      const target = Number.isFinite(audio.duration)
        ? Math.min(video.currentTime, Math.max(0, audio.duration - 0.05))
        : video.currentTime;
      if (forcePosition || Math.abs(audio.currentTime - target) > 0.45)
        audio.currentTime = target;
    }
  }

  function updateSpeed(nextSpeed: number) {
    speedRef.current = nextSpeed;
    setSpeed(nextSpeed);
    if (platformGateway.isAndroid) void platformGateway.setNativePlaybackSpeed(nextSpeed).catch(() => setError(true));
    else if (ref.current) ref.current.playbackRate = nextSpeed;
  }

  const displayedHeight =
    platformGateway.isAndroid &&
    nativeSnapshot?.id === video.id &&
    nativeSnapshot.quality === playbackQuality
      ? nativeSnapshot.height
      : source?.height;

  return (
    <div className={`player-area${platformGateway.isAndroid ? " native-player-area" : ""}`}>
      {source ? (
        <>
          {platformGateway.isAndroid ? (
            <div
              ref={surfaceRef}
              className="native-player-surface"
              role="img"
              aria-label={`${t.player}: ${video.title}`}
            />
          ) : <>
          {source.audioSrc && (
            <audio
              ref={audioRef}
              src={source.audioSrc}
              preload="auto"
              hidden
              aria-hidden="true"
              onLoadedMetadata={() => syncAudioTrack(true)}
              onCanPlay={() => {
                const video = ref.current,
                  audio = audioRef.current;
                if (video && audio && !video.paused) {
                  syncAudioTrack(true);
                  void audio.play().catch(() => setError(true));
                }
              }}
              onError={() => setError(true)}
            />
          )}
          <video
            ref={ref}
            src={source.src}
            controls
            playsInline
            width={1280}
            height={720}
            preload="metadata"
            onLoadedMetadata={() => {
              const pending = resume.current;
              const element = ref.current;
              if (!element) return;
              element.playbackRate = speed;
              if (pending) {
                resume.current = null;
                if (Number.isFinite(pending.time) && pending.time > 0)
                  element.currentTime = Number.isFinite(element.duration)
                    ? Math.min(pending.time, Math.max(0, element.duration - 0.1))
                    : pending.time;
                element.playbackRate = pending.speed;
                syncAudioTrack(true);
                if (!pending.paused) void element.play().catch(() => {});
              } else if (startAt > 0) {
                element.currentTime = Number.isFinite(element.duration)
                  ? Math.min(startAt, Math.max(0, element.duration - 0.1))
                  : startAt;
                syncAudioTrack(true);
              } else syncAudioTrack(true);
              if (Number.isFinite(element.duration) && element.duration > 0)
                void onProgress(
                  video.id,
                  element.currentTime,
                  element.duration,
                  true,
                );
            }}
            onTimeUpdate={() => {
              const element = ref.current;
              if (!element || !Number.isFinite(element.duration)) return;
              syncAudioTrack();
              void onProgress(video.id, element.currentTime, element.duration);
            }}
            onPlay={() => {
              const audio = audioRef.current;
              if (!audio) return;
              syncAudioTrack(true);
              void audio.play().catch(() => setError(true));
            }}
            onPause={() => {
              audioRef.current?.pause();
              const element = ref.current;
              if (element && Number.isFinite(element.duration))
                void onProgress(
                  video.id,
                  element.currentTime,
                  element.duration,
                  true,
                );
            }}
            onEnded={() => {
              audioRef.current?.pause();
              const element = ref.current;
              if (element && Number.isFinite(element.duration))
                void onProgress(
                  video.id,
                  element.duration,
                  element.duration,
                  true,
                );
            }}
            onSeeking={() => syncAudioTrack(true)}
            onSeeked={() => syncAudioTrack(true)}
            onRateChange={() => syncAudioTrack()}
            onVolumeChange={() => syncAudioTrack()}
            onWaiting={() => audioRef.current?.pause()}
            onCanPlay={() => {
              const video = ref.current,
                audio = audioRef.current;
              if (video && audio && !video.paused) {
                syncAudioTrack(true);
                void audio.play().catch(() => setError(true));
              }
            }}
            onError={() => setError(true)}
          />
          </>}
          <div className="playback-options">
            <span>
              {source.offline ? t.offline : t.online}
              {displayedHeight ? ` · ${displayedHeight}p` : ""}
              {source.compatible ? ` · ${t.compatibleMode}` : ""}
            </span>
            {!source.offline && (
              <label>
                {t.playbackQuality}
                <select
                  value={playbackQuality}
                  onChange={(e) => {
                    updateQuality(Number(e.target.value));
                  }}
                >
                  {[0, 360, 480, 720, 1080].map((q) => (
                    <option key={q} value={q}>
                      {q ? `${q}p` : t.autoQuality}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {t.speed}
              <select
                value={speed}
                onChange={(e) => {
                  updateSpeed(Number(e.target.value));
                }}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                  <option key={speed} value={speed}>
                    {speed}×
                  </option>
                ))}
              </select>
            </label>
            <button onClick={onCompatibility}>{t.playbackSettings}</button>
            {(platformGateway.isAndroid ? canNativePip : document.pictureInPictureEnabled) && (
              <button
                onClick={() => {
                  if (platformGateway.isAndroid) {
                    void platformGateway.enterNativePictureInPicture().then((entered) => {
                      if (!entered) setError(true);
                    }).catch(() => setError(true));
                    return;
                  }
                  void (
                    document.pictureInPictureElement
                      ? document.exitPictureInPicture()
                      : ref.current?.requestPictureInPicture()
                  )?.catch(() => setError(true));
                }}
              >
                {t.pip}
              </button>
            )}
          </div>
          {source.offline ? (
            <p className="player-note">{t.offlineQuality}</p>
          ) : playbackQuality > 0 &&
            source.height &&
            source.height < playbackQuality ? (
            <p className="player-note">
              {t.actualQuality}: {source.height}p. {t.qualityLimited}
            </p>
          ) : null}
        </>
      ) : (
        !error && (
          <div className="player-loading">
            <progress aria-label={t.resolving} />
            <p>{t.resolving}</p>
          </div>
        )
      )}
      {error && (
        <div className="player-error" role="alert">
          <p>{t.playError}</p>
          <button onClick={() => setAttempt((a) => a + 1)}>{t.retry}</button>
          <button onClick={onCompatibility}>{t.playbackSettings}</button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
