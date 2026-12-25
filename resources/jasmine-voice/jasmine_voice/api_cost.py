"""Use Electron's atomic budget rule. Only the lane is recorded."""
import os
import sqlite3
from pathlib import Path
from contextlib import closing


class BudgetDenied(RuntimeError):
    pass


def reserve(model="", *, voice=False):
    name = os.environ.get("JASMINE_COST_DB")
    if not name:
        if os.environ.get("JASMINE_VOICE_PARENT_PID"):
            raise BudgetDenied("Gemini budget unavailable")
        return  # standalone synthetic tests without an Electron host
    lane = "voice" if voice else "lite" if "flash-lite" in str(model).lower() else "standard"
    try:
        uri = Path(name).as_uri() + "?mode=rw"
        with closing(sqlite3.connect(uri, uri=True, timeout=1.5, isolation_level=None)) as db:
            db.execute("INSERT INTO charges(lane) VALUES (?)", (lane,))
    except (sqlite3.Error, OSError, ValueError) as exc:
        raise BudgetDenied("Gemini paused. Check Tool Manager / API costs.") from exc
