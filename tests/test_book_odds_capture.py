"""Bookmaker prices must reach the pick record, and stay there.

Every settled pick in the record had book_odds = NULL, so ROI could not be
measured at all and the Track Record had to say so. Two causes:

1. European leagues take their schedule from a feed that carries no prices,
   and the football-data bundle — which does — was skipped for any league
   that feed covers. Prices were downloaded on every refresh and discarded.
2. record_pick overwrote book_odds on every re-publish, so a refresh after
   football-data dropped a fixture would have erased a captured price.
"""
import re
from pathlib import Path

import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------- attaching
@pytest.fixture
def league(tmp_path, monkeypatch):
    import club.fetch_fixtures as ff

    monkeypatch.setattr(ff, "league_data_dir", lambda code, root: tmp_path / code)
    d = tmp_path / "E0"
    d.mkdir()
    pd.DataFrame([
        # feed shape: full UTC timestamp, model team names, no prices.
        {"Date": "2026-10-31T15:00:00+00:00", "HomeTeam": "Arsenal",
         "AwayTeam": "Chelsea", "Predictable": True},
        {"Date": "2026-11-01T16:30:00+00:00", "HomeTeam": "Liverpool",
         "AwayTeam": "Everton", "Predictable": True},
        {"Date": "2026-11-08T15:00:00+00:00", "HomeTeam": "Spurs",
         "AwayTeam": "Fulham", "Predictable": True},
    ]).to_csv(d / "fixtures.csv", index=False)
    return ff, d / "fixtures.csv"


def _bundle():
    # football-data shape: UK calendar date, Div code, decimal prices.
    return pd.DataFrame([
        {"Div": "E0", "Date": "31/10/2026", "HomeTeam": "Arsenal", "AwayTeam": "Chelsea",
         "B365H": 1.80, "B365D": 3.70, "B365A": 4.50, "B365>2.5": 1.85, "B365<2.5": 1.95,
         "AvgH": 1.78, "AvgD": 3.65, "AvgA": 4.40},
        # Same pairing, wrong week: must NOT price the 8 November fixture.
        {"Div": "E0", "Date": "15/11/2026", "HomeTeam": "Spurs", "AwayTeam": "Fulham",
         "B365H": 2.10, "B365D": 3.40, "B365A": 3.50},
        # Another division: must be ignored for E0.
        {"Div": "SP1", "Date": "01/11/2026", "HomeTeam": "Liverpool", "AwayTeam": "Everton",
         "B365H": 1.50, "B365D": 4.20, "B365A": 6.50},
    ])


def test_prices_attach_to_the_matching_fixture(league):
    ff, path = league
    assert ff.attach_bundle_odds("E0", _bundle()) == 1
    fx = pd.read_csv(path).set_index("HomeTeam")
    assert fx.loc["Arsenal", "B365H"] == 1.80
    assert fx.loc["Arsenal", "B365>2.5"] == 1.85
    assert fx.loc["Arsenal", "AvgH"] == 1.78


def test_a_different_week_or_division_is_not_used(league):
    ff, path = league
    ff.attach_bundle_odds("E0", _bundle())
    fx = pd.read_csv(path).set_index("HomeTeam")
    assert pd.isna(fx.loc["Spurs", "B365H"]), "priced from a fixture a week away"
    assert pd.isna(fx.loc["Liverpool", "B365H"]), "priced from another division"


def test_no_bundle_leaves_fixtures_untouched(league):
    ff, path = league
    before = path.read_text()
    assert ff.attach_bundle_odds("E0", None) == 0
    assert path.read_text() == before


def test_attached_prices_reach_the_value_maths(league):
    """The point of the exercise: a fixture row with prices must come out
    of _book_table with a market, so edge, EV and book_odds get recorded."""
    ff, path = league
    ff.attach_bundle_odds("E0", _bundle())
    from club.multi_market_picks import _book_table, _value_fields

    row = pd.read_csv(path).set_index("HomeTeam").loc["Arsenal"].to_dict()
    table = _book_table(row)
    assert table["H"][0] == 1.80 and "O2.5" in table
    vf = _value_fields(0.60, table["H"])
    assert vf["has_market"] is True and vf["book_odds"] == 1.80


def test_prices_attach_after_the_schedule_is_written():
    """Before it, the next schedule write would replace the priced file."""
    src = (ROOT / "club" / "fetch_fixtures.py").read_text(encoding="utf-8")
    fn = src[src.index("def fetch_all_fixtures"):]
    fn = "\n".join(l.split("#", 1)[0] for l in fn.splitlines())
    assert "attach_bundle_odds(code, bundle)" in fn
    assert max(fn.index("fetch_odds_api_fixtures(code)"), fn.index("merge_bundle_fixtures(code, bundle)")) < fn.index("attach_bundle_odds(code, bundle)")


# ---------------------------------------------------------------- keeping
@pytest.fixture
def db(tmp_path, monkeypatch):
    import nigeria.db as db
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "picks.db")
    return db


def _record(db, **over):
    kw = dict(match_date="2026-10-31", league="E0", home="Arsenal", away="Chelsea",
              pick_label="Home", pick_team="Arsenal", pick_prob=0.6, confidence=0.6,
              fair_odds=1.67, market="1X2", selection="Arsenal")
    kw.update(over)
    db.record_pick(**kw)


def _price(db):
    with db.get_conn() as c:
        r = c.execute("SELECT book_odds, edge_vs_book FROM picks_history").fetchall()
    assert len(r) == 1, "re-publishing created a second row"
    return r[0][0], r[0][1]


def test_a_captured_price_survives_an_unpriced_republish(db):
    _record(db, book_odds=1.80, edge_vs_book=0.04)
    _record(db, book_odds=None, edge_vs_book=None)
    assert _price(db) == (1.80, 0.04)


def test_a_newer_price_replaces_an_older_one(db):
    _record(db, book_odds=1.80, edge_vs_book=0.04)
    _record(db, book_odds=1.72, edge_vs_book=0.06)
    assert _price(db) == (1.72, 0.06)


def test_a_price_arriving_late_is_filled_in(db):
    """Published before football-data posted prices; priced on a later run."""
    _record(db, book_odds=None)
    _record(db, book_odds=1.80, edge_vs_book=0.04)
    assert _price(db) == (1.80, 0.04)
