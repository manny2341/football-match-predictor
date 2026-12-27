"""Test isolation.

Two things must be true before anything under nigeria/ is imported:

  1. DATABASE_URL is unset. nigeria.db decides Postgres-vs-SQLite once, at
     import time, from that variable. If a developer has the production URL
     exported — and whoever runs these tests after a deploy very well might —
     an unguarded import would point the whole suite at live customer data and
     the first test would start writing to it.
  2. The SQLite path points somewhere disposable, not the dev bankerai.db.

Both happen here, at collection time, because a fixture would run too late.
"""
import os
import sys
import tempfile
from pathlib import Path

os.environ.pop("DATABASE_URL", None)
os.environ.pop("PGURL", None)
# Unit tests must never make live scoreboard calls implicitly. Tests that
# exercise the overlay opt in and provide a deterministic fake response.
os.environ["BANKERAI_LIVE_RESULTS"] = "0"

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest

import nigeria.db as db

assert not db.IS_POSTGRES, "tests must never run against Postgres"


@pytest.fixture
def api(tmp_path, monkeypatch):
    """A FastAPI client on an empty database, signed out by default.

    Returns (client, module, sign_in) — sign_in(email) stands in for a verified
    Supabase token, which is the only thing the endpoints trust for identity.
    """
    from fastapi.testclient import TestClient

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.ensure_schema()

    import api.main as m

    # Rate limiting is a separate concern from allowances, and it is keyed per
    # client per minute — a suite that fires a hundred requests in two seconds
    # looks exactly like abuse and starts getting 429s that have nothing to do
    # with the limit under test. Leaving it on made these tests pass alone and
    # fail together, which is worse than not having them.
    monkeypatch.setattr(m.limiter, "enabled", False)
    # /leagues is cached process-wide; each test builds its own answer.
    monkeypatch.setattr(m, "_LEAGUES_CACHE", None)
    monkeypatch.setattr(m, "_LEADERBOARD_CACHE", None)
    monkeypatch.setattr(m, "_CHANCES_CACHE", {})
    monkeypatch.setattr(m, "_CHANCES_QUEUE", {})
    monkeypatch.setattr(m, "verified_email", lambda auth: None)
    # Today's open match would otherwise come from whatever the slate holds,
    # so one fixture in a test could quietly unlock. Tests opt in.
    monkeypatch.setattr(m, "_open_match", lambda: None)
    # Likewise a new visitor's first match shows every market, which would
    # unlock the first /predict of every test. Tests opt in.
    monkeypatch.setattr(m, "_first_look", lambda identity, fixture_key: False)

    def sign_in(email: str | None):
        monkeypatch.setattr(m, "verified_email", lambda auth: email)

    return TestClient(m.app), m, sign_in


@pytest.fixture
def net():
    """Headers for a distinct anonymous network."""
    counter = {"n": 0}

    def _next():
        counter["n"] += 1
        return {"X-Forwarded-For": f"197.210.{counter['n']}.5"}

    return _next
