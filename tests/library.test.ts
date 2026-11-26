import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import {
  loadLibrary,
  mutateLibrary,
  saveChannel,
  validateImport,
} from "../lib/library.ts";
import type { Database } from "../lib/types.ts";
import { parseSubscriptionsCsv, prepareSubscriptionImport } from "../lib/subscriptions.ts";

function database(): Database {
  const sql = new DatabaseSync(":memory:");
  for (const name of readdirSync(new URL("../drizzle/", import.meta.url))
    .filter((n) => n.endsWith(".sql"))
    .sort())
    sql.exec(
      readFileSync(new URL("../drizzle/" + name, import.meta.url), "utf8"),
    );
  const prepare = (query: string) => {
    const statement = sql.prepare(query);
    let params: any[] = [];
    const api = {
      bind(...values: any[]) {
        params = values;
        return api;
      },
      async all() {
        return { results: statement.all(...params) };
      },
      async first() {
        return statement.get(...params) ?? null;
      },
      async run() {
        statement.run(...params);
        return { success: true };
      },
    };
    return api;
  };
  return {
    prepare,
    async batch(statements: any[]) {
      sql.exec("BEGIN");
      try {
        const out = [];
        for (const statement of statements) out.push(await statement.run());
        sql.exec("COMMIT");
        return out;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  } as Database;
}
const channel = {
  id: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
  title: "Google Developers",
  videos: [
    {
      id: "M7lc1UVf-VE",
      title: "Example",
      channelId: "UC_x5XG1OV2P6uZZ5FSM9Ttw",
      channelTitle: "Google Developers",
      publishedAt: "2026-11-20T10:00:00Z",
    },
  ],
};

test("subscription imports merge twice without losing flags, titles or owner isolation", async () => {
  const db = database();
  await saveChannel(db,"a",channel);
  await mutateLibrary(db,"a",{type:"video.flags",id:channel.videos[0].id,watched:true,watchLater:true});
  const csv = `Channel Id,Channel Url,Channel Title\n${channel.id},https://youtube.com/channel/${channel.id},Renamed in export\nUC-lHJZR3Gqxm24_Vd_AJ5Yw,https://youtube.com/channel/UC-lHJZR3Gqxm24_Vd_AJ5Yw,Imported channel`;
  const parsed = parseSubscriptionsCsv(csv);
  const plan = prepareSubscriptionImport(parsed.channels,(await loadLibrary(db,"a")).channels);
  await mutateLibrary(db,"a",{type:"import",data:plan.data});
  await mutateLibrary(db,"a",{type:"import",data:plan.data});
  const result = await loadLibrary(db,"a");
  assert.equal(result.channels.length,2);
  assert.equal(result.channels.find(c=>c.id===channel.id)?.title,"Google Developers");
  assert.equal(result.videos[0].watched,true);
  assert.equal(result.videos[0].watchLater,true);
  assert.equal((await loadLibrary(db,"b")).channels.length,0);
});

test("deduplicates refreshes and preserves watched and saved state across reads", async () => {
  const db = database();
  await saveChannel(db, "owner-a", channel);
  await mutateLibrary(db, "owner-a", {
    type: "video.flags",
    id: channel.videos[0].id,
    watched: true,
    watchLater: true,
  });
  await saveChannel(db, "owner-a", channel);
  const first = await loadLibrary(db, "owner-a");
  const second = await loadLibrary(db, "owner-a");
  assert.equal(first.videos.length, 1);
  assert.equal(second.videos[0].watched, true);
  assert.equal(second.videos[0].watchLater, true);
  assert.equal((await loadLibrary(db, "owner-b")).videos.length, 0);
});

test("groups and playlists cannot reference or mutate records from another owner", async () => {
  const db = database();
  await saveChannel(db, "a", channel);
  await mutateLibrary(db, "a", { type: "group.create", name: "Development" });
  await mutateLibrary(db, "a", { type: "playlist.create", name: "Learn" });
  const a = await loadLibrary(db, "a");
  await assert.rejects(
    mutateLibrary(db, "b", {
      type: "group.rename",
      id: a.groups[0].id,
      name: "Stolen",
    }),
  );
  await assert.rejects(
    mutateLibrary(db, "b", {
      type: "playlist.entry",
      playlistId: a.playlists[0].id,
      videoId: channel.videos[0].id,
      saved: true,
    }),
  );
  await assert.rejects(
    mutateLibrary(db, "a", {
      type: "channel.groups",
      id: channel.id,
      groupIds: ["missing"],
    }),
  );
  assert.equal((await loadLibrary(db, "a")).groups[0].name, "Development");
  await mutateLibrary(db, "a", {
    type: "channel.groups",
    id: channel.id,
    groupIds: [a.groups[0].id],
  });
  await mutateLibrary(db, "a", {
    type: "playlist.entry",
    playlistId: a.playlists[0].id,
    videoId: channel.videos[0].id,
    saved: true,
  });
  const updated = await loadLibrary(db, "a");
  assert.equal(updated.memberships.length, 1);
  assert.equal(updated.entries.length, 1);
});

test("validates backups before merging and ignores exported owner identity", async () => {
  const db = database();
  await saveChannel(db, "a", channel);
  const a = await loadLibrary(db, "a");
  const backup = { format: "qanaaty", version: 1, ...a };
  assert.doesNotThrow(() => validateImport(backup));
  await mutateLibrary(db, "b", { type: "import", data: backup });
  assert.equal((await loadLibrary(db, "b")).videos.length, 1);
  assert.throws(() =>
    validateImport({
      ...backup,
      memberships: [{ groupId: "missing", channelId: channel.id }],
    }),
  );
  await assert.rejects(
    mutateLibrary(db, "b", {
      type: "import",
      data: { ...backup, videos: [{ ...a.videos[0], id: "../bad" }] },
    }),
  );
  assert.equal((await loadLibrary(db, "b")).videos.length, 1);
});
