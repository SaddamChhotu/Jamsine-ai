"""#41. Synthetic frames, COM views and input methods only. No real input, profiles or network."""
import ast
import io
import math
from pathlib import Path
import re
import sys
from types import SimpleNamespace as Obj
from unittest import TestCase
from unittest.mock import Mock, patch

from PIL import Image

ROOT = Path(__file__).resolve().parents[1] / "resources/jasmine-computer"
sys.path.insert(0, str(ROOT))
import target_guard as target
from esc_guard import EscFilter

BASE = (1, 2, "CabinetWClass", (0, 0, 800, 600), "Samples")
WINDOW = BASE + ((1, "sample-a"),)
SWITCH = BASE + ((1, "sample-b"),)
PASS = {"previous action verification": "VERIFIED: Sample text appears on the form",
        "screenshot analysis": "The field contains Sample."}


class Targets(TestCase):
    def view(self, *paths):
        items = Obj(Count=len(paths), Item=lambda i: Obj(Path=paths[i]))
        return Obj(HWND=1, Document=Obj(Folder=Obj(Self=Obj(Path="samples")), SelectedItems=lambda: items))

    def test_selection_is_order_independent_and_not_a_path(self):
        a = target._explorer_key([self.view("one.txt", "two.txt")], 1)
        self.assertEqual(a, target._explorer_key([self.view("two.txt", "one.txt")], 1))
        self.assertNotIn("one.txt", str(a))
        self.assertNotEqual(a, target._explorer_key([self.view("one.txt", "other.txt")], 1))

    def test_ambiguous_explorer_or_missing_selected_file(self):
        for views in ([], [self.view(), self.view()], [self.view("")]):
            with self.assertRaises(target.TargetLost):
                target._explorer_key(views, 1)
        for request in ("selected file", "चुनी हुई फ़ाइल खोलो", "चयनित फाइल"):
            for key in (None, (0, "empty")):
                with self.assertRaises(target.TargetLost):
                    target.check_selection(BASE+(key,), request)
            target.check_selection(WINDOW, request)

    def test_pointer_on_neighbour_or_covered_window(self):
        windows = Mock()
        windows.WindowFromPoint.return_value = 8
        windows.IsChild.return_value = False
        with patch.dict(sys.modules, win32gui=windows):
            for action, args in (("click", [800, 10]), ("scroll", [1]), ("dragTo", [200, 10])):
                with self.assertRaises(target.TargetLost):
                    target.check_pointer(WINDOW, action, args, {}, (40, 50))
            windows.IsChild.return_value = True
            target.check_pointer(WINDOW, "click", [15, 12], {}, (40, 50))

    def test_escape_is_physical_not_synthetic(self):
        keys = EscFilter()
        self.assertEqual(keys.feed(27, True, True), (False, False))
        self.assertEqual(keys.feed(27, True, False), (True, True))
        self.assertEqual(keys.feed(27, True, False), (True, False))
        self.assertEqual(keys.feed(27, False, False), (True, False))

    def test_negative_or_ambiguous_evidence(self):
        self.assertFalse(target.confirmed({**PASS, "screenshot analysis":"The result is unchanged."}))
        self.assertTrue(target.confirmed(PASS))
        for text in ("", "DONE", "VERIFIED: output not found", "VERIFIED: partial delivery"):
            self.assertFalse(target.confirmed({**PASS, "previous action verification":text}))
        self.assertFalse(target.confirmed({**PASS, "screenshot analysis":""}))


