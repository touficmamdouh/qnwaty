import test from "node:test";
import assert from "node:assert/strict";
import * as media from "./media.ts";

test("stream proxy follows Google video CDN redirects and preserves byte ranges", async () => {
  assert.equal(typeof media.fetchStream, "function");
  const calls: { url: string; options: RequestInit }[] = [];
  let cancelled = false;
  const request = async (url: string, options: RequestInit) => {
    calls.push({ url, options });
    if (calls.length === 1)
      return new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
        {
          status: 302,
          headers: {
            location: "https://rr2.googlevideo.com/videoplayback?token=test",
          },
        },
      );
    return new Response("video bytes", {
      status: 206,
      headers: { "content-range": "bytes 1024-1034/4096" },
    });
  };
  const signal = new AbortController().signal;
  const result = await media.fetchStream(
    {
      url: "https://rr1.googlevideo.com/videoplayback",
      headers: { "User-Agent": "fixture" },
    },
    "bytes=1024-",
    signal,
    request,
  );
  assert.equal(result.status, 206);
  assert.equal(await result.text(), "video bytes");
  assert.equal(cancelled, true);
  assert.equal(calls.length, 2);
  for (const { options } of calls) {
    assert.deepEqual(options.headers, {
      "User-Agent": "fixture",
      Range: "bytes=1024-1049599",
    });
    assert.equal(options.redirect, "manual");
    assert.equal(options.signal, signal);
  }
});

test("open-ended browser ranges become bounded requests accepted by YouTube", async () => {
  let forwardedRange: string | undefined;
  await media.fetchStream(
    {
      url: "https://rr1.googlevideo.com/videoplayback",
      headers: { "User-Agent": "fixture" },
    },
    "bytes=0-",
    new AbortController().signal,
    async (_url, options) => {
      forwardedRange = new Headers(options.headers).get("Range") ?? undefined;
      return new Response("video bytes", {
        status: 206,
        headers: { "content-range": "bytes 0-1048575/4096" },
      });
    },
  );
  assert.equal(forwardedRange, "bytes=0-1048575");
});

test("stream redirects cannot escape the trusted HTTPS CDN or loop forever", async () => {
  for (const location of [
    "http://rr2.googlevideo.com/video",
    "https://evil.example/video",
    "http://127.0.0.1/private",
    "https://user:pass@rr2.googlevideo.com/video",
    "https://rr2.googlevideo.com:8443/video",
  ]) {
    let calls = 0;
    await assert.rejects(
      media.fetchStream(
        { url: "https://rr1.googlevideo.com/video", headers: {} },
        undefined,
        new AbortController().signal,
        async () => {
          calls++;
          return new Response(null, { status: 302, headers: { location } });
        },
      ),
    );
    assert.equal(calls, 1, location);
  }
  let calls = 0;
  await assert.rejects(
    media.fetchStream(
      { url: "https://rr1.googlevideo.com/video", headers: {} },
      undefined,
      new AbortController().signal,
      async () => {
        calls++;
        return new Response(null, {
          status: 307,
          headers: { location: "/video" },
        });
      },
    ),
  );
  assert.equal(calls, 4);
});
