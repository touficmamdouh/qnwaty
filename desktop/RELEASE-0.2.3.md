# قنواتي 0.2.3 / Qanaaty 0.2.3

- إضافة «كمل المشاهدة» مع حفظ موضع كل فيديو واستكماله من موضع التوقف.
- المشغل لم يعد يحجب المكتبة؛ يظل الفيديو شغالًا أثناء التنقل والتنظيم، ويمكن تصغير المشغل أو تكبيره.
- حفظ مواضع المشاهدة ضمن قاعدة البيانات وملف نقل المكتبة `.qanaaty`.
- YouTube يبقى المشغل الافتراضي، مع دعم المشغل المستقل وإعدادات الجودة الموجودة.

## Downloads

- Windows 10/11 x64: per-user installer and portable ZIP.
- Linux x86_64: AppImage for Ubuntu 24.04 / Linux Mint 22 or compatible systems.
- SHA-256 sidecar files are published for all downloads.

## Changes

Added a Continue Watching view that records video positions and resumes playback from the saved position. The persistent mini-player stays available while navigating and organizing the library. Playback progress is included in `.qanaaty` exports and merged by newest timestamp on import. YouTube remains the default player; the independent player remains available in Settings.
