import unittest

from qanaaty_jsc_android import _format_selector, _select_playback_formats, _validate_video_id


class AndroidSourceTests(unittest.TestCase):
    def test_quality_selector_requests_single_progressive_h264_aac_mp4(self):
        self.assertEqual(
            "best[height<=360][ext=mp4][vcodec^=avc1][acodec^=mp4a][protocol=https]",
            _format_selector(360),
        )
        self.assertIn("height<=720", _format_selector(0))

    def test_rejects_unknown_quality_and_untrusted_ids_before_network(self):
        for value in (240, 1440, True, "720"):
            with self.assertRaises(ValueError):
                _format_selector(value)
        for value in ("invalid", "dQw4w9WgXcQ/", "https://youtube.com/watch?v=dQw4w9WgXcQ"):
            with self.assertRaises(ValueError):
                _validate_video_id(value)

    def test_rejects_invalid_quality_user_agent_in_resolver(self):
        # The resolver rejects malformed platform input before opening a YouTube request.
        from qanaaty_jsc_android import resolve_json

        with self.assertRaises(ValueError):
            resolve_json("dQw4w9WgXcQ", 360, "Qanaaty\r\nHost: attacker.example")

    def test_selects_combined_stream_when_available(self):
        info = {"formats": [
            {"url": "https://rr1.googlevideo.com/video", "height": 360, "ext": "mp4",
             "vcodec": "avc1.4d401e", "acodec": "mp4a.40.2", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/video-hq", "height": 720, "ext": "mp4",
             "vcodec": "avc1.64001f", "acodec": "mp4a.40.2", "protocol": "https"},
        ]}

        selected = _select_playback_formats(info, 360)

        self.assertEqual("https://rr1.googlevideo.com/video", selected["url"])
        self.assertNotIn("audio_url", selected)

    def test_falls_back_to_compatible_split_video_and_audio_under_quality_cap(self):
        info = {"formats": [
            {"url": "https://rr1.googlevideo.com/v720", "height": 720, "ext": "mp4",
             "vcodec": "avc1.64001f", "acodec": "none", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/v360", "height": 360, "ext": "mp4",
             "vcodec": "avc1.4d401e", "acodec": "none", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/aac", "ext": "m4a",
             "vcodec": "none", "acodec": "mp4a.40.2", "protocol": "https", "abr": 128},
            {"url": "https://rr1.googlevideo.com/opus", "ext": "webm",
             "vcodec": "none", "acodec": "opus", "protocol": "https", "abr": 160},
        ]}

        selected = _select_playback_formats(info, 360)

        self.assertEqual("https://rr1.googlevideo.com/v360", selected["url"])
        self.assertEqual("https://rr1.googlevideo.com/aac", selected["audio_url"])
        self.assertEqual(360, selected["height"])

    def test_prefers_adaptive_dash_manifest_over_progressive_stream(self):
        manifest = "https://manifest.googlevideo.com/api/manifest/dash/test?expire=1800003600"
        info = {"formats": [
            {"url": "https://rr1.googlevideo.com/progressive", "height": 360, "ext": "mp4",
             "vcodec": "avc1.4d401e", "acodec": "mp4a.40.2", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/v720", "manifest_url": manifest,
             "protocol": "http_dash_segments", "height": 720, "ext": "mp4",
             "vcodec": "avc1.64001f", "acodec": "none"},
            {"url": "https://rr1.googlevideo.com/v360", "manifest_url": manifest,
             "protocol": "http_dash_segments", "height": 360, "ext": "mp4",
             "vcodec": "avc1.4d401e", "acodec": "none"},
            {"url": "https://rr1.googlevideo.com/aac", "manifest_url": manifest,
             "protocol": "http_dash_segments", "ext": "m4a", "vcodec": "none",
             "acodec": "mp4a.40.2"},
        ]}

        selected = _select_playback_formats(info, 360)

        self.assertEqual("dash", selected["mode"])
        self.assertEqual(manifest, selected["url"])
        self.assertEqual(360, selected["height"])
        self.assertNotIn("audio_url", selected)

    def test_rejects_drm_untrusted_and_over_limit_fallback_formats(self):
        info = {"formats": [
            {"url": "https://rr1.googlevideo.com/v720", "height": 720, "ext": "mp4",
             "vcodec": "avc1.64001f", "acodec": "none", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/aac", "ext": "m4a",
             "vcodec": "none", "acodec": "mp4a.40.2", "protocol": "https"},
            {"url": "https://rr1.googlevideo.com/v360", "height": 360, "ext": "mp4",
             "vcodec": "avc1.4d401e", "acodec": "none", "protocol": "https", "has_drm": True},
            {"url": "https://rr1.googlevideo.com/aac2", "ext": "m4a",
             "vcodec": "none", "acodec": "mp4a.40.2", "protocol": "https", "has_drm": True},
        ]}

        with self.assertRaises(ValueError):
            _select_playback_formats(info, 360)
        with self.assertRaises(ValueError):
            _select_playback_formats(info, 1440)

if __name__ == "__main__":
    unittest.main()
