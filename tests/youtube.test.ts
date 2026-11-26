import test from "node:test";
import assert from "node:assert/strict";
import {
  parseChannelInput,
  parseVideoInput,
  parseFeed,
  fetchChannel,
} from "../lib/youtube.ts";

const channelId = "UC_x5XG1OV2P6uZZ5FSM9Ttw";
const videoId = "M7lc1UVf-VE";
const feed = `<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/"><title>Google &amp; Developers</title><yt:channelId>${channelId}</yt:channelId><entry><yt:videoId>${videoId}</yt:videoId><title>One &amp; two</title><author><name>Google Developers</name></author><published>2026-11-20T10:00:00+00:00</published></entry></feed>`;

test("accepts channel IDs and supported URLs without accepting arbitrary destinations", () => {
  assert.deepEqual(parseChannelInput(channelId), { id: channelId });
  assert.deepEqual(
    parseChannelInput(`https://www.youtube.com/channel/${channelId}`),
    { id: channelId },
  );
  assert.deepEqual(
    parseChannelInput("https://youtube.com/@GoogleDevelopers/videos"),
    { handle: "@GoogleDevelopers" },
  );
  for (const input of [
    "https://youtube.com.evil.test/channel/" + channelId,
    "https://localhost/",
    "https://user:pass@youtube.com/@test",
    "http://youtube.com/@test",
    "https://youtube.com:444/@test",
    "https://youtu.be/@test",
    "//localhost",
    "https://youtube.com/redirect?q=http://localhost",
  ]) {
    assert.throws(() => parseChannelInput(input), input);
  }
});

test("normalizes video, shorts, live and share links and rejects invalid IDs", () => {
  for (const input of [
    videoId,
    `https://youtu.be/${videoId}?t=10`,
    `https://www.youtube.com/watch?v=${videoId}`,
    `https://youtube.com/shorts/${videoId}`,
    `https://youtube.com/live/${videoId}`,
  ])
    assert.equal(parseVideoInput(input), videoId);
  for (const input of [
    "https://evil.test/watch?v=" + videoId,
    "https://youtu.be/invalid",
    "javascript:alert(1)",
    "https://youtube.com/watch?v=../../test",
  ])
    assert.throws(() => parseVideoInput(input));
});

test("parses feed entities and only valid video entries", () => {
  const result = parseFeed(feed, channelId);
  assert.equal(result.title, "Google & Developers");
  assert.equal(result.videos[0].title, "One & two");
  assert.equal(result.videos[0].id, videoId);
  assert.throws(() => parseFeed("<html>Access denied</html>", channelId));
  assert.equal(
    parseFeed(
      `<feed><title>Empty</title><yt:channelId>${channelId}</yt:channelId></feed>`,
      channelId,
    ).videos.length,
    0,
  );
});

test("accepts the shortened channel ID used at the root of live YouTube feeds", () => {
  const live = feed.replace(
    `<yt:channelId>${channelId}</yt:channelId>`,
    `<yt:channelId>${channelId.slice(2)}</yt:channelId>`,
  );
  assert.equal(parseFeed(live, channelId).videos[0].id, videoId);
});

test('handle resolution uses channel metadata before unrelated video channel IDs', async () => {
  const result = await fetchChannel('@GoogleDevelopers', { fetcher: async input => {
    const url = new URL(String(input));
    return url.pathname.startsWith('/feeds/') ? new Response(feed) : new Response(`{"video":{"channelId":"UCaaaaaaaaaaaaaaaaaaaaaa"},"metadata":{"externalId":"${channelId}"}}`);
  } });
  assert.equal(result.id, channelId);
});

test("channel fetch follows only fixed YouTube endpoints and preserves feed source errors", async () => {
  const urls: string[] = [];
  const result = await fetchChannel(channelId, {
    fetcher: async (input: string | URL | Request, init?: RequestInit) => {
      urls.push(String(input));
      assert.equal(init?.redirect, "manual");
      return new Response(feed, {
        headers: { "Content-Type": "application/atom+xml" },
      });
    },
  });
  assert.equal(result.id, channelId);
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).hostname, "www.youtube.com");
  await assert.rejects(
    fetchChannel(channelId, {
      fetcher: async () => new Response("Unavailable", { status: 503 }),
    }),
  );
});

test("works with edge fetch while refusing to follow redirects", async () => {
  const result = await fetchChannel(channelId, { fetcher: async (_input, init) => {
    if (init?.redirect !== 'manual') throw new TypeError('Edge fetch supports only manual and follow');
    return new Response(feed);
  } });
  assert.equal(result.id, channelId);
  await assert.rejects(fetchChannel(channelId, { fetcher: async (_input, init) => {
    assert.equal(init?.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: 'http://localhost/private' } });
  } }));
});
