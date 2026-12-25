"""Structured Windows automation, clipboard, reminders, and Recycle Bin MCP tools for Jasmine Voice."""

from __future__ import annotations

import asyncio
import ctypes
import ctypes.wintypes as wintypes
import json
import os
import re
import secrets
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from claude_agent_sdk import tool

from jasmine_voice import safety

WIN_SERVER = "windows"
WIN_PREFIX = f"mcp__{WIN_SERVER}__"

_ALLOWED_WINDOW_ACTIONS = frozenset({
    "list", "active", "focus", "minimize", "maximize", "restore", "snap_left", "snap_right", "close", "paste_text",
})
_ALLOWED_UI_ACTIONS = frozenset({"inspect", "click", "set_value", "focus"})

_PRIVATE_WINDOW_RE = re.compile(r"\b(inprivate|incognito|private browsing|private window)\b", re.IGNORECASE)
_PASSWORD_MANAGER_RE = re.compile(
    r"\b(keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|nordpass|enpass|proton\s*pass|credential manager)\b",
    re.IGNORECASE,
)
_SECURITY_PROMPT_RE = re.compile(
    r"\b(user account control|windows security|enter password|enter pin|verification code|one-time password|\botp\b)\b",
    re.IGNORECASE,
)
_FINANCIAL_WINDOW_RE = re.compile(
    r"\b(netbanking|internet banking|paytm|phonepe|razorpay|checkout|upi\s*pin|card\s*number)\b",
    re.IGNORECASE,
)
_CONSOLE_WINDOW_RE = re.compile(
    r"\b(command prompt|windows powershell|powershell|cmd\.exe|windows terminal|git bash|mingw|ubuntu|wsl)\b",
    re.IGNORECASE,
)


_PASSWORD_MANAGER_PROC_RE = re.compile(
    r"^(?:keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|nordpass|enpass|proton\s*pass)(?:\.exe)?$",
    re.IGNORECASE,
)
_SECURITY_PROC_RE = re.compile(
    r"^(?:consent|credentialuibroker|winlogon|logonui)(?:\.exe)?$",
    re.IGNORECASE,
)


def _process_name_for_pid(pid: int) -> str:
    """Return executable basename (e.g. 'keepassxc.exe') for a Windows PID, or '' if unavailable."""
    if os.name != "nt" or not pid or pid <= 0:
        return ""
    try:
        kernel32 = ctypes.windll.kernel32
        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.CloseHandle.restype = wintypes.BOOL
        kernel32.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
        kernel32.QueryFullProcessImageNameW.restype = wintypes.BOOL
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid))
        if not handle:
            return ""
        try:
            size = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(size.value)
            if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                return os.path.basename(buf.value).strip()
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        pass
    return ""


def classify_window_sensitivity(title: str = "", app: str = "") -> str:
    """Return 'private', 'password_manager', 'security', 'financial', or ''."""
    proc = os.path.basename(str(app or "").strip())
    if proc:
        if _PASSWORD_MANAGER_PROC_RE.match(proc):
            return "password_manager"
        if _SECURITY_PROC_RE.match(proc):
            return "security"
    combined = f"{app} {title}".strip()
    if not combined:
        return ""
    if _PRIVATE_WINDOW_RE.search(combined):
        return "private"
    if _PASSWORD_MANAGER_RE.search(combined):
        return "password_manager"
    if _SECURITY_PROMPT_RE.search(combined):
        return "security"
    if _FINANCIAL_WINDOW_RE.search(combined):
        return "financial"
    return ""


def is_console_window(title: str = "", app: str = "") -> bool:
    """True if the active window looks like a terminal or CLI shell."""
    return bool(_CONSOLE_WINDOW_RE.search(f"{app} {title}".strip()))


def _text_result(payload: dict[str, Any], *, ok: bool = True) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}],
        "is_error": not ok,
    }


def _reminders_file() -> Path:
    base = os.environ.get("JASMINE_USER_DATA", "").strip()
    if not base:
        appdata = os.environ.get("APPDATA", "").strip() or os.path.expanduser("~")
        base = os.path.join(appdata, "jasmine_ai")
    return Path(base) / "reminders.json"


# ── Pure Windows User32 Window Control ───────────────────────────────────────

def _virtual_screen_bounds(bounds: tuple[int, int, int, int] | None = None) -> tuple[int, int, int, int]:
    if bounds is not None:
        return bounds
    user32 = ctypes.windll.user32
    vx = int(user32.GetSystemMetrics(76))
    vy = int(user32.GetSystemMetrics(77))
    vw = int(user32.GetSystemMetrics(78))
    vh = int(user32.GetSystemMetrics(79))
    if vw <= 0 or vh <= 0:
        return 0, 0, max(int(user32.GetSystemMetrics(0)), 1), max(int(user32.GetSystemMetrics(1)), 1)
    return vx, vy, vw, vh


