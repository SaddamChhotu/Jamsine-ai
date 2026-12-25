"""Local 3.1.29 regression tests. No real desktop input, voice or personal files."""
import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'resources'/'jasmine-voice'))
from jasmine_voice import agent_service as service, config, screen
from jasmine_voice.hands import Shot


class Continuity(IsolatedAsyncioTestCase):
    def test_inventory(self):
        settings=Obj(uses_agent=True,uses_screen=True,agent=Obj(tools=[Obj(name='notes'),Obj(name='take_screenshot')]))
        info=config.capability_context(settings)
        for term in ['Document Tools','Jasmine Studio','notes','session: enabled']:
            self.assertIn(term,info)
        self.assertNotIn('take_screenshot',info)
        settings.uses_screen=settings.uses_agent=False
        self.assertIn('session: off. Registered app tools: none',config.capability_context(settings))

    def test_stop_phrases(self):
        for text in ['अरे रुक जाओ','एक मिनट रुको','इस पर क्लिक मत करना','यहीं रुक जाओ','please do not click','नहीं नहीं मत दबाना']:
            self.assertTrue(service.is_stop_request(text),text)
        for text in ['stop the music','cancel my reminder','pause the video','stopwatch','रुको मत']:
            self.assertFalse(service.is_stop_request(text),text)
        for text in ['जैस्मिन, रुक जाओ', 'अभी क्लिक मत करो', 'मत दबाओ', 'रुकिए पहले मेरी बात सुनो']:
            self.assertTrue(service.is_stop_request(text),text)
        for text in ['stop sign की फोटो दिखाओ','stop button कहाँ है?', 'कैंसिल बटन कहाँ है', 'रुको मत']:
            self.assertFalse(service.is_stop_request(text),text)
        for text in ['जास्मीन रुक जाओ', 'माउस रोक दो', 'रुको, पहले ये देखो', 'stop', 'pause', 'ruk jao']:
            self.assertTrue(service.is_stop_request(text),text)
        for text in ['रुकना मत','stopwatch','stop mat karo','ठीक है','haan','report padho']:
            self.assertFalse(service.is_stop_request(text),text)

    async def test_short_recall_and_repeated_direct_question(self):
        state=Obj(_character_id='test',_memory_hints_seen=['saved detail'])
        with patch.object(service.win_tools,'fetch_memory_hint',return_value='saved detail') as fetch:
            lookup=service.ClaudeAgentLLMService._memory_hint
            self.assertEqual(await lookup(state,'ठीक है'),'')
            self.assertEqual(await lookup(state,'हाँ अभी ठीक है'),'')
            fetch.assert_not_called()
            self.assertEqual(await lookup(state,'नीलकमल याद है?'),'saved detail')
            self.assertEqual(await lookup(state,'Atlas याद?'),'saved detail')
            self.assertEqual(await lookup(state,'show the Atlas project'),'')
            self.assertEqual(fetch.call_count,3)

    async def test_interjection_and_stop(self):
        brain=Obj(working=True,doing_work=True,on_screen=True,jobs=[],user_speaking=Mock(),
                  say=AsyncMock(),interrupt=AsyncMock())
        state=Obj(_brain=brain,_turn_pcm=bytearray(),_user_turn=False,_moment=AsyncMock(return_value=''),_mobile_mute_cb=None)
        with patch.object(service,'get_speaker_id',return_value=Obj(is_enforced=lambda:False)):
            for line in ['हाँ','अच्छा','ठीक है','hmm']:
                await service.ClaudeAgentLLMService._give(state,line,turn_pcm=state._turn_pcm)
            brain.say.assert_not_awaited()
            await service.ClaudeAgentLLMService._give(state,'बीच वाला हिस्सा भी पढ़ना',turn_pcm=state._turn_pcm)
            brain.interrupt.assert_not_awaited()
            self.assertTrue(brain.say.await_args.kwargs['mid_job'])
            await service.ClaudeAgentLLMService._give(state,'जास्मीन रुक जाओ',turn_pcm=state._turn_pcm)
            brain.interrupt.assert_awaited_once()

    def setup_screen(self):
        hands=Mock(available=True)
        hands.user_moved.return_value=False
        hands.active_window_info.return_value={'hwnd':11}
        hands.capture.side_effect=[Shot(data,900,600) for data in (b'top',b'middle',b'last',b'last')]
        async def run(fn,*args):
            return fn(*args)
        hands.run=run
        s=screen.ScreenTools(aim='grid',hands=hands,limits=config.ScreenLimits(),emit=lambda *a,**k:None)
        turn=Mock()
        turn.message_seq.return_value=1
        turn.later_tool_names.return_value=[]
        s.bind(turn)
        s.user_spoke('इस रिपोर्ट को ऊपर से नीचे तक पढ़ो')
        return s,hands,turn

    async def test_progress(self):
        s,h,t=self.setup_screen()
        s.user_speaking(True)
        async def scroll():
            return await asyncio.wait_for(s.call('scroll',dict(scroll_direction='down',scroll_amount=10)),3)
        with patch.object(screen,'mouse_taken',return_value=False):
            first=await scroll()
            self.assertIn('first view',first['content'][0]['text'])
            self.assertTrue((await scroll())['is_error'])
            h.scroll.assert_not_called()
            import base64
            for i,expected in enumerate([b'middle',b'last',b'last'],2):
                t.message_seq.return_value=i
                res=await scroll()
                self.assertEqual(base64.b64decode(res['content'][1]['data']),expected)
            self.assertIn('unchanged',res['content'][0]['text'])
            self.assertEqual([call.args[1] for call in h.scroll.call_args_list],[1,1,1])
            self.assertTrue((await s.call('key',{'text':'ctrl+end'}))['is_error'])
            h.press.assert_not_called()

    async def test_manual_mouse_and_stop(self):
        s,h,t=self.setup_screen()
        s.user_speaking(True)
        h.user_moved.return_value=True
        with patch.object(screen,'mouse_taken',return_value=False):
            with self.assertRaises(screen.UserTookMouse):
                await s._guard(0,passive=True)
            s.stop()
            with self.assertRaises(screen.HandsStopped):
                await s._guard(0,passive=True)
        h.cancel.assert_called_once()
