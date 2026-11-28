# قنواتي 0.2.6 / Qanaaty 0.2.6

## التحسينات

- استيراد قائمة YouTube عامة أو غير مدرجة مرة واحدة إلى قائمة محلية، مع حفظ الترتيب وتخطي التكرارات والعناصر غير المتاحة والشورتس.
- تحديث القنوات يقرأ تبويب «Videos» فقط ويحتفظ بآخر 20 فيديو عاديًا. لا تُجمع الشورتس من القنوات، ولا تُقبل روابط Shorts عند إضافة فيديو منفرد.
- لا تتغير العناصر الموجودة مسبقًا في المكتبة.
- الإضافة متاحة بالعربية والإنجليزية، ولا تحتاج إلى مفتاح API.

## Changes

- Import a public or unlisted YouTube playlist as a one-time local snapshot. Source order is preserved; duplicates, unavailable entries and Shorts are skipped.
- Channel refresh reads the channel’s Videos tab and keeps up to the latest 20 regular videos. Shorts are not collected from channels, and explicit Shorts URLs are rejected when adding a standalone video.
- Existing library items are kept.
- The import flow is available in Arabic and English and does not require an API key.
