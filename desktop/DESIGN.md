# Qanaaty local desktop

The user approved a local Linux AppImage replacing the cloud requirement, with organization, independent playback, optional per-video downloads, portable exports, and Arabic/English support. Keep the hosted web source available; desktop work lives in its own directory and is not published to Sites.

Build a self-contained Electron window, local SQLite library, and bundled yt-dlp/Deno/FFmpeg. Bind its internal service only to loopback, require a per-run secret cookie, and retain origin checks. The renderer has sandbox/context isolation and no Node access. User input is never a shell command or arbitrary fetch destination.

Alternatives considered: launching the system browser would save the embedded browser runtime, but a standalone window provides a consistent player and file workflow. A system WebKit wrapper adds distribution dependencies. Electron is the implementation choice for reusing React and bundling a predictable runtime.

The local application keeps channels, groups, playlists, watched/watch-later flags, Takeout CSV imports, JSON backup compatibility, and a single-file portable archive optionally containing completed video downloads. Data lives under the user's local application data directory, separate from immutable AppImage code. Exports preserve organization; transferring downloaded media is explicit because archives can be large. Existing data is merged, not erased. No account or cloud server is required. Internet remains necessary for fetching and streaming; saved media plays offline.

Downloads run one at a time, show progress, can be cancelled or retried, and recover interrupted state on restart. Online playback resolves a browser-compatible combined stream; available resolution depends on YouTube formats. Download selection may merge separate audio/video with FFmpeg for higher resolutions. Upstream extraction failures remain visible and retryable; success on every restricted video is not promised.

Arabic and English are complete interface choices with saved preference and RTL/LTR direction. Readex Pro remains local. Charcoal navigation, pale workspace, red playback/action accent. ENERGY 1 / RHYTHM 2 / MOTION 1. Native media controls support familiar keyboard operation; no decorative motion. Empty, loading, error and offline states must be explicit.

The launch screen uses a quieter ENERGY 1 / RHYTHM 1 / MOTION 1 composition so the product mark and its identity read immediately. Keep Qanaaty's existing charcoal, white and red play mark; pair it with the user-requested LightWeb2 lighthouse attribution and the exact Arabic slogan, «مساحة للمشاهدة، بترتيبك أنت.». The lighthouse drawing is a small attribution mark created for this screen, not a replacement for Qanaaty's app icon.

Acceptance: actual AppImage extraction/self-test; persistent SQLite reads after restart; prior web JSON and Takeout CSV imports; portable media archive round-trip with tamper/path/size checks; downloads optional and cancellable; independent playback has no YouTube iframe; real network extraction/short download tested separately from fixture-based offline playback; Arabic/English and phone/desktop layout checked with the supported browser. Target this machine's x86_64 Linux Mint 22/Ubuntu 24.04 baseline; do not claim every Linux distribution.
