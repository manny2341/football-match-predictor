"""The Odds API /scores as the fallback results source (club/odds_api_scores.py).

From 2 Dec 2026 ESPN answered the server with 403 Forbidden: team form stopped
at football-data's last published day and 2 Dec's picks (0 of 61) could not
grade. These pin the fallback: it never spends credits on a reader's request,
it stops before the quota runs out, it never leaks the key, and it grades a
pick exactly the way ESPN would have.
"""
from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest

import club.odds_api_scores as oas


class _Resp:
    def __init__(self, payload, status=200, remaining="480"):
        self._p, self.status_code = payload, status
        self.headers = {"x-requests-remaining": remaining}

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("http %s" % self.status_code)

    def json(self):
        return self._p


def _event(home, away, hg, ag, when, completed=True):
    return {"commence_time": when, "completed": completed, "home_team": home,
            "away_team": away,
            "scores": [{"name": home, "score": str(hg)}, {"name": away, "score": str(ag)}]
            if hg is not None else None}


@pytest.fixture(autouse=True)
def _cache(tmp_path, monkeypatch):
    monkeypatch.setenv("ODDS_API_SCORES_CACHE_DIR", str(tmp_path / "scores"))
    monkeypatch.delenv("ODDS_API_KEY", raising=False)
    for name in ("ODDS_API_SCORES_MIN_AGE_HOURS", "ODDS_API_SCORES_MIN_REMAINING",
                 "ODDS_API_SCORES_DAILY_LEAGUES"):
        monkeypatch.delenv(name, raising=False)


def _boom(*a, **k):
    raise AssertionError("must not call the API")


def test_no_key_or_unsupported_league_never_calls_out():
    assert oas.refresh_scores("E0", get=_boom) is False
    assert oas.refresh_scores("ROU", key="k", get=_boom) is False


def test_a_refresh_is_cached_and_not_repeated_within_the_window():
    calls = []

    def get(url, params, timeout):
        calls.append((url, params))
        return _Resp([_event("Arsenal", "Brentford", 2, 1, "2026-12-02T19:30:00Z")])

    assert oas.refresh_scores("E0", key="k", get=get) is True
    assert "soccer_epl" in calls[0][0] and calls[0][1]["daysFrom"] == 3
    assert oas.cached_scores("E0")[0]["home_team"] == "Arsenal"
    assert oas.remaining_quota() == 480
    # A second refresh inside the 12-hour window spends nothing.
    assert oas.refresh_scores("E0", key="k", get=_boom) is False


def test_a_stale_cache_is_not_read_as_current():
    old = datetime.now(timezone.utc) - timedelta(days=4)
    oas.refresh_scores("E0", key="k", now=old,
                       get=lambda *a, **k: _Resp([_event("A", "B", 1, 0, "2026-11-28T15:00:00Z")]))
    assert oas.cached_scores("E0") == []


def test_low_quota_stops_spending(monkeypatch):
    oas.refresh_scores("E0", key="k", get=lambda *a, **k: _Resp([], remaining="10"))
    assert oas.refresh_scores("SP1", key="k", get=_boom) is False


def test_a_failed_request_keeps_no_cache_and_never_prints_the_key(capsys):
    assert oas.refresh_scores("E0", key="secret-key",
                              get=lambda *a, **k: _Resp([], status=401)) is False
    assert oas.cached_scores("E0") == []
    assert "secret-key" not in capsys.readouterr().out


def test_budget_caps_requests_and_skips_duplicates_and_unsupported():
    seen = []

    def get(url, params, timeout):
        seen.append(url.split("/sports/")[1].split("/")[0])
        return _Resp([])

    got = oas.refresh_for(["E0", "ROU", "E0", "SP1", "I1"], budget=2, key="k", get=get)
    assert got == ["E0", "SP1"]
    assert seen == ["soccer_epl", "soccer_spain_la_liga"]


