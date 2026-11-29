import unittest

from qanaaty_jsc_android import _format_selector, _validate_video_id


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

if __name__ == "__main__":
    unittest.main()
