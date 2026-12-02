(function (global) {
  function buildPlayerVars(captionsEnabled, captionLanguage, startAt) {
    var playerVars = {
      autoplay: 1,
      controls: 1,
      disablekb: 0,
      enablejsapi: 1,
      fs: 1,
      hl: captionLanguage || "en",
      playsinline: 1,
      rel: 0
    };
    if (captionsEnabled) playerVars.cc_load_policy = 1;
    if (captionLanguage) playerVars.cc_lang_pref = captionLanguage;
    if (isFinite(startAt) && startAt > 1) playerVars.start = Math.floor(startAt);
    return playerVars;
  }

  function buildEmbedUrl(videoId, origin, captionsEnabled, captionLanguage, startAt) {
    var playerVars = buildPlayerVars(captionsEnabled, captionLanguage, startAt);
    var parameters = [];
    for (var name in playerVars) {
      if (Object.prototype.hasOwnProperty.call(playerVars, name)) {
        parameters.push(name + "=" + encodeURIComponent(playerVars[name]));
      }
    }
    if (origin) parameters.push("origin=" + encodeURIComponent(origin));
    return "https://www.youtube.com/embed/" + encodeURIComponent(videoId) + "?" + parameters.join("&");
  }

  function visiblePage(items, count) {
    return items.slice(0, Math.max(0, count));
  }

  function formatTime(seconds) {
    var total = isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    var hours = Math.floor(total / 3600);
    var minutes = Math.floor((total % 3600) / 60);
    var remainder = total % 60;
    function two(value) { return value < 10 ? "0" + value : String(value); }
    return hours ? hours + ":" + two(minutes) + ":" + two(remainder) : minutes + ":" + two(remainder);
  }

  global.QanaatyLegacyPlayer = {
    buildPlayerVars: buildPlayerVars,
    buildEmbedUrl: buildEmbedUrl,
    visiblePage: visiblePage,
    formatTime: formatTime
  };
}(window));
