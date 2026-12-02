# قنواتي / Qanaaty for Linux

An independent local video library with Arabic and English interfaces, channel groups, playlists, watch state, Takeout CSV imports, optional downloads and single-file transfer. No account or external server is required.

## Run / التشغيل

Target: Linux Mint 22 / Ubuntu 24.04, x86_64. The desktop environment, glibc 2.39+, graphics/audio drivers and CA certificates come from the host. Electron 45.5.0, SQLite, yt-dlp, Deno, FFmpeg and Readex Pro are bundled.

```sh
chmod +x Qanaaty-0.2.13-x86_64.AppImage
./Qanaaty-0.2.13-x86_64.AppImage
```

If FUSE is unavailable:

```sh
./Qanaaty-0.2.13-x86_64.AppImage --appimage-extract-and-run
```

Use the Language selector to switch between العربية and English. Data is normally under Electron's userData directory (`~/.config/Qanaaty/library` on this Linux target), separate from the application file. Keep that directory backed up. Removing or replacing the AppImage does not erase the library.

اختر العربية أو English من محدد اللغة. أضف قناة أو فيديو، أو استورد ملف الاشتراكات من Google Takeout بعد فك ضغطه. حدّث القنوات لجلب أحدث الفيديوهات. تابع المشاهدة من موضع التوقف، واترك المشغل العائم مفتوحًا أثناء تنظيم المكتبة. التنزيل اختياري لكل فيديو من نافذة المشغل، ويمكن متابعته وإلغاؤه وإعادة محاولته من شاشة التنزيلات. المكتبة والتنزيلات المكتملة تعمل بدون إنترنت؛ جلب الفيديوهات والتشغيل من YouTube يحتاجان اتصالًا.

## إدارة المكتبة / Library management

From Channels, **Unfollow** stops refreshes and keeps collected videos. **Trash channel and videos** moves the channel and its currently active videos to Trash. Video cards support individual deletion and selection of displayed search/filter results for bulk deletion. Trash supports restore and permanent deletion. Channel restore brings back only videos deleted in the same action; independently deleted videos stay in Trash. Refresh never brings trashed or permanently deleted videos back. Explicitly adding a video link again makes it visible.

إلغاء المتابعة يحفظ المحتوى ويوقف تحديث القناة. حذف القناة ينقلها مع فيديوهاتها الحالية إلى السلة. يمكنك تحديد الفيديوهات المعروضة وحذفها دفعة واحدة، ثم استرجاعها من السلة أو حذفها نهائيًا. ما حُذف منفردًا لا يعود عند استرجاع القناة. الفيديوهات المنزّلة تظل قابلة للتشغيل والإزالة من شاشة التنزيلات حتى بعد حذفها من المكتبة.

Files are kept by default. A separate unchecked option deletes affected downloaded files and cancels their downloads. File deletion cannot be undone from Trash. Local Storage reports completed and interrupted download sizes and provides explicit cleanup of failed/cancelled jobs. It does not delete unrelated files or safety backups.

On the first upgrade from 0.1.x, the application creates `backups/library-before-0.2-*.sqlite` before migrating. Previously removed channels whose videos remain are recovered as **Unfollowed**. The video filter also exposes standalone/unfollowed content. Quit the old app before opening the new AppImage.

## Transfer / نقل المكتبة

In Settings, export a `.qanaaty` file with either library metadata only or completed downloaded media included. On the other device, run Qanaaty and import that file. Import merges with current data and verifies all included file checksums before changing the library. Existing download jobs are kept, including failed/cancelled jobs and their partial files; remove a stopped job explicitly in Downloads or Storage before importing its completed replacement. Keep the original until you have checked the restored library. Video archives can be large and need temporary free disk space during import. Exports from the prior web version (`qanaaty` JSON v1/v2) and extracted YouTube Takeout subscriptions CSV are supported. NewPipe's original database archive is not supported.

Settings include accessibility controls for interface size (100–200%), high contrast, reduced motion and a stronger keyboard focus outline. Video cards identify regular videos and Shorts with distinct icons, show watch state and progress, and display duration when it is known. The **Recently added** view sorts by when an item entered the local library.

Use **Create playlist → Import a YouTube playlist** to make a one-time local copy of a public or unlisted playlist. The import keeps source order, skips duplicate, unavailable and Shorts entries, and does not sync later changes from YouTube. Private playlists are not supported. Refreshing a channel reads its Videos tab only; Shorts are not collected. Explicit Shorts links cannot be added as standalone videos.

