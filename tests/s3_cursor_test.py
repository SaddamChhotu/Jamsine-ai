"""S3 pointer regressions. Only mock Windows and draw targets. No input hooks."""
import ast
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest import TestCase
from unittest.mock import Mock
import math
import threading

SRC = Path(__file__).resolve().parents[1] / 'resources/jasmine-computer'


def isolated(path, env, cls=None):
    # Win32 imports and atexit must never run in the voice test process.
    import __future__
    nodes = ast.parse((SRC / path).read_text('utf8')).body
    if cls:
        nodes = [n for n in nodes if isinstance(n, ast.ClassDef) and n.name == cls]
    else:
        nodes = [n for n in nodes if isinstance(n, ast.FunctionDef)
                 and n.name in ('apply_agent_cursors', 'restore_system_cursors')]
    exec(compile(ast.Module(nodes, []), path, 'exec', flags=__future__.annotations.compiler_flag), env)
    return env


class CursorState(TestCase):
    def setUp(self):
        self.api = Mock()
        self.env = isolated('jasmine_overlay.py', dict(
            IS_WINDOWS=True, user32=self.api, _swapped=False, _lock=threading.Lock(),
            SPI_SETCURSORS=87, log=Mock(), ctypes=Mock(), cursor_pixel_size=lambda:32,
            _cursor_files=lambda px:('arrow','text'), _load_cursor=lambda path:1,
            OCR_NORMAL=1, OCR_HAND=2, OCR_APPSTARTING=3, OCR_IBEAM=4))

    def test_no_swap_no_windows_reset(self):
        self.env['restore_system_cursors']()
        self.api.SystemParametersInfoW.assert_not_called()

    def test_failed_restore_remains_pending_until_success(self):
        self.env['_swapped'] = True
        reset = self.api.SystemParametersInfoW
        reset.return_value = 0
        self.assertFalse(self.env['restore_system_cursors']())
        self.assertTrue(self.env['_swapped'])
        self.assertTrue(self.env['log'].warning.called)
        reset.return_value = 1
        self.assertTrue(self.env['restore_system_cursors']())
        self.assertFalse(self.env['_swapped'])
        self.env['restore_system_cursors']()
        self.assertEqual(reset.call_count, 2)

    def test_cleanup_retries_exception_and_preserves_double_failure(self):
        cls = isolated('jasmine_overlay.py', self.env, 'AgentOverlay')['AgentOverlay']
        for second in (0, 1):
            reset = self.api.SystemParametersInfoW
            reset.reset_mock()
            reset.side_effect = [OSError('test only'), second]
            overlay = cls()
            overlay._started = self.env['_swapped'] = True
            overlay.stop()
            self.assertEqual(reset.call_count, 2)
            self.assertEqual(self.env['_swapped'], not second)

    def test_failed_and_partial_apply(self):
        self.api.SetSystemCursor.return_value = False
        self.assertFalse(self.env['apply_agent_cursors']())
        self.assertFalse(self.env['_swapped'])
        self.api.SetSystemCursor.side_effect = [True, False, False, False]
        self.assertFalse(self.env['apply_agent_cursors']())
        self.assertTrue(self.env['_swapped'])


class Visuals(TestCase):
    def setUp(self):
        env = dict(math=math, DONE_LABEL={}, Image=Mock(), premul=lambda _: 'ring', time=Mock())
        C = isolated('overlay_hud.py', env, 'Comet')['Comet']
        App = isolated('overlay_hud.py', env, 'OverlayApp')['OverlayApp']
        self.c = C.__new__(C)
        self.c.__dict__.update(win=Mock(), prev=None, size=100, ripple_t0=-1.0,
                               base_pm='plain', rings=list(range(14)), base=0)
        self.app = App.__new__(App)
        self.app.__dict__.update(state={'phase':'idle'}, comet=self.c, hud=Mock(),
                                 aura=Mock(), _guard=Mock(), sw=800, sh=600)
        env['time'].time.return_value = 10
        self.state()

    def state(self, phase='running', task='A', step=1):
        self.app._apply(dict(cmd='state', state=dict(phase=phase,id=task,step=step)), 1)

    def click(self, **kw):
        msg = dict(cmd='cursor_click',id='A',step=1,x=42,y=27,at=10000)
        self.app._apply({**msg, **kw}, 1.1)

    def test_esc_is_bound_to_one_active_generation(self):
        self.app.emit = Mock()
        self.app.q = Mock()
        self.app._queue_escape(self.app._esc_binding)
        old = self.app.q.put.call_args.args[0]
        self.state(task='B')
        self.app._apply(old,2)
        self.app._apply({'cmd':'esc_key'},2)
        self.state('done',task='B')
        self.state(task='A')
        self.app._apply(old,2)
        self.app.emit.assert_not_called()
        self.app._queue_escape(self.app._esc_binding)
        fresh = self.app.q.put.call_args.args[0]
        self.app._apply(fresh,3)
        self.app._apply(fresh,4)
        self.app.emit.assert_called_once_with("stop",id="A",via="esc")

    def test_no_ring_from_motion(self):
        self.c.frame(1,(0,0),True,True)
        self.c.frame(2,(71,0),True,True)
        self.c.win.show.assert_not_called()
        self.click(cmd='cursor_move')
        self.click(cmd='cursor_move',x=99)
        self.c.frame(1.2,(400,300),True,True)
        self.c.win.set_array.assert_called_with('plain')
        self.assertEqual(self.c.win.flush.call_args.kwargs['x'],42-50)
        self.click()
        self.click(cmd='cursor_move',x=65)
        self.assertEqual(self.c.point,(42,27))
        self.state(step=2)
        self.assertIsNone(self.c.point)

    def test_ring_is_tagged_fixed_and_not_replayed(self):
        for invalid in [dict(id='old'),dict(step=2),dict(step=True),dict(x=-1),
                        dict(y=600),dict(at=100),dict(x=0.2)]:
            self.click(**invalid)
            self.assertLess(self.c.ripple_t0,0)
        self.click()
        self.c.frame(1.2,(400,300),True,True)
        self.c.win.set_array.assert_called_with('ring')
        self.assertEqual(self.c.win.flush.call_args.kwargs['x'],42-50)
        self.c.frame(2,(400,300),True,True)
        self.state()
        self.click()
        self.assertLess(self.c.ripple_t0,0)

    def test_old_movement_cannot_redraw_after_stop_hide_or_new_task(self):
        for action in ('stopping','hide','new'):
            self.setUp()
            self.click(cmd='cursor_move')
            self.assertEqual(self.c.point,(42,27))
            if action=='hide':
                self.app._apply(dict(cmd='hide'),1.2)
            else:
                self.state('starting','B',0) if action=='new' else self.state('stopping')
            self.click(cmd='cursor_move',x=55)
            self.click()
            self.assertIsNone(self.c.point)
            self.assertLess(self.c.ripple_t0,0)
            self.c.win.hide.assert_called()

    def test_stop_hide_and_new_task_clear(self):
        for action in ('stopping','hide','new'):
            self.setUp()
            self.click()
            self.assertGreater(self.c.ripple_t0,0)
            if action=='hide':
                self.app._apply(dict(cmd='hide'),1.2)
            else:
                self.state('starting','B',0) if action=='new' else self.state('stopping')
            self.click()
            self.assertLess(self.c.ripple_t0,0)
            self.c.win.hide.assert_called()
