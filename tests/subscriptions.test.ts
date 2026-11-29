import test from "node:test";
import assert from "node:assert/strict";
import { parseSubscriptionsCsv, prepareSubscriptionImport } from "../lib/subscriptions.ts";
import { validateImport } from "../lib/library.ts";

const first = "UC_x5XG1OV2P6uZZ5FSM9Ttw";
const second = "UC-lHJZR3Gqxm24_Vd_AJ5Yw";
const header = "Channel Id,Channel Url,Channel Title\r\n";
const row = (id: string, title: string) => `${id},https://www.youtube.com/channel/${id},${title}`;

test("reads Takeout BOM, quoted commas, escaped quotes and multiline Arabic titles", () => {
  const result = parseSubscriptionsCsv("\uFEFF" + header + row(first, '"قناة, عربية ""مميزة""\nللتعلم"') + "\r\n");
  assert.deepEqual(result.channels, [{id:first,title:'قناة, عربية "مميزة"\nللتعلم',lastFetched:0}]);
  assert.deepEqual(result.issues, []);
});

test("reports invalid rows and deduplicates valid channel IDs without fetching file URLs", () => {
  const result = parseSubscriptionsCsv(header + [
    row(first, "Original"), row(first, "Duplicate"),
    `not-an-id,https://youtube.com/channel/${first},Wrong ID`,
    `${second},https://evil.example/channel/${second},Wrong host`,
    `${second},https://youtube.com/channel/${first},Mismatch`,
    row(second, "Second"),
  ].join("\n"));
  assert.deepEqual(result.channels.map(c=>c.title), ["Original","Second"]);
  assert.equal(result.duplicateCount, 1);
  assert.deepEqual(result.issues.map(i=>i.row), [4,5,6]);
});

test("handles reordered English headers and localized Takeout columns in the standard order", () => {
  assert.equal(parseSubscriptionsCsv(`Channel Title,Channel ID,Channel URL\nName,${first},https://youtube.com/channel/${first}`).channels[0].id, first);
  assert.equal(parseSubscriptionsCsv(`معرّف القناة,رابط القناة,عنوان القناة\n${row(first,"عربي")}`).channels[0].title, "عربي");
});

test("rejects malformed, empty, non-subscription and excessively large input without an import", () => {
  for (const input of ["", header, header + row(first,'"unterminated'), header + row(first,'bad"quote'), header + row(first,'"title"junk'), "name,email\nA,a@example.com", header+row("bad","Invalid"), "x".repeat(5_000_001)]) {
    assert.throws(()=>parseSubscriptionsCsv(input));
  }
});

test("rejects a Takeout file with more than ten thousand data rows", () => {
  const rows = Array.from({ length: 10_001 }, (_, index) => {
    const id = `UC${String(index).padStart(22, "0")}`;
    return row(id, `Channel ${index}`);
  });

  assert.throws(() => parseSubscriptionsCsv(header + rows.join("\n")));
});

test("prepares only new channels while preserving existing titles and enforcing merged capacity", () => {
  const channels = parseSubscriptionsCsv(header + [row(first,"New title"),row(second,"New channel")].join("\n")).channels;
  const plan = prepareSubscriptionImport(channels,[{id:first,title:"Existing title",lastFetched:123}]);
  assert.equal(plan.existingCount,1);
  assert.deepEqual(plan.data.channels,[{id:second,title:"New channel",lastFetched:0}]);
  assert.doesNotThrow(()=>validateImport(plan.data));
  const existing = Array.from({length:200},(_,i)=>({id:`UC${String(i).padStart(22,"0")}`,title:"Existing",lastFetched:0}));
  assert.throws(()=>prepareSubscriptionImport(channels,existing));
  assert.equal(prepareSubscriptionImport(channels,channels).data.channels.length,0);
});
