# Fullscreen fix, Qanaaty 0.1.1

27 November 2026. The application's Electron session denied every permission request, including `fullscreen`, so the native video's fullscreen control could not enter fullscreen in the AppImage.

The fix permits user-initiated `fullscreen` only when the requesting WebContents is the application's own window, its current URL and requesting frame URL match the per-run loopback origin, and the request is from the main frame. Both Electron permission request and permission check handlers enforce this. Origins are normalized as URLs, including trailing-slash origin URLs. Automatic fullscreen, other permissions, foreign ports/origins, other windows, null requesters and subframes remain denied.

Reference: [Electron session permission handling](https://www.electronjs.org/docs/latest/api/session#sessetpermissionrequesthandlerhandler).

Validation:

- `node desktop/permissions.test.mjs` executes the real main-process startup with Electron/server boundary doubles and captures the actual installed permission handlers. It first failed with `The video fullscreen request from the application is denied`, then passed after the fix. It covers both grant paths and the denial boundaries above.
- All 7 desktop integration tests and 21 existing project tests passed. Root and desktop TypeScript checks passed. The production build succeeded.
- Browser UI: clicked the native video's fullscreen button; `document.querySelectorAll(':fullscreen')` returned `VIDEO`, and its computed `max-height` became `none`. The video expanded from the dialog to approximately 1598×898 pixels. This confirms the existing renderer CSS does not constrain fullscreen. The native Electron window was not visually inspected; its permission boundary was tested through the real production handlers.
- Final AppImage extracted self-test passed with the bundled SQLite/portable archive/playback tools. `sha256sum -c` returned OK. Packaged and built main-process bundles have matching SHA-256 `94ceeb01907b7fca9338477fea34e428a3fb43ff859ba02c4ac96bca1ad59517`.

Artifact: `release/Qanaaty-0.1.1-x86_64.AppImage`, 280.9 MiB.

SHA-256: `f9ea834090e1632ebc2817ff3f19aba8224dc82229144e1bf672671e225d518c`.

Close the old Qanaaty process completely before launching 0.1.1: the single-instance lock otherwise activates the old process. The existing local library stays in the same user-data directory.
