"""Focused tests for #53 Live Capability Registry & #13 Live Skill Revocation in Voice (T01, T05, T08, T10)."""
import sys
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "resources" / "jasmine-voice"))
from jasmine_voice import agent, config, pipeline, work


class CapabilityVoiceTests(IsolatedAsyncioTestCase):
    def test_t01_capability_context_preserves_legacy_and_appends_summary(self):
        settings = Obj(
            uses_agent=True,
            uses_screen=True,
            capability_summary="Live capability snapshot (app 3.2.0, gen 4):\n- Custom Skills off (1): paused-skill",
            agent=Obj(tools=[Obj(name="notes"), Obj(name="take_screenshot")]),
        )
        info = config.capability_context(settings)
        for term in ["Document Tools", "Jasmine Studio", "notes", "session: enabled", "gen 4", "paused-skill"]:
            self.assertIn(term, info)
        self.assertNotIn("take_screenshot", info)

        # Empty summary keeps exact legacy shape
        settings_plain = Obj(uses_agent=False, uses_screen=False, capability_summary="", agent=Obj(tools=[]))
        self.assertIn("session: off. Registered app tools: none.", config.capability_context(settings_plain))

    async def test_t05_live_skill_revocation_blocks_canonical_prefix_slash_and_alias_while_allowing_other_skill(self):
        cfg = agent.AgentConfig(
            model="gemini-4-hydrogen",
            system_prompt="test",
            env={},
            cwd=".",
            provider="gemini",
            skills_plugin="C:/synthetic/plugin",
            skills=["jasmine:alpha-skill", "jasmine:beta-skill"],
        )
        brain = agent.AgentBrain(cfg, listener=AsyncMock())

        # Initially both alpha-skill and beta-skill are allowed
        ok_a, _ = await brain._review("Skill", {"skill": "jasmine:alpha-skill"})
        ok_b, _ = await brain._review("Skill", {"skill": "beta-skill"})
        self.assertTrue(ok_a)
        self.assertTrue(ok_b)

        # Host revokes alpha-skill live (including old alias mapping) — NO hangup needed!
        brain.update_allowed_skills(
            ["beta-skill"],
            aliases_map={"Alpha Display": "alpha-skill", "old-alpha": "alpha-skill"},
        )

        # All forms of revoked alpha-skill MUST be denied immediately
        for bad_call in [
            {"skill": "alpha-skill"},
            {"skill": "jasmine:alpha-skill"},
            {"skill": "/alpha-skill"},
            {"skill": "Alpha Display"},
            {"skill": "old-alpha"},
            {"skill": ""},
        ]:
            allowed, msg = await brain._review("Skill", bad_call)
            self.assertFalse(allowed, f"Expected denied for {bad_call}")
            self.assertIn("DISABLED", msg)

        # Unrelated enabled beta-skill STILL works seamlessly!
        ok_b2, _ = await brain._review("Skill", {"skill": "jasmine:beta-skill"})
        self.assertTrue(ok_b2)

    def test_t05_t10_pipeline_and_work_sync_skills_without_hangup_or_mic_probes(self):
        cfg = agent.AgentConfig(
            model="gemini-4-hydrogen",
            system_prompt="test",
            env={},
            cwd=".",
            provider="gemini",
            skills=["jasmine:alpha-skill", "jasmine:beta-skill"],
        )
        session_brain = agent.AgentBrain(cfg, listener=AsyncMock())
        desk_brain = agent.AgentBrain(cfg, listener=AsyncMock())

        fake_state = Obj(
            id=9991,
            closing=False,
            settings=Obj(skills=Obj(names=["alpha-skill", "beta-skill"])),
            llm=Obj(_brain=session_brain),
        )
        fake_desk = Obj(brain=desk_brain)

        pipeline._sessions[9991] = fake_state
        work._desks["test-desk-9991"] = fake_desk
        try:
            # Disabling alpha-skill updates both active voice session & work desk, no reconnect required
            p_res = pipeline.sync_skills(["beta-skill"], {"Old Alpha": "alpha-skill"})
            w_count = work.sync_skills(["beta-skill"], {"Old Alpha": "alpha-skill"})
            self.assertTrue(p_res["ok"])
            self.assertEqual(p_res["updated_sessions"], 1)
            self.assertFalse(p_res["needs_reconnect_for_new"])
            self.assertEqual(w_count, 1)
            self.assertEqual(session_brain._allowed_skills, {"beta-skill"})
            self.assertEqual(desk_brain._allowed_skills, {"beta-skill"})

            # Enabling a brand-new skill mid-session honestly reports needs_reconnect_for_new=True
            p_res2 = pipeline.sync_skills(["beta-skill", "gamma-new"])
            self.assertTrue(p_res2["needs_reconnect_for_new"])
            self.assertEqual(fake_state.settings.skills.names, ["beta-skill", "gamma-new"])
        finally:
            pipeline._sessions.pop(9991, None)
            work._desks.pop("test-desk-9991", None)

    def test_t08_parse_app_config_bounds_capability_summary(self):
        long_summary = "A" * 2000
        parsed = config.parse_app_config(
            {
                "mode": "custom",
                "keys": {"gemini": "synthetic-key"},
                "brain": {"provider": "gemini", "model": "gemini-4-hydrogen"},
                "character": {"id": "jasmine", "name": "Jasmine", "prompt": "Be helpful."},
                "capability_summary": long_summary,
            }
        )
        self.assertEqual(len(parsed.capability_summary), 900)