class RowTests(TestCase):
    """Fake UIA elements. No reads from a real window, keyboard or clipboard."""
    def setUp(self):
        self.window = Obj(handle=1, control_type='Window')
        self.group = Obj(handle=0, control_type='List', parent=self.window, runtime_id=[8])
        self.rows = [Obj(name=label, parent=self.group, control_type='ListItem', handle=0,
                         runtime_id=[3, i], process_id=2, automation_id=f'cell{i}', visible=True,
                         enabled=True, rectangle=Obj(left=4, top=i*20, right=104, bottom=i*20+20))
                     for i,label in enumerate(['Blue', 'Amber'])]
        self.group.children = lambda: self.rows
        self.selected = None
        self.point = (12, 26)
        self.node = Obj(handle=0, control_type='Text', parent=self.rows[1])
        def read(current, point):
            return target._row_details(self.node, current, point, lambda item: item is self.selected)
        self.reader = patch.object(target, '_read_row', side_effect=read)
        self.reader.start()
        self.addCleanup(self.reader.stop)

    def click(self, text='Select row "Amber"'):
        proof = target.RowProof(text)
        proof.before(WINDOW, 'click', self.point, {}, (50, 50))
        return proof

    def test_exact_label_and_selected_state(self):
        proof = self.click()
        with self.assertRaises(target.TargetLost):
            proof.verify(WINDOW)
        self.selected = self.rows[1]
        proof.verify(WINDOW, final=True)
        self.rows[1].runtime_id = [3, 7]
        with self.assertRaises(target.TargetLost):
            proof.verify(WINDOW, final=True)

    def test_reordered_or_ambiguous_labels(self):
        for names in [('Amber','Blue'), (' AMBER ','Amber'), ('', 'Amber'), ('Blue','Amber Gold')]:
            self.rows[0].name, self.rows[1].name = names
            with self.subTest(names=names), self.assertRaises(target.TargetLost):
                self.click()
        self.rows[1].name = 'Amber'
        self.rows[1].rectangle.left = 50
        with self.assertRaises(target.TargetLost):
            self.click()

    def test_task_anchor_and_hindi(self):
        self.rows[1].name = 'नीला कमल'
        self.selected = self.rows[1]
        self.click('सूची में “नीला कमल” चुनो').verify(WINDOW, final=True)
        self.click('नीला कमल वाली पंक्ति चुनें').verify(WINDOW, final=True)
        for request in ['click Blue', 'select row 4', 'click "Blue" after "नीला कमल"']:
            with self.subTest(request=request), self.assertRaises(target.TargetLost):
                self.click(request)

    def test_no_selection_proof_for_unknown_control(self):
        self.node = Obj(handle=0, control_type='Button', parent=self.window)
        self.click('Click Save').verify(WINDOW, final=True)
        self.click('Record a video').verify(WINDOW, final=True)
        with self.assertRaises(target.TargetLost):
            self.click('Select "Amber"')
        with self.assertRaises(target.TargetLost):
            self.click()
        self.node.parent = None
        with self.assertRaises(target.TargetLost):
            self.click()

    def test_keyboard_needs_the_right_item_before_enter(self):
        proof = target.RowProof('Select row Amber')
        proof.before(WINDOW, 'hotkey', ['down'], {}, None)
        self.selected = self.rows[0]
        with self.assertRaises(target.TargetLost):
            proof.before(WINDOW, 'hotkey', ['enter'], {}, None)
        self.selected = self.rows[1]
        proof.before(WINDOW, 'hotkey', ['enter'], {}, None)
        proof.verify(WINDOW, final=True)

    def test_selection_item_adapter_with_synthetic_com(self):
        # Use the installed adapter code but provide a fake COM boundary.
        self.reader.stop()
        api, com, elements, definitions = Mock(), Mock(), Mock(), Mock()
        elements.UIAElementInfo.from_point.return_value = self.node
        elements.UIAElementInfo.return_value = self.node
        self.rows[1].element = object()
        definitions.get_elem_interface.return_value.CurrentIsSelected = True
        with patch.dict(sys.modules, {'pythoncom':com, 'pywinauto':api,
                        'pywinauto.uia_element_info':elements, 'pywinauto.uia_defines':definitions}):
            proof = self.click()
            proof.verify(WINDOW, final=True)
            definitions.get_elem_interface.assert_called_with(self.rows[1].element, 'SelectionItem')
            definitions.get_elem_interface.side_effect = RuntimeError('unavailable')
            with self.assertRaises(target.TargetLost):
                proof.verify(WINDOW, final=True)
            self.assertEqual(com.CoInitialize.call_count, com.CoUninitialize.call_count)


