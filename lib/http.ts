import { AppError } from "./types.ts";
import type { Database } from "./types.ts";
import {
  loadLibrary,
  mutateLibrary,
  saveChannel,
  saveVideo,
  text,
} from "./library.ts";
import { fetchChannel, fetchVideo, CHANNEL_ID } from "./youtube.ts";

type Dependencies = {
  getOwner: () => Promise<string | null>;
  getDatabase: () => Database;
  getApiKey: () => string | undefined;
  channelFetcher?: typeof fetchChannel;
  videoFetcher?: typeof fetchVideo;
};
const MUTATIONS = new Set([
  "group.create",
  "group.rename",
  "group.delete",
  "playlist.create",
  "playlist.rename",
  "playlist.delete",
  "channel.groups",
  "channel.delete",
  "video.flags",
  "playlist.entry",
  "import",
  "channel.add",
  "video.add",
  "refresh",
  "channel.history",
]);
function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
async function payload(request: Request) {
  if (
    !request.headers
      .get("Content-Type")
      ?.toLowerCase()
      .startsWith("application/json")
  )
    throw new AppError("أرسل بيانات JSON.", 415);
  if (Number(request.headers.get("Content-Length") ?? 0) > 2_000_000)
    throw new AppError("حجم النسخة يتجاوز 2 ميجابايت.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new AppError("الطلب فارغ.");
  let bytes = 0,
    body = "";
  const decoder = new TextDecoder();
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      bytes += item.value.byteLength;
      if (bytes > 2_000_000) {
        await reader.cancel();
        throw new AppError("حجم النسخة يتجاوز 2 ميجابايت.", 413);
      }
      body += decoder.decode(item.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const value = JSON.parse(body + decoder.decode());
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value;
  } catch {
    throw new AppError("البيانات المرسلة غير صالحة.");
  }
}
export function createHandlers(deps: Dependencies) {
  async function execute(request: Request, write: boolean) {
    try {
      const owner = await deps.getOwner();
      if (!owner) throw new AppError("سجّل الدخول للوصول إلى مكتبتك.", 401);
      let command: any;
      if (write) {
        const origin = request.headers.get("Origin");
        if (
          origin !== new URL(request.url).origin ||
          request.headers.get("Sec-Fetch-Site") === "cross-site"
        )
          throw new AppError("الطلب يجب أن يأتي من موقع المكتبة.", 403);
        command = await payload(request);
        if (!MUTATIONS.has(command.type))
          throw new AppError("العملية المطلوبة غير معروفة.");
      }
      const db = deps.getDatabase(),
        apiKey = deps.getApiKey();
      const warnings: string[] = [];
      const failedChannelIds: string[] = [];
      let nextPage: string | undefined;
      if (write) {
        if (command.type === "channel.add") {
          const input = text(command.input, 500);
          const state = await loadLibrary(db, owner);
          if (state.channels.length >= 200)
            throw new AppError("الحد الأقصى 200 قناة في المكتبة.");
          if (
            command.groupIds !== undefined &&
            (!Array.isArray(command.groupIds) ||
              command.groupIds.some(
                (id: unknown) => !state.groups.some((g) => g.id === id),
              ))
          )
            throw new AppError("مجموعة القناة غير موجودة.");
          const channel = await (deps.channelFetcher ?? fetchChannel)(input, {
            apiKey,
          });
          await saveChannel(db, owner, channel);
          if (command.groupIds?.length)
            await mutateLibrary(db, owner, {
              type: "channel.groups",
              id: channel.id,
              groupIds: command.groupIds,
            });
        } else if (command.type === "video.add") {
          const video = await (deps.videoFetcher ?? fetchVideo)(
            text(command.input, 500),
          );
          await saveVideo(db, owner, video);
        } else if (command.type === "refresh") {
          if (
            !Array.isArray(command.ids) ||
            command.ids.length > 3 ||
            command.ids.some(
              (id: unknown) => typeof id !== "string" || !CHANNEL_ID.test(id),
            )
          )
            throw new AppError("حدّث حتى ثلاث قنوات في الطلب الواحد.");
          const state = await loadLibrary(db, owner);
          if (
            command.ids.some(
              (id: string) => !state.channels.some((c) => c.id === id),
            )
          )
            throw new AppError("القناة غير موجودة في مكتبتك.", 404);
          await Promise.all(
            [...new Set<string>(command.ids)].map(async (id) => {
              const channel = state.channels.find((c) => c.id === id)!;
              if (
                !command.force &&
                Date.now() - channel.lastFetched < 15 * 60_000
              )
                return;
              try {
                await saveChannel(
                  db,
                  owner,
                  await (deps.channelFetcher ?? fetchChannel)(id, { apiKey }),
                );
              } catch (e) {
              failedChannelIds.push(id);
              warnings.push(
                  `${channel.title}: ${e instanceof AppError ? e.message : "تعذّر تحديث القناة؛ حاول مرة أخرى."}`,
                );
              }
            }),
          );
        } else if (command.type === "channel.history") {
          if (!apiKey)
            throw new AppError(
              "جلب الأرشيف يحتاج مفتاح YouTube API في إعدادات الاستضافة.",
            );
          const id = text(command.id, 80),
            state = await loadLibrary(db, owner);
          if (!state.channels.some((c) => c.id === id))
            throw new AppError("القناة غير موجودة في مكتبتك.", 404);
          const channel = await (deps.channelFetcher ?? fetchChannel)(id, {
            apiKey,
            history: true,
            pageToken: command.pageToken,
          });
          await saveChannel(db, owner, channel);
          nextPage = channel.nextPage;
        } else await mutateLibrary(db, owner, command);
      }
      return json({
        state: await loadLibrary(db, owner),
        apiEnabled: Boolean(apiKey),
        warnings,
        failedChannelIds,
        nextPage,
      });
    } catch (e) {
      if (e instanceof AppError) return json({ error: e.message }, e.status);
      console.error(
        "Library operation failed:",
        e instanceof Error ? e.name : "UnknownError",
      );
      return json(
        {
          error:
            "تعذّر حفظ التغيير أو تحميل المكتبة. لم نحذف بياناتك؛ حاول مرة أخرى.",
        },
        500,
      );
    }
  }
  return {
    GET: (request: Request) => execute(request, false),
    POST: (request: Request) => execute(request, true),
  };
}
