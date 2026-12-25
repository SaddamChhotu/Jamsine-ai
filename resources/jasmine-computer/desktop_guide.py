"""Read-only desktop guide. One local request, one marker, no input executor."""
import ctypes
import json
import os
from pathlib import Path
import queue
import re
import sys
import threading
import time
from typing import NamedTuple


class Unavailable(Exception):
    pass


class Target(NamedTuple):
    window: tuple
    runtime: tuple
    control_type: int
    rect: tuple
    monitor: tuple
    dpi: int
    host: tuple = ()

    @property
    def point(self):
        l,t,r,b = self.rect
        return (l+r)//2, (t+b)//2


def unique(items):
    if not items:
        raise Unavailable("missing")
    if len(items) != 1:
        raise Unavailable("ambiguous")
    return items[0]


def inside(rect, bounds):
    x,y,r,b = rect
    l,t,u,v = bounds
    return (all(type(n) is int for n in rect + bounds)
            and l <= x < r <= u and t <= y < b <= v and r-x >= 4 and b-y >= 4)


def validate_request(data):
    if not isinstance(data,dict) or set(data) != {"title","name","owner"}:
        raise Unavailable("invalid")
    for key in ("title","name"):
        value=data[key]
        if (not isinstance(value,str) or not 1 <= len(value) <= 160 or value != value.strip()
                or re.search(r'["\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]',value)):
            raise Unavailable("invalid")
    if type(data["owner"]) is not int or not 0 < data["owner"] < 2**32:
        raise Unavailable("invalid")
    return data


# Same deny expressions as runner.py, without importing the action engine.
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

# Only exact app aliases backed by the actual executable, never a substring.
# Keep the full caption in the identity so changing document/tab invalidates it.
_APP_CAPTIONS = {
    "Chrome": ("Google Chrome", "chrome.exe"),
    "Edge": ("Microsoft Edge", "msedge.exe"),
    "Notepad": ("Notepad", "notepad.exe"),
    "VS Code": ("Visual Studio Code", "code.exe"),
    "Word": ("Word", "winword.exe"),
    "Excel": ("Excel", "excel.exe"),
    "Paint": ("Paint", "mspaint.exe"),
    "Settings": ("Settings", "applicationframehost.exe"),
}


def _caption_matches(request, caption):
    if request == caption:
        return True
    alias = _APP_CAPTIONS.get(request)
    return bool(alias and (caption == alias[0] or caption.endswith(" - " + alias[0])))


def _check_app(request, exe):
    alias = _APP_CAPTIONS.get(request)
    if alias and exe != alias[1]:
        raise Unavailable("unsafe")


def window_key(title, owner):
    import win32gui as win
    import win32process
    import win32api
    import win32con

    matches=[]
    def collect(hwnd, _):
        if win.IsWindowVisible(hwnd):
            caption=win.GetWindowText(hwnd)
            if _caption_matches(title,caption):
                matches.append((hwnd,caption))
        return True
    win.EnumWindows(collect, None)
    hwnd,caption=unique(matches)
    _,pid=win32process.GetWindowThreadProcessId(hwnd)
    if (not pid or pid in (owner,os.getpid()) or win.IsIconic(hwnd)
            or not win.IsWindowEnabled(hwnd) or win.GetWindowText(hwnd)!=caption):
        raise Unavailable("unsafe")
    cloaked=ctypes.c_uint()
    if (ctypes.windll.dwmapi.DwmGetWindowAttribute(ctypes.c_void_p(hwnd),14,
            ctypes.byref(cloaked),ctypes.sizeof(cloaked))!=0 or cloaked.value):
        raise Unavailable("unsafe")
    handle=win32api.OpenProcess(win32con.PROCESS_QUERY_LIMITED_INFORMATION,False,pid)
    try:
        size=ctypes.c_uint(1024)
        path=ctypes.create_unicode_buffer(size.value)
        if not ctypes.windll.kernel32.QueryFullProcessImageNameW(
                ctypes.c_void_p(int(handle)),0,path,ctypes.byref(size)):
            raise Unavailable("unsafe")
        exe=os.path.basename(path.value).casefold()
        if exe=="applicationframehost.exe" and os.path.normcase(path.value)!=os.path.normcase(
                os.path.join(win32api.GetSystemDirectory(),"ApplicationFrameHost.exe")):
            raise Unavailable("unsafe")
    finally:
        handle.Close()
    _check_app(title,exe)
    if (not exe or exe=="jasmine ai.exe" or _SENSITIVE_FG_PROC_RE.match(exe)
            or _SENSITIVE_FG_RE.search(caption)):
        raise Unavailable("unsafe")
    return hwnd,pid,exe,win.GetClassName(hwnd),caption,win.GetWindowRect(hwnd)


