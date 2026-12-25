"""Synthetic speaker and transcript tests only."""
import sys
import unittest
import asyncio
from unittest.mock import patch, AsyncMock, Mock
from types import SimpleNamespace
from pathlib import Path
from array import array

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"resources"/"jasmine-voice"))
from jasmine_voice.delivery import Delivery, GENTLE, BRIGHT, CLEAR, BRISK, routine_hint


def audio(level, seconds=1.5):
    return array('h',[level,-level]*int(8000*seconds)).tobytes()


class DeliveryTests(unittest.TestCase):
    def test_short_cue_does_not_change_next_turn(self):
        d=Delivery()
        self.assertEqual(d.choose("मैं जल्दी में हूँ",audio(700)),BRISK)
        self.assertEqual(d.choose("okay",audio(700)),"")

    def test_pace_can_switch_and_reset(self):
        d=Delivery()
        for phrase,expected in [('dheere bolo',GENTLE),('जल्दी बोलो',BRISK),('ok',BRISK),('normal pace','')]:
            self.assertEqual(d.choose(phrase,audio(750)),expected)

    def test_negative_cues_do_not_enable_a_style(self):
        for phrase in ["don't speak faster","do not slow down","जल्दी मत बोलो","मैं थका नहीं हूँ"]:
            self.assertEqual(Delivery().choose(phrase,audio(900)),'')

    def test_explicit_pacing_and_expiry(self):
        now=[0]
        d=Delivery(lambda:now[0])
        self.assertEqual(d.choose('थोड़ा धीरे बोलो',audio(800)),GENTLE)
        self.assertEqual(d.choose('okay',audio(500)),GENTLE)
        self.assertEqual(d.choose('normal speed',audio(500)),'')
        self.assertEqual(d.choose("I'm frustrated",audio(800)),CLEAR)
        self.assertEqual(d.choose("I'm not tired",audio(800)),'')
        self.assertEqual(d.choose('speak slowly',audio(500)),GENTLE)
        now[0]=200
        self.assertEqual(d.choose('hi',audio(900)),'')

    def test_energy_requires_personal_baseline_and_two_observations(self):
        for level,secs,style in [(450,3,GENTLE),(1900,1.2,BRIGHT)]:
            d=Delivery()
            line='Tell me about this'
            for _ in range(3):
                self.assertEqual(d.choose(line,audio(1000)),'')
            self.assertEqual(d.choose(line,audio(level,secs)),'')
            self.assertEqual(d.choose(line,audio(level,secs)),style)
            self.assertEqual(d.choose(line,audio(0)),'')

    def test_no_audio_storage_or_internal_prompts(self):
        d=Delivery()
        tts=Mock()
        for value in ['[From Mobile App]: speak slowly','[JASMINE_AWARENESS]','[VISUAL HUB]']:
            d.apply(tts,value,audio(1000))
        tts.set_adaptive_style.assert_not_called()
        d.apply(tts,'I am tired',audio(1000))
        tts.set_adaptive_style.assert_called_once_with(GENTLE)
        self.assertFalse(any(isinstance(x,(bytes,bytearray,array)) for x in vars(d).values()))
        tts.set_adaptive_style.side_effect=RuntimeError()
        d.apply(tts,'hello',audio(800))

    def test_settings_require_real_booleans(self):
        from jasmine_voice.config import parse_app_config
        base=dict(mode='custom',brain={'provider':'gemini','model':'test-model'},character={'prompt':'Test'})
        cfg=parse_app_config(dict(base,adaptive_delivery='true',routine_slot=1))
        self.assertFalse(cfg.adaptive_delivery)
        self.assertFalse(routine_hint(cfg))
        cfg=parse_app_config(dict(base,adaptive_delivery=True,routine_slot=True))
        self.assertTrue(cfg.adaptive_delivery)
        self.assertIn('optional',routine_hint(cfg))

    def test_rejected_voice_never_reaches_delivery(self):
        from jasmine_voice import pipeline as p
        async def run():
            gate=p._NonAgentSpeakerGate(SimpleNamespace(_turn_pcm=audio(820), _user_turn=False),Mock(),SimpleNamespace(send=AsyncMock()))
            gate.delivery=Mock()
            gate.push_frame=AsyncMock()
            speaker=Mock()
            speaker.is_enforced.return_value=True
            speaker.verify.return_value=(False,0.0,'other')
            ctx=p.LLMContext()
            ctx.set_messages([{'role':'user','content':'speak slowly'}])
            with patch.object(p,'get_speaker_id',return_value=speaker),patch.object(p.FrameProcessor,'process_frame',new=AsyncMock()):
                await gate.process_frame(p.LLMContextFrame(ctx),p.FrameDirection.DOWNSTREAM)
                gate.delivery.apply.assert_not_called()
                gate.push_frame.assert_not_called()
                self.assertEqual(ctx.get_messages(),[])
                speaker.verify.return_value=(True,0.99,'ok')
                ctx.set_messages([{'role':'user','content':'speak slowly'}])
                await gate.process_frame(p.LLMContextFrame(ctx),p.FrameDirection.DOWNSTREAM)
                gate.delivery.apply.assert_called_once()
                gate.push_frame.assert_called_once()
        asyncio.run(run())

    def test_delivery_preserves_floor_mood_on_neutral_and_resets_only_on_explicit_normal(self):
        d = Delivery()
        tts = Mock()
        # Neutral utterance must NOT wipe floor.py's mood style
        d.apply(tts, "aaj bahut udaas feel ho raha hai", audio(1000))
        tts.set_adaptive_style.assert_not_called()
        # Explicit pace request applies style
        d.apply(tts, "dheere bolo", audio(1000))
        tts.set_adaptive_style.assert_called_once_with(GENTLE)
        # Explicit reset clears style cleanly
        tts.set_adaptive_style.reset_mock()
        d.apply(tts, "normal bolo", audio(1000))
        tts.set_adaptive_style.assert_called_once_with("")

    def test_live_speech_dynamic_character_and_emotion_instruction(self):
        from jasmine_voice import tts_gemini
        inst = tts_gemini.build_live_mouth_instruction("My Companion", "soft, tender, gentle warmth")
        self.assertIn("speaking voice of My Companion", inst)
        self.assertIn("soft, tender, gentle warmth", inst)
        self.assertIn("NEVER speak, mention, or describe", inst)
        # LiveSpeech updates system_instruction via set_style without leaking text
        speaker = tts_gemini.LiveSpeech(
            api_key="test-key",
            model="gemini-4-live",
            voice="Aoede",
            character_name="My Companion",
        )
        self.assertIn("speaking voice of My Companion", speaker._config.system_instruction)
        speaker.set_style("warm, delighted")
        self.assertIn("warm, delighted", speaker._config.system_instruction)
        # live_line still strips bracket cues so Gemini Live never reads brackets aloud
        self.assertEqual(tts_gemini.live_line("[warm, delighted] Hello there!", "warm, delighted"), "Hello there!")

    def test_flush_suppressed_emits_turn_end_when_brain_already_finished(self):
        from jasmine_voice.agent import AgentBrain
        emitted = []
        brain = object.__new__(AgentBrain)
        brain._cut = False
        brain._user_speaking = False
        brain._held_suppressed = ["Main bilkul theek hoon!"]
        brain._suppressed_while_user_speaking = True
        brain._unheard = True
        brain._unheard_at = 1.0
        brain._reply_open = False
        brain._working = False

        async def fake_emit(ev, data=None):
            emitted.append((ev, data))

        async def fake_close():
            if brain._reply_open:
                brain._reply_open = False
                await fake_emit("reply_end")

        brain._emit = fake_emit
        brain._close_reply = fake_close
        ok = asyncio.run(brain.flush_suppressed())
        self.assertTrue(ok)
        self.assertEqual([e[0] for e in emitted], ["reply_start", "text", "reply_end", "turn_end"])


if __name__=='__main__':
    unittest.main()
