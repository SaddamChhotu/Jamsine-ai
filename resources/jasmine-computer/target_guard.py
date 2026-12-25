"""Local-only task identity checks shared by the two Windows input drivers."""
import hashlib
import re


# The same display-only boundary protects spoken tasks and the S3 worker.
_DISPLAY = re.compile(
    r"(?<![\w\u0900-\u097f])(?:(?:sirf|sirph|bas|keval|siraf|सिर्फ़?|केवल|बस|only|just)\s+(?:dekho|dekhna|dikha(?:o|na|iye| do)|दिखा(?:ओ|ना|एँ| दो|इए)|देखो|देखना|show|point|highlight|look)|(?:point|highlight|पॉइंट|पॉइन्ट|प्वाइंट|हाइलाइट)\s+(?:karo|kar do|karna|करो|करें|करना|कर दो)|(?:show|point|highlight)[ -]only|(?:point (?:to|at|out)|show me where|where (?:is|are) .{1,150} (?:in|on) .{1,150}|(?:mein|में|me) .{1,150} (?:kahan|kaha|कहाँ|कहां) (?:hai|है)|where (?:is|are).{0,75}(?:button|control|icon)|highlight (?:the )?.{0,70}(?:button|control|icon))|(?:do not|don['’]?t|never|no|without|bina|बिना|मत)\s+(?:click(?:ing)?|tap(?:ping)?|press(?:ing)?|क्लिक|दबा|दबाए|दबाना|टैप)|(?:click|tap|press|dabana|dabao|क्लिक|दबाना|दबाओ|टैप)\s+(?:mat|nahi|nahin|na|मत|नहीं|न)|(?:button|control|बटन|कंट्रोल).{0,60}(?:kaha[n]? hai|कहाँ है|कहां है|dikh[aā]o|दिखाओ)|(?:show|dikhao|दिखाओ)\s+(?:me\s+)?(?:the\s+)?.{0,65}(?:button|control|बटन|कंट्रोल)|(?:show|dikhao|दिखाओ)\s+(?:me\s+)?(?:calculator|कैलकुलेटर)\s+\S+|(?:do not|don['’]?t|never|no|without|बिना|bina)[ -]+(?:touch(?:ing)?|interact(?:ing|ion)?|control(?:ling)?|chang(?:e|ing)|mov(?:e|ing)|operat(?:e|ing)|doing anything|do anything|tak(?:e|ing) (?:any )?action|actions?|clicks?|input|छुए|छूना|छूए|दबाए)|(?:मत|न|mat|nahi|na)\s+(?:छूना|छुओ|छुएँ|छूएं|छेड़ना|छेड़ो|दबाना|दबाओ|touch|chhuo|chuna|chhuna|chhedna|badalna|hilana)|(?:touch|chhuo|chuna|chhuna|छूना|छुओ|छू|छेड़ना|छेड़ो|छेड़|बदलना|हिलाना|दबा|दबाएं|दबाएँ|दबाइए|क्लिक करना)\s+(?:mat|nahi|na|मत|नहीं|न)|(?:कुछ भी|कुछ|कोई कार्रवाई|कोई एक्शन|kuch bhi|kuch|koi action)\s+(?:भी )?(?:नहीं|मत|न|nahi|mat|na)|(?:sirf|सिर्फ़?|केवल|only|just)\s+.{1,65}\s+(?:dikhao|दिखाओ|दिखाना|दिखाइए|दिखा दो)|(?:tell me where|where (?:can i|do i) find).{0,70}(?:button|icon|control)|(?:कहाँ|कहां|kahan|kaha)\s+(?:है|hai)\s+(?:बटन|button)|no[- ]interaction|read[- ]only (?:guide|mode|request)|look[- ]only)(?![\w\u0900-\u0963])",
    re.I,
)


_UNCLEAR = re.compile(r"(?:(?:please |jasmine )?(?:open|launch|click|focus|switch to|press|select|move to) .{1,96} (?:or|ya|या) .{1,96}|.{1,96} (?:or|ya|या) .{1,96} (?:kholo|karo|खोलो|करो|दबाओ)|(?:click|tap|press)(?: it| this| that| there)?|(?:click|क्लिक) (?:karo|करो)|(?:open|click|press) (?:this|that|it|there)(?: one| button)?|(?:wahan|wahaan|yahan|वहाँ|वहां|यहाँ|यहां|इस पर|उस पर) (?:pe |पर )?(?:click|क्लिक|tap|टैप)(?: karo| करो| कर दो| करिए| करें)?|(?:इसे|उसे|isko|usko) (?:खोलो|kholo))[.!?।]?", re.I)


