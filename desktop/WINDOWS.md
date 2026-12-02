# قنواتي / Qanaaty for Windows

Windows 10 (1809 or newer) / Windows 11, x64. The application supports Arabic and English with local Readex Pro fonts. Electron, SQLite, yt-dlp, Deno, FFmpeg and FFprobe are included; Node.js, Python and a separate server are not needed to use it.

## Install or run without installation

- Installer: open `Qanaaty-0.2.13-windows-x64-setup.exe`. It installs for the current user without administrator access. A Start menu shortcut is created; the desktop shortcut is optional.
- Portable ZIP: extract **the entire** `Qanaaty-0.2.13-windows-x64-portable.zip`, then open `Qanaaty/Qanaaty.exe`. Keep the other files and folders beside the executable. Do not run it from inside the ZIP.

المثبّت يثبت البرنامج للمستخدم الحالي. وللنسخة المحمولة، فك ضغط الملف بالكامل ثم افتح `Qanaaty.exe` من مجلد Qanaaty، مع الاحتفاظ بباقي الملفات بجواره. اختر العربية أو English من محدد اللغة داخل التطبيق.

The current build is not code-signed. Windows may display an unknown publisher or reputation notice. Download only from the project's GitHub releases and compare its SHA-256 checksum. Managed devices may block unsigned software; follow your device administrator's policy.

## Library and transfers

Both editions use `%APPDATA%\Qanaaty\library` (normally `C:\Users\<you>\AppData\Roaming\Qanaaty\library`). Replacing, moving or uninstalling the application leaves that library in place. The portable ZIP does not store your library beside the executable. Close Qanaaty before switching editions or updating.

من الإعدادات صدّر ملف `.qanaaty`، وانقله لجهاز لينكس أو ويندوز ثم استورده. يمكنك تضمين الفيديوهات المنزّلة اختياريًا. نقل ملفات التطبيق وحدها لا ينقل المكتبة؛ استخدم التصدير أو احتفظ بنسخة احتياطية من مجلد البيانات.

Use Settings to export a `.qanaaty` archive, optionally including completed videos. Import it on the other Linux or Windows device. Archives preserve the library, watch state, Trash and follow state; import merges with existing local decisions. The prior web JSON export and extracted Google Takeout subscriptions CSV are also supported.

Playback and refresh need internet; completed downloads and the saved library work offline. Refresh collects recent uploads rather than the full channel archive. Availability/quality depends on the source video. Captions are not yet supported by the independent player. See [README.md](README.md) for library management and the retained limits.

## Check the download

In PowerShell, from the download folder:

```powershell
Get-FileHash .\Qanaaty-0.2.13-windows-x64-setup.exe -Algorithm SHA256
Get-Content .\Qanaaty-0.2.13-windows-x64-setup.exe.sha256
```

Compare the hash with the adjacent `.sha256` file. Use the portable ZIP filename for that edition.

## Build and verify on Windows

Requires Windows x64, Python 3.12+ and Node.js 24.13+. The compiler and all runtime tools are downloaded from the locked sources in `tools.windows.lock.json`, with SHA-256 verification before use. Build output, caches and test data are ignored by Git.

Keep `android/app/build.gradle`'s `versionName` aligned with `desktop/version.json`; shared version checks enforce this even when packaging only Windows.

```powershell
npm ci
npm run desktop:prepare:windows
npm run desktop:check
npm run desktop:test
node --test tests/*.test.ts
npm run desktop:package:windows
python desktop/verify-windows.py
```

Output: `desktop/release/windows/`, containing the ZIP, installer and their `.sha256` files. The installer compiler is Inno Setup 7.1.1, installed only in the ignored build cache. The `Desktop release` workflow builds on native Linux and Windows runners, verifies both builds and checksums, then publishes the GitHub release when both pass. Each version uses a new release tag; existing releases are never overwritten.

The automated native check exercises both distributions from paths with spaces and Arabic, runs the packaged tools and SQLite/media archive self-test, opens the Electron window with an isolated test profile, and installs/uninstalls the per-user edition. It does not replace hands-on playback testing on your own Windows 10/11 hardware.
