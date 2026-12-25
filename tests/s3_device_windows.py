"""Opt-in physical checks. Never inject input, read other apps or start a model."""
import ctypes
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time

import win32api
import win32con as wc
import win32gui as win
from pywinauto.uia_element_info import UIAElementInfo

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'resources/jasmine-computer'))
from esc_guard import EscGuard
from target_guard import identity, RowProof, TargetLost, check_point


def launch(folder, interactive):
    for pattern in ('*.dll', '*.pak', '*.bin', 'icudtl.dat', 'Jasmine AI.exe'):
        for src in ROOT.glob(pattern):
            shutil.copyfile(src, folder / src.name)
    (folder / 'locales').mkdir()
    shutil.copyfile(ROOT / 'locales/en-US.pak', folder / 'locales/en-US.pak')
    app = folder / 'resources/app'
    app.mkdir(parents=True)
    (app / 'package.json').write_text(json.dumps({'name':'s3-device','main':'index.js'}))
    shutil.copyfile(ROOT / 'tests/s3-device-host.cjs', app / 'index.js')
    env = {k: os.environ[k] for k in ('SystemRoot','WINDIR','PATH','TEMP','TMP') if k in os.environ}
    env.update(APPDATA=str(folder), LOCALAPPDATA=str(folder), USERPROFILE=str(folder),
               TEST_ROOT=str(ROOT), TEST_MODE='interactive' if interactive else 'dry')
    return subprocess.Popen([str(folder/'Jasmine AI.exe'), '--disable-gpu', '--lang=en-US',
                             '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
                             '--user-data-dir='+str(folder/'profile')], cwd=folder, env=env,
                            creationflags=subprocess.CREATE_NO_WINDOW)


