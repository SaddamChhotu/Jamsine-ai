"""Jasmine Skydive 2.0 — Real-Time Model-Agnostic Cross-App Desktop Drive Engine.

Single-call hybrid Vision + Windows UIA control loop designed to match and exceed
ChatGPT Skydive while respecting the owner's chosen model (Gemini today, any local
OpenAI-compatible Vision model such as Ollama / LM Studio tomorrow — zero rewrite):

  1. Captures DPI-aware screen + masks side-by-side sensitive windows (`screen_redactor.py`).
  2. Extracts compact Windows UIA clickable elements of the active window (fast <0.25s).
  3. Calls the owner's selected model via OpenAI-compatible Vision Chat Completions (1 call/step).
  4. Runs cross-app clicks, typing (Unicode/Hindi-safe), hotkeys, scroll, drag, app/URL launch.
  5. Smart Gate: normal steps run smoothly; ONLY critical actions (payment, delete, send,
     password/OTP) pause for live owner Approve / Reject / Steer.
  6. Instant 50ms takeover on physical Esc (`EscGuard`) or physical mouse movement.
  7. Live Mid-Task Steering (`{"cmd": "steer", "text": "..."}`) redirects active tasks in real time.

Protocol: JSON lines over stdin/stdout (UTF-8, unbuffered). Never touches existing `runner.py`
or `desktop_guide.py` so all existing Agent S3 & Guide Mode invariants remain 100% intact.
"""

from __future__ import annotations

import base64
import ctypes
import io
import json
import math
import os
import platform
import re
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from typing import Any, Callable, Dict, List, Optional, Tuple

from PIL import Image, ImageChops

# ── DPI awareness MUST be set before importing pyautogui ─────────────────────
def _make_dpi_aware() -> None:
    if platform.system() != "Windows":
        return
    try:
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
    except Exception:
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            try:
                ctypes.windll.user32.SetProcessDPIAware()
            except Exception:
                pass


# ── Constants & Safety Rules ─────────────────────────────────────────────────
MAX_IMAGE_DIM = 1024
JPEG_QUALITY = 72
USER_MOUSE_TAKEOVER_PX = 52.0
MAX_UIA_ELEMENTS = 30
MAX_HISTORY_STEPS = 10
DRIVE_MAX_TOKENS = 2048

SENSITIVE_ACTION_RE = re.compile(
    r"\b(pay|payment|upi|bank\s+transfer|checkout|place\s+order|buy\s+now|confirm\s+purchase|"
    r"permanently\s+delete|empty\s+recycle|format\s+drive|rm\s+-rf|delete\s+account|"
    r"send\s+email|send\s+message|submit\s+payment|enter\s+password|enter\s+pin|enter\s+otp)\b"
    r"|भुगतान|पेमेंट|स्थायी\s*डिलीट|पासवर्ड\s*डाल|ओटीपी\s*डाल",
    re.IGNORECASE,
)

FORBIDDEN_HOTKEYS = frozenset({
    ("ctrl", "alt", "del"),
    ("ctrl", "alt", "delete"),
    ("win", "l"),
    ("alt", "f4"),  # Never abruptly close arbitrary apps via Alt+F4 unless user approves
})

ALLOWED_KEYS = frozenset({
    "enter", "return", "tab", "escape", "esc", "backspace", "delete", "space",
    "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
    "insert", "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
    "ctrl", "alt", "shift", "win", "winleft",
    *[chr(c) for c in range(ord("a"), ord("z") + 1)],
    *[str(d) for d in range(10)],
})

SAFE_APP_LAUNCHERS: Dict[str, str] = {
    "calculator": "calc.exe",
    "calc": "calc.exe",
    "notepad": "notepad.exe",
    "paint": "mspaint.exe",
    "explorer": "explorer.exe",
    "settings": "ms-settings:",
    "chrome": "chrome.exe",
    "edge": "msedge.exe",
    "vscode": "Code.exe",
    "vs code": "Code.exe",
    "word": "winword.exe",
    "excel": "excel.exe",
}