def calculator_child(window, pid, point):
    """Only a verified Windows Calculator CoreWindow inside the real system frame."""
    import win32api
    import win32gui as win
    import win32process
    hit=win.WindowFromPoint(point)
    if (not hit or not win.IsChild(window[0],hit)
            or ctypes.windll.user32.GetAncestor(hit,2)!=window[0]
            or win.GetClassName(hit)!="Windows.UI.Core.CoreWindow"
            or not win.IsWindowVisible(hit) or not win.IsWindowEnabled(hit)
            or win32process.GetWindowThreadProcessId(hit)[1]!=pid):
        raise Unavailable("unsafe")
    handle=win32api.OpenProcess(0x1000,False,pid)
    try:
        size=ctypes.c_uint(256)
        family=ctypes.create_unicode_buffer(size.value)
        if (ctypes.windll.kernel32.GetPackageFamilyName(ctypes.c_void_p(int(handle)),
                ctypes.byref(size),family)!=0 or family.value!="Microsoft.WindowsCalculator_8wekyb3d8bbwe"):
            raise Unavailable("unsafe")
        return hit,pid,family.value
    finally:
        handle.Close()


def check_host(target):
    if target.host and calculator_child(target.window,target.host[1],target.point)!=target.host:
        raise Unavailable("stale")


def monitors():
    import win32api
    result=[]
    for handle,_,rect in win32api.EnumDisplayMonitors():
        x,y=ctypes.c_uint(),ctypes.c_uint()
        if (ctypes.windll.shcore.GetDpiForMonitor(ctypes.c_void_p(int(handle)),0,
                ctypes.byref(x),ctypes.byref(y))!=0 or x.value!=y.value or not 96<=x.value<=480):
            raise Unavailable("unsafe")
        result.append((tuple(rect),x.value))
    return result


def _display_for(rect, displays):
    """The entire physical rectangle must touch exactly one usable display."""
    if not inside(rect,rect):
        raise Unavailable("unsafe")
    x,y,r,b=rect
    found=None
    for bounds,dpi in displays:
        if (not inside(bounds,bounds) or type(dpi) is not int or not 96<=dpi<=480):
            raise Unavailable("unsafe")
        l,t,u,v=bounds
        # Windows RECT uses exclusive right/bottom edges. A second display
        # overlapping even part of the target makes its scale ambiguous.
        if x<u and l<r and y<v and t<b:
            if found is not None or not inside(rect,bounds):
                raise Unavailable("unsafe")
            found=bounds,dpi
    if found is None:
        raise Unavailable("unsafe")
    return found


def _layer_matches(target, expected, actual, dpi):
    return actual==expected and dpi==target.dpi and inside(actual,target.monitor)


def resolve(data, automation, Element):
    """Same PID or verified hosted Calculator, exact accessible name, no value/text patterns, no first-match fallback."""
    import target_guard
    title,name,owner=data["title"],data["name"],data["owner"]
    window=window_key(title,owner)
    hwnd,pid=window[:2]
    root=automation.iuia.ElementFromHandle(hwnd)
    if root.CurrentProcessId!=pid or root.CurrentNativeWindowHandle!=hwnd:
        raise Unavailable("stale")
    matches=root.FindAll(automation.tree_scope["descendants"],automation.build_condition(title=name))
    if matches.Length != 1:
        raise Unavailable("missing" if not matches.Length else "ambiguous")
    control=matches.GetElement(0)
    provider=control.CurrentProcessId
    hosted=provider!=pid
    if hosted and (not provider or provider in (owner,os.getpid()) or
                   window[2:4]!=("applicationframehost.exe","ApplicationFrameWindow")):
        raise Unavailable("unsafe")
    if (control.CurrentName!=name or control.CurrentIsPassword
            or control.CurrentIsOffscreen or not control.CurrentIsEnabled or not control.CurrentIsControlElement):
        raise Unavailable("unsafe")
    identity=tuple(control.GetRuntimeId() or ())
    if not identity:
        raise Unavailable("unsafe")
    bounds=control.CurrentBoundingRectangle
    rect=bounds.left,bounds.top,bounds.right,bounds.bottom
    if not inside(rect,window[-1]):
        raise Unavailable("unsafe")
    target=Target(window,identity,control.CurrentControlType,rect,*_display_for(rect,monitors()))
    target_guard.check_point(hwnd,*target.point)
    if hosted:
        target=target._replace(host=calculator_child(window,provider,target.point))
    hit=Element.from_point(*target.point).element
    if (hit.CurrentProcessId!=provider or tuple(hit.GetRuntimeId() or ())!=identity
            or not automation.iuia.CompareElements(control,hit)
            or window_key(title,owner)!=window):
        raise Unavailable("stale")
    check_host(target)
    current=hit.CurrentBoundingRectangle
    if (current.left,current.top,current.right,current.bottom)!=rect or hit.CurrentName!=name:
        raise Unavailable("stale")
    return target


