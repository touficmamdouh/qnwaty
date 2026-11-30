# قنواتي 0.2.9 / Qanaaty 0.2.9

**مساحة للمشاهدة، بترتيبك أنت.** قنواتي أحد مشاريع LightWeb2.

## التحسينات

- اختيار جودة المشاهدة في مشغل Android يحدد مسارات الفيديو التي يختار منها Media3 بدل الاكتفاء بحد أقصى قد يترك البث التكيفي على دقة أقل.
- عند عدم توفر الدقة المختارة، يستخدم المشغل أعلى دقة متاحة تحتها، ويعرض ارتفاع المسار النشط فعليًا.
- يطبّق تغيير الجودة على مصدر التشغيل الحالي حتى عندما يعيد YouTube عنوان DASH نفسه.
- يتضمن الإصدار AppImage للينكس، ومثبّت ونسخة ZIP لويندوز، وAPK للتثبيت المباشر على Android 8.0 فأحدث بمعماريتي ARM.
- APK موقّع بمفتاح تصحيح للتثبيت المباشر والاختبار، وليس إصدارًا موقّعًا لـ Google Play أو F-Droid.

## Changes

- Android's viewing-quality choice now selects Media3 video tracks instead of acting only as a maximum that adaptive playback could undershoot.
- If the requested resolution is unavailable, the player selects the highest supported resolution below it and reports the active track height.
- Quality changes are applied even when YouTube returns the same DASH manifest URL.
- This release includes Linux AppImage, Windows installer and portable ZIP, plus an Android direct-install APK for Android 8.0+ on ARM and ARM64.
- The APK is debug-signed for direct installation and testing. It is not signed for Google Play or F-Droid.
