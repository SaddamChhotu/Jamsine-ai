"""Jasmine Computer — Agent S3 ka sidecar.

Ye process Jasmine desktop app (Electron) ke andar se chalta hai aur screen par
insaan ki tarah mouse/keyboard chalata hai. Dimagh Agent S3 ka hai
(``gui-agents`` package, bilkul wohi jo ``agent-s-lab`` ke ``start.bat`` se
chalta hai) — farq sirf itna ke terminal ke ``Query:`` prompt ki jagah kaam
Electron se aata hai.

Zindagi (resident service — Hermes ki tarah):

    Process app ke saath uthta hai, agent ka dimagh (gui_agents, ~2700 modules)
    USI WAQT main thread par load hota hai (stdin parhne se PEHLE — wajah
    Runner._stdin_lines par), aur process app band hone tak zinda rehta hai.
    ``ready`` sirf load ke BAAD jata hai — is se pehle Electron koi task nahi
    bhejta. Load ke dauran har 3 s ``loading`` ki dhadkan.

    "Stop" task rokta hai, process nahi: chalti hui cloud call kaat di jati hai
    (dekho _abort_llm_calls), cursor foran wapas, aur agent loaded ka loaded
    rehta hai — agla task foran shuru. Pehle stop = process ka qatal tha, aur
    har agle task par 26-500 s ka dobara load.

Protocol — NDJSON, ek line ek paigham:

    stdin  (Electron -> yahan)
        {"cmd":"run","id":"t1","task":"open notepad and type hello","max_steps":50,
         "overlay":true,"fast":false}
        {"cmd":"stop","id":"t1"}
        {"cmd":"ping"}
        {"cmd":"shutdown"}

    stdout (yahan -> Electron)
        {"event":"booting","screen":{...},"pid":123}          # process zinda, load shuru
        {"event":"loading","elapsed":12.0,"stage":"loading agent"}   # har 3 s
        {"event":"ready","screen":{"width":1920,"height":1080},"seconds":4.2}  # agent loaded
        {"event":"load_error","message":"..."}                # phir process exit 2
        {"event":"task_started","id":"t1"}
        {"event":"step","id":"t1","step":3,"max_steps":50,"thought":"...","action":"..."}
        {"event":"stopping","id":"t1"}
        {"event":"task_done","id":"t1","status":"done","steps":7,"summary":"..."}
        {"event":"pong","busy":false,"loaded":true}
        {"event":"error","message":"..."}

``status`` ki qeemat: done | failed | stopped | interrupted | max_steps | error.

Ek waqt mein sirf EK task. Doosra aaye to ``error`` ke saath rad hota hai —
mouse ek hi hai.

Config sirf environment se aati hai (Electron spawn par deta hai):

    JASMINE_COMPUTER_API_URL          OpenAI-compatible base URL (gateway ya OpenRouter)
    JASMINE_COMPUTER_API_KEY          us ke liye key
    JASMINE_COMPUTER_PLANNER_MODEL    sochne wala model   (default openai/gpt-5.6-sol)
    JASMINE_COMPUTER_GROUNDING_MODEL  x,y batane wala     (default bytedance/ui-tars-1.5-7b)
    JASMINE_COMPUTER_GROUNDING_WIDTH / _HEIGHT   dev override; khali = screenshot ke naap se
    JASMINE_COMPUTER_TESSERACT        tesseract.exe ka poora rasta (OCR ke liye)
    JASMINE_COMPUTER_MAX_TRAJECTORY   kitne screenshots yaad rakhe (default 8)

Safety jo yahan hai:
  - pyautogui FAILSAFE: mouse screen ke top-left kone mein = foran band.
  - User ne khud mouse hilaya (steps ke darmiyan) = "interrupted", agent ruk jata hai.
  - ``stop`` command chalti hui cloud call ko kaat deti hai aur action ke
    andar ke sleep ko bhi — task ek-do second mein rukta hai, process zinda.
    Sirf asli hang par Electron process maarta hai (aur supervisor dobara uthata hai).
  - Overlay agent ke screenshots mein nazar nahi aata (WDA_EXCLUDEFROMCAPTURE).
"""

from __future__ import annotations

import ast
import ctypes
import io
import json
import logging
import math
import os
import platform
import re
import sys
import threading
import time
import traceback
import weakref
from typing import Any, Dict, List, Optional


# ── DPI awareness — pyautogui import se PEHLE ───────────────────────────────
#
# Windows par display scaling (125%, 150%) ke saath ek non-DPI-aware process
# ko screen chhoti dikhti hai: screenshot 1536x864 aata hai magar asal screen
# 1920x1080 hoti hai, aur har click ghalat jagah lagta hai. Per-monitor-v2
# awareness se screenshot aur click dono asal pixels mein hote hain.
def _make_dpi_aware() -> None:
    if platform.system() != "Windows":
        return
    try:
        user32 = ctypes.windll.user32
        user32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
        if user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            return
    except Exception:
        pass
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)  # PROCESS_PER_MONITOR_DPI_AWARE
    except Exception:
        pass


_make_dpi_aware()

import pyautogui  # noqa: E402
from PIL import Image  # noqa: E402

pyautogui.FAILSAFE = True
import target_guard
from esc_guard import EscGuard

# Overlay — Jasmine ka apna hissa. Na mile to agent normal chalta hai.
try:
    from jasmine_overlay import restore_system_cursors
except Exception:  # noqa: BLE001

    def restore_system_cursors() -> bool:  # type: ignore[misc]
        return False


