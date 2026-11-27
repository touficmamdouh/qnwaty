# Qanaaty 0.2.0 management verification

Date: 2026-11-27. Target: Ubuntu 24.04 / Mint 22 x86_64.

## Delivered behavior

- Channel follow/unfollow is separate from trashing channel + currently active videos.
- Individual and displayed-result bulk video trash; restore and permanent deletion in Trash.
- Restore keeps independently deleted videos in Trash; refresh suppresses trashed/purged items.
- Downloaded files are kept by default. Explicit file removal cancels/waits for an active downloader and removes only its owned files.
- Retained downloads remain playable/removable after permanent library purge.
- Storage reports known actual completed/partial bytes, stopped jobs and safety backups; opens only fixed library/download paths in the native app.
- One-time database backup precedes management migration; legacy channel orphans recovered as unfollowed.
- Portable transfer retains trash, follow decisions, suppression and independent downloaded media. Existing target choices and all download jobs are preserved. Remove a stopped job explicitly before importing its completed replacement.
- Desktop version is centralized; verified official tool bootstrap replaces the old external experiment dependency. Prior web source remains documented reference.

## Automated evidence

- `npm run desktop:test`: 18 passed, 0 failed.
- `node --test tests/*.test.ts`: 21 passed, 0 failed.
- `npm run desktop:check`: passed.
- `npm run desktop:build`: passed.
- `git diff --check`: passed.
- `python3 -m py_compile desktop/prepare-tools.py desktop/package.py`: passed.
- Final AppImage packaging completed: 294,541,816 bytes.
- SHA-256: `069c226dd6ca916e8b563613e877f687dbbfb647cd86f5181947ed320a48b988`.
- `Qanaaty-0.2.0-x86_64.AppImage --appimage-extract-and-run --self-test`: PASS (SQLite, persistence, portable transfer, yt-dlp 2026.11.23, Deno 2.9.8, FFmpeg 6.1.1).
- `sha256sum -c Qanaaty-0.2.0-x86_64.AppImage.sha256`: OK.

## Independent review

A separate read-only reviewer reproduced three Important defects in temporary stores. Each received a failing regression test before the fix and a passing test afterward; the full 18-test desktop suite passed after all fixes:

1. New imported videos under locally trashed/purged channels now inherit local suppression.
2. Shared/mismatched channel batches are rejected; imported batches receive new UUIDs; channel operations additionally scope actual video channel ownership.
3. Existing stopped download records and their partial-file ownership remain intact during media import.

## Browser evidence

Using a separate copy of the prior QA profile, through the authenticated local HTTP server:

- Arabic individual trash/restore of a downloaded video; the file-removal checkbox starts unchecked.
- Channel unfollow kept 15 collected videos. Channel trash moved those 15 to Trash. Restore returned videos and the previous unfollowed status.
- English search `Antigravity`: selected six displayed videos, trashed them as a batch, restored all six.
- Native destructive dialog initially exposed a React autofocus mismatch. Corrected the actual HTML attribute; browser confirmed focus on Cancel.
- English storage showed one completed download (41.7 MB), zero stopped jobs and one safety backup.
- 430px layout: no horizontal document overflow; temporary viewport override reset.
- Local video loaded to readyState 4. Player dialog measured 570px client/scroll height, toolbar bottom 611px within a 721px viewport. Native video fullscreen matched `:fullscreen`, expanding to approximately 1598×898. Fullscreen permission regression test passed.
- Screenshot: `/tmp/qanaaty-management-0.2.0.png`.

Native Electron window interaction was not inspected in this environment. Native-main-process permission checks and packaged tools are tested, and renderer QA ran in the browser. No production library or hosted site was modified.

## Interface guidance used

Modern Web Guidance guides: `dialog`, `accessibility`.

- `dialog`: “put `autofocus` on the safe action” — Cancel is the native initial focus in destructive confirmations.
- `accessibility`: “Disambiguate controls that look visually identical” — repeated trash/restore actions include item titles in accessible names.

See [BUILD.md](BUILD.md) for official distribution/tool references and the verified-build limitations. Application data stays outside the AppImage. Safety backups remain on the original device and are not copied into portable exports.
