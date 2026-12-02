import { useEffect, useRef, useState } from "react";
import type { Video } from "../lib/types.ts";
import { dictionary, type Language } from "./i18n.ts";
import { buildTvYouTubeEmbedUrl } from "./tv-youtube.ts";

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
  const onProgressRef = useRef(onProgress);
  const onErrorRef = useRef(onError);
  const [initialStart] = useState(startAt);
  onProgressRef.current = onProgress;
  onErrorRef.current = onError;

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    let player: YouTubePlayerInstance | undefined;
    let interval = 0;
    let ready = false;
    let cancelled = false;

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
              event.target.getIframe().title = `${dictionary(language).youtubePlayer}: ${video.title}`;
              save(true);
              interval = window.setInterval(() => {
                if (event.target.getPlayerState() === api.PlayerState.PLAYING)
                  save();
              }, 5000);
            },
            onStateChange(event) {
              if (cancelled) return;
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
      player?.destroy();
    };
  }, [video.id, video.title, language]);

  return (
    <iframe
      ref={frame}
      title={`${dictionary(language).youtubePlayer}: ${video.title}`}
      src={buildTvYouTubeEmbedUrl(video.id, language, initialStart, window.location.origin)}
      referrerPolicy="strict-origin-when-cross-origin"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; gyroscope; clipboard-write; web-share"
      allowFullScreen
    />
  );
}