# ── Logging: sirf stderr par. stdout protocol ke liye mehfooz hai. ───────────
logging.basicConfig(
    level=os.environ.get("JASMINE_COMPUTER_LOG_LEVEL", "INFO"),
    stream=sys.stderr,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger("jasmine-computer")


# ── Config ───────────────────────────────────────────────────────────────────
def _env(name: str, default: str = "") -> str:
    return (os.environ.get(name) or default).strip()


API_URL = _env("JASMINE_COMPUTER_API_URL")
API_KEY = _env("JASMINE_COMPUTER_API_KEY")
# "byok" = Lifetime customer ki apni OpenRouter key, seedha OpenRouter. Baqi sab
# (khali bhi) = Jasmine Cloud ka gateway. Sirf ghalti ka MATN is par badalta hai
# (dekho `_explain_error`) — chalne ka tareeqa dono par ek hai.
ROUTE = _env("JASMINE_COMPUTER_ROUTE", "cloud").lower()
# Logical naam — gateway inhein asli model par mor deta hai. Electron hamesha
# ye khud bhejta hai; ye default sirf runner ko akele chalane ke liye hai.
PLANNER_MODEL = _env("JASMINE_COMPUTER_PLANNER_MODEL", "jasmine-computer-planner")
GROUNDING_MODEL = _env("JASMINE_COMPUTER_GROUNDING_MODEL", "jasmine-computer-grounding")
# Grounding ke naap JAAN BUJH KAR 0 hain — asli qeemat us tasveer se nikalti
# hai jo model ko bheji jati hai (dekho __init__). Agent S3 ka apna help text:
# "Width of screenshot image after processor rescaling". Yani ye model ki koi
# fixed khaasiyat nahi, us image ka naap hai jo usne dekhi. Pehle yahan 1920x1080
# likha tha — wo sirf 1080p screen par sach tha, jahan screenshot bina chhota
# hue usi naap ka rehta hai. 2K (2560x1440) par screenshot 2400x1350 jata tha
# magar model ko 1920x1080 bataya jata tha, to har coordinate 25% barh kar
# nikalta: click button se neeche-dayein khisak jata. Env sirf dev ka override.
GROUNDING_W = int(_env("JASMINE_COMPUTER_GROUNDING_WIDTH", "0"))
GROUNDING_H = int(_env("JASMINE_COMPUTER_GROUNDING_HEIGHT", "0"))
MAX_TRAJECTORY = int(_env("JASMINE_COMPUTER_MAX_TRAJECTORY", "8"))
TESSERACT = _env("JASMINE_COMPUTER_TESSERACT")

# Screenshot ka bara se bara rukh. 1920 is liye ke UI-TARS ke coordinates USI
# tasveer ke paimane mein aate hain jo usay bheji gayi, aur 1920x1080 wohi naap
# hai jis par ye pipeline asal mein sahi chalti hai (1080p laptop par clicks
# theek, aur 2K monitor ko 1920x1080 par laa kar bhi theek). Har display ko isi
# naap par laa dene se monitor par wohi accuracy milti hai jo laptop par hai.
# Lab mein 2400 tha — wahan screen 1920x1080 thi, to ye cap lagta hi nahi tha.
SCREENSHOT_MAX_DIM = 1920
# Step ke baad itni der intezaar (UI ko settle hone do) — lab mein bhi 1.0 tha.
POST_ACTION_WAIT_S = 1.0
# User ka mouse itne pixel hil jaye to "interrupted".
USER_MOUSE_MOVE_PX = 4
# Ek cloud call zyada se zyada itni der. OpenAI SDK ka default 10 MINUTE hai —
# ek atki hui call poore task ko utni der latka sakti thi.
LLM_TIMEOUT_S = float(_env("JASMINE_COMPUTER_LLM_TIMEOUT_S", "120"))
# Stop ke baad worker thread ko apne aap khatam hone ke liye itna waqt; phir
# task ko "stopped" likh kar thread ko peeche chhor diya jata hai (abandoned).
STOP_JOIN_S = 4.0
# Naya task, pichhle (abandoned) thread ke mouse chhorne ka intezaar zyada se
# zyada itna kare — cloud call ka timeout is ke andar hai.
ABANDON_WAIT_S = LLM_TIMEOUT_S + 15.0


def _configure_tesseract() -> None:
    if not TESSERACT:
        return
    try:
        import pytesseract

        pytesseract.pytesseract.tesseract_cmd = TESSERACT
        # tessdata exe ke saath wale folder mein hai.
        os.environ.setdefault("TESSDATA_PREFIX", os.path.join(os.path.dirname(TESSERACT), "tessdata"))
    except Exception as err:  # noqa: BLE001
        log.warning("pytesseract configure nahi hua: %s", err)


# ── stdout par paigham ───────────────────────────────────────────────────────
class Emitter:
    def __init__(self) -> None:
        self._lock = threading.Lock()

    def send(self, event: str, **fields: Any) -> None:
        line = json.dumps({"event": event, **fields}, ensure_ascii=False)
        with self._lock:
            sys.stdout.write(line + "\n")
            sys.stdout.flush()


emit = Emitter()


class TaskStopped(BaseException):
    """Electron ne ``stop`` bheja.

    JAAN BUJH KAR BaseException, Exception nahi: gui_agents ka har LLM raasta
    ``except Exception`` ke retry loops mein lipta hai (call_llm_safe 3 dafa,
    backoff 60 s tak). Exception hota to stop ka signal wahin nigal liya jata
    aur task chalta rehta. BaseException un sab se aar-paar seedha hamare
    ``_loop`` tak aata hai. (KeyboardInterrupt isi wajah se BaseException hai.)
    """


class UserInterrupted(Exception):
    """User ne khud mouse hilaya — machine wapas user ki."""


# ── Plan ki matn se insaan ke parhne wala hissa nikalna ─────────────────────
_SECTION_RE = re.compile(r"\((Previous action verification|Screenshot Analysis|Next Action|Grounded Action)\)", re.I)


def _plan_sections(plan: str) -> Dict[str, str]:
    """Agent S ke jawab ko uske chaar hisson mein todna."""
    out: Dict[str, str] = {}
    if not plan:
        return out
    parts = _SECTION_RE.split(plan)
    # parts = [pre, name1, body1, name2, body2, ...]
    for i in range(1, len(parts) - 1, 2):
        out[parts[i].lower()] = parts[i + 1].strip()
    return out


def _clip(text: str, n: int) -> str:
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


def _scaled_size(width: int, height: int, max_dim: int) -> tuple[int, int]:
    factor = min(max_dim / width, max_dim / height, 1)
    return int(width * factor), int(height * factor)


# ── Cloud gateway ki rukawatein ───────────────────────────────────────
#
# Gateway (`/v1/computer/chat/completions`) sirf models ka proxy nahi — wohi
# ek jagah hai jahan plan ka gate lagta hai aur har step ka kharcha user ke
# daily/monthly quota se katta hai. Yani "quota khatam" ek AAM surat hai, koi
# anhoni nahi, aur usay do jagah theek se sambhalna parta hai.
#
# ── 1. 60 second ka bekaar intezaar ────────────────────────────────────
#
# Agent S ka har `generate` `backoff.on_exception(..., APIError, max_time=60)`
# se lipta hua hai. `APIError` OpenAI SDK mein har HTTP ghalti ka baap hai —
# yani 402 "plan khatam" par bhi wo poore 60 second tak dobara koshish karta
# rehta hai. Aisi ghalti par intezaar ka koi faida nahi: 60 second baad bhi
# plan khatam hi rahega. User ke liye ye sirf ek lamba sannata hai.
#
# Is liye wohi decorator dobara lagate hain, magar ek `giveup` shart ke saath.
# Asal (bin-lipta) function `__wrapped__` se milta hai — `functools.wraps` usay
# wahin chhor jata hai. Retry ka nizam waisa hi rehta hai; sirf wo ghaltiyan
# bahar nikal aati hain jo intezaar se theek hoti hi nahi.
#
# ── 2. Message ───────────────────────────────────────────────────
#
# Aur us ke baad user ko "APIStatusError: Error code: 402 - {...}" dikhana
# be-faida hai. `_friendly_error` usay us ek line mein badalta hai jo banda
# waqai parh kar samajh sake.

# Wo status jin par dobara koshish ka koi matlab nahi: request khud ghalat hai,
# key ghalat hai, ya plan/paisa khatam hai. In mein se koi bhi 60 second mein
# nahi badalta.
_PERMANENT_STATUS = {400, 401, 402, 403, 404}

# Quota ki hadd 429 par aati hai — magar wo reset ghanton baad hota hai, minton
# baad nahi. Qatar bhari hone wala 429 (limits.js) is se alag hai aur us par
# intezaar waqai kaam karta hai, is liye farq body ke matn se kiya jata hai.
_QUOTA_MARKERS = ("daily_limit", "monthly_limit", "insufficient_balance")

# 503 aam tor par "thori der baad theek ho jayega" hota hai, magar gateway ke ye
# do 503 config ki ghalti hain — wo intezaar se kabhi theek nahi hote.
_CONFIG_MARKERS = ("billing_not_configured", "upstream_not_configured")


def _error_body(err: Exception) -> str:
    """API ghalti ka jawab — jitna mil sake."""
    for attr in ("response", "body"):
        obj = getattr(err, attr, None)
        if obj is None:
            continue
        text = getattr(obj, "text", None)
        if isinstance(text, str) and text:
            return text
        if isinstance(obj, (str, dict)):
            return str(obj)
    return str(err)


def _giveup_on_permanent(err: Exception) -> bool:
    status = getattr(err, "status_code", None)
    if status in _PERMANENT_STATUS:
        return True
    body = _error_body(err).lower()
    if status == 429:
        return any(m in body for m in _QUOTA_MARKERS)
    if status == 503:
        return any(m in body for m in _CONFIG_MARKERS)
    return False


def _install_billing_fastfail() -> None:
    """Agent S ke engines par `giveup` shart lagao (upar wali wajah)."""
    try:
        import backoff
        from openai import APIConnectionError, APIError, RateLimitError
        from gui_agents.s3.core import engine as s3_engine
    except Exception as err:  # noqa: BLE001
        log.warning("billing fast-fail nahi laga (import): %s", err)
        return

    for name in ("LMMEngineOpenRouter", "LMMEngineOpenAI"):
        cls = getattr(s3_engine, name, None)
        raw = getattr(getattr(cls, "generate", None), "__wrapped__", None)
        if cls is None or raw is None:
            # Package ka dhancha badal gaya — chalne do, sirf retry lamba rahega.
            log.warning("billing fast-fail: %s par seam nahi mila", name)
            continue
        cls.generate = backoff.on_exception(
            backoff.expo,
            (APIConnectionError, APIError, RateLimitError),
            max_time=60,
            giveup=_giveup_on_permanent,
        )(raw)


def _friendly_error(err: Exception) -> Optional[str]:
    """Cloud ki rukawat ko aam zaban mein. Na pehchane to `None`."""
    status = getattr(err, "status_code", None)
    if status is None:
        return None
    body = _error_body(err).lower()

    if status == 401:
        return "Jasmine Cloud sign-in ki muddat khatam ho gayi. App mein dobara sign in karein."
    if status == 403:
        return "Is account par Jasmine Cloud band hai. Support se raabta karein."
    if status == 402 or (status == 429 and any(m in body for m in _QUOTA_MARKERS)):
        if "monthly_limit" in body:
            return "Is mahine ki usage limit khatam ho gayi. Computer use agle billing cycle par chalega."
        if "daily_limit" in body:
            return "Aaj ki usage limit khatam ho gayi. Computer use kuch ghanton baad phir chalega."
        return "Subscription active nahi ya balance khatam hai. Plan renew hone par computer use chalega."
    if status == 429:
        return "Cloud abhi masroof hai. Thori der baad dobara koshish karein."
    if status == 503 and any(m in body for m in _CONFIG_MARKERS):
        return "Computer use abhi cloud par set nahi hai (server config). Support ko batayein."
    if status >= 500:
        return "Cloud se jawab nahi mila. Thori der baad dobara koshish karein."
    return None


# ── Custom API: user ki apni OpenRouter key ─────────────────────────────────
#
# Upar wala matn sirf Cloud ka hai. Pehle (5 Oct 2026 tak) wohi matn Lifetime
# customer ko bhi sunaya jata tha: OpenRouter ke credits khatam hon to "Plan
# renew karein", key ghalat ho to "Jasmine Cloud mein dobara sign in karein" —
# us banday ko jis ka koi plan hai hi nahi. Us ne theek kya karna hai ye kabhi
# pata hi nahi chalta tha.
#
# Is raaste par rukawat user ke APNE OpenRouter account ki hoti hai, aur hal
# bhi wahin hai. `kind` wohi naam hain jo app ka card pehchanta hai
# (src/lib/api-issue.ts) — wahan se "Add credits" / "Open Settings" ka button
# banta hai. Matn angrezi mein: ye voice ke model ko jata hai, jo usay user ki
# zubaan mein bolta hai.
#
# OpenRouter ke code (docs: api-reference/errors): 401 key rad, 402 account ya
# key ke credits khatam, 403 guardrail/ijazat, 429 rate limit.
_KEY_LIMIT_MARKERS = ("key limit exceeded", "limit exceeded for this key", "key spending limit")
_NO_ENDPOINT_MARKERS = ("no endpoints found", "data policy", "no allowed providers")


def _explain_byok_error(err: Exception) -> tuple[Optional[str], Optional[str]]:
    """OpenRouter ki rukawat -> (kind, matn). Na pehchane to (None, None)."""
    status = getattr(err, "status_code", None)
    if status is None:
        return None, None
    body = _error_body(err).lower()

    if any(m in body for m in _KEY_LIMIT_MARKERS):
        return "key_limit", (
            "This OpenRouter API key has reached the spending limit set on it. "
            "Raise the key's limit on openrouter.ai (Settings → Keys), or use another key"
        )
    if status == 401:
        return "invalid_key", (
            "OpenRouter rejected the API key saved in Jasmine (wrong, deleted or disabled). "
            "Paste a working OpenRouter key in Settings → AI Engine"
        )
    if status == 402:
        return "no_credits", (
            "The OpenRouter key is fine, but the OpenRouter account has no credits left. "
            "Add credits on openrouter.ai (Settings → Credits), then try again"
        )
    if any(m in body for m in _NO_ENDPOINT_MARKERS):
        return "model_unavailable", (
            "OpenRouter has no provider for the computer-control model with this account's privacy settings. "
            "Allow it on openrouter.ai (Settings → Privacy), then try again"
        )
    if status == 403:
        return "forbidden", (
            "OpenRouter refused the request (a guardrail or privacy setting on the account, or the key lacks permission). "
            "Check the OpenRouter account settings"
        )
    if status == 429:
        return "rate_limit", (
            "OpenRouter is rate-limiting this API key right now. Nothing is wrong with the key — "
            "wait a minute and try again"
        )
    if status >= 500:
        return None, "OpenRouter did not answer. Try again in a moment"
    return None, None


def _explain_gemini_error(err: Exception) -> tuple[Optional[str], Optional[str]]:
    """Gemini API ki rukawat -> (kind, saaf matn)."""
    status = getattr(err, "status_code", None)
    body = _error_body(err).lower()
    if status == 400 and "api_key_invalid" in body:
        return "invalid_key", "Google rejected the Gemini API key. Check your key in Settings → AI Engine."
    if status in (401, 403):
        return "invalid_key", "Gemini API key was rejected or lacks permission. Check your key in Settings → AI Engine."
    if status == 404:
        return "model_unavailable", "The selected Gemini model is not available on this API key. Pick another Gemini model in Settings → AI Engine."
    if status == 429:
        return "rate_limit", "Gemini is rate-limiting or out of quota on this API key right now. Try again shortly or switch model."
    if status and status >= 500:
        return None, "Google Gemini service is temporarily busy or unavailable. Try again in a moment."
    return None, None


def _explain_error(err: Exception) -> tuple[Optional[str], Optional[str]]:
    """Task ki ghalti -> (kind, aam zaban ka matn). `kind` sirf Custom API par."""
    if ROUTE == "gemini":
        return _explain_gemini_error(err)
    if ROUTE == "byok":
        return _explain_byok_error(err)
    return None, _friendly_error(err)


# ── Stop ko foran asar-daar banana: chalti hui cloud call kaatna ───────────
#
# Agent S ke engines apna OpenAI client khud banate hain — bina timeout ke
# (SDK ka default 10 minute). "Stop" pehle sirf steps ke DARMIYAN dekha jata
# tha, aur ek step 10-13 s ki cloud call hai. Is liye stop kabhi waqt par nahi
# rukta tha; Electron 8 s baad poora process maar deta (kal ke log mein 22 ke
# 22 stops isi raaste se gaye). Process marne ka matlab: loaded agent gaya,
# agla task phir 26-500 s ka load — user ko "Waking up the agent…" dobara.
#
# Ab do kaam:
#   1. Har engine ka client HUM banate hain (timeout ke saath) aur ek registry
#      mein rakhte hain — engine ka apna `if not self.llm_client` phir kabhi
#      nahi chalta.
#   2. Stop par registry ke saare clients band (close). Windows par chalti hui
#      socket recv usi lamhe toot jati hai. Aur un ki jagah _AbortedClient rakh
#      diya jata hai jo har AGLI call par TaskStopped phenkta hai — warna
#      call_llm_safe naya client bana kar dobara koshish kar leta.
#   Naye task se pehle _revive_llm_clients() band clients ki jagah naye
#   rakhta hai (planner ke engines to har task par naye bante hi hain; grounding
#   ke poore process ki zindagi ke hain).
_engines: "weakref.WeakSet[Any]" = weakref.WeakSet()
_engines_lock = threading.Lock()


class _AbortedClient:
    """Band kiye gaye client ki jagah: har istemal par TaskStopped."""

    def __getattr__(self, name: str) -> Any:
        raise TaskStopped()


def _make_client(engine: Any) -> Any:
    import httpx
    from openai import OpenAI

    def meter(request):
        if ROUTE != "gemini":
            return
        from contextlib import closing
        from pathlib import Path
        import sqlite3
        try:
            file = Path(os.environ["JASMINE_COST_DB"]).as_uri() + "?mode=rw"
            with closing(sqlite3.connect(file, uri=True, timeout=1.5, isolation_level=None)) as db:
                lane = "lite" if "flash-lite" in PLANNER_MODEL.lower() else "standard"
                db.execute("INSERT INTO charges(lane) VALUES (?)", (lane,))
        except (KeyError, ValueError, OSError, sqlite3.Error) as exc:
            raise TaskStopped("Gemini budget unavailable or exhausted") from exc

    return OpenAI(
        http_client=httpx.Client(event_hooks={"request": [meter]}, follow_redirects=False),
        base_url=engine.base_url,
        api_key=engine.api_key,
        timeout=httpx.Timeout(LLM_TIMEOUT_S, connect=15.0),
        max_retries=1,
    )


def _install_abortable_clients() -> None:
    """Engines ke __init__ ko lapet do: client hamara, registry mein darj."""
    try:
        from gui_agents.s3.core import engine as s3_engine
    except Exception as err:  # noqa: BLE001
        log.warning("abortable clients nahi lage (import): %s", err)
        return

    for name in ("LMMEngineOpenRouter", "LMMEngineOpenAI"):
        cls = getattr(s3_engine, name, None)
        if cls is None or getattr(cls, "_jasmine_abortable", False):
            continue
        orig_init = cls.__init__

        def __init__(self: Any, *args: Any, _orig: Any = orig_init, **kwargs: Any) -> None:
            _orig(self, *args, **kwargs)
            if getattr(self, "base_url", None) and getattr(self, "api_key", None):
                self.llm_client = _make_client(self)
            with _engines_lock:
                _engines.add(self)

        cls.__init__ = __init__
        cls._jasmine_abortable = True


def _abort_llm_calls() -> int:
    """Chalti hui cloud calls kaato; agli calls foran TaskStopped dein."""
    to_close: List[Any] = []
    with _engines_lock:
        for eng in list(_engines):
            client = getattr(eng, "llm_client", None)
            eng.llm_client = _AbortedClient()
            if client is not None and not isinstance(client, _AbortedClient):
                to_close.append(client)
    closed = 0
    for client in to_close:
        try:
            client.close()
            closed += 1
        except Exception:  # noqa: BLE001
            pass
    return closed


def _revive_llm_clients() -> None:
    """Naye task se pehle: band kiye gaye clients ki jagah naye."""
    with _engines_lock:
        for eng in list(_engines):
            if isinstance(getattr(eng, "llm_client", None), _AbortedClient):
                ok = getattr(eng, "base_url", None) and getattr(eng, "api_key", None)
                eng.llm_client = _make_client(eng) if ok else None


_SENSITIVE_FG_RE = re.compile(
    r"\b(inprivate|incognito|private browsing|private window|keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|"
    r"nordpass|enpass|proton\s*pass|credential manager|windows security|user account control|enter password|enter pin|"
    r"one-time password|\botp\b)\b",
    re.IGNORECASE,
)


_SENSITIVE_FG_PROC_RE = re.compile(
    r"^(?:keepass(?:xc)?|1password|bitwarden|lastpass|dashlane|nordpass|enpass|proton\s*pass|consent|credentialuibroker)(?:\.exe)?$",
    re.IGNORECASE,
)


def _fg_process_name(hwnd: int) -> str:
    try:
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        pid = ctypes.c_ulong(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if not pid.value:
            return ""
        handle = kernel32.OpenProcess(0x1000, False, int(pid.value))
        if not handle:
            return ""
        try:
            size = ctypes.c_ulong(1024)
            buf = ctypes.create_unicode_buffer(size.value)
            if kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                return os.path.basename(buf.value).strip()
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        pass
    return ""


def _check_foreground_safe_for_capture() -> Optional[tuple]:
    """Refuse screen capture if a password manager, InPrivate/Incognito, or Windows Security prompt is focused."""
    if platform.system() != "Windows":
        return
    try:
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return
        proc = _fg_process_name(hwnd)
        if proc and _SENSITIVE_FG_PROC_RE.match(proc):
            raise RuntimeError("Paused: a password manager, private browser window, or security prompt is currently focused.")
        length = int(user32.GetWindowTextLengthW(hwnd))
        if length <= 0:
            return target_guard.identity(hwnd)
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value.strip()
        if title and _SENSITIVE_FG_RE.search(title):
            raise RuntimeError("Paused: a password manager, private browser window, or security prompt is currently focused.")
        return target_guard.identity(hwnd)
    except RuntimeError:
        raise
    except Exception:
        pass


def _scrub_key(text: str) -> str:
    cleaned = str(text or "")
    if API_KEY and len(API_KEY) >= 8:
        cleaned = cleaned.replace(API_KEY, "[REDACTED]")
    return re.sub(r"\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,})\b", "[REDACTED]", cleaned)


_ALLOWED_PYAUTOGUI_CALLS = frozenset({
    "click", "doubleClick", "tripleClick", "rightClick", "middleClick",
    "moveTo", "moveRel", "move", "dragTo", "dragRel", "drag",
    "mouseDown", "mouseUp", "scroll", "hscroll", "vscroll",
    "write", "typewrite", "press", "keyDown", "keyUp", "hotkey",
    "sleep", "position", "size",
})


def _is_launcher_window(hwnd: int) -> bool:
    """Start and Search can each take focus during a Windows app launch."""
    try:
        import win32api
        import win32process
        pid = win32process.GetWindowThreadProcessId(hwnd)[1]
        handle = win32api.OpenProcess(0x0410, False, pid)
        try:
            exe = win32process.GetModuleFileNameEx(handle, 0)
        finally:
            handle.Close()
        return os.path.basename(exe).lower() in {
            "startmenuexperiencehost.exe", "searchhost.exe", "searchapp.exe", "searchui.exe"
        }
    except Exception:
        return False


def _release_button(button):
    # PyAutoGUI.mouseUp first moves the pointer. A cleanup must never do that.
    from ctypes import wintypes
    class Mouse(ctypes.Structure):
        _fields_ = [("x", wintypes.LONG), ("y", wintypes.LONG), ("data", wintypes.DWORD),
                    ("flags", wintypes.DWORD), ("time", wintypes.DWORD), ("extra", ctypes.c_size_t)]
    class Input(ctypes.Structure):
        _fields_ = [("kind", wintypes.DWORD), ("mouse", Mouse)]
    packet = Input(0, Mouse(flags={"left": 4, "right": 16, "middle": 64}[button]))
    if ctypes.windll.user32.SendInput(1, ctypes.byref(packet), ctypes.sizeof(packet)) != 1:
        raise RuntimeError("Mouse release rejected")


def _exec_safe_action(action_code: str, sleep_fn: Any, target_window: Any = None, row_proof=None, on_click=None, on_move=None, before_input=None, *,
                      release_failed=None, release_button=None) -> bool:
    """Execute OSWorldACI GUI action code safely via strict AST whitelist (no Python `exec`)."""
    import pyperclip

    tree = ast.parse(action_code, mode="exec")
    env_vars: Dict[str, Any] = {}
    discrete = {"click", "doubleClick", "tripleClick", "rightClick", "middleClick",
                "write", "typewrite", "press", "hotkey", "scroll", "vscroll", "hscroll",
                "dragTo", "dragRel", "drag", "mouseDown"}
    previous_action = False
    launching = interrupted = False
    guarded = target_window is not None
    held_keys, held_buttons = [], []
    release_errors = []

    def check_release():
        if release_errors or (release_failed is not None and release_failed.is_set()):
            raise RuntimeError("Input release uncertain. Check held keys/buttons and restart S3.")

    def release(held, item):
        if item not in held:
            return  # never lift an unowned button/key (including redundant drag cleanup)
        held.remove(item)
        try:
            if held is held_keys:
                pyautogui.keyUp(item)
            elif release_button is not None:
                release_button(item)
            else:
                pyautogui.mouseUp(button=item)
        except Exception:
            release_errors.append(True)
            if release_failed is not None:
                release_failed.set()

    check_release()

    def _eval_expr(node: ast.AST) -> Any:
        if isinstance(node, ast.Constant):
            if isinstance(node.value, (str, int, float, bool)) or node.value is None:
                return node.value
            raise ValueError(f"Blocked constant type: {type(node.value).__name__}")
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            val = _eval_expr(node.operand)
            if not isinstance(val, (int, float)):
                raise ValueError("Unary operator only allowed on numbers")
            return -val if isinstance(node.op, ast.USub) else +val
        if isinstance(node, (ast.List, ast.Tuple)):
            items = [_eval_expr(el) for el in node.elts]
            return items if isinstance(node, ast.List) else tuple(items)
        if isinstance(node, ast.Name):
            if node.id in env_vars:
                return env_vars[node.id]
            raise ValueError(f"Disallowed identifier: {node.id}")
        if isinstance(node, ast.Call):
            return _eval_call(node)
        raise ValueError(f"Disallowed AST expression: {type(node).__name__}")

    def _eval_call(call: ast.Call) -> Any:
        nonlocal previous_action, target_window, launching
        for arg in call.args:
            if isinstance(arg, ast.Starred):
                raise ValueError("Starred args disallowed")
        for kw in call.keywords:
            if kw.arg is None or kw.arg.startswith("_"):
                raise ValueError("Kwarg unpacking or private kwarg disallowed")
        args = [_eval_expr(a) for a in call.args]
        kwargs = {kw.arg: _eval_expr(kw.value) for kw in call.keywords if kw.arg}

        func = call.func
        if isinstance(func, ast.Name) and func.id == "_jasmine_sleep":
            return sleep_fn(*args, **kwargs)
        if isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name):
            mod, attr = func.value.id, func.attr
            if attr.startswith("_"):
                raise ValueError("Private attribute call disallowed")
            if mod == "pyautogui" and attr in _ALLOWED_PYAUTOGUI_CALLS:
                if attr == "sleep":
                    return sleep_fn(*args, **kwargs)
                if attr not in ("keyUp", "mouseUp", "position", "size"):
                    sleep_fn(0.6 if previous_action and attr in discrete else 0)
                    current = _check_foreground_safe_for_capture()
                    if guarded:
                        if current != target_window or (previous_action and attr in discrete):
                            raise UserInterrupted()
                        try:
                            pointer = tuple(pyautogui.position())
                            target_guard.check_pointer(current, attr, args, kwargs, pointer)
                            if row_proof is not None and (attr in discrete or attr == "keyDown"):
                                row_proof.before(current, attr, args, kwargs, pointer)
                                sleep_fn(0)
                                if (_check_foreground_safe_for_capture() != current
                                        or tuple(pyautogui.position()) != pointer):
                                    raise UserInterrupted()
                                target_guard.check_pointer(current, attr, args, kwargs, pointer)
                        except target_guard.TargetLost:
                            raise UserInterrupted() from None
                        sleep_fn(0)
                    elif launching:
                        if not current or not _is_launcher_window(current):
                            raise UserInterrupted()
                    elif target_window is not None and target_window != current:
                        raise UserInterrupted()
                    target_window = current
                    previous_action |= attr in discrete
                if guarded and attr == "mouseUp" and (len(args) > 0 or "x" in kwargs or "y" in kwargs):
                    raise UserInterrupted()
                if attr in ("keyUp", "mouseUp"):
                    if attr == "keyUp":
                        release(held_keys, args[0] if args else kwargs.get("key"))
                    else:
                        release(held_buttons, args[2] if len(args) > 2 else kwargs.get("button", "left"))
                    check_release()
                    return None
                if guarded and attr in ("write", "typewrite"):
                    text = args[0] if args else kwargs.get("message")
                    if not isinstance(text, str) or not text or len(text) > 4000:
                        raise UserInterrupted()
                    for start in range(0, len(text), 12):
                        if start and row_proof is not None and row_proof.key is not None:
                            sleep_fn(0)
                            if _check_foreground_safe_for_capture() != target_window:
                                raise UserInterrupted()
                            try:
                                row_proof.before(target_window, attr, args, kwargs, pointer)
                            except target_guard.TargetLost:
                                raise UserInterrupted() from None
                        if _check_foreground_safe_for_capture() != target_window:
                            raise UserInterrupted()
                        sleep_fn(0)
                        pyautogui.write(text[start:start+12], interval=0)
                    result = None
                else:
                    result = getattr(pyautogui, attr)(*args, **kwargs)
                    if guarded and on_move and attr == "moveTo":
                        actual = tuple(pyautogui.position())
                        xy = [args[i] if i < len(args) else kwargs.get(k)
                              for i, k in enumerate(("x", "y"))]
                        if actual != tuple(round(pointer[i] if v is None else v) for i,v in enumerate(xy)):
                            raise UserInterrupted()
                        if actual != pointer:
                            on_move(*actual)
                    # Visual feedback only after a returned click. Never infer clicks
                    # from a plan, cursor travel, drag or mouse-down. No input retry.
                    if guarded and on_click and attr in (
                            "click", "doubleClick", "tripleClick", "rightClick", "middleClick"):
                        count = args[2] if attr == "click" and len(args) > 2 else kwargs.get("clicks", 1)
                        if type(count) is int and count > 0:
                            xy = [args[i] if i < len(args) else kwargs.get(k)
                                  for i, k in enumerate(("x", "y"))]
                            actual = tuple(pyautogui.position())
                            if actual != tuple(round(pointer[i] if v is None else v) for i,v in enumerate(xy)):
                                raise UserInterrupted()
                            on_click(*actual)
                if attr == "keyDown":
                    held_keys.append(args[0] if args else kwargs.get("key"))
                if attr == "mouseDown":
                    held_buttons.append(args[2] if len(args) > 2 else kwargs.get("button", "left"))
                if attr in ("hotkey", "press") and len(args) == 1:
                    launching = str(args[0]).lower() in ("win", "winleft", "winright")
                return result
            if mod == "time" and attr == "sleep":
                return sleep_fn(*args, **kwargs)
            if mod == "pyperclip" and attr in ("copy", "paste"):
                if guarded:
                    sleep_fn(0)
                    if previous_action or _check_foreground_safe_for_capture() != target_window:
                        raise UserInterrupted()
                    if row_proof is not None:
                        try:
                            row_proof.before(target_window, "clipboard", (), {}, None)
                        except target_guard.TargetLost:
                            raise UserInterrupted() from None
                        if _check_foreground_safe_for_capture() != target_window:
                            raise UserInterrupted()
                    sleep_fn(0)
                return getattr(pyperclip, attr)(*args, **kwargs)
        raise ValueError(f"Disallowed function call in GUI action: {ast.dump(func)}")

    def _exec_stmts(stmts: List[ast.stmt]) -> None:
        nonlocal interrupted
        for stmt in stmts:
            if isinstance(stmt, ast.Pass):
                continue
            if isinstance(stmt, ast.Import):
                for alias in stmt.names:
                    if alias.name not in ("pyautogui", "time", "pyperclip") or alias.asname:
                        raise ValueError(f"Disallowed import: {alias.name}")
                continue
            if isinstance(stmt, ast.Assign):
                if len(stmt.targets) != 1 or not isinstance(stmt.targets[0], ast.Name):
                    raise ValueError("Only simple variable assignment allowed")
                name = stmt.targets[0].id
                if name.startswith("_") or name in ("pyautogui", "time", "pyperclip"):
                    raise ValueError(f"Disallowed assignment target: {name}")
                env_vars[name] = _eval_expr(stmt.value)
                continue
            if isinstance(stmt, ast.Expr):
                _eval_expr(stmt.value)
                continue
            if isinstance(stmt, ast.Try):
                try:
                    _exec_stmts(stmt.body)
                except (TaskStopped, UserInterrupted, RuntimeError):
                    interrupted = True
                    raise
                except Exception:
                    if not stmt.handlers:
                        raise
                    for handler in stmt.handlers:
                        _exec_stmts(handler.body)
                        break
                finally:
                    if stmt.finalbody and not interrupted:
                        _exec_stmts(stmt.finalbody)
                continue
            raise ValueError(f"Disallowed statement in GUI action: {type(stmt).__name__}")

    # Pre-validate entire AST before executing a single GUI call
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda,
                             ast.ImportFrom, ast.Global, ast.Nonlocal, ast.Delete, ast.With,
                             ast.AsyncWith, ast.For, ast.AsyncFor, ast.While, ast.ListComp,
                             ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            raise ValueError(f"Blocked unsafe construct in GUI action: {type(node).__name__}")
        if isinstance(node, ast.Attribute) and node.attr.startswith("_"):
            raise ValueError("Blocked private attribute access in GUI action")

    if guarded:
        # The Windows ACI only emits imports and flat calls. Validate the whole
        # block before any pointer, keyboard or clipboard operation.
        for stmt in tree.body:
            if isinstance(stmt, ast.Import):
                if any(a.name not in ("time", "pyperclip", "pyautogui") or a.asname for a in stmt.names):
                    raise ValueError("Unexpected action import")
                continue
            if not isinstance(stmt, ast.Expr) or not isinstance(stmt.value, ast.Call):
                raise ValueError("Unexpected GUI statement")
            call = stmt.value
            if not isinstance(call.func, ast.Attribute) or not isinstance(call.func.value, ast.Name):
                raise ValueError("Unexpected GUI call")
            methods = {"pyautogui": _ALLOWED_PYAUTOGUI_CALLS, "pyperclip": {"copy"}, "time": {"sleep"}}
            if call.func.attr not in methods.get(call.func.value.id, ()):
                raise ValueError("Unsupported GUI call")
            names = [kw.arg for kw in call.keywords]
            if len(names) != len(set(names)) or any(not n or n.startswith("_") for n in names):
                raise ValueError("Invalid GUI keyword")
            for arg in [*call.args, *(kw.value for kw in call.keywords)]:
                _literal(arg)
        inputs = [node.func.attr for node in ast.walk(tree)
                  if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
                  and node.func.attr in discrete]
        if len(inputs) > 1:
            raise UserInterrupted()
        # Waits and position queries cannot commit the previous action.
        if inputs and before_input is not None:
            before_input()
    try:
        _exec_stmts(tree.body)
        return previous_action
    finally:
        for button in held_buttons[::-1]:
            release(held_buttons, button)
        for key in held_keys[::-1]:
            release(held_keys, key)
        check_release()


def _interruptible_sleep(stop: threading.Event, guard=None):
    def _sleep(seconds: float) -> None:
        remaining = max(0.0, float(seconds))
        # A disappearing physical hook need not signal stop. Bound the
        # unmonitored interval even inside a held key/button sequence.
        while True:
            if guard is not None and not guard.armed:
                raise UserInterrupted()
            interval = min(.03, remaining) if guard is not None else remaining
            if stop.wait(interval):
                raise TaskStopped()
            remaining -= interval
            if remaining <= 0:
                if guard is not None and not guard.armed:
                    raise UserInterrupted()
                return

    return _sleep


class Task:
    """Ek task ka poora hisaab — apna stop signal, apna thread."""

    def __init__(self, task_id: str, text: str, max_steps: int, overlay: bool, fast: bool) -> None:
        self.id = task_id
        self.text = text
        self.max_steps = max_steps
        self.overlay = overlay
        self.fast = fast
        # Har task ka APNA stop. Ek mushtarka Event kaafi nahi: stop ke baad
        # peeche chhora hua thread agle task ke `clear()` par dobara chal parta.
        self.stop = threading.Event()
        self.stop_started = False
        self.input_guard = None
        self.release_failed = threading.Event()
        self.release_button = None
        self.thread: Optional[threading.Thread] = None
        self.steps = 0
        self.verified = self.attempted = 0
        self.abandoned = False
        self._done_sent = False
        self._lock = threading.Lock()

    def mark_done(self) -> bool:
        """True sirf pehli dafa — task_done ek hi baar jata hai."""
        with self._lock:
            if self._done_sent:
                return False
            self._done_sent = True
            return True


# ── Agent ────────────────────────────────────────────────────────────────────

# Local adapter for Jasmine's patched gui-agents 0.3.2. The planner proposes
# one action. Only the existing OSWorldACI can generate the GUI instructions.
_S3_ACTIONS = frozenset({
    "click", "type", "scroll", "hotkey", "hold_and_press", "drag_and_drop",
    "highlight_text_span", "save_to_knowledge", "wait", "done", "fail",
})
_WAIT = "import time; time.sleep(1.333)"


def _literal(node):
    if isinstance(node, ast.Constant) and type(node.value) in (str, bool, int, float, type(None)):
        if type(node.value) is float and not math.isfinite(node.value):
            raise ValueError("Non-finite number")
        return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        if isinstance(node.operand, ast.Constant) and type(node.operand.value) in (int, float):
            value = _literal(node.operand)
            return -value if isinstance(node.op, ast.USub) else value
    if isinstance(node, ast.List) and len(node.elts) <= 64:
        return [_literal(item) for item in node.elts]
    raise ValueError("Expected literal action arguments")


def _checked_action(aci, code):
    """Return a bound, reviewed method and arguments. Never invoke a tool here."""
    import inspect

    if not isinstance(code, str) or not code.strip() or len(code) > 12000:
        raise ValueError("Missing or oversized action")
    call = ast.parse(code.strip(), mode="eval").body
    if not (isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute)
            and isinstance(call.func.value, ast.Name) and call.func.value.id == "agent"
            and call.func.attr in _S3_ACTIONS):
        raise ValueError("Expected one supported agent action")
    name = call.func.attr
    fn = inspect.getattr_static(type(aci), name, None)
    if not inspect.isfunction(fn) or getattr(fn, "is_agent_action", False) is not True:
        raise ValueError("Not an S3 action")
    method = fn.__get__(aci, type(aci))
    keys = [kw.arg for kw in call.keywords]
    if None in keys or len(keys) != len(set(keys)):
        raise ValueError("Invalid keyword arguments")
    bound = inspect.signature(method).bind(
        *[_literal(arg) for arg in call.args],
        **{kw.arg: _literal(kw.value) for kw in call.keywords})
    bound.apply_defaults()
    params = bound.arguments
    for k, v in params.items():
        if k in ("keys", "hold_keys", "press_keys"):
            valid = (type(v) is list and len(v) <= (1 if k == "press_keys" else 6)
                     and (bool(v) or k == "hold_keys")
                     and all(type(key) is str and key in pyautogui.KEYBOARD_KEYS
                             and re.fullmatch(r"[a-zA-Z0-9_ +.,/;=\[\]~-]{1,24}", key) for key in v))
        elif k == "text" and name == "save_to_knowledge":
            valid = (type(v) is list and 1 <= len(v) <= 32
                     and all(type(x) is str and x.strip() for x in v) and sum(map(len, v)) <= 4000)
        elif k in ("button", "button_type"):
            valid = v in ("left", "right", "middle")
        elif k in ("shift", "enter", "overwrite"):
            valid = type(v) is bool
        elif k == "num_clicks":
            valid = type(v) is int and 1 <= v <= 3
        elif k == "clicks":
            valid = type(v) is int and 1 <= abs(v) <= 20
        elif k == "time":
            valid = type(v) in (float, int) and 0 <= v <= 10
        elif k == "element_description" and name == "type":
            valid = v is None  # #41 requires a separate, verified click first.
        elif k in ("element_description", "starting_description", "ending_description",
                   "starting_phrase", "ending_phrase", "text"):
            valid = type(v) is str and 0 < len(v) <= 4000 and bool(v.strip()) and "\x00" not in v
        else:
            valid = False
        if not valid:
            raise ValueError("Invalid action parameter: " + k)
    if name == "type" and (params["enter"] or params["overwrite"] or
                           any(ord(c) < 32 or ord(c) == 127 for c in params["text"])):
        raise ValueError("Separate focus, typing and submission")
    return method, bound