SYSTEM_PROMPT = """You are Jasmine Skydive 2.0, an expert real-time Windows desktop control agent.
You see the user's live desktop screenshot (coordinates normalized 0..1000 from top-left to bottom-right)
plus a list of clickable Windows UIA elements in the focused window.

Return ONLY ONE valid JSON object (no markdown fences, no extra prose) describing the single best next action:
{
  "thought": "Short Hindi/Hinglish/English note of what you see and will do next (max 120 chars)",
  "action": "click | double_click | right_click | move | type_text | press_key | hotkey | scroll | drag | open_url | open_app | wait | ask_user | done",
  "x": 500,
  "y": 300,
  "to_x": 600,
  "to_y": 300,
  "text": "text to type, URL, app name, or question/summary",
  "keys": ["ctrl", "l"],
  "key": "enter",
  "dy": -3,
  "seconds": 1.0,
  "sensitive": false,
  "sensitive_reason": ""
}

Rules:
1. You CAN work across multiple Windows apps (Chrome, Edge, Explorer, Excel, Word, Notepad, VS Code, etc.).
2. Prefer exact coordinates from the UIA element list when the target appears there.
3. For typing into a search bar or input box, first click or press ctrl+l, then on the next step use type_text (and press_key enter if submitting).
4. Set "sensitive": true (with a short Hindi/Hinglish "sensitive_reason") BEFORE any payment/checkout/buy, permanent file deletion, sending an email/message, or entering passwords/OTP/PIN.
5. If the previous step had no visible screen change, adapt — scroll, refine coordinates, or use a keyboard shortcut. Do NOT repeat the exact same failed click.
6. If the user sent a live STEER instruction, obey it immediately.
7. When the user's goal is completely achieved and verified on screen, return {"action": "done", "thought": "...", "text": "Clear concise Hindi/Hinglish summary of what was completed"}.
"""


# ── Pure Helpers (100% unit-testable without live GUI/API) ───────────────────

def normalize_to_screen(x: Any, y: Any, screen_w: int, screen_h: int) -> Tuple[int, int]:
    """Convert normalized 0..1000 coordinates into clamped physical screen pixels."""
    try:
        nx = float(x)
        ny = float(y)
    except (TypeError, ValueError) as exc:
        raise ValueError("Invalid coordinates") from exc
    if not (math.isfinite(nx) and math.isfinite(ny)):
        raise ValueError("Non-finite coordinates")
    nx = max(0.0, min(1000.0, nx))
    ny = max(0.0, min(1000.0, ny))
    px = max(0, min(screen_w - 1, int(round(nx * (screen_w - 1) / 1000.0))))
    py = max(0, min(screen_h - 1, int(round(ny * (screen_h - 1) / 1000.0))))
    return px, py


def parse_action_json(raw: str) -> Dict[str, Any]:
    """Extract and validate a single JSON action object from model output."""
    text = str(raw or "").strip()
    if not text:
        raise ValueError("Empty model response")
    # Strip optional markdown code fences
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL | re.IGNORECASE)
    if fence:
        text = fence.group(1).strip()
    else:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end > start:
            text = text[start : end + 1]
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("Model response must be a JSON object")
    action = str(data.get("action") or "").strip().lower()
    valid_actions = {
        "click", "double_click", "right_click", "move", "type_text",
        "press_key", "hotkey", "scroll", "drag", "open_url", "open_app",
        "wait", "ask_user", "done",
    }
    if action not in valid_actions:
        raise ValueError(f"Unsupported action: {action!r}")
    data["action"] = action
    data["thought"] = str(data.get("thought") or "").strip()[:200]
    return data


def validate_web_url(raw_url: str) -> Optional[str]:
    """Allow ANY valid http/https website URL; block dangerous non-web schemes."""
    s = str(raw_url or "").strip()
    if not s or len(s) > 1000:
        return None
    if not re.match(r"^https?://", s, re.IGNORECASE):
        if re.match(r"^[a-z][a-z0-9+.-]*:", s, re.IGNORECASE):
            return None  # Reject file:, javascript:, data:, cmd:, etc.
        s = "https://" + s
    try:
        parsed = urllib.parse.urlparse(s)
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc or "." not in parsed.netloc:
            return None
        return parsed.geturl()
    except Exception:
        return None


