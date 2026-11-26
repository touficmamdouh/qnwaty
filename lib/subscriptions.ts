import type { Channel, LibraryState } from "./types.ts";
import { AppError } from "./types.ts";
import { CHANNEL_ID, parseChannelInput } from "./youtube.ts";

export const SUBSCRIPTIONS_MAX_BYTES = 5_000_000;
export type SubscriptionPreview = {
  channels: Channel[];
  duplicateCount: number;
  issues: { row: number; message: string }[];
};

function csvRows(source: string): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = [];
  let cells: string[] = [], cell = "", quoted = false, closed = false;
  let line = 1, rowLine = 1;
  for (let i = 0; i <= source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === undefined) throw new AppError("علامات التنصيص في ملف CSV غير مكتملة.");
      if (ch === '"') {
        if (source[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else {
        cell += ch;
        if (ch === "\n") line++;
      }
    } else if (ch === "," || ch === "\n" || ch === "\r" || ch === undefined) {
      cells.push(cell.trim());
      cell = "";
      closed = false;
      if (ch !== ",") {
        if (cells.some(Boolean)) rows.push({cells, line:rowLine});
        if (rows.length > 10_001) throw new AppError("ملف الاشتراكات يتجاوز ١٠٬٠٠٠ صف.");
        cells = [];
        if (ch === "\r" && source[i + 1] === "\n") i++;
        line++;
        rowLine = line;
      }
    } else if (ch === '"') {
      if (cell || closed) throw new AppError(`تنسيق CSV غير صالح عند السطر ${line}.`);
      quoted = true;
    } else {
      if (closed && ch.trim()) throw new AppError(`تنسيق CSV غير صالح عند السطر ${line}.`);
      if (!closed) cell += ch;
    }
  }
  return rows;
}

export function parseSubscriptionsCsv(source: string): SubscriptionPreview {
  if (new TextEncoder().encode(source).length > SUBSCRIPTIONS_MAX_BYTES)
    throw new AppError("اختر ملف الاشتراكات CSV فقط، بحد أقصى ٥ ميجابايت.");
  const rows = csvRows(source.replace(/^\uFEFF/, ""));
  if (rows.length < 2 || rows[0].cells.length !== 3)
    throw new AppError("اختر subscriptions.csv من تصدير YouTube، بعد فك ضغط أرشيف Takeout.");
  const headings = rows[0].cells.map(c => c.toLowerCase().replace(/\s+/g, ""));
  const idColumn = headings.indexOf("channelid");
  const urlColumn = headings.indexOf("channelurl");
  const titleColumn = headings.indexOf("channeltitle");
  const columns = [idColumn,urlColumn,titleColumn].every(i => i >= 0)
    ? [idColumn,urlColumn,titleColumn] : [0,1,2];
  const result: SubscriptionPreview = {channels:[],duplicateCount:0,issues:[]};
  const seen = new Set<string>();
  for (const {cells,line} of rows.slice(1)) {
    const [id,url,title] = columns.map(i => cells[i] ?? "");
    let valid = cells.length === 3 && CHANNEL_ID.test(id) && title.length > 0 && title.length <= 500;
    try {
      const parsed = parseChannelInput(url);
      valid &&= "id" in parsed && parsed.id === id;
    } catch { valid = false; }
    if (!valid) {
      result.issues.push({row:line,message:"معرّف القناة أو رابطها أو اسمها غير صالح."});
    } else if (seen.has(id)) result.duplicateCount++;
    else { seen.add(id); result.channels.push({id,title,lastFetched:0}); }
  }
  if (!result.channels.length) throw new AppError("لم نجد قنوات صالحة. اختر ملف الاشتراكات subscriptions.csv الذي يحتوي على معرّف القناة ورابطها واسمها.");
  return result;
}

export function prepareSubscriptionImport(channels: Channel[], existing: Channel[]) {
  const existingIds = new Set(existing.map(c => c.id));
  const incoming = channels.filter(c => !existingIds.has(c.id));
  if (existingIds.size + incoming.length > 200)
    throw new AppError(`الاستيراد سيجعل مكتبتك تتجاوز حد ٢٠٠ قناة. لديك ${existingIds.size} قناة، والملف يضيف ${incoming.length} قناة جديدة. لم تُحفظ أي قناة.`);
  const data: LibraryState & {format:"qanaaty";version:1} = {
    format:"qanaaty",version:1,channels:incoming,
    videos:[],groups:[],playlists:[],memberships:[],entries:[],
  };
  return {data,existingCount:channels.length-incoming.length};
}
