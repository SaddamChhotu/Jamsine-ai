"""Isolated screen-control regression checks. Fake cursor and capture only."""
import ast, asyncio, io, math, re, sys
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import Mock, patch
BASE=Path(__file__).resolve().parents[1]/'resources'
sys.path.insert(0,str(BASE/'jasmine-voice'))
from jasmine_voice import screen,config
from jasmine_voice.hands import Shot

class QualityScreen(IsolatedAsyncioTestCase):
    def setUp(self):
        self.events=[]
        self.h=Mock(available=True)
        self.h.user_moved.return_value=False
        self.h.active_window_info.return_value={'hwnd':11}
        self.h.capture.return_value=Shot(b'frame',1000,900)
        async def run(fn,*a,**kw):
            return fn(*a,**kw)
        self.h.run=run
        self.s=screen.ScreenTools(aim='grid',hands=self.h,limits=config.ScreenLimits(),
            emit=lambda *a,**kw:self.events.append(kw))
        self.t=Mock()
        self.t.message_seq.return_value=1
        self.t.later_tool_names.return_value=[]
        self.s.bind(self.t)
        self.addCleanup(patch.stopall)
        patch.object(screen,'mouse_taken',return_value=False).start()
    async def test_move_uses_reference_and_hold_and_no_click(self):
        await self.s.call('screenshot',{})
        for xy in ([True,2], ['5',3], [3.8,4], [1,-1], [1001,2]):
            with self.assertRaises(screen.HandsError):
                self.s._pixel({'coordinate':xy},'coordinate')
        with patch.object(screen,'HOLD_MAX_SECS',0):
            self.s.user_speaking(True)
            self.assertTrue((await self.s.call('mouse_move',{'coordinate':[30,40]}))['is_error'])
        self.h.move.assert_not_called()
        self.assertFalse(any(e['phase'].startswith('cursor_') for e in self.events))

    async def test_move_and_click_tagged_from_hands_only(self):
        self.h.capture.side_effect=[Shot(x,1000,900) for x in
                                    (b'frame',b'frame',b'frame',b'frame',b'focused')]
        self.h.move.return_value=(13,14)
        self.h.click.return_value=(31,41)
        await self.s.call('screenshot',{})
        for i,name in enumerate(('mouse_move','left_click'),2):
            self.t.message_seq.return_value=i
            self.assertFalse((await self.s.call(name,{'coordinate':[30,40]}))['is_error'])
        markers=[e for e in self.events if e['phase'].startswith('cursor_')]
        self.assertEqual([(e['phase'],e['x'],e['y'],e['step']) for e in markers],
                         [('cursor_move',13,14,2),('cursor_click',31,41,3)])
        self.assertEqual({e['run'] for e in markers},{self.events[0]['run']})

    async def test_tab_and_submit_cannot_run_blindly(self):
        for args in ({'text':'Tab Return'}, {'text':'Return','repeat':2}):
            self.t.message_seq.return_value += 1
            self.assertTrue((await self.s.call('key',args))['is_error'])
        self.h.press.assert_not_called()
        self.t.message_seq.return_value += 1
        self.h.capture.side_effect=[Shot(x,1000,900) for x in (b'frame',b'saved')]
        self.assertFalse((await self.s.call('key',{'text':'ctrl+s'}))['is_error'])
        self.h.press.assert_called_once()
    async def test_window_switched_after_view_no_click(self):
        await self.s.call('screenshot',{})
        self.h.active_window_info.return_value={'hwnd':22}
        result=await self.s.call('left_click',{'coordinate':[60,80]})
        self.assertTrue(result['is_error'])
        self.h.click.assert_not_called()
    async def test_same_window_tab_change_and_resize_invalidate_target(self):
        for change in (dict(title='Other tab'),dict(width=750)):
            self.t.message_seq.return_value+=1
            active=dict(hwnd=11,title='Form',width=800)
            self.h.active_window_info.return_value=active
            await self.s.call('screenshot',{})
            self.h.active_window_info.return_value={**active,**change}
            self.assertTrue((await self.s.call('left_click',{'coordinate':[50,60]}))['is_error'])
        self.h.click.assert_not_called()

    def test_local_target_change_blocks_click_but_distant_clock_does_not(self):
        from PIL import Image
        def frame(x):
            image=Image.new('RGB',(600,400),'white')
            if x is not None:
                image.paste('black',(x,192,x+18,208))
            out=io.BytesIO()
            image.save(out,format='JPEG',quality=80)
            return Shot(out.getvalue(),600,400)
        before=frame(None)
        self.assertTrue(screen._same_target(before,frame(50),((0.5,0.5),)))
        self.assertFalse(screen._same_target(before,frame(292),((0.5,0.5),)))

    async def test_changed_content_and_unknown_window_block_input(self):
        for active in (None,{'hwnd':11}):
            self.t.message_seq.return_value+=1
            self.h.active_window_info.return_value=active
            self.h.capture.return_value=Shot(b'old',1000,900)
            await self.s.call('screenshot',{})
            self.h.capture.return_value=Shot(b'new' if active else b'old',1000,900)
            self.assertTrue((await self.s.call('left_click',{'coordinate':[50,60]}))['is_error'])
        self.h.click.assert_not_called()

    async def test_stop_blocks_late_action_until_a_new_turn(self):
        await self.s.call('screenshot',{})
        self.s.stop()
        self.t.message_seq.return_value+=1
        self.assertTrue((await self.s.call('type',{'text':'late'}))['is_error'])
        self.h.type_text.assert_not_called()
        self.s.turn_ended(True)
        self.s.user_spoke('नई रिपोर्ट खोलो')
        self.assertFalse((await self.s.call('screenshot',{}))['is_error'])

    async def test_speech_timeout_never_authorizes_a_click(self):
        await self.s.call('screenshot',{})
        with patch.object(screen,'HOLD_MAX_SECS',0):
            self.s.user_speaking(True)
            result=await self.s.call('left_click',{'coordinate':[60,80]})
            self.assertTrue(result['is_error'])
            self.h.click.assert_not_called()
        self.s.user_speaking(False)

    async def test_observe_before_next_action(self):
        await self.s.call('screenshot',{})
        self.h.capture.side_effect=[Shot(x,1000,900) for x in (b'frame', b'focused', b'focused', b'typed')]
        self.t.later_tool_names.return_value=[screen.PREFIX+'type']
        first=await self.s.call('left_click',{'coordinate':[70,80]})
        self.assertFalse(first['is_error'])
        second=await self.s.call('type',{'text':'do not type blindly'})
        self.h.type_text.assert_not_called()
        self.assertTrue(second['is_error'])
        self.assertEqual(first['content'][-1]['type'],'image')
        self.t.message_seq.return_value=2
        self.assertFalse((await self.s.call('type',{'text':'verified'}))['is_error'])
        self.h.type_text.assert_called_once()
    async def test_failed_final_step_is_not_done(self):
        self.assertTrue((await self.s.call('type',{'text':''}))['is_error'])
        self.s.turn_ended(False)
        self.assertNotEqual(self.events[-1]['status'],'done')
    async def test_selected_file_switched_in_same_explorer_window(self):
        self.h.active_window_info.return_value={'hwnd':11,'_target':(11,'sample-a')}
        await self.s.call('screenshot',{})
        self.h.active_window_info.return_value={'hwnd':11,'_target':(11,'sample-b')}
        self.assertTrue((await self.s.call('key',{'text':'Return'}))['is_error'])
        self.h.press.assert_not_called()
        self.s.turn_ended(False)
        self.assertEqual(self.events[-1]['status'],'interrupted')

    async def test_unconfirmed_action_stops_queue_and_hud(self):
        await self.s.call('screenshot',{})
        self.assertTrue((await self.s.call('left_click',{'coordinate':[60,80]}))['is_error'])
        self.t.message_seq.return_value+=1
        self.assertTrue((await self.s.call('key',{'text':'Return'}))['is_error'])
        self.h.press.assert_not_called()
        self.s.turn_ended(False)
        self.assertEqual(self.events[-1]['status'],'unverified')
        self.h.end_guard.assert_called_once()

    async def test_physical_takeover_during_turn_stays_stopped(self):
        await self.s.call('screenshot',{})
        self.h.taken_over=True
        self.assertTrue((await self.s.call('key',{'text':'Return'}))['is_error'])
        self.h.press.assert_not_called()
        self.s.turn_ended(False)
        self.assertEqual(self.events[-1]['status'],'stopped')

    async def test_private_window_after_click_blocks_capture(self):
        await self.s.call('screenshot',{})
        self.h.click.side_effect=lambda *a:setattr(self.h.active_window_info,'return_value',{'hwnd':77,'sensitivity':'private'})
        self.assertTrue((await self.s.call('left_click',{'coordinate':[50,60]}))['is_error'])
        self.assertEqual(self.h.capture.call_count,2)  # original and pre-click only
    async def test_stop_while_queued_cancels_both(self):
        await self.s.call('screenshot',{})
        first=asyncio.create_task(self.s.call('left_click',{'coordinate':[55,66]}))
        await asyncio.sleep(.03)
        second=asyncio.create_task(self.s.call('type',{'text':'late'}))
        await asyncio.sleep(.03)
        self.s.stop()
        results=await asyncio.gather(first,second)
        self.h.type_text.assert_not_called()
        self.assertTrue(all(r['is_error'] for r in results))

