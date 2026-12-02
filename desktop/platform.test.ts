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

test("desktop gateway reads and controls LAN sharing through its authenticated API", async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const enabled = {
    enabled: true,
    urls: ["http://192.168.1.10:43123/tv"],
    pairingCode: "01234567",
    pairingRequired: true,
  };
  const gateway = createPlatformGateway({
    platform: "desktop",
    fetch: async (input, init) => {
      calls.push({ path: String(input), init });
      return new Response(JSON.stringify(enabled), { status: 200 });
    },
  });

  assert.deepEqual(await gateway.getLanSharing(), enabled);
  assert.deepEqual(await gateway.setLanSharing(true, true), enabled);
  assert.deepEqual(calls.map(({ path }) => path), [
    "/api/lan-sharing",
    "/api/lan-sharing",
  ]);
  assert.equal(calls[0]?.init?.method, undefined);
  assert.equal(calls[1]?.init?.method, "POST");
  assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
    enabled: true,
    pairingRequired: true,
  });
});

test("Android gateway never calls desktop LAN sharing endpoints", async () => {
  let calls = 0;
  const gateway = createPlatformGateway({
    platform: "android",
    fetch: async () => {
      calls++;
      throw new Error("Android must not call the desktop LAN API");
    },
  });

  assert.deepEqual(await gateway.getLanSharing(), {
    enabled: false,
    urls: [],
    pairingCode: null,
    pairingRequired: false,
  });
  await assert.rejects(gateway.setLanSharing(true), /desktop only/);
  assert.equal(calls, 0);
});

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

test("Android archive actions use the native picker and preserve cancellation", async () => {
  const exported: boolean[] = [];
  const gateway = createPlatformGateway({
    platform: "android",
    native: {
      importPortable: async () => ({ cancelled: true }),
      exportPortable: async ({ includeMedia }) => {
        exported.push(includeMedia);
        return includeMedia
          ? { cancelled: false, uri: "content://provider/library.qanaaty" }
          : { cancelled: true };
      },
    },
    fetch: async () => {
      throw new Error("Android archive actions must not call HTTP");
    },
  });

  assert.equal(gateway.isAndroid, true);
  assert.equal(await gateway.importPortableFromPicker(), false);
  assert.equal(await gateway.exportPortable(false), null);
  assert.equal(
    await gateway.exportPortable(true),
    "content://provider/library.qanaaty",
  );
  assert.deepEqual(exported, [false, true]);
});

test("Android media gateway forwards playback controls and returns unsubscribe", async () => {
  const calls: unknown[][] = [];
  const listener = (_snapshot: unknown) => {};
  const handle = { remove: async () => { calls.push(["remove"]); } };
  const gateway = createPlatformGateway({
    platform: "android",
    media: {
      playVideo: async (input) => { calls.push(["playVideo", input]); return { ok: true }; },
      pause: async () => { calls.push(["pause"]); return { ok: true }; },
      seekTo: async (input) => { calls.push(["seekTo", input]); return { ok: true }; },
      setSpeed: async (input) => { calls.push(["setSpeed", input]); return { ok: true }; },
      setPresentation: async (input) => { calls.push(["setPresentation", input]); return { ok: true }; },
      setPlayerBounds: async (input) => { calls.push(["setPlayerBounds", input]); return { ok: true }; },
      getPlaybackState: async () => ({
        id: "dQw4w9WgXcQ", title: "Video", position: 12, duration: 60,
        bufferedPosition: 24, isPlaying: true, playbackState: 3, height: 360, quality: 360,
        speed: 1, offline: false, error: null,
      }),
      attachPlayerView: async () => { calls.push(["attachPlayerView"]); return { attached: true }; },
      stop: async () => { calls.push(["stop"]); return { ok: true }; },
      enterPictureInPicture: async () => ({ entered: true }),
      supportsPictureInPicture: async () => { calls.push(["supportsPictureInPicture"]); return { supported: true }; },
      addListener: async (event, callback) => {
        calls.push(["addListener", event, callback]);
        return handle;
      },
    },
    fetch: async () => { throw new Error("Android media must not use HTTP."); },
  });
  const source = {
    src: "https://rr1---sn.googlevideo.com/videoplayback?expire=1800003600",
    height: 360, offline: false, headers: { "User-Agent": "Qanaaty" },
  };

  await gateway.playNativeVideo({
    id: "dQw4w9WgXcQ", title: "Video", source, quality: 360,
    startPosition: 12, speed: 1.25, playWhenReady: true,
  });
  await gateway.pauseNativePlayback();
  await gateway.seekNativePlayback(20);
  await gateway.setNativePlaybackSpeed(1.5);
  await gateway.setNativePresentation("mini");
  await gateway.setNativePlayerBounds({ left: 1, top: 2, width: 300, height: 169, visible: true });
  assert.equal((await gateway.getNativePlaybackState())?.position, 12);
  assert.equal(await gateway.attachNativePlayerView(), true);
  assert.equal(await gateway.enterNativePictureInPicture(), true);
  assert.equal(await gateway.nativePictureInPictureSupported(), true);
  const unsubscribe = await gateway.addNativePlaybackListener(listener);
  unsubscribe();
  await gateway.stopNativePlayback();

  assert.deepEqual(calls.map(([name]) => name), [
    "playVideo", "pause", "seekTo", "setSpeed", "setPresentation",
    "setPlayerBounds", "attachPlayerView", "supportsPictureInPicture", "addListener", "remove", "stop",
  ]);
  assert.deepEqual(calls[0], ["playVideo", {
    id: "dQw4w9WgXcQ", title: "Video", source, quality: 360,
    startPosition: 12, speed: 1.25, playWhenReady: true,
  }]);
});

test("Android Takeout picker returns CSV text without importing it", async () => {
  let imports = 0;
  const selected = {
    cancelled: false,
    name: "subscriptions.csv",
    text: "Channel Id,Channel Url,Channel Title\n",
  };
  const gateway = createPlatformGateway({
    platform: "android",
    native: {
      pickTakeoutCsv: async () => selected,
      mutateLibrary: async () => {
        imports++;
        throw new Error("Import requires explicit confirmation");
      },
    },
    fetch: async () => {
      throw new Error("Android CSV selection must not call HTTP");
    },
  });

  assert.deepEqual(await gateway.pickTakeoutCsv(), {
    name: "subscriptions.csv",
    text: selected.text,
  });
  assert.equal(imports, 0);
});

test("Android Takeout picker cancellation stays silent", async () => {
  const gateway = createPlatformGateway({
    platform: "android",
    native: { pickTakeoutCsv: async () => ({ cancelled: true }) },
    fetch: async () => {
      throw new Error("Android CSV picker must not call HTTP");
    },
  });

  assert.equal(await gateway.pickTakeoutCsv(), null);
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