def guide_only(text):
    import unicodedata
    if not isinstance(text, str):
        return False
    normalized = re.sub(r"[\u200b-\u200f\ufeff]", "", unicodedata.normalize("NFKC", text))
    line = " ".join(normalized.split())
    return bool(re.match(r"^(?:(?:please|jasmine)[ ,]+)?/guide(?:\s|$)", line, re.I) or _DISPLAY.search(line) or _UNCLEAR.fullmatch(line))


class TargetLost(RuntimeError):
    def __init__(self):
        super().__init__("Window or selected file changed or could not be verified. Task paused.")


def _explorer_key(windows, hwnd):
    # Multiple Win11 tabs may report the same HWND. Do not guess the active tab.
    views = [w for w in windows if int(w.HWND) == hwnd]
    if len(views) != 1:
        raise TargetLost()
    view = views[0].Document
    folder = view.Folder.Self.Path
    selected = view.SelectedItems()
    count = int(selected.Count)
    if not folder or not 0 <= count <= 512:
        raise TargetLost()
    paths = [selected.Item(i).Path for i in range(count)]
    if not all(paths):
        raise TargetLost()
    # Never send names or paths to the HUD, transcript, model, or disk.
    key = "\0".join([folder, *sorted(paths)])
    return count, hashlib.sha256(key.encode("utf-8", "surrogatepass")).digest()


def identity(hwnd):
    import win32gui
    import win32process
    try:
        if not hwnd or hwnd != win32gui.GetForegroundWindow():
            raise TargetLost()
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        kind = win32gui.GetClassName(hwnd)
        rect = win32gui.GetWindowRect(hwnd)
        title = win32gui.GetWindowText(hwnd)
        selection = None
        if kind in ("CabinetWClass", "ExploreWClass"):
            import pythoncom
            from win32com.client import dynamic
            pythoncom.CoInitialize()
            try:
                selection = _explorer_key(dynamic.Dispatch("Shell.Application").Windows(), hwnd)
            finally:
                pythoncom.CoUninitialize()
        if not pid or not kind or hwnd != win32gui.GetForegroundWindow():
            raise TargetLost()
        return hwnd, pid, kind, rect, title, selection
    except Exception:
        raise TargetLost() from None


def require_selection(task):
    return bool(re.search(
        r"\b(?:selected|highlighted|chosen|select ki(?:ya|ye| hui)|chuni hui)\s+(?:files?|folders?|items?|documents?)\b"
        r"|(?:चुनी|चयनित|सेलेक्ट की|चुने)(?: हुई| हुए)?\s*(?:फ़?ाइल|फ़?ोल्डर|दस्तावेज़?)",
        task or "", re.I))


def check_selection(target, task):
    if require_selection(task) and (not target or not target[-1] or not target[-1][0]):
        raise TargetLost()


def check_point(hwnd, x, y):
    import win32gui
    try:
        hit = win32gui.WindowFromPoint((round(x), round(y)))
        if not hit or (hit != hwnd and not win32gui.IsChild(hwnd, hit)):
            raise TargetLost()
    except Exception:
        raise TargetLost() from None


def check_pointer(target, name, args, kwargs, position):
    """Refuse a click on a neighbouring or overlapping window even if focus did not move."""
    if name not in ("click", "rightClick", "middleClick", "doubleClick", "tripleClick",
                    "mouseDown", "moveTo", "dragTo", "moveRel", "move", "dragRel",
                    "drag", "scroll", "hscroll", "vscroll"):
        return
    offset = 1 if name.endswith("scroll") else 0
    relative = name in ("moveRel", "move", "dragRel", "drag")
    point = []
    for i, axis in enumerate(("x", "y")):
        key = axis + "Offset" if relative else axis
        v = args[offset+i] if len(args) > offset+i else kwargs.get(key)
        if v is None:
            v = 0 if relative else position[i]
        import math
        if type(v) not in (float, int) or not math.isfinite(v) or not float(v).is_integer():
            raise TargetLost()
        point.append(v + position[i] if relative else v)
    if name.startswith("drag"):
        check_point(target[0], *position)
    check_point(target[0], *point)