class StopBoundary(TestCase):
    def setUp(self):
        from jasmine_voice import hands
        self.h = hands.Hands()
        self.addCleanup(self.h._pool.shutdown)
        self.calls = []
        def send(packet):
            self.calls.append(packet)
            if len(self.calls) == 1:
                self.h._interrupt()
        self.send = patch.object(hands, "_send", side_effect=send).start()
        patch.object(hands, "_key", side_effect=lambda vk, up=False: (vk,up)).start()
        self.addCleanup(patch.stopall)

    def test_takeover_during_modifiers_allows_only_release(self):
        with self.assertRaises(screen.HandsStopped):
            self.h._with_modifiers([17,16], lambda:self.fail("unexpected action"))
        self.assertEqual(self.calls, [(17,False),(17,True)])

    def test_chord_cleanup_failure_blocks_resume_and_releases_others(self):
        self.send.side_effect = [None,None,screen.HandsError("simulated failure"),None]
        with self.assertRaisesRegex(screen.HandsError,"release"):
            self.h._send_chord([17,16])
        self.assertEqual([c.args[0] for c in self.send.call_args_list],
                         [(17,False),(16,False),(16,True),(17,True)])
        self.h.resume()
        with self.assertRaisesRegex(screen.HandsError,"release"):
            self.h._send_chord([17])
        self.assertEqual(self.send.call_count,4)

    def test_normal_modifiers_and_click_cleanup_on_stop(self):
        from jasmine_voice import hands
        self.send.side_effect = lambda packet:self.calls.append(packet)
        self.h._with_modifiers([17,16],lambda:self.calls.append("action"))
        self.assertEqual(self.calls,[(17,False),(16,False),"action",(16,True),(17,True)])
        self.calls.clear()
        self.h._pointer_pixel = Mock(return_value=(1,2))
        self.h._move = Mock()
        def send(packet):
            self.calls.append(packet)
            self.h._interrupt()
        self.send.side_effect = send
        with patch.object(hands, "_mouse", side_effect=lambda flags:flags), self.assertRaises(screen.HandsStopped):
            self.h.click(.2,.3,count=2)
        self.assertEqual(self.calls,list(hands._BUTTONS["left"]))

    def test_cancelled_move_and_newline_no_packet(self):
        self.h.cancel()
        for call in [lambda:self.h._move(.3,.3), lambda:self.h._send_unicode_bursts("\n")]:
            with self.assertRaises(screen.HandsStopped):
                call()
        self.send.assert_not_called()


