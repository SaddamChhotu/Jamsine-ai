"""Opt in. Own two Win32 windows, read-only Guide, no injected input or refocus."""
import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time

ROOT=Path(__file__).resolve().parents[1]
CODE=ROOT/"resources/jasmine-computer"
sys.path.insert(0,str(CODE))
import overlay_hud
import desktop_guide
import win32event
import win32api
import win32con as c
import win32gui as w
import win32process


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def host():
    # Distinct process as the requesting desktop. The sample stays inactive.
    done=threading.Event()
    hwnd=w.CreateWindow("STATIC","Guide test owner",c.WS_CAPTION|c.WS_SYSMENU,
                        555,300,345,205,0,0,win32api.GetModuleHandle(None),None)
    w.ShowWindow(hwnd,c.SW_SHOWNORMAL)
    try:
        w.SetForegroundWindow(hwnd)
    except w.error:
        pass
    print(hwnd,os.getpid(),flush=True)
    def read_stop():
        sys.stdin.read(1)
        done.set()
    threading.Thread(target=read_stop,daemon=True).start()
    while not done.wait(.015):
        w.PumpWaitingMessages()
    w.DestroyWindow(hwnd)


def run(passive=False):
    print("Physical displays",desktop_guide.monitors(),flush=True)
    host_title="Guide owner "+str(os.getpid())
    title="Guide sample "+str(os.getpid())
    notifications=[]
    def proc(hwnd,msg,wp,lp):
        if msg in (c.WM_COMMAND,c.WM_VSCROLL,c.WM_HSCROLL,c.WM_KEYDOWN,c.WM_LBUTTONDOWN,c.WM_MOUSEWHEEL):
            notifications.append(msg)
        return w.DefWindowProc(hwnd,msg,wp,lp)
    klass=w.WNDCLASS()
    klass.hInstance=win32api.GetModuleHandle(None)
    klass.lpszClassName=host_title
    klass.lpfnWndProc=proc
    klass.hbrBackground=c.COLOR_WINDOW+1
    w.RegisterClass(klass)
    def panel(label,x):
        hwnd=w.CreateWindow(host_title,label,c.WS_CAPTION|c.WS_SYSMENU,
                            x,300,345,205,0,0,klass.hInstance,None)
        if passive:
            w.SetWindowLong(hwnd,c.GWL_EXSTYLE,w.GetWindowLong(hwnd,c.GWL_EXSTYLE)|0x08000000)
            w.SetWindowPos(hwnd,c.HWND_TOPMOST,0,0,0,0,c.SWP_NOACTIVATE|c.SWP_NOSIZE|c.SWP_NOMOVE)
        w.ShowWindow(hwnd,c.SW_SHOWNOACTIVATE)
        w.UpdateWindow(hwnd)
        return hwnd
    sample=panel(title,110)
    controller=None
    if passive:
        owner=w.GetForegroundWindow()
        owner_pid=win32process.GetWindowThreadProcessId(owner)[1]
    else:
        controller=subprocess.Popen([sys.executable,"-I","-B","-X","utf8",str(Path(__file__).resolve()),"--owner"],
                stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
        owner,owner_pid=map(int,controller.stdout.readline().split())
    def add(y):
        return w.CreateWindow("BUTTON","Guide sample",c.WS_CHILD|c.WS_VISIBLE,
                              50,y,230,50,sample,151,klass.hInstance,None)
    button=add(30)
    def pump():
        w.PumpWaitingMessages()
        win32event.MsgWaitForMultipleObjects((),False,5,c.QS_ALLINPUT)
    def launch(style):
        return subprocess.Popen([sys.executable,"-I","-B","-X","utf8",str(CODE/"desktop_guide.py")],
            env={**os.environ,"JASMINE_GUIDE_STYLE":style},
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
    def marker():
        result=[]
        def inspect(hwnd,_):
            if w.GetClassName(hwnd)=="JasmineAgentOverlay2" and w.IsWindowVisible(hwnd):
                result.append(hwnd)
            return True
        w.EnumWindows(inspect,None)
        return result
    try:
        for _ in range(22):
            pump()
        require(w.GetForegroundWindow()==owner and not marker(),"Test owner must be foreground")
        print("Passive fixture, foreground unchanged." if passive else "Two own windows ready.",flush=True)
        def trial(mode,expected,style="pointer"):
            baseline=win32api.GetCursorPos(),ctypes.windll.user32.GetClipboardSequenceNumber()
            focus=w.GetFocus()
            before=len(notifications)
            child=launch(style)
            request={"title":title,"name":"Absent" if mode=="missing" else "Guide sample","owner":owner_pid}
            seen=False
            try:
                child.stdin.write(json.dumps(request).encode()+b"\n")
                child.stdin.flush()
                start=time.monotonic()
                while child.poll() is None:
                    pump()
                    require(time.monotonic()-start<14,"Guide hung")
                    require(w.GetForegroundWindow()==owner and w.GetFocus()==focus,"Focus changed")
                    require((win32api.GetCursorPos(),ctypes.windll.user32.GetClipboardSequenceNumber())==baseline,
                            "Pointer or clipboard changed, abort")
                    current=marker()
                    if current and not seen:
                        require(len(current)==1,"More than one marker")
                        hwnd=current[0]
                        flags=w.GetWindowLong(hwnd,c.GWL_EXSTYLE)
                        require(flags&c.WS_EX_TRANSPARENT and flags&0x08000000 and flags&c.WS_EX_LAYERED,
                                "Not click-through or activating")
                        x,y=w.ClientToScreen(button,(115,25))
                        a,b,r,d=w.GetWindowRect(hwnd)
                        if style=="pointer":
                            require((x-a,y-b)==(2,2) and w.WindowFromPoint((x,y))==button,"Hotspot or hit test failed")
                        else:
                            require((a,b,r,d)==w.GetWindowRect(button) and w.WindowFromPoint((x,y))==button,
                                    "Outline or hit test failed")
                            require(((a+r)//2,(b+d)//2)==(x,y),"Center moved")
                        seen=True
                        if mode=="stop":
                            child.stdin.close()
                        elif mode=="stale":
                            w.MoveWindow(button,65,30,230,50,True)
                status=child.stdout.read().decode().strip()
                print(style,mode,"status",status,"marker",seen,"input notifications",len(notifications)-before,flush=True)
                require(child.returncode==0 and status==expected, mode+" status")
                require(seen==(mode in {"shown","stop","stale"}),"Visibility mismatch")
                require(not marker() and before==len(notifications),"Marker survived or input detected")
            finally:
                if not child.stdin.closed:
                    child.stdin.close()
                child.wait(timeout=9)
                child.stdout.close()
        trial("shown","shown")
        trial("stop","stopped")
        trial("stale","stale")
        w.MoveWindow(button,50,30,230,50,True)
        trial("shown","shown","smart")
        trial("stop","stopped","note")
        trial("stale","stale","outline")
        trial("missing","missing")
        extra=add(97)
        trial("ambiguous","ambiguous")
        print("PASS own windows only. No button command, focus, clipboard sequence or pointer change.")
    finally:
        w.DestroyWindow(sample)
        if controller:
            controller.stdin.close()
            controller.wait(timeout=4)
            controller.stdout.close()


if __name__=="__main__" and sys.argv[1:]==["--own-window"]:
    run()
elif __name__=="__main__" and sys.argv[1:]==["--passive"]:
    run(passive=True)
elif __name__=="__main__" and sys.argv[1:]==["--owner"]:
    host()
