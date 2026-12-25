"""Agent ke dimagh ki jagah Pipecat ki pipeline mein.

    … sunna ──> user aggregator ──> [ClaudeAgentLLMService] ──> awaaz ──> speaker

Pipecat ke baqi dimagh (Anthropic, Gemini…) har jumle par ek request bhejte hain
aur jawab ke saath khatam ho jate hain. Ye dimagh (agent.py ka AgentBrain) poori
baat-cheet mein zinda rehta hai aur beech mein kaam bhi karta hai — is liye
yahan sirf teen kaam hain:

  1. User ka mukammal jumla dimagh ko dena — har jumla, ek hi dafa, tarteeb se
     (neeche "User ki baat dimagh tak"). Shor ne jawab kaata ho to dobara.
  2. Dimagh ke lafz awaaz tak pohnchana (wohi frames jo har Pipecat dimagh
     bhejta hai — captions aur awaaz ka baqi nizaam jaisa tha waisa chalta hai).
  3. User bol pare to dimagh ko batana, aur "ruk jao" par kaam rokna. Screen ke
     kaam ke beech user ka har jumla kaam ko wahin rokta hai aur foran usi
     dimagh ko jata hai (koi doosra agent jawab nahi deta).
  4. Baat-cheet ka ehsaas (floor.py): har jumle ke saath "moment" ka note,
     dimagh ke "chup" (`<quiet:…>`) ki khabar app ko, aur khamoshi mein Jasmine
     ka apna moqa — har second ek nazar (`_watch_floor`).
"""

from __future__ import annotations

import asyncio
import re
import time
from collections import deque
from typing import Any

from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    CancelFrame,
    EndFrame,
    Frame,
    InterruptionFrame,
    LLMContextFrame,
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    StartFrame,
    UserStartedSpeakingFrame,
    UserStoppedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection
from pipecat.services.llm_service import LLMService
from pipecat.services.settings import LLMSettings

from jasmine_voice import win_tools
from jasmine_voice.agent import JOBS_RUNNING, STOPPED_MID, TOOL_CUT_IN, AgentBrain, AgentConfig
from jasmine_voice.bridge import AppChannel, ToolBridge, guide_cue
from jasmine_voice.config import is_opening_cue
from jasmine_voice.floor import Floor, ProsodyTracker, Signals, read_signals
from jasmine_voice.screen import ScreenTools
from jasmine_voice.speaker_id import get_speaker_id
from jasmine_voice.turns import EMPTY_TURN_CUE

# ── User ki baat dimagh tak ─────────────────────────────────────────────────
#
# Asal log (21 Oct 2026, ek 12 minute ki baat-cheet): teen dafa user ka jumla
# app ki screen par likha gaya magar dimagh (Claude) tak pohncha hi nahi — Claude
# ki notebook mein us ka nishan tak nahi. Har dafa foran baad ek nayi baari shuru
# hui thi: jumle ka doosra tukra (Google ne ek jumla do hisson mein likha), ya
# Google ka bhatka kaccha likha. Nayi baari par Pipecat dimagh wale hisse ka chalta
# kaam aur us ki qatar mita deta hai (InterruptionFrame) — aur jumla pehle hi
# "dekha hua" gina ja chuka tha. Ab:
#   - jumle pipeline.py ke usi context se uthaye jate hain (`watch_context`),
#     bina kisi `await` ke — Pipecat ka mitana beech mein nahi aa sakta;
#   - dimagh ko dene ka kaam alag task mein (`_drain`), jise wo nahi kaat-ta;
#   - user phir bolne lage to jumla ruk jata hai aur us baari ke lafz saath jur
#     kar EK jumla jata hai (dimagh adhoori baat par jawab shuru nahi karta).
#
# Shor wali baari (khansi, kursi — VAD ne awaaz suni, Google ne koi lafz nahi
# likha) Jasmine ka jawab kaat deti thi aur phir koi use dobara nahi chalata tha
# (asal log: pehla "Hello" ka jawab kata, Jasmine tab tak chup jab tak user ne phir
# nahi poochha). Pipecat aisi baari ka nishan deta hai (turns.EMPTY_TURN_CUE);
# jawab user tak nahi pohncha tha to dimagh wohi jawab dobara deta hai.

# User bol raha ho to ruka hua jumla zyada se zyada itni der rukta hai.
HOLD_MAX_SECS = 10.0
# Baari khatam hone ke baad us ka apna jumla context mein aane ka waqt.
TURN_SETTLE_SECS = 0.05
# Naya jumla bhejne se pehle halka sa intezar: Google ka aakhri tukra (`sirf likhai`) ya
# beech ke pause ke baad agla hissa 100-350 ms mein aaye to dono ek saath jayein.
DISPATCH_SETTLE_SECS = 0.50
# Itni der (s) tak Jasmine saaf bol chuki ho to 0-huroof shor par poori baat shuru se na dohrao.
BOT_ECHO_HEARD_SECS = 0.90
# Kati hui baari: dimagh ka "ruk" (interrupt) natije tak itni der.
SETTLE_WAIT_SECS = 1.5
# Ek jumle ka jawab shor ki wajah se itni dafa dobara.
MAX_RETRIES = 3
# Raasta khulne ke ishare (user ki baat nahi) kabhi kisi jumle ke saath nahi jurte:
# config.is_opening_cue (salaam, wapsi, aur saanjhe waqt ke ishare — life.py).

# Poora jumla sirf "ruk jao" ho (aage peeche chand narm lafz chal sakte hain) to
# kaam foran rukta hai. Lambi baat jis mein "stop" aa jaye ("stop sign ki
# tasveer dhoondo") rokne ka hukm nahi — wo model ko jati hai aur wohi samajhta hai.
_FILLER_HINT_WORDS = frozenset({
    "ok", "okay", "haan", "han", "ji", "theek", "thik", "hai", "hain", "ho", "na", "nahi",
    "abhi", "dekho", "dekh", "screen", "maine", "kar", "diya", "kardiya", "aaya", "aaye",
    "kuch", "kuchh", "kaam", "chal", "raha", "meri", "mera", "mere", "ye", "yeh", "wo", "woh",
    "isme", "usme", "par", "pe", "ko", "ki", "ka", "ke", "se", "aur", "bhi", "toh", "to", "ya",
    "नहीं", "यह", "ठीक", "है", "हाँ", "कर", "दिया", "देखो", "स्क्रीन", "मेरी", "अभी", "कुछ",
})

