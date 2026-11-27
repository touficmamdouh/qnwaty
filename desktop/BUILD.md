# Building the Linux AppImage

For the native Windows ZIP/installer build and verification, see [WINDOWS.md](WINDOWS.md).

Build baseline: Ubuntu 24.04 / Linux Mint 22 x86_64, glibc 2.39+, Python 3.12+, Node.js 24.13+ (SQLite and TypeScript type stripping), npm, `squashfs-tools`, FFmpeg, CA certificates, and Electron's desktop dependencies. This release was built with Node 26.7.0 and Ubuntu FFmpeg 6.1.1-3ubuntu5. Graphics/audio drivers remain host dependencies.

```sh
sudo apt-get install python3 squashfs-tools ffmpeg libgtk-3-0t64 libnss3 libasound2t64 libgbm1
npm run install:ci
npm run desktop:prepare
npm run desktop:check
npm run desktop:test
node --test tests/*.test.ts
npm run desktop:package
```

`version.json` is the application version source. `tools.lock.json` records official URLs and SHA-256 checksums for Electron, its declarations, yt-dlp, Deno, AppImage runtime and licenses. `prepare-tools.py` downloads missing artifacts into the ignored cache, verifies every archive, and re-extracts tools before packaging. A damaged existing cache is rejected; it is not silently trusted or overwritten. No files from the old Pipe Viewer experiment are required. FFmpeg and non-glibc shared libraries are collected from this build system and their packaged hashes/paths recorded in `build-info.json` inside the AppImage.

The AppImage runtime upstream publishes a mutable `continuous` asset. Its locked digest must match; if upstream replaces it, an uncached build fails until the lock is deliberately refreshed after verification. Preserve verified build artifacts in a release cache when rebuilding the same release. This is a verified dependency build, not a claim of byte-identical reproducibility across host systems.

Generated output: `desktop/dist`, `desktop/Qanaaty.AppDir`, `desktop/release`. Application data is never packaged. The cache, output and test profiles are ignored by Git. Source-only cleanup must not erase the user's library directory.

```sh
./desktop/release/Qanaaty-0.2.0-x86_64.AppImage --appimage-extract-and-run --self-test
cd desktop/release
sha256sum -c Qanaaty-0.2.0-x86_64.AppImage.sha256
```

Run the checksum command from `desktop/release`, where the sidecar's relative filename resolves. A native Electron launch additionally needs a desktop session; `--self-test` checks bundled SQLite, tools and schema without one. Browser QA covers the same renderer through the authenticated loopback server, but does not replace a native window test on each supported distribution.

Official references: [Electron packaging](https://www.electronjs.org/docs/latest/tutorial/application-distribution), [yt-dlp release](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.11.23), [Deno release](https://github.com/denoland/deno/releases/tag/v2.9.8), [AppImage runtime](https://github.com/AppImage/type2-runtime).