def _rect_to_grid(left: int, top: int, right: int, bottom: int, bounds: tuple[int, int, int, int]) -> list[int]:
    vx, vy, vw, vh = bounds
    vw = max(vw, 1)
    vh = max(vh, 1)
    clamp = lambda val: max(0, min(1000, round(val)))
    return [
        clamp(((left - vx) / vw) * 1000),
        clamp(((top - vy) / vh) * 1000),
        clamp(((right - vx) / vw) * 1000),
        clamp(((bottom - vy) / vh) * 1000),
    ]


def _win_list_windows(bounds: tuple[int, int, int, int] | None = None) -> list[dict[str, Any]]:
    if os.name != "nt":
        return []
    vbounds = _virtual_screen_bounds(bounds)
    user32 = ctypes.windll.user32
    EnumWindows = user32.EnumWindows
    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    windows: list[dict[str, Any]] = []

    def _cb(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if not title:
            return True
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        windows.append({
            "hwnd": int(hwnd),
            "pid": int(pid.value),
            "title": title,
            "left": rect.left,
            "top": rect.top,
            "width": rect.right - rect.left,
            "height": rect.bottom - rect.top,
            "grid": _rect_to_grid(rect.left, rect.top, rect.right, rect.bottom, vbounds),
        })
        return True

    EnumWindows(EnumWindowsProc(_cb), 0)
    return windows


def _win_active_window(bounds: tuple[int, int, int, int] | None = None) -> dict[str, Any] | None:
    if os.name != "nt":
        return None
    vbounds = _virtual_screen_bounds(bounds)
    user32 = ctypes.windll.user32
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return None
    length = user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(max(1, length + 1))
    if length > 0:
        user32.GetWindowTextW(hwnd, buf, length + 1)
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    rect = wintypes.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(rect))
    title = buf.value.strip()
    proc = _process_name_for_pid(int(pid.value))
    return {
        "hwnd": int(hwnd),
        "pid": int(pid.value),
        "title": title,
        "process": proc,
        "left": rect.left,
        "top": rect.top,
        "width": rect.right - rect.left,
        "height": rect.bottom - rect.top,
        "grid": _rect_to_grid(rect.left, rect.top, rect.right, rect.bottom, vbounds),
        "sensitivity": classify_window_sensitivity(title, proc),
    }


def _find_window(query: str = "", pid: int = 0) -> dict[str, Any] | None:
    needle = query.strip().casefold()
    if not needle and not pid:
        return None
    matches = [w for w in _win_list_windows() if (not pid or w["pid"] == pid)
               and (not needle or w["title"].casefold() == needle)]
    return matches[0] if len(matches) == 1 else None


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class _HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg", wintypes.DWORD), ("wParamL", wintypes.WORD), ("wParamH", wintypes.WORD)]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", _MOUSEINPUT), ("ki", _KEYBDINPUT), ("hi", _HARDWAREINPUT)]


class _INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]


def _send_ctrl_v() -> bool:
    """Send Ctrl+V via Win32 SendInput without spawning a slow PowerShell child process."""
    if os.name != "nt":
        return False
    INPUT_KEYBOARD = 1
    KEYEVENTF_KEYUP = 0x0002
    VK_CONTROL = 0x11
    VK_V = 0x56

    def _key_input(vk: int, flags: int = 0) -> _INPUT:
        return _INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=_KEYBDINPUT(wVk=vk, wScan=0, dwFlags=flags, time=0, dwExtraInfo=0)))

    events = (_INPUT * 4)(
        _key_input(VK_CONTROL, 0),
        _key_input(VK_V, 0),
        _key_input(VK_V, KEYEVENTF_KEYUP),
        _key_input(VK_CONTROL, KEYEVENTF_KEYUP),
    )
    user32 = ctypes.windll.user32
    user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(_INPUT), ctypes.c_int]
    user32.SendInput.restype = wintypes.UINT
    sent = user32.SendInput(4, events, ctypes.sizeof(_INPUT))
    return sent == 4


