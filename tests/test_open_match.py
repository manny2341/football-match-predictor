"""Today's open match: one public-slate fixture whose full market grid any
visitor sees, so the paid grid is something a free reader can picture.
"""
import pytest

from nigeria import open_match


def _row(league, home, away, prob, when="2026-12-16T15:00:00+00:00"):
    return {"league": league, "home": home, "away": away, "pick_prob": prob, "date": when}


def test_open_match_is_the_likeliest_domestic_fixture_on_the_first_day():
    domestic = lambda code: code in {"E0", "SP1"}
    slate = [
        _row("UCL", "Dortmund", "Villarreal", 0.90),   # Elo only: no goals markets
        _row("E0", "Arsenal", "Chelsea", 0.70, "2026-12-16T12:00:00+00:00"),
        _row("SP1", "Sevilla", "Getafe", 0.80, "2026-12-16T20:00:00+00:00"),
        _row("E0", "Liverpool", "Everton", 0.95, "2026-12-17T15:00:00+00:00"),
    ]
    assert open_match.choose(slate, domestic)["home"] == "Sevilla"


def test_no_domestic_fixture_means_no_open_match():
    assert open_match.choose([_row("UCL", "Dortmund", "Villarreal", 0.9, 1)],
                             lambda code: code == "E0") is None
    assert open_match.choose([], lambda code: True) is None


def test_a_slate_failure_means_no_open_match_not_an_error():
    open_match.reset_cache()
    def boom():
        raise RuntimeError("db down")
    assert open_match.current(boom, lambda code: True) is None
    open_match.reset_cache()


@pytest.fixture
def opened(api, monkeypatch):
    client, m, sign_in = api
    match = {"league": "E0", "home": "Liverpool", "away": "Everton",
             "date": "2026-12-16T20:00:00+00:00", "pick_prob": 0.7}
    monkeypatch.setattr(m, "_open_match", lambda: match)
    return client, m, sign_in


def test_free_visitor_sees_every_market_on_the_open_match(opened):
    client, m, sign_in = opened
    d = client.post("/predict", json={"league": "E0", "home": "Liverpool", "away": "Everton"},
                    headers={"X-Forwarded-For": "197.211.1.1"}).json()
    assert d["open_match"] is True
    assert d["markets"]["btts_yes"] > 0
    assert "markets_locked" not in d
    # Diamond's correct-score grid stays Diamond's.
    assert "score_breakdown" not in d


def test_other_matches_stay_locked_for_free_visitors(opened):
    client, m, sign_in = opened
    d = client.post("/predict", json={"league": "E0", "home": "Arsenal", "away": "Chelsea"},
                    headers={"X-Forwarded-For": "197.211.1.2"}).json()
    assert d["open_match"] is False
    assert d["markets_locked"] is True
    assert "markets" not in d


def test_the_open_match_costs_no_allowance_and_opens_after_the_limit(opened):
    client, m, sign_in = opened
    h = {"X-Forwarded-For": "197.211.1.3"}
    first = client.post("/predict", json={"league": "E0", "home": "Liverpool", "away": "Everton"},
                        headers=h).json()
    assert first["used_today"] == 0
    pairs = [("Arsenal", "Chelsea"), ("Hull", "Man United"), ("Arsenal", "Hull")]
    limit = m._predict_limit("anonymous")
    for home, away in pairs[:limit]:
        assert client.post("/predict", json={"league": "E0", "home": home, "away": away},
                           headers=h).status_code == 200
    home, away = pairs[limit]
    assert client.post("/predict", json={"league": "E0", "home": home, "away": away},
                       headers=h).status_code == 401, "the allowance is still enforced"
    again = client.post("/predict", json={"league": "E0", "home": "Liverpool", "away": "Everton"},
                        headers=h)
    assert again.status_code == 200, "the open match is still open after the limit"
    assert again.json()["markets"]


def test_paid_members_are_unaffected(opened):
    client, m, sign_in = opened
    from nigeria.db import update_user_tier
    sign_in("silver-open@example.com")
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.211.1.4"}
    client.post("/auth/ensure_user", json={}, headers=h)
    update_user_tier(email="silver-open@example.com", tier="silver")
    d = client.post("/predict", json={"league": "E0", "home": "Liverpool", "away": "Everton"},
                    headers=h).json()
    assert d["open_match"] is False
    assert d["markets"]
    assert d["used_today"] == 1, "a paid member's check counts as before"


def test_open_match_endpoint(opened):
    client, m, sign_in = opened
    d = client.get("/predict/open-match").json()["match"]
    assert (d["league"], d["home"], d["away"]) == ("E0", "Liverpool", "Everton")
    assert d["league_name"] and d["date"].startswith("2026-12-16")


def test_open_match_endpoint_with_none(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m, "_open_match", lambda: None)
    assert client.get("/predict/open-match").json() == {"match": None}
