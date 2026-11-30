# قنواتي 0.2.10 / Qanaaty 0.2.10

**مساحة للمشاهدة، بترتيبك أنت.** قنواتي أحد مشاريع LightWeb2.

## التحسينات

- إصلاح تطبيق جودة المشاهدة في المشغل المستقل؛ يختار الآن مسار فيديو H.264 وصوت AAC المناسبين، حتى عندما يقدّم YouTube الصوت والصورة في مسارين منفصلين.
- مزامنة الصوت والصورة أثناء التقديم والإرجاع وتغيير السرعة والصوت والجودة، مع استمرار التشغيل بعد تبديل الجودة.
- تحديد حجم طلبات البث المفتوحة لتقليل رفض بعض خوادم الفيديو لها.
- يتضمن هذا الإصدار AppImage للينكس، ومثبّتًا ونسخة محمولة لويندوز 10/11 x64، وAPK مباشرًا لأندرويد 8.0 فأحدث على ARM وARM64. الـAPK موقّع بمفتاح تصحيح للتثبيت والاختبار، وليس للنشر على Google Play أو F-Droid.

## Changes

- Fixed viewing quality in the independent player. It now selects compatible H.264 video and AAC audio tracks, including separate YouTube audio/video streams when needed.
- Keeps audio and video synchronized while seeking, changing playback speed or volume, and switching quality without stopping playback.
- Bounds open-ended streaming requests to reduce rejections from video servers.
- Includes the Linux AppImage, Windows 10/11 x64 installer and portable ZIP, and a direct-install APK for Android 8.0+ on ARM and ARM64. The APK is debug-signed for testing; it is not signed for Google Play or F-Droid.
