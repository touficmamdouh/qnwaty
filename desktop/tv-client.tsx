import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Film, Fullscreen, Minimize, Search, Tv, X } from "lucide-react";
import type { LibraryState, Video } from "../lib/types.ts";
import { dictionary, type Language } from "./i18n.ts";
import { filterViewerLibrary } from "./tv-library.ts";
import { TvYouTubePlayer } from "./tv-youtube-player.tsx";
import { formatDuration, watchState } from "./video-presentation.ts";
import { toggleElementFullscreen } from "./fullscreen.ts";
import type { PlaybackProgress, PlaybackPreferences } from "./platform.ts";
import "../app/fonts.css";
import "./tv.css";

const EMPTY_LIBRARY: LibraryState = {
  channels: [], videos: [], groups: [], playlists: [], memberships: [], entries: [],
};
function normalizePairingDigits(value: string) {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "")
    .slice(0, 8);
}
type View = { kind: "all" | "new" | "continue" | "watched" | "channel" | "group" | "playlist"; id?: string };
type ProgressMap = Record<string, PlaybackProgress>;
type LibraryReply = { state: LibraryState };
type ProgressReply = { progress: PlaybackProgress[] };

function App() {
  const [library, setLibrary] = useState(EMPTY_LIBRARY);
  const [progress, setProgress] = useState<ProgressMap>({});
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return localStorage.getItem("qanaaty-tv-language") === "en" ? "en" : "ar";
    } catch { return "ar"; }
  });
  const [view, setView] = useState<View>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(48);
  const [preferences, setPreferences] = useState<PlaybackPreferences | null>(null);
  const [paired, setPaired] = useState(false);
  const [pairCode, setPairCode] = useState("");
  const [pairError, setPairError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeVideo, setActiveVideo] = useState<Video | null>(null);
  const [playbackError, setPlaybackError] = useState(false);
  const [playerFullscreen, setPlayerFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState(false);
  const t = dictionary(language);
  const lastProgressWrite = useRef<Record<string, number>>({});
  const playerShell = useRef<HTMLElement | null>(null);
  const mounted = useRef(true);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    if (response.status === 401) {
      setPaired(false);
      throw new Error("pairing-required");
    }
    if (!response.ok) {
      let message = "";
      try { message = (await response.json() as { error?: string }).error ?? ""; } catch {}
      throw new Error(message || `HTTP ${response.status}`);
    }
    return await response.json() as T;
  }, []);

  const applyPreferences = useCallback((prefs: PlaybackPreferences) => {
    setPreferences(prefs);
    const root = document.documentElement;
    const localLanguage = (() => {
      try { return localStorage.getItem("qanaaty-tv-language"); } catch { return null; }
    })();
    const nextLanguage = localLanguage === "en" || localLanguage === "ar" ? localLanguage : prefs.language;
    setLanguage(nextLanguage);
    root.lang = nextLanguage;
    root.dir = nextLanguage === "ar" ? "rtl" : "ltr";
    root.dataset.theme = prefs.theme === "system"
      ? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : prefs.theme;
    root.dataset.textScale = prefs.textScale;
    root.dataset.contrast = prefs.highContrast ? "high" : "standard";
    root.dataset.reducedMotion = String(prefs.reduceMotion);
    root.dataset.strongFocus = String(prefs.strongFocus);
  }, []);

  const loadLibrary = useCallback(async (initial = false) => {
    if (!initial) {
      setLoading(true);
      setError("");
    }
    try {
      const [libraryReply, preferenceReply, progressReply] = await Promise.all([
        request<LibraryReply>("/api/lan/library"),
        request<PlaybackPreferences>("/api/preferences"),
        request<ProgressReply>("/api/playback-progress"),
      ]);
      if (!mounted.current) return;
      setLibrary(libraryReply.state);
      setProgress(Object.fromEntries(progressReply.progress.map((item) => [item.id, item])));
      applyPreferences(preferenceReply);
      setPaired(true);
    } catch (reason) {
      if (reason instanceof Error && reason.message === "pairing-required") return;
      if (mounted.current) setError(t.tvLoadError);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [applyPreferences, request, t.tvLoadError]);

  useEffect(() => {
    mounted.current = true;
    const timer = window.setTimeout(() => void loadLibrary(true), 0);
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
    };
  }, [loadLibrary]);

  useEffect(() => {
    const syncFullscreen = () => setPlayerFullscreen(document.fullscreenElement === playerShell.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const pairDevice = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPairError("");
    if (!/^\d{8}$/.test(pairCode)) {
      setPairError(t.tvPairCodeInvalid);
      return;
    }
    setLoading(true);
    try {
      await request<{ ok: true }>("/api/lan/pair", {
        method: "POST", body: JSON.stringify({ code: pairCode }),
      });
      setPairCode("");
      setPaired(true);
      await loadLibrary();
    } catch {
      setPairError(t.tvPairFailed);
    } finally {
      setLoading(false);
    }
  };

  const matches = useMemo(() => filterViewerLibrary(library, query), [library, query]);
  const visibleVideos = useMemo(() => {
    let items = [...matches];
    if (view.kind === "continue") items = items.filter((video) => Boolean(progress[video.id]));
    if (view.kind === "watched") items = items.filter((video) => video.watched);
    if (view.kind === "channel") items = items.filter((video) => video.channelId === view.id);
    if (view.kind === "group") {
      const channelIds = new Set(library.memberships.filter((item) => item.groupId === view.id).map((item) => item.channelId));
      items = items.filter((video) => Boolean(video.channelId && channelIds.has(video.channelId)));
    }
    if (view.kind === "playlist") {
      const entries = library.entries.filter((item) => item.playlistId === view.id);
      const order = new Map(entries.map((entry) => [entry.videoId, entry.position]));
      items = items.filter((video) => order.has(video.id));
      return items.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    }
    if (view.kind === "new") return items.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    if (view.kind === "continue") return items.sort((a, b) => (progress[b.id]?.updatedAt ?? 0) - (progress[a.id]?.updatedAt ?? 0));
    return items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }, [library, matches, progress, view]);
  const displayedVideos = visibleVideos.slice(0, visibleLimit);

  const viewTitle = view.kind === "channel"
    ? library.channels.find((channel) => channel.id === view.id)?.title ?? t.channels
    : view.kind === "group"
      ? library.groups.find((group) => group.id === view.id)?.name ?? t.groups
      : view.kind === "playlist"
        ? library.playlists.find((playlist) => playlist.id === view.id)?.name ?? t.playlists
        : t[view.kind === "all" ? "all" : view.kind === "new" ? "newVideos" : view.kind === "continue" ? "continueWatching" : "watched"];

  const openVideo = (video: Video) => {
    setActiveVideo(video);
    setPlaybackError(false);
    setTimeout(() => document.getElementById("tv-player")?.scrollIntoView({ behavior: "smooth", block: "start" }), 40);
  };

  const saveProgress = useCallback((id: string, position: number, duration: number, force = false) => {
    if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
    const now = Date.now();
    if (!force && now - (lastProgressWrite.current[id] ?? 0) < 6000) return;
    lastProgressWrite.current[id] = now;
    const item = { id, position: Math.max(0, Math.floor(position)), duration: Math.floor(duration), updatedAt: now };
    setProgress((previous) => {
      const next = { ...previous };
      if ((position >= duration * 0.95 && duration - position <= 30) || position < 1) delete next[id];
      else next[id] = item;
      return next;
    });
    void request<{ ok: boolean }>("/api/playback-progress", {
      method: "POST", body: JSON.stringify({ id, position: item.position, duration: item.duration }),
    }).catch(() => {});
  }, [request]);

  const closePlayer = () => {
    if (document.fullscreenElement === playerShell.current)
      void document.exitFullscreen().catch(() => {});
    setActiveVideo(null);
  };

  const togglePlayerFullscreen = async () => {
    const player = playerShell.current;
    if (!player) return;
    setFullscreenError(false);
    try {
      if (!(await toggleElementFullscreen(player, document))) setFullscreenError(true);
    } catch {
      setFullscreenError(true);
    }
  };

  const toggleLanguage = () => {
    const next: Language = language === "ar" ? "en" : "ar";
    setLanguage(next);
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    try { localStorage.setItem("qanaaty-tv-language", next); } catch {}
  };

  const selectView = (next: View) => {
    setVisibleLimit(48);
    setView(next);
  };

  if (!paired) return <main className="tv-pair-page">
    <header className="tv-pair-brand"><span className="tv-brand-mark" aria-hidden="true"><Tv /></span><div><strong>{t.brand}</strong><span>{t.tvRemoteLibrary}</span></div><button className="tv-language" type="button" onClick={toggleLanguage}>{language === "ar" ? "English" : "العربية"}</button></header>
    <section className="tv-pair-card" aria-labelledby="pair-title">
      <span className="tv-eyebrow">{t.tvSameNetwork}</span>
      <h1 id="pair-title">{t.tvPairTitle}</h1>
      <p>{t.tvPairHelp}</p>
      <form onSubmit={pairDevice}>
        <label htmlFor="pair-code">{t.tvPairCode}</label>
        <input id="pair-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required value={pairCode} onChange={(event) => setPairCode(normalizePairingDigits(event.currentTarget.value))} aria-describedby={pairError ? "pair-code-hint pair-status" : "pair-code-hint"} />
        <span id="pair-code-hint" className="tv-hint">{t.tvPairCodeHint}</span>
        {pairError && <p id="pair-status" className="tv-error" role="alert">{pairError}</p>}
        <button className="tv-primary" type="submit" disabled={loading}>{loading ? t.loading : t.tvPairButton}</button>
      </form>
    </section>
    <footer>{t.tvPairFooter}</footer>
  </main>;

  return <div className="tv-app">
    <header className="tv-header">
      <div className="tv-brand"><span className="tv-brand-mark" aria-hidden="true"><Tv /></span><div><strong>{t.brand}</strong><span>{t.tvRemoteLibrary}</span></div></div>
      <label className="tv-search"><Search aria-hidden="true" /><span className="visually-hidden">{t.tvSearchLabel}</span><input type="search" value={query} onChange={(event) => { setVisibleLimit(48); setQuery(event.currentTarget.value); }} placeholder={t.tvSearchPlaceholder} /></label>
      <div className="tv-header-actions"><button className="tv-language" type="button" onClick={toggleLanguage}>{language === "ar" ? "English" : "العربية"}</button><button className="tv-refresh" type="button" onClick={() => void loadLibrary()} disabled={loading}>{t.tvRefresh}</button></div>
    </header>
    {activeVideo && <section className="tv-player" id="tv-player" aria-label={t.player} ref={playerShell}>
      <div className="tv-player-heading"><div><span className="tv-eyebrow">{t.tvNowPlaying}</span><h2>{activeVideo.title}</h2><p>{activeVideo.channelTitle}</p></div><div className="tv-player-actions"><button className="tv-close" type="button" onClick={() => void togglePlayerFullscreen()} aria-label={playerFullscreen ? t.exitFullscreen : t.fullscreen} title={playerFullscreen ? t.exitFullscreen : t.fullscreen} aria-pressed={playerFullscreen}>{playerFullscreen ? <Minimize aria-hidden="true" /> : <Fullscreen aria-hidden="true" />}</button><button className="tv-close" type="button" onClick={closePlayer} aria-label={t.closePlayer} title={t.closePlayer}><X aria-hidden="true" /></button></div></div>
      <div className="tv-media-frame">
        <TvYouTubePlayer
          key={`${activeVideo.id}:${language}`}
          video={activeVideo}
          language={language}
          startAt={progress[activeVideo.id]?.position ?? 0}
          onProgress={saveProgress}
          onError={() => setPlaybackError(true)}
        />
      </div>
      {playbackError && <div className="tv-error" role="alert"><span>{t.tvPlaybackUnavailable}</span><a href={`https://www.youtube.com/watch?v=${encodeURIComponent(activeVideo.id)}`} target="_blank" rel="noreferrer">{t.source}</a></div>}
      {fullscreenError && <p className="tv-player-message" role="status">{t.fullscreenUnavailable}</p>}
    </section>}
    <div className="tv-layout">
      <nav className="tv-nav" aria-label={t.menu}>
        <div className="tv-nav-main">
          {(["all", "new", "continue", "watched"] as const).map((kind) => <button type="button" key={kind} className={view.kind === kind ? "is-active" : ""} aria-current={view.kind === kind ? "page" : undefined} onClick={() => selectView({ kind })}>{t[kind === "all" ? "all" : kind === "new" ? "newVideos" : kind === "continue" ? "continueWatching" : "watched"]}</button>)}
        </div>
        {library.channels.length > 0 && <section><h2>{t.channels}</h2>{library.channels.map((channel) => <button type="button" key={channel.id} className={view.kind === "channel" && view.id === channel.id ? "is-active" : ""} onClick={() => selectView({ kind: "channel", id: channel.id })}>{channel.title}</button>)}</section>}
        {library.groups.length > 0 && <section><h2>{t.groups}</h2>{library.groups.map((group) => <button type="button" key={group.id} className={view.kind === "group" && view.id === group.id ? "is-active" : ""} onClick={() => selectView({ kind: "group", id: group.id })}>{group.name}</button>)}</section>}
        {library.playlists.length > 0 && <section><h2>{t.playlists}</h2>{library.playlists.map((playlist) => <button type="button" key={playlist.id} className={view.kind === "playlist" && view.id === playlist.id ? "is-active" : ""} onClick={() => selectView({ kind: "playlist", id: playlist.id })}>{playlist.name}</button>)}</section>}
      </nav>
      <main className="tv-main">
        <div className="tv-section-heading"><div><span className="tv-eyebrow">{t.tvBrowse}</span><h1>{viewTitle}</h1></div><span className="tv-count">{visibleVideos.length.toLocaleString(language === "ar" ? "ar-EG" : "en-US")} {t.videos}</span></div>
        {error && <div className="tv-error" role="alert"><span>{error}</span><button type="button" onClick={() => void loadLibrary()}>{t.retry}</button></div>}
        {loading ? <div className="tv-empty" role="status"><span className="tv-spinner" aria-hidden="true" />{t.tvLoadingLibrary}</div> : visibleVideos.length === 0 ? <div className="tv-empty"><span className="tv-empty-mark"><Film aria-hidden="true" /></span><h2>{query ? t.noResults : t.tvNoVideos}</h2><p>{query ? t.noResultsText : t.tvNoVideosText}</p></div> : <><section className="tv-grid" aria-label={viewTitle}>{displayedVideos.map((video) => {
          const progressItem = progress[video.id], status = watchState(video.watched, progressItem);
          const statusText = t[status === "watched" ? "watched" : status === "in-progress" ? "inProgress" : "notStarted"];
          const duration = formatDuration(video.duration ?? progressItem?.duration);
          return <article className="tv-card" key={video.id}>
            <button className="tv-card-play" type="button" onClick={() => openVideo(video)} aria-label={`${t.play}: ${video.title}`}>
              <span className="tv-thumb"><img src={`https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" /><span className="tv-play-icon" aria-hidden="true">▶</span>{duration && <time className="tv-duration">{duration}</time>}</span>
              <span className="tv-card-copy"><span className="tv-card-status" data-status={status}>{statusText}</span><strong>{video.title}</strong><span className="tv-card-channel">{video.channelTitle}</span>{progressItem && <span className="tv-progress-track"><span style={{ width: `${Math.min(100, Math.max(0, progressItem.position / progressItem.duration * 100))}%` }} /></span>}</span>
            </button>
          </article>;
        })}</section>{displayedVideos.length < visibleVideos.length && <button className="tv-load-more" type="button" onClick={() => setVisibleLimit((limit) => limit + 48)}>{t.tvLoadMore}</button>}</>}
      </main>
    </div>
    <footer className="tv-footer"><span>{t.tvNetworkFooter}</span>{preferences && <span>{preferences.theme === "dark" ? t.themeDark : preferences.theme === "light" ? t.themeLight : t.themeSystem}</span>}</footer>
  </div>;
}

createRoot(document.getElementById("tv-root")!).render(<App />);