def evidence(before, after):
    """Ignore a blinking caret and image noise. Visual change alone cannot certify success."""
    from PIL import ImageChops
    if before.size != after.size:
        return False
    change = ImageChops.difference(before.convert("RGB"), after.convert("RGB")).convert("L")
    return sum(change.histogram()[36:]) >= 48


def persistent_change(before, first, current):
    """Require the same changed pixels to survive, not unrelated later motion."""
    from PIL import ImageChops
    if first.size != before.size or current.size != before.size:
        return False
    base = before.convert("RGB")
    initial = first.convert("RGB")
    change = ImageChops.difference(base, initial).convert("L").point(lambda v: 255 if v >= 36 else 0)
    drift = ImageChops.difference(initial, current.convert("RGB")).convert("L")
    return sum(drift.histogram(mask=change)[:18]) >= 48


def confirmed(sections):
    verdict = sections.get("previous action verification", "").strip()
    scene = sections.get("screenshot analysis", "").strip()
    if (not scene or not re.match(r"^VERIFIED:\s*\S.{7,}", verdict)
            or re.search(r"\b(?:failed|unverified|unchanged|unsuccessful|uncertain|not (?:visible|confirmed|selected|completed|saved)|still pending|try again)\b|असफल|पुष्टि नहीं", scene, re.I)):
        return False
    return not re.search(r"\b(?:not|no|failed?|unsuccessful|unverified|incomplete|cannot|unclear|uncertain|pending|partial|missing|unable|unchanged|didn.t)\b|नहीं|अधूर", verdict, re.I)


# Selection checks for S3 only. Never include UIA names or user instructions
# in events, exceptions or diagnostics. All automation reads are local.
_ROW_TYPES = frozenset(("ListItem", "DataItem", "TreeItem"))
_ROW_INTENT = re.compile(
    r"\b(?:row|record(?!\s+(?:a|the|my|audio|video|screen)\b)|list\s*(?:item|entry|target)|tree\s*(?:item|node)|"
    r"(?:select|choose|pick)\s+(?:the\s+)?(?:item|entry|option)|pankti|qat[ae]r)\b"
    r"""|(?:select|choose|pick)\s+["“‘']|पंक्ति|रिकॉर्ड(?!\s+कर)|लिस्ट\s*(?:में|से|आइटम)|सूची\s*(?:में|से|आइटम)""", re.I)


def _canonical(value):
    import unicodedata
    return " ".join(unicodedata.normalize("NFC", value).casefold().split())


def _requested_label(task, labels):
    """Anchor to one user-provided label, never the planner's own claim."""
    instruction = _canonical(task)
    quotes = re.findall(r"""["“‘']([^"“”‘’']+)["”’']""", instruction)
    wanted = set(map(_canonical, quotes))
    if len(wanted) > 1:
        raise TargetLost()
    matches = []
    for text in labels:
        name = _canonical(text)
        if not name or len(name) > 512:
            raise TargetLost()
        if wanted:
            match = name in wanted
        else:
            # Bare integers can be ordinal positions, not item identities.
            match = (not name.isdecimal() and name not in {'row', 'item', 'list', 'record', 'select',
                     'click', 'choose', 'पंक्ति', 'सूची', 'चुनो'} and re.search(
                r"(?<![\w.-])" + re.escape(name) + r"(?![\w.-])", instruction))
        if match:
            matches.append(name)
    if len(matches) != 1:
        raise TargetLost()
    return matches[0]


def _row_details(node, target, point, selected):
    """Read one row and its accessible siblings. No UI writes or focus changes."""
    row = None
    for _ in range(24):
        if node is None or not node.control_type:
            raise TargetLost()
        if row is None and node.control_type in _ROW_TYPES:
            row = node
        if node.handle == target[0]:
            break
        node = node.parent
    else:
        raise TargetLost()
    if row is None:
        return None
    group = row.parent
    if group is None or not row.enabled or not row.visible:
        raise TargetLost()
    rect = row.rectangle
    if point and not (rect.left <= point[0] < rect.right and rect.top <= point[1] < rect.bottom):
        raise TargetLost()
    item_id = tuple(row.runtime_id or ())
    group_id = tuple(group.runtime_id or ())
    if not item_id or not group_id or not row.process_id:
        raise TargetLost()
    peers = group.children()
    if not peers or len(peers) > 256:
        raise TargetLost()
    names = []
    found = 0
    name = _canonical(row.name)
    for peer in peers:
        if not peer.control_type:
            raise TargetLost()
        if peer.control_type not in _ROW_TYPES:
            continue
        label = _canonical(peer.name)
        names.append(label)
        if tuple(peer.runtime_id or ()) == item_id:
            if label != name:
                raise TargetLost()
            found += 1
    if found != 1:
        raise TargetLost()
    if point:
        # Enumerating siblings may have taken time. Refuse a moved row.
        latest = row.rectangle
        if (not (latest.left <= point[0] < latest.right and latest.top <= point[1] < latest.bottom)
                or _canonical(row.name) != name or tuple(row.runtime_id or ()) != item_id):
            raise TargetLost()
    key = (row.process_id, group_id, item_id, row.control_type, name, row.automation_id)
    return key, name, names, bool(selected(row))