def run_window(folder, process):
    started, closed, escape = threading.Event(), threading.Event(), threading.Event()
    controls = {}
    focus_message = wc.WM_APP + 20

    def wndproc(hwnd, msg, wp, lp):
        if msg == wc.WM_COMMAND and (wp & 65535) == 10:
            started.set()
            return 0
        if msg == focus_message:
            if win.GetForegroundWindow() != hwnd:
                return 0
            win.SetFocus(controls[wp])
            return int(win.GetFocus() == controls[wp])
        if msg == wc.WM_DESTROY:
            closed.set()
            win.PostQuitMessage(0)
            return 0
        return win.DefWindowProc(hwnd, msg, wp, lp)

    def window():
        cls = win.WNDCLASS()
        cls.lpszClassName = 'JasmineS3DeviceTest'
        cls.lpfnWndProc = wndproc
        cls.hInstance = win32api.GetModuleHandle(None)
        cls.hbrBackground = wc.COLOR_WINDOW+1
        cls.hCursor = win.LoadCursor(0, wc.IDC_ARROW)
        win.RegisterClass(cls)
        x, y = win32api.GetSystemMetrics(0), win32api.GetSystemMetrics(1)
        hwnd = win.CreateWindow(cls.lpszClassName, 'Jasmine S3 Test', wc.WS_CAPTION | wc.WS_SYSMENU,
                                max(0,(x-550)//2), max(0,(y-330)//2), 550,330,0,0,cls.hInstance,None)
        controls[0] = hwnd
        def child(num, kind, text, left, top, width, height, style=0):
            controls[num] = win.CreateWindow(kind,text,wc.WS_VISIBLE|wc.WS_CHILD|style,
                left,top,width,height,hwnd,num,cls.hInstance,None)
            win.SendMessage(controls[num], wc.WM_SETFONT, win.GetStockObject(17), 1)
        child(1,'STATIC','Click START once. Then follow the instructions here.',24,20,480,44)
        child(2,'LISTBOX','',24,74,210,100,wc.WS_BORDER|wc.LBS_HASSTRINGS)
        child(10,'BUTTON','START',324,115,155,48)
        child(3,'STATIC','Offline test only. No typing or mouse movement needed after Start.\nClose this window to cancel.',24,221,485,50)
        for label in ('Blue','नीला कमल','Green'):
            win.SendMessage(controls[2], wc.LB_ADDSTRING, 0, label)
        win.SendMessage(controls[2],wc.LB_SETCURSEL,1,0)
        win.ShowWindow(hwnd,wc.SW_SHOWNORMAL)
        win.PumpMessages()

    thread = threading.Thread(target=window, daemon=True)
    thread.start()
    def active():
        if closed.is_set() or win.GetForegroundWindow() != controls[0]:
            raise RuntimeError('Test lost focus or was closed')
    def status(text):
        active()
        win.SetWindowText(controls[1], text)
        win.SetWindowText(controls[10], 'Please wait')
        win.SetWindowText(controls[0], 'Jasmine S3 Test - ' + text)
    def wait(check, seconds):
        end = time.monotonic()+seconds
        while not check():
            active()
            if process.poll() is not None and not check():
                raise RuntimeError('Test host ended')
            if time.monotonic() > end:
                raise TimeoutError('No response')
            time.sleep(.03)

    try:
        for _ in range(1200):
            if closed.is_set():
                raise RuntimeError('Window closed')
            if started.wait(.1):
                break
        else:
            raise TimeoutError('Start timeout')
        hwnd = controls[0]
        status('Checking focus. Please wait ...')
        print('DPI', ctypes.windll.user32.GetDpiForWindow(hwnd), flush=True)
        focus_ok = True
        try:
            for scale in (100,125,150,200):
                active()
                win.MoveWindow(controls[2],24,74,130*scale//100,70*scale//100,True)
                assert win.SendMessage(hwnd,focus_message,2,0)
                target = identity(hwnd)
                row = UIAElementInfo(controls[2]).children()[1]
                assert row.name == 'नीला कमल'
                box = row.rectangle
                xy = ((box.left+box.right)//2,(box.top+box.bottom)//2)
                check_point(hwnd,*xy)
                proof = RowProof('सूची में “नीला कमल” चुनो')
                proof.before(target,'click',xy,{},None)
                active()
                proof.before(target,'press',('enter',),{},None)
                assert win.SendMessage(hwnd,focus_message,10,0)
                proof.verify(target,final=True)
                active()
                try:
                    proof.before(target,'press',('enter',),{},None)
                except TargetLost:
                    print('PASS real focus + drift, layout percent',scale,flush=True)
                else:
                    raise AssertionError('Wrong focus allowed')
        except Exception as err:
            focus_ok = False
            print('FAIL focus',type(err).__name__,err.__traceback__.tb_lineno,flush=True)
        active()
        # Only distinguish an injected / modified Esc from no Esc on timeout.
        # Never capture other keys, timestamps, key sequences or window contents.
        import esc_guard
        from unittest.mock import patch
        original = esc_guard.EscFilter.feed
        injected, modified = threading.Event(), threading.Event()
        def classify(instance, vk, down, synthetic):
            result = original(instance, vk, down, synthetic)
            if vk == 27 and down and not result[0]:
                (injected if synthetic else modified).set()
            return result

        guard = EscGuard(escape.set)
        with patch.object(esc_guard.EscFilter, 'feed', classify):
            try:
                assert guard.arm()
                status('1 / 2     Press ESC once now.')
                win.SetWindowText(controls[10], 'Press ESC')
                wait(escape.is_set, 65)
                status('ESC received. Please wait ...')
                time.sleep(.35)
            except TimeoutError:
                print('No plain Esc. Injected Esc:', injected.is_set(), 'Modified Esc:', modified.is_set())
                raise
            finally:
                guard.disarm()
        assert not guard.armed
        print('PASS physical Esc and disarm',flush=True)
        active()
        (folder/'escape').touch()
        wait(lambda:(folder/'armed').exists(),4)
        status('2 / 2     Hold CTRL + ALT and press ESC once now.')
        win.SetWindowText(controls[10], 'CTRL + ALT + ESC')
        wait(lambda:(folder/'passed').exists(),65)
        assert process.wait(timeout=4)==0
        print('PASS Ctrl+Alt+Esc, stop request, HUD state, late events and unregister',flush=True)
        status('Both Stop keys passed. Closing automatically ...')
        time.sleep(2)
        assert focus_ok, 'Focus check incomplete'
    finally:
        if not closed.is_set() and controls.get(0):
            win.PostMessage(controls[0],wc.WM_CLOSE,0,0)
        thread.join(2)


def main(interactive):
    with tempfile.TemporaryDirectory(prefix='jasmine-device-') as path:
        folder = Path(path)
        process = launch(folder, interactive)
        try:
            if interactive:
                for _ in range(200):
                    if (folder/'ready').exists():
                        break
                    assert process.poll() is None
                    time.sleep(.05)
                assert (folder/'ready').exists()
                run_window(folder,process)
            else:
                assert process.wait(timeout=15)==0 and (folder/'dry-pass').exists()
                print('PASS Electron Manager + HUD state dry run, no keys registered')
        finally:
            (folder/'quit').touch()
            process.wait(timeout=6)


if __name__ == '__main__':
    if not __debug__ or sys.argv[1:] not in ([], ['--interactive']):
        raise SystemExit('Run without -O, optionally with --interactive')
    main(bool(sys.argv[1:]))
