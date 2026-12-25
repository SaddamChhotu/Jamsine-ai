"""Optional, per-call delivery cues. Never retain audio or words."""
from __future__ import annotations

import math
import re
import time
from array import array

GENTLE = "gentle, unhurried, short phrases with clear pauses"
CLEAR = "calm, clear, steady, one point at a time"
BRIGHT = "warm, lightly upbeat, keep pronunciation clear"
BRISK = "slightly quicker, clear and direct, with short pauses"


def routine_hint(settings):
    if not getattr(settings, "routine_slot", False):
        return ""
    return ("If they ask about planning or what to do next, this is a familiar time for a voice session. "
            "Offer one brief, optional suggestion about their current task if helpful. "
            "Do not announce a routine, infer a mood, start work or interrupt them.")


class Delivery:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.reset()

    def reset(self):
        self.baseline = 0.0
        self.count = self.run = 0
        self.last = ""
        self.at = None
        self.preference = ""
        self._reset_requested = False

    def choose(self, text, pcm):
        now = self.clock()
        if self.at is not None and now - self.at > 180:
            self.reset()
        self.at = now
        self._reset_requested = False
        s = " ".join(text.lower().split())
        if re.search(r"\b(normal speed|normal pace|normal voice|normal bolo)\b|नॉर्मल बोल|सामान्य गति", s):
            self.preference = self.last = ""
            self.run = 0
            self._reset_requested = True
            return ""
        if re.search(r"\b(don't|do not|never|mat|nahin|nahi)\b|मत बोल|नहीं", s):
            self.last = ""
            return self.preference
        if re.search(r"\b(speak slowly|slow down|dheere bolo|dhire bolo|slow bolo)\b|धीरे बोल|आराम से बोल", s):
            self.preference = GENTLE
        elif re.search(r"\b(speak faster|talk faster|jaldi bolo|fast bolo)\b|जल्दी बोल|थोड़ा तेज़ बोल", s):
            self.preference = BRISK
        if self.preference:
            return self.preference
        if re.search(r"\b(i am in a hurry|i'm in a hurry|short answer please|main jaldi mein hoon)\b|जल्दी में हूँ|संक्षेप में बताओ", s):
            self.last = ""
            return BRISK
        if re.search(r"^(?:i am|i'm|main|mai|मैं|मुझे) .{0,16}(?:not |nahi |नहीं )?(?:tired|thak|थक|परेशान|frustrated)", s) and not re.search(r"\b(not|nahi|nhi)\b|नहीं|[?？]", s):
            self.last = ""
            return CLEAR if re.search("परेशान|frustrated", s) else GENTLE
        if len(pcm) < 32000 or len(s.split()) < 4:
            self.last = ""
            return ""
        # Read bounded 16 kHz mono frames already captured by the speaker gate.
        samples = array("h")
        samples.frombytes(pcm[-320000:][:min(320000, len(pcm)) // 2 * 2])
        levels = []
        for i in range(0, len(samples) - 639, 640):
            frame = samples[i:i + 640:8]
            levels.append(math.sqrt(sum(a*a for a in frame) / len(frame)))
        active = [i for i, v in enumerate(levels) if 240 < v < 29000]
        if len(active) < 20:
            self.last = ""
            return ""
        energy = sum(levels[i] for i in active) / len(active)
        span = active[-1] - active[0] + 1
        pauses = 1 - len(active) / span
        rate = len(s.split()) / (span * .04)
        ratio = energy / self.baseline if self.baseline else 1.0
        if not .22 < ratio < 4.5:
            self.reset()  # likely input gain or device change
        self.baseline = .88 * self.baseline + .12 * energy if self.baseline else energy
        self.count += 1
        hint = ""
        if self.count > 3:
            if ratio < .72 and (pauses >= .25 or rate < 1.8):
                hint = GENTLE
            elif ratio > 1.4 and rate >= 2.8 and pauses < .2:
                hint = BRIGHT
        self.run = self.run + 1 if hint and hint == self.last else 1
        self.last = hint
        return hint if self.run >= 2 else ""

    def apply(self, tts, text, pcm):
        if not tts or not pcm or not text or text.lstrip().startswith("["):
            return
        try:
            chosen = self.choose(text, pcm)
            if chosen:
                tts.set_adaptive_style(chosen)
            elif self._reset_requested:
                self._reset_requested = False
                tts.set_adaptive_style("")
        except Exception:
            # A delivery cue must never block a reply.
            return
