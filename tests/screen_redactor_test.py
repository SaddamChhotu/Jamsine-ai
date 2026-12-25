"""Unit tests for Skydive side-by-side sensitive window redaction & OCR hash cache."""

from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path

from PIL import Image

COMPUTER_DIR = Path(__file__).resolve().parents[1] / "resources" / "jasmine-computer"
if str(COMPUTER_DIR) not in sys.path:
    sys.path.insert(0, str(COMPUTER_DIR))

import screen_redactor  # noqa: E402


class ScreenRedactorAndOcrCacheTests(unittest.TestCase):
    def test_detects_sensitive_titles_and_processes_accurately(self):
        for title, proc in [
            ("Personal Vault - 1Password", "chrome.exe"),
            ("Google Chrome (Incognito)", "chrome.exe"),
            ("Microsoft Edge - InPrivate", "msedge.exe"),
            ("Enter Password", "notepad.exe"),
            ("Windows Security", "explorer.exe"),
            ("Database.kdbx", "KeePassXC.exe"),
            ("Unlock", "bitwarden.exe"),
            ("Sign in", "CredentialUIBroker.exe"),
        ]:
            self.assertTrue(
                screen_redactor.is_sensitive_window(title, proc),
                f"Expected sensitive match for ({title!r}, {proc!r})",
            )

        for title, proc in [
            ("Calculator", "ApplicationFrameHost.exe"),
            ("Untitled - Notepad", "notepad.exe"),
            ("Jasmine AI - Visual Studio Code", "Code.exe"),
            ("YouTube - Google Chrome", "chrome.exe"),
        ]:
            self.assertFalse(
                screen_redactor.is_sensitive_window(title, proc),
                f"Did not expect sensitive match for ({title!r}, {proc!r})",
            )

    def test_redacts_only_sensitive_region_on_copy_without_mutating_original_shot(self):
        original = Image.new("RGB", (200, 100), (240, 240, 240))
        # Physical screen is 2000x1000, scaled screenshot is 200x100 (scale = 0.1).
        # Sensitive window occupies right half [1000, 200, 1800, 800] -> [100, 20, 180, 80].
        masked, count = screen_redactor.redact_screenshot(
            original,
            (2000, 1000),
            rects_provider=lambda _w, _h: [(1000, 200, 1800, 800)],
        )
        self.assertEqual(count, 1)
        self.assertIsNot(masked, original)
        # Original image used by target_guard/ImageChops must remain completely untouched
        self.assertEqual(original.getpixel((140, 50)), (240, 240, 240))
        # Masked copy must black out inside the sensitive box and preserve outside pixels
        self.assertEqual(masked.getpixel((140, 50)), screen_redactor.MASK_FILL_RGB)
        self.assertEqual(masked.getpixel((30, 50)), (240, 240, 240))

    def test_no_sensitive_windows_returns_original_zero_overhead(self):
        original = Image.new("RGB", (100, 80), (220, 220, 220))
        out, count = screen_redactor.redact_screenshot(
            original,
            (1000, 800),
            rects_provider=lambda _w, _h: [],
        )
        self.assertEqual(count, 0)
        self.assertIs(out, original)

    def test_ocr_hash_cache_reuses_identical_screenshot_and_recomputes_on_pixel_change(self):
        ocr_calls = 0

        def fake_ocr(_png):
            nonlocal ocr_calls
            ocr_calls += 1
            return "0\tSave", [{"left": 10, "top": 20, "width": 40, "height": 16}]

        cache = screen_redactor.OcrHashCache(max_entries=2)

        def make_png(color):
            buf = io.BytesIO()
            Image.new("RGB", (20, 20), color).save(buf, format="PNG")
            return buf.getvalue()

        png_a = make_png((10, 20, 30))
        png_b = make_png((10, 20, 31))  # 1-channel pixel change
        png_c = make_png((10, 20, 32))

        res1 = cache.get_or_compute(png_a, fake_ocr)
        res2 = cache.get_or_compute(png_a, fake_ocr)
        self.assertEqual(res1, res2)
        self.assertEqual(ocr_calls, 1)

        # Even 1 pixel change must bust cache and run fresh OCR
        cache.get_or_compute(png_b, fake_ocr)
        self.assertEqual(ocr_calls, 2)

        # Bounded eviction keeps RAM tiny (max_entries=2 evicts png_a when png_c enters)
        cache.get_or_compute(png_c, fake_ocr)
        self.assertEqual(ocr_calls, 3)
        cache.get_or_compute(png_a, fake_ocr)
        self.assertEqual(ocr_calls, 4)

    def test_runner_wires_screen_redactor_and_ocr_hash_cache(self):
        runner_src = (COMPUTER_DIR / "runner.py").read_text(encoding="utf-8")
        self.assertIn("screen_redactor.redact_screenshot(shot", runner_src)
        self.assertIn("screen_redactor.OcrHashCache(", runner_src)
        self.assertIn("model_shot.save(buf, format=\"PNG\")", runner_src)


if __name__ == "__main__":
    unittest.main()