def _read_row(target, point):
    """Resolve a click or the keyboard focus in this foreground HWND."""
    try:
        import pythoncom
        pythoncom.CoInitialize()
        try:
            from pywinauto.uia_element_info import UIAElementInfo
            from pywinauto.uia_defines import IUIA, get_elem_interface
            if point is None:
                element = IUIA().iuia.GetFocusedElement()
                if not element:
                    raise TargetLost()
                node = UIAElementInfo(element)
            else:
                node = UIAElementInfo.from_point(*point)
            return _row_details(node, target, point, lambda row:
                                get_elem_interface(row.element, "SelectionItem").CurrentIsSelected)
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        raise TargetLost() from None


def _named_button(target, name, point):
    """Read-only. Resolve one exact accessible name in the foreground process."""
    try:
        import pythoncom
        pythoncom.CoInitialize()
        try:
            from pywinauto.uia_element_info import UIAElementInfo
            from pywinauto.uia_defines import IUIA
            hwnd, pid = target[:2]
            api = IUIA()
            root = api.iuia.ElementFromHandle(hwnd)
            if root.CurrentNativeWindowHandle != hwnd or root.CurrentProcessId != pid:
                raise TargetLost()
            items = root.FindAll(api.tree_scope["descendants"], api.build_condition(title=name))
            if items.Length != 1:
                raise TargetLost()
            el = items.GetElement(0)
            hit = UIAElementInfo.from_point(*point)
            ident = tuple(el.GetRuntimeId() or ())
            box = el.CurrentBoundingRectangle
            bounds = box.left, box.top, box.right, box.bottom
            if (not ident or hit.control_type != "Button" or el.CurrentProcessId != pid
                    or el.CurrentName != name or el.CurrentIsOffscreen or el.CurrentIsPassword
                    or not el.CurrentIsEnabled or not api.iuia.CompareElements(el, hit.element)
                    or not (box.left <= point[0] < box.right and box.top <= point[1] < box.bottom)):
                raise TargetLost()
            return ident, bounds
        finally:
            pythoncom.CoUninitialize()
    except Exception:
        raise TargetLost() from None


class RowProof:
    """Task-scoped identity and selection evidence, separate from model text."""
    def __init__(self, task):
        self.task = task
        self.required = bool(_ROW_INTENT.search(task))
        self.navigated = False
        self.key = self.point = None
        # A single named button request is not permission for repeated or
        # substitute actions. This only narrows already-authorized tasks.
        match = re.fullmatch(
            r'(?:please\s+)?(?:click\s+(?:the\s+)?["“]([^"“”]+)["”]\s+button|'
            r'["“]([^"“”]+)["”]\s+(?:बटन|button)\s+(?:पर\s+|par\s+)?(?:क्लिक|click)\s+(?:करो|karo))[.!।]?',
            task.strip(), re.I)
        self.button = (match[1] or match[2]) if match else None
        self.spent = False

    def before(self, target, name, args, kwargs, position):
        if self.button:
            if (self.spent or name != "click" or len(args) > 2 or
                    set(kwargs) - {"x", "y", "button", "clicks", "interval", "duration"} or
                    kwargs.get("button", "left") != "left" or kwargs.get("clicks", 1) != 1
                    or kwargs.get("duration", 0) != 0):
                raise TargetLost()
            self.spent = True
            point = tuple(round(args[i] if i < len(args) else kwargs.get(k, position[i]))
                          for i, k in enumerate(("x", "y")))
            first = _named_button(target, self.button, point)
            if first != _named_button(target, self.button, point):
                raise TargetLost()
        if self.key is not None:
            self.verify(target)
        if name in ("click", "doubleClick", "tripleClick", "rightClick", "middleClick"):
            xy = [args[i] if i < len(args) else kwargs.get(k) for i, k in enumerate(("x", "y"))]
            point = tuple(round(position[i] if v is None else v) for i, v in enumerate(xy))
            result = _read_row(target, point)
            if result is None:
                if self.required and self.key is None:
                    raise TargetLost()
                return
            key, label, names, _ = result
            if (label != _requested_label(self.task, names) or
                    (self.key is not None and key != self.key)):
                raise TargetLost()
            self.key, self.point = key, point
        elif self.key is not None and name in (
                "hotkey", "press", "write", "typewrite", "keyDown", "clipboard"):
            # A selected row under the old click can outlive keyboard focus.
            # Keyboard-only proofs already read focus in verify() above.
            if self.point is not None:
                self._verify_row(target, None)
        elif name in ("hotkey", "press") and len(args) == 1 and args[0] in (
                "up", "down", "left", "right", "tab", "home", "end", "pageup", "pagedown"):
            self.navigated = True
        elif name not in ("scroll", "vscroll", "hscroll") and self.key is None:
            self.verify(target, final=True)

    def verify(self, target, final=False):
        if self.key is None and not (final and (self.required or self.navigated)):
            return
        self._verify_row(target, self.point)

    def _verify_row(self, target, point):
        result = _read_row(target, point)
        if result is None:
            if self.key is None and not self.required:
                return
            raise TargetLost()
        key, label, names, selected = result
        if (not selected or label != _requested_label(self.task, names)
                or (self.key is not None and key != self.key)):
            raise TargetLost()
        self.key = key