def test_final_scores_keep_only_completed_resolved_matches():
    events = [
        _event("Arsenal", "Brentford", 2, 1, "2026-12-02T19:30:00Z"),
        _event("Chelsea", "Crystal Palace", None, None, "2026-12-03T19:30:00Z", completed=False),
        _event("Nowhere FC", "Arsenal", 0, 3, "2026-12-01T15:00:00Z"),
    ]
    names = {"Arsenal": "Arsenal", "Brentford": "Brentford"}
    assert oas.final_scores(events, names.get) == [
        ("2026-12-02", "Arsenal", "Brentford", 2, 1)]


def test_team_form_falls_back_to_cached_scores_when_espn_refuses(monkeypatch):
    import nigeria.h2h as h2h

    stored = pd.DataFrame([
        {"Date": pd.Timestamp("2026-11-22"), "HomeTeam": "Brentford",
         "AwayTeam": "Man City", "FTHG": 1, "FTAG": 1, "FTR": "D"},
        {"Date": pd.Timestamp("2026-11-29"), "HomeTeam": "Arsenal",
         "AwayTeam": "Man City", "FTHG": 2, "FTAG": 2, "FTR": "D"},
    ])
    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")
    monkeypatch.setattr(h2h, "_matches", lambda _league: stored.copy())

    def refused(_league, _bucket):
        raise h2h.LiveResultsUnavailable()

    monkeypatch.setattr(h2h, "_espn_completed_matches", refused)
    h2h._odds_api_completed_matches.cache_clear()
    yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%dT19:30:00Z")
    oas.refresh_scores("E0", key="k",
                       get=lambda *a, **k: _Resp([_event("Brentford", "Arsenal", 0, 1, yesterday)]))

    form = h2h.team_form("E0", "Arsenal", 2)
    assert form["live_refresh_status"] == "fallback"
    assert [m["opponent"] for m in form["matches"]] == ["Brentford", "Man City"]
    assert form["data_through"] == yesterday[:10]
    h2h._odds_api_completed_matches.cache_clear()


def test_without_cached_scores_form_still_reports_unavailable(monkeypatch):
    import nigeria.h2h as h2h

    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")
    monkeypatch.setattr(h2h, "_espn_completed_matches",
                        lambda *_: (_ for _ in ()).throw(h2h.LiveResultsUnavailable()))
    h2h._odds_api_completed_matches.cache_clear()
    assert h2h.team_form("E0", "Arsenal", 1)["live_refresh_status"] == "unavailable"


def test_pending_picks_grade_from_odds_api_scores(tmp_path, monkeypatch):
    import nigeria.db as db
    import nigeria.refresh as refresh

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.ensure_schema()
    monkeypatch.setenv("ODDS_API_KEY", "k")
    yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
    with db.get_conn() as c:
        for label in ("A", "H", "O2.5"):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, "
                "pick_team, pick_prob, confidence, fair_odds, created_at, voided) "
                "VALUES (?, 'E0', 'Brentford', 'Arsenal', ?, ?, 0.6, 0.6, 1.7, ?, 0)",
                (yesterday, label, label, yesterday),
            )

    requested = []

    def get(url, params, timeout):
        requested.append(url.split("/sports/")[1].split("/")[0])
        return _Resp([_event("Brentford", "Arsenal", 0, 1, f"{yesterday}T19:30:00Z")])

    real_refresh = oas.refresh_scores
    monkeypatch.setattr(oas, "refresh_scores",
                        lambda code, **kw: real_refresh(code, key="k", get=get))

    assert refresh.backfill_from_odds_api() == 3
    # The league with pending picks is fetched first.
    assert requested[0] == "soccer_epl"
    with db.get_conn() as c:
        rows = {r["pick_label"]: (r["actual_h"], r["actual_a"], r["correct"])
                for r in c.execute("SELECT pick_label, actual_h, actual_a, correct "
                                   "FROM picks_history").fetchall()}
    assert rows["A"] == (0, 1, 1)       # away win: Arsenal won 1-0 at Brentford
    assert rows["H"] == (0, 1, 0)
    assert rows["O2.5"] == (0, 1, 0)


def test_grading_is_off_without_a_key(monkeypatch):
    import nigeria.refresh as refresh

    monkeypatch.setattr(oas, "refresh_scores", _boom)
    assert refresh.backfill_from_odds_api() == 0
