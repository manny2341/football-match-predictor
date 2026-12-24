"""European fixtures come from The Odds API, because ESPN refuses the server.

From 2 Dec 2026 ESPN answered the Railway API with 403 on every scoreboard
call, and with no second source the Champions League, Europa League and
Conference League vanished from the site and the X posts on a UCL night.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
import requests

import club.cross_league as cl


@pytest.fixture(autouse=True)
def _fresh_cache():
    cl._UEFA_EVENTS_CACHE.clear()
    yield
    cl._UEFA_EVENTS_CACHE.clear()


class _Resp:
    def __init__(self, status: int, payload):
        self.status_code, self._payload = status, payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(f"{self.status_code} Forbidden")

    def json(self):
        return self._payload


def _soon(hours: int = 6) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


ODDS_EVENTS = [
    {"id": "a1", "commence_time": _soon(), "home_team": "Manchester United", "away_team": "Arsenal"},
    {"id": "a2", "commence_time": _soon(), "home_team": "Aston Villa", "away_team": "Paris Saint Germain"},
    {"id": "a3", "commence_time": _soon(), "home_team": "Getafe", "away_team": "Inter Club d'Escaldes"},
]


def _fake_get(espn_status: int, espn_events=None):
    calls = {"espn": 0, "odds": 0}

    def get(url, params=None, timeout=None):
        if "espn.com" in url:
            calls["espn"] += 1
            return _Resp(espn_status, {"events": espn_events or []})
        calls["odds"] += 1
        assert params and params.get("apiKey") == "test-key"
        return _Resp(200, ODDS_EVENTS)

    return get, calls


def test_european_ties_come_from_the_odds_api(monkeypatch):
    get, calls = _fake_get(403)
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    fx = cl.fetch_uefa_qualifier_fixtures("UCL")
    pairs = {(f["home"], f["away"]) for f in fx}
    assert ("Man United", "Arsenal") in pairs
    # PSG, not Paris FC.
    assert ("Aston Villa", "Paris SG") in pairs
    # An Andorran club is never priced as Inter.
    assert not any("Escaldes" in f["away_display"] for f in fx)
    assert calls["odds"] == 1


def test_the_odds_api_is_asked_first(monkeypatch):
    """Since 24 Dec 2026 ESPN is not asked at all while The Odds API answers."""
    get, calls = _fake_get(200, [])
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    assert cl.fetch_uefa_qualifier_fixtures("UCL")
    assert calls == {"espn": 0, "odds": 1}


def test_no_key_means_no_fallback(monkeypatch):
    get, calls = _fake_get(403)
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.delenv("ODDS_API_KEY", raising=False)
    assert cl.fetch_uefa_qualifier_fixtures("UCL") == []
    assert calls["odds"] == 0


def test_results_are_cached_between_calls(monkeypatch):
    get, calls = _fake_get(403)
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    cl.fetch_uefa_qualifier_fixtures("UCL")
    espn_calls = calls["espn"]
    cl.fetch_uefa_qualifier_fixtures("UCL")
    assert calls["espn"] == espn_calls and calls["odds"] == 1


@pytest.mark.parametrize("name, expected", [
    ("Paris Saint Germain", "Paris SG"),
    ("SC Braga", "Sp Braga"),
    ("Sint Truiden", "St Truiden"),
])
def test_odds_api_spellings_resolve(name, expected):
    assert cl.resolve_team_name(name) == expected


@pytest.mark.parametrize("name", [
    "Inter Club d'Escaldes", "Lincoln Red Imps FC", "Red Star Belgrade",
])
def test_unrated_lookalikes_are_not_guessed(name):
    assert cl.calibrated_team_elo(name) is None
