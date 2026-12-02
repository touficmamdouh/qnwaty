import { useEffect, useRef, useState } from "react";
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import type { Video } from "../lib/types.ts";
import { dictionary, type Language } from "./i18n.ts";
import { buildTvYouTubeEmbedUrl } from "./tv-youtube.ts";
import {
  formatPlaybackTime,
  seekPlayerTo,
  setPlayerVolume,
} from "./tv-playback-controls.ts";

type YouTubePlayerInstance = {
  destroy(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getIframe(): HTMLIFrameElement;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getVolume(): number;
  setVolume(volume: number): void;
  isMuted(): boolean;
  mute(): void;
  unMute(): void;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates(): number[];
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
        onError: () => void;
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
      const previousReady = page.onYouTubeIframeAPIReady;
      const script = document.createElement("script");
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

export function TvYouTubePlayer({
  video,
  language,
  startAt,
  onProgress,
  onError,
}: {
  video: Video;
  language: Language;
  startAt: number;
  onProgress: (id: string, position: number, duration: number, force?: boolean) => void;
  onError: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const playerRef = useRef<YouTubePlayerInstance | null>(null);
  const seeking = useRef(false);
  const seekDraft = useRef(0);
  const onProgressRef = useRef(onProgress);
  const onErrorRef = useRef(onError);
  const [initialStart] = useState(startAt);
  const [ready, setReady] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [availableRates, setAvailableRates] = useState<number[]>([1]);
  const t = dictionary(language);
  onProgressRef.current = onProgress;
  onErrorRef.current = onError;

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    let player: YouTubePlayerInstance | undefined;
    let interval = 0;
    let ready = false;
    let cancelled = false;

    const syncControls = (target: YouTubePlayerInstance, api: YouTubeIframeApi) => {
      const nextDuration = target.getDuration();
      const nextTime = target.getCurrentTime();
      setReady(true);
      if (Number.isFinite(nextDuration) && nextDuration > 0) setDuration(nextDuration);
      if (!seeking.current && Number.isFinite(nextTime) && nextTime >= 0) setCurrentTime(nextTime);
      setVolume(target.getVolume());
      setMuted(target.isMuted());
      setPlaying(target.getPlayerState() === api.PlayerState.PLAYING);
      const rates = target.getAvailablePlaybackRates().filter((rate) => Number.isFinite(rate) && rate > 0);
      setAvailableRates(rates.length ? rates : [1]);
      setPlaybackRate(target.getPlaybackRate());
    };

    const save = (force = false) => {
      if (!ready || !player) return;
      const position = player.getCurrentTime();
      const duration = player.getDuration();
      if (duration > 0 && Number.isFinite(position))
        onProgressRef.current(video.id, position, duration, force);
    };

    void loadYouTubeIframeApi()
      .then((api) => {
        if (cancelled) return;
        player = new api.Player(iframe, {
          events: {
            onReady(event) {
              if (cancelled) {
                event.target.destroy();
                return;
              }
              ready = true;
              playerRef.current = event.target;
              event.target.getIframe().title = `${dictionary(language).youtubePlayer}: ${video.title}`;
              syncControls(event.target, api);
              save(true);
              interval = window.setInterval(() => {
                syncControls(event.target, api);
                if (event.target.getPlayerState() === api.PlayerState.PLAYING) save();
              }, 1000);
            },
            onStateChange(event) {
              if (cancelled) return;
              syncControls(event.target, api);
              if (
                event.data === api.PlayerState.PAUSED ||
                event.data === api.PlayerState.ENDED
              )
                save(true);
            },
            onError() {
              if (!cancelled) onErrorRef.current();
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) onErrorRef.current();
      });

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      save(true);
      playerRef.current = null;
      setReady(false);
      player?.destroy();
    };
  }, [video.id, video.title, language]);

  const skip = (seconds: number) => {
    const player = playerRef.current;
    if (player) setCurrentTime(seekPlayerTo(player, player.getCurrentTime() + seconds));
  };

  const togglePlayback = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.getPlayerState() === 1) player.pauseVideo();
    else player.playVideo();
  };

  const changeVolume = (nextVolume: number) => {
    const player = playerRef.current;
    if (!player) return;
    const next = setPlayerVolume(player, nextVolume);
    setVolume(next);
    if (next > 0 && player.isMuted()) {
      player.unMute();
      setMuted(false);
    }
  };

  const toggleMute = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isMuted()) {
      player.unMute();
      setMuted(false);
    } else {
      player.mute();
      setMuted(true);
    }
  };

  const changePlaybackRate = (nextRate: number) => {
    const player = playerRef.current;
    if (!player) return;
    player.setPlaybackRate(nextRate);
    setPlaybackRate(nextRate);
  };

  const finishSeek = () => {
    if (!seeking.current) return;
    const player = playerRef.current;
    if (player) setCurrentTime(seekPlayerTo(player, seekDraft.current, true));
    seeking.current = false;
  };

  return (
    <div className="tv-youtube-shell">
      <iframe
        ref={frame}
        title={`${t.youtubePlayer}: ${video.title}`}
        src={buildTvYouTubeEmbedUrl(video.id, language, initialStart, window.location.origin)}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; gyroscope; clipboard-write; web-share"
        allowFullScreen
      />
      <div className="tv-playback-controls" role="group" aria-label={t.youtubePlayer}>
        <div className="tv-progress-control">
          <span>{formatPlaybackTime(currentTime)}</span>
          <input
            type="range"
            min="0"
            max={Math.max(1, duration)}
            step="1"
            value={Math.min(currentTime, duration || 0)}
            aria-label={t.playbackPosition}
            disabled={!ready || duration <= 0}
            onPointerDown={() => { seeking.current = true; }}
            onKeyDown={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key))
                seeking.current = true;
            }}
            onChange={(event) => {
              const target = playerRef.current;
              const position = Number(event.currentTarget.value);
              seeking.current = true;
              seekDraft.current = position;
              setCurrentTime(position);
              if (target) seekPlayerTo(target, position, false);
            }}
            onPointerUp={finishSeek}
            onKeyUp={finishSeek}
            onBlur={finishSeek}
          />
          <span>{formatPlaybackTime(duration)}</span>
        </div>
        <div className="tv-control-row">
          <div className="tv-control-group">
            <button type="button" aria-label={t.skipBackward} title={t.skipBackward} disabled={!ready} onClick={() => skip(-10)}><SkipBack aria-hidden="true" /></button>
            <button type="button" aria-label={playing ? t.pause : t.play} title={playing ? t.pause : t.play} disabled={!ready} onClick={togglePlayback}>{playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}</button>
            <button type="button" aria-label={t.skipForward} title={t.skipForward} disabled={!ready} onClick={() => skip(10)}><SkipForward aria-hidden="true" /></button>
          </div>
          <div className="tv-volume-control">
            <button type="button" aria-label={muted || volume === 0 ? t.unmute : t.mute} title={muted || volume === 0 ? t.unmute : t.mute} disabled={!ready} onClick={toggleMute}>{muted || volume === 0 ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}</button>
            <input type="range" min="0" max="100" step="1" value={volume} aria-label={t.volumeLabel} disabled={!ready} onChange={(event) => changeVolume(Number(event.currentTarget.value))} />
          </div>
          <label className="tv-speed-control">
            <span>{t.speed}</span>
            <select value={playbackRate} aria-label={t.speed} disabled={!ready} onChange={(event) => changePlaybackRate(Number(event.currentTarget.value))}>
              {availableRates.map((rate) => <option value={rate} key={rate}>{rate}×</option>)}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
