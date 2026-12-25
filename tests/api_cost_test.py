"""Cross-runtime tests with the actual desktop schema. No API credentials or network."""
import os
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "resources" / "jasmine-voice"))
from jasmine_voice import api_cost, gemini_relay


class SharedCostTests(IsolatedAsyncioTestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.file = Path(temp.name) / "api-cost-v1.sqlite"
        subprocess.run(["node", "-e",
                        "const c=require('./source/electron/services/api-cost').init(process.argv[1]);"
                        "c.save({...c.snapshot(),cap:65}); c.reserve('standard'); c.close();",
                        temp.name], check=True, cwd=ROOT)
        env = patch.dict(os.environ, JASMINE_COST_DB=str(self.file))
        env.start()
        self.addCleanup(env.stop)

    async def test_workers_share_one_atomic_limit(self):
        api_cost.reserve(voice=True)

        def attempt(_):
            try:
                api_cost.reserve("gemini-3.5-flash-lite")
                return 1
            except api_cost.BudgetDenied:
                return 0

        with ThreadPoolExecutor(max_workers=6) as pool:
            self.assertEqual(sum(pool.map(attempt, range(14))), 1)
        with closing(sqlite3.connect(self.file)) as db:
            self.assertEqual(db.execute("SELECT sum(calls),sum(paise) FROM totals").fetchone(), (3, 65))

    async def test_exhausted_relay_does_not_open_primary_or_backup_transport(self):
        api_cost.reserve(voice=True)
        api_cost.reserve("flash-lite")
        route = gemini_relay.Route("synthetic", "gemini-4-hydrogen", backup_key="synthetic-alt")
        with patch.object(gemini_relay, "_http") as network:
            with self.assertRaises(gemini_relay.RelayError) as denial:
                await gemini_relay._open_targets(route, {})
            self.assertEqual(denial.exception.status, 403)
            network.assert_not_called()

    async def test_missing_desktop_file_cannot_reset_budget(self):
        missing = self.file.with_name("unavailable.sqlite")
        with patch.dict(os.environ, JASMINE_COST_DB=str(missing)):
            with self.assertRaises(api_cost.BudgetDenied):
                api_cost.reserve()
        self.assertFalse(missing.exists())
