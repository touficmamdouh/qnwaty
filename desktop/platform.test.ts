import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlatformGateway } from "./platform.ts";
import { EMPTY_MANAGEMENT } from "./management-types.ts";
import type { LibraryState } from "../lib/types.ts";

const emptyState: LibraryState = {
  channels: [],
  videos: [],
  groups: [],
  playlists: [],
  memberships: [],
  entries: [],
};

test("desktop gateway keeps the existing library endpoints and response shape", async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const library = {
    state: emptyState,
    management: EMPTY_MANAGEMENT,
    apiEnabled: false,
  };
  const gateway = createPlatformGateway({
    platform: "desktop",
    getLanguage: () => "ar",
    fetch: async (input, init) => {
      calls.push({ path: String(input), init });
      return new Response(JSON.stringify(library), { status: 200 });
    },
  });

  assert.deepEqual(await gateway.loadLibrary(), library);
  const command = { type: "video.flags", id: "M7lc1UVf-VE", watched: true };
  assert.deepEqual(await gateway.mutateLibrary(command), library);
  await gateway.refreshChannels(["UC1234567890123456789012"], true);
  await gateway.importYouTubePlaylist("https://www.youtube.com/playlist?list=PL123");
  assert.deepEqual(calls.map(({ path }) => path), [
    "/api/library",
    "/api/library",
    "/api/library",
    "/api/library",
  ]);
  assert.equal(calls[0].init?.method, undefined);
  assert.equal(calls[1].init?.method, "POST");
  assert.equal(calls[1].init?.headers && (calls[1].init.headers as Record<string, string>)["X-Language"], "ar");
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), command);
  assert.deepEqual(JSON.parse(String(calls[2].init?.body)), {
    type: "refresh",
    ids: ["UC1234567890123456789012"],
    force: true,
  });
  assert.deepEqual(JSON.parse(String(calls[3].init?.body)), {
    type: "playlist.import",
    input: "https://www.youtube.com/playlist?list=PL123",
  });
});

test("Android gateway invokes its native method with the exact command and skips HTTP", async () => {
  const command = { type: "playlist.create", name: "Queue" };
  const expected = {
    state: emptyState,
    management: EMPTY_MANAGEMENT,
    apiEnabled: false,
  };
  let received: unknown;
  const gateway = createPlatformGateway({
    platform: "android",
    native: {
      mutateLibrary: async ({ command: input }) => {
        received = input;
        return expected;
      },
    },
    fetch: async () => {
      throw new Error("Android must not call the desktop HTTP API");
    },
  });

  assert.deepEqual(await gateway.mutateLibrary(command), expected);
  assert.deepEqual(received, command);
});

test("gateway errors keep useful messages from HTTP and native failures", async () => {
  const desktop = createPlatformGateway({
    platform: "desktop",
    fetch: async () =>
      new Response(JSON.stringify({ error: "Invalid video ID" }), {
        status: 400,
      }),
  });
  await assert.rejects(desktop.getPreferences(), /Invalid video ID/);

  const android = createPlatformGateway({
    platform: "android",
    native: {
      loadLibrary: async () => {
        throw { message: "تعذر فتح المكتبة" };
      },
    },
  });
  await assert.rejects(android.loadLibrary(), /تعذر فتح المكتبة/);
});
