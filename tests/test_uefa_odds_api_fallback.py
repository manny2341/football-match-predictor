"""European fixtures come from The Odds API. When it fails, "the feed is down"
must stay different from "no European football is scheduled"."""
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


def _fake_get(status=200, events=ODDS_EVENTS):
    calls = []

    def get(url, params=None, timeout=None):
        calls.append(url)
        assert params and params.get("apiKey") == "test-key"
        return _Resp(state["status"], events)

    state = {"status": status}
    return get, calls, state


def test_european_ties_come_from_the_odds_api(monkeypatch):
    get, calls, _ = _fake_get()
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    fx = cl.fetch_uefa_qualifier_fixtures("UCL")
    pairs = {(f["home"], f["away"]) for f in fx}
    assert ("Man United", "Arsenal") in pairs
    # PSG, not Paris FC.
    assert ("Aston Villa", "Paris SG") in pairs
    # An Andorran club is never priced as Inter.
    assert not any("Escaldes" in f["away_display"] for f in fx)
    assert len(calls) == 1
    cl.fetch_uefa_qualifier_fixtures("UCL")
    assert len(calls) == 1, "held between calls"


def test_a_failed_feed_is_not_an_empty_schedule(monkeypatch):
    get, _, _ = _fake_get(status=500)
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    with pytest.raises(cl.UefaFeedError):
        cl.fetch_uefa_qualifier_fixtures("UCL")


def test_a_failure_keeps_serving_the_last_good_answer(monkeypatch):
    get, calls, state = _fake_get()
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.setenv("ODDS_API_KEY", "test-key")
    good = cl.fetch_uefa_qualifier_fixtures("UCL")
    fetched, events = cl._UEFA_EVENTS_CACHE["UCL"]
    cl._UEFA_EVENTS_CACHE["UCL"] = (fetched - cl.UEFA_CACHE_TTL_S - 1, events)
    state["status"] = 500
    assert cl.fetch_uefa_qualifier_fixtures("UCL") == good
    asked = len(calls)
    cl.fetch_uefa_qualifier_fixtures("UCL")
    assert len(calls) == asked, "a failing feed is not asked again on every call"


def test_no_key_means_no_request(monkeypatch):
    get, calls, _ = _fake_get()
    monkeypatch.setattr(cl.requests, "get", get)
    monkeypatch.delenv("ODDS_API_KEY", raising=False)
    assert cl.fetch_uefa_qualifier_fixtures("UCL") == []
    assert calls == []


def test_one_competition_down_does_not_stop_the_picks_run(monkeypatch):
    from club import top_picks

    def down(code, **kw):
        raise cl.UefaFeedError(code)

    monkeypatch.setattr(cl, "fetch_uefa_qualifier_fixtures", down)
    assert top_picks._cross_league_picks() == []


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
