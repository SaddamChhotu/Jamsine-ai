"""Regression test: resources/wake_word_bg.py must import cleanly when sr is lazy (None)."""

import importlib.util
from pathlib import Path
import unittest


class WakeWordImportTest(unittest.TestCase):
    def test_wake_word_imports_without_speech_recognition_loaded(self):
        script = Path(__file__).resolve().parent.parent / "resources" / "wake_word_bg.py"
        spec = importlib.util.spec_from_file_location("wake_word_bg_test_mod", script)
        self.assertIsNotNone(spec)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        self.assertIsNone(mod.sr)
        self.assertTrue(callable(mod._close_mic_safely))
        # Must tolerate None safely
        mod._close_mic_safely(None)


if __name__ == "__main__":
    unittest.main()
