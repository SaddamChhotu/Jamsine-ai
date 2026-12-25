"""Synthetic committed speech. Never open a microphone, API or agent session."""
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock, Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "resources/jasmine-voice"))
from jasmine_voice.bridge import VoiceGuide, guide_cue


class VoiceRoute(unittest.IsolatedAsyncioTestCase):
    async def test_control_first_transcripts_keep_their_owner_and_exact_words(self):
        for phrase in ("point to the Seven button in Calculator",
                       "show me the Seven button in Calculator",
                       "Where can I find the Seven button in Calculator?",
                       "Calculator में सात बटन दिखाओ",
                       "Calculator mein Seven button dikhao"):
            channel = NS(send=AsyncMock())
            guide = VoiceGuide(channel)
            owner = bytearray()
            await guide.begin(owner)
            self.assertTrue(await guide.consume(phrase, bytearray()))
            self.assertEqual(channel.send.await_count, 1)
            self.assertTrue(await guide.consume(phrase, owner))
            begin, final = [call.args[0] for call in channel.send.await_args_list]
            self.assertEqual((final["op"], final["id"], final["text"]),
                             ("commit", begin["id"], phrase))

    async def test_only_local_owner_utterances_can_commit_once(self):
        channel = NS(send=AsyncMock())
        guide = VoiceGuide(channel)
        old, fresh = bytearray(), bytearray()
        await guide.begin(old)
        await guide.begin(fresh)
        self.assertTrue(await guide.consume("sirf dekho Calculator Eight", old))
        self.assertFalse(await guide.consume("ordinary question", fresh))
        for _ in range(2):
            self.assertTrue(await guide.consume("Calculator में सात पर पॉइंट करो", fresh))
        sent = [c.args[0] for c in channel.send.await_args_list]
        self.assertEqual([p["op"] for p in sent], ["begin", "begin", "commit"])
        self.assertEqual(sent[2]["id"], sent[1]["id"])
        self.assertNotIn("text", sent[0])
        self.assertFalse(guide_cue("PowerPoint karo"))
        self.assertTrue(guide_cue("सिर्फ़ देखो Calculator में आठ"))

    async def test_actual_agent_give_after_speaker_check_without_inference(self):
        from jasmine_voice import agent_service as service
        owner = NS(is_enforced=lambda: True)
        brain = NS(user_speaking=Mock(), doing_work=False, working=False)
        channel = NS(send=AsyncMock())
        channel.guide = VoiceGuide(channel)
        pcm = bytearray()
        ctx = NS(_brain=brain, _channel=channel, _check_owner_voice=AsyncMock())
        await channel.guide.begin(pcm)
        with patch.object(service, "get_speaker_id", return_value=owner):
            for verified in (False, True):
                ctx._check_owner_voice.return_value = (verified, 0.99, "fixture")
                self.assertTrue(await service.ClaudeAgentLLMService._give(
                    ctx, "sirf dekho Calculator mein Eight", turn_pcm=pcm))
                commits = [c for c in channel.send.await_args_list if c.args[0].get("op") == "commit"]
                self.assertEqual(len(commits), int(verified))

    async def test_verified_interruption_consumes_turn_and_requires_new_speech(self):
        from jasmine_voice import agent_service as service
        brain = NS(working=True, doing_work=True, user_speaking=Mock(), interrupt=AsyncMock(), say=AsyncMock())
        channel = NS(send=AsyncMock())
        channel.guide = VoiceGuide(channel)
        ctx = NS(_brain=brain, _channel=channel, _user_turn=False, _moment=AsyncMock(return_value=""),
                 _mobile_mute_cb=None, _check_owner_voice=AsyncMock(return_value=(True, 1, "match")))
        async def give(text):
            await service.ClaudeAgentLLMService._give(ctx,text,turn_pcm=ctx._turn_pcm)
        with patch.object(service,"get_speaker_id",return_value=NS(is_enforced=lambda:True)):
            ctx._turn_pcm = bytearray()
            await channel.guide.begin(ctx._turn_pcm)
            ctx._check_owner_voice.return_value = (False,0,"denied")
            await give("wrong window")
            ctx._check_owner_voice.return_value = (True,1,"match")
            ctx._user_turn = True
            await give("गलत बटन")
            ctx._user_turn = False
            await service.ClaudeAgentLLMService._give(ctx,"wrong button",turn_pcm=bytearray())
            brain.interrupt.assert_not_awaited()
            brain.say.assert_not_awaited()
            for i,line in enumerate(["stop, open Calculator", "galat button", "इसकी जगह दूसरा बटन", "wrong window"],1):
                ctx._turn_pcm = bytearray()
                await channel.guide.begin(ctx._turn_pcm)
                await give(line)
                await give("open Calculator")
                self.assertEqual(brain.interrupt.await_count,i)
                brain.say.assert_not_awaited()
            ctx._turn_pcm = bytearray()
            await channel.guide.begin(ctx._turn_pcm)
            await give("sirf dekho Calculator mein Eight")
            self.assertEqual(brain.interrupt.await_count,5)
            self.assertEqual(channel.send.await_args.args[0]["op"],"commit")
            brain.say.assert_not_awaited()
            brain.working = brain.doing_work = False
            for text in ["open Calculator","open Notepad"]:
                ctx._turn_pcm = bytearray()
                await channel.guide.begin(ctx._turn_pcm)
                await give(text)
            self.assertEqual([c.args[0] for c in brain.say.await_args_list],["open Calculator","open Notepad"])

    async def test_non_agent_filters_speculation_and_removes_consumed_turn_from_context(self):
        from jasmine_voice import pipeline as pipe
        channel = NS(send=AsyncMock())
        channel.guide = VoiceGuide(channel)
        state = NS(channel=channel, mobile_turn_id="", handle_mobile_mute=Mock())
        tap = pipe._ProsodyTap(NS(), state)
        gate = pipe._NonAgentSpeakerGate(tap, state, channel)
        tap.push_frame = AsyncMock()
        gate.push_frame = AsyncMock()
        context = pipe.LLMContext()
        context.add_message({"role":"user","content":"point karo Calculator Eight"})
        direction = pipe.FrameDirection.DOWNSTREAM
        with patch.object(pipe.FrameProcessor, "process_frame", AsyncMock()), \
                patch.object(pipe, "get_speaker_id", return_value=NS(is_enforced=lambda:False)):
            await tap.process_frame(pipe.UserStartedSpeakingFrame(), direction)
            await tap.process_frame(pipe.UserStoppedSpeakingFrame(), direction)
            frame = pipe.LLMContextFrame(context=context)
            frame.speculation = True
            await gate.process_frame(frame, direction)
            self.assertEqual(len(context.get_messages()), 1)
            frame.speculation = False
            await gate.process_frame(frame, direction)
            self.assertEqual(context.get_messages(), [])
            gate.push_frame.assert_not_awaited()
            self.assertEqual([c.args[0]["op"] for c in channel.send.await_args_list], ["begin","commit"])
            context.add_message({"role":"user","content":"ordinary conversation"})
            await gate.process_frame(frame, direction)
            gate.push_frame.assert_awaited_once()

    async def test_no_interaction_and_wrong_pcm_do_not_reach_python_agent(self):
        import json
        from jasmine_voice import agent_service as service
        cases = json.loads(Path(__file__).with_name('guide-intent.json').read_text('utf8'))
        brain = NS(user_speaking=Mock(), say=AsyncMock(), working=False, doing_work=False, jobs=[])
        channel = NS(send=AsyncMock())
        channel.guide = VoiceGuide(channel)
        ctx = NS(_brain=brain, _channel=channel, _user_turn=False, _moment=AsyncMock(return_value=""),
                 _mobile_mute_cb=None)
        give = service.ClaudeAgentLLMService._give
        with patch.object(service, "get_speaker_id", return_value=NS(is_enforced=lambda: False)):
            for text in cases['guide']:
                self.assertTrue(guide_cue(text), text)
                ctx._turn_pcm = bytearray()
                await channel.guide.begin(ctx._turn_pcm)
                await give(ctx, text, turn_pcm=ctx._turn_pcm)
                self.assertEqual(channel.send.await_args.args[0]['op'], 'commit', text)
            ctx._turn_pcm = bytearray()
            await channel.guide.begin(ctx._turn_pcm)
            for pcm in [None, bytearray()]:
                await give(ctx, 'open Calculator', turn_pcm=pcm)
            ctx._user_turn = True
            await give(ctx, 'open Calculator', turn_pcm=ctx._turn_pcm)
            ctx._user_turn = False
            await give(ctx, '', turn_pcm=ctx._turn_pcm)
            channel.guide = None
            for text in cases['guide']:
                await give(ctx, text, turn_pcm=ctx._turn_pcm)
            brain.say.assert_not_awaited()
            for text in cases['actions']:
                await give(ctx, text, turn_pcm=ctx._turn_pcm)
            self.assertEqual([c.args[0] for c in brain.say.await_args_list], cases['actions'])

    async def test_missing_speech_and_retry_cannot_authorize_windows_mcp(self):
        from jasmine_voice import agent, win_tools as win
        brain = agent.AgentBrain.__new__(agent.AgentBrain)
        brain._quiet_turn = brain._cue_turn = False
        brain._screen = None
        brain._config = NS(voice=False, floor=False, memory_dir=None)
        brain._query = AsyncMock()
        tool = win.WIN_PREFIX + 'ui_automate'
        args = {'action':'click','window_title':'Demo','control_name':'Seven'}
        for line in [None, '', 'सिर्फ दिखाओ', "Don't touch anything; tell me where the button is"]:
            await brain._send_turn(None, 'open Calculator', line=line, mid_job=False)
            self.assertFalse((await brain._review(tool,args))[0])
        brain._query.assert_not_awaited()
        await brain._send_turn(None, agent.UNHEARD_RETRY, line='open Calculator', mid_job=False)
        self.assertFalse((await brain._review(tool,args))[0])
        with patch.object(agent.safety, 'review_tool', return_value=NS(action='allow')):
            await brain._send_turn(None, 'open Calculator', line='open Calculator', mid_job=False)
            self.assertTrue((await brain._review(tool,args))[0])

    async def test_windows_targets_exact_or_refuse_before_action(self):
        from jasmine_voice import win_tools as win
        rows = [dict(pid=1,title='Demo'),dict(pid=2,title='Demo')]
        with patch.object(win,'_win_list_windows',return_value=rows), patch.object(win,'_win_active_window') as active:
            self.assertIsNone(win._find_window('Dem'))
            self.assertIsNone(win._find_window('Demo'))
            self.assertIsNone(win._find_window())
            self.assertEqual(win._find_window('Demo',2), rows[1])
            active.assert_not_called()
            self.assertFalse(win._run_window_control('focus','Demo')['ok'])
        with patch.object(win.subprocess,'run',return_value=NS(stdout='{"ok":true}',stderr='')) as ps:
            for title,name in [('', 'Seven'),('Demo',''),('Demo','कुछ भी मत छूना'),('Demo',"Don't touch anything")]:
                self.assertFalse(win._run_ui_automate('click',title,name)['ok'])
            ps.assert_not_called()
            self.assertTrue(win._run_ui_automate('click','Demo','Seven')['ok'])
            script = ps.call_args.kwargs['input']
            self.assertTrue(script.startswith('& {'))
            self.assertIn('$root = [System.Windows.Automation.AutomationElement]::RootElement', script)
            self.assertNotIn('win_tools.py', script)
            for msg in ['Ambiguous window','Ambiguous control']:
                self.assertIn(msg,script)
                self.assertLess(script.index(msg),script.index('$p.Invoke()'))

    async def test_worker_rejects_missing_wrong_expired_replayed_and_late_after_stop(self):
        from jasmine_voice import work
        desk = NS(submit=AsyncMock(return_value={'ok':True}),stop=AsyncMock(return_value=True))
        packet = dict(desk='sample',text='open Calculator',transcript='open Calculator',final=True,
                      issuedAt=50000,turnId='a'*32,config={})
        with patch.object(work,'_desks',{'sample':desk}),patch.object(work,'_now_ms',return_value=50001), \
             patch.object(work,'_stops',{}),patch.object(work,'_seen_turns',{}), \
             patch.object(work,'work_missing',return_value=''),patch.object(work,'work_settings',return_value=NS()):
            for bad in [dict(final=False),dict(transcript=None),dict(issuedAt=12),dict(turnId=''),
                        dict(transcript='open Notepad'),dict(text='कुछ मत करो',transcript='कुछ मत करो')]:
                self.assertFalse((await work.submit({**packet,**bad}))['ok'])
            desk.submit.assert_not_awaited()
            self.assertTrue((await work.submit(packet))['ok'])
            self.assertFalse((await work.submit(packet))['ok'])
            await work.stop('sample')
            self.assertFalse((await work.submit({**packet,'turnId':'b'*32}))['ok'])
            await work.stop_all()
            self.assertFalse((await work.submit({**packet,'desk':'other','turnId':'c'*32}))['ok'])
            desk.submit.assert_awaited_once()