class ButtonProof:
    """One local, one-use confirmation for a trusted control adapter.

    The observer must supply (window identity, child identity, bounds, label,
    notification count). Nothing here accepts model output or IPC approvals.
    A failed check consumes the attempt. No automatic retry after dispatch.
    """
    def __init__(self, task, point, observe, ready, before, after):
        import threading
        import time
        self._lock = threading.Lock()
        self._phase = "new"
        self._clock = time.monotonic
        self._task = task
        self._task_id = task.id
        self._instruction = task.text
        self._point = tuple(point)
        self._observe = observe
        self._ready = ready
        self._before = before
        self._after = after
        self._until = self._clock() + 30

    def _check(self):
        if (self._task.id != self._task_id or self._task.text != self._instruction or
                not self._task.overlay or
                self._ready() is not True or self._task.stop.is_set() or self._clock() >= self._until):
            raise TargetLost()

    def _read(self, label, count):
        self._check()
        window, control, bounds, text, notifications = self._observe()
        self._check()
        left, top, right, bottom = bounds
        if (not window or not control or text != label or type(notifications) is not int or
                notifications != count or right-left < 4 or bottom-top < 4 or
                any(type(v) is not int for v in (*bounds, *self._point)) or
                self._point != ((left+right)//2, (top+bottom)//2)):
            raise TargetLost()
        return window, control, tuple(bounds)

    def _consume(self, expected):
        with self._lock:
            if self._phase != expected:
                raise TargetLost()
            self._phase = "spent"

    def confirm(self, ask):
        self._consume("new")
        if (not self._task_id or not isinstance(self._instruction, str) or not self._instruction.strip() or
                not self._before or not self._after or
                self._before == self._after or guide_only(self._task.text)):
            raise TargetLost()
        self._key = self._read(self._before, 0)
        if ask() is not True or self._read(self._before, 0) != self._key:
            raise TargetLost()
        self._until = min(self._until, self._clock() + 8)
        self._phase = "confirmed"

    def recheck(self):
        if self._phase not in ("confirmed", "dispatching") or self._read(self._before, 0) != self._key:
            raise TargetLost()

    def claim(self, task, point):
        self._consume("confirmed")
        if task is not self._task or tuple(point) != self._point or self._read(self._before, 0) != self._key:
            raise TargetLost()
        self._phase = "dispatching"
        return self._key[0]

    def check_context(self):
        # Keep the same window, control and bounds throughout message delivery.
        # The label may still be transitioning; never dispatch again.
        self._check()
        window, control, bounds, _, count = self._observe()
        self._check()
        if (self._phase not in ("dispatching", "spent") or
                (window, control, tuple(bounds)) != self._key or
                type(count) is not int or count not in (0, 1)):
            raise TargetLost()

    def verify(self, *, settle=None):
        self._consume("dispatching")
        if self._read(self._after, 1) != self._key:
            raise TargetLost()
        if settle is not None:
            settle()
            if self._read(self._after, 1) != self._key:
                raise TargetLost()
        return 1
