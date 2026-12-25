"""Offline Settings coverage for Gemini's shared text model rules."""
from pathlib import Path
import sys
from unittest import TestCase

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'resources' / 'jasmine-voice'))
from jasmine_voice.providers import _is_gemini_brain


class CatalogTests(TestCase):
    def test_versionless_text_and_non_chat_roles(self):
        for name in ('gemini-helium','gemini-4-hydrogen','gemini-4-neon',
                     'gemini-future','gemini-3.8-flash','gemini-3.5-flash-lite'):
            self.assertTrue(_is_gemini_brain(name),name)
        for name in ('gemini-live-1','gemini-4-live','gemini-text-tts','gemini-image-1',
                     'gemini-embedding-2','gemini-4-transcribe','gemini-tts','unrelated'):
            self.assertFalse(_is_gemini_brain(name),name)
