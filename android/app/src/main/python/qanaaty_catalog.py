"""Bounded, metadata-only YouTube catalog extraction for the Android app."""

import itertools
import json
import math

from yt_dlp import YoutubeDL


_ENTRY_FIELDS = (
    "id",
    "title",
    "timestamp",
    "duration",
    "url",
    "webpage_url",
    "is_short",
    "kind",
    "availability",
    "channel_id",
    "channel",
    "uploader_id",
    "uploader",
    "live_status",
)


def _scalar(value):
    if isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float) and math.isfinite(value):
        return value
    return None


def _entry(value):
    if value is None:
        return None
    if not isinstance(value, dict):
        return {}
    return {key: _scalar(value.get(key)) for key in _ENTRY_FIELDS if value.get(key) is not None}


def _catalog(info, entries):
    return {
        "channel_id": _scalar(info.get("channel_id") or info.get("uploader_id")),
        "title": _scalar(info.get("title") or info.get("channel") or info.get("uploader")),
        "playlist_count": _scalar(info.get("playlist_count") or info.get("n_entries")),
        "entries": [_entry(value) for value in entries],
    }


def extract_json(url, mode, start, end):
    if mode not in ("channel", "playlist"):
        raise ValueError("Unsupported catalog mode")
    if not isinstance(start, int) or not isinstance(end, int) or start < 1 or end < start:
        raise ValueError("Invalid catalog range")
    maximum = 100 if mode == "channel" else 10001
    if end - start + 1 > maximum or end > maximum:
        raise ValueError("Catalog range exceeds its limit")

    options = {
        "ignoreconfig": True,
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": "in_playlist",
        "lazy_playlist": True,
        "ignoreerrors": True,
        "socket_timeout": 20,
        "retries": 1,
        "extractor_retries": 1,
    }
    if mode == "channel":
        options["extractor_args"] = {"youtubetab": {"approximate_date": []}}

    with YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=False)
        if not isinstance(info, dict):
            raise ValueError("YouTube returned no catalog")
        entries = info.get("entries")
        if entries is None:
            raise ValueError("YouTube returned no catalog entries")
        selected = itertools.islice(entries, start - 1, end)
        result = _catalog(info, selected)
        return json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