def _run_window_control(action: str, query: str = "", pid: int = 0, text: str = "") -> dict[str, Any]:
    act = str(action or "").strip().lower()
    if act not in _ALLOWED_WINDOW_ACTIONS:
        return {"ok": False, "error": f"Unsupported window_control action: {action}"}
    if os.name != "nt":
        return {"ok": False, "error": "window_control is only supported on Windows."}
    if act == "list":
        return {"ok": True, "windows": _win_list_windows()[:60]}
    if act == "active":
        return {"ok": True, "window": _win_active_window()}
    if safety.guide_only(query):
        return {"ok": False, "error": "Display only. No window action."}
    target = _find_window(query=query, pid=pid)
    if target is None:
        return {"ok": False, "error": "Matching window not found."}
    hwnd = wintypes.HWND(int(target["hwnd"]))
    user32 = ctypes.windll.user32
    user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    user32.IsIconic.argtypes = [wintypes.HWND]
    user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    user32.MoveWindow.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.BOOL]
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    if act == "minimize":
        user32.ShowWindow(hwnd, 6)
    elif act == "maximize":
        user32.ShowWindow(hwnd, 3)
    elif act == "restore":
        user32.ShowWindow(hwnd, 9)
    elif act == "focus":
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)
        user32.SetForegroundWindow(hwnd)
    elif act == "paste_text":
        paste_body = str(text or "")
        if not paste_body:
            return {"ok": False, "error": "Text is required for paste_text."}
        proc = _process_name_for_pid(int(target.get("pid") or 0))
        sens = classify_window_sensitivity(target.get("title", ""), proc)
        if sens:
            return {"ok": False, "blocked": True, "sensitivity": sens, "error": f"Cannot paste into sensitive window ({sens})."}
        preserve = clipboard_can_preserve_text()
        prev_clip = clipboard_read_text() if preserve else None
        if user32.IsIconic(hwnd):
            user32.ShowWindow(hwnd, 9)
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.08)
        if not clipboard_write_text(paste_body):
            return {"ok": False, "error": "Failed to write text to clipboard."}
        time.sleep(0.03)
        pasted = _send_ctrl_v()
        time.sleep(0.09)
        if prev_clip is not None:
            clipboard_write_text(prev_clip)
        if not pasted:
            return {"ok": False, "error": "Ctrl+V SendInput did not complete."}
        return {"ok": True, "action": act, "window": target, "length": len(paste_body)}
    elif act in ("snap_left", "snap_right"):
        user32.ShowWindow(hwnd, 9)
        wa = wintypes.RECT()
        got_monitor = False
        try:
            class _MONITORINFO(ctypes.Structure):
                _fields_ = [
                    ("cbSize", wintypes.DWORD),
                    ("rcMonitor", wintypes.RECT),
                    ("rcWork", wintypes.RECT),
                    ("dwFlags", wintypes.DWORD),
                ]
            MONITOR_DEFAULTTONEAREST = 2
            user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
            user32.MonitorFromWindow.restype = wintypes.HMONITOR
            user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.POINTER(_MONITORINFO)]
            user32.GetMonitorInfoW.restype = wintypes.BOOL
            hmon = user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST)
            if hmon:
                mi = _MONITORINFO()
                mi.cbSize = ctypes.sizeof(_MONITORINFO)
                if user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
                    wa = mi.rcWork
                    got_monitor = True
        except Exception:
            got_monitor = False
        if not got_monitor:
            user32.SystemParametersInfoW(48, 0, ctypes.byref(wa), 0)
        w = max(400, (wa.right - wa.left) // 2)
        h = max(300, wa.bottom - wa.top)
        x = wa.left if act == "snap_left" else wa.left + w
        user32.MoveWindow(hwnd, x, wa.top, w, h, True)
        user32.SetForegroundWindow(hwnd)
    elif act == "close":
        WM_CLOSE = 0x0010
        user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
    return {"ok": True, "action": act, "window": target}


# ── Windows Clipboard via ctypes ─────────────────────────────────────────────

def _run_clipboard(action: str, text: str = "") -> dict[str, Any]:
    act = str(action or "").strip().lower()
    if os.name != "nt":
        return {"ok": False, "error": "Clipboard tool is only supported on Windows."}
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    CF_UNICODETEXT = 13
    GMEM_MOVEABLE = 0x0002

    user32.OpenClipboard.argtypes = [wintypes.HWND]
    user32.OpenClipboard.restype = wintypes.BOOL
    user32.CloseClipboard.argtypes = []
    user32.CloseClipboard.restype = wintypes.BOOL
    user32.EmptyClipboard.argtypes = []
    user32.EmptyClipboard.restype = wintypes.BOOL
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.SetClipboardData.restype = wintypes.HANDLE
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.restype = wintypes.BOOL
    kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    kernel32.GlobalFree.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalFree.restype = wintypes.HGLOBAL

    def _open_clipboard() -> bool:
        for _ in range(5):
            if user32.OpenClipboard(None):
                return True
            time.sleep(0.02)
        return False

    if act in ("read", "get"):
        active = _win_active_window()
        if active and active.get("sensitivity") in ("password_manager", "security", "private"):
            return {"ok": False, "blocked": True, "error": "Clipboard read blocked while a password manager, private browser, or security dialog is active."}
        user32.RegisterClipboardFormatW.argtypes = [wintypes.LPCWSTR]
        user32.RegisterClipboardFormatW.restype = wintypes.UINT
        user32.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
        user32.IsClipboardFormatAvailable.restype = wintypes.BOOL
        fmt_excl = user32.RegisterClipboardFormatW("ExcludeClipboardContentFromMonitorProcessing")
        if fmt_excl and user32.IsClipboardFormatAvailable(fmt_excl):
            return {"ok": False, "blocked": True, "error": "Clipboard content is marked confidential by a password manager."}
        if not _open_clipboard():
            return {"ok": False, "error": "Could not open clipboard."}
        try:
            handle = user32.GetClipboardData(CF_UNICODETEXT)
            if not handle:
                return {"ok": True, "text": ""}
            ptr = kernel32.GlobalLock(handle)
            if not ptr:
                return {"ok": True, "text": ""}
            try:
                value = ctypes.wstring_at(ptr)
            finally:
                kernel32.GlobalUnlock(handle)
            return {"ok": True, "text": value[:20_000]}
        finally:
            user32.CloseClipboard()
    if act in ("write", "set"):
        data = (str(text or "") + "\0").encode("utf-16-le")
        hglobal = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not hglobal:
            return {"ok": False, "error": "Out of memory allocating clipboard buffer."}
        ptr = kernel32.GlobalLock(hglobal)
        if not ptr:
            kernel32.GlobalFree(hglobal)
            return {"ok": False, "error": "Failed to lock clipboard memory."}
        ctypes.memmove(ptr, data, len(data))
        kernel32.GlobalUnlock(hglobal)
        if not _open_clipboard():
            kernel32.GlobalFree(hglobal)
            return {"ok": False, "error": "Could not open clipboard."}
        try:
            user32.EmptyClipboard()
            if not user32.SetClipboardData(CF_UNICODETEXT, hglobal):
                kernel32.GlobalFree(hglobal)
                return {"ok": False, "error": "SetClipboardData failed."}
            return {"ok": True, "length": len(str(text or ""))}
        finally:
            user32.CloseClipboard()
    return {"ok": False, "error": f"Unsupported clipboard action: {action}"}


def clipboard_can_preserve_text() -> bool:
    """True when clipboard is empty or only contains plain Unicode text (safe to backup/restore)."""
    if os.name != "nt":
        return False
    user32 = ctypes.windll.user32
    CF_UNICODETEXT = 13
    count = int(user32.CountClipboardFormats())
    if count == 0:
        return True
    return bool(user32.IsClipboardFormatAvailable(CF_UNICODETEXT)) and count <= 4


def clipboard_read_text() -> str | None:
    res = _run_clipboard("read")
    return str(res.get("text") or "") if res.get("ok") else None


def clipboard_write_text(text: str) -> bool:
    return bool(_run_clipboard("write", text).get("ok"))


# ── UI Automation via PowerShell stdin ───────────────────────────────────────

def _ps_exe() -> str:
    sys_root = os.environ.get("SystemRoot") or r"C:\Windows"
    candidate = os.path.join(sys_root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    return candidate if os.path.isfile(candidate) else "powershell.exe"


def _run_ui_automate(
    action: str,
    window_title: str = "",
    control_name: str = "",
    control_type: str = "",
    automation_id: str = "",
    value: str = "",
) -> dict[str, Any]:
    act = str(action or "").strip().lower()
    if act not in _ALLOWED_UI_ACTIONS:
        return {"ok": False, "error": f"Unsupported ui_automate action: {action}"}
    if act != "inspect" and (not window_title.strip() or not (control_name.strip() or automation_id.strip())
                             or any(safety.guide_only(v) for v in (window_title, control_name, automation_id))
                             or len(window_title)>200 or len(control_name)>200 or len(automation_id)>120):
        return {"ok": False, "error": "Missing, restricted or invalid UI target."}
    if os.name != "nt":
        return {"ok": False, "error": "ui_automate is only supported on Windows."}

    params = {
        "action": act,
        "window_title": str(window_title or "")[:200],
        "control_name": str(control_name or "")[:200],
        "control_type": str(control_type or "")[:80],
        "automation_id": str(automation_id or "")[:120],
        "value": str(value or "")[:4000],
    }
    env = os.environ.copy()
    env["JASMINE_UIA_ARGS"] = json.dumps(params, ensure_ascii=False)

    ps_script = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$argsObj = $env:JASMINE_UIA_ARGS | ConvertFrom-Json
$root = [System.Windows.Automation.AutomationElement]::RootElement
$targetWin = $null
if ($argsObj.window_title) {
    $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $needle = $argsObj.window_title.ToLowerInvariant()
    foreach ($w in $wins) {
        if ($w.Current.Name -and $w.Current.Name.ToLowerInvariant() -eq $needle) {
            if ($targetWin) { throw "Ambiguous window" }
            $targetWin = $w
        }
    }
} else {
    $targetWin = [System.Windows.Automation.AutomationElement]::FocusedElement
    while ($targetWin -and $targetWin.Current.ControlType -ne [System.Windows.Automation.ControlType]::Window) {
        $p = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($targetWin)
        if (-not $p -or $p -eq $root) { break }
        $targetWin = $p
    }
}
if (-not $targetWin) {
    Write-Output (@{ ok = $false; error = 'Target window not found' } | ConvertTo-Json -Compress)
    exit 0
}
$wTitle = [string]$targetWin.Current.Name
if ($wTitle -match '(?i)\b(inprivate|incognito|private browsing|private window|keepass(xc)?|1password|bitwarden|lastpass|dashlane|nordpass|enpass|proton\s*pass|credential manager|user account control|windows security|enter password|enter pin|one-time password|otp)\b') {
    Write-Output (@{ ok = $false; blocked = $true; error = 'Refused UI Automation on sensitive/private/security window' } | ConvertTo-Json -Compress)
    exit 0
}
$all = $targetWin.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
if ($argsObj.action -eq 'inspect') {
    $items = New-Object System.Collections.Generic.List[Object]
    foreach ($el in $all) {
        if ($items.Count -ge 60) { break }
        $c = $el.Current
        if ($c.IsOffscreen -or $c.IsPassword -or (-not $c.Name -and -not $c.AutomationId)) { continue }
        $ct = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        if ($argsObj.control_type -and $ct.ToLowerInvariant() -ne $argsObj.control_type.ToLowerInvariant()) { continue }
        $items.Add(@{ name = $c.Name; type = $ct; id = $c.AutomationId; enabled = $c.IsEnabled })
    }
    Write-Output (@{ ok = $true; window = $targetWin.Current.Name; elements = $items } | ConvertTo-Json -Depth 4 -Compress)
    exit 0
}
$matchEl = $null
$qName = $argsObj.control_name.ToLowerInvariant()
$qId = $argsObj.automation_id.ToLowerInvariant()
$qType = $argsObj.control_type.ToLowerInvariant()
foreach ($el in $all) {
    $c = $el.Current
    if ($c.IsOffscreen -or -not $c.IsEnabled -or $c.IsPassword) { continue }
    $ct = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', '').ToLowerInvariant()
    if ($qType -and $ct -ne $qType) { continue }
    if (-not $qId -and -not $qName) { continue }
    if ($qId -and ($c.AutomationId -as [string]).ToLowerInvariant() -ne $qId) { continue }
    if ($qName -and ($c.Name -as [string]).ToLowerInvariant() -ne $qName) { continue }
    if ($matchEl) { throw "Ambiguous control" }
    $matchEl = $el
}
if (-not $matchEl) {
    Write-Output (@{ ok = $false; error = 'Matching control not found' } | ConvertTo-Json -Compress)
    exit 0
}
if ($argsObj.action -eq 'focus') {
    $matchEl.SetFocus()
} elseif ($argsObj.action -eq 'click') {
    $p = $null
    if ($matchEl.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) {
        $p.Invoke()
    } elseif ($matchEl.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) {
        $p.Select()
    } elseif ($matchEl.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) {
        $p.Toggle()
    } else {
        throw "Control does not support click"
    }
} elseif ($argsObj.action -eq 'set_value') {
    $p = $null
    if ($matchEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$p)) {
        $p.SetValue($argsObj.value)
    } else {
        Write-Output (@{ ok = $false; error = 'Control does not support ValuePattern' } | ConvertTo-Json -Compress)
        exit 0
    }
}
Write-Output (@{ ok = $true; action = $argsObj.action; control = $matchEl.Current.Name } | ConvertTo-Json -Compress)
"""
    try:
        proc = subprocess.run(
            [_ps_exe(), "-NoProfile", "-NonInteractive", "-Command", "-"],
            input="& {\n" + ps_script + "\n}\n\n",
            text=True,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=12,
            env=env,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "UI Automation timed out."}
    except OSError as error:
        return {"ok": False, "error": f"UI Automation launch failed: {error}"}

    raw = (proc.stdout or "").strip()
    if not raw:
        err = (proc.stderr or "").strip()[:300]
        return {"ok": False, "error": err or "Empty UI Automation response"}
    try:
        return json.loads(raw.splitlines()[-1])
    except ValueError:
        return {"ok": False, "error": raw[:300]}


# ── Reminders (shared atomically with Electron ReminderService) ─────────────

_REMINDERS_LOCK = threading.Lock()


def _load_reminders(path: Path) -> list[dict[str, Any]]:
    try:
        parsed = json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return []
    if not isinstance(parsed, list) or any(
        not isinstance(row, dict) or (row.get("status") == "pending" and int(row.get("dueAt") or 0) <= 0)
        for row in parsed
    ):
        raise ValueError("Invalid reminder data")
    return parsed


def _save_reminders(path: Path, items: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".{os.getpid()}.{secrets.token_hex(3)}.tmp")
    pending = [row for row in items if row.get("status") == "pending"]
    finished = [row for row in items if row.get("status") != "pending"][:200]
    try:
        with tmp.open("w", encoding="utf-8") as stream:
            json.dump(pending + finished, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
    except OSError:
        tmp.unlink(missing_ok=True)
        raise
    last_err: OSError | None = None
    for attempt in range(5):
        try:
            os.replace(tmp, path)
            return
        except OSError as err:
            last_err = err
            time.sleep(0.02 * (attempt + 1))
    try:
        tmp.unlink(missing_ok=True)
    except OSError:
        pass
    if last_err is not None:
        raise last_err


def _run_reminders(
    action: str,
    id: str = "",
    title: str = "",
    message: str = "",
    delay_seconds: float = 0.0,
    due_at: int = 0,
    include_completed: bool = False,
) -> dict[str, Any]:
    with _REMINDERS_LOCK:
        act = str(action or "").strip().lower()
        path = _reminders_file()
        try:
            items = _load_reminders(path)
        except (OSError, ValueError, TypeError, OverflowError):
            return {"ok": False, "error": "Cannot read reminders. Original file left unchanged."}
        now_ms = int(time.time() * 1000)

        if act == "list":
            filtered = items if include_completed else [r for r in items if r.get("status") == "pending"]
            filtered.sort(key=lambda r: int(r.get("dueAt") or 0))
            return {"ok": True, "reminders": filtered}
        if act == "add":
            clean_title = str(title or message or "").strip()[:140]
            if not clean_title:
                return {"ok": False, "error": "Reminder title is required."}
            try:
                explicit = int(due_at or 0)
                delay_ms = int(float(delay_seconds or 0) * 1000)
            except (ValueError, TypeError, OverflowError):
                return {"ok": False, "error": "Invalid reminder time."}
            if (explicit and explicit <= now_ms) or delay_ms < 0:
                return {"ok": False, "error": "Choose a future time for the reminder."}
            target_ms = explicit or now_ms + (delay_ms or 60_000)
            item = {
                "id": f"rem_{secrets.token_hex(4)}",
                "title": clean_title,
                "message": str(message or clean_title).strip()[:300],
                "dueAt": target_ms,
                "createdAt": now_ms,
                "status": "pending",
                "source": "voice",
            }
            items.insert(0, item)
            try:
                _save_reminders(path, items)
            except OSError:
                return {"ok": False, "error": "Could not save reminder."}
            return {"ok": True, "reminder": item}
        if act in ("cancel", "complete"):
            new_status = "cancelled" if act == "cancel" else "fired"
            for idx, item in enumerate(items):
                if item.get("id") == id:
                    updated = {**item, "status": new_status, "updatedAt": now_ms}
                    items[idx] = updated
                    try:
                        _save_reminders(path, items)
                    except OSError:
                        return {"ok": False, "error": "Could not update reminder."}
                    return {"ok": True, "id": id, "status": new_status}
            return {"ok": False, "error": "Reminder not found."}
        return {"ok": False, "error": f"Unsupported manage_reminders action: {action}"}


# ── Safe Recycle Bin Delete ──────────────────────────────────────────────────

def _run_recycle_delete(path_str: str) -> dict[str, Any]:
    if os.name != "nt":
        return {"ok": False, "error": "recycle_delete is only supported on Windows."}
    raw = str(path_str or "").strip()
    if not raw or not os.path.isabs(raw):
        return {"ok": False, "error": "Absolute file or folder path required."}
    target = os.path.abspath(os.path.normpath(raw))
    if not os.path.exists(target):
        return {"ok": False, "error": f"Path does not exist: {target}"}
    verdict = safety.review_file("Write", {"file_path": target})
    if verdict.action != "allow":
        return {"ok": False, "error": f"Refused: {verdict.reason}"}
    if safety._norm(target) in safety._roots() or len(target) <= 3:
        return {"ok": False, "error": "Refused: cannot delete core system or user folder."}

    class _SHFILEOPSTRUCTW(ctypes.Structure):
        _fields_ = [
            ("hwnd", wintypes.HWND),
            ("wFunc", wintypes.UINT),
            ("pFrom", wintypes.LPCWSTR),
            ("pTo", wintypes.LPCWSTR),
            ("fFlags", ctypes.c_ushort),
            ("fAnyOperationsAborted", wintypes.BOOL),
            ("hNameMappings", ctypes.c_void_p),
            ("lpszProgressTitle", wintypes.LPCWSTR),
        ]

    FO_DELETE = 3
    FOF_SILENT = 0x0004
    FOF_NOCONFIRMATION = 0x0010
    FOF_ALLOWUNDO = 0x0040
    FOF_NOERRORUI = 0x0400

    op = _SHFILEOPSTRUCTW()
    op.wFunc = FO_DELETE
    op.pFrom = target + "\0\0"
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI
    shell32 = ctypes.windll.shell32
    shell32.SHFileOperationW.argtypes = [ctypes.POINTER(_SHFILEOPSTRUCTW)]
    shell32.SHFileOperationW.restype = ctypes.c_int
    rc = shell32.SHFileOperationW(ctypes.byref(op))
    if rc != 0 or op.fAnyOperationsAborted:
        return {"ok": False, "error": f"Recycle Bin operation failed (code {rc})."}
    return {"ok": True, "recycled": target}


def is_read_only_win_tool(name: str, args: dict[str, Any]) -> bool:
    """True when a windows MCP tool invocation only reads state."""
    if not name.startswith(WIN_PREFIX):
        return False
    short = name[len(WIN_PREFIX):]
    act = str((args or {}).get("action") or "").strip().lower()
    if short == "window_control":
        return act in ("list", "active")
    if short == "ui_automate":
        return act == "inspect"
    if short == "clipboard_tool":
        return act in ("read", "get")
    if short == "manage_reminders":
        return act == "list"
    if short == "live_screen_context":
        return True
    if short in ("read_pdf", "find_pc_files"):
        return True
    return False


def _control_request(method: str, path: str, body: bytes | None = None, timeout: float = 5.0) -> dict[str, Any]:
    """Authenticated localhost request to the Electron main-process internal server."""
    url = os.environ.get("JASMINE_CONTROL_URL", "").strip().rstrip("/")
    token = os.environ.get("JASMINE_CONTROL_TOKEN", "").strip()
    if not url or not token:
        return {"ok": False, "error": "Jasmine app control endpoint is unavailable in this session."}
    headers = {"x-jasmine-control-token": token}
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(f"{url}{path}", data=body, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw or "{}")
            return data if isinstance(data, dict) else {"ok": False, "error": "Invalid JSON response"}
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as err:
        return {"ok": False, "error": f"Control request failed: {err}"}


def fetch_live_context(include_frame: bool = False) -> dict[str, Any]:
    """Fetch current settled focus & optional RAM-only Live Screen Watch snapshot from Electron."""
    suffix = "?frame=1" if include_frame else ""
    return _control_request("GET", f"/__jasmine_internal/live-context{suffix}", timeout=3.0)


def fetch_memory_hint(query: str, character_id: str = "", timeout: float = 0.18) -> str:
    """Fast local SQLite FTS5 hint from Electron so past preferences/context surface naturally."""
    q = " ".join(str(query or "").split())[:320]
    if len(q) < 6:
        return ""
    params: dict[str, str] = {"q": q}
    if character_id:
        params["character"] = str(character_id).strip()
    qs = urllib.parse.urlencode(params)
    data = _control_request("GET", f"/__jasmine_internal/memory-hint?{qs}", timeout=timeout)
    if not data.get("ok"):
        return ""
    return str(data.get("text") or "").strip()[:360]


def _run_restart_jasmine_app() -> dict[str, Any]:
    """Trigger a clean relaunch via Electron main process control endpoint."""
    data = _control_request("POST", "/__jasmine_internal/restart", body=b"{}", timeout=5.0)
    if not data.get("ok"):
        return {"ok": False, "error": str(data.get("error") or "Failed to request app restart.")}
    return {"ok": True, "restarting": bool(data.get("restarting", True))}


def read_pdf_text(file_path: str, max_chars: int = 48000, offset: int = 0, document_id: str = "") -> dict[str, Any]:
    """Extract PDF text directly via Jasmine built-in Node PDF parser (no pdftoppm/poppler needed)."""
    body = json.dumps({"filePath": str(file_path or ""), "maxChars": int(max_chars),
                       "offset": int(offset), "documentId": str(document_id or "")}, ensure_ascii=False).encode("utf-8")
    return _control_request("POST", "/__jasmine_internal/read-pdf", body=body, timeout=25.0)


def find_pc_files(query: str = "", search_dir: str = "", limit: int = 20) -> dict[str, Any]:
    """Search Desktop, Documents, Downloads, Pictures, Videos, Music (or custom folder) for files."""
    body = json.dumps({"query": str(query or ""), "dir": str(search_dir or ""), "limit": int(limit)}, ensure_ascii=False).encode("utf-8")
    return _control_request("POST", "/__jasmine_internal/mobile-find-files", body=body, timeout=15.0)


def send_file_to_mobile(file_path: str = "", query: str = "", search_dir: str = "", note: str = "") -> dict[str, Any]:
    """Send a PC file directly to the connected Mobile app chat."""
    body = json.dumps({
        "filePath": str(file_path or ""),
        "query": str(query or ""),
        "dir": str(search_dir or ""),
        "note": str(note or ""),
    }, ensure_ascii=False).encode("utf-8")
    return _control_request("POST", "/__jasmine_internal/mobile-send-file", body=body, timeout=20.0)


def sdk_tools() -> list[Any]:
    """Return MCP tools registered for Windows automation, clipboard, reminders, and recycle delete."""

    @tool(
        "window_control",
        "List, inspect active window, focus, minimize, maximize, restore, snap_left, snap_right, close, or paste_text into a Windows app window.",
        {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": sorted(_ALLOWED_WINDOW_ACTIONS)},
                "query": {"type": "string", "description": "Case-insensitive substring of window title."},
                "pid": {"type": "integer", "description": "Optional process ID."},
                "text": {"type": "string", "description": "Text to paste when action='paste_text'."},
            },
            "required": ["action"],
        },
    )
    async def window_control_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            _run_window_control,
            str(args.get("action") or ""),
            str(args.get("query") or ""),
            int(args.get("pid") or 0),
            str(args.get("text") or ""),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "ui_automate",
        "Inspect, click, focus, or set text inside native Windows app UI controls using Windows UI Automation (prefer this before screenshot clicking).",
        {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": sorted(_ALLOWED_UI_ACTIONS)},
                "window_title": {"type": "string"},
                "control_name": {"type": "string"},
                "control_type": {"type": "string"},
                "automation_id": {"type": "string"},
                "value": {"type": "string"},
            },
            "required": ["action"],
        },
    )
    async def ui_automate_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            _run_ui_automate,
            str(args.get("action") or ""),
            str(args.get("window_title") or ""),
            str(args.get("control_name") or ""),
            str(args.get("control_type") or ""),
            str(args.get("automation_id") or ""),
            str(args.get("value") or ""),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "clipboard_tool",
        "Read or write text on the Windows clipboard.",
        {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["read", "write"]},
                "text": {"type": "string"},
            },
            "required": ["action"],
        },
    )
    async def clipboard_mcp_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(_run_clipboard, str(args.get("action") or ""), str(args.get("text") or ""))
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "manage_reminders",
        "Set a timer, alarm, or scheduled reminder, list upcoming reminders, or cancel/complete one.",
        {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["add", "list", "cancel", "complete"]},
                "id": {"type": "string"},
                "title": {"type": "string"},
                "message": {"type": "string"},
                "delay_seconds": {"type": "number", "description": "Seconds from now for timers/alarms."},
                "due_at": {"type": "integer", "description": "Optional epoch milliseconds."},
                "include_completed": {"type": "boolean"},
            },
            "required": ["action"],
        },
    )
    async def manage_reminders_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            _run_reminders,
            str(args.get("action") or ""),
            str(args.get("id") or ""),
            str(args.get("title") or ""),
            str(args.get("message") or ""),
            float(args.get("delay_seconds") or 0),
            int(args.get("due_at") or 0),
            bool(args.get("include_completed")),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "recycle_delete",
        "Safely move a non-system file or folder to the Windows Recycle Bin (preferred over permanent deletion).",
        {
            "type": "object",
            "properties": {"path": {"type": "string"}},
            "required": ["path"],
        },
    )
    async def recycle_delete_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(_run_recycle_delete, str(args.get("path") or ""))
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "restart_jasmine_app",
        "Cleanly close and relaunch the Jasmine AI desktop app when the user asks to restart Jasmine/the app.",
        {"type": "object", "properties": {}},
    )
    async def restart_jasmine_app_tool(_args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(_run_restart_jasmine_app)
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "live_screen_context",
        "Inspect the currently focused Windows app/title and (when Live Screen Watch is enabled) retrieve the latest RAM-only settled screen snapshot safely.",
        {
            "type": "object",
            "properties": {
                "include_frame": {"type": "boolean", "description": "Set true (default) to include the live settled screenshot if Live Screen Watch is enabled and window is not private."},
            },
        },
    )
    async def live_screen_context_tool(args: dict[str, Any]) -> dict[str, Any]:
        include_frame = args.get("include_frame", True) is not False
        data = await asyncio.to_thread(fetch_live_context, include_frame)
        if not data.get("ok"):
            active = await asyncio.to_thread(_win_active_window)
            return _text_result({"ok": bool(active), "active": active, "note": data.get("error") or ""}, ok=bool(active))
        frame = data.pop("frame", None) if isinstance(data.get("frame"), dict) else None
        content: list[dict[str, Any]] = [{"type": "text", "text": json.dumps(data, ensure_ascii=False)}]
        if frame and frame.get("data"):
            content.append({"type": "image", "data": str(frame["data"]), "mimeType": str(frame.get("mime") or "image/jpeg")})
        return {"content": content, "is_error": False}

    @tool(
        "read_pdf",
        "Read PDF text. For a full read, while truncated repeat with nextOffset as offset and documentId as document_id. Check pagesWithoutText visually or report missing pages. Never claim full coverage after a partial read.",
        {
            "type": "object",
            "properties": {
                "file_path": {"type": "string", "description": "Absolute path to the PDF file."},
                "max_chars": {"type": "integer", "description": "Optional max characters to return (default 48000)."},
                "offset": {"type": "integer", "description": "nextOffset from the previous result. Start at 0."},
                "document_id": {"type": "string", "description": "Exact documentId from the previous result."},
            },
            "required": ["file_path"],
        },
    )
    async def read_pdf_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            read_pdf_text,
            str(args.get("file_path") or ""),
            int(args.get("max_chars") or 48000),
            int(args.get("offset") or 0),
            str(args.get("document_id") or ""),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "find_pc_files",
        "Find files, PDFs, images, or documents anywhere in Desktop, Documents, Downloads, Pictures, Videos, Music, or a specified folder.",
        {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Filename, extension (.pdf, .png), or keyword to search for."},
                "dir": {"type": "string", "description": "Optional folder path to search inside."},
                "limit": {"type": "integer", "description": "Max matches to return (default 20)."},
            },
        },
    )
    async def find_pc_files_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            find_pc_files,
            str(args.get("query") or ""),
            str(args.get("dir") or ""),
            int(args.get("limit") or 20),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    @tool(
        "send_file_to_mobile",
        "Send any file (PDF, image, document, zip) from this Windows PC directly to the connected Mobile app chat.",
        {
            "type": "object",
            "properties": {
                "file_path": {"type": "string", "description": "Exact path to the file on this PC (if known)."},
                "query": {"type": "string", "description": "Filename or keyword. If multiple files match, ask the user before sending the chosen path."},
                "dir": {"type": "string", "description": "Optional folder path when searching by query."},
                "note": {"type": "string", "description": "Optional message caption shown in Mobile chat alongside the file."},
            },
        },
    )
    async def send_file_to_mobile_tool(args: dict[str, Any]) -> dict[str, Any]:
        res = await asyncio.to_thread(
            send_file_to_mobile,
            str(args.get("file_path") or ""),
            str(args.get("query") or ""),
            str(args.get("dir") or ""),
            str(args.get("note") or ""),
        )
        return _text_result(res, ok=bool(res.get("ok")))

    return [
        window_control_tool,
        ui_automate_tool,
        clipboard_mcp_tool,
        manage_reminders_tool,
        recycle_delete_tool,
        restart_jasmine_app_tool,
        live_screen_context_tool,
        read_pdf_tool,
        find_pc_files_tool,
        send_file_to_mobile_tool,
    ]
