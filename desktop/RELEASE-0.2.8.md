# قنواتي 0.2.8 / Qanaaty 0.2.8

**مساحة للمشاهدة، بترتيبك أنت.** قنواتي أحد مشاريع LightWeb2.

## التحسينات

- مشغل Android يفضّل البث التكيفي عبر DASH عندما يوفّره YouTube، مع احترام جودة المشاهدة القصوى المختارة.
- يستخدم التشغيل صيغة H.264 المتوافقة مع الأجهزة الأقدم، ويرجع إلى MP4 أو دمج الصوت والصورة عند غياب DASH.
- فصل مسار تشغيل الفيديو عن مسار تنزيله، مع التحقق من روابط Google Video قبل تمريرها إلى المشغل.
- يتضمن الإصدار AppImage للينكس، ومثبّت ونسخة ZIP لويندوز، وAPK للتثبيت المباشر على Android 8.0 فأحدث بمعماريتي ARM.
- APK موقّع بمفتاح تصحيح للتثبيت المباشر والاختبار، وليس إصدارًا موقّعًا لـ Google Play أو F-Droid.

## Changes

- Android playback now prefers adaptive DASH when YouTube provides it and respects the selected maximum playback quality.
- Playback prefers the H.264 codec for older devices, with MP4 or merged audio/video fallbacks when DASH is unavailable.
- Video playback resolution is separated from the download path, and Google Video source URLs are validated before reaching the player.
- This release includes Linux AppImage, Windows installer and portable ZIP, plus an Android direct-install APK for Android 8.0+ on ARM and ARM64.
- The APK is debug-signed for direct installation and testing. It is not signed for Google Play or F-Droid.
