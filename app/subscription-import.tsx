"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Channel } from "../lib/types";
import { parseSubscriptionsCsv, prepareSubscriptionImport, SUBSCRIPTIONS_MAX_BYTES } from "../lib/subscriptions";
import type { SubscriptionPreview } from "../lib/subscriptions";

type ImportData = ReturnType<typeof prepareSubscriptionImport>["data"];
const number = (n: number) => n.toLocaleString("ar-EG");

export default function SubscriptionImport({ channels, busy, onImport, onShowChannels }: {
  channels: Channel[];
  busy: boolean;
  onImport: (data: ImportData) => Promise<void>;
  onShowChannels: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null), errorSummary = useRef<HTMLParagraphElement>(null);
  const selection = useRef(0);
  const [preview, setPreview] = useState<SubscriptionPreview | null>(null);
  const [reading, setReading] = useState(false), [saving, setSaving] = useState(false);
  const [error, setError] = useState(""), [success, setSuccess] = useState("");
  useEffect(() => () => { selection.current++; }, []);
  const prepared = useMemo(() => {
    if (!preview) return null;
    try { return {plan:prepareSubscriptionImport(preview.channels, channels),error:""}; }
    catch (e) { return {plan:null,error:e instanceof Error ? e.message : "تعذّر تجهيز الاشتراكات."}; }
  }, [preview, channels]);

  async function read(file?: File) {
    const token = ++selection.current;
    setPreview(null); setError(""); setSuccess("");
    if (!file) { setReading(false); return; }
    setReading(true);
    try {
      if (!/\.csv$/i.test(file.name)) throw new Error("فك ضغط أرشيف Takeout، ثم اختر ملف الاشتراكات CSV الموجود بداخله.");
      if (file.size > SUBSCRIPTIONS_MAX_BYTES) throw new Error("حجم الملف يتجاوز ٥ ميجابايت. اختر ملف الاشتراكات CSV فقط.");
      const parsed = parseSubscriptionsCsv(await file.text());
      if (token === selection.current) setPreview(parsed);
    } catch (e) {
      if (token === selection.current) {
        setError(e instanceof Error ? e.message : "تعذّرت قراءة الملف. حاول مرة أخرى.");
        if (input.current) input.current.value = "";
      }
    } finally { if (token === selection.current) setReading(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!preview || saving || busy) return;
    setError(""); setSuccess("");
    try {
      const {data} = prepareSubscriptionImport(preview.channels,channels);
      if (!data.channels.length) return;
      setSaving(true);
      await onImport(data);
      setSuccess(`تم استيراد ${number(data.channels.length)} قناة. افتح القنوات واضغط «تحديث القنوات» لجلب أحدث فيديوهاتها.`);
      setPreview(null);
      if (input.current) input.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "تعذّر الاستيراد. حاول مرة أخرى.");
      requestAnimationFrame(() => errorSummary.current?.focus());
    } finally { setSaving(false); }
  }
  const disabled = busy || reading || saving;
  return <section className="subscription-import">
    <h2 id={`${id}-heading`}>استيراد اشتراكات YouTube</h2>
    <p id={`${id}-help`}>من <a href="https://takeout.google.com/takeout/custom/youtube" target="_blank" rel="noopener noreferrer">Google Takeout</a>، اختر YouTube وYouTube Music ثم «الاشتراكات» فقط. نزّل التصدير وفك ضغطه، ثم اختر ملف <bdi>subscriptions.csv</bdi>. الحد الأقصى ٢٠٠ قناة في المكتبة.</p>
    <form aria-labelledby={`${id}-heading`} action="/api/library" method="post" onSubmit={submit}>
      <label htmlFor={`${id}-file`}>ملف اشتراكات YouTube ‏(CSV)</label>
      <input ref={input} id={`${id}-file`} name="subscriptions" type="file" accept=".csv,text/csv" disabled={busy || saving} aria-describedby={`${id}-help ${id}-error`} aria-invalid={error ? true : undefined} onChange={e => void read(e.target.files?.[0])} />
      <p role="status">{reading ? "قراءة ملف الاشتراكات…" : saving ? "حفظ القنوات في حسابك…" : success}</p>
      {preview && prepared && <div className="subscription-preview">
        <p>{number(preview.channels.length)} قناة صالحة، {number(prepared.plan?.existingCount ?? preview.channels.filter(c => channels.some(existing => existing.id === c.id)).length)} موجودة بالفعل، {number(preview.duplicateCount)} مكررة داخل الملف.</p>
        <ul aria-label="عينة من القنوات في الملف">{preview.channels.slice(0,5).map(c=><li key={c.id} dir="auto">{c.title}</li>)}</ul>
        {preview.channels.length > 5 && <p>و{number(preview.channels.length-5)} قناة أخرى.</p>}
        {!!preview.issues.length && <details><summary>{number(preview.issues.length)} صف غير صالح لن يُستورد</summary><ul>{preview.issues.map(issue=><li key={issue.row}>السطر {number(issue.row)}: {issue.message}</li>)}</ul></details>}
        {prepared.error ? <p className="form-error">{prepared.error}</p> : prepared.plan && (prepared.plan.data.channels.length ? <>
          <p>تُضاف القنوات الجديدة فقط. تظل فيديوهاتك ومجموعاتك وقوائمك محفوظة.</p>
          <button className="button primary" type="submit" disabled={disabled}>استيراد {number(prepared.plan.data.channels.length)} قناة</button>
        </> : <p>كل القنوات الصالحة موجودة بالفعل في مكتبتك.</p>)}
      </div>}
      <p id={`${id}-error`} className={error ? "form-error" : undefined} role="alert" tabIndex={-1} ref={errorSummary}>{error}</p>
      {success && <button type="button" className="button secondary" disabled={busy} onClick={onShowChannels}>عرض القنوات</button>}
    </form>
  </section>;
}
