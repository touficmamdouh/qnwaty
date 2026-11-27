Qanaaty 0.2.1 adds Windows 10/11 x64 distributions with the existing Arabic/English local video library.

- **Installer:** `Qanaaty-0.2.1-windows-x64-setup.exe`, installed for the current user without administrator access.
- **Portable:** extract the complete `Qanaaty-0.2.1-windows-x64-portable.zip`, then run `Qanaaty/Qanaaty.exe`.
- Bundled Electron, SQLite, yt-dlp, Deno, FFmpeg/FFprobe and Readex Pro. No account or separately installed server is required.
- Windows tool paths support spaces/Arabic; cancelling a download also stops its transcoder processes.
- Both editions keep data under `%APPDATA%\Qanaaty\library`, separate from program files. Uninstalling leaves the library in place. Move your library between Linux and Windows using Settings → Export/Import `.qanaaty`, with videos optional.

نسخة ويندوز متاحة بمثبّت وبملف ZIP محمول. فك ضغط النسخة المحمولة بالكامل، ثم افتح `Qanaaty.exe`. يدعم البرنامج العربية والإنجليزية. المكتبة محفوظة خارج ملفات البرنامج، ويمكن نقلها بين ويندوز ولينكس بملف `.qanaaty` من الإعدادات.

The Windows binaries are unsigned; Windows may show an unknown publisher/reputation notice or managed devices may block them. SHA-256 sidecars are attached. See [Windows instructions](https://github.com/touficmamdouh/qnwaty/blob/v0.2.1/desktop/WINDOWS.md).

Automated verification runs natively on GitHub's Windows Server runner: desktop/shared tests, packaged tools and SQLite/media transfer, ZIP extraction in Unicode/space paths, native Electron startup, and installer/uninstaller checks. This is not a claim of manual playback testing on every Windows configuration.

The existing [Linux AppImage 0.2.0](https://github.com/touficmamdouh/qnwaty/releases/tag/v0.2.0) remains available. Playback/refresh require internet, source restrictions can prevent playback, and extractor updates may be needed when YouTube changes. Downloads are optional; independent-player captions are not yet supported.
