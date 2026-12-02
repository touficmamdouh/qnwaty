# قنواتي / Qanaaty

**مساحة للمشاهدة، بترتيبك أنت.** قنواتي أحد مشاريع **LightWeb2**: تطبيق محلي لتنظيم قنوات YouTube وفيديوهاتها، مع مشغل قنواتي المستقل وتنزيل اختياري. نسخة لينكس بصيغة **AppImage**، وويندوز بمثبّت ونسخة ZIP محمولة، وأندرويد بملف APK. البيانات محفوظة على جهاز المستخدم دون حساب.

[صفحة البرنامج والتحميل / Website and download](https://touficmamdouh.github.io/qnwaty/) · [English](https://touficmamdouh.github.io/qnwaty/en/)

- واجهة عربية وإنجليزية بخط Readex Pro محلي.
- مجموعات قنوات، قوائم مشاهدة، استكمال المشاهدة من موضع التوقف، واستيراد اشتراكات Google Takeout CSV.
- إلغاء متابعة مع الاحتفاظ بالفيديوهات، وحذف فردي وجماعي إلى سلة قابلة للاسترجاع.
- إدارة التنزيلات والمساحة بصورة منفصلة عن المكتبة.
- نقل المكتبة، مع ملفات الفيديو اختياريًا، في ملف `.qanaaty` واحد.

التشغيل والاستخدام: [desktop/README.md](desktop/README.md). بناء الإصدار من المصدر: [desktop/BUILD.md](desktop/BUILD.md).

ويندوز 10/11 بمعمارية x64: [المثبّت](https://github.com/touficmamdouh/qnwaty/releases/download/v0.2.12/Qanaaty-0.2.12-windows-x64-setup.exe) · [النسخة المحمولة ZIP](https://github.com/touficmamdouh/qnwaty/releases/download/v0.2.12/Qanaaty-0.2.12-windows-x64-portable.zip) · لينكس x86_64: [AppImage](https://github.com/touficmamdouh/qnwaty/releases/download/v0.2.12/Qanaaty-0.2.12-x86_64.AppImage) · أندرويد 8.0 فأحدث: [APK للتثبيت المباشر](https://github.com/touficmamdouh/qnwaty/releases/download/v0.2.12/Qanaaty-0.2.12-android.apk). APK موقّع بمفتاح تصحيح للتثبيت والاختبار، وغير موقّع للنشر على Google Play أو F-Droid. [تفاصيل الإصدار والبصمات](https://github.com/touficmamdouh/qnwaty/releases/tag/v0.2.12). ملفات ويندوز غير موقعة رقميًا.

```sh
npm run install:ci
npm run desktop:prepare
npm run desktop:check
npm run desktop:test
npm run desktop:package
```

المصدر المشترك في `lib/` يخدم نسخة سطح المكتب والنسخة السابقة من الويب. ملفات `app/` وإعدادات Sites باقية مرجعًا، ولا تُنشر ضمن بناء AppImage. تعليمات نسخة الويب السابقة محفوظة في [desktop/WEB-REFERENCE.md](desktop/WEB-REFERENCE.md).
