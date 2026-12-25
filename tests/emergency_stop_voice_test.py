"""Focused Python test for Release #3 (v3.5.0): #20 Emergency Stop work.stop_all()."""
import sys
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "resources" / "jasmine-voice"))
from jasmine_voice import work


class EmergencyStopVoiceTests(IsolatedAsyncioTestCase):
    async def test_work_stop_all_halts_every_active_desk(self):
        d1 = Obj(stop=AsyncMock(return_value=True))
        d2 = Obj(stop=AsyncMock(return_value=True))
        d3 = Obj(stop=AsyncMock(return_value=False))

        work._desks["estop-test-1"] = d1
        work._desks["estop-test-2"] = d2
        work._desks["estop-test-3"] = d3
        try:
            res = await work.stop_all()
            self.assertEqual(res["stopped_desks"], 2)
            self.assertGreaterEqual(res["total_desks"], 3)
            d1.stop.assert_awaited_once()
            d2.stop.assert_awaited_once()
            d3.stop.assert_awaited_once()
        finally:
            work._desks.pop("estop-test-1", None)
            work._desks.pop("estop-test-2", None)
            work._desks.pop("estop-test-3", None)
