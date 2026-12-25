"""Scoped, per-turn planning. Count only new outputs reported by the existing Write tool."""
from pathlib import Path
import re
import stat

_COUNT = re.compile(r"(?<![\w.,-])(\d{1,4}|ten|दस|das)\s*(?:new\s+|नई\s+)?(?:files?|फ़?ाइल(?:ें|ों)?)(?![\w\u0900-\u097f])", re.I)
_CREATE = re.compile(r"\b(?:create|write|save|generate|make|banao|banana|banaye|likho)\b|बना|लिख|सहेज", re.I)
_UNCERTAIN = re.compile(r"\b(?:maybe|probably|uncertain|possibly|unknown|unverified|shayad|perhaps)\b|शायद|लगभग|पता नहीं|अपुष्ट", re.I)
_SPLIT = re.compile(r"[\n;।]|(?:^|\s)\d{1,3}[.)]\s+|[,\s]+(?:and then|then|finally|phir|fir|फिर|इसके बाद|उसके बाद)\s+", re.I)


def steps(text):
    return [s.strip(" ,") for s in _SPLIT.split(text[:8000]) if s.strip(" ,")][:100]


def planning_note(text):
    if not _COUNT.search(text) and len(steps(text)) < 2:
        return ""
    return ("Show a short numbered plan in the user's language. Verify each requested result against a file, "
            "list or reliable source. Report exact confirmed and remaining counts. Never infer success from "
            "your own text or treat uncertain facts as confirmed. Stop and report gaps if evidence is missing.")


def _local_path(root, raw):
    # Reject redirected folders, links, alternate streams, UNC and traversal before probing.
    if not isinstance(raw, str) or not raw or len(raw)>1000 or raw.startswith(("\\", "//")):
        return None
    path = Path(raw)
    if not path.is_absolute():
        path = root / path
    if not path.is_relative_to(root) or ".." in path.parts:
        return None
    parts = path.relative_to(root).parts
    if not parts or any(":" in part or part.endswith((" ", ".")) or
                        re.fullmatch(r"(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?",part,re.I) for part in parts):
        return None
    check = root
    for part in ("", *parts):
        check = check / part
        try:
            meta = check.lstat()
        except FileNotFoundError:
            break
        if stat.S_ISLNK(meta.st_mode) or getattr(meta, "st_file_attributes", 0) & 0x400:
            return None
    return path


class Review:
    def __init__(self, text, root):
        self.root = Path(root).absolute()
        self.steps = steps(text)
        counts = _COUNT.findall(text)
        self.total = sum(int(s) if s.isdecimal() else 10 for s in counts) if _CREATE.search(text) else 0
        self.pending = {}
        self.names = {s.casefold() for s in re.findall(r"(?<![\w.])([\w-]+\.(?:pdf|docx?|txt|xlsx?|pptx?|png|jpe?g|csv|json|md|zip))(?!\w)",text,re.I)}
        self.writes = set()
        self.failed = False
        self.ambiguous = len(counts)>1 or bool(_UNCERTAIN.search(text))

    def record(self, event, data):
        key = data.get("id")
        if event == "tool_end" and data.get("ok") is not True:
            self.failed = True
        if not self.total or not key:
            return
        try:
            if event == "tool_start" and data.get("tool") == "Write":
                raw = (data.get("args") or {}).get("file_path")
                path = _local_path(self.root, raw)
                if path and (not self.names or path.name.casefold() in self.names) and not path.exists() and len(self.pending) < 500:
                    self.pending[key] = path
            if event == "tool_end":
                path = self.pending.pop(key, None)
                if path and data.get("ok") is True and len(self.writes)<500:
                    self.writes.add(path)
        except (OSError, ValueError, TypeError, AttributeError):
            self.failed = True

    def verified(self):
        seen = set()
        for path in self.writes:
            try:
                if _local_path(self.root, str(path)) != path:
                    continue
                info = path.lstat()
                if stat.S_ISREG(info.st_mode) and info.st_size > 0:
                    seen.add((info.st_dev, info.st_ino))
            except (ValueError, OSError):
                continue
        return len(seen)

    def finish(self, status, report):
        if status == "stopped":
            return status, "काम रोका गया। पिछले कदम का परिणाम जाँचें।"
        if self.total:
            count = self.verified()
            confirmed = min(count, self.total)
            line = f"{confirmed} पूरी, {self.total-confirmed} बाकी · नई, खाली न होने वाली फ़ाइलें।"
            if self.ambiguous or (self.names and len(self.names)!=self.total) or count != self.total or self.pending or self.failed or status != "completed":
                return "failed", line + " पूरे काम की पुष्टि नहीं हुई। दोहराने से पहले आउटपुट जाँचें।"
            if len(self.steps)>1:
                return "failed", line + " अन्य चरणों की स्वतंत्र पुष्टि बाकी है।"
            return "completed", line + " सामग्री की पुष्टि अलग है।"
        if self.failed and self.steps:
            return "failed", "एक या अधिक चरणों की पुष्टि नहीं हुई। पिछला परिणाम जाँचें।"
        if _UNCERTAIN.search(report):
            return "failed", "अपुष्ट जानकारी · विश्वसनीय स्रोत से मिलाएँ।\n" + report
        return status, report
