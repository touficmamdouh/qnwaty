# YouTube subscription file import

The user requests importing channels from their exported YouTube subscriptions into their signed-in library. This is an additive change; the requested independent player remains a separate pending task awaiting its hosting decision.

Use the extracted Google Takeout subscriptions CSV. Parse it in the browser, show new/existing/duplicate/invalid channel counts, and merge valid new channel IDs and titles only after the user presses the import button. Existing library data and channel titles remain unchanged. Do not upload the original archive or contact URLs supplied by its rows. Reject malformed CSV and oversized files; show row validation failures rather than silently losing subscriptions. Keep the existing 200-channel limit visible and reject over-capacity imports before writes.

Approaches: fetching each channel while importing ties library creation to slow upstream requests and failures. Instead, use the existing authenticated, owner-scoped JSON merge operation to save channel metadata in one request; the existing refresh flow then fetches recent videos. This is the implementation choice because the user asked to read subscriptions and the app already separates channel metadata from collected videos.

Add a visible CSV file input and preview in settings. Explain how to export subscriptions from Takeout, extract subscriptions.csv, import it, and refresh videos. Preserve Readex Pro and existing RTL styling. No ZIP extraction, Google OAuth, automatic subscription sync, or player changes in this increment.

Acceptance: BOM, quoted commas, escaped quotes, Arabic titles, CRLF and duplicate rows parse correctly; invalid IDs or mismatched/non-YouTube URLs are reported; no valid rows and malformed CSV fail without writes. Merging twice does not duplicate channels, erase flags, or expose another user's data.
