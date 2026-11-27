# Desktop library management 0.2 implementation plan

> For agentic workers: use superpowers:executing-plans to implement this plan task by task. The user's existing request authorizes implementation; trash and restore were explicitly selected.

**Goal:** Give the local AppImage complete channel/video lifecycle controls, recoverable deletion, independent download management, and a self-contained build path.

**Architecture:** Desktop-only SQLite state overlays preserve the existing shared web domain and all saved data. A management service owns follow/trash/restore/purge and projects active/trash views; download records remain manageable independently. Portable exports carry the new state and old exports still import.

**Tech stack:** Existing Electron, React, SQLite, TypeScript, yt-dlp/Deno/FFmpeg, AppImage.

**Spec:** desktop/MANAGEMENT-REVIEW.md, with trash selected by the user.

## Global constraints

- Local Linux x86_64 Ubuntu 24.04 / Mint 22 baseline; Arabic/English and local Readex Pro.
- No silent file deletion, automatic permanent purge, production data reset, or hosted-site deployment.
- Back up an existing database before the first management migration.
- Preserve existing playlists/watch flags; never return intentionally deleted videos during refresh.
- Keep downloaded media playable/manageable after library removal.

## Review focus

- Restore a channel without restoring videos individually trashed before that channel.
- Keep unrelated channels/files intact during bulk deletion and interrupted downloads.
- Import into a nonempty library without overwriting local trash/follow decisions.
- Reject malformed archive state before making any library or filesystem changes.
- Build without the old pipe-viewer experiment or hidden caches; keep output separate from user data.

## 1. Local lifecycle service

Files: desktop/store.ts; new desktop/management.ts, management-types.ts, management.test.ts.

Interfaces: `readManagedLibrary(store)` returns active `state` plus typed `management`; `manageLibrary(store, command)` validates and synchronously commits channel.unfollow/follow/trash, video.trash, trash.restore/purge. It returns affected video IDs for optional file removal.

- [x] Write and run failing migration, batch-isolation, trash/restore/purge, refresh suppression, old-orphan and unrelated-item tests.
- [x] Add overlay tables, one-time backup, legacy channel recovery, and atomic management commands.
- [x] Run focused tests and existing desktop tests.

## 2. Media, server, and portable transfer

Files: desktop/media.ts, server.ts, portable.ts, management.test.ts, desktop.test.ts.

Interfaces: downloads gain `discard(id)` to cancel/wait/remove an owned job. Library responses include management state. Download DTOs include standalone video metadata. Storage API reports actual known bytes/paths and cleans explicitly selected stopped jobs. New portable archives include validated lifecycle metadata.

- [x] Write failing tests for retained download playback/removal after purge, active-job discard, new/old archive import and local-state-preserving merges.
- [x] Wire lifecycle commands into the authenticated serialized library boundary, independent download lookup, storage reporting and fixed-path folder open.
- [x] Validate archive lifecycle metadata before staging/merging; preserve tombstones, unfollow state and channel trash batches.
- [x] Run integration tests with real temporary files and loopback authentication.

## 3. Bilingual management UI

Files: desktop/client.tsx, i18n.ts, style.css; new management-ui.tsx.

Interfaces: channel status/actions, bulk selection toolbar, dedicated Trash and Storage panels, contextual confirmation with affected counts and separate remove-files choice.

- [x] Add active/unfollowed filtering, legacy-content access, individual/bulk trash, restore/purge, and download DTO playback.
- [x] Keep destructive confirmations native, explicitly labeled and keyboard accessible; make selection scope/count visible.
- [x] Build/typecheck; browser-check Arabic/English, small/desktop layouts, move/restore and native fullscreen regression.

## 4. Build cleanup and delivery

Files: desktop/package.py, build.mjs, README.md, main.ts, root package.json; new version.json, tools.lock.json, prepare-tools.py and build instructions.

- [x] Centralize version 0.2.0; pinned tool downloads and checksum verification replace paths into pipe-viewer.
- [x] Make desktop build/test/package commands explicit; document the target FFmpeg/system build environment and retain prior web source as reference.
- [x] Run all tests/types/build, package AppImage, extracted self-test and checksum verification.
- [x] Record migration/management/browser evidence and remaining platform limitations; deliver artifact and operating notes.
