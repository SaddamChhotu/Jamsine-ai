"""Synthetic disk revocation even if the voice engine hasn't received skills-sync."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'resources' / 'jasmine-voice'))
from jasmine_voice import agent, config
from types import SimpleNamespace


class PluginVoiceTests(IsolatedAsyncioTestCase):
    def test_photo_builder_voice_is_draft_only(self):
        settings = SimpleNamespace(uses_agent=True, uses_screen=False, capability_summary='',
                                   agent=SimpleNamespace(tools=[SimpleNamespace(name='jplugin_photo_builder')]))
        context = config.capability_context(settings)
        self.assertIn('target size in KiB', context)
        self.assertIn('Only the owner on Desktop', context)
        settings.agent.tools = []
        self.assertNotIn('target size in KiB', config.capability_context(settings))

    def test_registered_voice_counts_prefer_existing_tools(self):
        settings = SimpleNamespace(uses_agent=True, uses_screen=False, capability_summary='',
                                   agent=SimpleNamespace(tools=[SimpleNamespace(name='jplugin_example')]))
        context = config.capability_context(settings)
        self.assertIn('shabd gino', context)
        self.assertIn('शब्द गिनो', context)
        self.assertIn('Skill Builder', context)
        settings.agent.tools = []
        self.assertNotIn('shabd gino', config.capability_context(settings))


    async def test_stale_voice_skill_fails_closed_on_disable_corruption_and_removal(self):
        with TemporaryDirectory() as root:
            folder = Path(root) / 'report'
            folder.mkdir()
            skill = folder / 'SKILL.md'
            skill.write_text('synthetic', encoding='utf-8')
            state = folder / '.state.json'
            cfg = agent.AgentConfig(model='test', system_prompt='fixture', env={}, cwd=root,
                                    provider='gemini', skills=['jasmine:report'], skills_dir=root)
            brain = agent.AgentBrain(cfg, listener=AsyncMock())
            brain.update_allowed_skills(['report'], {'My Report': 'report'})
            async def allowed(name):
                return (await brain._review('Skill', {'skill': name}))[0]
            self.assertTrue(await allowed('report'))
            for value in ('{"enabled":false}', '{', '{"enabled":"true"}'):
                state.write_text(value, encoding='utf-8')
                for name in ('/jasmine:report', 'My Report', 'report'):
                    self.assertFalse(await allowed(name))
            state.write_text('{"enabled":true}', encoding='utf-8')
            self.assertTrue(await allowed('report'))
            skill.rename(folder / 'archived.md')
            self.assertFalse(await allowed('report'))
