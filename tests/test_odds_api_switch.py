"""The Odds API and football-data.co.uk keep every club schedule current."""
from datetime import timedelta

import re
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


# ---- football-data's bundle, for leagues The Odds API does not list ---------

def _bundle(*rows):
    return pd.DataFrame([{"Div": d, "Date": f"{when:%d/%m/%Y}", "Time": t,
                          "HomeTeam": h, "AwayTeam": a} for d, when, t, h, a in rows])


def _saved(tmp_path, code, *rows):
    (tmp_path / code).mkdir()
    path = tmp_path / code / "fixtures.csv"
    pd.DataFrame([{"Date": w, "HomeTeam": h, "AwayTeam": a, "Predictable": True}
                  for w, h, a in rows]).to_csv(path, index=False)
    return path


def test_national_league_matches_come_from_football_data(monkeypatch, tmp_path):
    """Moved kick-offs are corrected, new ones added, later rounds kept."""
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    path = _saved(tmp_path, "EC", (at(3), "Aldershot", "Woking"), (at(40), "Woking", "Aldershot"))
    moved = at(4)
    ff.merge_bundle_fixtures("EC", _bundle(
        ("EC", moved, "19:45", "Aldershot", "Woking"),
        ("EC", at(5), "15:00", "Altrincham", "Gateshead"),
        ("E0", at(5), "15:00", "Arsenal", "Chelsea")))
    df = pd.read_csv(path)
    assert list(df.HomeTeam) == ["Aldershot", "Altrincham", "Woking"]
    first = pd.Timestamp(df.iloc[0].Date)
    assert first == pd.Timestamp(f"{moved:%Y-%m-%d} 19:45", tz="Europe/London")


def test_football_data_times_are_uk_clock_time(monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    summer = pd.Timestamp("2036-08-09")
    ff.merge_bundle_fixtures("SC1", _bundle(("SC1", summer, "15:00", "Ayr", "Arbroath")))
    df = pd.read_csv(tmp_path / "SC1" / "fixtures.csv")
    assert pd.Timestamp(df.iloc[0].Date) == pd.Timestamp("2036-08-09 14:00", tz="UTC")


def test_an_empty_bundle_leaves_the_schedule_alone(monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    path = _saved(tmp_path, "EC", (at(3), "Aldershot", "Woking"))
    before = path.read_text()
    assert ff.merge_bundle_fixtures("EC", _bundle(("E0", at(3), "15:00", "Arsenal", "Chelsea"))) is None
    assert path.read_text() == before


def test_the_full_refresh_covers_every_league(monkeypatch, tmp_path):
    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    monkeypatch.setattr(ff, "download_bundle", lambda: _bundle(("E0", at(1), "15:00", "Arsenal", "Chelsea")))
    asked = []
    for name in ("fetch_odds_api_fixtures", "fetch_new_league_fixtures", "fetch_fd_season_fixtures"):
        monkeypatch.setattr(ff, name, lambda code: asked.append(code))
    monkeypatch.setattr(ff, "merge_bundle_fixtures", lambda code, bundle: asked.append(code))
    ff.fetch_all_fixtures()
    from club.leagues import all_codes
    assert set(asked) == set(all_codes())
    # Only the two leagues The Odds API lacks are scheduled from the bundle.
    assert {c for c in ff.bundle_leagues() if c not in ff.ODDS_API_SPORTS} == {"EC", "SC1"}


def test_smaller_leagues_keep_their_bookmaker_prices(monkeypatch, tmp_path):
    """Austria's schedule comes from The Odds API, its prices from
    football-data's second bundle, which has dates but no kick-off times."""
    monkeypatch.setenv("ODDS_API_KEY", "k")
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


def test_nothing_asks_espn():
    """It has refused the server since 2 Dec 2026, and the owner has ruled out
    working round that from anywhere."""
    from pathlib import Path
    root = Path(__file__).resolve().parent.parent
    files = [p for d in ("api", "club", "nigeria", "scripts", "web/lib", "web/app",
                         "web/components", ".github") for p in (root / d).rglob("*")
             if p.suffix in {".py", ".ts", ".tsx", ".yml", ".yaml"}]
    assert len(files) > 100
    bad = [str(p.relative_to(root)) for p in files if re.search(r"espn(cdn)?\.com", p.read_text("utf-8"))]
    assert bad == []
