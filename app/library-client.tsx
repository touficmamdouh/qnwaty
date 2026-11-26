"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Play,
  Plus,
  Search,
  RefreshCw,
  Video as VideoIcon,
  Clock3,
  History,
  Folder,
  ListVideo,
  Settings2,
  Download,
  Upload,
  X,
  Check,
  Pencil,
  Trash2,
  Menu,
  LayoutGrid,
  Rows3,
  Bookmark,
  ExternalLink,
  TvMinimal,
  ChevronDown,
  CircleAlert,
} from "lucide-react";
import type { Channel, LibraryState, NamedList, Video } from "../lib/types";
import { createBackup, prepareImport } from "../lib/backup";
import SubscriptionImport from "./subscription-import";

type View = {
  kind: "feed" | "later" | "history" | "channels" | "group" | "playlist";
  id?: string;
};
type Command = Record<string, unknown>;
type ApiResponse = {
  state: LibraryState;
  apiEnabled: boolean;
  warnings?: string[];
  failedChannelIds?: string[];
  nextPage?: string;
  error?: string;
};
type Modal =
  | { kind: "channel" }
  | { kind: "video" }
  | { kind: "settings" }
  | { kind: "list"; listType: "group" | "playlist"; item?: NamedList }
  | { kind: "groups"; channel: Channel }
  | { kind: "save"; video: Video }
  | { kind: "confirm"; title: string; description: string; command: Command };
const EMPTY: LibraryState = {
  channels: [],
  videos: [],
  groups: [],
  playlists: [],
  memberships: [],
  entries: [],
};
const number = (n: number) => n.toLocaleString("ar-EG");
const date = (value: string | number) =>
  new Intl.DateTimeFormat("ar-EG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Cairo",
  }).format(new Date(value));

