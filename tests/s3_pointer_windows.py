"""Opt-in Windows integration. No planner, microphone, credentials or screenshots.
--own-button permits one own-button click. --abort-probe disables click dispatch entirely.
"""
import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
CODE = ROOT / "resources/jasmine-computer"


def check(ok, why):
    if not ok:
        raise RuntimeError(why)


def observe_test_hud():
    """Observe only the test-owned marker bitmap. Never capture the screen."""
    sys.path.insert(0,str(CODE))
    import overlay_hud as hud
    import hashlib
    app=hud.OverlayApp()
    comet=app.comet
    original=comet.frame
    shown=set()

    def report_frame(*args):
        original(*args)
        if not comet.win.visible or comet.point is None:
            return
        kind="click" if comet.ripple_t0 >= 0 else "move"
        if kind in shown:
            return
        # Top-down premultiplied BGRA from the window's own DIB after flush.
        n=comet.size
        raw=ctypes.string_at(comet.win._bits,n*n*4)
        alpha=raw[3::4]
        if kind=="click" and alpha==comet.base_pm[...,3].tobytes():
            return
        shown.add(kind)
        app.emit("test_frame", kind=kind, scale=app.S, size=n,
                 digest=hashlib.sha256(raw).hexdigest(),
                 nose=alpha[(n//2)*n+n//2], area=sum(v>32 for v in alpha))
    comet.frame=report_frame
    app.run()


PROBES = {
    "long-esc": ("rehearsal","esc","ESC NOW"),
    "long-mouse": ("rehearsal","mouse_move","MOVE MOUSE NOW"),
    "pre-esc": ("pre_move","esc","Press Esc NOW before the pointer moves"),
    "post-mouse": ("post_move","mouse_move","Move your mouse NOW"),
    "wait-esc": ("waiting","esc","Press Esc NOW"),
    "wait-key": ("waiting","keyboard","Tap Shift NOW"),
    "wait-mouse": ("waiting","mouse_move","Move your mouse NOW"),
    "control": ("control",None,"Keep hands off. Checking counter only."),
}


class ProbeBackend:
    """Only one confirmed move is reachable. No click, keyboard or fallback backend."""
    def __init__(self, gui, point, validate):
        self.position = gui.position
        self.size = gui.size
        self._move = gui.moveTo
        self.point = point
        self.validate = validate
        self.moves = self.attempts = 0

    def moveTo(self, x, y):
        check(not self.moves and (x,y)==self.point,"Unexpected move")
        self.validate()
        self.moves += 1
        self._move(x,y)

    def click(self):
        self.attempts += 1
        raise CounterReached()


class CounterReached(Exception):
    pass


def run(probe=None):
    sys.path.insert(0, str(CODE))
    import runner as r
    import hashlib
    from s3_pointer_visual_test import marker as raster
    import win32api as api
    import win32con as wc
    import win32gui as win
    import win32process
    from esc_guard import EscGuard

    task = r.Task("local-check", "Jasmine pointer test", 2, True, False)
    reason = []
    phase = "setup"
    def cue(name):
        nonlocal phase
        phase = name
        if probe:
            expected,_,text = PROBES[probe]
            show = name == expected or (expected=="rehearsal" and name in ("post_move","waiting"))
            win.SetWindowText(hint,text if show else "WAIT...")
            win.UpdateWindow(hint)
            print("phase",name,"ms",time.monotonic_ns()//1000000,flush=True)
    def stop(via):
        reason.append((via,phase,time.monotonic_ns()))
        task.stop.set()
    guard = EscGuard(lambda:stop("esc"), lambda:stop(guard.first_input))
    title = "Jasmine pointer test " + str(os.getpid())
    clicked, visible = [], threading.Event()

    def notify(hwnd, msg, w, l):
        if msg == wc.WM_COMMAND and w == 151 and l == button:
            clicked.append(True)
            win.SetWindowText(button, "Checked once")
            return 0
        if msg == wc.WM_CLOSE:
            stop("window close")
            return 0
        return win.DefWindowProc(hwnd,msg,w,l)

    wcx = win.WNDCLASS()
    wcx.hInstance = api.GetModuleHandle(None)
    wcx.lpszClassName = title
    wcx.lpfnWndProc = notify
    wcx.hbrBackground = wc.COLOR_WINDOW+1
    wcx.hCursor = win.LoadCursor(0,wc.IDC_ARROW)
    win.RegisterClass(wcx)
    w,h = r.pyautogui.size()
    ww,hh = (650,330) if probe else (400,200)
    hwnd = win.CreateWindow(title,title,wc.WS_CAPTION | wc.WS_SYSMENU,
                            (w-ww)//2,(h-hh)//2,ww,hh,0,0,wcx.hInstance,None)
    button = win.CreateWindow("BUTTON","Check once",wc.WS_VISIBLE|wc.WS_CHILD,
                              (ww-280)//2,35,260,80,hwnd,151,wcx.hInstance,None)
    if probe:
        hint = win.CreateWindow("STATIC","Ready",wc.WS_VISIBLE|wc.WS_CHILD|wc.SS_CENTER,
                                10,140,ww-40,118,hwnd,152,wcx.hInstance,None)
        font = win.LOGFONT()
        font.lfHeight, font.lfWeight, font.lfFaceName = -40, 700, "Segoe UI"
        hintfont = win.CreateFontIndirect(font)
        win.SendMessage(hint, wc.WM_SETFONT, hintfont, 1)
    point = win.ClientToScreen(button,(130,40))
    request = dict(title=title,x=point[0],y=point[1],expires=time.time()*1000+25000)
    original = None
    restored = False
    frames={}
    hud = subprocess.Popen([sys.executable,"-B","-u",str(Path(__file__).resolve()),"--marker-probe"],
          stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",
          creationflags=subprocess.CREATE_NO_WINDOW)

    hud_pid = []
    def receive():
        for line in hud.stdout:
            msg = json.loads(line)
            if msg.get("event") == "test_frame":
                frames[msg["kind"]]=msg
            if msg.get("event") == "ready":
                hud_pid.append(msg["pid"])
            if msg.get("event") == "stop":
                stop("hud_esc" if msg.get("via")=="esc" and msg.get("id")==task.id else "HUD stop")
            if msg.get("event") == "visible" and msg.get("id") == task.id:
                visible.set()
        stop("HUD closed")

    def send(**data):
        print(json.dumps(data),file=hud.stdin,flush=True)

    def state(phase,step):
        send(cmd="state",state=dict(id=task.id,phase=phase,step=step,task=task.text,maxSteps=2))

    def report(kind, **fields):
        if kind == "step":
            state("running",fields["step"])
            cue("pre_move")
        elif kind == "cursor_move":
            send(cmd=kind,**fields)
            cue("post_move")

    def own_target():
        check(win.GetForegroundWindow()==hwnd and win.WindowFromPoint(point)==button and
              win32process.GetWindowThreadProcessId(button)[1]==os.getpid(), "Target not ours")
        check(hud.poll() is None and guard.armed and not task.stop.is_set(),"Interrupted")
        check(not any(api.GetAsyncKeyState(k)&0x8000 for k in (1,2,4,16,17,18,91,92)), "Input held")

    def marker():
        found=[]
        def inspect(handle,_):
            if win32process.GetWindowThreadProcessId(handle)[1] in hud_pid and win.IsWindowVisible(handle):
                a,b,c,d=win.GetWindowRect(handle)
                print("HUD client extent/offset/style:",c-a,d-b,(a+c)//2-point[0],(b+d)//2-point[1],
                      hex(win.GetWindowLong(handle,wc.GWL_EXSTYLE)))
                if abs((a+c)//2-point[0])<=1 and abs((b+d)//2-point[1])<=1 and c-a==d-b:
                    found.append(win.GetWindowLong(handle,wc.GWL_EXSTYLE))
            return True
        win.EnumWindows(inspect,None)
        return found

    threading.Thread(target=receive,daemon=True).start()
    try:
        state("starting",0)
        check(visible.wait(12),"No visible HUD")
        print("HUD visible",flush=True)
        win.ShowWindow(hwnd,wc.SW_SHOW)
        if not win.IsWindowVisible(hwnd):
            win.ShowWindow(hwnd,wc.SW_SHOWNORMAL)
        win.UpdateWindow(hwnd)
        # Request initial activation of the test window once. No Alt emulation,
        # no retry after the guard is armed, no bypass of Windows focus policy.
        try:
            win.SetForegroundWindow(hwnd)
        except win.error:
            pass
        if os.environ.get("JASMINE_OWN_BUTTON_MANUAL_FOCUS") == "1":
            # Optional owner-assisted activation, before the normal armed
            # checks. Never retry, synthesize keys, or relax the hit test.
            selection = EscGuard(lambda:stop("physical Esc during focus selection"))
            try:
                check(selection.arm(), "Cannot watch Esc during focus selection")
                if probe and win.GetForegroundWindow()!=hwnd:
                    # Make only this fixture visible. Never steal focus or send a key.
                    win.SetWindowText(hint, "Click title bar to start")
                    win.SetWindowPos(hwnd, wc.HWND_TOPMOST,0,0,0,0,
                                     wc.SWP_NOACTIVATE|wc.SWP_NOMOVE|wc.SWP_NOSIZE)
                    print("Waiting for owner focus - title bar only", flush=True)
                deadline = time.monotonic() + (90 if probe else 15)
                while win.GetForegroundWindow()!=hwnd and time.monotonic()<deadline:
                    win.PumpWaitingMessages()
                    check(not clicked and not task.stop.is_set(), "Cancelled before focus")
                    time.sleep(.02)
                check(win.GetForegroundWindow()==hwnd and not clicked and not task.stop.is_set(),
                      "Test window was not manually focused")
            finally:
                selection.disarm()
                if probe:
                    win.SetWindowPos(hwnd, wc.HWND_NOTOPMOST,0,0,0,0,
                                     wc.SWP_NOACTIVATE|wc.SWP_NOMOVE|wc.SWP_NOSIZE)
                    win.SetWindowText(hint, "Waiting for approval")
        for _ in range(25):
            win.PumpWaitingMessages()
            time.sleep(.02)
        print("Visible:",win.IsWindowVisible(hwnd),"button:",win.IsWindowVisible(button),
              "foreground present:",bool(win.GetForegroundWindow()),"hit present:",bool(win.WindowFromPoint(point)))
        print("Own focus:",win.GetForegroundWindow()==hwnd,
              "button hit:",win.WindowFromPoint(point)==button,flush=True)
        win.PumpWaitingMessages()
        def observe():
            # Inspect only the single button owned by this process.
            check(win.IsWindowVisible(button) and win.IsWindowEnabled(button) and
                  win.GetParent(button)==hwnd and win.GetDlgItem(hwnd,151)==button and
                  win.GetClassName(button).upper()=="BUTTON" and
                  win32process.GetWindowThreadProcessId(button)[1]==os.getpid() and
                  win.WindowFromPoint(point)==button, "Control unavailable")
            target=r._pointer_target(request)
            check(target[0]==hwnd and target[1]==os.getpid(), "Wrong process or window")
            return target,button,win.GetWindowRect(button),win.GetWindowText(button),len(clicked)

        def approve():
            if probe:
                msg = ("Offline STOP test. Allow at most ONE move to this test button?\n"
                       "NO clicks. No auto-return. Only when instructed below the button:\n"
                       + PROBES[probe][2] + "\nKeep hands off until the cue.")
                caption = "Jasmine safety test - " + probe
            else:
                msg = ("Move once and click only 'Check once' in this test window?\n"
                       "Expected result: 'Checked once'. No other app. Esc stops the test.\n"
                       "After Yes, leave the mouse and keyboard untouched.")
                caption = "Jasmine pointer test - one local click"
            answer=win.MessageBox(hwnd,msg,caption,
                wc.MB_YESNO | wc.MB_DEFBUTTON2 | wc.MB_ICONQUESTION)
            if answer!=wc.IDYES or task.stop.is_set():
                return False
            check(guard.arm(),"No input guard")
            return True

        proof=r.target_guard.ButtonProof(task,point,observe,
              lambda: hud.poll() is None and win.GetForegroundWindow()==hwnd,
              "Check once","Checked once")
        proof.confirm(approve)
        request["expires"]=time.time()*1000+8000
        own_target()
        if probe:
            def ready_move():
                proof.recheck()
                own_target()
                check(api.GetCursorPos()==start and not task.stop.is_set(),"Pointer taken over")
            start = api.GetCursorPos()
            backend = ProbeBackend(r.pyautogui,point,ready_move)
            r.pyautogui = backend
            r.emit.send = report
            expected,kind,_ = PROBES[probe]
            print("case",probe,"guard_ready",guard.armed,"click backend disabled",flush=True)
            try:
                r._pointer_move(task,request,guard,validate=proof.recheck)
                own_target()
                state("running",2)
                if expected in ("waiting","rehearsal"):
                    cue("waiting")
                    deadline = time.monotonic() + (4.8 if expected=="rehearsal" else 3.0)
                    while time.monotonic() < deadline:
                        win.PumpWaitingMessages()
                        r._interruptible_sleep(task.stop,guard)(.025)
                        check(win.GetForegroundWindow()==hwnd and hud.poll() is None and not clicked,
                              "Lost focus or changed control")
                cue("control")
                own_target()
                r._confirmed_button_step(task,proof,guard,win.PumpWaitingMessages,
                                         lambda *_:check(False,"Unexpected ripple"))
                raise AssertionError("Unexpected verification")
            except CounterReached:
                check(probe=="control" and not reason and backend.attempts==1,"Missed physical Stop")
            except r.TaskStopped:
                returned=time.monotonic_ns()
                check(kind and reason and task.stop.is_set(),"No physical source")
                via,at,stamp=reason[0]
                print("stop",via,"phase",at,"return_ms",round((returned-stamp)/1e6,3),flush=True)
                correct_phase = at==expected or (expected=="rehearsal" and at in ("post_move","waiting"))
                check(correct_phase and (via==kind or (via=="hud_esc" and kind=="esc")),
                      "Unexpected phase or cause")
                check(backend.attempts==0,"Late dispatch")
            check(backend.moves==int(expected!="pre_move"),"Wrong movement count")
            state("stopping",2)
            send(cmd="cursor_move",id=task.id,step=2,x=point[0],y=point[1],at=int(time.time()*1000))
            for _ in range(25):
                win.PumpWaitingMessages()
                time.sleep(.015)
            check(guard.armed and hud.poll() is None and not marker() and "click" not in frames,
                  "HUD or monitor failure")
            check(win.GetForegroundWindow()==hwnd and not clicked and win.GetWindowText(button)=="Check once",
                  "Lost focus or unexpected notification")
            check(not any(api.GetAsyncKeyState(k)&0x8000 for k in (1,2,4,16,17,18,91,92)),
                  "Input still held")
            print("moves",backend.moves,"counter",backend.attempts,
                  "WM_COMMAND=0 restore_calls=0 hud_clear=1 stale_rejected=1",flush=True)
            return
        print("Confirmed single control and expected result",flush=True)
        original=api.GetCursorPos()
        r.emit.send=report
        result=r._pointer_move(task,request,guard,validate=proof.recheck)
        check(result["verified"]==1 and api.GetCursorPos()==point,"Move not verified")
        own_target()
        flags=marker()
        check(len(flags)==1 and flags[0]&wc.WS_EX_TRANSPARENT and flags[0]&0x08000000,
              "No nonactivating click-through marker")
        frame=frames["move"]
        expected=raster(frame["scale"])
        check(frame["size"]==expected.size and frame["nose"]>=220, "Hotspot missing")
        check(frame["digest"]==hashlib.sha256(expected.base_pm.tobytes()).hexdigest(),
              "Native DIB and reference renderer disagree")
        print("DIB matches renderer, scale",frame["scale"],"nose alpha",frame["nose"],
              "move area",frame["area"],flush=True)
        print("Move readback and separate marker verified",flush=True)
        state("running",2)
        own_target()
        check(api.GetCursorPos()==point,"Pointer moved")
        def ring(x,y):
            send(cmd="cursor_click",id=task.id,step=2,x=x,y=y,at=int(time.time()*1000))
        click=r._confirmed_button_step(task,proof,guard,win.PumpWaitingMessages,ring)
        check(click["verified"]==click["attempted"]==1 and click["status"]=="done","Unverified click")
        print("Click attempted=1 verified=1",flush=True)
        check(clicked==[True] and win.GetWindowText(button)=="Checked once","Expected one button notification")
        check(marker(),"Click feedback missing")
        check(frames["click"]["area"]>frame["area"] and frames["click"]["nose"]>=220,
              "No distinct click ring in live marker bitmap")
        print("Native click frame area",frames["click"]["area"],flush=True)
        print("One WM_COMMAND from dummy button and click marker verified",flush=True)
        state("stopping",2)
        send(cmd="cursor_move",id=task.id,step=2,x=point[0],y=point[1],at=int(time.time()*1000))
        time.sleep(.25)
        check(not marker(),"Marker survived Stop")
        print("Stop and late marker cleared",flush=True)
    finally:
        if (original and not task.stop.is_set() and win.GetForegroundWindow()==hwnd
                and api.GetCursorPos()==point):
            api.SetCursorPos(original)
            restored = api.GetCursorPos()==original
            print("Original position restored:",restored,flush=True)
        elif original:
            print("Restore skipped: stop, focus loss or pointer takeover",flush=True)
        session = guard._session
        guard.disarm()
        if task.stop.is_set():
            print("Stop reason:",reason[0] if reason else "unknown",flush=True)
        print("Button notifications:",len(clicked),flush=True)
        if hud.poll() is None:
            send(cmd="shutdown")
        hud.wait(timeout=5)
        win.DestroyWindow(hwnd)
        if probe:
            win.DeleteObject(hintfont)
        if probe and session:
            check(hud.returncode==0 and not session.thread.is_alive() and not clicked,
                  "Cleanup not confirmed")
    check(restored, "Original position not confirmed")
    print("PASS")


if __name__=="__main__":
    if sys.argv[1:]==["--own-button"]:
        run()
    elif len(sys.argv)==3 and sys.argv[1]=="--abort-probe" and sys.argv[2] in PROBES:
        run(sys.argv[2])
        print("PASS offline probe, worker hook removed, HUD exited",flush=True)
    elif sys.argv[1:]==["--marker-probe"]:
        observe_test_hud()
    else:
        raise SystemExit("Choose an explicit offline test mode.")
