"""Regression tests for post-audit Python fixes (C6, C7, H8, H9, H10, M2.4)."""

from __future__ import annotations

import ast
import asyncio
import importlib
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent
VOICE_DIR = ROOT / "resources" / "jasmine-voice"
if str(VOICE_DIR) not in sys.path:
    sys.path.insert(0, str(VOICE_DIR))


class DeepAuditPythonFixesTests(unittest.TestCase):
    def test_c6_wake_word_uses_console_writeline_and_lazy_imports(self) -> None:
        src = (ROOT / "resources" / "wake_word_bg.py").read_text(encoding="utf-8")
        # PowerShell Register-ObjectEvent must write via [Console]::WriteLine
        self.assertIn("[Console]::WriteLine", src)
        # speech_recognition and pyaudio must not be eagerly imported at module top-level
        tree = ast.parse(src)
        top_imports = set()
        for node in tree.body:
            if isinstance(node, ast.Import):
                top_imports.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                top_imports.add(node.module)
        self.assertNotIn("speech_recognition", top_imports)
        self.assertNotIn("pyaudio", top_imports)

    def test_c7_work_desk_has_starting_property(self) -> None:
        from jasmine_voice import work

        desk = work.Desk("test-desk")
        self.assertIsInstance(desk.starting, bool)
        self.assertEqual(desk.starting, False)
        self.assertIn("starting", desk.public())
        self.assertEqual(desk.public()["starting"], desk.starting)

    def test_h8_process_sensitivity_and_clipboard_private_block(self) -> None:
        from jasmine_voice import win_tools

        self.assertEqual(win_tools.classify_window_sensitivity("Database.kdbx", "KeePassXC.exe"), "password_manager")
        self.assertEqual(win_tools.classify_window_sensitivity("", "1Password.exe"), "password_manager")
        self.assertEqual(win_tools.classify_window_sensitivity("", "Bitwarden.exe"), "password_manager")
        self.assertEqual(win_tools.classify_window_sensitivity("", "consent.exe"), "security")
        self.assertEqual(win_tools.classify_window_sensitivity("", "CredentialUIBroker.exe"), "security")
        self.assertEqual(win_tools.classify_window_sensitivity("Notes - Notepad", "notepad.exe"), "")

        # Clipboard read must block while private browser window is active
        with patch.object(win_tools, "_win_active_window", return_value={"title": "InPrivate", "sensitivity": "private"}):
            res = win_tools._run_clipboard("read")
            self.assertFalse(res["ok"])
            self.assertTrue(res.get("blocked"))

    def test_h8_hands_type_text_blocks_sensitive_even_when_paste_true(self) -> None:
        from jasmine_voice import hands

        h = hands.Hands()
        h._check = MagicMock()
        h._paste_text = MagicMock(return_value=True)
        h._send_unicode_bursts = MagicMock()
        h.active_window_info = MagicMock(return_value={"title": "Vault", "process": "KeePassXC.exe"})
        with self.assertRaises(hands.HandsError):
            h.type_text("secret text", paste=True)
        h._paste_text.assert_not_called()
        h._send_unicode_bursts.assert_not_called()

    def test_h10_ears_accepts_backup_api_key_and_stops_supervisor_on_give_up(self) -> None:
        from jasmine_voice import ears

        sig = ears.SeamlessGeminiSTTService.__init__
        self.assertIn("backup_api_key", sig.__code__.co_varnames)
        src = (VOICE_DIR / "jasmine_voice" / "ears.py").read_text(encoding="utf-8")
        self.assertIn("_switch_to_backup_key", src)
        self.assertIn("self._closing = True", src)

    def test_h10_tts_gemini_accepts_backup_api_key_and_enforces_deadline(self) -> None:
        from jasmine_voice import tts_gemini

        self.assertIn("backup_api_key", tts_gemini.LiveSpeech.__init__.__code__.co_varnames)
        src = (VOICE_DIR / "jasmine_voice" / "tts_gemini.py").read_text(encoding="utf-8")
        self.assertIn("_switch_to_backup_key", src)
        self.assertIn("utterance_deadline", src)

    def test_h10_gemini_relay_blacklists_dead_key_and_recognizes_400_invalid_key(self) -> None:
        src = (VOICE_DIR / "jasmine_voice" / "gemini_relay.py").read_text(encoding="utf-8")
        self.assertIn("dead_keys", src)
        self.assertIn("API_KEY_INVALID", src)

    def test_m24_computer_runner_load_error_uses_explain_error_and_repatches_ocr(self) -> None:
        src = (ROOT / "resources" / "jasmine-computer" / "runner.py").read_text(encoding="utf-8")
        self.assertIn("_, friendly_load_err = _explain_error(err)", src)
        self.assertIn("_raw_text_coords", src)
        self.assertIn("_SENSITIVE_FG_PROC_RE", src)


class DeepAuditScreenAsyncTests(unittest.IsolatedAsyncioTestCase):
    async def test_h9_post_action_look_failure_reports_already_executed_not_not_done(self) -> None:
        from jasmine_voice import config, hands, screen

        fake_hands = MagicMock(available=True)
        fake_hands.user_moved.return_value = False
        shot = hands.Shot(data=b"fakejpg", width=100, height=100)
        fake_hands.active_window_info.return_value = {"hwnd": 10, "title": "Editor", "sensitivity": ""}
        fake_hands.capture.return_value = shot
        fake_hands.click.side_effect = lambda *a, **kw: setattr(
            fake_hands.active_window_info,
            "return_value",
            {"hwnd": 77, "title": "InPrivate", "sensitivity": "private"},
        )
        async def _run(fn, *a, **kw):
            return fn(*a, **kw)
        fake_hands.run = _run
        s = screen.ScreenTools(aim="grid", hands=fake_hands, limits=config.ScreenLimits(), emit=lambda *a, **kw: None)
        tracker = MagicMock()
        tracker.message_seq.return_value = 1
        tracker.later_tool_names.return_value = []
        s.bind(tracker)
        with patch.object(screen, "mouse_taken", return_value=False):
            await s.call("screenshot", {})
            res = await s.call("left_click", {"coordinate": [50, 50]})
        self.assertTrue(res["is_error"])
        msg_text = res["content"][0]["text"]
        self.assertIn("ACTION ALREADY EXECUTED", msg_text)
        self.assertNotIn("NOT DONE:", msg_text)


if __name__ == "__main__":
    unittest.main()
