"""The Odds API replaces ESPN on the server (24 Dec 2026).

ESPN has refused the production server since 2 Dec, so schedules stopped
updating there. The Odds API lists only the next round or two, so its events
are merged into the saved schedule rather than replacing it."""
from datetime import timedelta

import pandas as pd
import pytest

import club.cross_league as cl
import club.fetch_fixtures as ff
from club import odds_api_scores as oas
from nigeria import h2h

NOW = pd.Timestamp.now(tz="UTC").floor("s")


def at(days, hours=0):
    return NOW + timedelta(days=days, hours=hours)


class _Resp:
    def __init__(self, payload, status=200):
        self._p, self.status_code = payload, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"http {self.status_code}")

    def json(self):
        return self._p


def _event(when, home, away):
    return {"commence_time": when.isoformat(), "home_team": home, "away_team": away}


@pytest.fixture
def schedule(monkeypatch, tmp_path):
    """Premier League schedule on disk; returns run(events) -> the new file."""
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    path = tmp_path / "E0" / "fixtures.csv"
    path.parent.mkdir(parents=True)

    def save(rows):
        pd.DataFrame([{"Date": w, "HomeTeam": h, "AwayTeam": a, "Predictable": True,
                       "UnpricedTeams": "", "Provisional": "", "B365H": odds}
                      for w, h, a, odds in rows]).to_csv(path, index=False)

    def run(events):
        ff.fetch_odds_api_fixtures("E0", api_key="k", get=lambda *a, **k: _Resp(events))
        df = pd.read_csv(path)
        df["Date"] = pd.to_datetime(df["Date"], utc=True)
        return df

    run.save = save
    return run