export default function LibraryClient({
  displayName,
}: {
  displayName: string;
}) {
  const [library, setLibrary] = useState<LibraryState>(EMPTY);
  const [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(true),
    [busyText, setBusyText] = useState("تحميل المكتبة…");
  const [notice, setNotice] = useState<{
    text: string;
    error?: boolean;
    retry?: () => void;
  } | null>(null);
  const [view, setView] = useState<View>({ kind: "feed" }),
    [query, setQuery] = useState(""),
    [channelFilter, setChannelFilter] = useState("all");
  const [sort, setSort] = useState("newest"),
    [unwatched, setUnwatched] = useState(false),
    [layout, setLayout] = useState<"grid" | "list">("grid");
  const [mobileNav, setMobileNav] = useState(false),
    [apiEnabled, setApiEnabled] = useState(false);
  const [modal, setModal] = useState<Modal | null>(null),
    [input, setInput] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [modalError, setModalError] = useState("");
  const [playing, setPlaying] = useState<string | null>(null),
    [pageToken, setPageToken] = useState<Record<string, string | null>>({});
  const modalRef = useRef<HTMLDialogElement>(null),
    playerRef = useRef<HTMLDialogElement>(null),
    fileRef = useRef<HTMLInputElement>(null),
    busyRef = useRef(false);

  async function request(command?: Command) {
    const response = await fetch("/api/library", {
      method: command ? "POST" : "GET",
      ...(command
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(command),
          }
        : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(65_000),
    });
    const result = (await response.json()) as ApiResponse;
    if (!response.ok)
      throw new Error(
        result.error || "تعذّر الوصول إلى المكتبة. حاول مرة أخرى.",
      );
    setLibrary(result.state);
    setApiEnabled(result.apiEnabled);
    setLoaded(true);
    return result;
  }
  async function load(clearNotice = true) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setBusyText("تحميل المكتبة…");
    try {
      const result = await request();
      if (clearNotice) setNotice(null);
      return result.state as LibraryState;
    } catch (e) {
      setNotice({ text: message(e), error: true, retry: () => void load() });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function refresh(channels: Channel[], force = true) {
    if (busyRef.current || !channels.length) return;
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    let failures: string[] = [],
      failedIds: string[] = [];
    try {
      for (let i = 0; i < channels.length; i += 3) {
        setBusyText(
          `تحديث القنوات ${number(Math.min(i + 3, channels.length))} من ${number(channels.length)}…`,
        );
        const data = await request({
          type: "refresh",
          ids: channels.slice(i, i + 3).map((c) => c.id),
          force,
        });
        failures = [...failures, ...(data.warnings ?? [])];
        failedIds = [...failedIds, ...(data.failedChannelIds ?? [])];
      }
      setNotice(
        failures.length
          ? {
              text: failures.join("\n"),
              error: true,
              retry: () =>
                void refresh(
                  channels.filter((c) => failedIds.includes(c.id)),
                  true,
                ),
            }
          : { text: "تم تحديث القنوات وحفظ الفيديوهات الجديدة." },
      );
    } catch (e) {
      setNotice({
        text: message(e),
        error: true,
        retry: () => void refresh(channels, force),
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    load().then((state) => {
      if (active && state) {
        const stale = state.channels.filter(
          (c) => Date.now() - c.lastFetched > 30 * 60_000,
        );
        if (stale.length) void refresh(stale, false);
      }
    });
    const focus = () => {
      if (!modalRef.current?.open && !playerRef.current?.open) void load(false);
    };
    window.addEventListener("focus", focus);
    try {
      if (localStorage.getItem("qanaaty-layout") === "list") setLayout("list");
    } catch {
      /* Display preferences are optional. */
    }
    return () => {
      active = false;
      window.removeEventListener("focus", focus);
    };
  }, []);
  useEffect(() => {
    const el = modalRef.current;
    if (modal && el && !el.open) {
      el.showModal();
      const focus = el.querySelector<HTMLInputElement>(
        'input:not([type="checkbox"]):not([type="file"])',
      );
      if (focus) focus.focus();
    } else if (!modal && el?.open) el.close();
  }, [modal]);
  useEffect(() => {
    const el = playerRef.current;
    if (playing && el && !el.open) el.showModal();
    else if (!playing && el?.open) el.close();
  }, [playing]);

  function navigate(next: View) {
    setView(next);
    setQuery("");
    setChannelFilter("all");
    setUnwatched(false);
    setMobileNav(false);
  }
  function open(next: Modal) {
    setModalError("");
    setInput(next.kind === "list" ? (next.item?.name ?? "") : "");
    setSelected(
      next.kind === "groups"
        ? library.memberships
            .filter((m) => m.channelId === next.channel.id)
            .map((m) => m.groupId)
        : next.kind === "channel" && view.kind === "group"
          ? [view.id!]
          : [],
    );
    setModal(next);
  }
  async function perform(command: Command, success?: string, close = false) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setBusyText("حفظ التغيير…");
    setModalError("");
    try {
      const data = await request(command);
      if (command.type === "channel.history")
        setPageToken((p) => ({
          ...p,
          [String(command.id)]: data.nextPage ?? null,
        }));
      if (success) setNotice({ text: success });
      if (close) setModal(null);
      if (command.type === "group.delete" || command.type === "playlist.delete")
        navigate({ kind: "feed" });
      return true;
    } catch (e) {
      if (modalRef.current?.open) setModalError(message(e));
      else
        setNotice({
          text: message(e),
          error: true,
          retry: () => void perform(command, success, close),
        });
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function toggleSelected(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    );
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!modal) return;
    if (modal.kind === "channel")
      await perform(
        { type: "channel.add", input, groupIds: selected },
        "تمت إضافة القناة إلى مكتبتك.",
        true,
      );
    if (modal.kind === "video")
      await perform(
        { type: "video.add", input },
        "تمت إضافة الفيديو إلى مكتبتك.",
        true,
      );
    if (modal.kind === "list")
      await perform(
        {
          type: `${modal.listType}.${modal.item ? "rename" : "create"}`,
          id: modal.item?.id,
          name: input,
        },
        "تم حفظ القائمة.",
        true,
      );
    if (modal.kind === "groups")
      await perform(
        { type: "channel.groups", id: modal.channel.id, groupIds: selected },
        "تم حفظ مجموعات القناة.",
        true,
      );
    if (modal.kind === "confirm")
      await perform(modal.command, "تم حفظ التغيير.", true);
  }
  async function importFile(file?: File) {
    if (!file) return;
    if (busyRef.current) return;
    if (file.size > 100_000_000) {
      setModalError("حجم النسخة يتجاوز 100 ميجابايت.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setModalError("");
    let completed = 0;
    try {
      const parts = prepareImport(JSON.parse(await file.text()));
      for (const part of parts) {
        setBusyText(
          `استيراد الجزء ${number(completed + 1)} من ${number(parts.length)}…`,
        );
        await request({ type: "import", data: part });
        completed++;
      }
      setNotice({ text: "تم دمج النسخة الاحتياطية مع مكتبتك." });
      setModal(null);
    } catch (e) {
      setModalError(
        `${message(e)}${completed ? " أعد اختيار الملف لاستكمال الاستيراد. الأجزاء المحفوظة لن تتكرر." : ""}`,
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }
  async function importSubscriptions(data: ReturnType<typeof createBackup>["parts"][number]) {
    if (busyRef.current) throw new Error("انتظر انتهاء العملية الحالية، ثم حاول مرة أخرى.");
    busyRef.current = true;
    setBusy(true);
    setBusyText("حفظ اشتراكات YouTube…");
    try {
      await request({type:"import",data});
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function exportFile() {
    const blob = new Blob([JSON.stringify(createBackup(library))], {
      type: "application/json",
    });
    if (blob.size > 100_000_000) {
      setModalError(
        "حجم النسخة يتجاوز حد الاستيراد البالغ 100 ميجابايت. تواصل لتجهيز نسخة كبيرة قبل التنزيل.",
      );
      return;
    }
    const url = URL.createObjectURL(blob),
      anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "qanaaty-backup.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function changeLayout(value: "grid" | "list") {
    setLayout(value);
    try {
      localStorage.setItem("qanaaty-layout", value);
    } catch {
      /* Library data stays on the server. */
    }
  }

  const currentList =
    view.kind === "group"
      ? library.groups.find((g) => g.id === view.id)
      : view.kind === "playlist"
        ? library.playlists.find((p) => p.id === view.id)
        : undefined;
  const title =
    view.kind === "feed"
      ? "كل الفيديوهات"
      : view.kind === "later"
        ? "المشاهدة لاحقًا"
        : view.kind === "history"
          ? "تمّت مشاهدتها"
          : view.kind === "channels"
            ? "قنواتك"
            : (currentList?.name ?? "قائمة غير موجودة");
  useEffect(() => {
    document.title = `${title} | قنواتي`;
  }, [title]);
  const visibleVideos = useMemo(() => {
    let videos = library.videos;
    if (view.kind === "later") videos = videos.filter((v) => v.watchLater);
    if (view.kind === "history") videos = videos.filter((v) => v.watched);
    if (view.kind === "group") {
      const ids = new Set(
        library.memberships
          .filter((m) => m.groupId === view.id)
          .map((m) => m.channelId),
      );
      videos = videos.filter((v) => v.channelId && ids.has(v.channelId));
    }
    if (view.kind === "playlist") {
      const ids = new Set(
        library.entries
          .filter((e) => e.playlistId === view.id)
          .map((e) => e.videoId),
      );
      videos = videos.filter((v) => ids.has(v.id));
    }
    if (channelFilter !== "all")
      videos = videos.filter((v) => v.channelId === channelFilter);
    if (unwatched) videos = videos.filter((v) => !v.watched);
    const q = query.trim().toLocaleLowerCase("ar");
    if (q)
      videos = videos.filter((v) =>
        `${v.title} ${v.channelTitle}`.toLocaleLowerCase("ar").includes(q),
      );
    return [...videos].sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title, "ar")
        : sort === "oldest"
          ? a.publishedAt.localeCompare(b.publishedAt)
          : b.publishedAt.localeCompare(a.publishedAt),
    );
  }, [library, view, query, channelFilter, unwatched, sort]);
  const visibleChannels = library.channels.filter((c) =>
    c.title.toLocaleLowerCase("ar").includes(query.toLocaleLowerCase("ar")),
  );
  const player = library.videos.find((v) => v.id === playing);
  const sideButton = (
    target: View,
    label: string,
    icon: ReactNode,
    count?: number,
  ) => (
    <button
      className={`nav-item ${view.kind === target.kind && view.id === target.id ? "active" : ""}`}
      onClick={() => navigate(target)}
      aria-current={
        view.kind === target.kind && view.id === target.id ? "page" : undefined
      }
    >
      {icon}
      <span>{label}</span>
      {count !== undefined && (
        <span className="nav-count">{number(count)}</span>
      )}
    </button>
  );
  const closeButton = (
    <button
      type="button"
      className="icon-button"
      aria-label="إغلاق النافذة"
      onClick={() => modalRef.current?.close()}
    >
      <X size={20} />
    </button>
  );
  const groupChoices = (
    <fieldset className="choice-field">
      <legend>
        مجموعات القناة <span className="muted">(اختياري)</span>
      </legend>
      {library.groups.length ? (
        library.groups.map((group) => (
          <label className="check-row" key={group.id}>
            <input
              type="checkbox"
              checked={selected.includes(group.id)}
              onChange={() => toggleSelected(group.id)}
            />
            {group.name}
          </label>
        ))
      ) : (
        <p className="muted">
          أنشئ مجموعة من القائمة الجانبية لتنظيم قنواتك حسب الموضوع.
        </p>
      )}
    </fieldset>
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#content">
        انتقل إلى المحتوى
      </a>
      <aside className={`sidebar ${mobileNav ? "mobile-open" : ""}`}>
        <header className="brand">
          <span className="brand-name">
            قنواتي<span className="brand-period">.</span>
          </span>
          <span className="brand-description">مكتبتك على الويب</span>
        </header>
        <nav aria-label="المكتبة الشخصية" className="main-nav">
          {sideButton(
            { kind: "feed" },
            "كل الفيديوهات",
            <VideoIcon size={19} />,
            library.videos.length,
          )}
          {sideButton(
            { kind: "channels" },
            "القنوات",
            <TvMinimal size={19} />,
            library.channels.length,
          )}
          {sideButton(
            { kind: "later" },
            "المشاهدة لاحقًا",
            <Clock3 size={19} />,
            library.videos.filter((v) => v.watchLater).length,
          )}
          {sideButton(
            { kind: "history" },
            "تمّت مشاهدتها",
            <History size={19} />,
          )}
        </nav>
        <div className="nav-section">
          <div className="nav-section-title">
            <h2>مجموعات القنوات</h2>
            <button
              className="side-icon"
              aria-label="إنشاء مجموعة قنوات"
              disabled={busy}
              onClick={() => open({ kind: "list", listType: "group" })}
            >
              <Plus size={17} />
            </button>
          </div>
          <nav aria-label="مجموعات القنوات">
            {library.groups.map((g) => (
              <div key={g.id}>
                {sideButton(
                  { kind: "group", id: g.id },
                  g.name,
                  <Folder size={17} />,
                )}
              </div>
            ))}
          </nav>
          {!library.groups.length && (
            <button
              className="side-hint"
              disabled={busy}
              onClick={() => open({ kind: "list", listType: "group" })}
            >
              اجمع القنوات حسب اهتماماتك
            </button>
          )}
        </div>
        <div className="nav-section">
          <div className="nav-section-title">
            <h2>قوائم المشاهدة</h2>
            <button
              className="side-icon"
              aria-label="إنشاء قائمة مشاهدة"
              disabled={busy}
              onClick={() => open({ kind: "list", listType: "playlist" })}
            >
              <Plus size={17} />
            </button>
          </div>
          <nav aria-label="قوائم المشاهدة">
            {library.playlists.map((p) => (
              <div key={p.id}>
                {sideButton(
                  { kind: "playlist", id: p.id },
                  p.name,
                  <ListVideo size={17} />,
                  library.entries.filter((e) => e.playlistId === p.id).length,
                )}
              </div>
            ))}
          </nav>
          {!library.playlists.length && (
            <button
              className="side-hint"
              disabled={busy}
              onClick={() => open({ kind: "list", listType: "playlist" })}
            >
              رتّب الفيديوهات على مزاجك
            </button>
          )}
        </div>
        <footer className="sidebar-footer">
          <button
            className="nav-item"
            onClick={() => {
              setMobileNav(false);
              open({ kind: "settings" });
            }}
          >
            <Settings2 size={18} />
            <span>الإعدادات والنسخ الاحتياطي</span>
          </button>
          <div className="account">
            <span className="account-initial" aria-hidden="true">
              {displayName.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <b title={displayName}>{displayName}</b>
              <span>مكتبة شخصية خاصة</span>
            </div>
            <a href="/signout-with-chatgpt?return_to=%2F" target="_top">
              خروج
            </a>
          </div>
        </footer>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="mobile-heading">
            <button
              className="icon-button menu-toggle"
              aria-label={mobileNav ? "إغلاق القائمة" : "فتح القائمة"}
              aria-expanded={mobileNav}
              onClick={() => setMobileNav((v) => !v)}
            >
              <Menu size={22} />
            </button>
            <span>
              المكتبة <span className="breadcrumb-separator">/</span>{" "}
              <b>{title}</b>
            </span>
          </div>
          <div className="topbar-actions">
            <button
              className="icon-button"
              title="إعادة تحميل المكتبة من حسابك"
              aria-label="إعادة تحميل المكتبة من حسابك"
              disabled={busy}
              onClick={() => void load()}
            >
              <RefreshCw size={18} className={busy ? "spinning" : ""} />
            </button>
            <span className="sync-note">محفوظة على حسابك</span>
          </div>
        </header>
        <main className="main-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">مساحتك للمشاهدة</p>
              <h1 id="content" tabIndex={-1}>
                {title}
              </h1>
              <p className="page-description">
                {view.kind === "channels"
                  ? "تابع ما يهمّك. واجمع قنواتك في مجموعات."
                  : view.kind === "later"
                    ? "كل ما احتفظت به لوقت مناسب."
                    : view.kind === "history"
                      ? "الفيديوهات التي علّمت عليها كمشاهَدة."
                      : view.kind === "group"
                        ? "قنوات تحت نفس الاهتمام، في موجز واحد."
                        : view.kind === "playlist"
                          ? "فيديوهات اخترتها لهذه القائمة."
                          : "فيديوهات من قنوات اخترتها بنفسك."}
              </p>
            </div>
            <div className="heading-actions">
              <button
                className="button secondary"
                disabled={busy || !loaded}
                onClick={() => open({ kind: "video" })}
              >
                <Plus size={17} />
                إضافة فيديو
              </button>
              <button
                className="button primary"
                disabled={busy || !loaded}
                onClick={() => open({ kind: "channel" })}
              >
                <Plus size={18} />
                إضافة قناة
              </button>
            </div>
          </div>
          <div className="library-overview">
            <span>
              <b>{number(library.channels.length)}</b> قناة تتابعها
            </span>
            <span>
              <b>{number(library.videos.length)}</b> فيديو في مكتبتك
            </span>
            <span>
              <b>{number(library.videos.filter((v) => !v.watched).length)}</b>{" "}
              لم تُشاهَد بعد
            </span>
          </div>
          <div
            className={`feedback ${notice?.error ? "error" : ""}`}
            aria-live="polite"
            aria-atomic="true"
          >
            {notice && (
              <>
                <CircleAlert size={18} />
                <span>{notice.text}</span>
                <button
                  className="icon-button"
                  aria-label="إخفاء الرسالة"
                  onClick={() => setNotice(null)}
                >
                  <X size={16} />
                </button>
                {notice.error && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => notice.retry ? notice.retry() : void load()}
                  >
                    إعادة المحاولة
                  </button>
                )}
              </>
            )}
          </div>
          {busy && (
            <div className="loading-line">
              <progress aria-label={busyText} />
              <span>{busyText}</span>
            </div>
          )}
          {currentList && (
            <div className="collection-actions">
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  open({
                    kind: "list",
                    listType: view.kind === "group" ? "group" : "playlist",
                    item: currentList,
                  })
                }
              >
                <Pencil size={15} />
                تعديل الاسم
              </button>
              <button
                className="text-button danger"
                disabled={busy}
                onClick={() =>
                  open({
                    kind: "confirm",
                    title: `حذف ${view.kind === "group" ? "المجموعة" : "القائمة"}؟`,
                    description:
                      "سيُحذف التنظيم فقط. ستبقى القنوات والفيديوهات محفوظة في مكتبتك.",
                    command: {
                      type: `${view.kind === "group" ? "group" : "playlist"}.delete`,
                      id: currentList.id,
                    },
                  })
                }
              >
                <Trash2 size={15} />
                حذف
              </button>
              {view.kind === "group" && (
                <button
                  className="text-button"
                  onClick={() => navigate({ kind: "channels" })}
                >
                  تنظيم قنوات المجموعة
                </button>
              )}
            </div>
          )}
          <div className="content-toolbar">
            <label className="search-field">
              <Search size={19} />
              <span className="sr-only">
                {view.kind === "channels"
                  ? "ابحث في قنواتك"
                  : "ابحث في فيديوهات مكتبتك"}
              </span>
              <input
                type="search"
                value={query}
                placeholder={
                  view.kind === "channels"
                    ? "ابحث في قنواتك…"
                    : "ابحث في فيديوهات مكتبتك…"
                }
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="toolbar-filters">
              {view.kind !== "channels" && (
                <>
                  <label className="select-field">
                    <span className="sr-only">تصفية حسب القناة</span>
                    <select
                      value={channelFilter}
                      onChange={(e) => setChannelFilter(e.target.value)}
                    >
                      <option value="all">كل القنوات</option>
                      {library.channels.map((c) => (
                        <option value={c.id} key={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} />
                  </label>
                  <label className="select-field">
                    <span className="sr-only">ترتيب الفيديوهات</span>
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="newest">الأحدث أولًا</option>
                      <option value="oldest">الأقدم أولًا</option>
                      <option value="title">حسب العنوان</option>
                    </select>
                    <ChevronDown size={14} />
                  </label>
                </>
              )}
              <button
                className="button compact"
                disabled={busy || !library.channels.length}
                aria-label="تحديث القنوات"
                onClick={() => void refresh(library.channels)}
              >
                <RefreshCw size={16} />
                <span>تحديث القنوات</span>
              </button>
            </div>
          </div>
          {view.kind !== "channels" && (
            <div className="results-row">
              <span>{number(visibleVideos.length)} فيديو</span>
              <div>
                <button
                  className={`filter-button ${unwatched ? "selected" : ""}`}
                  aria-pressed={unwatched}
                  onClick={() => setUnwatched((v) => !v)}
                >
                  غير المشاهَد فقط
                </button>
                <div className="layout-switch">
                  <button
                    className="icon-button"
                    aria-label="عرض شبكة"
                    aria-pressed={layout === "grid"}
                    onClick={() => changeLayout("grid")}
                  >
                    <LayoutGrid size={17} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="عرض قائمة"
                    aria-pressed={layout === "list"}
                    onClick={() => changeLayout("list")}
                  >
                    <Rows3 size={17} />
                  </button>
                </div>
              </div>
            </div>
          )}
          {!loaded ? (
            <div className="empty-state">
              <h2>{busy ? "بنجهّز مكتبتك…" : "تعذّر تحميل المكتبة"}</h2>
              <p>
                {busy
                  ? "لحظات وتظهر قنواتك وقوائمك المحفوظة."
                  : "تحقق من اتصالك، ثم أعد المحاولة."}
              </p>
              {!busy && (
                <button className="button primary" onClick={() => void load()}>
                  إعادة المحاولة
                </button>
              )}
            </div>
          ) : view.kind === "channels" ? (
            <div className="channel-list">
              {visibleChannels.map((c) => (
                <article className="channel-row" key={c.id}>
                  <span className="channel-monogram" aria-hidden="true">
                    {c.title.slice(0, 1)}
                  </span>
                  <div className="channel-info">
                    <h2 dir="auto">{c.title}</h2>
                    <p>
                      {number(
                        library.videos.filter((v) => v.channelId === c.id)
                          .length,
                      )}{" "}
                      فيديو محفوظ <span>· {c.lastFetched ? `آخر تحديث ${date(c.lastFetched)}` : "لم تُحدّث بعد"}</span>
                    </p>
                    <div className="membership-labels">
                      {library.memberships
                        .filter((m) => m.channelId === c.id)
                        .map((m) => (
                          <span key={m.groupId}>
                            {
                              library.groups.find((g) => g.id === m.groupId)
                                ?.name
                            }
                          </span>
                        ))}
                    </div>
                  </div>
                  <div className="channel-actions">
                    <button
                      className="button compact"
                      disabled={busy}
                      onClick={() => {
                        navigate({ kind: "feed" });
                        setChannelFilter(c.id);
                      }}
                    >
                      الفيديوهات
                    </button>
                    <button
                      className="button compact"
                      disabled={busy}
                      onClick={() => open({ kind: "groups", channel: c })}
                    >
                      <Folder size={15} />
                      المجموعات
                    </button>
                    <a
                      className="icon-button"
                      aria-label={`فتح قناة ${c.title} على YouTube`}
                      href={`https://www.youtube.com/channel/${c.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={17} />
                    </a>
                    <button
                      className="icon-button danger"
                      aria-label={`إلغاء متابعة ${c.title}`}
                      disabled={busy}
                      onClick={() =>
                        open({
                          kind: "confirm",
                          title: "إلغاء متابعة القناة؟",
                          description: `لن نجلب فيديوهات جديدة من ${c.title}. ستبقى الفيديوهات المحفوظة في مكتبتك.`,
                          command: { type: "channel.delete", id: c.id },
                        })
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                    {apiEnabled && (
                      <button
                        className="text-button"
                        disabled={busy || pageToken[c.id] === null}
                        onClick={() =>
                          void perform(
                            {
                              type: "channel.history",
                              id: c.id,
                              pageToken: pageToken[c.id],
                            },
                            "تم حفظ صفحة من أرشيف القناة.",
                          )
                        }
                      >
                        {pageToken[c.id] === null
                          ? "اكتمل الأرشيف"
                          : pageToken[c.id]
                            ? "جلب المزيد من الأرشيف"
                            : "جلب أرشيف القناة"}
                      </button>
                    )}
                  </div>
                </article>
              ))}
              {!visibleChannels.length && (
                <Empty
                  icon={<TvMinimal size={34} />}
                  title={query ? "مفيش قناة بالاسم ده" : "أول قناة، أول خطوة"}
                  description={
                    query
                      ? "جرّب اسمًا آخر أو امسح البحث."
                      : "أضف رابط قناة على YouTube. هنحفظ أحدث فيديوهاتها هنا، وتقدر تنظّمها في مجموعات."
                  }
                  action={
                    !query ? (
                      <button
                        className="button primary"
                        disabled={busy}
                        onClick={() => open({ kind: "channel" })}
                      >
                        <Plus size={18} />
                        إضافة قناة
                      </button>
                    ) : (
                      <button
                        className="button secondary"
                        onClick={() => setQuery("")}
                      >
                        مسح البحث
                      </button>
                    )
                  }
                />
              )}
            </div>
          ) : visibleVideos.length ? (
            <div
              className={`video-grid ${layout === "list" ? "list-view" : ""}`}
            >
              {visibleVideos.map((video) => (
                <article
                  className={`video-card ${video.watched ? "is-watched" : ""}`}
                  key={video.id}
                >
                  <button
                    className="thumbnail-button"
                    onClick={() => setPlaying(video.id)}
                    aria-label={`تشغيل ${video.title}`}
                  >
                    <img
                      src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                      alt=""
                      width="480"
                      height="360"
                      loading="lazy"
                    />
                    <span className="play-overlay">
                      <Play size={26} fill="currentColor" />
                    </span>
                    {video.watched && (
                      <span className="watched-badge">
                        <Check size={13} />
                        شُوهد
                      </span>
                    )}
                  </button>
                  <div className="video-content">
                    <button
                      className="video-title"
                      dir="auto"
                      onClick={() => setPlaying(video.id)}
                    >
                      {video.title}
                    </button>
                    <p className="video-channel" dir="auto">
                      {video.channelTitle}
                    </p>
                    <p className="video-date">
                      {video.channelId ? "" : "أُضيف "}{" "}
                      {date(video.publishedAt)}
                    </p>
                    <div className="video-actions">
                      <button
                        className={`icon-button ${video.watchLater ? "saved" : ""}`}
                        disabled={busy}
                        aria-label={`المشاهدة لاحقًا: ${video.title}`}
                        title="المشاهدة لاحقًا"
                        aria-pressed={video.watchLater}
                        onClick={() =>
                          void perform({
                            type: "video.flags",
                            id: video.id,
                            watchLater: !video.watchLater,
                          })
                        }
                      >
                        <Clock3 size={17} />
                      </button>
                      <button
                        className="icon-button"
                        disabled={busy}
                        aria-label={`حفظ في قائمة: ${video.title}`}
                        title="حفظ في قائمة"
                        onClick={() => open({ kind: "save", video })}
                      >
                        <Bookmark size={17} />
                      </button>
                      <button
                        className={`icon-button ${video.watched ? "saved" : ""}`}
                        disabled={busy}
                        aria-label={`تحديد كمشاهَد: ${video.title}`}
                        title="تحديد كمشاهَد"
                        aria-pressed={video.watched}
                        onClick={() =>
                          void perform({
                            type: "video.flags",
                            id: video.id,
                            watched: !video.watched,
                          })
                        }
                      >
                        <Check size={18} />
                      </button>
                      <a
                        className="icon-button external-video"
                        aria-label={`فتح فيديو ${video.title} على YouTube`}
                        href={`https://www.youtube.com/watch?v=${video.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <ExternalLink size={16} />
                      </a>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Empty
              icon={
                view.kind === "later" ? (
                  <Clock3 size={34} />
                ) : view.kind === "playlist" ? (
                  <ListVideo size={34} />
                ) : (
                  <Play size={34} />
                )
              }
              title={
                query || channelFilter !== "all" || unwatched
                  ? "مفيش فيديوهات مطابقة"
                  : view.kind === "later"
                    ? "كل فيديو له وقته"
                    : view.kind === "history"
                      ? "لسّه البداية"
                      : view.kind === "playlist"
                        ? "قائمتك جاهزة لاختياراتك"
                        : library.channels.length
                          ? "مفيش فيديوهات هنا بعد"
                          : "اختار اللي يستحق وقتك"
              }
              description={
                query || channelFilter !== "all" || unwatched
                  ? "غيّر البحث أو التصفية لعرض باقي فيديوهاتك."
                  : view.kind === "later"
                    ? "اضغط على علامة الساعة بجانب أي فيديو، وهتلاقيه هنا."
                    : view.kind === "history"
                      ? "علّم الفيديوهات التي شاهدتها باستخدام علامة الصح."
                      : view.kind === "playlist"
                        ? "احفظ فيديو من مكتبتك في القائمة باستخدام علامة الحفظ."
                        : library.channels.length
                          ? "أضف قنوات للمجموعة أو حدّث القنوات لجلب الفيديوهات المتاحة."
                          : "ابدأ بقناة بتحبها. تابع جديدها، واجمع فيديوهاتك في قوائم، وارجع لها من أي جهاز."
              }
              action={
                query || channelFilter !== "all" || unwatched ? (
                  <button
                    className="button secondary"
                    onClick={() => {
                      setQuery("");
                      setChannelFilter("all");
                      setUnwatched(false);
                    }}
                  >
                    مسح التصفية
                  </button>
                ) : view.kind === "later" ||
                  view.kind === "playlist" ||
                  view.kind === "history" ? (
                  <button
                    className="button secondary"
                    onClick={() => navigate({ kind: "feed" })}
                  >
                    تصفّح المكتبة
                  </button>
                ) : (
                  <>
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => open({ kind: "channel" })}
                    >
                      <Plus size={18} />
                      إضافة أول قناة
                    </button>
                    <button
                      className="text-button"
                      disabled={busy}
                      onClick={() => open({ kind: "video" })}
                    >
                      أو أضف فيديو برابطه
                    </button>
                  </>
                )
              }
            />
          )}
          <footer className="content-footer">
            <span>
              موجز القنوات يعرض أحدث الفيديوهات المتاحة. نحتفظ بكل ما نجمعه في
              مكتبتك.
            </span>
            <button
              className="text-button"
              onClick={() => open({ kind: "settings" })}
            >
              عن المكتبة والمزامنة
            </button>
          </footer>
        </main>
      </div>
      <dialog
        ref={modalRef}
        aria-labelledby="modal-title"
        className="modal"
        onClose={() => {
          setModal(null);
          setModalError("");
        }}
      >
        {modal && (
          <>
            <div className="modal-header">
              <h1 id="modal-title">
                {modal.kind === "channel"
                  ? "إضافة قناة"
                  : modal.kind === "video"
                    ? "إضافة فيديو"
                    : modal.kind === "settings"
                      ? "مكتبتك وإعداداتها"
                      : modal.kind === "list"
                        ? `${modal.item ? "تعديل" : "إنشاء"} ${modal.listType === "group" ? "مجموعة قنوات" : "قائمة مشاهدة"}`
                        : modal.kind === "groups"
                          ? "مجموعات القناة"
                          : modal.kind === "save"
                            ? "حفظ في قائمة"
                            : modal.title}
              </h1>
              {closeButton}
            </div>
            {modal.kind === "settings" ? (
              <div className="settings-content">
                <SubscriptionImport channels={library.channels} busy={busy} onImport={importSubscriptions} onShowChannels={() => {setModal(null);navigate({kind:"channels"});}} />
                <section>
                  <h2>مكتبة واحدة، على أجهزتك</h2>
                  <p>
                    قنواتك ومجموعاتك وقوائمك محفوظة على حسابك. استخدم نفس حساب
                    ChatGPT من أي جهاز، ثم افتح المكتبة أو حدّثها لرؤية آخر
                    تغييراتك.
                  </p>
                </section>
                <section>
                  <h2>مصدر الفيديوهات</h2>
                  <p>
                    الموجز المجاني يجلب أحدث الفيديوهات فقط، وليس أرشيف القناة
                    بالكامل. نحتفظ بالفيديوهات التي جُمعت سابقًا. يتم التحديث
                    عند فتح موجز قديم أو بالضغط على «تحديث القنوات».
                  </p>
                  <p>
                    {apiEnabled
                      ? "YouTube API مفعّل. يمكنك جلب أرشيف القنوات على صفحات من شاشة القنوات."
                      : "لجلب الأرشيف الكامل، يمكن إضافة YOUTUBE_API_KEY في أسرار الاستضافة. المفتاح لا يُحفظ في المتصفح."}
                  </p>
                  <p>
                    المشاهدة تستخدم مشغل YouTube، وقد تظهر إعلانات أو يتعذّر
                    تضمين بعض الفيديوهات. يتوفر دائمًا رابط لفتح الفيديو على
                    YouTube.
                  </p>
                </section>
                <section>
                  <h2>نسخة احتياطية</h2>
                  <p>
                    صدّر مكتبتك كملف JSON. الاستيراد يدمج البيانات مع مكتبتك ولا
                    يحذف المحتوى الحالي. المكتبات الكبيرة تُستعاد على دفعات،
                    حتى ١٠٠ ميجابايت للملف. صيغة NewPipe الأصلية غير مدعومة في هذه النسخة.
                  </p>
                  <div className="settings-actions">
                    <button
                      className="button secondary"
                      disabled={busy || !loaded}
                      onClick={exportFile}
                    >
                      <Download size={17} />
                      تصدير المكتبة
                    </button>
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => fileRef.current?.click()}
                    >
                      <Upload size={17} />
                      استيراد نسخة JSON
                    </button>
                    <input
                      ref={fileRef}
                      className="sr-only"
                      aria-label="اختر نسخة المكتبة الاحتياطية"
                      type="file"
                      accept="application/json,.json"
                      onChange={(e) => void importFile(e.target.files?.[0])}
                    />
                  </div>
                </section>
                <p className="fine-print">
                  قنواتي مستوحى من فكرة تنظيم المحتوى في NewPipe، وهو مشروع
                  مستقل.
                </p>
              </div>
            ) : modal.kind === "save" ? (
              <div className="save-content">
                <p dir="auto">{modal.video.title}</p>
                {library.playlists.length ? (
                  library.playlists.map((p) => {
                    const saved = library.entries.some(
                      (e) =>
                        e.playlistId === p.id && e.videoId === modal.video.id,
                    );
                    return (
                      <label className="check-row" key={p.id}>
                        <input
                          type="checkbox"
                          checked={saved}
                          disabled={busy}
                          onChange={() =>
                            void perform(
                              {
                                type: "playlist.entry",
                                playlistId: p.id,
                                videoId: modal.video.id,
                                saved: !saved,
                              },
                              "تم تحديث القائمة.",
                            )
                          }
                        />
                        <span>{p.name}</span>
                      </label>
                    );
                  })
                ) : (
                  <p className="muted">
                    أنشئ قائمة مشاهدة لحفظ الفيديوهات فيها.
                  </p>
                )}
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => open({ kind: "list", listType: "playlist" })}
                >
                  <Plus size={17} />
                  إنشاء قائمة جديدة
                </button>
              </div>
            ) : (
              <form onSubmit={submit} className="modal-form">
                {modal.kind === "channel" || modal.kind === "video" ? (
                  <>
                    <label htmlFor="source-url">
                      {modal.kind === "channel"
                        ? "رابط القناة أو معرّفها"
                        : "رابط الفيديو"}
                    </label>
                    <p id="source-hint" className="field-hint">
                      {modal.kind === "channel"
                        ? "رابط يبدأ بـ youtube.com/@name أو youtube.com/channel/UC…"
                        : "يدعم روابط YouTube وShorts وروابط المشاركة."}
                    </p>
                    <input
                      id="source-url"
                      dir="ltr"
                      autoFocus
                      required
                      maxLength={500}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      aria-describedby="source-hint"
                      placeholder={
                        modal.kind === "channel"
                          ? "https://www.youtube.com/@channel"
                          : "https://www.youtube.com/watch?v=…"
                      }
                    />
                    {modal.kind === "channel" && groupChoices}
                  </>
                ) : modal.kind === "list" ? (
                  <>
                    <label htmlFor="list-name">
                      {modal.listType === "group"
                        ? "اسم المجموعة"
                        : "اسم القائمة"}
                    </label>
                    <input
                      id="list-name"
                      autoFocus
                      required
                      maxLength={100}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      placeholder={
                        modal.listType === "group"
                          ? "مثل: برمجة وتكنولوجيا"
                          : "مثل: أشاهدها في الويك إند"
                      }
                    />
                    <p className="field-hint">
                      {modal.listType === "group"
                        ? "المجموعة تجمع قنوات كاملة حسب الموضوع."
                        : "القائمة تجمع فيديوهات تختارها من أي قناة."}
                    </p>
                  </>
                ) : modal.kind === "groups" ? (
                  <>
                    <p dir="auto">{modal.channel.title}</p>
                    {groupChoices}
                  </>
                ) : modal.kind === "confirm" ? (
                  <p>{modal.description}</p>
                ) : null}
                {modalError && (
                  <p className="form-error" aria-live="polite">
                    {modalError}
                  </p>
                )}
                <div className="form-actions">
                  <button
                    type="button"
                    className="button secondary"
                    autoFocus={modal.kind === "confirm"}
                    onClick={() => modalRef.current?.close()}
                  >
                    إلغاء
                  </button>
                  <button
                    className={`button ${modal.kind === "confirm" ? "destructive" : "primary"}`}
                    disabled={busy}
                  >
                    {busy
                      ? "جارٍ الحفظ…"
                      : modal.kind === "confirm"
                        ? "تأكيد الحذف"
                        : modal.kind === "channel"
                          ? "إضافة القناة"
                          : modal.kind === "video"
                            ? "إضافة الفيديو"
                            : "حفظ"}
                  </button>
                </div>
              </form>
            )}
            {(modal.kind === "settings" || modal.kind === "save") &&
              modalError && (
                <p className="form-error" aria-live="polite">
                  {modalError}
                </p>
              )}
          </>
        )}
      </dialog>
      <dialog
        ref={playerRef}
        className="player-dialog"
        aria-labelledby="player-title"
        onClose={() => setPlaying(null)}
      >
        {player && (
          <>
            <div className="modal-header">
              <h1 id="player-title" dir="auto">
                {player.title}
              </h1>
              <button
                className="icon-button"
                aria-label="إغلاق المشغل"
                onClick={() => playerRef.current?.close()}
              >
                <X size={22} />
              </button>
            </div>
            <div className="player-frame">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${player.id}?rel=0&cc_load_policy=1`}
                title={`مشاهدة ${player.title}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
            <div className="player-footer">
              {notice?.error && <div className="form-error" aria-live="polite">{notice.text}<button className="text-button" disabled={busy} onClick={() => notice.retry?.()}>إعادة المحاولة</button></div>}
              <p>لو الفيديو مش متاح هنا، افتحه مباشرة على YouTube.</p>
              <a
                className="button secondary"
                href={`https://www.youtube.com/watch?v=${player.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} />
                فتح على YouTube
              </a>
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void perform(
                    {
                      type: "video.flags",
                      id: player.id,
                      watched: !player.watched,
                    },
                    player.watched
                      ? "تم إلغاء تحديد الفيديو كمشاهَد."
                      : "تم تحديد الفيديو كمشاهَد.",
                  )
                }
              >
                <Check size={17} />
                {player.watched ? "إلغاء المشاهَد" : "تمّت المشاهدة"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
function message(error: unknown) {
  return error instanceof Error && error.name !== "TimeoutError"
    ? error.message
    : "الاتصال أخذ وقتًا أطول من المتوقع. حاول مرة أخرى؛ مكتبتك محفوظة.";
}
function Empty({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="empty-actions">{action}</div>
    </div>
  );
}
