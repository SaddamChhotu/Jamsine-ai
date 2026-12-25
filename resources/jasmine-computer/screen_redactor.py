"""Side-by-side sensitive window redactor for Jasmine Computer Use.

Masks visible password manager, Private/Incognito browser, Windows Security,
Credential Manager, and OTP/PIN windows on a COPY of the screenshot sent to
vision models — without ever mutating the original frame used by target_guard
or pixel-diff verification. Uses only stdlib + already-installed Pillow/pywin32.
"""

from __future__ import annotations

import ctypes
import hashlib
import os
import platform
import re
from typing import Callable, Iterable, List, Optional, Tuple

from PIL import Image, ImageDraw

# Keep aligned with runner.py and desktop_guide.py sensitive foreground rules.
SENSITIVE_TITLE_RE = re.compile(
    r"\b(inprivate|incognito|private browsing|private window|keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|"
    r"nordpass|enpass|proton\s*pass|credential manager|windows security|user account control|enter password|enter pin|"
    r"one-time password|\botp\b)\b",
    re.IGNORECASE,
)

SENSITIVE_PROC_RE = re.compile(
    r"^(?:keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|nordpass|enpass|proton\s*pass|consent|credentialuibroker)(?:\.exe)?$",
    re.IGNORECASE,
)

MASK_FILL_RGB = (9, 17, 25)
MASK_BORDER_RGB = (56, 217, 192)


def is_sensitive_window(title: str, process_name: str = "") -> bool:
    """Return True if either the window title or process executable is sensitive."""
    t = str(title or "").strip()
    p = os.path.basename(str(process_name or "").strip())
    if p and SENSITIVE_PROC_RE.match(p):
        return True
    if t and SENSITIVE_TITLE_RE.search(t):
        return True
    return False


def _process_name_for_pid(pid: int) -> str:
    if not pid or platform.system() != "Windows":
        return ""
    try:
        import win32api
        import win32con

        handle = win32api.OpenProcess(win32con.PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
        try:
            size = ctypes.c_uint(1024)
            buf = ctypes.create_unicode_buffer(size.value)
            if ctypes.windll.kernel32.QueryFullProcessImageNameW(
                ctypes.c_void_p(int(handle)), 0, buf, ctypes.byref(size)
            ):
                return os.path.basename(buf.value)
        finally:
            handle.Close()
    except Exception:
        return ""
    return ""


def _is_cloaked(hwnd: int) -> bool:
    try:
        cloaked = ctypes.c_uint()
        rc = ctypes.windll.dwmapi.DwmGetWindowAttribute(
            ctypes.c_void_p(int(hwnd)), 14, ctypes.byref(cloaked), ctypes.sizeof(cloaked)
        )
        return rc == 0 and bool(cloaked.value)
    except Exception:
        return False


def collect_sensitive_rects(screen_w: int, screen_h: int) -> List[Tuple[int, int, int, int]]:
    """Enumerate visible, non-minimized, non-cloaked sensitive top-level windows."""
    if platform.system() != "Windows" or screen_w <= 0 or screen_h <= 0:
        return []
    try:
        import win32gui
        import win32process
    except Exception:
        return []

    rects: List[Tuple[int, int, int, int]] = []

    def _visit(hwnd: int, _ctx: object) -> bool:
        try:
            if not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd):
                return True
            if _is_cloaked(hwnd):
                return True
            title = win32gui.GetWindowText(hwnd) or ""
            _, pid = win32process.GetWindowThreadProcessId(hwnd)
            proc = _process_name_for_pid(pid)
            if not is_sensitive_window(title, proc):
                return True
            left, top, right, bottom = win32gui.GetWindowRect(hwnd)
            cl = max(0, min(screen_w, int(left)))
            ct = max(0, min(screen_h, int(top)))
            cr = max(0, min(screen_w, int(right)))
            cb = max(0, min(screen_h, int(bottom)))
            if cr - cl >= 4 and cb - ct >= 4:
                rects.append((cl, ct, cr, cb))
        except Exception:
            pass
        return True

    try:
        win32gui.EnumWindows(_visit, None)
    except Exception:
        return []
    return rects


def scale_rect(
    rect: Tuple[int, int, int, int],
    screen_size: Tuple[int, int],
    image_size: Tuple[int, int],
) -> Optional[Tuple[int, int, int, int]]:
    """Map a physical screen rect into scaled screenshot pixel coordinates."""
    sw, sh = screen_size
    iw, ih = image_size
    if sw <= 0 or sh <= 0 or iw <= 0 or ih <= 0:
        return None
    left, top, right, bottom = rect
    sx = iw / sw
    sy = ih / sh
    x1 = max(0, min(iw - 1, int(round(left * sx))))
    y1 = max(0, min(ih - 1, int(round(top * sy))))
    x2 = max(0, min(iw - 1, int(round(right * sx))))
    y2 = max(0, min(ih - 1, int(round(bottom * sy))))
    if x2 <= x1 or y2 <= y1:
        return None
    return (x1, y1, x2, y2)


def redact_image(
    image: Image.Image,
    sensitive_rects: Iterable[Tuple[int, int, int, int]],
    screen_size: Tuple[int, int],
) -> Tuple[Image.Image, int]:
    """Return a masked copy of `image` without mutating the input Image."""
    scaled: List[Tuple[int, int, int, int]] = []
    for rect in sensitive_rects:
        mapped = scale_rect(rect, screen_size, image.size)
        if mapped is not None:
            scaled.append(mapped)
    if not scaled:
        return image, 0

    masked = image.copy()
    draw = ImageDraw.Draw(masked)
    fill = MASK_FILL_RGB if masked.mode != "RGBA" else (*MASK_FILL_RGB, 255)
    outline = MASK_BORDER_RGB if masked.mode != "RGBA" else (*MASK_BORDER_RGB, 255)
    for box in scaled:
        draw.rectangle(box, fill=fill, outline=outline, width=2)
    return masked, len(scaled)


def redact_screenshot(
    image: Image.Image,
    screen_size: Tuple[int, int],
    rects_provider: Optional[Callable[[int, int], Iterable[Tuple[int, int, int, int]]]] = None,
) -> Tuple[Image.Image, int]:
    """Safely detect and blackout side-by-side sensitive windows on a copy of `image`."""
    try:
        provider = rects_provider or collect_sensitive_rects
        rects = list(provider(int(screen_size[0]), int(screen_size[1])))
        if not rects:
            return image, 0
        return redact_image(image, rects, screen_size)
    except Exception:
        return image, 0


class OcrHashCache:
    """Bounded SHA-256 cache for identical screenshot OCR lookups (zero stale risk)."""

    def __init__(self, max_entries: int = 4) -> None:
        self._max = max(1, int(max_entries))
        self._store: dict[bytes, object] = {}
        self._order: list[bytes] = []

    def get_or_compute(self, png_bytes: bytes, compute: Callable[[bytes], object]) -> object:
        digest = hashlib.sha256(png_bytes).digest()
        hit = self._store.get(digest)
        if hit is not None:
            return hit
        result = compute(png_bytes)
        self._store[digest] = result
        self._order.append(digest)
        if len(self._order) > self._max:
            self._store.pop(self._order.pop(0), None)
        return result