من الإعدادات صدّر المكتبة وحدها أو مع الفيديوهات المنزّلة. انقل ملف `.qanaaty` الناتج للجهاز الآخر ثم استورده. الاستيراد يدمج البيانات ويحافظ على العناصر الحالية. التصدير لا يشمل الملفات الجزئية أو التنزيلات غير المكتملة.

Exports made by 0.2 require 0.2 or newer, preserving trash and follow state. Old 0.1 archives still import. Import merges and keeps existing local follow/trash decisions. Safety backups stay on the original device and are not part of a portable export.

Limits retained from the existing library: 200 channels for normal additions/imports, 100 groups and 100 playlists. Local archives allow up to 10,000 historical channel rows so migrated old content can be transferred intact. CSV files: 5 MB / 10,000 rows. JSON files: 100 MB. Portable archives: 100 GB. Channel refresh reads up to 20 entries from YouTube’s Videos tab and ignores any entries explicitly marked as Shorts. Previously collected items remain saved. Existing older library records can still contain Shorts and remain available in the type filter. Dates outside the RSS feed may be approximate and are labelled as such. Internet playback uses browser-compatible H.264/AAC streams where available, including separate synchronized tracks when needed; available resolutions vary by video. Downloads may merge separate audio/video at up to the chosen maximum resolution. Captions are not yet imported into the independent player.

The bundled extractor may need updates when YouTube changes. Restricted or unavailable videos can fail; failures preserve the library. Closing the application interrupts active downloads; reopen and retry interrupted items. Cancelled partial files are retained for retry until removed.

## Verification and source

```sh
./Qanaaty-0.2.11-x86_64.AppImage --appimage-extract-and-run --self-test
npm run desktop:prepare
npm run desktop:check
npm run desktop:test
npm run desktop:package
```

Use `--server --data-dir /absolute/path` for an explicit local browser session; the printed bootstrap URL grants access only for that run. The service binds 127.0.0.1 on an ephemeral port and requires a per-run cookie. Do not publish that URL or expose the service through a public proxy.

The runtime and tools were downloaded from official Electron, yt-dlp, Deno and AppImage releases, with packaged hashes recorded in `build-info.json`. FFmpeg/shared libraries are from the target Ubuntu distribution. Licenses are included under `usr/share/doc` in the image. This application is independent of YouTube and NewPipe.

For locked tool downloads and the supported build environment, see [BUILD.md](BUILD.md).


## Older Linux graphics hardware

Linux starts in **Older-device compatibility** mode. Electron hardware acceleration is disabled before its window starts, and online playback requests H.264/AAC at a default maximum of 360p. This avoids relying on GPU video paths that may show green or corrupted frames with older drivers; CPU usage may increase. Under Settings → Playback compatibility, you can choose hardware acceleration on supported devices. Close Qanaaty completely and reopen it after changing this setting. The choice stays on this computer and is separate from library exports and download quality. Existing AppImages also accept `--disable-gpu` as a temporary startup workaround.

Default viewing quality is saved in Settings independently of download quality. The player can override the viewing-quality maximum for one video while retaining position and playback speed. Actual source resolution is shown when it is below the selected maximum; saved files keep their encoded quality.


## Player selection

The independent **Qanaaty player** is the default for online videos. In Settings → Player settings, choose YouTube if you prefer its embedded player. The next video you open uses that choice. Downloaded videos always use the local player. YouTube manages its own quality, speed and captions; the saved viewing-quality maximum applies only to Qanaaty’s player. The local streaming proxy follows up to three HTTPS redirects within Google’s video CDN, preserving byte ranges for seeking, and rejects redirects to other hosts.

The local-network viewer uses YouTube's embedded player to avoid separate audio/video stream synchronization. It saves viewing progress and offers a direct YouTube link when embedding is unavailable.

مشغل قنواتي هو الافتراضي لفيديوهات الإنترنت. من الإعدادات ← إعدادات المشغل اختر YouTube لو تفضّل مشغله المضمّن. التغيير يُطبّق على الفيديو التالي. الفيديوهات المنزّلة تعمل محليًا دائمًا. جودة YouTube تُضبط من أدواته؛ إعداد الجودة المحفوظ يخص مشغل قنواتي.

يستخدم العرض على الشبكة المحلية مشغل YouTube المضمّن لتجنب فصل الصوت عن الصورة، ويحفظ تقدم المشاهدة ويوفر رابطًا مباشرًا عند منع التضمين.
