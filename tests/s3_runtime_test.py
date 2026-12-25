"""Only synthetic S3 requests. The bundled computer interpreter runs in a separate process."""
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]


class RuntimeBoundary(unittest.TestCase):
    def test_pinned_worker_with_isolated_engine(self):
        python = ROOT/'resources/computer-runtime/venv/Scripts/python.exe'
        env = {k: v for k,v in os.environ.items() if k.upper() in {
            'SYSTEMROOT','WINDIR','PATH','PATHEXT','SYSTEMDRIVE','TEMP','TMP','PROGRAMFILES',
            'USERPROFILE','APPDATA','LOCALAPPDATA','NUMBER_OF_PROCESSORS'}}
        proc = subprocess.run([str(python), '-I', '-B', '-X', 'utf8', str(Path(__file__).resolve())],
                              cwd=ROOT, env=env, capture_output=True, encoding='utf8', timeout=90)
        self.assertEqual(proc.returncode, 0, proc.stderr[-2400:])
        self.assertIn('OK', proc.stderr)


if __name__ == '__main__':
    import io
    import json
    import sqlite3
    import tempfile
    import threading
    from importlib.metadata import version
    from unittest.mock import Mock, patch
    from types import SimpleNamespace

    def no_network(event, args):
        if event in ('socket.connect', 'socket.getaddrinfo', 'subprocess.Popen', 'os.system'):
            raise AssertionError('External operation blocked: '+event)
    import platform
    platform._syscmd_ver = lambda *a, **kw: ('Windows','', '10.0.22621')
    sys.addaudithook(no_network)
    gui = Mock(KEYBOARD_KEYS=['ctrl','a','c','tab','enter','shift','down','right'], FailSafeException=RuntimeError)
    gui.size.return_value = (1600, 900)
    sys.modules.update(pyautogui=gui, pyperclip=Mock(), jasmine_overlay=Mock())
    sys.path.insert(0, str(ROOT/'resources/jasmine-computer'))
    with patch('platform.system',return_value='isolated'):
        import runner as r
    import httpx
    from gui_agents.s3.utils import common_utils
    from gui_agents.s3.agents import worker
    from PIL import Image
    sys.path.insert(0, str(ROOT/'tests'))
    from s4_rehearsal import Screen, Task, check_guards, compare, prepare, run, visible_list_target
    sys.path.pop(0)

    class IsolatedS3(unittest.TestCase):
        @classmethod
        def setUpClass(cls):
            assert version('gui-agents') == '0.3.2'
            r.API_URL = 'https://mock.invalid/v1'
            r.API_KEY = 'fixture'
            r.ROUTE = 'gemini'
            r.PLANNER_MODEL = r.GROUNDING_MODEL = 'gemini-test'
            cls.temp = tempfile.TemporaryDirectory()
            cls.addClassCleanup(cls.temp.cleanup)
            db = Path(cls.temp.name)/'meter.sqlite'
            os.environ['JASMINE_COST_DB'] = str(db)
            cls.conn = sqlite3.connect(db)
            cls.addClassCleanup(cls.conn.close)
            cls.conn.execute('CREATE TABLE charges(lane TEXT)')
            original = httpx.Client
            def reply(request):
                cls.requests.append((request.url, json.loads(request.content)))
                return httpx.Response(200, json={'id':'local','model':'gemini-test','object':'chat.completion',
                    'created':0,'choices':[{'index':0,'finish_reason':'stop','message':{
                        'role':'assistant','content':cls.responses.pop(0)}}]})
            class client(original):
                def __init__(self, **kwargs):
                    super().__init__(transport=httpx.MockTransport(reply), trust_env=False, **kwargs)
            cls.fixture_client = client
            with patch.object(httpx,'Client',client):
                cls.machine = r.ComputerAgent()
            b = io.BytesIO()
            Image.new('RGB',(10,10),'white').save(b,format='PNG')
            cls.obs = {'screenshot':b.getvalue()}

        def setUp(self):
            self.addCleanup(patch.stopall)
            patch.object(common_utils, 'time', SimpleNamespace(sleep=lambda _:None)).start()
            for module in (worker, common_utils):
                legacy = patch.object(module, 'create_pyautogui_code', side_effect=AssertionError('legacy dispatch')).start()
                self.addCleanup(legacy.assert_not_called)
            self.stop = threading.Event()
            self.agent = self.machine.agent
            self.aci = self.machine.grounding_agent
            self.aci.notes.clear()
            self.agent.enable_reflection = False
            with patch.object(httpx,'Client',self.fixture_client):
                self.agent.reset()
            self.machine._bind_actions(self.stop)
            self.generator = self.agent.executor.generator_agent
            gui.reset_mock()
            type(self).requests = []
            type(self).responses = []

        @staticmethod
        def plan(code):
            return '(Grounded Action)\n```python\n'+code+'\n```'

        def predict(self, *plans):
            self.generator.get_response = Mock(side_effect=plans)
            return self.agent.predict('Synthetic form', self.obs)

        def test_display_only_or_unverified_speech_never_starts_s3(self):
            cases=json.loads((ROOT/'tests/guide-intent.json').read_text('utf8'))
            with patch.object(r.emit,'send') as emit,patch.object(r.threading,'Thread') as thread:
                runner=r.Runner()
                for line in cases['guide']:
                    r.Runner._start(runner,dict(task=line))
                    self.assertEqual(emit.call_args.args[0],'error',line)
                    result=r.ComputerAgent.run(None,SimpleNamespace(text=line,id='fixture'))
                    self.assertEqual(result['status'],'unverified')
                for fields in [{},{'final':False},{'final':True,'transcript':'open Notepad'}]:
                    r.Runner._start(runner,dict(task='open Calculator',voice=True,**fields))
                thread.assert_not_called()
                r.Runner._start(runner,dict(task='open Calculator'))
                thread.return_value.start.assert_called_once()
                self.assertEqual(runner._current.text,'open Calculator')

        def test_repeated_pipe_and_hook_stop_have_one_cleanup(self):
            worker = r.Runner()
            task = r.Task("offline", "fake wait", 1, True, False)
            worker._current = task
            task.stop.set()  # hook is first
            with patch.object(r.emit,"send") as send, patch.object(r,"_abort_llm_calls",return_value=0) as abort, patch.object(r.threading,"Thread") as thread:
                worker.handle({"cmd":"stop","id":task.id})
                worker._stop_current(task.id)
                abort.assert_called_once()
                thread.return_value.start.assert_called_once()
                send.assert_called_once_with("stopping",id=task.id)
                task.release_failed.set()
                worker._emit_done(task,{"id":task.id,"status":"done"})
                worker._emit_done(task,{"id":task.id,"status":"done"})
                self.assertEqual(send.call_count,2)
                self.assertEqual(send.call_args.kwargs["status"],"stopped")
                self.assertTrue(send.call_args.kwargs["releaseFailed"])

        def test_late_success_cannot_override_stop(self):
            worker = r.Runner()
            task = r.Task("offline", "fake wait", 1, True, False)
            task.stop.set()
            with patch.object(r.emit,"send") as send:
                worker._emit_done(task,dict(id=task.id,status="done",notes=["success"]))
                self.assertEqual(send.call_args.kwargs["status"],"stopped")
                self.assertEqual(send.call_args.kwargs["notes"],[])

        def test_restricted_calls_and_types(self):
            for code in ['agent.click()', 'agent.click("sample",True)', 'agent.click("sample",num_clicks=0)',
                         'agent.wait(1e999)', 'agent.wait(-1)', 'agent.wait("2")', 'agent.wait(False)',
                         'agent.wait(time=1,time=2)', 'agent.type(text="x",enter=True)', 'agent.type(None,"x\\n")',
                         'agent.hotkey(["ctrl",2])', 'agent.hotkey(["ctrl","bad-key"])',
                         'agent.scroll("area", 1.5)', 'agent.click("field",button_type="bad")',
                         'agent.call_code_agent()', 'agent.set_cell_values({})', 'agent.open("notes")',
                         'agent.assign_screenshot(None)', 'other.done()', 'agent.done();agent.fail()',
                         'agent.wait(agent.done())', 'agent.wait(*[1])', 'agent.wait(**{})',
                         '(agent.done(), agent.fail())', 'agent.done().value', 'agent.type(text=f"{1}")']:
                with self.subTest(code=code), self.assertRaises((ValueError,TypeError,SyntaxError)):
                    r._checked_action(self.aci,code)
            for code in ['agent.type(None,"हिंदी")','agent.scroll("area",-1)','agent.hotkey(["ctrl","a"])',
                         'agent.wait(0.2)','agent.done()', 'agent.click(\n "button", num_clicks=1\n)']:
                r._checked_action(self.aci,code)
            self.assertFalse(self.requests)

        def test_rejected_plans_have_no_side_effects(self):
            bad = self.plan('agent.save_to_knowledge(["bad"])')
            info, actions = self.predict(bad+'\n'+bad, self.plan('agent.save_to_knowledge([3])'),
                                         self.plan('agent.click("target")')+' extra')
            self.assertEqual(self.aci.notes,[])
            self.assertFalse(self.requests)
            self.assertEqual(self.generator.get_response.call_count,3)
            self.assertEqual(actions,[r._WAIT])
            self.assertNotIn('target', info['plan'])
            self.assertEqual(self.agent.executor.turn_count,1)

        def test_validate_notes_then_dispatch_once(self):
            code = 'agent.save_to_knowledge(["item"])'
            r._checked_action(self.aci,code)
            self.assertFalse(self.aci.notes)
            self.predict(self.plan('agent.wait(None)'),self.plan(code))
            self.assertEqual(self.aci.notes,['item'])
            self.assertEqual(self.generator.get_response.call_count,2)

        def test_gemini_grounding_uses_one_metered_request(self):
            before = self.conn.execute('SELECT count(*) FROM charges').fetchone()[0]
            self.responses.append('{"x":250,"y":500}')
            _, actions = self.predict(self.plan('agent.click("bad",num_clicks="1")'),
                                      self.plan('agent.click("sample")'))
            self.assertEqual(len(self.requests),1)
            url, payload = self.requests[0]
            self.assertEqual(url.host,'mock.invalid')
            self.assertEqual(payload['model'],'gemini-test')
            self.assertIn('image_url',str(payload['messages']))
            self.assertIn('0..1000',str(payload['messages']))
            self.assertEqual(self.conn.execute('SELECT count(*) FROM charges').fetchone()[0],before+1)
            self.assertIn('click(400, 450',actions[0])
            gui.click.assert_not_called()

        def test_planner_and_grounding_over_mock_gemini(self):
            self.responses.extend([self.plan('agent.click("sample")'), '[500,250]'])
            _, actions = self.agent.predict('Synthetic form', self.obs)
            self.assertEqual(len(self.requests), 2)
            for url, body in self.requests:
                self.assertEqual((url.host, body['model']), ('mock.invalid', 'gemini-test'))
                self.assertIn('image_url', str(body['messages']))
            self.assertIn('click(400, 450', actions[0])
            gui.click.assert_not_called()

        def test_stop_during_grounding(self):
            def delayed(**kwargs):
                self.stop.set()
                return '[500,250]'
            with patch.object(self.aci.grounding_model, 'get_response', side_effect=delayed), \
                    self.assertRaises(r.TaskStopped):
                self.predict(self.plan('agent.click("sample")'))
            gui.click.assert_not_called()

        def test_bad_grounding_returns_wait(self):
            self.responses.append('no target, 2 candidates at 30 or 40')
            self.assertEqual(self.predict(self.plan('agent.click("sample")'))[1],[r._WAIT])
            self.assertEqual(len(self.requests),1)
            gui.click.assert_not_called()

        def test_coordinates_geometry_and_ocr(self):
            point = r._ground_point
            self.assertEqual(point('[500,250]',True,1600,900),[400,450])
            self.assertEqual(point('```json\n{"x":1000,"y":0}\n```',True,1600,900),[1599,0])
            self.assertEqual(point('(250, 300)',False,1600,900),[250,300])
            for raw in ['[1,2,3,4]','[-10,3]','{"x":true,"y":12}','{"x":12,"x":13,"y":14}',
                        '[0,1001]','[1.5,0]','{"x":NaN,"y":3}','123 456','no point']:
                with self.assertRaises(ValueError):
                    point(raw,True,1600,900)
            with patch.object(self.machine,'_raw_text_coords',return_value=[100,50]):
                gui.size.return_value=(3840,2160)
                try:
                    self.machine._refresh_screen_geometry()
                    self.assertEqual(self.aci.engine_params_for_grounding['grounding_width'],1920)
                    self.assertEqual(self.aci.generate_text_coords('word',self.obs),[200,100])
                    self.assertEqual(self.aci.resize_coordinates([100,50]),[200,100])
                finally:
                    gui.size.return_value=(1600,900)
                    self.machine._refresh_screen_geometry()

        def test_bad_ocr_never_selects_first_word(self):
            word = dict(left=2,top=1,width=4,height=6)
            with patch.object(self.aci,'get_ocr_elements',return_value=('Table', [word])), \
                    patch.object(self.aci.text_span_agent,'get_response',
                                 side_effect=['NONE','-1','0 or 1','1','0','0']):
                for _ in range(4):
                    with self.assertRaises(ValueError):
                        self.aci.generate_text_coords('sample', self.obs)
                self.assertEqual(self.aci.generate_text_coords('sample', self.obs, 'start'), [2,4])
                self.assertEqual(self.aci.generate_text_coords('sample', self.obs, 'end'), [6,4])

        def test_cancel_between_retries(self):
            def retry(**kwargs):
                self.stop.set()
                raise TimeoutError('synthetic transient failure')
            self.generator.get_response = Mock(side_effect=retry)
            with self.assertRaises(r.TaskStopped):
                self.agent.predict('sample', self.obs)
            self.generator.get_response.assert_called_once()
            self.assertFalse(self.requests)

        def test_cancelled_prediction_never_grounds(self):
            def answer(**kwargs):
                self.stop.set()
                return self.plan('agent.click("unused")')
            self.generator.get_response=answer
            with self.assertRaises(r.TaskStopped):
                self.agent.predict('sample', self.obs)
            self.assertFalse(self.requests)
            gui.click.assert_not_called()

        def test_reviewed_hints_on_synthetic_desktops(self):
            compare(self, r, gui)

        def test_window_identity_does_not_prove_semantic_success(self):
            # Same window, wrong row, scripted positive visual verification.
            # A window match alone must no longer permit the neighbouring row.
            prepare(self, gui)
            task = Task('list', 4, 'Amber', 8)
            raw = run(self, r, gui, task, 'direct', 'wrong_target', guard='window')
            self.assertFalse(raw['success'])
            self.assertEqual((raw['status'], raw['inputs']), ('interrupted', 0))
            safe = run(self, r, gui, task, 'direct', 'wrong_target', guard='pixels')
            self.assertEqual((safe['status'], safe['inputs']), ('interrupted', 0))
            valid = run(self, r, gui, task, 'direct', guard='pixels')
            self.assertEqual((valid['success'], valid['inputs']), (True, 1))

        def test_row_selection_requires_independent_proof(self):
            prepare(self, gui)
            task = Task('list', 4, 'Amber', 8)
            cases = (
                ('original_index', 'interrupted', 0), ('unavailable', 'interrupted', 0),
                ('duplicate', 'interrupted', 0), ('stop_while_reading', 'stopped', 0),
                ('false_selected', 'unverified', 1), ('replaced', 'unverified', 1),
                ('late_loss', 'unverified', 1), (None, 'done', 1),
            )
            for fault, status, inputs in cases:
                with self.subTest(fault=fault):
                    result = run(self, r, gui, task, 'direct', fault, guard='window')
                    self.assertEqual((result['status'], result['inputs']), (status, inputs))
                    self.assertEqual(result['success'], fault is None)
            keys = run(self, r, gui, task, 'usual', 'keyboard_mismatch', guard='window')
            self.assertEqual(keys['status'], 'unverified')

        def test_repeated_label_is_not_an_independent_target(self):
            prepare(self, gui)
            # Include the differently coloured, already-focused first row.
            for duplicate in ('0', '1', '2', '3', '5'):
                with self.subTest(duplicate=duplicate):
                    task = Task('list', 4, duplicate, 16)
                    rejected = run(self, r, gui, task, 'direct', guard='pixels')
                    self.assertEqual((rejected['status'], rejected['inputs']), ('interrupted', 0))

        def test_unreadable_neighbour_cannot_prove_a_unique_label(self):
            screen = Screen(Task('list', 4, 'Amber', 8))
            image = screen.frame()
            point = screen.center(4)
            self.assertTrue(visible_list_target(image, 'Amber', point))
            x, y = screen.center(1)
            image.paste('black', (x-23, y-9, x+23, y+10))
            self.assertFalse(visible_list_target(image, 'Amber', point))

        def test_rehearsal_rejects_unsafe_inputs(self):
            check_guards(self, r, gui)

    result=unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(IsolatedS3))
    sys.exit(not result.wasSuccessful())