def _action_block(plan):
    if not isinstance(plan, str) or len(plan) > 32000 or plan.count("```") != 2:
        raise ValueError("Expected one fenced action")
    match = re.search(r"```(?:python|py)?\s*(.*?)```\s*\Z", plan, re.S)
    if not match:
        raise ValueError("Invalid action block")
    return match.group(1).strip()


def _stoppable_model(model, stop):
    """Check cancellation even between retries inside the pinned LLM helpers."""
    from types import SimpleNamespace

    def respond(**kwargs):
        if stop.is_set():
            raise TaskStopped()
        response = model.get_response(**kwargs)
        if stop.is_set():
            raise TaskStopped()
        return response if isinstance(response, str) else ""

    return SimpleNamespace(get_response=respond, messages=model.messages, engine=model.engine)


def _guard_worker(worker, stop):
    """Bind only this reset's Worker to a local validation/dispatch boundary."""
    from types import FunctionType, MethodType
    from gui_agents.s3.utils.common_utils import call_llm_formatted

    # 0.3.2 calls create_pyautogui_code from both the validation cache and
    # final conversion. Keep its prompt, reflection and history implementation,
    # but supply private globals to that trusted method. Never compile model text.
    original = type(worker).generate_next_action
    required = {"call_llm_formatted", "parse_code_from_string", "create_pyautogui_code"}
    if not required.issubset(original.__code__.co_names):
        raise RuntimeError("Unsupported S3 worker bindings")
    aci = worker.grounding_agent

    def check(plan):
        if stop.is_set():
            raise TaskStopped()
        try:
            _checked_action(aci, _action_block(plan))
            return True, ""
        except (ValueError, SyntaxError, TypeError, RecursionError):
            return False, ("Return one fenced agent action with valid literal arguments. "
                           "Use separate click, type(None, text) and submit steps.")

    def formatted(generator, format_checkers, **kwargs):
        # Discard the legacy execution-based checkers, even after reset().
        if stop.is_set():
            raise TaskStopped()
        plan = call_llm_formatted(_stoppable_model(generator, stop), [check], **kwargs)
        # The pinned helper returns the last invalid answer after three tries.
        return plan if check(plan)[0] else "```python\nagent.wait(1.333)\n```"

    namespace = dict(original.__globals__, call_llm_formatted=formatted,
                     parse_code_from_string=_action_block,
                     create_pyautogui_code=lambda agent, code, obs: code)
    generate = FunctionType(original.__code__, namespace, original.__name__,
                            original.__defaults__, original.__closure__)

    def guarded(self, instruction, obs):
        if stop.is_set():
            raise TaskStopped()
        info, actions = generate(self, instruction, obs)
        if stop.is_set():
            raise TaskStopped()
        code = _action_block(info["plan"])
        if actions != [code] or info.get("plan_code") != code:
            raise ValueError("S3 action mismatch")
        method, bound = _checked_action(aci, code)
        if stop.is_set():
            raise TaskStopped()
        try:
            action = method(*bound.args, **bound.kwargs)
        except (ValueError, IndexError, AssertionError):
            action = _WAIT
        if stop.is_set():
            raise TaskStopped()
        if action == "WAIT" or not isinstance(action, str) or not action.strip():
            action = _WAIT
        info["exec_code"] = action
        return info, [action]

    worker.generate_next_action = MethodType(guarded, worker)


