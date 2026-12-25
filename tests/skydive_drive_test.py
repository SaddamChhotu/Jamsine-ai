"""Unit tests for Jasmine Skydive 2.0 Cross-App Drive Engine (pure synthetic frames & mock model)."""

from __future__ import annotations

import json
import sys
import threading
import time
import unittest
from pathlib import Path

from PIL import Image

COMPUTER_DIR = Path(__file__).resolve().parents[1] / "resources" / "jasmine-computer"
if str(COMPUTER_DIR) not in sys.path:
    sys.path.insert(0, str(COMPUTER_DIR))

import skydive_drive as drv  # noqa: E402


class RecordingEmitter:
    def __init__(self) -> None:
        self.events = []

    def send(self, event: str, **fields) -> None:
        self.events.append({"event": event, **fields})


class SkydiveDriveTests(unittest.TestCase):
    def test_coordinate_normalization_and_clamping(self):
        self.assertEqual(drv.normalize_to_screen(500, 500, 1920, 1080), (960, 540))
        self.assertEqual(drv.normalize_to_screen(0, 0, 1920, 1080), (0, 0))
        self.assertEqual(drv.normalize_to_screen(1000, 1000, 1920, 1080), (1919, 1079))
        self.assertEqual(drv.normalize_to_screen(1500, -20, 1920, 1080), (1919, 0))

    def test_parse_action_json_handles_fences_and_rejects_bad_actions(self):
        parsed = drv.parse_action_json('```json\n{"thought":"Click search","action":"click","x":300,"y":120}\n```')
        self.assertEqual(parsed["action"], "click")
        self.assertEqual(parsed["x"], 300)
        with self.assertRaises(ValueError):
            drv.parse_action_json('{"action":"run_shell","text":"whoami"}')

    def test_validate_web_url_allows_any_website_and_blocks_unsafe_schemes(self):
        self.assertEqual(drv.validate_web_url("drfone.wondershare.net"), "https://drfone.wondershare.net")
        self.assertEqual(drv.validate_web_url("https://example.org/test?q=1"), "https://example.org/test?q=1")
        for bad in ("file:///C:/Windows/win.ini", "javascript:alert(1)", "data:text/html,x", "cmd:calc"):
            self.assertIsNone(drv.validate_web_url(bad))

    def test_smart_gate_pauses_only_on_critical_actions(self):
        # Normal navigation & typing pass smoothly in smart_gate
        self.assertFalse(drv.is_sensitive_action({"action": "click", "thought": "Click search bar"}, "smart_gate")[0])
        self.assertFalse(drv.is_sensitive_action({"action": "type_text", "text": "laptops under 50000"}, "smart_gate")[0])
        # Critical actions pause
        self.assertTrue(drv.is_sensitive_action({"action": "click", "thought": "Click Pay Now for UPI payment"}, "smart_gate")[0])
        self.assertTrue(drv.is_sensitive_action({"action": "click", "thought": "Click Send Email"}, "smart_gate")[0])
        self.assertTrue(drv.is_sensitive_action({"action": "click", "thought": "Confirm", "sensitive": True, "sensitive_reason": "Permanent delete"}, "smart_gate")[0])
        self.assertTrue(drv.is_sensitive_action({"action": "hotkey", "keys": ["alt", "f4"]}, "smart_gate")[0])
        # Strict pauses normal click too; full_auto allows
        self.assertTrue(drv.is_sensitive_action({"action": "click", "thought": "Click search bar"}, "strict")[0])
        self.assertFalse(drv.is_sensitive_action({"action": "click", "thought": "Click Pay Now"}, "full_auto")[0])

    def test_cross_app_multi_step_drive_with_self_correction_and_steering(self):
        em = RecordingEmitter()
        executed = []
        seen_prompts = []
        windows = [("Desktop", "explorer.exe"), ("Google Chrome", "chrome.exe"), ("Untitled - Notepad", "notepad.exe")]
        win_idx = [0]
        frame_color = [(20, 20, 20)]

        replies = iter([
            json.dumps({"thought": "Click Chrome icon", "action": "click", "x": 200, "y": 900}),
            json.dumps({"thought": "Switch to Notepad and type note", "action": "type_text", "text": "Hello Skydive"}),
            json.dumps({"thought": "All done", "action": "done", "text": "दोनों ऐप में काम पूरा हो गया।"}),
        ])

        def fake_model(messages):
            seen_prompts.append(messages[1]["content"][0]["text"])
            return next(replies)

        def fake_capture():
            return Image.new("RGB", (320, 180), frame_color[0])

        def fake_exec(act, _sw, _sh):
            executed.append(act["action"])
            # Step 1 leaves frame unchanged to test self-correction hint; Step 2 changes window & frame
            if len(executed) == 2:
                frame_color[0] = (200, 220, 240)
            win_idx[0] = min(len(windows) - 1, win_idx[0] + 1)

        sess = drv.SkydiveDriveSession(
            task_id="t-cross",
            task_text="Open Chrome then type in Notepad",
            model="gemini-4-hydrogen",
            api_url="http://127.0.0.1:11434/v1",
            api_key="local",
            max_steps=5,
            safety_mode="smart_gate",
            emit=em,
            model_caller=fake_model,
            capture_fn=fake_capture,
            uia_fn=lambda _w, _h: ["[Btn] Search @(200,100)"],
            executor_fn=fake_exec,
            mouse_pos_fn=lambda: (100, 100),
            screen_size_fn=lambda: (1920, 1080),
            active_win_fn=lambda: windows[win_idx[0]],
        )
        sess.steer("Use Hindi summary")
        res = sess.run()
        self.assertEqual(res["status"], "done")
        self.assertEqual(executed, ["click", "type_text"])
        self.assertIn("Use Hindi summary", seen_prompts[0])
        # Second step should see the self-correction note because Step 1 frame did not change
        self.assertIn("NO visible screen change", seen_prompts[1])

    def test_smart_gate_confirmation_approve_and_mouse_takeover(self):
        em = RecordingEmitter()
        executed = []
        replies = iter([
            json.dumps({"thought": "Click Send Email", "action": "click", "x": 500, "y": 500, "sensitive": True, "sensitive_reason": "ईमेल भेजने की पुष्टि करें"}),
            json.dumps({"thought": "Done", "action": "done", "text": "ईमेल भेज दिया गया।"}),
        ])
        mouse_pos = [(100, 100)]

        sess = drv.SkydiveDriveSession(
            task_id="t-gate",
            task_text="Send email",
            model="gemini-4-hydrogen",
            api_url="http://127.0.0.1:11434/v1",
            api_key="local",
            max_steps=4,
            safety_mode="smart_gate",
            emit=em,
            model_caller=lambda _m: next(replies),
            capture_fn=lambda: Image.new("RGB", (240, 135), (50, 50, 50)),
            uia_fn=lambda _w, _h: [],
            executor_fn=lambda act, _w, _h: executed.append(act["action"]),
            mouse_pos_fn=lambda: mouse_pos[0],
            screen_size_fn=lambda: (1920, 1080),
            active_win_fn=lambda: ("Mail - Chrome", "chrome.exe"),
        )

        # Approve from a background thread as soon as confirm_required is emitted
        def approver():
            deadline = time.monotonic() + 3.0
            while time.monotonic() < deadline:
                if any(e["event"] == "confirm_required" for e in em.events):
                    sess.approve()
                    return
                time.sleep(0.02)

        t = threading.Thread(target=approver, daemon=True)
        t.start()
        res = sess.run()
        t.join(timeout=2.0)
        self.assertEqual(res["status"], "done")
        self.assertEqual(executed, ["click"])

        # Mouse movement takeover check
        sess2 = drv.SkydiveDriveSession(
            task_id="t-mouse",
            task_text="Click something",
            model="gemini-4-hydrogen",
            api_url="http://127.0.0.1:11434/v1",
            api_key="local",
            emit=RecordingEmitter(),
            model_caller=lambda _m: json.dumps({"thought": "Click", "action": "click", "x": 100, "y": 100}),
            capture_fn=lambda: Image.new("RGB", (240, 135), (10, 10, 10)),
            uia_fn=lambda _w, _h: [],
            executor_fn=lambda _a, _w, _h: None,
            mouse_pos_fn=lambda: (400, 400),
            screen_size_fn=lambda: (1920, 1080),
            active_win_fn=lambda: ("Notepad", "notepad.exe"),
        )
        sess2._last_agent_mouse = (100, 100)
        res2 = sess2.run()
        self.assertEqual(res2["status"], "interrupted")

    def test_auto_retries_once_on_truncated_json_and_uses_safe_token_budget(self):
        self.assertGreaterEqual(drv.DRIVE_MAX_TOKENS, 2048)
        calls = [0]

        def flaky_model(_messages):
            calls[0] += 1
            if calls[0] == 1:
                # Simulates the exact Gemini thinking-truncation bug reported live
                return '{"thought": "GitH'
            return json.dumps({"thought": "Opened GitHub", "action": "done", "text": "GitHub खुल गया।"})

        sess = drv.SkydiveDriveSession(
            task_id="t-retry",
            task_text="Open GitHub",
            model="gemini-3.8-flash",
            api_url="https://generativelanguage.googleapis.com/v1beta/openai",
            api_key="synthetic",
            emit=RecordingEmitter(),
            model_caller=flaky_model,
            capture_fn=lambda: Image.new("RGB", (240, 135), (20, 20, 20)),
            uia_fn=lambda _w, _h: [],
            executor_fn=lambda _a, _w, _h: None,
            mouse_pos_fn=lambda: (50, 50),
            screen_size_fn=lambda: (1920, 1080),
            active_win_fn=lambda: ("Desktop", "explorer.exe"),
        )
        res = sess.run()
        self.assertEqual(res["status"], "done")
        self.assertEqual(calls[0], 2)


if __name__ == "__main__":
    unittest.main()
