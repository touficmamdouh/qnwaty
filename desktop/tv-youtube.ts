export function buildTvYouTubeEmbedUrl(
  videoId: string,
  language: "ar" | "en",
  startAt: number,
  origin: string,
): string {
  const parameters = new URLSearchParams({
    rel: "0",
    playsinline: "1",
    autoplay: "1",
    controls: "1",
    hl: language,
    enablejsapi: "1",
    origin,
  });
  if (Number.isFinite(startAt) && startAt > 1)
    parameters.set("start", String(Math.floor(startAt)));
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${parameters}`;
}
