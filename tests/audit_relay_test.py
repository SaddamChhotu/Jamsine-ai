"""Offline coverage of the common deadline and terminal status across targets."""
import asyncio
import ast
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import httpx

VOICE = Path(__file__).resolve().parents[1] / 'resources' / 'jasmine-voice'
sys.path.insert(0, str(VOICE))
from jasmine_voice import gemini_relay as relay


class RelayTests(unittest.IsolatedAsyncioTestCase):
    async def simulate(self, responses, budget=65):
        self.waits = []
        self.attempts = []
        route = relay.Route(key='fixture', model=relay.DEFAULT_FALLBACK_MODELS[0], backup_key='alternate')

        async def pause(seconds):
            self.waits.append(seconds)

        async def request(*args, **kwargs):
            status = responses[min(len(responses) - 1, len(self.attempts))]
            self.attempts.append(status)
            return httpx.Response(status, json={'error': {'code': status, 'message': f'sample {status}'}})

        with patch.object(relay, '_http') as http, patch.object(relay.asyncio, 'sleep', pause), \
             patch.object(relay, '_gemini_url', return_value='https://sample.invalid'), \
             patch.object(relay, 'MAX_WAIT_SECS', budget), patch.object(relay, 'logger'):
            http.return_value.send = request
            return await relay._open(route, {})

    async def test_j14_quota_and_server_retries_share_one_budget(self):
        for status in (429, 503):
            with self.assertRaises(relay.RelayError):
                await self.simulate([status], 11)
            self.assertLess(sum(self.waits), 11)
            self.assertLess(len(self.attempts), 24)

    async def test_j14_accept_later_success(self):
        self.assertEqual((await self.simulate([429, 200])).status_code, 200)
        self.assertEqual(self.attempts, [429, 200])

    async def test_j15_terminal_error_wins(self):
        with self.assertRaises(relay.RelayError) as result:
            await self.simulate([404, 400])
        self.assertIn('sample 400', str(result.exception))
        self.assertNotIn('sample 404', str(result.exception))

    async def test_j13_abort_and_empty_send_one_correlated_completion(self):
        tree = ast.parse((VOICE / 'jasmine_voice/agent_service.py').read_text(encoding='utf-8-sig'))
        fn = next(n for n in ast.walk(tree) if getattr(n, 'name', '') == '_finish_mobile')
        env = {'_clean_mobile_reply_text': str.strip}
        exec(compile(ast.Module(body=[fn], type_ignores=[]), 'agent_service', 'exec'), env)
        from types import SimpleNamespace
        events = []

        async def send(event):
            events.append(event)

        for aborted, text in [(True, 'partial'), (False, ''), (False, 'answer')]:
            mock = SimpleNamespace(_mobile_reply_active=True, _mobile_reply_buf=[text], _mobile_turn_id='m-test',
                                   _mobile_muted=True, _channel=SimpleNamespace(send=send))
            await env['_finish_mobile'](mock, aborted)
            await env['_finish_mobile'](mock, aborted)
            self.assertEqual(events[-1]['turnId'], 'm-test')
            self.assertEqual(events[-1]['aborted'], aborted or not text)
        self.assertEqual([e['text'] for e in events], ['', '', 'answer'])