def _ground_point(response, gemini, width, height):
    """Do not guess a point from prose, a rectangle, or a malformed response."""
    if not isinstance(response, str) or len(response) > 512:
        raise ValueError("Invalid coordinate response")
    def unique(pairs):
        if len(dict(pairs)) != len(pairs):
            raise ValueError("Repeated coordinate")
        return dict(pairs)

    raw = response.strip()
    fence = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", raw, re.S)
    if fence:
        raw = fence.group(1)
    if not gemini and re.fullmatch(r"\(?\s*\d+\s*[, ]\s*\d+\s*\)?", raw):
        if raw.startswith("(") != raw.endswith(")"):
            raise ValueError("Incomplete point")
        raw = "[" + ",".join(re.findall(r"\d+", raw)) + "]"
    data = json.loads(raw, object_pairs_hook=unique)
    if type(data) is dict and set(data) == {"x", "y"}:
        x, y = data["x"], data["y"]
    elif type(data) is list and len(data) == 2:
        x, y = reversed(data) if gemini else data
    else:
        raise ValueError("Expected one point")
    if type(x) is not int or type(y) is not int:
        raise ValueError("Expected integer coordinates")
    if gemini:
        if not (0 <= x <= 1000 and 0 <= y <= 1000):
            raise ValueError("Outside normalized screen")
        x, y = min(width-1, round(x*width/1000)), min(height-1, round(y*height/1000))
    if not (0 <= x < width and 0 <= y < height):
        raise ValueError("Outside screenshot")
    return [x, y]


