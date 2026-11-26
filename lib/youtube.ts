import { AppError } from "./types.ts";
import type { ChannelResult, VideoInput } from "./types.ts";

export const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
type Options = {
  fetcher?: typeof fetch;
  apiKey?: string;
  pageToken?: string;
  history?: boolean;
};

function youtubeUrl(input: string, short = false): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new AppError("أدخل رابط YouTube صحيحًا.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(HOSTS.has(url.hostname) || (short && url.hostname === "youtu.be"))
  )
    throw new AppError("استخدم رابط HTTPS من YouTube فقط.");
  return url;
}
export function parseChannelInput(
  raw: string,
): { id: string } | { handle: string } {
  const input = raw.trim();
  if (CHANNEL_ID.test(input)) return { id: input };
  if (/^@[\p{L}\p{N}_.-]{3,30}$/u.test(input)) return { handle: input };
  const url = youtubeUrl(input);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "channel" && CHANNEL_ID.test(parts[1] ?? ""))
    return { id: parts[1] };
  let handle: string;
  try {
    handle = decodeURIComponent(parts[0] ?? "");
  } catch {
    throw new AppError("رابط القناة غير صحيح.");
  }
  if (/^@[\p{L}\p{N}_.-]{3,30}$/u.test(handle)) return { handle };
  throw new AppError(
    "أضف رابط القناة بصيغة youtube.com/@name أو معرّف يبدأ بـ UC.",
  );
}
export function parseVideoInput(raw: string): string {
  const input = raw.trim();
  if (VIDEO_ID.test(input)) return input;
  const url = youtubeUrl(input, true),
    parts = url.pathname.split("/").filter(Boolean);
  const id =
    url.hostname === "youtu.be"
      ? parts[0]
      : parts[0] === "watch"
        ? url.searchParams.get("v")
        : ["shorts", "live", "embed"].includes(parts[0])
          ? parts[1]
          : null;
  if (!id || !VIDEO_ID.test(id)) throw new AppError("رابط الفيديو غير صحيح.");
  return id;
}
function unescape(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(
      /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
      (match, key: string) => {
        if (key[0] === "#") {
          const n =
            key[1]?.toLowerCase() === "x"
              ? parseInt(key.slice(2), 16)
              : parseInt(key.slice(1), 10);
          return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
            ? String.fromCodePoint(n)
            : "";
        }
        return (
          (
            { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<
              string,
              string
            >
          )[key.toLowerCase()] ?? match
        );
      },
    )
    .trim();
}
function tag(xml: string, name: string): string {
  return unescape(
    new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`).exec(
      xml,
    )?.[1] ?? "",
  );
}
export function parseFeed(xml: string, id: string): ChannelResult {
  const sourceId = tag(xml, "yt:channelId");
  if (
    !xml.includes("<feed") ||
    !CHANNEL_ID.test(id) ||
    (sourceId && sourceId !== id && sourceId !== id.slice(2))
  )
    throw new AppError(
      "لم يُرجع YouTube موجزًا صالحًا للقناة. حاول مرة أخرى.",
      502,
    );
  const title = tag(xml, "title") || id,
    videos: VideoInput[] = [];
  for (const match of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g)) {
    const item = match[1],
      videoId = tag(item, "yt:videoId"),
      published = tag(item, "published");
    if (!VIDEO_ID.test(videoId) || !Number.isFinite(Date.parse(published)))
      continue;
    videos.push({
      id: videoId,
      title: tag(item, "title") || videoId,
      channelId: id,
      channelTitle: tag(item, "name") || title,
      publishedAt: new Date(published).toISOString(),
    });
  }
  return { id, title, videos };
}
async function getText(url: URL, options: Options): Promise<string> {
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
      headers: {
        Accept: "application/atom+xml, application/json, text/html",
        "User-Agent": "Qanaaty/1.0",
      },
    });
  } catch {
    throw new AppError(
      "تعذّر الاتصال بـ YouTube. مكتبتك محفوظة؛ حاول مرة أخرى.",
      502,
    );
  }
  if (!response.ok)
    throw new AppError(
      response.status === 403
        ? "رفض YouTube الطلب أو انتهت حصة API. حاول لاحقًا."
        : "تعذّر تحميل بيانات YouTube. تحقق من القناة وحاول مرة أخرى.",
      502,
    );
  if (!response.body) throw new AppError("استجابة YouTube فارغة.", 502);
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let size = 0,
    body = "";
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 3_000_000) {
        await reader.cancel();
        throw new AppError("استجابة المصدر أكبر من الحد المسموح.", 502);
      }
      body += decoder.decode(next.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return body + decoder.decode();
}
async function api(
  resource: string,
  params: Record<string, string>,
  options: Options,
) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  url.search = new URLSearchParams({
    ...params,
    key: options.apiKey!,
  }).toString();
  try {
    return JSON.parse(await getText(url, options));
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("تعذّر قراءة بيانات API.", 502);
  }
}
export async function fetchChannel(
  input: string,
  options: Options = {},
): Promise<ChannelResult> {
  const parsed = parseChannelInput(input);
  let id = "id" in parsed ? parsed.id : "",
    title = id;
  if (options.apiKey) {
    const data = await api(
      "channels",
      {
        part: "snippet,contentDetails",
        ...("id" in parsed ? { id: parsed.id } : { forHandle: parsed.handle }),
      },
      options,
    );
    const item = data.items?.[0];
    if (!item || !CHANNEL_ID.test(item.id))
      throw new AppError("القناة غير موجودة أو غير متاحة.");
    id = item.id;
    title = String(item.snippet?.title || id);
    if (options.history) {
      if (
        options.pageToken &&
        !/^[A-Za-z0-9_=-]{1,512}$/.test(options.pageToken)
      )
        throw new AppError("رمز الصفحة غير صالح.");
      const page = await api(
        "playlistItems",
        {
          part: "snippet",
          playlistId: item.contentDetails.relatedPlaylists.uploads,
          maxResults: "50",
          ...(options.pageToken ? { pageToken: options.pageToken } : {}),
        },
        options,
      );
      return {
        id,
        title,
        nextPage: page.nextPageToken,
        videos: (page.items ?? []).flatMap((entry: any) => {
          const s = entry.snippet,
            vid = s?.resourceId?.videoId;
          return VIDEO_ID.test(vid ?? "") &&
            Number.isFinite(Date.parse(s?.publishedAt))
            ? [
                {
                  id: vid,
                  title: String(s.title),
                  channelId: id,
                  channelTitle: title,
                  publishedAt: new Date(s.publishedAt).toISOString(),
                },
              ]
            : [];
        }),
      };
    }
  } else if ("handle" in parsed) {
    const html = await getText(
      new URL("https://www.youtube.com/" + encodeURIComponent(parsed.handle)),
      options,
    );
    id =
      /"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/.exec(html)?.[1] ??
      /<link[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/.exec(
        html,
      )?.[1] ??
      /<meta[^>]+itemprop="channelId"[^>]+content="(UC[A-Za-z0-9_-]{22})"/.exec(html)?.[1] ??
      "";
    if (!CHANNEL_ID.test(id))
      throw new AppError(
        "تعذّر معرفة معرّف القناة من الاسم. استخدم رابط youtube.com/channel/UC… أو معرّف القناة.",
      );
  }
  const result = parseFeed(
    await getText(
      new URL(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`),
      options,
    ),
    id,
  );
  return { ...result, title: result.title || title };
}
export async function fetchVideo(
  input: string,
  options: Options = {},
): Promise<VideoInput> {
  const id = parseVideoInput(input),
    url = new URL("https://www.youtube.com/oembed");
  url.search = new URLSearchParams({
    url: `https://www.youtube.com/watch?v=${id}`,
    format: "json",
  }).toString();
  let result;
  try {
    result = JSON.parse(await getText(url, options));
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("تعذّر قراءة بيانات الفيديو.", 502);
  }
  if (typeof result.title !== "string")
    throw new AppError("الفيديو غير متاح.", 502);
  let channelId: string | null = null;
  try {
    const channel = parseChannelInput(result.author_url);
    if ("id" in channel) channelId = channel.id;
  } catch {
    /* Older author URLs may not contain a channel ID. */
  }
  return {
    id,
    title: result.title.slice(0, 500),
    channelId,
    channelTitle: String(result.author_name ?? "YouTube").slice(0, 200),
    publishedAt: new Date().toISOString(),
  };
}
