"""ESPN has answered the production API with 403 since 2 Dec 2026. The refusal
was never remembered, so every form, head-to-head and played-match lookup asked
again, two or three times over, before using the stored results. In a burst
those lookups outlasted the website's 4 s budget and match pages errored."""
from functools import lru_cache

import pandas as pd
import pytest
import requests

from nigeria import h2h
from nigeria import played_fixtures as pf


class _Refused:
    def raise_for_status(self):
        raise requests.HTTPError("403")


@pytest.fixture
def espn(monkeypatch):
    calls = []

    def get(url, **kw):
        calls.append(url)
        return _Refused()

    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")
    monkeypatch.setattr(h2h.requests, "get", get)
    monkeypatch.setattr("club.odds_api_scores.cached_scores", lambda league: [])
    h2h.invalidate_h2h_cache()
    yield calls
    h2h.invalidate_h2h_cache()


def test_a_refusal_is_remembered_for_every_kind_of_lookup(espn):
    assert h2h.recent_live_results("E0").empty
    asked = len(espn)
    assert asked > 0
    h2h.recent_live_results("E0")
    _, status = h2h._matches_with_live("E0")
    assert status == "unavailable"        # still reported, never passed off as current
    assert len(espn) == asked


def test_a_refusal_for_one_league_does_not_silence_another(espn):
    h2h.recent_live_results("E0")
    asked = len(espn)
    h2h.recent_live_results("E1")
    assert len(espn) > asked


def test_espn_is_asked_again_once_the_pause_is_over(espn, monkeypatch):
    h2h.recent_live_results("E0")
    asked = len(espn)
    now = h2h.time.monotonic()
    monkeypatch.setattr(h2h.time, "monotonic", lambda: now + h2h._ESPN_RETRY_SECONDS + 1)
    h2h.recent_live_results("E0")
    assert len(espn) > asked


def test_a_data_refresh_clears_the_pause(espn):
    h2h.recent_live_results("E0")
    asked = len(espn)
    h2h.invalidate_h2h_cache()
    h2h.recent_live_results("E0")
    assert len(espn) > asked


def test_the_fallback_still_answers_while_espn_is_paused(espn, monkeypatch):
    final = pd.DataFrame([{"Date": pd.Timestamp("2026-12-20"), "HomeTeam": "Arsenal",
                           "AwayTeam": "Chelsea", "FTHG": 2, "FTAG": 1, "FTR": "H"}])
    monkeypatch.setattr(h2h, "_odds_api_completed_matches",
                        lru_cache(lambda league, bucket: final))
    assert len(h2h.recent_live_results("E0")) == 1
    assert len(h2h.recent_live_results("E0")) == 1


def test_team_slugs_are_worked_out_once():
    pf.slugify_team.cache_clear()
    pf.slugify_team("Sheffield Weds")
    pf.slugify_team("Sheffield Weds")
    assert pf.slugify_team.cache_info().hits == 1
