# Subscription import implementation

Use native execution in the existing Sites checkout and retain its public audience.

1. Add pure CSV parsing and import preparation in lib/subscriptions.ts. Tests first cover quoted/multiline cells, BOM, duplicate/invalid rows, current channel preservation and capacity checks. Return valid channels plus row-numbered issues; construct the existing qanaaty v1 merge payload with new channels only.
2. Add a visible CSV input and preview/counts to settings. Validate size before reading, report progress and errors in the dialog, and merge through the authenticated library API. Reset the file input for retries and prevent stale async previews from replacing newer selections. Offer the existing refresh control after completion.
3. Verify parser tests, real SQLite merge/isolation behavior, the full test suite, TypeScript and production build. Exercise preview/import/error states locally at desktop and phone widths, then package exact source and publish through Sites.

Review focus: malformed quotes; file/row limits; ID-to-URL mismatch; 200-channel capacity; stale selection and repeat imports. Each has a parser/preparation test or browser check. The existing server validator remains authoritative.
