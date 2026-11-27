# قنواتي 0.2.2 / Qanaaty 0.2.2

- جلب آخر 20 عنصرًا لكل قناة، للفيديوهات والـShorts معًا، عند الإضافة والتحديث.
- تصنيف Shorts من تبويبها في YouTube، مع تسمية على كل فيديو وفلتر نوع المحتوى بالعربية والإنجليزية.
- تحديث القناة يصنّف العناصر الموجودة ضمن آخر 20؛ تبقى العناصر الأقدم غير المصنّفة واضحة دون تخمين من مدة الفيديو.
- حفظ التصنيف مع التصدير والاستيراد، والحفاظ على حالة المشاهدة والقوائم وسلة المحذوفات.
- نسخة أمان تلقائية قبل ترقية المكتبة. تظل الفيديوهات المجمّعة سابقًا محفوظة.

- وضع توافق افتراضي على لينكس للأجهزة القديمة: تعطيل تسريع كارت الشاشة قبل بدء التطبيق، ويطلب مشغل قنواتي الخاص فيديو H.264/AAC بجودة افتراضية قصوى 360p. يمكن تغيير الوضع من الإعدادات ثم إغلاق التطبيق وفتحه مجددًا.

- YouTube هو المشغل الافتراضي، مع إمكانية اختيار مشغل قنواتي الخاص من الإعدادات. الفيديوهات المنزّلة تعمل بالمشغل المحلي.
- إصلاح توقف البث عند تحويل YouTube إلى خادم فيديو آخر: اتباع التحويلات داخل نطاق Googlevideo الموثوق فقط، مع الحفاظ على Range للتقديم والترجيع.

## Downloads

Windows 10 (1809+) / Windows 11 x64: use the setup installer, or extract the entire portable ZIP and open Qanaaty.exe. Data stays in `%APPDATA%\Qanaaty\library`.

Linux x86_64: use the AppImage on Ubuntu 24.04 / Linux Mint 22 or compatible systems with glibc 2.39+. Data stays outside the application.

Windows files are unsigned. Compare the SHA-256 sidecar before running a download. Use `.qanaaty` export/import to move your library between Windows and Linux. Older collected videos and downloads are kept when upgrading.

## Changes

Fetch the latest 20 channel uploads, videos and Shorts combined. Classify Shorts using YouTube’s Shorts tab rather than duration. Added content labels and filters in Arabic and English. Channel refresh updates classification for its recent saved items. Older unclassified items remain explicitly labelled until identified. Approximate upload dates are labelled, and exact known dates are preserved. Classification survives portable backup transfer and library upgrades.

Linux now defaults to software rendering for older graphics drivers. The independent Qanaaty player requests H.264/AAC online playback at a default maximum of 360p. A persistent compatibility setting is available on Windows and Linux; changing it requires closing and reopening the application. CPU usage may increase in compatibility mode.

Default viewing quality is saved in Settings independently of download quality. The player can override the viewing-quality maximum for one video while retaining position and playback speed. Actual source resolution is shown when it is below the selected maximum; saved files keep their encoded quality.

YouTube is now the default online player, with Qanaaty’s independent player available in Settings. Downloaded files always use local playback. YouTube controls its own quality; the saved viewing-quality maximum applies to the Qanaaty player. Fixed stream failures caused by rejected video-CDN redirects, while keeping redirects limited to trusted HTTPS Googlevideo hosts and preserving byte ranges.
