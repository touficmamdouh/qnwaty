# Management 0.2 execution notes

Plan: docs/superpowers/plans/2026-11-27-desktop-management.md
Spec: desktop/MANAGEMENT-REVIEW.md; user chose recoverable trash.

- Lifecycle tests observed failing before overlay/service creation, then passed. Tests cover batch isolation, independent video deletion, playlist retention, refresh tombstones and one-time migration backup.
- Active download discard observed failing before implementation, then passed with a real child process and unrelated file retention.
- HTTP purge/playback integration observed failing before routes were wired, then passed.
- Portable merge follow-state roundtrip initially failed, then passed after lifecycle export/import.
- Ruling: channel commands retain the existing single `id` interface; trash restore/purge use `kind` and `ids`. UI adapts at its boundary.
- Ruling: archive import accepts up to 10,000 historical channel rows, while normal add/import keeps the existing 200-channel limit. Migration can recover previously deleted channels beyond 200; exports must retain those rows. Shared web limits remain the defaults. This increases only explicitly imported local archive capacity.
- Ruling: the user's working checkout and prior uncommitted implementation are kept in place; no commits, branch replacement, hosted deployment or production data deletion.
- Task 1: complete. Task 2: integration and media checks passed; archive compatibility edge tests in progress. Task 3: interface implemented, browser checks pending. Task 4: independent tool bootstrap in progress.

- Final review identified archive merge resurrection for new videos of a locally trashed/purged channel and unsafe shared channel batches. Both reproduced RED. Fix: local channel state suppresses newly imported content; incoming batch IDs are namespaced; invalid shared/mismatched batch ownership rejected; channel operations also scope actual video ownership. Regression GREEN pending full suite.
- Native dialog browser check found React's autoFocus did not reflect the native attribute before showModal; fixed with an explicit autofocus attribute. Browser confirmed Cancel focused and file deletion unchecked.
- Browser QA passed individual/bulk trash and restore, unfollow retention/restored status, English storage usage and 430px overflow check.

- Third final-review finding: completed media imports replaced a stopped job filename and left old partials untracked. Reproduced RED. Ruling: imports preserve all existing download jobs, including stopped jobs; explicit cleanup is required before importing their replacement. This preserves user files and local retry state, at the cost of requiring that cleanup/re-import step.

- Tasks 1–4 implemented. Final suite: 18 desktop tests + 21 shared tests passed; TypeScript and production build passed. Independent reviewer findings fixed in one pass, all regression tests green. Browser result and release checksum recorded in MANAGEMENT-VERIFICATION.md. Packaged self-test confirmation recorded there after output.
- Integration ruling: keep the user's working source and prior releases in place; deliver AppImage directly. No Git merge/push/PR is part of this request.