class Actions(TestCase):
    def setUp(self):
        tree = ast.parse((ROOT/"runner.py").read_text("utf-8"))
        functions = [n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)
                     and n.name in ("_loop", "_exec_safe_action", "_interruptible_sleep", "_literal", "_pointer_move", "_pointer_target", "_confirmed_button_step")]
        allow = next(n for n in tree.body if isinstance(n, ast.Assign)
                     and getattr(n.targets[0], "id", None) == "_ALLOWED_PYAUTOGUI_CALLS")
        self.gui = Mock()
        self.gui.position.return_value = (20,20)
        self.active = Mock(return_value=WINDOW)
        self.stop = Mock()
        self.stop.is_set.return_value = self.stop.wait.return_value = False
        self.t = Obj(stop=self.stop, input_guard=Obj(armed=True), release_failed=None, release_button=None, text="check selected file", id="test", max_steps=3, verified=0, attempted=0)
        self.agent = Obj(scaled_w=100, scaled_h=100, agent=Mock())
        self.env = dict(math=math, re=re, io=io, ast=ast, Image=Image, TaskStopped=InterruptedError,
                        UserInterrupted=BlockingIOError, target_guard=target, pyautogui=self.gui, emit=Mock(),
                        _check_foreground_safe_for_capture=self.active, _plan_sections=lambda x:x,
                        _clip=lambda x,n:x, USER_MOUSE_MOVE_PX=4, POST_ACTION_WAIT_S=1,
                        _SLEEP_RE=re.compile('NO_MATCH'))
        import __future__
        exec(compile(ast.Module([allow,*functions], []), 'classic', 'exec',
                     flags=__future__.annotations.compiler_flag), self.env)
        self.addCleanup(patch.stopall)
        patch.dict(sys.modules, pyperclip=Mock()).start()
        patch.object(target, '_read_row', return_value=None).start()

    def simulate(self, actions, colors):
        self.gui.screenshot.side_effect = [Image.new("RGB", (100,100), c) for c in colors]
        self.agent.agent.predict.side_effect = [({"plan":plan}, [code]) for code,plan in actions]
        return self.env["_loop"](self.agent, self.t)

    def test_no_input_after_monitor_lost_during_prediction(self):
        self.t.input_guard = Obj(armed=False)
        with self.assertRaises(BlockingIOError):
            self.simulate([("pyautogui.press('tab')", {})], ["white"]*3)
        self.gui.press.assert_not_called()

    def test_failed_modifier_release_latches_and_blocks_next_action(self):
        import threading
        latch = threading.Event()
        self.gui.keyUp.side_effect = [RuntimeError("release failed"),None]
        action = self.env["_exec_safe_action"]
        def after_down(seconds):
            if self.gui.keyDown.call_count == 2:
                raise InterruptedError()
        with self.assertRaisesRegex(RuntimeError, "release"):
            action("pyautogui.keyDown('ctrl'); pyautogui.keyDown('shift'); pyautogui.press('a')",
                   after_down,WINDOW, release_failed=latch)
        self.assertTrue(latch.is_set())
        self.assertEqual([c.args[0] for c in self.gui.keyUp.call_args_list],["shift","ctrl"])
        with self.assertRaisesRegex(RuntimeError,"release"):
            action("pyautogui.press('a')",Mock(),WINDOW, release_failed=latch)
        self.gui.press.assert_not_called()

    def test_monitor_drops_inside_action_boundary(self):
        guard = Obj(armed=True)
        def lose_monitor(*args):
            guard.armed = False
        with patch.object(target, 'check_pointer', side_effect=lose_monitor):
            with self.assertRaises(BlockingIOError):
                self.env["_exec_safe_action"]("pyautogui.click(5,5)",
                    self.env["_interruptible_sleep"](self.stop,guard),WINDOW)
        self.gui.click.assert_not_called()

    def test_button_cleanup_never_recenters_or_releases_unowned_input(self):
        up = Mock()
        with patch.object(target,"check_point"):
            self.env["_exec_safe_action"]("pyautogui.mouseDown(); pyautogui.mouseUp(); pyautogui.mouseUp()",
                                          Mock(), WINDOW, release_button=up)
        up.assert_called_once_with("left")
        self.gui.moveTo.assert_not_called()
        self.gui.mouseUp.assert_not_called()

    def test_guard_loss_during_held_wait_releases_before_next_step(self):
        guard = Obj(armed=True)
        def wait(duration):
            if duration:
                self.assertLessEqual(duration, .03)
                guard.armed = False
            return False
        self.stop.wait.side_effect = wait
        released = []
        self.gui.keyUp.side_effect = released.append
        with patch.object(target, "check_point"), self.assertRaises(BlockingIOError):
            self.env["_exec_safe_action"](
                "pyautogui.keyDown('shift'); pyautogui.mouseDown(); time.sleep(5); pyautogui.keyDown('ctrl')",
                self.env["_interruptible_sleep"](self.stop,guard), WINDOW, release_button=released.append)
        self.assertEqual(released, ["left","shift"])
        self.gui.keyDown.assert_called_once_with("shift")

    def test_two_steps_and_final_visual_check(self):
        actions = [("pyautogui.press('tab')",{}), ("pyautogui.write('sample')",PASS), ("DONE",PASS)]
        self.assertEqual(self.simulate(actions, ["white"]*2+["gray"]*3+["black"]*3), "done")
        self.assertEqual((self.t.verified,self.t.attempted), (2,2))

    def test_unrelated_motion_cannot_confirm_or_authorize_next_action(self):
        self.assertEqual(self.simulate([("pyautogui.press('tab')",{})],
                                       ["white","white","black","gray"]), "unverified")
        self.assertEqual(self.agent.agent.predict.call_count, 1)
        self.gui.press.assert_called_once_with("tab")
        self.assertEqual(self.t.verified, 0)

    def test_single_named_click_requires_bound_control_and_no_replay(self):
        self.t.text='click "Example" button'
        self.t.overlay=True
        self.env["time"]=Obj(time=lambda:123)
        click="pyautogui.click(20,20,clicks=1,button='left')"
        with patch.object(target,'check_point'), patch.object(target,'_named_button',return_value=((1,), (2,4,35,36))):
            with self.assertRaises(BlockingIOError):
                self.simulate([(click,{}),(click,PASS)], ["white"]*2+["black"]*3)
        self.gui.click.assert_called_once()

    def test_named_button_replacement_or_substitute_refused(self):
        self.t.text='"Example" बटन पर क्लिक करो'
        with patch.object(target,'check_point'), patch.object(target,'_named_button',side_effect=[(1,2),(2,2)]):
            for action in ("pyautogui.click(20,20)", "pyautogui.click(20,20,clicks=2)", "pyautogui.press('enter')"):
                with self.assertRaises(BlockingIOError):
                    self.simulate([(action,{})], ["white"]*2)
        self.gui.click.assert_not_called()
        self.gui.press.assert_not_called()

    def test_transient_change_does_not_verify_or_authorize_next_step(self):
        actions = [("pyautogui.press('tab')", {}), ("pyautogui.press('enter')", PASS), ("DONE", PASS)]
        # A transient frame after Tab reverted before the next observation.
        result = self.simulate(actions, ["white","white","black","white","white","gray","gray","gray"])
        self.assertEqual(result, "unverified")
        self.gui.press.assert_called_once_with("tab")
        self.assertEqual(self.t.verified, 0)

    def test_stale_final_readback_never_emits_early_verified(self):
        result = self.simulate([("pyautogui.press('tab')",{}), ("DONE",PASS)],
                               ["white","white","gray","gray","white"])
        self.assertEqual(result,"unverified")
        self.assertEqual(self.t.verified,0)
        self.assertNotIn("action_verified",[c.args[0] for c in self.env["emit"].send.call_args_list])

    def test_stale_before_next_input_never_emits_verified(self):
        with self.assertRaises(BlockingIOError):
            self.simulate([("pyautogui.press('tab')",{}),("pyautogui.press('enter')",PASS)],
                          ["white","white","gray","gray","black"])
        self.gui.press.assert_called_once_with("tab")
        self.assertEqual(self.t.verified,0)

    def test_wait_cannot_commit_a_reverted_step(self):
        actions = [("pyautogui.press('tab')",{}), ("time.sleep(1)",PASS), ("DONE",PASS)]
        self.assertEqual(self.simulate(actions, ["white","white","black","black","white","white"]), "unverified")
        self.assertEqual(self.t.verified,0)

    def test_wait_then_stable_result_credits_only_the_input_step(self):
        actions = [("pyautogui.press('tab')",{}), ("time.sleep(1)",PASS), ("DONE",PASS)]
        self.assertEqual(self.simulate(actions, ["white","white","black","black","black","black"]), "done")
        self.assertEqual([c.kwargs["step"] for c in self.env["emit"].send.call_args_list
                          if c.args[0]=="action_verified"],[1])

    def button_fixture(self):
        self.t.overlay=True
        self.t.text="Check test button once"
        self.t.id="one"
        self.stop.is_set.return_value=False
        self.stop.wait.return_value=False
        self.gui.position.return_value=(20,20)
        self.guard=Obj(armed=True)
        self.sample=[WINDOW,125,(0,0,40,40),"Check once",0]
        self.ready=True
        self.proof=target.ButtonProof(self.t,(20,20),lambda:tuple(self.sample),
                                     lambda:self.ready,"Check once","Checked once")
        self.pump=Mock()
        self.ring=Mock()
        self.gui.click.reset_mock(side_effect=True)

    def dispatch(self):
        with patch.object(target, "check_point"):
            return self.env["_confirmed_button_step"](self.t,self.proof,self.guard,self.pump,self.ring)

    def test_button_confirmation_required_exact_once(self):
        for decision in (False, None, "yes", 1, {"ok":True}):
            self.button_fixture()
            with self.assertRaises(target.TargetLost):
                self.proof.confirm(lambda:decision)
            with self.assertRaises(target.TargetLost):
                self.proof.confirm(lambda:True)
            with self.assertRaises(target.TargetLost):
                self.dispatch()
            self.gui.click.assert_not_called()

    def test_button_no_guide_or_stale_approval(self):
        for text in ("sirf dekho", "Don't touch anything", "कुछ भी मत छूना"):
            self.button_fixture()
            self.t.text=text
            ask=Mock(return_value=True)
            with self.assertRaises(target.TargetLost):
                self.proof.confirm(ask)
            ask.assert_not_called()
        self.button_fixture()
        def changed():
            self.sample[1]=111
            return True
        with self.assertRaises(target.TargetLost):
            self.proof.confirm(changed)
        self.gui.click.assert_not_called()

    def test_button_refuses_changed_identity_label_or_stop_before_dispatch(self):
        for mode in ("task","instruction","focus","covered","child","bounds","label","notice","clock","pointer","stop","guard"):
            with self.subTest(mode=mode):
                self.button_fixture()
                self.proof.confirm(lambda:True)
                if mode=="task": self.t.id="new"
                if mode=="instruction": self.t.text="show only"
                if mode=="focus": self.sample[0]=SWITCH
                if mode=="covered": self.ready=False
                if mode=="child": self.sample[1]=222
                if mode=="bounds": self.sample[2]=(1,1,39,39)
                if mode=="label": self.sample[3]="different"
                if mode=="notice": self.sample[4]=1
                if mode=="clock": self.proof._clock=lambda:float('inf')
                if mode=="pointer": self.gui.position.return_value=(30,30)
                if mode=="stop": self.stop.is_set.return_value=True
                if mode=="guard": self.guard.armed=False
                with self.assertRaises((target.TargetLost,BlockingIOError)):
                    self.dispatch()
                self.gui.click.assert_not_called()
                self.ring.assert_not_called()
                with self.assertRaises(target.TargetLost):
                    self.dispatch()

    def test_button_after_click_needs_same_target_one_notice_and_expected_result(self):
        for idx,val in [(0,SWITCH),(1,432),(2,(0,0,42,42)),(3,"Check once"),(4,0),(4,2),(4,True)]:
            with self.subTest(field=idx,value=val):
                self.button_fixture()
                self.proof.confirm(lambda:True)
                def effect():
                    self.sample[3:]=["Checked once",1]
                    self.sample[idx]=val
                self.gui.click.side_effect=effect
                with self.assertRaises(target.TargetLost):
                    self.dispatch()
                with self.assertRaises(target.TargetLost):
                    self.dispatch()
                self.gui.click.assert_called_once()
                self.ring.assert_called_once_with(20,20)

    def test_button_user_takeover_after_click_prevents_success(self):
        self.button_fixture()
        self.proof.confirm(lambda:True)
        def effect():
            self.sample[3:]=["Checked once",1]
            self.stop.wait.return_value=True
        self.gui.click.side_effect=effect
        with self.assertRaises(InterruptedError):
            self.dispatch()
        self.ring.assert_not_called()
        self.gui.click.assert_called_once()

    def test_button_one_click_one_proof_no_replay(self):
        self.button_fixture()
        self.proof.confirm(lambda:True)
        self.pump.side_effect=lambda:self.sample.__setitem__(slice(3,None),["Checked once",1])
        result=self.dispatch()
        self.assertEqual(result,dict(id="one",attempted=1,verified=1,status="done"))
        with self.assertRaises(target.TargetLost):
            self.dispatch()
        with self.assertRaises(target.TargetLost):
            self.proof.verify()
        self.gui.click.assert_called_once_with()
        self.ring.assert_called_once_with(20,20)

    def test_readback_rejects_transient_identity_change_and_delayed_duplicate(self):
        for mode in ("transient", "duplicate", "reverted"):
            with self.subTest(mode=mode):
                self.button_fixture()
                self.proof.confirm(lambda:True)
                def process():
                    n=self.pump.call_count
                    self.sample[1]=126 if n==3 and mode=="transient" else 125
                    self.sample[3:]=["Checked once",1]
                    if n==21 and mode=="duplicate": self.sample[4]=2
                    if n==21 and mode=="reverted": self.sample[3]="Waiting"
                self.pump.side_effect=process
                with self.assertRaises(target.TargetLost): self.dispatch()
                with self.assertRaises(target.TargetLost): self.dispatch()
                self.gui.click.assert_called_once()

    def test_blind_done(self):
        self.assertEqual(self.simulate([("DONE",PASS)], ["white"]), "unverified")

    def test_unchanged_after_input_never_retries(self):
        self.assertEqual(self.simulate([("pyautogui.press('tab')",{})], ["white"]*3), "unverified")
        self.gui.press.assert_called_once()

    def test_late_frame_or_no_proof(self):
        for verdict in ({},PASS):
            self.t.attempted = self.t.verified = 0
            actions = [("pyautogui.press('tab')",{}), ("DONE",verdict)]
            self.assertEqual(self.simulate(actions, ["white"]*2+["black"]*2+["white"]), "unverified")

    def test_same_window_selection_changed_before_input(self):
        self.active.side_effect=[WINDOW,WINDOW,SWITCH]
        with self.assertRaises(BlockingIOError):
            self.simulate([("pyautogui.press('enter')",{})], ["white"])
        self.gui.press.assert_not_called()

    def test_guarded_compound_command_refused_before_first_click(self):
        with self.assertRaises(BlockingIOError):
            self.env["_exec_safe_action"]("pyautogui.click(2,3); pyautogui.press('enter')", Mock(), WINDOW)
        self.gui.click.assert_not_called()
        self.gui.press.assert_not_called()

    def test_mouse_stop_during_typing_no_second_chunk(self):
        def typed(*a, **kw):
            self.stop.wait.return_value=True
        self.gui.write.side_effect=typed
        with self.assertRaises(InterruptedError):
            self.simulate([("pyautogui.write('sample text two')",{})], ["white"]*2)
        self.gui.write.assert_called_once()

    def test_focus_lost_after_action_no_second_prediction(self):
        self.gui.press.side_effect=lambda *a: setattr(self.active, "return_value", SWITCH)
        with self.assertRaises(BlockingIOError):
            self.simulate([("pyautogui.press('enter')",{})], ["white"]*2)
        self.agent.agent.predict.assert_called_once()

    def test_stop_while_waiting_for_prediction(self):
        self.gui.screenshot.return_value = Image.new("RGB", (100,100))
        def late(**kwargs):
            self.stop.is_set.return_value = True
            return {"plan":{}}, ["pyautogui.click(2,3)"]
        self.agent.agent.predict.side_effect = late
        with self.assertRaises(InterruptedError):
            self.env["_loop"](self.agent, self.t)
        self.gui.click.assert_not_called()
        self.env["emit"].send.assert_not_called()

    def test_invalid_tail_or_nested_call_prevents_all_input(self):
        for command in ("pyautogui.moveTo(1,2); other.bad()",
                        "pyautogui.press(pyautogui.moveTo(1,2))"):
            with self.assertRaises(ValueError):
                self.env["_exec_safe_action"](command, Mock(), WINDOW)
        self.gui.moveTo.assert_not_called()
        self.gui.press.assert_not_called()

    def clicked_row(self):
        proof = target.RowProof('Select row "Amber"')
        self.amber = (('row', 1), 'amber', ['amber', 'blue'], True)
        target._read_row.return_value = self.amber
        proof.before(WINDOW, 'click', (8, 9), {}, None)
        return proof

    def test_click_then_focus_drift_in_same_window(self):
        proof = self.clicked_row()
        for focused in (None, (('other', 1), 'amber', ['amber'], True),
                        (('row', 2), 'blue', ['blue'], True)):
            target._read_row.side_effect = lambda w, xy: self.amber if xy else focused
            for code in ("pyautogui.press('enter')", "pyautogui.hotkey('ctrl','v')",
                         "pyperclip.copy('sample')", "pyautogui.keyDown('shift')"):
                with self.subTest(code=code, focus=focused), self.assertRaises(BlockingIOError):
                    self.env["_exec_safe_action"](code, Mock(), WINDOW, proof)
        self.gui.press.assert_not_called()
        self.gui.hotkey.assert_not_called()
        self.gui.keyDown.assert_not_called()
        sys.modules['pyperclip'].copy.assert_not_called()

    def test_click_then_enter_matching_focus(self):
        proof = self.clicked_row()
        self.env["_exec_safe_action"]("pyautogui.press('enter')", Mock(), WINDOW, proof)
        self.gui.press.assert_called_once_with('enter')

    def test_focus_drift_between_typing_chunks(self):
        proof = self.clicked_row()
        target._read_row.side_effect = lambda w, xy: self.amber if xy or not self.gui.write.called else None
        with self.assertRaises(BlockingIOError):
            self.env["_exec_safe_action"]("pyautogui.write('sample text two')", Mock(), WINDOW, proof)
        self.gui.write.assert_called_once_with('sample text ', interval=0)

    def test_stop_during_row_resolution(self):
        proof = self.clicked_row()
        def resolve(*args):
            self.stop.wait.return_value = True
            return self.amber
        target._read_row.side_effect = resolve
        with patch.object(target, 'check_point') as point, self.assertRaises(InterruptedError):
            self.env["_exec_safe_action"]("pyautogui.click(8,9)",
                    self.env["_interruptible_sleep"](self.stop), WINDOW, proof)
        point.assert_called_once()
        self.gui.click.assert_not_called()

    def test_single_screen_exact_visible_unique_target_required(self):
        api=Mock()
        api.GetAsyncKeyState.return_value=0
        metrics={80:1,0:800,1:600}
        api.GetSystemMetrics.side_effect=metrics.get
        self.env.update(ctypes=Obj(windll=Obj(user32=api)),_fg_process_name=lambda hwnd:'fixture')
        win=Mock()
        win.GetWindowText.return_value="Samples"
        matches=[1]
        win.EnumWindows.side_effect=lambda f,arg:[f(h,arg) for h in matches]
        self.gui.size.return_value=(800,600)
        point=dict(title="Samples",x=31,y=75)
        resolve=self.env['_pointer_target']
        with patch.dict(sys.modules,win32gui=win),patch.object(target,'check_point'):
            self.assertEqual(resolve(point),WINDOW)
            for bad in [dict(x=True),dict(x=800),dict(y=-1),dict(y=4.5),dict(title='samples')]:
                with self.assertRaises(BlockingIOError):
                    resolve({**point,**bad})
            metrics[80]=2
            with self.assertRaises(BlockingIOError):
                resolve(point)
            metrics[80]=1
            matches.append(2)
            with self.assertRaises(BlockingIOError):
                resolve(point)
        self.gui.moveTo.assert_not_called()
        self.gui.click.assert_not_called()

    def test_abort_probe_has_no_click_backend_or_retry(self):
        from s3_pointer_windows import ProbeBackend, CounterReached
        validate = Mock()
        stub = ProbeBackend(self.gui, (40,50), validate)
        with self.assertRaises(RuntimeError):
            stub.moveTo(50,40)
        stub.moveTo(40,50)
        with self.assertRaises(RuntimeError):
            stub.moveTo(40,50)
        with self.assertRaises(CounterReached):
            stub.click()
        self.gui.moveTo.assert_called_once_with(40,50)
        validate.assert_called_once()
        self.assertEqual(stub.attempts,1)
        self.gui.click.assert_not_called()
        self.assertFalse(hasattr(stub,"keyDown"))

    def test_stop_in_both_pointer_waits_blocks_pending_dispatch(self):
        from s3_pointer_windows import ProbeBackend
        from unittest.mock import patch
        self.env["time"] = Obj(time=lambda:10)
        self.env["_pointer_target"] = Mock(return_value=WINDOW)
        req = dict(title="Test",x=35,y=40,expires=15000)
        with patch.object(target,"check_point"):
            for delay,moves in [(.85,0),(.75,1)]:
                self.gui.position.return_value = (20,20)
                self.gui.moveTo.side_effect=lambda *xy:setattr(self.gui.position,"return_value",xy)
                stub = ProbeBackend(self.gui,(35,40),Mock())
                self.env["pyautogui"] = stub
                self.stop.wait.side_effect=lambda seconds: seconds==delay
                with self.assertRaises(InterruptedError):
                    self.env["_pointer_move"](self.t,req,Obj(armed=True))
                    stub.click()
                self.assertEqual((stub.moves,stub.attempts),(moves,0))
        self.gui.click.assert_not_called()

    def test_explicit_move_readback_no_click_no_replay(self):
        self.env['time']=Mock(time=lambda:10)
        self.env['_pointer_target']=Mock(return_value=WINDOW)
        request=dict(title='Test',x=35,y=40,expires=15000)
        self.t.overlay=True
        guard=Mock(armed=True)
        with patch.object(target,'check_point'):
            with self.assertRaises(BlockingIOError):
                self.env['_pointer_move'](self.t,request,guard)
            self.assertNotIn('cursor_move',[c.args[0] for c in self.env['emit'].send.call_args_list])
            self.gui.moveTo.side_effect=lambda *xy:setattr(self.gui.position,'return_value',xy)
            self.assertEqual(self.env['_pointer_move'](self.t,request,guard)['verified'],1)
            self.gui.click.assert_not_called()
            self.stop.wait.return_value=True
            with self.assertRaises(InterruptedError):
                self.env['_pointer_move'](self.t,request,guard)
            self.assertEqual(self.gui.moveTo.call_count,2)

    def test_visual_observer_excludes_non_click_input(self):
        callback = Mock()
        with patch.object(target,'check_point'):
            for code in ("pyautogui.moveTo(75,10)", "pyautogui.scroll(3)",
                         "pyautogui.press('tab')", "pyautogui.mouseDown()"):
                self.env['_exec_safe_action'](code,Mock(),WINDOW,None,callback)
            callback.assert_not_called()
            self.gui.position.return_value = (7,9)
            self.env['_exec_safe_action']("pyautogui.click(7,9,clicks=2)",Mock(),WINDOW,None,callback)
            callback.assert_called_once_with(7,9)

    def test_only_returned_click_emits_task_step_feedback(self):
        self.t.overlay = True
        self.env['time'] = Mock(time=lambda:10)
        self.t.max_steps = 1
        def events():
            return [c for c in self.env['emit'].send.call_args_list if c.args[0]=='cursor_click']
        with patch.object(target, 'check_point'):
            self.gui.click.side_effect = RuntimeError('blocked')
            with self.assertRaises(RuntimeError):
                self.simulate([('pyautogui.click(12,34)',{})],['white']*2)
            self.assertFalse(events())
            self.gui.click.side_effect = None
            self.gui.position.return_value = (12,34)
            self.simulate([('pyautogui.click(12,34)',{})],['white']*2+['black'])
            self.assertEqual(len(events()),1)
            self.assertEqual(events()[0].kwargs,dict(id='test',step=1,x=12,y=34,at=10000))
            self.gui.click.side_effect = lambda *a: setattr(self.stop.is_set, 'return_value', True)
            with self.assertRaises(InterruptedError):
                self.simulate([('pyautogui.click(12,34)',{})],['white']*2+['black'])
            self.assertEqual(len(events()),1)

    def test_stop_before_copy_and_during_wait(self):
        for command in ("pyperclip.copy('sample')", "import time; time.sleep(1.333)"):
            with self.assertRaises(InterruptedError):
                self.env["_exec_safe_action"](command, Mock(side_effect=InterruptedError), WINDOW)
        sys.modules['pyperclip'].copy.assert_not_called()
