# Qanaaty 0.1.0 verification

Verified on 26–27 November 2026 for the Linux x86_64 Ubuntu 24.04 / Mint 22 baseline.

Final artifact: `release/Qanaaty-0.1.0-x86_64.AppImage` (280.9 MiB). SHA-256: `8bd336d6e0dc5fa375180f08cc5ecbd1df3e083abfafeb7fe5382b874d6fb2b2`. The final rebuilt image passed its extracted self-test and `sha256sum -c` returned OK. The package contains no QA database, downloaded QA media or test archive.

## Automated checks

- `node desktop/desktop.test.ts`: 7 tests passed. Covers cancellation/failure/retry and partial-file cleanup, playlist ordering and language key coverage, SQLite persistence and rollback, concurrent independent batches, stream/range/input boundaries, portable archive round-trip/corruption/idempotency, and authenticated local HTTP/origin/range/preferences behavior.
- Two regression tests first reproduced the reviewed defects, then passed: a successful concurrent SQLite batch survives another batch's rollback; download status responds while a portable upload is stalled.
- `node --test tests/*.test.*`: all 5 existing test files passed.
- `npx tsc --noEmit -p desktop/tsconfig.json` and root `npx tsc --noEmit`: passed.
- `node desktop/build.mjs`: production renderer and Node/Electron bundles built successfully.
- Packaged `--appimage-extract-and-run --self-test`: passed with Electron's Node 24.22.3, SQLite/portable transfer, yt-dlp 2026.11.23, Deno 2.9.8, FFmpeg 6.1.1. Final artifact checksum is in the adjacent `.sha256` file.

The independent reviewer found two important defects, both fixed with regressions: asynchronous statements shared batch transactions; global API serialization blocked download status/cancel behind extraction/export. Batches now execute synchronously. Only library requests and portable imports share the API gate; exports protect completed files against removal while transferring.

## Live behavior

All data used here is an isolated QA profile under `desktop/test-data`, excluded from the deliverable.

- Added a public video through the Arabic form and Google for Developers through the English channel form. RSS returned 15 recent videos; existing video remained.
- Opened the independent online player: 640×360, `readyState=4`, advancing time, zero iframe elements. One online attempt later exposed a retryable playback error; internet playback is not guaranteed for every video/network. The saved file played continuously past 16 seconds with no media error.
- Downloaded `M7lc1UVf-VE` at 360p through the player: 43,776,160 bytes, complete. Bundled FFmpeg decoded the first eight seconds without errors.
- Exported real library/media through HTTP, imported through HTTP into a second profile: 1 channel, 16 videos, 1 group, 1 playlist. Archive size 43,781,777 bytes. Original and restored video SHA-256 matched: `0ce737f46cd5dbd70efc255174d29c4a55f009770fb2ca5e547920a6d864d73b`.
- CSV chooser read an explicit QA fixture: 2 valid channels, 1 existing, 1 new. Import merged only the new channel and reported completion. No personal subscription file was used.
- Switched to English, restarted the service on a different port using the bundled runtime, and confirmed English persisted. Arabic gives `lang=ar, dir=rtl`; English gives `lang=en, dir=ltr`.

## Recorded interface checks

| Control or state | Observed result |
| --- | --- |
| Add video / Add channel | Real title and channel/feed saved; unavailable input showed retryable error |
| Create group / playlist | Named items appeared in sidebar |
| Rename group | Updated sidebar name persisted |
| Assign groups | Channel appeared with its 15 videos in the selected group |
| Save to playlist | Checkbox persisted; atomic ordering separately covered by tests |
| Watch later / Watched | Flags persisted; Watch later showed the selected video |
| Search / List / sort | Search narrowed 16 videos to one; list view and sort changed |
| Unwatched only | Watched search result became an explicit empty state |
| Remove | Confirmation opened; Escape dismissed and restored focus without deletion |
| Play / playback speed | Local video advanced; speed changed to 1.5× |
| Download / progress | Job appeared and progressed to complete; cancellation/retry/cleanup covered by subprocess tests |
| Settings / export / import | Transfer controls rendered; real HTTP export/import round-trip and CSV UI merge passed |
| Mobile navigation | Opened, navigated to Settings, and closed |
| Locale | Text, date presentation and document direction changed; saved across service restart |
| Keyboard | Native dialog trapped focus; Escape closed and returned focus; visible focus CSS present |

Screenshots: `/tmp/qanaaty-desktop-ar.png` and `/tmp/qanaaty-desktop-en.png`. At the desktop viewport (1280×721), final Arabic player client/scroll height was 570/570 px, English 588/588 px. At 390×844, both locales measured 533/533 px; no document horizontal overflow. Long English sidebar names were retested after fixing grid minimum width: client/scroll width matched at 235/235 px. Readex Pro was the computed font. Console check returned no warnings/errors during the tested successful flow.

## antislop delivery gate

- **Hard Gate PASS:** real upstream titles/thumbnails, no fictional metrics/testimonials or dead navigation; explicit empty/loading/error states, real controls and recorded click-through above; no horizontal overflow at measured sizes. Normal text contrast pairs measured at 5.35:1 or higher (muted text on workspace), primary white/red 6.22:1, sidebar 8.76:1 or higher. Native dialog and visible keyboard focus verified. Test-only fixture content is explicitly labeled.
- **Purpose Gate PASS:** local Readex Pro follows the user's font choice; red identifies actions/playback, charcoal separates navigation from pale content. Content thumbnails identify videos; folder/list/download icons name concrete operations. Matching video cards support scanning a library. Shadows are limited to dialog/popover elevation. No decorative gradients, glows, ornaments or template animation.
- **Liveliness PASS:** approved design direction in DESIGN.md uses ENERGY 1 / RHYTHM 2 / MOTION 1. Video/content area is the focal point, persistent sidebar provides structure, red is the deliberate accent, bilingual Readex typography carries the existing identity.
- **Craftsmanship PASS:** library-specific composition, responsive navigation, constrained player, contextual verbs, variable component sizes, and explicit local/online/download states. Automated data-boundary checks and live media/transfer evidence support functional claims. Remaining platform limitations are stated below.

## Modern Web Guidance applied

Retrieved `lazy-load-video-and-audio,accessibility` before frontend implementation. Applied: “Always set explicit `width` and `height` attributes on `<video>` elements”; “Always apply the `lang` attribute to the page's `<html>` element”. The player uses native controls, metadata preload, and an explicit aspect ratio. The dialog uses native `showModal()` and browser focus behavior. Above-the-fold player media is not lazy-loaded.

## Scope and limits

Native Electron window launch, OS save dialog, hardware acceleration, sound output, and picture-in-picture were not inspected in a native desktop window: this session supports browser UI inspection only. The renderer was inspected through the same loopback service, including the packaged Electron runtime's server mode; the actual AppImage extraction and CLI self-test were executed. This is an initial Linux release, not cross-distribution certification.

Captions are not yet imported. Recent RSS videos are collected, not a channel's full history. Available online resolution depends on combined formats; downloads can merge higher resolutions. YouTube changes may require a newer bundled extractor. Completed media and library organization work locally; fetching and internet playback need a connection. The earlier hosted website was not updated or replaced by this desktop build.