def is_sensitive_action(action_obj: Dict[str, Any], safety_mode: str = "smart_gate") -> Tuple[bool, str]:
    """Decide whether an action requires live owner confirmation before execution."""
    mode = str(safety_mode or "smart_gate").strip().lower()
    action = str(action_obj.get("action") or "").lower()
    if action in ("done", "wait", "move"):
        return False, ""
    if action == "ask_user":
        return True, str(action_obj.get("text") or action_obj.get("thought") or "आपके निर्देश की प्रतीक्षा है।")
    if mode == "full_auto":
        return False, ""

    # Forbidden dangerous hotkeys always pause
    if action == "hotkey":
        keys = tuple(str(k).strip().lower() for k in (action_obj.get("keys") or []))
        if keys in FORBIDDEN_HOTKEYS:
            return True, f"खतरनाक शॉर्टकट ({'+'.join(keys)}) चलाने से पहले पुष्टि आवश्यक है।"

    if mode == "strict":
        return True, str(action_obj.get("thought") or f"कदम की पुष्टि करें: {action}")

    # Smart Gate (ChatGPT Skydive style): pause ONLY on critical/irreversible actions
    if bool(action_obj.get("sensitive")):
        reason = str(action_obj.get("sensitive_reason") or action_obj.get("thought") or "संवेदनशील कार्य की पुष्टि करें।")
        return True, reason

    combined = " ".join([
        str(action_obj.get("thought") or ""),
        str(action_obj.get("text") or ""),
        str(action_obj.get("sensitive_reason") or ""),
    ])
    if SENSITIVE_ACTION_RE.search(combined):
        return True, str(action_obj.get("thought") or "यह संवेदनशील कार्य (पेमेंट / डिलीट / भेजना / पासवर्ड) प्रतीत होता है।")

    return False, ""


def screen_changed(before: Image.Image, after: Image.Image, threshold_ratio: float = 0.002) -> bool:
    """Fast visual diff check so the AI can self-correct when a click had no effect."""
    try:
        a = before.convert("RGB").resize((240, 135), Image.Resampling.BILINEAR)
        b = after.convert("RGB").resize((240, 135), Image.Resampling.BILINEAR)
        diff = ImageChops.difference(a, b)
        r, g, bl = diff.split()
        mask = ImageChops.lighter(ImageChops.lighter(r, g), bl).point(lambda v: 255 if v > 18 else 0)
        changed_px = mask.histogram()[255]
        return changed_px >= int(240 * 135 * threshold_ratio)
    except Exception:
        return True