# Never let a stalled provider keep a previously valid pointer on screen.
FRESH=0.55
SHOW_FOR=5.0


def guide_art(target, style, pointer):
    """Return RGBA tile, physical origin and edge checks. Never draw supplied text."""
    if style not in ("smart","pointer","outline","note") or type(target.dpi) is not int or not 96<=target.dpi<=480:
        raise Unavailable("unsafe")
    limits=(target.monitor,target.window[-1])
    if not all(inside(target.rect,box) for box in limits):
        raise Unavailable("unsafe")
    scale=target.dpi/96
    arrow,tip=pointer(scale)
    cx,cy=target.point
    px,py=cx-tip,cy-tip
    if not all(inside((px,py,px+arrow.width,py+arrow.height),box) for box in limits):
        raise Unavailable("unsafe")
    l,t,r,b=target.rect
    width,height=r-l,b-t
    stroke=max(2,round(2*scale))
    # Small and very large controls keep the original marker. Avoid creating
    # a screen-sized surface or clipping the pointer to fit the control.
    if (style=="pointer" or width>1024 or height>512 or min(width,height)<8*stroke or
            px+arrow.width+stroke>r or py+arrow.height+stroke>b):
        return arrow,(px,py),()
    from PIL import Image, ImageDraw, ImageFont
    tile=Image.new("RGBA",(width,height))
    pen=ImageDraw.Draw(tile)
    radius=min(round(8*scale),min(width,height)//4)
    # A stationary two-tone perimeter is distinct from a click ripple.
    pen.rounded_rectangle((0,0,width-1,height-1),radius,outline="#08232b",width=stroke+2)
    pen.rounded_rectangle((1,1,width-2,height-2),radius-1,outline="#69eed8",width=stroke)
    if style in ("smart","note"):
        # Local UIA roles only. Never paint a control's name, value or instructions
        # from a page. Keep the middle third clear for the actual control label.
        role={50000:"BUTTON",50002:"CHECKBOX",50003:"COMBO",50004:"FIELD",
              50007:"ITEM",50011:"MENU ITEM",50013:"RADIO",50015:"SLIDER",
              50019:"TAB"}.get(target.control_type,"GUIDE")
        try:
            font=ImageFont.truetype("segoeuib.ttf",round(10*scale))
            pad=round(5*scale)
            box=pen.textbbox((0,0),role,font=font)
            bw,bh=box[2]-box[0]+2*pad,box[3]-box[1]+2*pad
            if bw+pad<=width//3 and bh+2*pad<=height:
                pen.rounded_rectangle((pad,pad,pad+bw-1,pad+bh-1),pad,fill="#69eed8")
                pen.text((2*pad-box[0],2*pad-box[1]),role,font=font,fill="#07282a")
        except OSError:
            pass  # The outline and hotspot do not depend on this font.
    tile.alpha_composite(arrow,(px-l,py-t))
    corners=tuple((x,y) for x in (l+radius,r-radius-1) for y in (t+radius,b-radius-1))
    return tile,(l,t),corners


def samples(data, channel, stopped):
    try:
        import pythoncom
        pythoncom.CoInitialize()
        try:
            from pywinauto.uia_element_info import UIAElementInfo
            from pywinauto.uia_defines import IUIA
            automation=IUIA()
            while not stopped.is_set():
                start=time.monotonic()
                current=resolve(data,automation,UIAElementInfo)
                checked=time.monotonic()
                if checked-start>FRESH:
                    raise Unavailable("stale")
                channel.put((checked,current))
                if stopped.wait(.08):
                    return
        finally:
            pythoncom.CoUninitialize()
    except Unavailable as exc:
        channel.put((0,str(exc)))
    except Exception:
        channel.put((0,"unsafe"))


def observe(channel, stopped, draw, alive, clock=time.monotonic):
    start=clock()
    locked=shown=last=None
    while not stopped.is_set():
        if not alive():
            return "stale"
        now=clock()
        if shown is not None and now-last>FRESH:
            return "stale"
        if shown is not None and now-shown>=SHOW_FOR:
            return "shown"
        if shown is None and now-start>5:
            return "timeout"
        try:
            sampled,target=channel.get(timeout=.025)
        except queue.Empty:
            continue
        if isinstance(target,str):
            return target if locked is None else "stale"
        if clock()-sampled>FRESH or (last is not None and sampled<=last):
            return "stale"
        last=sampled
        if locked is None:
            locked=target
            continue
        if target!=locked:
            return "stale"
        if shown is None:
            if stopped.is_set() or not alive() or clock()-last>FRESH:
                return "stale"
            draw(target)
            shown=clock()
    return "stopped"


def run(data, stopped):
    import win32gui as win
    import win32process
    import win32api
    last_input=win32api.GetLastInputInfo()
    import overlay_hud as hud
    from esc_guard import EscGuard
    import target_guard
    import msvcrt
    pipe=ctypes.c_void_p(msvcrt.get_osfhandle(0))
    def revoked():
        available=ctypes.c_uint()
        return (not ctypes.windll.kernel32.PeekNamedPipe(pipe,None,0,None,ctypes.byref(available),None)
                or available.value!=0)

    if revoked():
        return "stopped"
    user=ctypes.windll.user32
    user.GetThreadDpiAwarenessContext.restype=ctypes.c_void_p
    user.GetAwarenessFromDpiAwarenessContext.argtypes=[ctypes.c_void_p]
    user.GetDpiForWindow.argtypes=[ctypes.c_void_p]
    if user.GetAwarenessFromDpiAwarenessContext(user.GetThreadDpiAwarenessContext())!=2:
        return "unsafe"
    foreground=win.GetForegroundWindow()
    if not foreground or win32process.GetWindowThreadProcessId(foreground)[1]!=data["owner"]:
        return "unsafe"
    guard=EscGuard(stopped.set,stopped.set)
    channel=queue.Queue()
    layer=None
    layer_rect=None
    active=None
    edges=()
    style=os.environ.get("JASMINE_GUIDE_STYLE","pointer")

    def alive():
        win.PumpWaitingMessages()
        if revoked():
            raise Unavailable("stopped")
        if not guard.armed or win.GetForegroundWindow()!=foreground:
            return False
        if active:
            hwnd,pid=active.window[:2]
            if (not win.IsWindowVisible(hwnd) or win.IsIconic(hwnd) or not win.IsWindowEnabled(hwnd)
                    or win.GetWindowRect(hwnd)!=active.window[-1] or win.GetWindowText(hwnd)!=active.window[-2]
                    or win32process.GetWindowThreadProcessId(hwnd)[1]!=pid
                    or not win.IsWindowVisible(layer.hwnd)
                    or not _layer_matches(active,layer_rect,win.GetWindowRect(layer.hwnd),
                                          user.GetDpiForWindow(layer.hwnd))):
                return False
            try:
                target_guard.check_point(hwnd,*active.point)
                for edge in edges:
                    target_guard.check_point(hwnd,*edge)
                check_host(active)
            except target_guard.TargetLost:
                return False
        return True

    def draw(target):
        nonlocal layer,layer_rect,active,edges
        tile,(x,y),edges=guide_art(target,style,hud.Comet._pointer)
        for edge in edges:
            target_guard.check_point(target.window[0],*edge)
        layer=hud.LayeredWindow(tile.width,tile.height,x,y,click_through=True)
        layer.set_array(hud.premul(tile))
        if not layer.flush(x=x,y=y):
            raise Unavailable("unsafe")
        # UIA sampled before allocation. Recheck both monitor assignments
        # and the actual hidden HWND before exposing a single frame.
        layer_rect=(x,y,x+tile.width,y+tile.height)
        displays=monitors()
        if (any(_display_for(rect,displays)!=(target.monitor,target.dpi)
                for rect in (target.rect,layer_rect))
                or not _layer_matches(target,layer_rect,win.GetWindowRect(layer.hwnd),
                                      user.GetDpiForWindow(layer.hwnd))):
            raise Unavailable("stale")
        if window_key(data["title"],data["owner"])!=target.window:
            raise Unavailable("stale")
        target_guard.check_point(target.window[0],*target.point)
        check_host(target)
        if not alive() or stopped.is_set():
            raise Unavailable("stopped")
        layer.show()
        active=target
        if not alive():
            raise Unavailable("stale")

    try:
        if not guard.arm():
            return "unsafe"
        if win32api.GetLastInputInfo()!=last_input:
            return "stopped"
        threading.Thread(target=samples,args=(data,channel,stopped),daemon=True).start()
        return observe(channel,stopped,draw,alive)
    finally:
        stopped.set()
        try:
            if layer:
                try:
                    layer.hide()
                finally:
                    layer.destroy()
        finally:
            guard.disarm()


def main():
    stopped=threading.Event()
    try:
        # One bounded JSON line over a private pipe. Closing it revokes the guide.
        raw=sys.stdin.buffer.readline(4097)
        if len(raw)>4096 or not raw.endswith(b"\n"):
            return "invalid"
        data=validate_request(json.loads(raw))
        return run(data,stopped)
    except Unavailable as exc:
        return str(exc)
    except Exception:
        return "unsafe"


if __name__=="__main__":
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    outcome=main()
    print(outcome,flush=True)
