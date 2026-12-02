(function () {
  var root = document.getElementById("tv-legacy");
  var modernRoot = document.getElementById("tv-root");
  if (!root) return;
  root.style.display = "block";
  if (modernRoot) modernRoot.style.display = "none";
  document.body.style.margin = "0";
  document.body.style.backgroundColor = "#111318";
  document.body.style.color = "#f1f2f5";
  document.body.style.fontFamily = "Arial, Tahoma, sans-serif";

  var data = { channels: [], videos: [], groups: [], playlists: [], memberships: [], entries: [] };
  var progress = {};
  var language = "ar";
  var search = "";
  var view = { type: "all", id: "" };
  var currentVideo = null;
  var playerTools = window.QanaatyLegacyPlayer;
  if (!playerTools) return;
  var pageSize = 16;
  var visibleVideoCount = pageSize;
  var captionsEnabled = false;
  var youtubePlayer = null;
  var youtubeApiLoading = false;
  var youtubeApiFailed = false;
  var youtubeApiCallbacks = [];
  var playerTimer = 0;
  var playerGeneration = 0;
  var playerSnapshot = null;
  var playerIsPlaying = true;
  var playerMuted = false;
  var playerVolume = 100;
  var loading = true;
  var failed = false;
  var labels = {
    ar: { brand: "قنواتي", subtitle: "مشاهدة المكتبة على شاشة أخرى", all: "كل الفيديوهات", fresh: "المضافة حديثًا", resume: "استكمال المشاهدة", watched: "تمت مشاهدتها", channels: "القنوات", groups: "المجموعات", playlists: "قوائم المشاهدة", search: "ابحث عن فيديو أو قناة أو قائمة", searchButton: "بحث", refresh: "إعادة تحميل المكتبة", loading: "جارٍ تحميل مكتبتك…", loadError: "تعذّر تحميل المكتبة. تأكد أن قنواتي مفتوح على الكمبيوتر ثم أعد المحاولة.", empty: "لا توجد فيديوهات في هذا القسم.", play: "تشغيل", pause: "إيقاف مؤقت", back10: "رجوع ١٠ ثوانٍ", forward10: "تقديم ١٠ ثوانٍ", seek: "موضع الفيديو", volume: "مستوى الصوت", mute: "كتم الصوت", unmute: "إلغاء كتم الصوت", showCaptions: "إظهار الكابشن", hideCaptions: "إخفاء الكابشن", fullscreen: "ملء الشاشة", playerHelp: "اضغط OK/Enter فوق الفيديو لإظهار أدوات YouTube، ثم افتح الإعدادات لإيقاف الكابشن أو تغيير الجودة.", playerError: "تعذّر تشغيل الفيديو داخل الصفحة. جرّب فتحه على YouTube.", loadMore: "تحميل المزيد", inProgress: "قيد المشاهدة", notStarted: "لم يبدأ", watchedStatus: "تمت مشاهدته", openYoutube: "فتح على YouTube", close: "إغلاق المشغل", pairTitle: "اتصل بمكتبة قنواتي", pairHelp: "أدخل رمز الاقتران الظاهر في إعدادات المشاركة على الكمبيوتر.", pairCode: "رمز الاقتران", pairButton: "اتصال", pairError: "تعذّر الاتصال. تحقق من الرمز وحاول مرة أخرى.", language: "English" },
    en: { brand: "Qanaaty", subtitle: "Watch your library on another screen", all: "All videos", fresh: "Recently added", resume: "Continue watching", watched: "Watched", channels: "Channels", groups: "Groups", playlists: "Playlists", search: "Search videos, channels or playlists", searchButton: "Search", refresh: "Reload library", loading: "Loading your library…", loadError: "Could not load the library. Make sure Qanaaty is open on your computer, then retry.", empty: "There are no videos in this section.", play: "Play", pause: "Pause", back10: "Back 10 seconds", forward10: "Forward 10 seconds", seek: "Video position", volume: "Volume", mute: "Mute", unmute: "Unmute", showCaptions: "Show captions", hideCaptions: "Hide captions", fullscreen: "Full screen", playerHelp: "Press OK/Enter on the video to show YouTube controls, then open Settings to turn captions off or change quality.", playerError: "The video could not play here. Try opening it on YouTube.", loadMore: "Load more", inProgress: "In progress", notStarted: "Not started", watchedStatus: "Watched", openYoutube: "Open on YouTube", close: "Close player", pairTitle: "Connect to Qanaaty", pairHelp: "Enter the pairing code shown in sharing settings on the computer.", pairCode: "Pairing code", pairButton: "Connect", pairError: "Could not connect. Check the code and try again.", language: "العربية" }
  };
  try { if (window.localStorage.getItem("qanaaty-tv-language") === "en") language = "en"; } catch (ignore) {}
  try { captionsEnabled = window.localStorage.getItem("qanaaty-tv-captions") === "on"; } catch (ignore) {}

  function t(key) { return labels[language][key] || key; }
  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function call(path, method, payload, callback) {
    var xhr = new XMLHttpRequest();
    var complete = false;
    xhr.open(method || "GET", path, true);
    if (payload) xhr.setRequestHeader("Content-Type", "application/json");
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4 || complete) return;
      complete = true;
      var response = {};
      try { response = xhr.responseText ? JSON.parse(xhr.responseText) : {}; } catch (ignore) {}
      callback(xhr.status, response);
    };
    xhr.onerror = function () { if (!complete) { complete = true; callback(0, {}); } };
    xhr.send(payload ? JSON.stringify(payload) : null);
  }
  function load() {
    loading = true;
    failed = false;
    render();
    call("/api/lan/library", "GET", null, function (status, response) {
      if (status === 401) { loading = false; pairing(false); return; }
      if (status < 200 || status > 299 || !response.state) { loading = false; failed = true; render(); return; }
      data = response.state;
      call("/api/playback-progress", "GET", null, function (progressStatus, progressResponse) {
        progress = {};
        if (progressStatus >= 200 && progressStatus < 300 && progressResponse.progress) {
          for (var i = 0; i < progressResponse.progress.length; i += 1) progress[progressResponse.progress[i].id] = progressResponse.progress[i];
        }
        loading = false;
        render();
      });
    });
  }
  function pairing(showError) {
    root.innerHTML = '<main class="legacy-pair"><div class="legacy-eyebrow">' + t("brand") + '</div><h1>' + t("pairTitle") + '</h1><p>' + t("pairHelp") + '</p><form id="legacy-pair-form"><label for="legacy-code">' + t("pairCode") + '</label><input id="legacy-code" name="code" maxlength="8" autocomplete="one-time-code" required><button class="legacy-button legacy-primary" type="submit">' + t("pairButton") + '</button>' + (showError ? '<p class="legacy-error">' + t("pairError") + '</p>' : "") + '</form></main>';
    document.getElementById("legacy-pair-form").onsubmit = function (event) {
      event.preventDefault();
      var code = document.getElementById("legacy-code").value.replace(/\D/g, "");
      if (!/^\d{8}$/.test(code)) { pairing(true); return; }
      call("/api/lan/pair", "POST", { code: code }, function (status) {
        if (status >= 200 && status < 300) load(); else pairing(true);
      });
    };
  }
  function normalize(value) { return String(value || "").toLowerCase().replace(/\s+/g, " ").replace(/^\s+|\s+$/g, ""); }
  function duration(seconds) {
    if (!seconds || seconds < 1) return "";
    var total = Math.floor(seconds), hours = Math.floor(total / 3600), minutes = Math.floor((total % 3600) / 60), remainder = total % 60;
    function two(value) { return value < 10 ? "0" + value : String(value); }
    return hours ? hours + ":" + two(minutes) + ":" + two(remainder) : minutes + ":" + two(remainder);
  }
  function getPlayerSnapshot() {
    if (!youtubePlayer) return playerSnapshot || { position: 0, playing: true, volume: 100, muted: false };
    try {
      return {
        position: youtubePlayer.getCurrentTime() || 0,
        playing: youtubePlayer.getPlayerState() === 1,
        volume: youtubePlayer.getVolume(),
        muted: youtubePlayer.isMuted()
      };
    } catch (ignore) {
      return playerSnapshot || { position: 0, playing: true, volume: 100, muted: false };
    }
  }
  function preserveAndDestroyPlayer() {
    playerGeneration += 1;
    if (playerTimer) { window.clearInterval(playerTimer); playerTimer = 0; }
    if (!youtubePlayer) return;
    playerSnapshot = getPlayerSnapshot();
    var previousPlayer = youtubePlayer;
    youtubePlayer = null;
    try { previousPlayer.destroy(); } catch (ignore) {}
  }
  function discardPlayer() {
    preserveAndDestroyPlayer();
    playerSnapshot = null;
  }
  function enablePlayerControls(enabled) {
    var ids = ["legacy-play-pause", "legacy-seek-back", "legacy-seek-forward", "legacy-seek", "legacy-volume", "legacy-mute", "legacy-toggle-captions", "legacy-fullscreen"];
    for (var i = 0; i < ids.length; i += 1) {
      var control = document.getElementById(ids[i]);
      if (control) control.disabled = !enabled;
    }
  }
  function syncPlayerControls() {
    if (!youtubePlayer) return;
    var current = document.getElementById("legacy-player-current");
    var total = document.getElementById("legacy-player-duration");
    var seek = document.getElementById("legacy-seek");
    var volume = document.getElementById("legacy-volume");
    var playButton = document.getElementById("legacy-play-pause");
    var muteButton = document.getElementById("legacy-mute");
    try {
      var position = youtubePlayer.getCurrentTime() || 0;
      var length = youtubePlayer.getDuration() || 0;
      playerIsPlaying = youtubePlayer.getPlayerState() === 1;
      playerVolume = youtubePlayer.getVolume();
      playerMuted = youtubePlayer.isMuted();
      if (current) current.innerHTML = playerTools.formatTime(position);
      if (total) total.innerHTML = playerTools.formatTime(length);
      if (seek) { seek.max = Math.max(1, Math.floor(length)); if (document.activeElement !== seek) seek.value = Math.min(position, length || 0); }
      if (volume && document.activeElement !== volume) volume.value = playerVolume;
      if (playButton) { playButton.innerHTML = playerIsPlaying ? t("pause") : t("play"); playButton.setAttribute("aria-pressed", playerIsPlaying ? "true" : "false"); }
      if (muteButton) { muteButton.innerHTML = playerMuted ? t("unmute") : t("mute"); muteButton.setAttribute("aria-pressed", playerMuted ? "true" : "false"); }
    } catch (ignore) {}
  }
  function ensureYouTubeApi(callback) {
    if (window.YT && window.YT.Player) { callback(); return; }
    if (youtubeApiFailed) return;
    youtubeApiCallbacks.push(callback);
    if (youtubeApiLoading) return;
    youtubeApiLoading = true;
    var previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (previousReady) previousReady();
      youtubeApiLoading = false;
      var callbacks = youtubeApiCallbacks.slice(0);
      youtubeApiCallbacks = [];
      for (var i = 0; i < callbacks.length; i += 1) callbacks[i]();
    };
    var script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = function () { youtubeApiFailed = true; youtubeApiLoading = false; youtubeApiCallbacks = []; };
    document.getElementsByTagName("head")[0].appendChild(script);
  }
  function initializeYouTubePlayer(generation) {
    var frame = document.getElementById("legacy-youtube");
    if (!frame || !currentVideo) return;
    var snapshot = playerSnapshot || { position: 0, playing: true, volume: 100, muted: false };
    playerSnapshot = null;
    ensureYouTubeApi(function () {
      if (generation !== playerGeneration || !document.getElementById("legacy-youtube")) return;
      var api = window.YT;
      var instance;
      try {
        instance = new api.Player(frame, {
          playerVars: playerTools.buildPlayerVars(captionsEnabled, language),
          events: {
            onReady: function (event) {
              if (generation !== playerGeneration) { event.target.destroy(); return; }
              youtubePlayer = event.target;
              try {
                if (snapshot.position > 1) youtubePlayer.seekTo(snapshot.position, true);
                youtubePlayer.setVolume(snapshot.volume);
                if (snapshot.muted) youtubePlayer.mute();
                else youtubePlayer.unMute();
                if (!snapshot.playing) youtubePlayer.pauseVideo();
              } catch (ignore) {}
              enablePlayerControls(true);
              syncPlayerControls();
              playerTimer = window.setInterval(syncPlayerControls, 1000);
            },
            onStateChange: function (event) {
              if (generation !== playerGeneration) return;
              playerIsPlaying = event.data === 1;
              syncPlayerControls();
            },
            onError: function () {
              if (generation !== playerGeneration) return;
              var message = document.getElementById("legacy-player-error");
              if (message) message.style.display = "block";
            }
          }
        });
        if (!instance) throw new Error("YouTube player did not initialize");
      } catch (ignore) {
        var message = document.getElementById("legacy-player-error");
        if (message) message.style.display = "block";
      }
    });
  }
  function setupPlayerControls(generation) {
    var playButton = document.getElementById("legacy-play-pause");
    var backButton = document.getElementById("legacy-seek-back");
    var forwardButton = document.getElementById("legacy-seek-forward");
    var seek = document.getElementById("legacy-seek");
    var volume = document.getElementById("legacy-volume");
    var muteButton = document.getElementById("legacy-mute");
    var captionsButton = document.getElementById("legacy-toggle-captions");
    var fullscreenButton = document.getElementById("legacy-fullscreen");
    if (!playButton) return;
    playButton.onclick = function () {
      if (!youtubePlayer) return;
      if (playerIsPlaying) youtubePlayer.pauseVideo(); else youtubePlayer.playVideo();
      playerIsPlaying = !playerIsPlaying;
      syncPlayerControls();
    };
    backButton.onclick = function () { if (youtubePlayer) youtubePlayer.seekTo(Math.max(0, youtubePlayer.getCurrentTime() - 10), true); };
    forwardButton.onclick = function () { if (youtubePlayer) youtubePlayer.seekTo(Math.min(youtubePlayer.getDuration(), youtubePlayer.getCurrentTime() + 10), true); };
    seek.onchange = function () { if (youtubePlayer) youtubePlayer.seekTo(Number(seek.value), true); };
    volume.onchange = function () { if (youtubePlayer) { playerVolume = Number(volume.value); youtubePlayer.setVolume(playerVolume); if (playerVolume > 0) youtubePlayer.unMute(); syncPlayerControls(); } };
    muteButton.onclick = function () {
      if (!youtubePlayer) return;
      if (youtubePlayer.isMuted()) youtubePlayer.unMute(); else youtubePlayer.mute();
      syncPlayerControls();
    };
    captionsButton.onclick = function () {
      if (generation !== playerGeneration) return;
      playerSnapshot = getPlayerSnapshot();
      captionsEnabled = !captionsEnabled;
      try { window.localStorage.setItem("qanaaty-tv-captions", captionsEnabled ? "on" : "off"); } catch (ignore) {}
      render();
    };
    fullscreenButton.onclick = function () {
      var playerElement = document.getElementById("legacy-player");
      var frame = document.getElementById("legacy-youtube");
      var request = playerElement && (playerElement.requestFullscreen || playerElement.webkitRequestFullscreen || playerElement.webkitRequestFullScreen || playerElement.mozRequestFullScreen);
      if (request) request.call(playerElement);
      else if (frame) {
        request = frame.requestFullscreen || frame.webkitRequestFullscreen || frame.webkitRequestFullScreen || frame.mozRequestFullScreen;
        if (request) request.call(frame);
      }
    };
    enablePlayerControls(false);
  }
  function viewButton(title, type, id) {
    var active = view.type === type && view.id === (id || "");
    return '<button class="legacy-nav-button' + (active ? ' is-active' : '') + '" data-view="' + escapeHtml(type) + '" data-id="' + escapeHtml(id || "") + '">' + escapeHtml(title) + '</button>';
  }
  function navMarkup() {
    var html = '<nav class="legacy-nav"><div class="legacy-nav-section">' + viewButton(t("all"), "all") + viewButton(t("fresh"), "new") + viewButton(t("resume"), "continue") + viewButton(t("watched"), "watched") + '</div>';
    var i;
    if (data.channels.length) { html += '<section class="legacy-nav-section"><h2>' + t("channels") + '</h2>'; for (i = 0; i < data.channels.length; i += 1) html += viewButton(data.channels[i].title, "channel", data.channels[i].id); html += '</section>'; }
    if (data.groups.length) { html += '<section class="legacy-nav-section"><h2>' + t("groups") + '</h2>'; for (i = 0; i < data.groups.length; i += 1) html += viewButton(data.groups[i].name, "group", data.groups[i].id); html += '</section>'; }
    if (data.playlists.length) { html += '<section class="legacy-nav-section"><h2>' + t("playlists") + '</h2>'; for (i = 0; i < data.playlists.length; i += 1) html += viewButton(data.playlists[i].name, "playlist", data.playlists[i].id); html += '</section>'; }
    return html + '</nav>';
  }
  function titleForView() {
    var collection, key;
    if (view.type === "channel") { collection = data.channels; key = "title"; }
    else if (view.type === "group") { collection = data.groups; key = "name"; }
    else if (view.type === "playlist") { collection = data.playlists; key = "name"; }
    if (collection) for (var j = 0; j < collection.length; j += 1) if (collection[j].id === view.id) return collection[j][key];
    return t(view.type === "new" ? "fresh" : view.type === "continue" ? "resume" : view.type === "watched" ? "watched" : "all");
  }
  function videosForView() {
    var result = [], term = normalize(search), playlistOrder = {}, i, video;
    if (view.type === "playlist") for (i = 0; i < data.entries.length; i += 1) if (data.entries[i].playlistId === view.id) playlistOrder[data.entries[i].videoId] = data.entries[i].position;
    for (i = 0; i < data.videos.length; i += 1) {
      video = data.videos[i];
      if (term) {
        var matchesTerm = normalize(video.title).indexOf(term) !== -1 || normalize(video.channelTitle).indexOf(term) !== -1;
        for (var c = 0; !matchesTerm && c < data.channels.length; c += 1) if (data.channels[c].id === video.channelId && normalize(data.channels[c].title).indexOf(term) !== -1) matchesTerm = true;
        for (var p = 0; !matchesTerm && p < data.entries.length; p += 1) {
          if (data.entries[p].videoId !== video.id) continue;
          for (var pl = 0; pl < data.playlists.length; pl += 1) if (data.playlists[pl].id === data.entries[p].playlistId && normalize(data.playlists[pl].name).indexOf(term) !== -1) matchesTerm = true;
        }
        if (!matchesTerm) continue;
      }
      if (view.type === "continue" && !progress[video.id]) continue;
      if (view.type === "watched" && !video.watched) continue;
      if (view.type === "channel" && video.channelId !== view.id) continue;
      if (view.type === "playlist" && playlistOrder[video.id] === undefined) continue;
      if (view.type === "group") {
        var found = false;
        for (var m = 0; m < data.memberships.length; m += 1) if (data.memberships[m].groupId === view.id && data.memberships[m].channelId === video.channelId) found = true;
        if (!found) continue;
      }
      result.push(video);
    }
    result.sort(function (a, b) {
      if (view.type === "new") return String(b.addedAt || "").localeCompare(String(a.addedAt || ""));
      if (view.type === "continue") return Number((progress[b.id] || {}).updatedAt || 0) - Number((progress[a.id] || {}).updatedAt || 0);
      if (view.type === "playlist") return Number(playlistOrder[a.id]) - Number(playlistOrder[b.id]);
      return String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""));
    });
    return result;
  }
  function card(video, index) {
    var itemProgress = progress[video.id], length = duration(video.duration || (itemProgress || {}).duration);
    var status = video.watched ? t("watchedStatus") : itemProgress ? t("inProgress") : t("notStarted");
    var loadingMode = index < 4 ? "eager" : "lazy";
    return '<article class="legacy-card"><button class="legacy-thumb-button" data-play="' + escapeHtml(video.id) + '" aria-label="' + escapeHtml(t("play") + ": " + video.title) + '"><img class="legacy-thumb" src="https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/hqdefault.jpg" width="320" height="180" loading="' + loadingMode + '" alt="">' + (length ? '<span class="legacy-duration">' + length + '</span>' : '') + '<span class="legacy-play">▶</span></button><div class="legacy-card-copy"><span class="legacy-status">' + escapeHtml(status) + '</span><strong>' + escapeHtml(video.title) + '</strong><span class="legacy-channel">' + escapeHtml(video.channelTitle) + '</span></div></article>';
  }
  function renderVideoList() {
    var list = document.getElementById("legacy-video-list");
    if (!list) return;
    var videos = videosForView(), html = '<h1 class="legacy-heading">' + escapeHtml(titleForView()) + '</h1>';
    if (!videos.length) html += '<p class="legacy-message">' + t("empty") + '</p>';
    else {
      var visibleVideos = playerTools.visiblePage(videos, visibleVideoCount);
      html += '<div class="legacy-grid">';
      for (var i = 0; i < visibleVideos.length; i += 1) html += card(visibleVideos[i], i);
      html += '</div>';
      if (visibleVideos.length < videos.length) html += '<button class="legacy-button legacy-more" id="legacy-more" type="button">' + t("loadMore") + '</button>';
    }
    list.innerHTML = html;
    var buttons = list.getElementsByTagName("button"), j;
    for (j = 0; j < buttons.length; j += 1) {
      if (buttons[j].getAttribute("data-play")) buttons[j].onclick = function () {
        var id = this.getAttribute("data-play");
        discardPlayer();
        for (var k = 0; k < data.videos.length; k += 1) if (data.videos[k].id === id) currentVideo = data.videos[k];
        render();
        var player = document.getElementById("legacy-player");
        if (player && player.scrollIntoView) player.scrollIntoView(true);
      };
    }
    var moreButton = document.getElementById("legacy-more");
    if (moreButton) moreButton.onclick = function () { visibleVideoCount += pageSize; renderVideoList(); };
  }
  function render() {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    preserveAndDestroyPlayer();
    if (loading) { root.innerHTML = '<p class="legacy-message">' + t("loading") + '</p>'; return; }
    if (failed) { root.innerHTML = '<p class="legacy-message">' + t("loadError") + ' <button class="legacy-button" id="legacy-retry">' + t("refresh") + '</button></p>'; document.getElementById("legacy-retry").onclick = load; return; }
    var html = '<header class="legacy-header"><div class="legacy-brand"><strong>' + t("brand") + '</strong><span>' + t("subtitle") + '</span></div><form id="legacy-search-form" class="legacy-search-form"><input id="legacy-search" class="legacy-search" type="search" placeholder="' + escapeHtml(t("search")) + '" value="' + escapeHtml(search) + '"><button class="legacy-button" type="submit">' + t("searchButton") + '</button></form><div><button class="legacy-button" id="legacy-language">' + t("language") + '</button> <button class="legacy-button" id="legacy-refresh">' + t("refresh") + '</button></div></header><div class="legacy-layout">' + navMarkup() + '<main class="legacy-main">';
    if (currentVideo) {
      var saved = playerSnapshot || { position: Number((progress[currentVideo.id] || {}).position || 0) };
      var origin = window.location.protocol + "//" + window.location.host;
      var embedUrl = playerTools.buildEmbedUrl(currentVideo.id, origin, captionsEnabled, language, saved.position);
      var savedDuration = Number(currentVideo.duration || (progress[currentVideo.id] || {}).duration || 0);
      html += '<section id="legacy-player" class="legacy-player"><div class="legacy-player-head"><strong>' + escapeHtml(currentVideo.title) + '</strong><button class="legacy-button" id="legacy-close">' + t("close") + '</button></div><iframe id="legacy-youtube" class="legacy-iframe" title="' + escapeHtml(currentVideo.title) + '" src="' + escapeHtml(embedUrl) + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen="allowfullscreen" tabindex="0" frameborder="0"></iframe><div class="legacy-player-controls" role="group" aria-label="' + escapeHtml(t("subtitle")) + '"><div class="legacy-progress-row"><span id="legacy-player-current">0:00</span><input id="legacy-seek" type="range" min="0" max="' + Math.max(1, Math.floor(savedDuration)) + '" step="1" value="' + Math.max(0, Math.floor(saved.position || 0)) + '" aria-label="' + escapeHtml(t("seek")) + '" disabled><span id="legacy-player-duration">' + escapeHtml(playerTools.formatTime(savedDuration)) + '</span></div><div class="legacy-control-row"><button class="legacy-button" id="legacy-seek-back" type="button" aria-label="' + escapeHtml(t("back10")) + '" disabled>−١٠</button><button class="legacy-button legacy-primary" id="legacy-play-pause" type="button" aria-pressed="true" disabled>' + t("pause") + '</button><button class="legacy-button" id="legacy-seek-forward" type="button" aria-label="' + escapeHtml(t("forward10")) + '" disabled>+١٠</button><label class="legacy-volume-control"><span>' + t("volume") + '</span><input id="legacy-volume" type="range" min="0" max="100" step="1" value="100" aria-label="' + escapeHtml(t("volume")) + '" disabled></label><button class="legacy-button" id="legacy-mute" type="button" aria-pressed="false" disabled>' + t("mute") + '</button><button class="legacy-button" id="legacy-toggle-captions" type="button" aria-pressed="' + (captionsEnabled ? 'true' : 'false') + '" disabled>' + t(captionsEnabled ? "hideCaptions" : "showCaptions") + '</button><button class="legacy-button" id="legacy-fullscreen" type="button" aria-label="' + escapeHtml(t("fullscreen")) + '" disabled>⛶</button></div><p class="legacy-player-help">' + t("playerHelp") + '</p><p id="legacy-player-error" class="legacy-error" style="display:none">' + t("playerError") + '</p></div><a class="legacy-youtube" target="_blank" href="https://www.youtube.com/watch?v=' + encodeURIComponent(currentVideo.id) + '">' + t("openYoutube") + '</a></section>';
    }
    html += '<div id="legacy-video-list"></div>';
    root.innerHTML = html + '</main></div>';
    renderVideoList();
    document.getElementById("legacy-search-form").onsubmit = function (event) { event.preventDefault(); search = document.getElementById("legacy-search").value; visibleVideoCount = pageSize; renderVideoList(); };
    document.getElementById("legacy-language").onclick = function () { language = language === "ar" ? "en" : "ar"; try { window.localStorage.setItem("qanaaty-tv-language", language); } catch (ignore) {} render(); };
    document.getElementById("legacy-refresh").onclick = load;
    var buttons = root.getElementsByTagName("button"), j;
    for (j = 0; j < buttons.length; j += 1) {
      if (buttons[j].getAttribute("data-view")) buttons[j].onclick = function () { discardPlayer(); view = { type: this.getAttribute("data-view"), id: this.getAttribute("data-id") || "" }; currentVideo = null; visibleVideoCount = pageSize; render(); };
    }
    var closeButton = document.getElementById("legacy-close");
    if (closeButton) closeButton.onclick = function () { discardPlayer(); currentVideo = null; render(); };
    if (currentVideo) {
      var generation = playerGeneration;
      setupPlayerControls(generation);
      initializeYouTubePlayer(generation);
    }
  }
  pairing(false);
  load();
})();
