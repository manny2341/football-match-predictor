import pandas as pd

from club.standings import standings_from_matches


def _matches(rows):
    return pd.DataFrame(rows, columns=[
        "Date", "season", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR",
    ])


def test_standings_points_goal_difference_and_form():
    table = standings_from_matches(_matches([
        ("2026-08-01", "2026-2027", "Alpha", "Beta", 2, 0, "H"),
        ("2026-08-02", "2026-2027", "Gamma", "Alpha", 1, 1, "D"),
        ("2026-08-03", "2026-2027", "Beta", "Gamma", 3, 1, "H"),
    ]))
    assert [row["team"] for row in table] == ["Alpha", "Beta", "Gamma"]
    alpha = table[0]
    assert alpha == {
        "team": "Alpha", "played": 2, "won": 1, "drawn": 1, "lost": 0,
        "goals_for": 3, "goals_against": 1, "goal_difference": 2,
        "points": 4, "form": ["W", "D"], "position": 1,
    }


def test_standings_ignores_ungraded_rows():
    table = standings_from_matches(_matches([
        ("2026-08-01", "2026-2027", "Alpha", "Beta", 1, 0, "H"),
        ("2026-08-08", "2026-2027", "Alpha", "Gamma", None, None, None),
    ]))
    assert len(table) == 2
    assert table[0]["played"] == 1


# --- Live-results overlay (football-data publishes days late) ---------------
from datetime import date

from club.leagues import league_data_dir
from club.standings import LIVE_GAP_MAX_DAYS, build_standings


def _stored(tmp_path, rows):
    d = league_data_dir("E0", tmp_path)
    d.mkdir(parents=True, exist_ok=True)
    df = _matches(rows)
    df["Date"] = pd.to_datetime(df["Date"])
    df.to_parquet(d / "processed.parquet")
    return tmp_path


def _live(rows):
    df = pd.DataFrame(rows, columns=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR"])
    df["Date"] = pd.to_datetime(df["Date"])
    return lambda _league: df


STORED = [
    ("2026-10-31", "2026-2027", "Alpha", "Beta", 1, 0, "H"),
    ("2026-11-01", "2026-2027", "Gamma", "Delta", 0, 0, "D"),
]


def test_live_results_fill_only_the_days_after_the_stored_feed(tmp_path):
    root = _stored(tmp_path, STORED)
    live = _live([
        ("2026-10-31", "Alpha", "Beta", 5, 0, "H"),      # already stored: ignored
        ("2026-11-07", "Beta", "Gamma", 2, 1, "H"),      # new: added
        ("2026-11-08", "Delta", "Mystery FC", 3, 0, "H"),  # unknown team: dropped
        ("2026-11-20", "Alpha", "Delta", 1, 0, "H"),     # after as_of: dropped
    ])
    r = build_standings("E0", club_root=root, as_of=date(2026, 11, 9), live_results=live)
    assert r["results_through"] == "2026-11-01"
    assert r["updated"] == "2026-11-07" and r["live_results"] == 1
    by = {t["team"]: t for t in r["table"]}
    assert by["Alpha"]["goals_for"] == 1          # stored score kept, not the feed's 5-0
    assert by["Beta"]["played"] == 2 and by["Beta"]["points"] == 3
    assert "Mystery FC" not in by
    assert "most recent from live scores" in r["note"]


def test_no_live_results_across_a_season_boundary(tmp_path):
    root = _stored(tmp_path, STORED)
    live = _live([("2027-01-20", "Beta", "Gamma", 2, 1, "H")])
    later = date(2026, 11, 1).toordinal() + LIVE_GAP_MAX_DAYS + 30
    r = build_standings("E0", club_root=root, as_of=date.fromordinal(later), live_results=live)
    assert r["live_results"] == 0 and r["updated"] == "2026-11-01"


def test_a_failing_live_feed_leaves_the_stored_table(tmp_path):
    root = _stored(tmp_path, STORED)
    def boom(_league):
        raise RuntimeError("feed down")
    r = build_standings("E0", club_root=root, as_of=date(2026, 11, 9), live_results=boom)
    assert r["live_results"] == 0 and r["updated"] == "2026-11-01"
    assert "live scores" not in r["note"]