def test_later_rounds_survive_a_short_provider_list(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", 1.9), (at(60), "Everton", "Fulham", None)])
    df = schedule([_event(at(3), "Arsenal", "Chelsea")])
    assert list(zip(df.HomeTeam, df.AwayTeam)) == [("Arsenal", "Chelsea"), ("Everton", "Fulham")]
    assert df.iloc[0].B365H == 1.9             # an unchanged match keeps its price


def test_a_moved_match_moves_instead_of_appearing_twice(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", 1.9), (at(60), "Everton", "Fulham", None)])
    df = schedule([_event(at(5), "Arsenal", "Chelsea")])
    match = df[df.HomeTeam == "Arsenal"]
    assert list(match.Date) == [at(5)]
    assert match.B365H.isna().all()            # that price was for the old date


def test_a_match_postponed_by_weeks_leaves_no_ghost(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", None)])
    df = schedule([_event(at(30), "Arsenal", "Chelsea")])
    assert list(df.Date) == [at(30)]


def test_a_second_meeting_later_in_the_season_is_kept(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", None), (at(80), "Arsenal", "Chelsea", None)])
    df = schedule([_event(at(4), "Arsenal", "Chelsea")])
    assert list(df.Date) == [at(4), at(80)]


def test_a_new_match_is_added(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", None)])
    df = schedule([_event(at(9), "Everton", "Fulham")])
    assert ("Everton", "Fulham") in set(zip(df.HomeTeam, df.AwayTeam))


def test_an_unknown_spelling_never_duplicates_a_saved_match(schedule, capsys):
    schedule.save([(at(3), "Arsenal", "Chelsea", None)])
    df = schedule([_event(at(3), "Arsenal", "Chelsea Pensioners XI")])
    assert len(df) == 1
    assert "Chelsea Pensioners XI" in capsys.readouterr().out      # skipped, but said


def test_a_club_cannot_be_given_two_matches_on_one_day(schedule):
    schedule.save([(at(3), "Arsenal", "Chelsea", None)])
    df = schedule([_event(at(3, 1), "Arsenal", "Everton")])
    assert list(df.AwayTeam) == ["Chelsea"]


def test_a_failed_request_leaves_the_saved_schedule_alone(schedule, monkeypatch, tmp_path):
    schedule.save([(at(3), "Arsenal", "Chelsea", None)])
    before = (tmp_path / "E0" / "fixtures.csv").read_text()
    ff.fetch_odds_api_fixtures("E0", api_key="k", get=lambda *a, **k: _Resp([], 401))
    assert (tmp_path / "E0" / "fixtures.csv").read_text() == before


def test_called_too_quickly_is_tried_again(monkeypatch):
    waits, answers = [], [_Resp(None, 429), _Resp([{"id": 1}])]
    monkeypatch.setattr(oas.time, "sleep", waits.append)
    assert oas.get_events("soccer_epl", "k", get=lambda *a, **k: answers.pop(0)) == [{"id": 1}]
    assert waits


@pytest.mark.parametrize("code,theirs,ours", [
    ("E0", "Brighton and Hove Albion", "Brighton"),
    ("F1", "Paris Saint Germain", "Paris SG"),
    ("I1", "Inter Milan", "Inter"),
    ("P1", "Sporting Lisbon", "Sp Lisbon"),
    ("SP1", "Athletic Bilbao", "Ath Bilbao"),
    ("D1", "Borussia Monchengladbach", "M'gladbach"),
    ("D2", "1. FC Kaiserslautern", "Kaiserslautern"),
    ("B1", "SK Beveren", "Waasland-Beveren"),
    ("T1", "Basaksehir", "Buyuksehyr"),
])
def test_provider_spellings_reach_our_names(code, theirs, ours):
    assert ff.ODDS_API_TEAM_ALIASES[code][theirs] == ours


def test_every_alias_is_a_club_the_model_knows():
    from club.predict import load_artifacts
    for code, names in ff.ODDS_API_TEAM_ALIASES.items():
        known = set((load_artifacts(code) or {}).get("elo_latest", {}))
        assert known and not set(names.values()) - known, code


# ---- ESPN is not asked when The Odds API is set up --------------------------

@pytest.fixture
def espn_calls(monkeypatch):
    calls = []
    monkeypatch.setenv("ODDS_API_KEY", "k")
    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")

    def get(url, **kw):
        calls.append(url)
        return _Resp([])

    for mod in (ff.requests, h2h.requests, cl.requests):
        monkeypatch.setattr(mod, "get", get)
    h2h.invalidate_h2h_cache()
    cl._UEFA_EVENTS_CACHE.clear()
    yield lambda: [u for u in calls if "espn.com" in u]
    h2h.invalidate_h2h_cache()
    cl._UEFA_EVENTS_CACHE.clear()


def test_the_schedule_refresh_does_not_ask_espn(espn_calls, monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    monkeypatch.setattr(ff, "download_bundle", lambda: None)
    monkeypatch.setattr(ff, "fetch_new_league_fixtures", lambda code: None)
    monkeypatch.setattr(ff, "fetch_fd_season_fixtures", lambda code: None)
    asked = []
    monkeypatch.setattr(ff, "fetch_odds_api_fixtures", lambda code: asked.append(code))
    ff.fetch_all_fixtures()
    assert espn_calls() == []
    assert {"E0", "SP1", "MLS", "SWZ"} <= set(asked)


def test_smaller_leagues_keep_their_bookmaker_prices(espn_calls, monkeypatch, tmp_path):
    """Austria's schedule comes from The Odds API, its prices from
    football-data's second bundle, which has dates but no kick-off times."""
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    monkeypatch.setattr(ff, "download_bundle", lambda: None)
    monkeypatch.setattr(ff, "fetch_fd_season_fixtures", lambda code: None)
    monkeypatch.setattr(ff, "fetch_odds_api_fixtures", lambda code: None)
    (tmp_path / "AUT").mkdir()
    path = tmp_path / "AUT" / "fixtures.csv"
    pd.DataFrame([{"Date": at(3), "HomeTeam": "Ried", "AwayTeam": "Altach",
                   "Predictable": True}]).to_csv(path, index=False)
    csv = ("Country,League,Date,Time,Home,Away,PSH,PSD,PSA\n"
           f"Austria,Bundesliga,{at(3):%d/%m/%Y},16:00,Ried,Altach,2.1,3.3,3.6\n")

    class _Csv(_Resp):
        content = csv.encode()

    monkeypatch.setattr(ff.requests, "get", lambda url, **kw: _Csv(None))
    ff.fetch_all_fixtures()
    df = pd.read_csv(path)
    assert len(df) == 1 and df.iloc[0].PSH == 2.1
    assert pd.Timestamp(df.iloc[0].Date) == at(3)      # kick-off time kept


def test_one_league_runs_do_not_ask_espn_either(espn_calls, monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    monkeypatch.setattr("sys.argv", ["fetch_fixtures", "--league", "E0"])
    ff.main()
    assert espn_calls() == []


def test_form_and_european_fixtures_do_not_ask_espn(espn_calls):
    h2h.recent_live_results("E0")
    cl.fetch_uefa_qualifier_fixtures("UCL")
    assert espn_calls() == []


def test_without_a_key_espn_is_still_the_source(monkeypatch):
    monkeypatch.delenv("ODDS_API_KEY", raising=False)
    assert not oas.replaces_espn("E0")


def test_internationals_still_use_espn(monkeypatch):
    monkeypatch.setenv("ODDS_API_KEY", "k")
    assert oas.replaces_espn("E0") and oas.replaces_espn("UCL") and oas.replaces_espn("SC1")
    assert not oas.replaces_espn("NATIONS")


def test_grading_asks_espn_only_about_internationals(monkeypatch, api):
    import json
    import urllib.request
    from nigeria import refresh
    from nigeria.db import get_conn
    from nigeria.refresh import ensure_schema
    monkeypatch.setenv("ODDS_API_KEY", "k")
    ensure_schema()
    day = (NOW - timedelta(days=1)).date().isoformat()
    with get_conn() as c:
        for lg, h, a in (("E0", "Arsenal", "Chelsea"), ("NATIONS", "Italy", "Spain")):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
                "pick_prob, confidence, fair_odds, selection, created_at) VALUES "
                "(?, ?, ?, ?, 'H', '', 0.6, 0.6, 1.67, 'Home win', '2026-12-01T00:00:00')",
                (day, lg, h, a))
        c.commit()
    asked = []

    class _Body:
        def read(self, *a):
            return json.dumps({"events": []}).encode()

    monkeypatch.setattr(urllib.request, "urlopen", lambda url, timeout=0: asked.append(url) or _Body())
    refresh.backfill_from_espn()
    assert asked and not any("eng.1" in u for u in asked)
