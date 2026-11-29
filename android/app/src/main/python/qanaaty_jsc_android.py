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


def _is_googlevideo_url(value):
    from urllib.parse import urlparse

    if not isinstance(value, str) or len(value) > 8192:
        return False
    try:
        parsed = urlparse(value)
        port = parsed.port
    except ValueError:
        return False
    host = (parsed.hostname or "").lower()
    return (
        parsed.scheme == "https"
        and (host == "googlevideo.com" or host.endswith(".googlevideo.com"))
        and parsed.username is None
        and parsed.password is None
        and port in (None, 443)
        and parsed.fragment == ""
    )


def _format_headers(value):
    headers = value if isinstance(value, dict) else {}
    result = {}
    allowed = {"user-agent", "referer", "origin", "accept", "accept-language"}
    for name, content in headers.items():
        if not isinstance(name, str) or name.lower() not in allowed:
            continue
        if not isinstance(content, str) or len(content) > 2000 or "\r" in content or "\n" in content:
            continue
        result[name] = content
    return result


def _format_rank(value):
    return (
        int(value.get("height") or 0),
        float(value.get("tbr") or 0),
        float(value.get("fps") or 0),
    )


def _select_playback_formats(info, max_height):
    if not isinstance(max_height, int) or max_height not in (0, 360, 480, 720, 1080):
        raise ValueError("Invalid playback quality")
    if not isinstance(info, dict):
        raise ValueError("YouTube did not return video formats")
    height_limit = max_height or 720
    formats = info.get("formats")
    if not isinstance(formats, list):
        raise ValueError("YouTube did not return video formats")

    def valid_stream(item):
        return (
            isinstance(item, dict)
            and _is_googlevideo_url(item.get("url"))
            and item.get("protocol") in (None, "https")
            and not item.get("has_drm")
        )

    dash_videos = [
        item for item in formats
        if isinstance(item, dict)
        and _is_googlevideo_url(item.get("manifest_url"))
        and item.get("protocol") in (None, "https", "http_dash_segments")
        and not item.get("has_drm")
        and (item.get("height") or 0) <= height_limit
        and item.get("ext") == "mp4"
        and str(item.get("vcodec") or "").startswith("avc1")
        and item.get("acodec") == "none"
    ]
    for video in sorted(dash_videos, key=_format_rank, reverse=True):
        manifest_url = video["manifest_url"]
        audio_available = any(
            isinstance(item, dict)
            and item.get("manifest_url") == manifest_url
            and item.get("protocol") in (None, "https", "http_dash_segments")
            and not item.get("has_drm")
            and item.get("ext") == "m4a"
            and item.get("vcodec") == "none"
            and str(item.get("acodec") or "").startswith("mp4a")
            for item in formats
        )
        if audio_available:
            return {
                "mode": "dash",
                "url": manifest_url,
                "height": video.get("height"),
                "ext": "mpd",
                "vcodec": video.get("vcodec"),
                "acodec": "mp4a",
                "http_headers": _format_headers(video.get("http_headers") or info.get("http_headers")),
            }

    progressive = [
        item for item in formats
        if valid_stream(item)
        and (item.get("height") or 0) <= height_limit
        and item.get("ext") == "mp4"
        and str(item.get("vcodec") or "").startswith("avc1")
        and str(item.get("acodec") or "").startswith("mp4a")
    ]
    if progressive:
        selected = max(progressive, key=_format_rank)
        return {
            "url": selected["url"],
            "height": selected.get("height"),
            "ext": selected.get("ext"),
            "vcodec": selected.get("vcodec"),
            "acodec": selected.get("acodec"),
            "http_headers": _format_headers(selected.get("http_headers") or info.get("http_headers")),
        }

    videos = [
        item for item in formats
        if valid_stream(item)
        and (item.get("height") or 0) <= height_limit
        and item.get("ext") == "mp4"
        and str(item.get("vcodec") or "").startswith("avc1")
        and item.get("acodec") == "none"
    ]
    audios = [
        item for item in formats
        if valid_stream(item)
        and item.get("ext") == "m4a"
        and item.get("vcodec") == "none"
        and str(item.get("acodec") or "").startswith("mp4a")
    ]
    if not videos or not audios:
        raise ValueError("YouTube did not offer compatible video and audio streams")
    video = max(videos, key=_format_rank)
    audio = max(audios, key=lambda item: float(item.get("abr") or item.get("tbr") or 0))
    return {
        "url": video["url"],
        "audio_url": audio["url"],
        "height": video.get("height"),
        "ext": video.get("ext"),
        "vcodec": video.get("vcodec"),
        "acodec": audio.get("acodec"),
        "audio_ext": audio.get("ext"),
        "audio_vcodec": audio.get("vcodec"),
        "http_headers": _format_headers(video.get("http_headers") or info.get("http_headers")),
        "audio_http_headers": _format_headers(audio.get("http_headers") or info.get("http_headers")),
    }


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


def resolve_playback_json(video_id, max_height, user_agent):
    import json

    _validate_video_id(video_id)
    _format_selector(max_height)
    if not isinstance(user_agent, str) or not 1 <= len(user_agent) <= 512 or "\r" in user_agent or "\n" in user_agent:
        raise ValueError("Invalid playback user agent")

    _register_android_provider()
    from yt_dlp import YoutubeDL

    options = {
        "ignoreconfig": True,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "skip_download": True,
        "http_headers": {"User-Agent": user_agent},
        "socket_timeout": 20,
        "retries": 1,
        "extractor_retries": 1,
        "js_runtimes": {},
    }
    url = f"https://www.youtube.com/watch?v={video_id}"
    with YoutubeDL(options) as downloader:
        info = downloader.extract_info(url, download=False, process=False)
    result = _select_playback_formats(info, max_height)
    return json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
