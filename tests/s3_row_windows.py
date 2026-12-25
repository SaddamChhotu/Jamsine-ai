"""Opt-in Windows check. No active-window reads, input injection or network.
A child process owns a non-activating, offscreen list. Check real HWND and UIA
hit testing. The child updates only its own control via listbox messages.
"""
from pathlib import Path
import os
import multiprocessing as mp
import queue
import sys
import threading

import win32api
import win32con as wc
import win32gui as win
import win32process
from pywinauto.uia_element_info import UIAElementInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'resources/jasmine-computer'))
import target_guard as guard


LABELS = ('Blue', 'Amber', 'Green', 'नीला कमल', *(f'Sample {n}' for n in range(12)))


def list_thread(ready):
    parent = win.CreateWindowEx(
        wc.WS_EX_NOACTIVATE | wc.WS_EX_TOOLWINDOW, 'STATIC', 'Fixture',
        wc.WS_POPUP, -30000, -30000, 240, 150, 0, 0, 0, None)
    try:
        hwnd = win.CreateWindowEx(
            0, 'LISTBOX', '',
            wc.WS_CHILD | wc.WS_VISIBLE | wc.LBS_NOTIFY | wc.LBS_HASSTRINGS | wc.WS_BORDER,
            0, 0, 220, 130, parent, 1, 0, None)
        for value in LABELS:
            win.SendMessage(hwnd, wc.LB_ADDSTRING, 0, value)
        # Do not use a physical display, activate our window or take focus.
        if win.GetWindowRect(parent)[2] >= win32api.GetSystemMetrics(wc.SM_XVIRTUALSCREEN):
            raise RuntimeError('No offscreen test area')
        win.ShowWindow(parent, wc.SW_SHOWNOACTIVATE)
        ready.put(hwnd)
        win.PumpMessages()
    finally:
        win.DestroyWindow(parent)


def check(hwnd, pid, control):
    assert win32process.GetWindowThreadProcessId(hwnd)[1] == pid != os.getpid()
    assert win.GetWindowRect(hwnd)[2] < win32api.GetSystemMetrics(wc.SM_XVIRTUALSCREEN)
    parent = UIAElementInfo(hwnd)

    def rows():
        elements = [el for el in parent.children() if el.control_type == 'ListItem']
        assert [el.name for el in elements] == list(LABELS)
        return elements

    def center(i):
        box = rows()[i].rectangle
        return ((box.left + box.right) // 2, (box.top + box.bottom) // 2)

    def rejected(callback):
        try:
            callback()
        except guard.TargetLost:
            return
        raise AssertionError('Row check should have failed')

    def update(command, index):
        control.send((command, index))
        assert control.poll(5)
        assert control.recv() == (index if command == 'select' else 0)

    window = (win.GetParent(hwnd),)
    def checked(index):
        xy = center(index)
        assert win.WindowFromPoint(xy) == hwnd
        guard.check_point(window[0], *xy)
        assert UIAElementInfo.from_point(*xy).process_id == pid
        return xy

    proof = guard.RowProof('Select row "Amber"')
    rejected(lambda: proof.before(window, 'click', checked(0), {}, None))
    proof.before(window, 'click', checked(1), {}, None)
    rejected(lambda: proof.verify(window, final=True))
    update('select', 1)
    proof.verify(window, final=True)
    update('select', 2)
    rejected(lambda: proof.verify(window, final=True))
    print('PASS external Win32: real point, wrong row, no selection, selected, changed')
    hindi = guard.RowProof('सूची में “नीला कमल” चुनो')
    hindi.before(window, 'click', checked(3), {}, None)
    update('select', 3)
    hindi.verify(window, final=True)
    update('scroll', 1)
    assert center(3) != hindi.point
    rejected(lambda: hindi.verify(window, final=True))
    fresh = guard.RowProof('सूची में “नीला कमल” चुनो')
    fresh.before(window, 'click', checked(3), {}, None)
    fresh.verify(window, final=True)
    print('PASS Hindi label, stale point after scroll rejected, fresh point verified')


def fixture(control):
    ready = queue.Queue()
    thread = threading.Thread(target=list_thread, args=(ready,), daemon=True)
    thread.start()
    try:
        hwnd = ready.get(timeout=5)
        control.send(hwnd)
        while control.poll(30):
            try:
                command, index = control.recv()
            except EOFError:
                break
            if command == 'quit':
                break
            assert win32process.GetWindowThreadProcessId(hwnd)[1] == os.getpid()
            message = {'select': wc.LB_SETCURSEL, 'scroll': wc.LB_SETTOPINDEX}[command]
            control.send(win.SendMessage(hwnd, message, index, 0))
    finally:
        if thread.is_alive():
            win.PostThreadMessage(thread.native_id, wc.WM_QUIT, 0, 0)
            thread.join(timeout=4)
            assert not thread.is_alive()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Assertions required')
    parent, child = mp.Pipe()
    process = mp.Process(target=fixture, args=(child,))
    process.start()
    child.close()
    try:
        assert parent.poll(10)
        check(parent.recv(), process.pid, parent)
    finally:
        parent.close()
        process.join(timeout=8)
        assert process.exitcode == 0