_SOFT = r"(?:please|plz|bas|ok|okay|arey|are|yaar|abhi|now|jasmine|जरा|ज़रा|बस|अभी|प्लीज़|प्लीज)"

_STOP = (
    r"stop(?:\s+(?:it|that|now|everything))?|cancel(?:\s+(?:it|that))?|ruk(?:o|iye|iyega)?(?:\s+ja(?:o|iye)?)?|ruk\s+ja"
    r"|bas\s+kar(?:o|do)?|rehne\s+d(?:o|e|ijiye)|chhor(?:o|\s+do)|band\s+kar(?:o|do)?"
    r"|रुको|रुकिए|रुक\s*जाओ|रुक\s*जा|बस\s*करो|रहने\s*दो|छोड़ो|छोड़\s*दो|बंद\s*करो|स्टॉप|कैंसल"
)
_STOP_PHRASE = re.compile(rf"^\W*(?:{_SOFT}\W+)*(?:{_STOP})(?:\W+{_SOFT})*\W*$", re.IGNORECASE)


_EXPLICIT_HALT = re.compile(
    r"^(?:(?:जास्मीन|जैस्मीन|जैस्मिन|जस्मिन|jasmine|please|अभी|बस|ये|यह|काम|माउस|स्क्रॉल|kaam|mouse|scroll|अरे|एक मिनट|इस पर|यहीं|नहीं|ज़रा|जरा)\s+)*"
    r"(?:रुक(?:ो|िए|िये|\s*जा(?:ओ|इए|इये)?)?|रोक(?:ो|\s*दो|\s*दीजिए)|बस करो|बंद करो|"
    r"(?:क्लिक |सबमिट |टाइप |click |submit )?मत (?:करो|करना|दबाओ|दबाना|भेजो|लिखो)|"
    r"(?:do not|don't|dont) (?:click|type|submit|press|send)|"
    r"(?:click|submit|type) mat (?:karo|karna)|आगे मत बढ़ो|कैंसिल(?: करो)?|स्टॉप|पॉज़|pause|hold on|stop(?: the task| working)?|"
    r"cancel(?: the task)?|rok(?:o| do)|ruk(?:o| jao)?)"
    r"(?=$|[।,!?\s.])", re.I)


def is_stop_request(text: str) -> bool:
    line = str(text or "").strip()
    normalized = " ".join(re.sub(r"[,!।?]+", " ", line.casefold()).split())
    if re.search(r"(?:stop|pause|cancel|स्टॉप|कैंसिल|कैंसल)\s+(?:sign|button|watch|साइन|बटन)", normalized):
        return False
    if re.search(r"\b(?:stop|pause|cancel) (?:(?:the|my|this|that|a|all) )?(?:music|videos?|songs?|audio|playback|reminders?|alarms?|timers?|meetings?|orders?|subscription|downloads?)\b", normalized):
        return False
    if _STOP_PHRASE.fullmatch(line):
        return True
    return bool(_EXPLICIT_HALT.match(normalized)) and not re.search(
        r"(?:stop|pause|रुकना|रुको|रुक|रोकना|रोको|rukna|ruko|ruk)\s+(?:मत|mat|नहीं|nahi)", normalized)


_SPEAKER_ALLOW_PHRASE = re.compile(
    r"(?:speaker\s*(?:par|pe|on|chalu|kholo|bolo)|loud(?:ly)?\s+bolo|awaaz\s*(?:on|chalu|kholo)|"
    r"bol\s*kar\s*(?:batao|sunao)|sunao\b|speak\s+(?:on\s+laptop|aloud|out\s+loud)|"
    r"स्पीकर\s*(?:पर|पे|ऑन|चालू)\s*बोलो|आवाज़\s*(?:ऑन|चालू)|बोल\s*कर\s*(?:बताओ|सुनाओ)|सुनाओ)",
    re.IGNORECASE,
)
_BRACKET_TAG_RE = re.compile(r"\[[^\[\]\n]{1,120}\]")
_FLOOR_TAG_RE = re.compile(r"^\s*<(?:for-me|quiet:[a-z]+)>\s*", re.IGNORECASE)


def _clean_mobile_reply_text(raw: str) -> str:
    txt = _FLOOR_TAG_RE.sub("", str(raw or ""))
    txt = _BRACKET_TAG_RE.sub(" ", txt)
    return " ".join(txt.split())


# Kaam ke dauran chhoti si "haan / theek / achha": ye hukm nahi, sirf sunne ka
# ishara hai. Is par screen ka kaam nahi rukta.
_NOD = r"(?:ok(?:ay)?|hmm+|hm+|a+c+hh?a+|theek(?:\s+hai)?|thik(?:\s+hai)?|ha+n|ji|yes|yeah|yep|right|good|nice|great|wah|shabash|अच्छा|ठीक(?:\s+है)?|हाँ|हां|जी)"
_NOD_PHRASE = re.compile(rf"^\W*{_NOD}(?:\W+{_NOD}){{0,2}}\W*$", re.IGNORECASE)


def is_backchannel(text: str) -> bool:
    line = str(text or "").strip()
    return bool(_NOD_PHRASE.fullmatch(line) or re.fullmatch(
        r"(?:हां|हाँ|अच्छा|ठीक(?: है)?|हम्म+|जी|ओके|करते रहो|चलने दो|जारी रखो|continue|keep going)[।,.! ]*", line, re.I))


def _user_text(message: Any) -> str:
    content = message.get("content") if isinstance(message, dict) else None
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts = [str(part.get("text") or "") for part in content if isinstance(part, dict) and part.get("type") == "text"]
        return " ".join(part for part in parts if part).strip()
    return ""


