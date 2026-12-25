"""Run with the Jasmine voice venv. Never access the user's microphone or profile."""
import io
import asyncio
import time
from types import SimpleNamespace
import sys
import wave
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import av
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "resources" / "jasmine-voice"))
from jasmine_voice.speaker_id import SpeakerIdentifier, decode_clip, active_audio, enrollment_speech


def demo_voice(name="female_assistant"):
    # Shipped demo audio only. No recordings from the signed-in user.
    folder = Path(__file__).resolve().parents[1] / "source/dist/onboarding/voice"
    return b"".join(decode_clip((folder / f"{name}-{part}.mp3").read_bytes(), "audio/mpeg")
                    for part in ("sample", "ask", "reply-dream", "reply-heavy", "reply-talk"))


def tone(rate=16000, seconds=10, pitch=170):
    t = np.arange(int(rate * seconds)) / rate
    signal = np.sin(2 * np.pi * pitch * t + 9 * np.sin(11 * t)) * (0.72 + 0.24 * np.sin(18 * t))
    return (signal * 5600).astype(np.int16).tobytes()


def recording(rate, seconds):
    stream = io.BytesIO()
    with wave.open(stream, 'wb') as file:
        file.setparams((1, 2, rate, 0, "NONE", "NONE"))
        file.writeframes(tone(rate, seconds))
    return stream.getvalue()


class OwnerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.profile = Path(temp.name) / "owner.json"
        self.sid = SpeakerIdentifier(profile_path=self.profile)

    def test_decode_once(self):
        for rate, secs in [(16000, 8), (44100, 30), (48000, 60)]:
            data = decode_clip(recording(rate, secs), 'audio/wav', rate)
            self.assertEqual(len(data), 32000 * secs)
            self.assertAlmostEqual(len(active_audio(data)) / 32000, secs, delta=0.05)

    def test_m4a_mobile(self):
        buf = io.BytesIO()
        with av.open(buf, mode="w", format="mp4") as out:
            stream = out.add_stream('aac', rate=44100)
            stream.layout = 'mono'
            pcm = np.frombuffer(tone(44100, 2), dtype=np.int16)
            frame = av.AudioFrame.from_ndarray(pcm.reshape(1, -1), format="s16", layout="mono")
            frame.sample_rate = 44100
            for packet in list(stream.encode(frame)) + list(stream.encode(None)):
                out.mux(packet)
        converted = decode_clip(buf.getvalue(), "audio/mp4")
        self.assertAlmostEqual(len(converted) / 32000, 2, delta=0.08)

    def test_model_and_persistence(self):
        data = demo_voice()
        result = self.sid.enroll(data, replace=True)
        self.assertTrue(result['ok'], result)
        self.assertGreaterEqual(result['sampleCount'], 2)
        self.assertTrue(self.sid.verify(data)[0])
        self.assertTrue(SpeakerIdentifier(profile_path=self.profile).verify(data)[0])
        before = self.profile.read_bytes()
        self.assertFalse(self.sid.enroll(bytes(32000 * 20), replace=True)['ok'])
        self.assertFalse(self.sid.enroll(tone(seconds=1), replace=True)['ok'])
        self.assertEqual(before, self.profile.read_bytes())
        self.assertEqual(self.sid.verify(bytes(32000 * 2))[2], 'too_short')
        self.assertFalse(self.sid.verify(tone(seconds=.23))[0])

    @patch("jasmine_voice.speaker_id.enrollment_speech", active_audio)
    def test_60s_pauses_append_limit_and_different_speaker(self):
        data = (tone(seconds=6) + bytes(32000 * 4)) * 6
        with patch.object(self.sid, 'compute_embedding', return_value=np.array([1., 0.])):
            result = self.sid.enroll(data, replace=True)
            self.assertEqual(result['activeSeconds'], 36)
            self.assertEqual(result['sampleCount'], 6)
            self.assertTrue(self.sid.enroll(tone(seconds=12))['ok'])
            self.assertEqual(self.sid.enroll(tone(seconds=12))['sampleCount'], 10)
            self.assertTrue(self.sid.verify(tone(seconds=1))[0])
        with patch.object(self.sid, 'compute_embedding', return_value=np.array([0., 1.])):
            self.assertEqual(self.sid.verify(tone(seconds=2))[2], 'mismatch')
            self.assertFalse(self.sid.enroll(tone(seconds=5))['ok'])
            self.assertEqual(self.sid.enroll(tone(seconds=9), replace=True)['sampleCount'], 2)

    @patch("jasmine_voice.speaker_id.enrollment_speech", active_audio)
    def test_failure_does_not_enable(self):
        self.assertFalse(self.sid.configure(enabled=True)['ok'])
        with patch.object(self.sid, 'compute_embedding', return_value=np.array([1., 0.])), \
             patch.object(self.sid, '_save_profile', side_effect=OSError("disk")):
            with self.assertRaises(OSError):
                self.sid.enroll(tone(seconds=10))
        self.assertFalse(self.sid.is_enforced())

    def test_corrupt_profile_not_accepted(self):
        self.profile.write_text("{", encoding="utf8")
        self.assertTrue(self.sid.is_enforced())
        self.assertEqual(self.sid.verify(tone())[2], "profile_error")

    @patch("jasmine_voice.speaker_id.enrollment_speech", active_audio)
    def test_live_gate_and_missing_turn_end(self):
        from jasmine_voice import agent_service as agent
        with patch.object(self.sid, "compute_embedding", return_value=np.array([1.,0.])):
            self.sid.enroll(tone(),replace=True)
        async def run():
            state=SimpleNamespace(_last_mic_activity=time.monotonic()-3,_turn_over=asyncio.Event(),_collect=lambda:None)
            result=await agent.ClaudeAgentLLMService._check_owner_voice(state,bytearray(tone(seconds=0.19)))
            self.assertFalse(result[0])
            self.assertEqual(result[2],"too_short")
            self.assertFalse(await asyncio.wait_for(agent.ClaudeAgentLLMService._wait_turn_end(state,10),0.5))
        with patch.object(agent, "get_speaker_id", return_value=self.sid):
            asyncio.run(run())

    def test_noise_cannot_enroll_or_replace(self):
        noise = np.random.default_rng(311).normal(0, 310, 16000 * 12).astype("int16").tobytes()
        self.assertFalse(self.sid.enroll(noise, replace=True)["ok"])
        self.assertFalse(self.profile.exists())
        self.assertTrue(self.sid.enroll(demo_voice(), replace=True)["ok"])
        before = self.profile.read_bytes()
        for invalid in (noise, tone(seconds=12), noise + demo_voice()[:32000]):
            self.assertFalse(self.sid.enroll(invalid, replace=True)["ok"])
            self.assertEqual(self.profile.read_bytes(), before)
        with patch("jasmine_voice.speaker_id.enrollment_speech", side_effect=RuntimeError):
            self.assertFalse(self.sid.enroll(noise)["ok"])
            self.assertEqual(self.profile.read_bytes(), before)

    def test_live_authorization_requires_actual_match(self):
        speech = demo_voice()
        self.assertTrue(self.sid.enroll(speech, replace=True)["ok"])
        before = self.profile.read_bytes()
        other = demo_voice("male_mentor")
        self.assertGreater(len(enrollment_speech(other)), 8 * 32000)
        self.assertFalse(self.sid.enroll_authorized_live(other, replace=True, caller_verified=True)["ok"])
        self.assertEqual(before, self.profile.read_bytes())
        self.assertTrue(self.sid.enroll_authorized_live(speech, replace=True)["ok"])
        self.sid.configure(enabled=False)
        before = self.profile.read_bytes()
        self.assertEqual(self.sid.verify(other)[2], "not_enforced")
        for replace in (True, False):
            for cached in (True, False):
                res = self.sid.enroll_authorized_live(other, replace=replace, caller_verified=cached)
                self.assertFalse(res["ok"])
                self.assertFalse(self.sid.is_enforced())
                self.assertEqual(before, self.profile.read_bytes())
        self.assertTrue(self.sid.enroll(speech, replace=True)["ok"])

    def test_disabled_during_live_enrollment(self):
        with patch("jasmine_voice.speaker_id.enrollment_speech", active_audio):
            with patch.object(self.sid, "compute_embedding", return_value=np.array([1., 0.])):
                self.sid.enroll(tone(), replace=True)
            def toggle(_):
                self.sid.configure(enabled=False)
                return np.array([1., 0.])
            with patch.object(self.sid, "compute_embedding", side_effect=toggle):
                self.assertFalse(self.sid.enroll_authorized_live(tone(), replace=True)["ok"])
            self.assertFalse(self.sid.is_enforced())


if __name__ == "__main__":
    unittest.main()