def _guard_grounding(aci, stop, screen):
    from gui_agents.s3.utils.common_utils import call_llm_safe

    def coords(ref_expr, obs):
        if stop.is_set():
            raise TaskStopped()
        model = aci.grounding_model
        model.reset()
        params = aci.engine_params_for_grounding
        gemini = ROUTE == "gemini" or "gemini" in str(params.get("model", "")).lower()
        prompt = (f"Locate UI element: {ref_expr}\n"
                  'Return ONLY JSON {"x": <integer 0..1000>, "y": <integer 0..1000>} '
                  "from top-left to bottom-right." if gemini else
                  f"Query:{ref_expr}\nOutput only one point (x, y) in screenshot pixels.")
        model.add_message(text_content=prompt, image_content=obs["screenshot"], put_text_last=True)
        response = call_llm_safe(_stoppable_model(model, stop))
        if stop.is_set():
            raise TaskStopped()
        return _ground_point(response, gemini, params["grounding_width"], params["grounding_height"])
    aci.generate_coords = coords

    import screen_redactor
    ocr_cache = screen_redactor.OcrHashCache(max_entries=4)

    def text_coords(phrase, obs, alignment=""):
        # The pinned OCR selector otherwise defaults to word zero on missing IDs.
        if stop.is_set():
            raise TaskStopped()
        table, words = ocr_cache.get_or_compute(obs["screenshot"], aci.get_ocr_elements)
        if not words:
            raise ValueError("No visible words")
        model = aci.text_span_agent
        model.add_system_prompt("Locate the phrase in the image. Return only its decimal word ID "
                                "from the table, or NONE if uncertain.")
        model.reset()
        which = {"start": "first", "end": "last"}.get(alignment, "matching")
        model.add_message(f"Select the {which} word of this phrase: {phrase}\n{table}", role="user")
        model.add_message("Screenshot:", image_content=obs["screenshot"], role="user")
        answer = call_llm_safe(_stoppable_model(model, stop)).strip()
        if not re.fullmatch(r"[0-9]{1,8}", answer) or int(answer) >= len(words):
            raise ValueError("Invalid OCR word ID")
        word = words[int(answer)]
        dx = {"start": 0, "end": word["width"]}.get(alignment, word["width"] // 2)
        x, y = word["left"] + dx, word["top"] + word["height"] // 2
        if not (0 <= x < screen.scaled_w and 0 <= y < screen.scaled_h):
            raise ValueError("Outside OCR image")
        return [x, y]

    return text_coords

class ComputerAgent:
    """Agent S3 ko ek dafa banata hai aur tasks chalata hai."""

    def __init__(self) -> None:
        if not API_URL or not API_KEY:
            raise RuntimeError("JASMINE_COMPUTER_API_URL / JASMINE_COMPUTER_API_KEY set nahi hain.")

        _configure_tesseract()

        from gui_agents.s3.agents.agent_s import AgentS3
        from gui_agents.s3.agents.grounding import OSWorldACI

        # Quota/auth wali ghaltiyon par 60 second ka bekaar retry band karo.
        _install_billing_fastfail()
        # Stop par chalti hui cloud call kaati ja sake — engines banne se PEHLE.
        _install_abortable_clients()

        self.screen_w, self.screen_h = pyautogui.size()
        self.scaled_w, self.scaled_h = _scaled_size(self.screen_w, self.screen_h, SCREENSHOT_MAX_DIM)
        self.platform = platform.system().lower()

        # Dono model ek hi OpenAI-compatible darwaze se — lab ka `open_router`
        # engine yehi karta hai (base_url + api_key, aur kuch nahi).
        planner = {
            "engine_type": "open_router",
            "model": PLANNER_MODEL,
            "base_url": API_URL,
            "api_key": API_KEY,
            "temperature": None,
        }
        grounding = {
            "engine_type": "open_router",
            "model": GROUNDING_MODEL,
            "base_url": API_URL,
            "api_key": API_KEY,
            # Wohi naap jo `obs["screenshot"]` ka hai (dekho _loop) — is se
            # OSWorldACI.resize_coordinates ka hisaab
            # `coord * screen / screenshot` ban jata hai, jo har resolution aur
            # har aspect ratio par theek hai. 1080p par dono 1920x1080 hi nikalte
            # hain, yani wahan behaviour bilkul pehle jaisa.
            "grounding_width": GROUNDING_W or self.scaled_w,
            "grounding_height": GROUNDING_H or self.scaled_h,
        }

        # env=None: code agent (arbitrary Python/Bash) JAAN BUJH KAR band hai.
        # Terminal ka kaam Hermes ke paas pehle se hai; yahan sirf GUI.
        self.grounding_agent = OSWorldACI(
            env=None,
            platform=self.platform,
            engine_params_for_generation=planner,
            engine_params_for_grounding=grounding,
            width=self.screen_w,
            height=self.screen_h,
        )
        self.agent = AgentS3(
            planner,
            self.grounding_agent,
            platform=self.platform,
            max_trajectory_length=MAX_TRAJECTORY,
            enable_reflection=True,
        )

        # Always protect the initial worker as well as each task reset.
        self._bind_actions(threading.Event())
        log.info(
            "Agent tayyar: screen %dx%d, planner=%s, grounding=%s",
            self.screen_w, self.screen_h, PLANNER_MODEL, GROUNDING_MODEL,
        )

    # ── OCR wale coords ka naap durust karo ─────────────────────────────────
    #
    # `highlight_text_span` (text select karna) baaqi actions se alag chalta
    # hai: wo grounding model se nahi, Tesseract se poochta hai ke lafz kahan
    # hai. Aur us ke jawab par upstream `resize_coordinates` lagana BHOOL gaya
    # hai (gui_agents/s3/agents/grounding.py — baaqi 13 actions par lagta hai,
    # isi ek par nahi). Nateeja: OCR tasveer ke pixel deta hai aur wo seedhe
    # screen ke pixel maan kar mouse chala diya jata hai.
    #
    # 1080p par ye ghalti chhupi rehti hai kyunki tasveer aur screen ka naap
    # barabar hota hai. Jahan screenshot chhota hota hai (2K, 4K) wahan text
    # ki selection ghalat jagah lag jati hai.
    #
    # Yahan sirf wohi chhoot gaya step lagaya ja raha hai — koi naya hisaab
    # nahi. Naap barabar ho (1080p) to haath bhi nahi lagta.
    def _bind_actions(self, stop):
        _guard_worker(self.agent.executor, stop)
        self._raw_text_coords = _guard_grounding(self.grounding_agent, stop, self)
        self._patch_text_coords()

    def _patch_text_coords(self) -> None:
        aci = self.grounding_agent
        inner = getattr(self, "_raw_text_coords", aci.generate_text_coords)
        if (self.scaled_w, self.scaled_h) == (self.screen_w, self.screen_h):
            aci.generate_text_coords = inner
            return
        sx = self.screen_w / self.scaled_w
        sy = self.screen_h / self.scaled_h

        def to_screen(phrase: str, obs: Dict[str, Any], alignment: str = "") -> List[int]:
            x, y = inner(phrase, obs, alignment=alignment)
            return [round(x * sx), round(y * sy)]

        aci.generate_text_coords = to_screen
        log.info("OCR coords ka naap durust: x*%.4f, y*%.4f", sx, sy)

    def _refresh_screen_geometry(self) -> None:
        cur_w, cur_h = pyautogui.size()
        if (cur_w, cur_h) == (self.screen_w, self.screen_h):
            return
        self.screen_w, self.screen_h = cur_w, cur_h
        self.scaled_w, self.scaled_h = _scaled_size(cur_w, cur_h, SCREENSHOT_MAX_DIM)
        self.grounding_agent.width = cur_w
        self.grounding_agent.height = cur_h
        # 0.3.2 reads this dictionary, not the optional instance attributes.
        dims = self.grounding_agent.engine_params_for_grounding
        dims["grounding_width"] = GROUNDING_W or self.scaled_w
        dims["grounding_height"] = GROUNDING_H or self.scaled_h
        if hasattr(self.grounding_agent, "grounding_width") and not GROUNDING_W:
            self.grounding_agent.grounding_width = self.scaled_w
        if hasattr(self.grounding_agent, "grounding_height") and not GROUNDING_H:
            self.grounding_agent.grounding_height = self.scaled_h
        self._patch_text_coords()

    # ── ek task ─────────────────────────────────────────────────────────────
    def run(self, t: Task) -> Dict[str, Any]:
        if not isinstance(t.text, str) or not t.text.strip() or target_guard.guide_only(t.text):
            return {"id": t.id, "status": "unverified", "summary": "No action authorized.", "steps": 0}
        self._refresh_screen_geometry()
        # fast = reflection band (har step par ek LLM call kam, ~30% tez).
        self.agent.enable_reflection = not t.fast
        self.agent.reset()
        self.grounding_agent.notes.clear()
        self._bind_actions(t.stop)

        started = time.time()
        steps_done = 0
        last_sections: Dict[str, str] = {}
        status = "max_steps"
        error: Optional[str] = None
        error_kind: Optional[str] = None
        try:
            # Pehle khabar, phir cursor — HUD usi lamhe "Working" par aa jaye.
            if t.stop.is_set():
                raise TaskStopped()
            emit.send("task_started", id=t.id, max_steps=t.max_steps)
            # The click-through HUD owns the agent marker. Leave the user's
            # system-wide cursor scheme untouched, including on abrupt exit.
            status = self._loop(t)
        except TaskStopped:
            status = "stopped"
        except (UserInterrupted, target_guard.TargetLost):
            status = "interrupted"
        except pyautogui.FailSafeException:
            status = "stopped"
            error = "failsafe: mouse top-left corner"
        except Exception as err:  # noqa: BLE001
            status = "error"
            # Rukawat (quota, sign-in, user ki apni key) aam si baat hai — usay
            # raw stack trace ki tarah nahi, seedhi baat ki tarah dikhao.
            error_kind, friendly = _explain_error(err)
            error = _scrub_key(friendly or f"{type(err).__name__}: {err}")
            log.error("Task crash: %s", _scrub_key(str(err)))
        finally:
            steps_done = self.agent.executor.turn_count
            if self.agent.executor.worker_history:
                last_sections = _plan_sections(self.agent.executor.worker_history[-1])

        if t.stop.is_set():
            status = "stopped"
        summary = self._summary(status, steps_done, last_sections if status == "done" else {}, error)
        summary += f" Verified actions: {t.verified}/{t.attempted}."
        if status != "done":
            summary += " Task incomplete. Check the last action before retrying."
        return {
            "id": t.id,
            "status": status,
            "steps": steps_done,
            "seconds": round(time.time() - started, 1),
            "summary": summary,
            "notes": list(self.grounding_agent.notes or []) if status == "done" else [],
            "verified": t.verified, "attempted": t.attempted,
            "error": error,
            # Custom API par user ki key/account ki wajah — app is se card kholti hai.
            "error_kind": error_kind,
        }

    def _loop(self, t: Task) -> str:
        obs: Dict[str, Any] = {}
        agent_mouse: Optional[tuple[int, int]] = None
        origin = None
        # Retain this step's before/after pair only in memory. A brief
        # highlight or ripple that disappeared is not persistent evidence.
        pending = None
        observed = None
        pending_step = 0

        def acknowledge(current):
            nonlocal pending, observed
            if not (target_guard.evidence(pending, current)
                    and target_guard.persistent_change(pending, observed, current)):
                return False
            if t.input_guard is None or not t.input_guard.armed:
                raise UserInterrupted()
            if (_check_foreground_safe_for_capture() != origin or
                    math.dist(pointer, tuple(pyautogui.position())) > USER_MOUSE_MOVE_PX):
                raise UserInterrupted()
            if t.stop.is_set():
                raise TaskStopped()
            t.verified += 1
            pending = None
            observed = None
            emit.send("action_verified", id=t.id, verified=t.verified, step=pending_step)
            if t.stop.is_set():
                raise TaskStopped()
            return True

        row_proof = target_guard.RowProof(t.text)

        for step in range(1, t.max_steps + 1):
            if t.stop.is_set():
                raise TaskStopped()
            # User ne mouse hilaya? (pichle action ke baad se)
            if agent_mouse is not None:
                x, y = pyautogui.position()
                if math.hypot(x - agent_mouse[0], y - agent_mouse[1]) > USER_MOUSE_MOVE_PX:
                    raise UserInterrupted()

            target_window = _check_foreground_safe_for_capture()
            if not target_window:
                raise UserInterrupted()
            if origin is None:
                origin = target_window
                target_guard.check_selection(origin, t.text)
            elif target_window != origin:
                raise UserInterrupted()
            pointer = tuple(pyautogui.position())
            shot = pyautogui.screenshot().resize((self.scaled_w, self.scaled_h), Image.LANCZOS)
            if pending is not None and not (target_guard.evidence(pending, shot)
                                            and target_guard.persistent_change(pending, observed, shot)):
                return "unverified"
            buf = io.BytesIO()
            model_shot = shot
            try:
                import screen_redactor
                model_shot, _redacted = screen_redactor.redact_screenshot(shot, (self.screen_w, self.screen_h))
            except Exception:
                model_shot = shot
            model_shot.save(buf, format="PNG")
            obs["screenshot"] = buf.getvalue()

            if t.stop.is_set():
                raise TaskStopped()
            if _check_foreground_safe_for_capture() != origin:
                raise UserInterrupted()
            instruction = t.text + (
                "\nOne visible action at a time. Keep the same window and file selection. "
                "Separate clicking, typing and submitting. Under (Previous action verification) "
                "start with VERIFIED: followed by the visible result only if the last action succeeded. "
                "Describe the evidence in (Screenshot Analysis). Otherwise stop with FAIL. "
                "Never report DONE while anything remains."
            )
            if re.search(r"\b(?:read|report|padh\w*|pdf)\b|रिपोर्ट|पढ़|पढ़|दस्तावेज|ऊपर से नीचे", t.text, re.I):
                instruction += (
                    "\nFor full reading start at the top. Read each visible section in order. "
                    "Scroll a single notch per action, inspect each frame and match overlapping lines. "
                    "Never jump to the end. If coverage is incomplete report the last line reached."
                )
            info, code = self.agent.predict(instruction=instruction, observation=obs)
            # A response can arrive seconds after observation. Never act on a stale target.
            if t.stop.is_set():
                raise TaskStopped()
            current_window = _check_foreground_safe_for_capture()
            if target_window != current_window or math.dist(pointer, tuple(pyautogui.position())) > USER_MOUSE_MOVE_PX:
                raise UserInterrupted()
            if not isinstance(code, list) or len(code) != 1 or not isinstance(code[0], str):
                return "unverified"
            action = code[0]
            sections = _plan_sections(info.get("plan", ""))
            t.steps = step
            emit.send(
                "step",
                id=t.id,
                step=step,
                max_steps=t.max_steps,
                thought=_clip(sections.get("next action", ""), 200),
                action=_clip(info.get("plan_code", "") or action, 160),
            )

            marker = action.strip().upper()
            try:
                row_proof.verify(origin, final=marker == "DONE")
            except target_guard.TargetLost:
                return "unverified"
            if t.stop.is_set():
                raise TaskStopped()
            if pending is not None and (marker == "FAIL" or not target_guard.confirmed(sections)):
                return "unverified"
            if marker == "DONE":
                if (pending is None or t.verified + 1 != t.attempted):
                    return "unverified"
                last = pyautogui.screenshot().resize(shot.size, Image.LANCZOS)
                if t.stop.is_set():
                    raise TaskStopped()
                if _check_foreground_safe_for_capture() != origin or target_guard.evidence(shot, last):
                    return "unverified"
                try:
                    row_proof.verify(origin, final=True)
                except target_guard.TargetLost:
                    return "unverified"
                if t.stop.is_set():
                    raise TaskStopped()
                if _check_foreground_safe_for_capture() != origin:
                    return "unverified"
                if not acknowledge(last):
                    return "unverified"
                return "done"
            if marker == "FAIL":
                return "failed"

            # Cloud call ke dauran stop aaya ho to yahan pakra jata hai —
            # action boundary par. An OS call already in progress cannot be recalled.
            if t.stop.is_set():
                raise TaskStopped()

            if not action.strip():
                return "unverified"
            fresh = None
            if re.search(r"\b(?:pyautogui|pyperclip)\s*\.", action):
                from PIL import ImageChops
                fresh = pyautogui.screenshot().resize(shot.size, Image.LANCZOS)
                diff = ImageChops.difference(shot.convert("RGB"), fresh.convert("RGB"))
                red, green, blue = diff.split()
                mask = ImageChops.lighter(ImageChops.lighter(red, green), blue).point(lambda v: 255 if v > 32 else 0)
                # Check small regions too. A moved button may occupy very little of a large display.
                if mask.histogram()[255] > mask.width * mask.height * 0.035:
                    raise UserInterrupted()
                if mask.resize((max(1, mask.width // 48), max(1, mask.height // 48)), Image.Resampling.BOX).getextrema()[1] > 90:
                    raise UserInterrupted()
                if math.dist(pointer, tuple(pyautogui.position())) > USER_MOUSE_MOVE_PX:
                    raise UserInterrupted()
                if pending is not None and not target_guard.evidence(pending, fresh):
                    return "unverified"
            if t.stop.is_set():
                raise TaskStopped()
            def report_click(x, y):
                if t.overlay and not t.stop.is_set():
                    emit.send("cursor_click", id=t.id, step=step, x=x, y=y, at=int(time.time()*1000))

            def report_move(x, y):
                if t.overlay and not t.stop.is_set():
                    emit.send("cursor_move", id=t.id, step=step, x=x, y=y, at=int(time.time()*1000))

            def before_input():
                if pending is not None and (fresh is None or not acknowledge(fresh)):
                    raise UserInterrupted()

            if t.input_guard is None or not t.input_guard.armed:
                raise UserInterrupted()
            acted = _exec_safe_action(action, _interruptible_sleep(t.stop, t.input_guard), target_window, row_proof,
                                      report_click, report_move, before_input,
                                      release_failed=t.release_failed, release_button=t.release_button)
            if acted:
                t.attempted += 1
            agent_mouse = tuple(pyautogui.position())
            if t.stop.wait(POST_ACTION_WAIT_S):
                raise TaskStopped()
            if _check_foreground_safe_for_capture() != origin or math.dist(agent_mouse, tuple(pyautogui.position())) > USER_MOUSE_MOVE_PX:
                raise UserInterrupted()
            if acted:
                after = pyautogui.screenshot().resize(shot.size, Image.LANCZOS)
                if t.stop.is_set():
                    raise TaskStopped()
                if _check_foreground_safe_for_capture() != origin:
                    raise UserInterrupted()
                if not target_guard.evidence(shot, after):
                    return "unverified"
                try:
                    row_proof.verify(origin)
                except target_guard.TargetLost:
                    return "unverified"
                if t.stop.is_set():
                    raise TaskStopped()
                pending, observed, pending_step = shot, after, step

        return "max_steps"

    @staticmethod
    def _summary(status: str, steps: int, sections: Dict[str, str], error: Optional[str]) -> str:
        head = {
            "unverified": "No reliable confirmation from the screen.",
            "done": f"Task completed in {steps} steps.",
            "failed": f"Agent gave up after {steps} steps — it judged the task impossible from the screen.",
            "stopped": f"Task stopped by request after {steps} steps.",
            "interrupted": f"Task paused after {steps} steps. Check the pointer, window and exact item. For a row, specify its unique visible name in quotes.",
            "max_steps": f"Step limit reached after {steps} steps; the task may be incomplete.",
            "error": f"Task aborted after {steps} steps: {(error or 'unknown error').rstrip('.')}.",
        }.get(status, status)
        verification = _clip(sections.get("previous action verification", ""), 300)
        screen = _clip(sections.get("screenshot analysis", ""), 400)
        parts = [head]
        if verification:
            parts.append(f"Last check: {verification}")
        if screen:
            parts.append(f"Final screen: {screen}")
        return " ".join(parts)


# ── Main loop ────────────────────────────────────────────────────────────────
def _pointer_target(request):
    # Only absolute physical primary-screen pixels. Never rescale, clamp or
    # pick the first matching window. The user chooses the foreground app.
    import win32gui
    title, x, y = (request.get(k) for k in ("title", "x", "y"))
    metrics = ctypes.windll.user32.GetSystemMetrics
    if (not isinstance(title, str) or not title.strip() or len(title) > 150
            or type(x) is not int or type(y) is not int or metrics(80) != 1
            or not (0 < x < metrics(0)-1 and 0 < y < metrics(1)-1)
            or tuple(pyautogui.size()) != (metrics(0), metrics(1))):
        raise UserInterrupted()
    if any(ctypes.windll.user32.GetAsyncKeyState(k) & 0x8000 for k in (1,2,4,16,17,18,91,92)):
        raise UserInterrupted()
    target = _check_foreground_safe_for_capture()
    if not target or target[4] != title or not _fg_process_name(target[0]):
        raise UserInterrupted()
    matches = []
    def collect(hwnd, _):
        if win32gui.IsWindowVisible(hwnd) and win32gui.GetWindowText(hwnd) == title:
            matches.append(hwnd)
        return True
    win32gui.EnumWindows(collect, None)
    if matches != [target[0]]:
        raise UserInterrupted()
    target_guard.check_point(target[0], x, y)
    if _check_foreground_safe_for_capture() != target:
        raise UserInterrupted()
    return target


def _pointer_move(t, request, guard, *, validate=None):
    # Native confirmation is bound to one task. This path never asks the
    # planner for a fallback and cannot generate clicks or keyboard input.
    wait = _interruptible_sleep(t.stop)
    wait(0)
    target = _pointer_target(request)
    start = tuple(pyautogui.position())
    goal = (request["x"], request["y"])
    if start == goal:
        raise UserInterrupted()
    t.steps = 1
    emit.send("step", id=t.id, step=1, max_steps=1, thought="Move only · Esc to stop")
    wait(0.85)
    def check(seconds):
        wait(seconds)
        if validate is not None:
            validate()
            wait(0)
        if (not guard.armed or tuple(pyautogui.position()) != start
                or time.time()*1000 >= request["expires"]):
            raise UserInterrupted()
    if _pointer_target(request) != target:
        raise UserInterrupted()
    check(0)
    _exec_safe_action(f"pyautogui.moveTo({goal[0]}, {goal[1]})", check, target)
    wait(0)
    if not guard.armed or tuple(pyautogui.position()) != goal or _pointer_target(request) != target:
        raise UserInterrupted()
    emit.send("cursor_move", id=t.id, step=1, x=goal[0], y=goal[1], at=int(time.time()*1000))
    wait(0.75)
    if not guard.armed or tuple(pyautogui.position()) != goal or _pointer_target(request) != target:
        raise UserInterrupted()
    wait(0)
    emit.send("action_verified", id=t.id, step=1, verified=1)
    return dict(id=t.id, status="done", steps=1, verified=1, attempted=1, notes=[],
                summary="Pointer position verified. No click.", error=None)


def _confirmed_button_step(t, proof, guard, pump, on_click):
    """Local trusted adapter only. Never a planner or IPC command."""
    point = tuple(pyautogui.position())
    window = proof.claim(t, point)
    wait = _interruptible_sleep(t.stop)

    def boundary(seconds):
        wait(seconds)
        if not guard.armed or tuple(pyautogui.position()) != point:
            raise UserInterrupted()
        proof.recheck()
        wait(0)

    def returned(x, y):
        wait(0)
        if not guard.armed or (x, y) != point:
            raise UserInterrupted()
        on_click(x, y)

    boundary(0)
    if not _exec_safe_action("pyautogui.click()", boundary, window, on_click=returned):
        raise UserInterrupted()
    # Read the same control after its owning window processes notifications.
    # Never retry the input, even if the outcome is slow or ambiguous.
    def sample():
        wait(.015)
        if not guard.armed or tuple(pyautogui.position()) != point:
            raise UserInterrupted()
        pump()
        wait(0)
        if not guard.armed or tuple(pyautogui.position()) != point:
            raise UserInterrupted()
        proof.check_context()

    for _ in range(20):
        sample()
    verified = proof.verify(settle=sample)
    wait(0)
    if not guard.armed or tuple(pyautogui.position()) != point:
        raise UserInterrupted()
    return dict(id=t.id, status="done", attempted=1, verified=verified)


class Runner:
    """Resident sidecar: boot par load, task par task, stop par sirf task rukta hai."""

    def __init__(self) -> None:
        self._agent: Optional[ComputerAgent] = None
        self._lock = threading.Lock()
        # Agent banane ka apna alag taala. `_lock` is kaam ke liye theek nahi:
        # wo `_current` ke liye hai aur main thread (stdin) usay chhoota hai —
        # us par 150 second ka import baithane se poora protocol jam jata.
        self._agent_lock = threading.Lock()
        self._loaded = threading.Event()
        self._current: Optional[Task] = None
        # Stop ke baad bhi jis ka thread zinda ho (cloud call/action ke beech
        # tha). Agla task pehle is ke khatam hone ka intezaar karta hai —
        # mouse ek hai, do thread use nahi chala sakte.
        self._abandoned: Optional[Task] = None
        self._release_failed = threading.Event()
        self._screen = pyautogui.size()

    # ── agent ka load (boot par, background mein) ────────────────────────────

    def _get_agent(self) -> ComputerAgent:
        # Taala is liye ke boot ka load aur (kisi wajah se pehle aa gaya) task
        # ek saath DO agent na banayein. Doosra bas intezaar karta hai — aur usi
        # dauran uski dhadkan Electron ko chalti rehti hai.
        with self._agent_lock:
            if self._agent is None:
                self._agent = ComputerAgent()
            return self._agent

    def _load_agent(self) -> None:
        """Boot par: agent load karo, dhadkan bhejo, phir `ready`.

        MAIN THREAD par chalta hai, stdin parhne se PEHLE — ye tarteeb hi asal
        fix hai (dekho _stdin_lines). Khali machine par 4-8 s. Load fail ho to
        process exit 2: Electron ka supervisor backoff ke saath dobara uthata hai.
        """
        t0 = time.time()

        def heartbeat() -> None:
            while not self._loaded.wait(3.0):
                emit.send("loading", elapsed=round(time.time() - t0, 1), stage="loading agent")

        threading.Thread(target=heartbeat, name="load-hb", daemon=True).start()
        try:
            self._get_agent()
            # Jo modules agent ke actions BAAD mein lazily import karte hain,
            # abhi le aao — task ke dauran koi naya DLL load na ho.
            try:
                import pyperclip  # noqa: F401  (`type` action clipboard se likhta hai)
            except Exception:  # noqa: BLE001
                pass
        except Exception as err:  # noqa: BLE001
            self._loaded.set()
            log.error("Agent load fail: %s\n%s", err, traceback.format_exc())
            _, friendly_load_err = _explain_error(err)
            emit.send("load_error", message=_scrub_key(friendly_load_err or f"{type(err).__name__}: {err}"))
            os._exit(2)
        self._loaded.set()
        secs = round(time.time() - t0, 1)
        log.info("Agent %s s mein tayyar", secs)
        w, h = self._screen
        emit.send("ready", screen={"width": w, "height": h}, pid=os.getpid(),
                  planner=PLANNER_MODEL, grounding=GROUNDING_MODEL, seconds=secs)

    # ── commands ─────────────────────────────────────────────────────────────

    def handle(self, msg: Dict[str, Any]) -> None:
        cmd = msg.get("cmd")
        if cmd == "ping":
            emit.send("pong", busy=self._current is not None, loaded=self._loaded.is_set())
        elif cmd == "warm":
            # Purana command — ab load boot par khud hota hai. Sirf halat batao.
            emit.send("warm", state="ready" if self._agent is not None else "loading")
        elif cmd == "run":
            self._start(msg)
        elif cmd == "stop":
            self._stop_current(msg.get("id"))
        elif cmd == "shutdown":
            self._shutdown()
        else:
            emit.send("error", message=f"unknown cmd: {cmd}")

    def _emit_done(self, t: Task, result: Dict[str, Any]) -> None:
        if t.mark_done():
            if t.stop.is_set() and result.get("status") != "stopped":
                result.update(status="stopped", notes=[], summary="Task stopped. Check the last action.")
            if t.release_failed.is_set():
                result.update(status="stopped" if t.stop.is_set() else "error", releaseFailed=True,
                              notes=[], summary="Input release uncertain. Check keys/buttons and restart S3.")
            emit.send("task_done", **result)

    # ── stop: task rukta hai, process nahi ───────────────────────────────────

    def _stop_current(self, task_id: Optional[str]) -> None:
        with self._lock:
            t = self._current
            if t is None or (task_id and task_id != t.id):
                emit.send("error", message="no such task running", id=task_id)
                return
            if t.stop_started:
                return
            t.stop_started = True
            t.stop.set()
        emit.send("stopping", id=t.id)
        # 1. Chalti hui cloud call kaato — worker thread usi lamhe TaskStopped
        #    par nikalta hai (cloud ka jawab aane ka intezaar nahi).
        closed = _abort_llm_calls()
        # 2. Cursor abhi wapas — worker ka apna cleanup bhi karega (idempotent).
        try:
            restore_system_cursors()
        except Exception:  # noqa: BLE001
            pass
        log.info("Stop: task %s, %d cloud client band", t.id, closed)
        # 3. Worker ko thora waqt do; na ruke to task yahin khatam, thread peeche.
        threading.Thread(target=self._await_stop, args=(t,), name=f"stop-{t.id}", daemon=True).start()

    def _await_stop(self, t: Task) -> None:
        th = t.thread
        if th is not None:
            th.join(STOP_JOIN_S)
        if th is None or not th.is_alive():
            return  # worker ne khud task_done bhej diya
        # Thread abhi bhi kisi call ya action mein atka hai. User ko intezaar
        # nahi karwana: task ab "stopped" hai, thread ko peeche chhor do. Wo
        # jab bhi nikle, `_loop` ka stop-check usay koi action chalane nahi
        # dega, aur uska task_done (mark_done) yahan ke baad nahi jayega.
        with self._lock:
            t.abandoned = True
            if self._current is t:
                self._current = None
            self._abandoned = t
        log.warning("Stop: task %s ka thread %ss mein nahi ruka — peeche chhor diya", t.id, STOP_JOIN_S)
        self._emit_done(t, {
            "id": t.id, "status": "stopped", "steps": t.steps, "seconds": 0,
            "summary": f"Task stopped by request after {t.steps} steps.",
            "notes": [], "error": None,
        })

    # ── run ──────────────────────────────────────────────────────────────────

    def _start(self, msg: Dict[str, Any]) -> None:
        task_id = str(msg.get("id") or f"task-{int(time.time() * 1000)}")
        raw = msg.get("task")
        text = raw.strip() if isinstance(raw, str) else ""
        if target_guard.guide_only(text) or (msg.get("voice") and
                (msg.get("final") is not True or text != msg.get("transcript"))):
            emit.send("error", id=task_id, message="No authorized action for this turn.")
            return
        if not text:
            emit.send("error", id=task_id, message="task is empty")
            return
        t = Task(
            task_id, text,
            max_steps=max(1, min(int(msg.get("max_steps") or 50), 200)),
            overlay=bool(msg.get("overlay", True)),
            fast=bool(msg.get("fast", False)),
        )
        with self._lock:
            if self._current is not None:
                emit.send("error", id=task_id, message="busy", busy_with=self._current.id)
                return
            t.release_failed = self._release_failed
            t.release_button = _release_button
            self._current = t

        def work() -> None:
            # Aam soorat mein agent boot par load ho chuka hai aur ye thread
            # seedha run par jata hai. Do soorat mein intezaar hota hai — aur
            # dono mein har 3 s dhadkan jati hai taake Electron (aur HUD) ko
            # pata rahe ke zinda hain:
            #   - agent abhi load ho raha ho (task boot se pehle aa gaya)
            #   - pichhla task stop hua magar uska thread abhi mouse chhor raha ho
            waiting = threading.Event()
            stage = ["loading agent"]

            def heartbeat() -> None:
                t0 = time.time()
                while not waiting.wait(3.0):
                    emit.send("task_starting", id=t.id, elapsed=round(time.time() - t0, 1), stage=stage[0])

            threading.Thread(target=heartbeat, name=f"hb-{t.id}", daemon=True).start()
            try:
                prev = self._abandoned
                if prev is not None and prev.thread is not None and prev.thread.is_alive():
                    stage[0] = "waiting for previous task to release the mouse"
                    prev.thread.join(ABANDON_WAIT_S)
                    if prev.thread.is_alive():
                        raise RuntimeError("previous task is still releasing the mouse; try again in a moment")
                self._abandoned = None
                if self._release_failed.is_set():
                    raise RuntimeError("Input release uncertain. Check keys/buttons and restart S3.")
                local_move = "pointer" in msg
                if not local_move:
                    agent = self._get_agent()
                    _revive_llm_clients()
                waiting.set()
                # The HUD may be hidden. Always arm the local stop before the first observation.
                takeover = threading.Event()
                finished = threading.Event()

                def interrupt():
                    t.stop.set()
                    takeover.set()

                def observe():
                    takeover.wait()
                    if not finished.is_set():
                        self._stop_current(t.id)

                guard = EscGuard(interrupt, interrupt)
                try:
                    if local_move:
                        if not t.overlay:
                            raise UserInterrupted()
                        emit.send("task_started", id=t.id, max_steps=1)
                        # Manual focus selection, no computer input in this interval.
                        selection = EscGuard(interrupt)
                        try:
                            if not selection.arm():
                                raise UserInterrupted()
                            _interruptible_sleep(t.stop)(6)
                        finally:
                            selection.disarm()
                    if not guard.arm():
                        raise RuntimeError("Cannot monitor Esc and mouse takeover. No input sent.")
                    t.input_guard = guard
                    threading.Thread(target=observe, name="computer-stop", daemon=True).start()
                    result = _pointer_move(t, msg["pointer"], guard) if local_move else agent.run(t)
                except (TaskStopped, UserInterrupted, target_guard.TargetLost):
                    result = dict(id=t.id, status="interrupted", steps=t.steps, notes=[],
                                  summary="Pointer not verified. Check foreground, pixels and input.", error=None)
                finally:
                    finished.set()
                    guard.disarm()
                    takeover.set()
                if t.stop.is_set():
                    result.update(status="stopped", summary="Task stopped. Check the last action.", notes=[])
            except Exception as err:  # noqa: BLE001
                log.error("Agent init/run fail: %s\n%s", err, traceback.format_exc())
                result = {
                    "id": t.id, "status": "error", "steps": 0, "seconds": 0,
                    "summary": f"Computer agent could not start: {err}",
                    "notes": [], "error": str(err),
                }
            finally:
                waiting.set()
                with self._lock:
                    if self._current is t:
                        self._current = None
            self._emit_done(t, result)

        t.thread = threading.Thread(target=work, name=f"task-{t.id}", daemon=True)
        t.thread.start()

    # ── shutdown ─────────────────────────────────────────────────────────────

    def _shutdown(self) -> None:
        with self._lock:
            t = self._current
        if t is not None:
            t.stop.set()
        _abort_llm_calls()
        try:
            restore_system_cursors()
        except Exception:  # noqa: BLE001
            pass
        emit.send("bye")
        os._exit(0)

    # ── stdin: kabhi ReadFile mein park na ho ────────────────────────────────
    #
    # 13 Sept ko py-spy se pakri hui asal jar. Windows par agar koi thread stdin
    # pipe par `ReadFile` mein para ho aur usi waqt koi DOOSRA thread numpy ki
    # OpenBLAS DLL load kare (import numpy → _multiarray_umath), to wo load ek
    # CRT lock par hamesha ke liye atak jata hai. Process ka exit bhi ruk jata
    # hai. Ye tab hi khulta tha jab stdin par koi line aati (lock ek lamhe ko
    # chhootta) — isi liye app mein agent 26-500 s mein load hota tha aur "stop
    # kar ke dobara lagao" se kabhi kabhi chal parta tha: har command ek dhakka.
    #
    # Do tehain:
    #   1. Agent ka load MAIN thread par, stdin parhne se PEHLE (serve dekho).
    #   2. stdin ko PeekNamedPipe se dekh kar parho — data ho to hi os.read.
    #      Koi thread kabhi ReadFile mein park nahi hota, to task ke dauran
    #      lazy import hone wala koi bhi DLL bhi mehfooz hai.
    # Tajurba: probe mein ReadFile-park + thread load = hang (5/5), polling =
    # 5.8 s mein load. Console (pipe nahi) par purana raasta hi chalta hai.

    @staticmethod
    def _stdin_lines(poll_s: float = 0.05):
        if platform.system() != "Windows":
            yield from sys.stdin
            return
        try:
            import msvcrt
            from ctypes import wintypes

            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            handle = wintypes.HANDLE(msvcrt.get_osfhandle(0))
            if k32.GetFileType(handle) != 3:  # FILE_TYPE_PIPE — console/file par purana raasta
                yield from sys.stdin
                return
        except Exception:  # noqa: BLE001
            yield from sys.stdin
            return

        avail = wintypes.DWORD(0)
        pending = b""
        while True:
            if not k32.PeekNamedPipe(handle, None, 0, None, ctypes.byref(avail), None):
                break  # pipe toot gayi = Electron chala gaya
            if avail.value == 0:
                time.sleep(poll_s)
                continue
            try:
                chunk = os.read(0, min(avail.value, 65536))
            except OSError:
                break
            if not chunk:
                break
            pending += chunk
            while b"\n" in pending:
                line, pending = pending.split(b"\n", 1)
                yield line.decode("utf-8", "replace")
        if pending.strip():
            yield pending.decode("utf-8", "replace")

    def serve(self) -> None:
        w, h = self._screen
        emit.send("booting", screen={"width": w, "height": h}, pid=os.getpid(),
                  planner=PLANNER_MODEL, grounding=GROUNDING_MODEL)
        # Pehle load, phir stdin — is tarteeb ki wajah upar (_stdin_lines).
        # Load ke dauran aaye commands pipe mein intezaar karte hain; Electron
        # waise bhi `ready` se pehle `run` nahi bhejta.
        self._load_agent()
        for raw in self._stdin_lines():
            raw = raw.strip()
            if not raw:
                continue
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                emit.send("error", message="invalid json")
                continue
            try:
                self.handle(msg)
            except Exception as err:  # noqa: BLE001
                log.error("handle fail: %s\n%s", err, traceback.format_exc())
                emit.send("error", message=str(err))
        # stdin band = Electron chala gaya. Kuch bhi peeche na rahe.
        self._shutdown()


if __name__ == "__main__":
    Runner().serve()