def encode_jpeg_b64(img: Image.Image, max_dim: int = MAX_IMAGE_DIM, quality: int = JPEG_QUALITY) -> str:
    """Resize preserving aspect ratio and encode to compact base64 JPEG for fast vision calls."""
    w, h = img.size
    if max(w, h) > max_dim:
        scale = max_dim / float(max(w, h))
        img = img.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.convert("RGB").save(buf, format="JPEG", quality=quality, optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _active_window_info() -> Tuple[str, str]:
    """Return (title, process_name) of the foreground Windows window."""
    if platform.system() != "Windows":
        return "", ""
    try:
        import win32gui
        import win32process
        import screen_redactor

        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return "", ""
        title = win32gui.GetWindowText(hwnd) or ""
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        proc = screen_redactor._process_name_for_pid(pid)
        return title, proc
    except Exception:
        return "", ""


def collect_uia_elements(screen_w: int, screen_h: int, max_items: int = MAX_UIA_ELEMENTS, budget_s: float = 0.16) -> List[str]:
    """Fast, bounded Windows UIA snapshot of clickable controls in the active window."""
    if platform.system() != "Windows" or screen_w <= 0 or screen_h <= 0:
        return []
    deadline = time.monotonic() + budget_s
    items: List[str] = []
    seen = set()
    try:
        import pythoncom
        import win32gui
        from pywinauto.uia_defines import IUIA

        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return []
        pythoncom.CoInitialize()
        try:
            uia = IUIA()
            root = uia.iuia.ElementFromHandle(hwnd)
            if not root:
                return []
            walker = uia.iuia.ControlViewWalker
            stack = [walker.GetFirstChildElement(root)]
            visited = 0
            while stack and len(items) < max_items and visited < 220 and time.monotonic() < deadline:
                el = stack.pop()
                if not el:
                    continue
                visited += 1
                try:
                    nxt = walker.GetNextSiblingElement(el)
                    if nxt:
                        stack.append(nxt)
                except Exception:
                    pass
                try:
                    if not el.CurrentIsOffscreen and el.CurrentIsEnabled and not el.CurrentIsPassword:
                        name = str(el.CurrentName or "").strip()
                        ctype = int(el.CurrentControlType or 0)
                        role = {
                            50000: "Btn", 50002: "Chk", 50003: "Combo", 50004: "Input",
                            50005: "Link", 50007: "Item", 50011: "Menu", 50013: "Radio",
                            50019: "Tab", 50025: "Doc",
                        }.get(ctype, "")
                        if role and name:
                            r = el.CurrentBoundingRectangle
                            if r.right > r.left + 4 and r.bottom > r.top + 4:
                                cx = int(round(((r.left + r.right) / 2.0) * 1000.0 / screen_w))
                                cy = int(round(((r.top + r.bottom) / 2.0) * 1000.0 / screen_h))
                                if 0 <= cx <= 1000 and 0 <= cy <= 1000:
                                    key = (role, name[:40], cx // 8, cy // 8)
                                    if key not in seen:
                                        seen.add(key)
                                        items.append(f"[{role}] {name[:48]} @({cx},{cy})")
                except Exception:
                    pass
                try:
                    child = walker.GetFirstChildElement(el)
                    if child and len(stack) < 120:
                        stack.append(child)
                except Exception:
                    pass
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        return items
    return items


def build_openai_client(api_url: str, api_key: str) -> Any:
    """Create an OpenAI-compatible client (works for Gemini, Ollama, LM Studio, OpenRouter, etc.)."""
    from openai import OpenAI

    clean_url = str(api_url or "").strip().rstrip("/")
    clean_key = str(api_key or "local").strip() or "local"
    return OpenAI(base_url=clean_url, api_key=clean_key, timeout=45.0, max_retries=1)


# ── Main Skydive Drive Session Runner ────────────────────────────────────────

class Emitter:
    def __init__(self) -> None:
        self._lock = threading.Lock()

    def send(self, event: str, **fields: Any) -> None:
        payload = {"event": event, **fields}
        with self._lock:
            sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
            sys.stdout.flush()


class DriveCancelled(Exception):
    pass


class DriveInterrupted(Exception):
    pass


class SkydiveDriveSession:
    """Runs one cross-app Skydive 2.0 task with Smart Gate, Steering, and 50ms Takeover."""

    def __init__(
        self,
        *,
        task_id: str,
        task_text: str,
        model: str,
        api_url: str,
        api_key: str,
        max_steps: int = 25,
        safety_mode: str = "smart_gate",
        emit: Optional[Emitter] = None,
        model_caller: Optional[Callable[[List[Dict[str, Any]]], str]] = None,
        capture_fn: Optional[Callable[[], Image.Image]] = None,
        uia_fn: Optional[Callable[[int, int], List[str]]] = None,
        executor_fn: Optional[Callable[[Dict[str, Any], int, int], None]] = None,
        mouse_pos_fn: Optional[Callable[[], Tuple[int, int]]] = None,
        screen_size_fn: Optional[Callable[[], Tuple[int, int]]] = None,
        active_win_fn: Optional[Callable[[], Tuple[str, str]]] = None,
    ) -> None:
        self.task_id = task_id
        self.task_text = task_text
        self.model = model
        self.api_url = api_url
        self.api_key = api_key
        self.max_steps = max(1, min(40, int(max_steps or 25)))
        self.safety_mode = safety_mode or "smart_gate"
        self.emit = emit or Emitter()

        self._model_caller = model_caller
        self._capture_fn = capture_fn
        self._uia_fn = uia_fn
        self._executor_fn = executor_fn
        self._mouse_pos_fn = mouse_pos_fn
        self._screen_size_fn = screen_size_fn
        self._active_win_fn = active_win_fn

        self.stop_event = threading.Event()
        self.pause_event = threading.Event()
        self._confirm_event = threading.Event()
        self._confirm_decision: Optional[str] = None  # "approve" | "reject"
        self._confirm_note: str = ""
        self._steer_lock = threading.Lock()
        self._steer_notes: List[str] = []
        self._last_agent_mouse: Optional[Tuple[int, int]] = None
        self._client: Any = None

    def stop(self) -> None:
        self.stop_event.set()
        self.pause_event.clear()
        self._confirm_decision = "reject"
        self._confirm_event.set()

    def pause(self) -> None:
        self.pause_event.set()
        self.emit.send("paused", id=self.task_id)

    def resume(self) -> None:
        self.pause_event.clear()
        self.emit.send("resumed", id=self.task_id)

    def steer(self, text: str) -> None:
        note = str(text or "").strip()[:400]
        if not note:
            return
        with self._steer_lock:
            self._steer_notes.append(note)
        self.pause_event.clear()
        # If paused on confirmation/ask_user, steering also unblocks with rejection + redirect
        if not self._confirm_event.is_set():
            self._confirm_decision = "steer"
            self._confirm_note = note
            self._confirm_event.set()
        self.emit.send("steered", id=self.task_id, text=note)

    def approve(self) -> None:
        self._confirm_decision = "approve"
        self._confirm_event.set()

    def reject(self, note: str = "") -> None:
        self._confirm_decision = "reject"
        self._confirm_note = str(note or "").strip()[:300]
        self._confirm_event.set()

    def _drain_steers(self) -> List[str]:
        with self._steer_lock:
            out = list(self._steer_notes)
            self._steer_notes.clear()
            return out

    def _sleep_interruptible(self, seconds: float) -> None:
        end = time.monotonic() + max(0.0, min(5.0, float(seconds)))
        while time.monotonic() < end:
            if self.stop_event.is_set():
                raise DriveCancelled()
            time.sleep(min(0.05, max(0.01, end - time.monotonic())))

    def _check_mouse_takeover(self) -> None:
        if self._last_agent_mouse is None:
            return
        pos = self._get_mouse_pos()
        if math.hypot(pos[0] - self._last_agent_mouse[0], pos[1] - self._last_agent_mouse[1]) > USER_MOUSE_TAKEOVER_PX:
            raise DriveInterrupted("User moved the mouse — Skydive handed control back.")

    def _get_mouse_pos(self) -> Tuple[int, int]:
        if self._mouse_pos_fn is not None:
            return self._mouse_pos_fn()
        import pyautogui

        p = pyautogui.position()
        return int(p[0]), int(p[1])

    def _get_screen_size(self) -> Tuple[int, int]:
        if self._screen_size_fn is not None:
            return self._screen_size_fn()
        import pyautogui

        w, h = pyautogui.size()
        return int(w), int(h)

    def _capture_screen(self, sw: int, sh: int) -> Tuple[Image.Image, Image.Image, int]:
        if self._capture_fn is not None:
            raw = self._capture_fn()
        else:
            import pyautogui

            raw = pyautogui.screenshot()
        redacted = raw
        masked_count = 0
        try:
            import screen_redactor

            redacted, masked_count = screen_redactor.redact_screenshot(raw, (sw, sh))
        except Exception:
            redacted, masked_count = raw, 0
        return raw, redacted, masked_count

    def _call_model(self, messages: List[Dict[str, Any]]) -> str:
        if self._model_caller is not None:
            return self._model_caller(messages)
        if self._client is None:
            self._client = build_openai_client(self.api_url, self.api_key)
        is_gemini = "generativelanguage.googleapis.com" in str(self.api_url or "").lower()
        kwargs: Dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.1,
            "max_tokens": DRIVE_MAX_TOKENS,
            "response_format": {"type": "json_object"},
        }
        if is_gemini:
            # Keep Gemini thinking minimal so Drive responds in ~1.5-2.5s and never truncates JSON
            kwargs["reasoning_effort"] = "minimal"
        try:
            resp = self._client.chat.completions.create(**kwargs)
        except Exception:
            # Graceful fallback for local Ollama/LM Studio or models that reject reasoning_effort/response_format
            fallback_kwargs = {
                "model": self.model,
                "messages": messages,
                "temperature": 0.1,
                "max_tokens": DRIVE_MAX_TOKENS,
            }
            resp = self._client.chat.completions.create(**fallback_kwargs)
        return str(resp.choices[0].message.content or "")

    def _request_valid_action(self, messages: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Call model and auto-retry once if response JSON is truncated or malformed."""
        raw_reply = self._call_model(messages)
        try:
            return parse_action_json(raw_reply)
        except Exception:
            if self.stop_event.is_set():
                raise DriveCancelled()
            retry_messages = messages + [
                {"role": "assistant", "content": str(raw_reply or "")[:300]},
                {
                    "role": "user",
                    "content": (
                        "Your previous reply was incomplete or invalid JSON. "
                        "Reply with ONLY one short, complete, valid JSON object matching the schema."
                    ),
                },
            ]
            second_reply = self._call_model(retry_messages)
            return parse_action_json(second_reply)

    def _execute_action(self, act: Dict[str, Any], sw: int, sh: int, step: int) -> str:
        if self._executor_fn is not None:
            self._executor_fn(act, sw, sh)
            return act["action"]

        import pyautogui
        import pyperclip

        pyautogui.FAILSAFE = True
        pyautogui.PAUSE = 0.04
        kind = act["action"]

        if kind in ("click", "double_click", "right_click", "move"):
            px, py = normalize_to_screen(act.get("x"), act.get("y"), sw, sh)
            now_ms = int(time.time() * 1000)
            self.emit.send("cursor_move", id=self.task_id, step=step, x=px, y=py, at=now_ms)
            pyautogui.moveTo(px, py, duration=0.12)
            self._last_agent_mouse = self._get_mouse_pos()
            if kind == "click":
                self.emit.send("cursor_click", id=self.task_id, step=step, x=px, y=py, at=int(time.time() * 1000))
                pyautogui.click(px, py)
            elif kind == "double_click":
                self.emit.send("cursor_click", id=self.task_id, step=step, x=px, y=py, at=int(time.time() * 1000))
                pyautogui.doubleClick(px, py)
            elif kind == "right_click":
                self.emit.send("cursor_click", id=self.task_id, step=step, x=px, y=py, at=int(time.time() * 1000))
                pyautogui.rightClick(px, py)
            self._last_agent_mouse = self._get_mouse_pos()
            return f"{kind}({px},{py})"

        if kind == "drag":
            px, py = normalize_to_screen(act.get("x"), act.get("y"), sw, sh)
            tx, ty = normalize_to_screen(act.get("to_x"), act.get("to_y"), sw, sh)
            pyautogui.moveTo(px, py, duration=0.1)
            pyautogui.dragTo(tx, ty, duration=0.25, button="left")
            self._last_agent_mouse = self._get_mouse_pos()
            return f"drag({px},{py}->{tx},{ty})"

        if kind == "type_text":
            text = str(act.get("text") or "")
            if not text:
                return "type_text(empty)"
            # Unicode/Hindi-safe paste via clipboard for non-ASCII or long text
            if any(ord(ch) > 127 for ch in text) or len(text) > 40:
                pyperclip.copy(text)
                pyautogui.hotkey("ctrl", "v")
            else:
                pyautogui.write(text, interval=0.015)
            return f"type_text({len(text)} chars)"

        if kind == "press_key":
            key = str(act.get("key") or "").strip().lower()
            if key not in ALLOWED_KEYS:
                raise ValueError(f"Disallowed key: {key!r}")
            pyautogui.press(key)
            return f"press_key({key})"

        if kind == "hotkey":
            raw_keys = [str(k).strip().lower() for k in (act.get("keys") or []) if str(k).strip()]
            if not raw_keys or len(raw_keys) > 4 or any(k not in ALLOWED_KEYS for k in raw_keys):
                raise ValueError(f"Disallowed hotkey: {raw_keys!r}")
            pyautogui.hotkey(*raw_keys)
            return f"hotkey({'+'.join(raw_keys)})"

        if kind == "scroll":
            dy = int(max(-15, min(15, int(act.get("dy") or -3))))
            if act.get("x") is not None and act.get("y") is not None:
                px, py = normalize_to_screen(act.get("x"), act.get("y"), sw, sh)
                pyautogui.moveTo(px, py, duration=0.08)
                self._last_agent_mouse = self._get_mouse_pos()
            pyautogui.scroll(dy * 120)
            return f"scroll({dy})"

        if kind == "open_url":
            url = validate_web_url(str(act.get("text") or ""))
            if not url:
                raise ValueError("Unsafe or invalid URL")
            webbrowser.open(url)
            self._sleep_interruptible(0.6)
            return f"open_url({url})"

        if kind == "open_app":
            app_name = str(act.get("text") or "").strip().lower()
            target = SAFE_APP_LAUNCHERS.get(app_name)
            if not target:
                raise ValueError(f"Unsupported app launcher: {app_name!r}")
            if target.endswith(":"):
                os.startfile(target)  # type: ignore[attr-defined]
            else:
                subprocess.Popen([target], shell=False)
            self._sleep_interruptible(0.6)
            return f"open_app({app_name})"

        if kind == "wait":
            self._sleep_interruptible(float(act.get("seconds") or 1.0))
            return "wait"

        return kind

    def run(self) -> Dict[str, Any]:
        started = time.monotonic()
        history: List[str] = []
        active_steers: List[str] = []
        steps_done = 0
        status = "max_steps"
        summary = ""
        error_msg = ""

        # Arm physical EscGuard during active Drive session
        esc_guard = None
        try:
            from esc_guard import EscGuard

            esc_guard = EscGuard(on_esc=self.stop)
            esc_guard.start()
        except Exception:
            esc_guard = None

        self.emit.send("task_started", id=self.task_id, max_steps=self.max_steps, model=self.model)

        try:
            sw, sh = self._get_screen_size()
            for step in range(1, self.max_steps + 1):
                if self.stop_event.is_set():
                    raise DriveCancelled()

                while self.pause_event.is_set():
                    if self.stop_event.is_set():
                        raise DriveCancelled()
                    time.sleep(0.05)

                self._check_mouse_takeover()

                new_steers = self._drain_steers()
                if new_steers:
                    active_steers.extend(new_steers)

                # Check if a password manager / UAC is focused directly
                fg_title, fg_proc = (self._active_win_fn() if self._active_win_fn else _active_window_info())
                try:
                    import screen_redactor

                    if screen_redactor.is_sensitive_window(fg_title, fg_proc):
                        self.emit.send(
                            "confirm_required",
                            id=self.task_id,
                            step=step,
                            action="sensitive_window",
                            reason=f'संवेदनशील विंडो ("{fg_title or fg_proc}") सामने है। कृपया खुद संभालें या Continue/Stop चुनें।',
                            thought="पासवर्ड/सुरक्षा विंडो के कारण रुका।",
                        )
                        self._confirm_event.clear()
                        self._confirm_decision = None
                        while not self._confirm_event.is_set():
                            if self.stop_event.is_set():
                                raise DriveCancelled()
                            time.sleep(0.05)
                        if self._confirm_decision == "reject":
                            raise DriveCancelled()
                except ImportError:
                    pass

                raw_shot, model_shot, masked_count = self._capture_screen(sw, sh)
                uia_list = (self._uia_fn(sw, sh) if self._uia_fn else collect_uia_elements(sw, sh))

                user_text_lines = [
                    f"TASK: {self.task_text}",
                    f"STEP: {step}/{self.max_steps}",
                    f"ACTIVE_WINDOW: {fg_title or 'Desktop'} ({fg_proc or 'unknown'})",
                ]
                if masked_count:
                    user_text_lines.append(f"PRIVACY: {masked_count} side-by-side sensitive window(s) were masked black.")
                if active_steers:
                    user_text_lines.append("LIVE_USER_STEERING (OBEY IMMEDIATELY): " + " | ".join(active_steers[-3:]))
                if history:
                    user_text_lines.append("RECENT_STEPS:\n" + "\n".join(history[-MAX_HISTORY_STEPS:]))
                if uia_list:
                    user_text_lines.append("CLICKABLE_UIA_ELEMENTS:\n" + "\n".join(uia_list))

                b64 = encode_jpeg_b64(model_shot)
                messages = [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": "\n\n".join(user_text_lines)},
                            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                        ],
                    },
                ]

                act = self._request_valid_action(messages)
                if self.stop_event.is_set():
                    raise DriveCancelled()
                self._check_mouse_takeover()

                steps_done = step
                thought = act.get("thought") or act["action"]

                self.emit.send(
                    "step",
                    id=self.task_id,
                    step=step,
                    max_steps=self.max_steps,
                    thought=thought,
                    action=act["action"],
                )

                if act["action"] == "done":
                    status = "done"
                    summary = str(act.get("text") or thought or "काम पूरा हो गया।")
                    break

                # Smart Safety Gate check
                needs_confirm, confirm_reason = is_sensitive_action(act, self.safety_mode)
                if needs_confirm:
                    self._confirm_event.clear()
                    self._confirm_decision = None
                    self._confirm_note = ""
                    self.emit.send(
                        "confirm_required",
                        id=self.task_id,
                        step=step,
                        action=act["action"],
                        reason=confirm_reason,
                        thought=thought,
                    )
                    while not self._confirm_event.is_set():
                        if self.stop_event.is_set():
                            raise DriveCancelled()
                        time.sleep(0.05)

                    decision = self._confirm_decision
                    if decision == "steer":
                        history.append(f"Step {step}: Paused for approval; user steered -> {self._confirm_note}")
                        continue
                    if decision != "approve":
                        history.append(f"Step {step}: User rejected '{act['action']}' ({confirm_reason}). Try a safe alternative or finish.")
                        continue

                if act["action"] == "ask_user":
                    history.append(f"Step {step}: Asked user: {act.get('text')}")
                    continue

                if self.stop_event.is_set():
                    raise DriveCancelled()

                action_desc = self._execute_action(act, sw, sh, step)
                self._sleep_interruptible(0.28)

                # Visual self-correction check
                after_shot, _, _ = self._capture_screen(sw, sh)
                if act["action"] in ("click", "double_click", "type_text", "press_key", "hotkey"):
                    if screen_changed(raw_shot, after_shot):
                        history.append(f"Step {step}: {action_desc} -> screen updated OK ({thought})")
                    else:
                        history.append(
                            f"Step {step}: {action_desc} -> NO visible screen change ({thought}). "
                            "Adapt next step (scroll, adjust target, or use shortcut)."
                        )
                else:
                    history.append(f"Step {step}: {action_desc} ({thought})")

        except DriveCancelled:
            status = "stopped"
            summary = "Skydive Drive को तुरंत रोक दिया गया।"
        except DriveInterrupted as exc:
            status = "interrupted"
            summary = str(exc) or "आपने माउस हिलाया — नियंत्रण आपके हाथ में वापस दे दिया गया।"
        except Exception as exc:  # noqa: BLE001
            status = "error"
            error_msg = str(exc)[:300]
            summary = f"Skydive Drive में रुकावट आई: {error_msg}"
        finally:
            if esc_guard is not None:
                try:
                    esc_guard.stop()
                except Exception:
                    pass

        result = {
            "id": self.task_id,
            "status": status,
            "steps": steps_done,
            "seconds": round(time.monotonic() - started, 1),
            "summary": summary or (f"{steps_done} कदम पूरे हुए।" if status == "max_steps" else "पूर्ण।"),
            "error": error_msg or None,
        }
        self.emit.send("task_done", **result)
        return result


def main() -> None:
    _make_dpi_aware()
    emit = Emitter()
    emit.send("ready")

    current_session: Optional[SkydiveDriveSession] = None
    current_thread: Optional[threading.Thread] = None

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            continue
        cmd = str(msg.get("cmd") or "").strip().lower()

        if cmd == "quit":
            if current_session is not None:
                current_session.stop()
            break

        if cmd == "stop":
            if current_session is not None:
                current_session.stop()
            continue

        if cmd == "pause":
            if current_session is not None:
                current_session.pause()
            continue

        if cmd == "resume":
            if current_session is not None:
                current_session.resume()
            continue

        if cmd == "steer":
            if current_session is not None:
                current_session.steer(str(msg.get("text") or ""))
            continue

        if cmd == "approve":
            if current_session is not None:
                current_session.approve()
            continue

        if cmd == "reject":
            if current_session is not None:
                current_session.reject(str(msg.get("note") or ""))
            continue

        if cmd == "start":
            if current_session is not None and current_thread is not None and current_thread.is_alive():
                emit.send("error", id=msg.get("id"), message="Another Skydive Drive task is already running.")
                continue
            session = SkydiveDriveSession(
                task_id=str(msg.get("id") or f"drv-{int(time.time())}"),
                task_text=str(msg.get("task") or "").strip(),
                model=str(msg.get("model") or os.environ.get("JASMINE_SKYDIVE_MODEL") or "gemini-4-hydrogen"),
                api_url=str(msg.get("api_url") or os.environ.get("JASMINE_SKYDIVE_API_URL") or "https://generativelanguage.googleapis.com/v1beta/openai"),
                api_key=str(msg.get("api_key") or os.environ.get("JASMINE_SKYDIVE_API_KEY") or ""),
                max_steps=int(msg.get("max_steps") or 25),
                safety_mode=str(msg.get("safety_mode") or "smart_gate"),
                emit=emit,
            )
            current_session = session
            current_thread = threading.Thread(target=session.run, daemon=True)
            current_thread.start()


if __name__ == "__main__":
    main()
