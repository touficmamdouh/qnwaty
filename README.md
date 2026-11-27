# قنواتي / Qanaaty

تطبيق محلي لتنظيم قنوات YouTube وفيديوهاتها، مع مشغل مستقل وتنزيل اختياري. نسخة لينكس بصيغة **AppImage**، وتجهيزات بناء ويندوز توفر مثبّتًا ونسخة ZIP محمولة. البيانات محفوظة على جهاز المستخدم دون حساب.

[صفحة البرنامج والتحميل / Website and download](https://touficmamdouh.github.io/qnwaty/) · [English](https://touficmamdouh.github.io/qnwaty/en/)

- واجهة عربية وإنجليزية بخط Readex Pro محلي.
- مجموعات قنوات، قوائم مشاهدة، حالة المشاهدة، واستيراد اشتراكات Google Takeout CSV.
- إلغاء متابعة مع الاحتفاظ بالفيديوهات، وحذف فردي وجماعي إلى سلة قابلة للاسترجاع.
- إدارة التنزيلات والمساحة بصورة منفصلة عن المكتبة.
- نقل المكتبة، مع ملفات الفيديو اختياريًا، في ملف `.qanaaty` واحد.

التشغيل والاستخدام: [desktop/README.md](desktop/README.md). بناء الإصدار من المصدر: [desktop/BUILD.md](desktop/BUILD.md).

ويندوز: [التشغيل والبناء والتحقق](desktop/WINDOWS.md). حالة بناء ويندوز تظهر في GitHub Actions؛ ملفات التنزيل لا تصبح إصدارًا منشورًا إلا بعد نجاح التحقق والنشر.

```sh
npm run install:ci
npm run desktop:prepare
npm run desktop:check
npm run desktop:test
npm run desktop:package
```

المصدر المشترك في `lib/` يخدم نسخة سطح المكتب والنسخة السابقة من الويب. ملفات `app/` وإعدادات Sites باقية مرجعًا، ولا تُنشر ضمن بناء AppImage. تعليمات نسخة الويب السابقة محفوظة في [desktop/WEB-REFERENCE.md](desktop/WEB-REFERENCE.md).
