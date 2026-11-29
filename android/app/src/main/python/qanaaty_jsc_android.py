"""yt-dlp source resolution and its Android JavaScript challenge provider."""

_ANDROID_PROVIDER_REGISTERED = False


def _register_android_provider():
    global _ANDROID_PROVIDER_REGISTERED
    if _ANDROID_PROVIDER_REGISTERED:
        return

    from yt_dlp.extractor.youtube.jsc._builtin.ejs import EJSBaseJCP
    from yt_dlp.extractor.youtube.jsc.provider import (
        JsChallengeProvider,
        JsChallengeRequest,
        register_preference,
        register_provider,
    )
    from yt_dlp.extractor.youtube.pot._provider import BuiltinIEContentProvider


    @register_provider
    class AndroidWebViewJCP(EJSBaseJCP, BuiltinIEContentProvider):
        PROVIDER_NAME = "android-webview"
        JS_RUNTIME_NAME = "android-webview"

        def is_available(self):
            return True

        def _run_js_runtime(self, source):
            from java import jclass

            try:
                return str(jclass("app.qanaaty.media.AndroidJavascriptRuntime").evaluate(source))
            except Exception as error:
                from yt_dlp.extractor.youtube.jsc.provider import JsChallengeProviderError

                raise JsChallengeProviderError(f"Android JavaScript engine failed: {error}") from error


    @register_preference(AndroidWebViewJCP)
    def android_webview_preference(provider: JsChallengeProvider, requests: list[JsChallengeRequest]) -> int:
        return 1_100

    _ANDROID_PROVIDER_REGISTERED = True


def _validate_video_id(video_id):
    import re

    if not isinstance(video_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError("Invalid video ID")


def _format_selector(max_height):
    if not isinstance(max_height, int) or max_height not in (0, 360, 480, 720, 1080):
        raise ValueError("Invalid playback quality")
    height = max_height or 720
    return f"best[height<={height}][ext=mp4][vcodec^=avc1][acodec^=mp4a][protocol=https]"


def resolve_json(video_id, max_height, user_agent):
    import json

    _validate_video_id(video_id)
    if not isinstance(user_agent, str) or not 1 <= len(user_agent) <= 512 or "\r" in user_agent or "\n" in user_agent:
        raise ValueError("Invalid playback user agent")
    format_selector = _format_selector(max_height)

    _register_android_provider()
    from yt_dlp import YoutubeDL

    options = {
        "ignoreconfig": True,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "format": format_selector,
        "http_headers": {"User-Agent": user_agent},
        "socket_timeout": 20,
        "retries": 1,
        "extractor_retries": 1,
        "js_runtimes": {},
    }
    url = f"https://www.youtube.com/watch?v={video_id}"
    with YoutubeDL(options) as downloader:
        info = downloader.extract_info(url, download=False)
    if not isinstance(info, dict) or info.get("requested_formats"):
        raise ValueError("YouTube did not offer a compatible combined stream")
    result = {
        key: info.get(key)
        for key in ("url", "height", "ext", "vcodec", "acodec", "http_headers")
        if info.get(key) is not None
    }
    if not result.get("url"):
        raise ValueError("YouTube did not return a playable stream")
    return json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
