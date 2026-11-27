import type { Language } from "./i18n";
import { dictionary } from "./i18n";
import type { ManagementState } from "./management-types";
import type { StorageInfo } from "./storage";

export type ManagementAction = {
  kind: "management";
  action: "trash" | "purge" | "clean";
  entity: "channel" | "video";
  ids: string[];
  title?: string;
};
export function bytes(value: number, lang: Language) {
  const unit = value >= 1073741824 ? "GB" : value >= 1048576 ? "MB" : "KB";
  return `${(value / (unit === "GB" ? 1073741824 : unit === "MB" ? 1048576 : 1024)).toLocaleString(lang, { maximumFractionDigits: 1 })} ${unit}`;
}
export function SelectionToolbar({
  ids,
  selected,
  setSelected,
  busy,
  lang,
  onTrash,
}: {
  ids: string[];
  selected: string[];
  setSelected: (ids: string[]) => void;
  busy: boolean;
  lang: Language;
  onTrash: (ids: string[]) => void;
}) {
  const t = dictionary(lang);
  if (!ids.length) return null;
  return (
    <div className="selection-toolbar" aria-label={t.selectVideo}>
      <label htmlFor="select-visible">
        <input
          id="select-visible"
          type="checkbox"
          disabled={busy}
          checked={ids.every((id) => selected.includes(id))}
          onChange={(e) => setSelected(e.target.checked ? ids : [])}
        />
        {t.selectVisible}
      </label>
      <span aria-live="polite">
        {selected.length.toLocaleString(lang)} {t.selectedCount}
      </span>
      {selected.length > 0 && (
        <>
          <button disabled={busy} onClick={() => setSelected([])}>
            {t.clearSelection}
          </button>
          <button disabled={busy} onClick={() => onTrash(selected)}>
            {t.trashSelected}
          </button>
        </>
      )}
    </div>
  );
}
export function TrashPanel({
  management,
  lang,
  busy,
  restore,
  confirm,
}: {
  management: ManagementState;
  lang: Language;
  busy: boolean;
  restore: (entity: "channel" | "video", ids: string[]) => void;
  confirm: (action: ManagementAction) => void;
}) {
  const t = dictionary(lang),
    { channels, videos } = management.trash;
  return (
    <section className="management-panel">
      <p>{t.trashHelp}</p>
      <p className="subtext">{t.batchRestore}</p>
      {!!(channels.length + videos.length) && (
        <div className="actions">
          <button
            disabled={busy}
            onClick={() =>
              confirm({
                kind: "management",
                action: "purge",
                entity: "video",
                ids: videos.map((v) => v.id),
              })
            }
            hidden={!videos.length}
          >
            {t.purge}: {t.videos} ({videos.length.toLocaleString(lang)})
          </button>
        </div>
      )}
      {!channels.length && !videos.length && (
        <p className="empty">{t.trashEmpty}</p>
      )}
      {channels.length > 0 && (
        <>
          <h2>
            {t.channels} ({channels.length.toLocaleString(lang)})
          </h2>
          <ul className="management-list">
            {channels.map((c) => (
              <li key={c.id}>
                <div>
                  <h3 dir="auto">{c.title}</h3>
                  <p>
                    {c.videoIds.length.toLocaleString(lang)} {t.videos} ·{" "}
                    {t.deletedOn}:{" "}
                    {new Date(c.deletedAt).toLocaleDateString(lang)}
                  </p>
                </div>
                <div className="actions">
                  <button
                    disabled={busy}
                    aria-label={`${t.restore}: ${c.title}`}
                    onClick={() => restore("channel", [c.id])}
                  >
                    {t.restore}
                  </button>
                  <button
                    disabled={busy}
                    aria-label={`${t.purge}: ${c.title}`}
                    onClick={() =>
                      confirm({
                        kind: "management",
                        action: "purge",
                        entity: "channel",
                        ids: [c.id],
                        title: c.title,
                      })
                    }
                  >
                    {t.purge}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {videos.length > 0 && (
        <>
          <div className="management-heading">
            <h2>
              {t.videos} ({videos.length.toLocaleString(lang)})
            </h2>
            <button
              disabled={busy}
              onClick={() =>
                restore(
                  "video",
                  videos.map((v) => v.id),
                )
              }
            >
              {t.restoreAll}: {t.videos}
            </button>
          </div>
          <ul className="management-list">
            {videos.map((v) => (
              <li key={v.id}>
                <div>
                  <h3 dir="auto">{v.title}</h3>
                  <p dir="auto">{v.channelTitle}</p>
                  <p>
                    {t.deletedOn}:{" "}
                    {new Date(v.deletedAt).toLocaleDateString(lang)}
                  </p>
                </div>
                <div className="actions">
                  <button
                    disabled={busy}
                    aria-label={`${t.restore}: ${v.title}`}
                    onClick={() => restore("video", [v.id])}
                  >
                    {t.restore}
                  </button>
                  <button
                    disabled={busy}
                    aria-label={`${t.purge}: ${v.title}`}
                    onClick={() =>
                      confirm({
                        kind: "management",
                        action: "purge",
                        entity: "video",
                        ids: [v.id],
                        title: v.title,
                      })
                    }
                  >
                    {t.purge}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
export function StoragePanel({
  data,
  lang,
  busy,
  refresh,
  openFolder,
  clean,
}: {
  data: StorageInfo | null;
  lang: Language;
  busy: boolean;
  refresh: () => void;
  openFolder: (kind: "library" | "downloads") => void;
  clean: () => void;
}) {
  const t = dictionary(lang);
  return (
    <section className="management-panel">
      <p>{t.storageHelp}</p>
      <button disabled={busy} onClick={refresh}>
        {t.refreshStorage}
      </button>
      {data ? (
        <>
          <dl className="storage-stats">
            <div>
              <dt>{t.savedFiles}</dt>
              <dd>
                {data.completeCount.toLocaleString(lang)} ·{" "}
                {bytes(data.completeBytes, lang)}
              </dd>
            </div>
            <div>
              <dt>{t.stoppedFiles}</dt>
              <dd>
                {data.stoppedIds.length.toLocaleString(lang)} ·{" "}
                {bytes(data.stoppedBytes, lang)}
              </dd>
            </div>
            <div>
              <dt>{t.migrationBackups}</dt>
              <dd>
                {data.backupCount.toLocaleString(lang)} ·{" "}
                {bytes(data.backupBytes, lang)}
              </dd>
            </div>
          </dl>
          <button disabled={busy || !data.stoppedIds.length} onClick={clean}>
            {t.cleanStopped}
          </button>
          <p className="subtext">{t.backupHelp}</p>
          {(["library", "downloads"] as const).map((kind) => (
            <div className="storage-path" key={kind}>
              <h2>{kind === "library" ? t.dataFolder : t.downloadsFolder}</h2>
              <code dir="ltr">
                {kind === "library" ? data.dataDir : data.mediaDir}
              </code>
              {data.canOpenFolders && (
                <button
                  disabled={busy}
                  aria-label={`${t.openFolder}: ${kind === "library" ? t.dataFolder : t.downloadsFolder}`}
                  onClick={() => openFolder(kind)}
                >
                  {t.openFolder}
                </button>
              )}
            </div>
          ))}
        </>
      ) : (
        <p>{t.loading}</p>
      )}
    </section>
  );
}
export function ManagementDetails({
  action,
  lang,
  videoCount,
  entryCount,
  fileCount,
  fileBytes,
  removeFiles,
  setRemoveFiles,
  fileTitles,
}: {
  action: ManagementAction;
  lang: Language;
  videoCount: number;
  entryCount: number;
  fileCount: number;
  fileBytes: number;
  removeFiles: boolean;
  setRemoveFiles: (v: boolean) => void;
  fileTitles: string[];
}) {
  const t = dictionary(lang);
  return (
    <div className="management-confirm">
      {action.title && <p dir="auto">{action.title}</p>}
      <p>
        {action.action === "clean"
          ? t.cleanHelp
          : action.action === "purge"
            ? t.purgeConsequence
            : t.trashConsequence}
      </p>
      {action.action === "clean" && (
        <>
          <p>
            {fileCount.toLocaleString(lang)} {t.stoppedFiles}
          </p>
          <ul>
            {fileTitles.map((title, index) => (
              <li key={index} dir="auto">
                {title}
              </li>
            ))}
          </ul>
        </>
      )}
      {action.action !== "clean" && (
        <>
          <dl>
            <div>
              <dt>{t.affectedVideos}</dt>
              <dd>{videoCount.toLocaleString(lang)}</dd>
            </div>
            <div>
              <dt>{t.affectedEntries}</dt>
              <dd>{entryCount.toLocaleString(lang)}</dd>
            </div>
            <div>
              <dt>{t.affectedDownloads}</dt>
              <dd>
                {fileCount.toLocaleString(lang)} · {bytes(fileBytes, lang)}
              </dd>
            </div>
          </dl>
          {fileCount > 0 && (
            <label htmlFor="remove-associated-files">
              <input
                id="remove-associated-files"
                type="checkbox"
                checked={removeFiles}
                onChange={(e) => setRemoveFiles(e.target.checked)}
              />
              {t.removeFiles}
            </label>
          )}
          <p className="subtext">{t.filesRetained}</p>
        </>
      )}
    </div>
  );
}