class ClaudeAgentLLMService(LLMService):
    """Claude Agent SDK, Pipecat ke dimagh ki shakal mein."""

    def __init__(
        self,
        *,
        config: AgentConfig,
        channel: AppChannel,
        bridge: ToolBridge | None = None,
        screen: ScreenTools | None = None,
        floor: Floor | None = None,
        parent_pid: int = 0,
        tts: Any = None,
        character_id: str = "",
        **kwargs: Any,
    ) -> None:
        super().__init__(
            settings=LLMSettings(
                model=config.model,
                system_instruction=None,
                temperature=None,
                max_tokens=None,
                top_p=None,
                top_k=None,
                frequency_penalty=None,
                presence_penalty=None,
                seed=None,
                filter_incomplete_user_turns=None,
                user_turn_completion_config=None,
            ),
            **kwargs,
        )
        self._channel = channel
        self._bridge = bridge
        self._brain = AgentBrain(config, listener=self._on_brain, call_app=bridge.call if bridge else None, screen=screen)
        # User ki baatein (upar "User ki baat dimagh tak"): pipeline ka context, us
        # ke kitne paigham dekhe ja chuke, aur dimagh tak jane wali qatar —
        # ("line", jumla) ya ("empty", "") = shor wali baari.
        self._context: Any = None
        self._seen = 0
        self._inbox: deque[tuple[str, str, bytearray | None]] = deque()
        self._handing: asyncio.Task[None] | None = None
        # User ki baari chal rahi hai (UserStartedSpeaking → UserStoppedSpeaking).
        self._user_turn = False
        self._turn_over = asyncio.Event()
        self._turn_over.set()
        # User ki aakhri baat jis ka jawab shor ne kaata ho to dobara diya jata hai.
        self._owed: str | None = None
        self._retries = 0
        self._bot_speaking = False
        self._bot_spoke_since: float | None = None
        self._reply_interrupted = False
        self._boot: Any = None
        # Dimagh ka process uthane wala kaam — EK hi dafa (`start_brain`).
        self._brain_boot: asyncio.Task[None] | None = None
        # Is processor ke pipeline mein chalne (`start`) se pehle dimagh ke paigham
        # (notebook ka naam, uthne ki ghalti) yahan rukte hain aur `start` ke baad
        # usi tarteeb se app tak jate hain — dimagh connection judte hi uth sakta
        # hai, jab ke pipeline ka ye hissa abhi start na hua ho (paigham khoye to
        # notebook ka naam kho jata aur agli dafa chat resume nahi hoti).
        # None = chal raha hai, paigham seedhe.
        self._held: list[tuple[str, dict[str, Any]]] | None = []
        # Baat-cheet ka ehsaas (floor.py). None = band (settings.toml [floor]).
        self._floor = floor
        self._parent_pid = parent_pid  # app ka process: us ki window "Jasmine ki apni", us ka mic "hamara"
        self._tts: Any = tts
        self._character_id = str(character_id or "").strip()
        self._prosody = ProsodyTracker()
        self._memory_hints_seen: deque[str] = deque(maxlen=16)
        self._opening_active_until: float = 0.0
        self._last_turn_had_text = False
        self._last_recovery_mono = 0.0
        self._recovery_task: asyncio.Task[None] | None = None
        self._watch: Any = None
        # Owner Voice ID verification + Mobile Command Silent Mode state
        self._speaker_preroll: deque[bytes] = deque(maxlen=30)
        self._turn_pcm = bytearray()
        self._turn_started_mono = 0.0
        self._last_mic_activity = 0.0
        self._owner_last_verified_mono: float = 0.0
        self._mobile_mute_cb: Any = None
        self._mobile_reply_active: bool = False
        self._mobile_turn_id = ""
        self._mobile_muted: bool = False
        self._mobile_reply_buf: list[str] = []

    def set_mobile_mute_controller(self, cb: Any) -> None:
        """Attach session-level mobile mute controller callback."""
        self._mobile_mute_cb = cb

    def note_owner_enrolled(self) -> None:
        """Reset turn verification state right after Owner Voice ID enrollment."""
        self._owner_last_verified_mono = time.monotonic()
        if self._mobile_mute_cb is not None:
            self._mobile_mute_cb("owner_voice", "", owner_allow=False)

    def get_recent_mic_pcm(self) -> bytes:
        """Only the most recent actual turn, never a mixture of previous speakers."""
        if time.monotonic() - self._turn_started_mono > 25.0:
            return b""
        return bytes(self._turn_pcm)

    def was_owner_recently_verified(self, max_age_secs: float = 35.0) -> bool:
        return bool(self._owner_last_verified_mono and (time.monotonic() - self._owner_last_verified_mono) <= max_age_secs)

    def set_tts(self, tts: Any) -> None:
        """pipeline.py: emotion-aware voice modulation ke liye TTS service jorna."""
        self._tts = tts

    def feed_audio(self, pcm: bytes, sample_rate: int = 16000, num_channels: int = 1) -> None:
        """pipeline.py `_ProsodyTap`: bolte hue audio RMS, pauses, aur Owner Speaker ID buffer."""
        if not pcm:
            return
        if num_channels > 1:
            import numpy as _np
            arr = _np.frombuffer(pcm, dtype=_np.int16).reshape(-1, num_channels).mean(axis=1).astype(_np.int16)
            pcm = arr.tobytes()
        if sample_rate and sample_rate != 16000:
            import numpy as _np, soxr as _soxr
            arr = _np.frombuffer(pcm, dtype=_np.int16).astype(_np.float32)
            pcm = _np.clip(_soxr.resample(arr, sample_rate, 16000), -32768.0, 32767.0).astype(_np.int16).tobytes()
        self._sample_rate = 16000
        self._prosody.feed_pcm(pcm, active=self._user_turn)
        if self._user_turn:
            # Independent of STT end-of-turn events, which can be late or absent.
            import numpy as _levels
            if _levels.frombuffer(pcm, dtype=_levels.int16).astype(_levels.float32).std() >= 100:
                self._last_mic_activity = time.monotonic()
            self._turn_pcm.extend(pcm)
            if len(self._turn_pcm) > 480_000:
                del self._turn_pcm[:-480_000]
        elif not self._bot_speaking:
            self._speaker_preroll.append(bytes(pcm))

    @property
    def brain(self) -> AgentBrain:
        return self._brain

    @property
    def floor(self) -> Floor | None:
        return self._floor

    def watch_context(self, context: Any) -> None:
        """pipeline.py: user aggregator ka context — user ki har baat yahin se uthti hai."""
        self._context = context

    def start_brain(self) -> None:
        """Dimagh ka process uthao — EK dafa, jo pehle bulaye: app ka connection
        jurna (pipeline.py `on_client_connected`) ya pipeline mein is ki baari (`start`).

        Connection judne se PEHLE kabhi nahi: Windows par process ka uthna
        (CreateProcess + antivirus) engine ko lamha bhar rok sakta hai, aur us
        khidki mein Pipecat "connected" ki khabar kho deta hai (pipeline.py
        "Pipecat ka race"). Is ke paigham `_held` mein rukte hain jab tak ye
        processor chal na pare.
        """
        if self._brain_boot is None:
            self._brain_boot = asyncio.get_running_loop().create_task(self._brain.start(), name="jasmine-agent-boot")

    async def start(self, frame: StartFrame) -> None:
        await super().start(frame)
        # Dimagh ke ruke paigham app tak; dimagh abhi na utha ho to ab (pehle jaisa).
        self._boot = self.create_task(self._go_live(), name="jasmine-agent-live")
        if self._floor is not None:
            self._watch = self.create_task(self._watch_floor(), name="jasmine-floor")

    async def _go_live(self) -> None:
        # Pehle wo paigham jo is se pehle aaye, tarteeb se. Is dauran naye aayen
        # to wo bhi isi qatar mein peeche lagte hain; qatar khali hote hi seedha.
        held = self._held
        while held:
            event, data = held.pop(0)
            await self._deliver(event, data)
        self._held = None
        self.start_brain()

    async def discard(self) -> None:
        """Session khatam ho rahi hai aur pipeline ka band hona is tak nahi pohncha
        (misal: connection judte hi pipeline giri): process band. Screen ke haath
        shared hain — kisi aur baat-cheet ka chalta kaam na ruke, is liye unhein
        nahi chhota. Aam baat-cheet ke baad (dimagh pehle hi band) kuch nahi karta."""
        if self._bridge is not None:
            self._bridge.close()
        if not self._brain.closed:
            await self._brain.stop(touch_hands=False)

    async def stop(self, frame: EndFrame) -> None:
        await super().stop(frame)
        await self._shutdown()

    async def cancel(self, frame: CancelFrame) -> None:
        await super().cancel(frame)
        await self._shutdown()

    async def _shutdown(self) -> None:
        boot, self._brain_boot = self._brain_boot, None
        if boot is not None and not boot.done():
            boot.cancel()
        watch, self._watch = self._watch, None
        if watch is not None:
            await self.cancel_task(watch)
        recovery, self._recovery_task = self._recovery_task, None
        if recovery is not None and not recovery.done():
            recovery.cancel()
        handing, self._handing = self._handing, None
        self._inbox.clear()
        if handing is not None and not handing.done():
            handing.cancel()
        if self._bridge is not None:
            self._bridge.close()
        await self._brain.stop()

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        if isinstance(frame, InterruptionFrame):
            # Pipecat abhi dimagh wale hisse ki qatar mitayega: jo jumla context mein
            # aa chuka (us ka frame shayad qatar mein tha) wo pehle apni qatar mein.
            self._kick()
        await super().process_frame(frame, direction)

        if isinstance(frame, LLMContextFrame):
            await self._on_context(frame)
            return
        if isinstance(frame, InterruptionFrame):
            # Agar dimagh abhi sirf soch raha hai (koi jawab bolna ya likhna shuru nahi hua),
            # to 0-huroof ambient shor par LLM request turant mat kato; asal lafz aayen to `_give` rokega.
            silent_thinking = (
                self._brain.working
                and not self._bot_speaking
                and not getattr(self._brain, "reply_open", False)
            )
            # Agar Jasmine 2 s se zyada saaf bol chuki ho to 0-huroof shor/echo par poora jawab
            # shuru se dobara mat chalao (sirf ruk kar user ko suno).
            heard_early = (
                self._bot_speaking
                and (
                    self._bot_spoke_since is None
                    or (time.monotonic() - self._bot_spoke_since) < BOT_ECHO_HEARD_SECS
                )
            )
            if not silent_thinking:
                spoken_secs = (
                    (time.monotonic() - self._bot_spoke_since)
                    if (self._bot_speaking and self._bot_spoke_since is not None)
                    else 0.0
                )
                if self._brain.working or heard_early:
                    self._reply_interrupted = True
                await self._brain.barge_in(spoken_secs=spoken_secs)
        elif isinstance(frame, UserStartedSpeakingFrame):
            self._user_turn = True
            now = time.monotonic()
            self._turn_started_mono = now
            self._last_mic_activity = now
            self._last_turn_had_text = False
            self._turn_pcm = bytearray(b"".join(self._speaker_preroll)[-9600:])
            self._revoked_pcm = None
            self._speaker_preroll.clear()
            guide = getattr(getattr(self, "_channel", None), "guide", None)
            if guide is not None:
                await guide.begin(self._turn_pcm)
            recovery, self._recovery_task = self._recovery_task, None
            if recovery is not None and not recovery.done():
                recovery.cancel()
            self._turn_over.clear()
            self._prosody.begin_turn()
            if self._floor is not None:
                self._floor.user_speaking(True)
            self._brain.user_speaking(True)
        elif isinstance(frame, UserStoppedSpeakingFrame):
            self._user_turn = False
            self._turn_over.set()
            if self._floor is not None:
                self._floor.user_speaking(False)
            self._brain.user_speaking(False)
            if getattr(self._brain, "suppressed_while_speaking", False):
                self._reply_interrupted = True
            self._kick()
            if not self._last_turn_had_text and (
                self._reply_interrupted
                or getattr(self._brain, "has_suppressed_text", False)
            ):
                recovery = self._recovery_task
                if recovery is not None and not recovery.done():
                    recovery.cancel()
                self._recovery_task = asyncio.get_running_loop().create_task(
                    self._recover_after_silence(), name="jasmine-unheard-recover"
                )
        elif isinstance(frame, BotStartedSpeakingFrame):
            self._bot_speaking = True
            self._bot_spoke_since = time.monotonic()
            self._opening_active_until = 0.0
            self._reply_interrupted = False
            if self._floor is not None:
                self._floor.bot_speaking(True)
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self._bot_speaking = False
            self._bot_spoke_since = None
            self._prosody.note_bot_stopped()
            if not self._reply_interrupted and not self._brain.working:
                self._owed = None
                self._retries = 0
                if hasattr(self._brain, "clear_unheard"):
                    self._brain.clear_unheard()
            if self._floor is not None:
                # Awaaz speaker se nikalna shuru / band (transport upar ko bhi bhejta hai).
                # Khamoshi ki ghari Jasmine ki awaaz rukne se chalti hai, lafz likhne se nahi.
                self._floor.bot_speaking(False)
        await self.push_frame(frame, direction)

    async def _on_context(self, frame: LLMContextFrame) -> None:
        if frame.speculation:
            return  # adhoore jumle par andaze ka jawab: ye dimagh kaam karta hai, andaze par nahi chalta
        self._collect(frame.context)
        self._kick()
        handing = self._handing
        if handing is not None:
            # Pipecat ye intezar beech mein kaat sakta hai (nayi baari) — dimagh tak
            # pohnchane wala task phir bhi poora chalta hai.
            await asyncio.shield(handing)

    # ── User ki baat dimagh tak (upar "User ki baat dimagh tak") ────────────

    def _collect(self, context: Any = None) -> None:
        """Context ke naye paigham qatar mein — koi `await` nahi, is liye Pipecat beech mein nahi kaat sakta."""
        context = self._context if self._context is not None else context
        if context is None:
            return
        messages = context.get_messages()
        if len(messages) < self._seen:
            self._seen = max(0, len(messages) - 1)
        for message in messages[self._seen:]:
            if not isinstance(message, dict):
                continue
            role = message.get("role")
            if role == "user":
                text = _user_text(message)
                if text:
                    self._last_turn_had_text = True
                    recovery, self._recovery_task = self._recovery_task, None
                    if recovery is not None and not recovery.done():
                        recovery.cancel()
                    # Keep the actual turn alive while waiting for final transcription.
                    # A subsequent speaker must not authorize this queued message.
                    trusted = is_opening_cue(text) or text.lstrip().startswith(("[From Mobile App]:", "[VISUAL HUB]", "[JASMINE_AWARENESS]"))
                    self._inbox.append(("line", text, None if trusted else self._turn_pcm))
            elif role == "developer" and message.get("content") == EMPTY_TURN_CUE:
                self._inbox.append(("empty", "", self._turn_pcm))
        self._seen = len(messages)

    def _kick(self) -> None:
        """Naye paigham uthao; qatar mein kuch ho to use khali karne wala task chalao (ek hi)."""
        self._collect()
        if self._inbox and (self._handing is None or self._handing.done()):
            self._handing = asyncio.get_running_loop().create_task(self._drain(), name="jasmine-agent-inbox")

    async def _drain(self) -> None:
        loop = asyncio.get_running_loop()
        held_since: float | None = None  # qatar ka pehla jumla kab se user ke bolne ki wajah se ruka hai
        hold_expired = False
        while self._inbox:
            remaining = HOLD_MAX_SECS if held_since is None else HOLD_MAX_SECS - (loop.time() - held_since)
            patient = (not hold_expired) and remaining > 0.05
            if self._user_turn and patient and self._inbox[0][2] is not None:
                # User phir bol raha hai: ye jumla us ki baat ke saath jayega (ya akela, agar wo sirf shor tha).
                held_since = held_since if held_since is not None else loop.time()
                if not await self._wait_turn_end(remaining):
                    hold_expired = True
                continue
            kind, text, turn_pcm = self._inbox.popleft()
            try:
                if kind == "empty":
                    await self._answer_unheard()
                    continue
                urgent_stop = self._brain.working and is_stop_request(text)
                priority_cue = turn_pcm is None
                if patient and not priority_cue and not urgent_stop and DISPATCH_SETTLE_SECS > 0:
                    await asyncio.sleep(DISPATCH_SETTLE_SECS)
                    self._collect()
                    if self._user_turn:
                        self._inbox.appendleft(("line", text, turn_pcm))
                        held_since = held_since if held_since is not None else loop.time()
                        continue
                # Lagataar jumle (ek hi baat ke tukre, user ke bolte hue ruke) = ek jumla.
                while (
                    not priority_cue
                    and not urgent_stop
                    and self._inbox
                    and self._inbox[0][0] == "line"
                    and not is_stop_request(self._inbox[0][1])
                    and turn_pcm is not None
                    and self._inbox[0][2] is turn_pcm
                    and not is_opening_cue(self._inbox[0][1])
                    and not self._inbox[0][1].lstrip().startswith("[VISUAL HUB]")
                ):
                    text = f"{text} {self._inbox.popleft()[1]}"
                if await self._give(text, patient=patient and not priority_cue, turn_pcm=turn_pcm):
                    held_since = None
                    hold_expired = False
                else:
                    held_since = held_since if held_since is not None else loop.time()
            except asyncio.CancelledError:
                raise
            except Exception as error:  # noqa: BLE001 — ek jumle ki ghalti agle ko na roke
                logger.warning(f"Agent: jumla dimagh ko dete hue ghalti — {type(error).__name__}: {error}")

    async def _wait_turn_end(self, timeout: float) -> bool:
        if timeout <= 0.05:
            return False
        deadline = time.monotonic() + timeout
        while not self._turn_over.is_set():
            left = deadline - time.monotonic()
            if left <= 0 or time.monotonic() - self._last_mic_activity > 1.8:
                # Only release already queued transcripts. Do not synthesize a VAD stop.
                self._collect()
                return False
            try:
                await asyncio.wait_for(self._turn_over.wait(), timeout=min(left, 0.25))
            except asyncio.TimeoutError:
                continue
        # Baari ka apna jumla (agar koi) context mein aa jaye, phir sab ek saath.
        await asyncio.sleep(TURN_SETTLE_SECS)
        self._collect()
        return True

    async def _check_owner_voice(self, turn_pcm: bytearray | None) -> tuple[bool, float, str]:
        sid = get_speaker_id()
        if not sid.is_enforced():
            return True, 1.0, "not_enforced"
        try:
            verdict = await asyncio.to_thread(sid.verify, bytes(turn_pcm or b""))
        except Exception as error:
            logger.warning(f"SpeakerID: verification task error ({type(error).__name__})")
            return False, 0.0, "model_error"
        if verdict[0] and verdict[2] == "match":
            self._owner_last_verified_mono = time.monotonic()
        return verdict

    async def _finish_mobile(self, aborted: bool) -> None:
        if not getattr(self, "_mobile_reply_active", False):
            return
        reply = "" if aborted else _clean_mobile_reply_text("".join(self._mobile_reply_buf))
        self._mobile_reply_active = False
        self._mobile_reply_buf = []
        await self._channel.send({
            "type": "jasmine-mobile-reply", "turnId": self._mobile_turn_id, "aborted": aborted or not reply,
            "text": reply, "muted": bool(self._mobile_muted),
        })

    async def _give(self, text: str, *, patient: bool = True, turn_pcm: bytearray | None = None) -> bool:
        """Ek mukammal jumla dimagh ko (zarurat ho to chalta kaam rok kar).

        False = nahi diya: note bante hue user phir bolne laga — jumla wapas qatar
        ke shuru mein, us ki baat ke saath jayega (`patient` = abhi rok sakte hain).
        """
        self._brain.user_speaking(False)
        stripped = str(text or "").lstrip()
        is_mobile_cmd = stripped.startswith("[From Mobile App]:")
        is_internal = (
            is_mobile_cmd
            or stripped.startswith("[VISUAL HUB]")
            or stripped.startswith("[JASMINE_AWARENESS]")
            or is_opening_cue(text)
        )
        if not is_internal and get_speaker_id().is_enforced():
            ok, score, reason = await self._check_owner_voice(turn_pcm)
            await self._channel.send({
                "type": "jasmine-speaker-id",
                "verified": bool(ok),
                "score": round(float(score), 3),
                "reason": reason,
            })
            if not ok:
                logger.info(f"SpeakerID: non-owner voice ignored (score={score:.3f}, reason={reason})")
                return True

        # Only a verified microphone utterance, never mobile, assistant or tool text.
        guide = getattr(getattr(self, "_channel", None), "guide", None)
        # Final microphone turns only. A correction revokes the active job,
        # never grants permission for the rest of the utterance or a late chunk.
        mic = not is_internal and turn_pcm is not None
        current = (mic and turn_pcm is getattr(self, "_turn_pcm", turn_pcm)
                   and not getattr(self, "_user_turn", False)
                   and (guide is None or guide.pcm is turn_pcm))
        halt = is_stop_request(text)
        local = guide_cue(text)
        correction = bool(re.match(
            r"^(?:jasmine|जैस्मिन|जैस्मीन)?[ ,]*(?:wrong (?:window|button|target)|"
            r"no[, ]+instead|change (?:the )?(?:target|task)|गलत (?:बटन|विंडो|जगह)|"
            r"इसके बजाय|इसकी जगह|लक्ष्य बदलो|galat (?:button|window|jagah)|"
            r"iski jagah|iske bajay|target badlo)(?=$|[ ,.!?।])", stripped, re.I))
        if mic and getattr(self, "_revoked_pcm", None) is turn_pcm:
            return True
        if mic and (halt or (current and self._brain.working and (local or correction))):
            if turn_pcm is getattr(self, "_turn_pcm", turn_pcm):
                self._revoked_pcm = turn_pcm
            self._owed = None
            self._reply_interrupted = False
            if self._brain.working:
                await self._brain.interrupt()
            if (not halt and local and guide is not None
                    and turn_pcm is getattr(self, "_turn_pcm", turn_pcm)
                    and not getattr(self, "_user_turn", False)):
                await guide.consume(text, turn_pcm)
            elif getattr(self, "_channel", None) is not None:
                await self._channel.send({"type":"jasmine-thinking", "text":
                    "रोकने का संकेत दिया। पिछला परिणाम जाँचें। अगले काम के लिए नया निर्देश दें।"})
            return True
        if local:
            self._owed = None
            if not is_internal and guide is not None and not getattr(self, "_user_turn", False):
                await guide.consume(text, turn_pcm)
            return True
        def current_speech():
            return (is_internal or is_stop_request(text) or
                    (turn_pcm is not None and turn_pcm is getattr(self, "_turn_pcm", turn_pcm)
                     and (guide is None or turn_pcm is guide.pcm)
                     and not getattr(self, "_user_turn", False)))

        if not stripped or not current_speech():
            return True

        base_note = ""
        note = ""
        # Jumla kaam ke beech aaya: dimagh ise "kisi aur se" samjhe to kaam jari rehta hai.
        mid_job = self._brain.doing_work
        if getattr(self, "_mobile_reply_active", False):
            await self._finish_mobile(True)
        if is_mobile_cmd:
            prefix, _, body = stripped.partition("] ")
            mobile_id = prefix.partition("[turn=")[2]
            if mobile_id:
                text = f"[From Mobile App]: {body}"
            muted = bool(self._mobile_mute_cb("mobile_cmd", text)) if self._mobile_mute_cb is not None else True
            self._mobile_muted = muted
            self._mobile_reply_buf = []
            if muted:
                base_note = (
                    "[MOBILE SILENT MODE]: This command arrived from the user's mobile phone ([From Mobile App]:). "
                    "Laptop speaker audio is strictly MUTED — do NOT speak aloud on the laptop speaker unless the "
                    "owner explicitly grants permission on the laptop. Complete the task silently and write a clear, "
                    "helpful text response (it is forwarded directly to the mobile app and desktop chat)."
                )
        else:
            self._mobile_reply_active = False
            self._mobile_muted = False
            if self._mobile_mute_cb is not None and not is_internal:
                owner_allow = bool(_SPEAKER_ALLOW_PHRASE.search(stripped))
                self._mobile_mute_cb("owner_voice", text, owner_allow=owner_allow)
            urgent_stop = self._brain.working and is_stop_request(text)
            if not urgent_stop:
                base_note = await self._moment(text)
            if self._user_turn and patient and not urgent_stop:
                self._inbox.appendleft(("line", text, turn_pcm))
                return False
            if not urgent_stop and not is_internal and getattr(self, "delivery", None):
                self.delivery.apply(self._tts, text, turn_pcm)
        if self._brain.working and is_stop_request(text):
            logger.info("Agent: user ne rokne ko kaha — chalta kaam roka ja raha hai")
            if self._brain.on_screen or self._brain.doing_work:
                note = STOPPED_MID if self._brain.on_screen else TOOL_CUT_IN
            await self._brain.interrupt()
        elif is_stop_request(text) and self._brain.jobs:
            pass  # saamne kuch nahi chal raha: neeche wala note dimagh ko batata hai ke peeche kya chal raha hai
        elif self._brain.doing_work:
            if not is_internal and is_backchannel(text):
                self._reply_interrupted = False
                return True
            note = ("The previous task is still active. Keep its progress and continue at the next "
                    "safe step. Ignore side conversations, apply relevant corrections, and never "
                    "treat unrelated speech as permission. Stop if the owner asks to stop.")
        elif self._brain.working and not self._brain.doing_work and is_backchannel(text):
            logger.debug(f"Agent: jawab ke beech chhota backchannel nazar-andaz ({text})")
            return True
        elif self._brain.working and not self._brain.doing_work and not is_backchannel(text):
            if time.monotonic() < self._opening_active_until and len(text.strip()) <= 6:
                logger.debug("Agent: opening greeting ke beech chhota shor nazar-andaz")
                return True
            logger.info("Agent: dimagh ke sochne ke dauran user ne naya jumla kaha — purana soch roka gaya")
            await self._brain.interrupt()
        if is_opening_cue(text):
            self._opening_active_until = time.monotonic() + 4.5
        if is_stop_request(text) and self._brain.jobs:
            note = f"{note}\n\n{JOBS_RUNNING.format(jobs='; '.join(self._brain.jobs))}".strip()
        from jasmine_voice.task_plan import planning_note
        checklist = "" if is_internal or is_stop_request(text) else planning_note(text)
        note = "\n\n".join(part for part in (base_note, note, checklist) if part)
        self._reply_interrupted = False
        if is_mobile_cmd:
            self._mobile_turn_id = mobile_id
            self._mobile_reply_active = True
        try:
            if not current_speech():
                return True
            await self._brain.say(text, note=note, mid_job=mid_job)
        except Exception:
            await self._finish_mobile(True)
            raise
        self._owed, self._retries = text, 0
        return True

    async def _recover_after_silence(self) -> None:
        """Backup recovery if a 0-word phantom noise suppressed/cut the answer after EmptyUserTurn limit."""
        try:
            await asyncio.sleep(0.55)
        except asyncio.CancelledError:
            return
        if self._user_turn or self._last_turn_had_text or self._inbox:
            return
        if hasattr(self._brain, "flush_suppressed") and await self._brain.flush_suppressed():
            self._reply_interrupted = False
            self._owed = None
            self._retries = 0
            return
        await self._answer_unheard()

    async def _answer_unheard(self) -> None:
        """Shor wali baari ne Jasmine ko kaata: user ki aakhri baat ka jawab us tak nahi pohncha to dobara.

        Pipecat ye nishan tab hi deta hai jab baari ne Jasmine ko beech mein kaata
        (soch raha tha ya bol raha tha). Dimagh ne us baat par chup rehna chuna
        tha, ya ab Jasmine khud kuch keh raha tha (moqa / Awareness) — to kuch nahi.
        """
        now = time.monotonic()
        if (now - self._last_recovery_mono) < 0.6:
            return
        if hasattr(self._brain, "flush_suppressed") and await self._brain.flush_suppressed():
            self._last_recovery_mono = now
            self._reply_interrupted = False
            self._owed = None
            self._retries = 0
            return
        line = self._owed
        if line is None or self._retries >= MAX_RETRIES or not self._reply_interrupted:
            return
        self._last_recovery_mono = now
        self._reply_interrupted = False
        # Dimagh ko "ruk" gaya tha: us ka natija (~0.1–0.3 s) aane tak.
        loop = asyncio.get_running_loop()
        deadline = loop.time() + SETTLE_WAIT_SECS
        while self._brain.working and loop.time() < deadline:
            await asyncio.sleep(0.1)
        if self._brain.working or self._user_turn:
            return  # jawab abhi aa raha hai, ya user phir bol raha hai (us ki baat aayegi)
        self._retries += 1
        logger.info("Agent: shor ne jawab kaata (koi lafz nahi) — user ki aakhri baat ka jawab dobara")
        await self._brain.retry(line)

    async def _memory_hint(self, text: str) -> str:
        """Pichli baatein aur pasand khud-ba-khud yaad rakhne ke liye tez local lookup."""
        cleaned = " ".join(str(text or "").split())
        direct = bool(re.search(r"(?<!\w)याद(?!\w)|\b(?:yaad|yad|remember|recall)\b", cleaned, re.I))
        if len(cleaned) < 6 or (not direct and (len(cleaned) < 12 or len(cleaned.split()) < 3)):
            return ""
        content_words = [
            w.strip(".,!?।؟\"'()[]")
            for w in cleaned.lower().split()
            if w.strip(".,!?।؟\"'()[]") and w.strip(".,!?।؟\"'()[]") not in _FILLER_HINT_WORDS and len(w.strip(".,!?।؟\"'()[]")) >= 3
        ]
        if not content_words:
            return ""
        try:
            hint = await asyncio.to_thread(win_tools.fetch_memory_hint, cleaned, self._character_id)
        except Exception as error:  # noqa: BLE001
            logger.debug(f"Memory hint skipped: {error}")
            return ""
        if not hint or (not direct and hint in self._memory_hints_seen):
            return ""
        return hint

    async def _moment(self, text: str) -> str:
        """Is jumle ka "moment" note (floor.py). Khali = baat-cheet ka ehsaas band, ya raasta khulne ka ishara."""
        if self._floor is None or is_opening_cue(text) or text.lstrip().startswith("[VISUAL HUB]"):
            return ""
        prosody = self._prosody.finish_turn(text, reset=not self._user_turn)
        signals, memory_hint = await asyncio.gather(self._signals(), self._memory_hint(text))
        if memory_hint and not self._user_turn:
            self._memory_hints_seen.append(memory_hint)
        note = self._floor.heard(signals, user_text=text, prosody=prosody, memory_hint=memory_hint)
        if self._tts is not None and hasattr(self._tts, "set_adaptive_style"):
            self._tts.set_adaptive_style(self._floor.adaptive_voice_style())
        return note

    async def _signals(self) -> Signals | None:
        """Saamne wali window + mic wali apps: chand millisecond, magar registry aur Windows API — event loop ko na roke."""
        try:
            return await asyncio.to_thread(read_signals, self._parent_pid)
        except Exception as error:  # noqa: BLE001 — signal na mile to bhi note / moqa banta hai
            logger.debug(f"Floor: PC ke signals nahi mile — {error}")
            return None

    # ── Khamoshi mein Jasmine ka apna moqa ───────────────────────────────────

    async def _watch_floor(self) -> None:
        """Har second: Jasmine ne kuch poocha aur jawab nahi aaya, ya us ki baat kat gayi?

        Moqa ho to dimagh se poochha jata hai (`AgentBrain.cue`) — bole ya chup
        rahe, faisla us ka. Ye loop kabhi khud kuch nahi bolta.
        """
        floor = self._floor
        assert floor is not None
        while True:
            await asyncio.sleep(1.0)
            try:
                self._kick()  # hifazat: koi jumla context mein reh gaya ho to dimagh tak
                cue = floor.due(busy=self._brain.working or bool(self._inbox))
                if cue is None:
                    continue
                signals = await self._signals()
                if floor.is_wellness_cue(cue) and signals and (signals.mic_apps or signals.video):
                    floor.defer_cue(cue)
                    continue
                cue = floor.with_signals(cue, signals)
                logger.info("Floor: khamoshi mein moqa — dimagh se poochha ja raha hai (bole ya chup rahe)")
                if await self._brain.cue(cue):
                    self._owed = None  # ab Jasmine khud bol raha hai — pichli baat ka hisaab band
                    self._reply_interrupted = False
                else:
                    floor.decided("quiet", "other")  # dimagh is lamhe masroof: moqa band, baad mein phir
            except asyncio.CancelledError:
                raise
            except Exception as error:  # noqa: BLE001 — ye nigrani baat-cheet ko kabhi na giraye
                logger.warning(f"Floor: nigrani mein ghalti — {type(error).__name__}: {error}")

    async def awareness_cue(self, text: str) -> bool:
        """Awareness (app) ne tay kiya ke Jasmine ko khud pehle bolna hai: wohi
        `[JASMINE_AWARENESS]` ishara jo Standard voice ko jata hai.

        Floor ke moqe jaisa: dimagh apne lafzon mein kehta hai, koi tool nahi
        (CUE_TOOLS). False = dimagh is waqt kaam mein hai — Awareness thori der
        baad dobara koshish karti hai (ya baat chhor deti hai).
        """
        if self._inbox:
            logger.info("Awareness: Jasmine ki apni baat abhi nahi — user ka jumla dimagh tak ja raha hai")
            return False
        if self._floor is not None:
            self._floor.initiative()
        sent = await self._brain.cue(text, allow_read_only=True)
        if sent:
            self._owed = None
            self._reply_interrupted = False
        logger.info(f"Awareness: Jasmine ki apni baat dimagh ko {'di gayi' if sent else 'nahi di ja saki (dimagh masroof)'}")
        return sent

    async def _on_floor(self, data: dict[str, Any]) -> None:
        """Dimagh ka faisla: suni hui baat (ya khamoshi ka moqa) par bola, ya chup raha."""
        kind = str(data.get("decision") or "")
        why = str(data.get("why") or "")
        if self._floor is not None:
            self._floor.decided(kind, why)
        if kind == "quiet" and not data.get("cue"):
            self._owed = None  # dimagh ne soch kar chup rehna chuna — shor ke baad dobara jawab nahi
            self._reply_interrupted = False
            # App ki screen "soch raha hai" par na atke, aur ye jumla user ki baat
            # ke taur par yaadash / chat mein na likha jaye (doosron ki baatein).
            await self._channel.send({"type": "jasmine-floor", "state": "quiet", "why": why})

    # ── Dimagh ke paigham ───────────────────────────────────────────────────

    async def _on_brain(self, event: str, data: dict[str, Any]) -> None:
        held = self._held
        if held is not None:
            held.append((event, data))  # pipeline abhi nahi chali (ya ruke paigham ja rahe hain): qatar mein
            return
        await self._deliver(event, data)

    async def _deliver(self, event: str, data: dict[str, Any]) -> None:
        if event == "text":
            if self._floor is not None:
                self._floor.jasmine_text(data["text"])
            if self._mobile_reply_active:
                self._mobile_reply_buf.append(str(data["text"] or ""))
            await self._push_llm_text(data["text"])
        elif event == "reply_start":
            if self._floor is not None:
                self._floor.reply_started()
            await self.push_frame(LLMFullResponseStartFrame())
        elif event == "floor":
            await self._on_floor(data)
        elif event == "reply_end":
            await self.push_frame(LLMFullResponseEndFrame())
        elif event == "tool_start":
            # `args`: app ki chat mein tool ka "Input" (agent.py tool_args — chhota kiya hua).
            await self._channel.send({
                "type": "jasmine-activity", "state": "working", "id": data["id"], "tool": data["tool"], "label": data["label"],
                "args": data.get("args"),
            })
        elif event == "tool_end":
            # `output` / `ms`: chat mein tool ka "Output" aur kitni der laga.
            await self._channel.send({
                "type": "jasmine-activity", "state": "step_done", "id": data["id"], "ok": data["ok"],
                "output": data.get("output", ""), "ms": data.get("ms"),
            })
        elif event == "thinking":
            # Model ki soch — boli nahi jati, sirf app ki chat mein dikhti hai.
            await self._channel.send({"type": "jasmine-thinking", "text": data["text"]})
        elif event == "context":
            # Chat ki lambai (app ka ring, 70% par nazar aata hai) aur compact ka haal — agent.py `_tell_context`.
            await self._channel.send({
                "type": "jasmine-context", "used": data.get("used", 0), "limit": data.get("limit", 0),
                "window": data.get("window", 0), "compacting": bool(data.get("compacting")), "compacted": bool(data.get("compacted")),
                "summarized": bool(data.get("summarized")),
            })
        elif event == "session":
            # Is chat ki notebook (SDK session): app chat ke saath yaad rakhti hai, agli dafa resume.
            await self._channel.send({"type": "jasmine-agent-session", "id": data["id"], "resumed": bool(data.get("resumed"))})
        elif event == "life":
            # Naam khud chunne wale kirdar (Soulmate) ne apna naam chuna (life.py): app ise kirdar ka
            # naam bana leti hai (soul-config savePersona) — wake word, card, sab jagah.
            await self._channel.send({"type": "jasmine-life", "character": data.get("character", ""), "name": data.get("name", "")})
        elif event in ("job_start", "job_end"):
            # Chat mein ek line: kaunsa kaam peeche gaya / khatam hua.
            await self._channel.send({
                "type": "jasmine-job", "event": "start" if event == "job_start" else "end",
                "id": data.get("id", ""), "label": data.get("label", ""), "status": data.get("status", "running"),
            })
            # Peeche chalte kaam: screen par ek chhoti line, taake pata rahe ke kuch chal raha hai.
            jobs = self._brain.jobs
            await self._channel.send({"type": "jasmine-activity", "state": "background", "count": len(jobs), "label": jobs[-1] if jobs else ""})
        elif event == "turn_end":
            if self._floor is not None:
                self._floor.reply_ended()
            await self._finish_mobile(bool(data.get("aborted")))
            await self._channel.send({"type": "jasmine-activity", "state": "idle", "aborted": data["aborted"], "steps": data["steps"]})
        elif event == "error":
            await self._finish_mobile(True)
            detail = str(data.get("detail") or "agent error")
            if data.get("fatal"):
                # Dimagh ka process hi nahi raha: baat-cheet aage nahi chal sakti.
                detail = f"jasmine:engine_agent_failed: {detail}"
            await self.push_error(error_msg=detail)