class QualityComputer(TestCase):
    def setup_loop(self):
        tree=ast.parse((BASE/'jasmine-computer/runner.py').read_text(encoding='utf8'))
        loop=next(n for n in ast.walk(tree) if isinstance(n,ast.FunctionDef) and n.name=='_loop')
        self.stop=Mock()
        self.stop.is_set.return_value=False
        self.stop.wait.return_value=False
        self.t=Obj(text='Open the sample',id='test',max_steps=1,stop=self.stop)
        self.a=Obj(scaled_w=100,scaled_h=100,agent=Mock())
        self.env=dict(target_guard=screen.target_guard,Any=object,Dict=dict,Task=object,Image=Mock(),math=math,io=io,re=re,TaskStopped=InterruptedError,
          UserInterrupted=BlockingIOError,pyautogui=Mock(),USER_MOUSE_MOVE_PX=60,POST_ACTION_WAIT_S=1,
          _check_foreground_safe_for_capture=Mock(return_value=1),_plan_sections=lambda _:dict(),
          _clip=lambda x,n:x,emit=Mock(),_exec_safe_action=Mock(),_SLEEP_RE=Mock(),_interruptible_sleep=Mock())
        self.env['pyautogui'].position.return_value=(0,0)
        exec(compile(ast.Module(body=[loop],type_ignores=[]),'loop','exec'),self.env)
        return lambda:self.env['_loop'](self.a,self.t)
    def test_stop_wins_over_late_done(self):
        run=self.setup_loop()
        def predict(**kw):
            self.stop.is_set.return_value=True
            return {},['DONE']
        self.a.agent.predict.side_effect=predict
        with self.assertRaises(InterruptedError):run()
    def test_mouse_handoff_during_prediction(self):
        run=self.setup_loop()
        def predict(**kw):
            self.env['pyautogui'].position.return_value=(200,200)
            return {},['click']
        self.a.agent.predict.side_effect=predict
        with self.assertRaises(BlockingIOError):run()
        self.env['_exec_safe_action'].assert_not_called()
    def test_focus_handoff_during_prediction(self):
        run=self.setup_loop()
        self.env['_check_foreground_safe_for_capture'].side_effect=[1,2]
        self.a.agent.predict.return_value=({},['click'])
        with self.assertRaises(BlockingIOError):run()
        self.env['_exec_safe_action'].assert_not_called()

    def test_classic_no_focus_or_changed_image(self):
        from PIL import Image
        for hwnd in (None,1):
            run=self.setup_loop()
            self.env['_check_foreground_safe_for_capture'].return_value=hwnd
            self.env['Image']=Image
            self.env['pyautogui'].screenshot.side_effect=[Image.new('RGB',(100,100),v) for v in ('white','black')]
            self.a.agent.predict.return_value=({},['pyautogui.click(1,1)'])
            with self.assertRaises(BlockingIOError):run()
            self.env['_exec_safe_action'].assert_not_called()

    def test_classic_stop_during_final_frame(self):
        from PIL import Image
        run=self.setup_loop()
        self.env['Image']=Image
        def capture():
            if self.env['pyautogui'].screenshot.call_count==2:
                self.stop.is_set.return_value=True
            return Image.new('RGB',(100,100),'white')
        self.env['pyautogui'].screenshot.side_effect=capture
        self.a.agent.predict.return_value=({},['pyautogui.click(1,1)'])
        with self.assertRaises(InterruptedError):run()
        self.env['_exec_safe_action'].assert_not_called()

    def action_env(self):
        tree=ast.parse((BASE/'jasmine-computer/runner.py').read_text(encoding='utf8'))
        nodes=[n for n in tree.body if (isinstance(n,ast.FunctionDef) and n.name in ('_exec_safe_action','_literal')) or
               (isinstance(n,ast.Assign) and getattr(n.targets[0],'id','')=='_ALLOWED_PYAUTOGUI_CALLS')]
        ns=dict(target_guard=screen.target_guard,ast=ast,math=math,Any=object,List=list,Dict=dict,pyautogui=Mock(),_check_foreground_safe_for_capture=Mock(return_value=4),
                TaskStopped=InterruptedError,UserInterrupted=BlockingIOError)
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'actions','exec'),ns)
        return ns

    def test_legacy_computer_pauses_between_discrete_actions(self):
        ns=self.action_env()
        pause=Mock()
        with patch.dict(sys.modules,{'pyperclip':Mock()}):
            ns['_exec_safe_action']("pyautogui.click(80,50); pyautogui.write('test'); pyautogui.press('enter')",pause)
        self.assertEqual(len([c for c in pause.call_args_list if c.args[0]>=0.5]),2)

    def test_focus_change_inside_compound_command_blocks_typing_and_fallback(self):
        ns=self.action_env()
        ns['_check_foreground_safe_for_capture'].side_effect=[4,5,5]
        command="pyautogui.click(10,20)\ntry:\n pyautogui.write('test')\nexcept Exception:\n pyautogui.press('enter')"
        with patch.dict(sys.modules,{'pyperclip':Mock()}), self.assertRaises(BlockingIOError):
            ns['_exec_safe_action'](command,Mock())
        ns['pyautogui'].write.assert_not_called()
        ns['pyautogui'].press.assert_not_called()

    def test_cancel_mid_command_releases_modifier_without_pressing_next_key(self):
        ns=self.action_env()
        pause=Mock(side_effect=[None,InterruptedError])
        command="pyautogui.keyDown('ctrl'); pyautogui.press('a'); pyautogui.keyUp('ctrl')"
        with patch.dict(sys.modules,{'pyperclip':Mock()}), self.assertRaises(InterruptedError):
            ns['_exec_safe_action'](command,pause)
        ns['pyautogui'].press.assert_not_called()
        ns['pyautogui'].keyUp.assert_called_once_with('ctrl')

    def test_start_then_search_only_types_in_launcher(self):
        for launcher in (True,False):
            ns=self.action_env()
            ns['_is_launcher_window']=Mock(return_value=launcher)
            ns['_check_foreground_safe_for_capture'].side_effect=[4,5,6]
            command="pyautogui.hotkey('win'); pyautogui.write('notes'); pyautogui.hotkey('enter')"
            with patch.dict(sys.modules,{'pyperclip':Mock()}):
                if launcher:
                    ns['_exec_safe_action'](command,Mock())
                    ns['pyautogui'].write.assert_called_once_with('notes')
                else:
                    with self.assertRaises(BlockingIOError):
                        ns['_exec_safe_action'](command,Mock(),4)
                    ns['pyautogui'].write.assert_not_called()
