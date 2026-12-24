"""National-team fixtures and results without ESPN.

Fixtures: The Odds API where it lists the competition, plus a hand-kept list.
Results: the public-domain martj42/international_results list, added to the
stored ledger without disturbing what is already there."""
import csv
import io
import json
from datetime import datetime, timedelta, timezone

import pytest

from club import international as intl

NOW = datetime.now(timezone.utc)
FIELDS = ["date", "home_team", "away_team", "home_score", "away_score",
          "tournament", "city", "country", "neutral"]


class _Resp:
    def __init__(self, *, content=b"", payload=None, status=200):
        self.content, self._payload, self.status_code = content, payload, status

    def raise_for_status(self):
        if self.status_code >= 400:
            raise intl.requests.HTTPError(str(self.status_code))

    def json(self):
        return self._payload


def day(n):
    return (NOW + timedelta(days=n)).date().isoformat()


# ---- fixtures ---------------------------------------------------------------

@pytest.fixture
def feed(monkeypatch, tmp_path):
    """feed(saved={code: [...]}, events={sport: [...] or an int status})"""
    def set_up(saved=None, events=None, key="k"):
        path = tmp_path / "fixtures.json"
        path.write_text(json.dumps({"competitions": {
            c: {"matches": m} for c, m in (saved or {}).items()}}))
        monkeypatch.setattr(intl, "FIXTURES_PATH", path)
        monkeypatch.setenv("ODDS_API_KEY", key) if key else monkeypatch.delenv("ODDS_API_KEY", raising=False)

        def get(url, **kw):
            hit = next((v for s, v in (events or {}).items() if f"/{s}/" in url), [])
            return _Resp(status=hit) if isinstance(hit, int) else _Resp(payload=hit)

        monkeypatch.setattr(intl.requests, "get", get)
    return set_up


def _event(home, away, when):
    return {"id": "x", "home_team": home, "away_team": away, "commence_time": when}


def test_both_sources_are_combined(feed):
    kick = (NOW + timedelta(days=10)).strftime("%Y-%m-%dT19:45:00Z")
    feed(saved={"AFCONQ": [{"date": day(5), "home": "Nigeria", "away": "Guinea-Bissau"}]},
         events={"soccer_uefa_nations_league": [_event("Bosnia & Herzegovina", "Denmark", kick)]})
    fx = intl.fetch_international_fixtures(21)
    assert [(f["code"], f["home"], f["date_only"]) for f in fx] == [
        ("AFCONQ", "Nigeria", True), ("NATIONS", "Bosnia-Herzegovina", False)]


def test_a_failed_call_is_not_an_empty_schedule(feed):
    feed(events={"soccer_uefa_nations_league": 500})
    with pytest.raises(intl.InternationalFeedError) as e:
        intl.fetch_international_fixtures(21)
    assert "apiKey" not in str(e.value)


def test_the_announced_kick_off_replaces_the_saved_day(feed):
    kick = (NOW + timedelta(days=6)).strftime("%Y-%m-%dT19:00:00Z")
    feed(saved={"AFCON": [{"date": day(5), "home": "Nigeria", "away": "Egypt"}]},
         events={"soccer_africa_cup_of_nations": [_event("Nigeria", "Egypt", kick)]})
    fx = intl.fetch_international_fixtures(21)
    assert len(fx) == 1 and fx[0]["date_only"] is False


def test_a_match_without_a_time_is_listed_all_day_and_unrated_sides_are_not(feed):
    feed(saved={"AFCONQ": [
        {"date": day(0), "home": "Nigeria", "away": "Tanzania"},
        {"date": day(-1), "home": "Ghana", "away": "Gambia"},
        {"date": day(3), "home": "Nowhere", "away": "Kenya"},
        {"date": day(30), "home": "Mali", "away": "Liberia"}]}, key=None)
    assert [f["home"] for f in intl.fetch_international_fixtures(21)] == ["Nigeria"]


def test_the_api_sends_a_bare_date_when_no_time_is_announced(feed, api):
    import api.main as m
    client = api[0]
    feed(saved={"AFCONQ": [{"date": day(5), "home": "Nigeria", "away": "Guinea-Bissau"}]}, key=None)
    m._international_fixtures_by_code(force=True)
    try:
        r = client.get("/fixtures?league=AFCONQ").json()
        assert [f["date"] for f in r["fixtures"]] == [day(5)]
    finally:
        m._INTL_FIXTURES_CACHE = None


def test_the_saved_list_is_well_formed():
    raw = json.loads(intl.FIXTURES_PATH.read_text(encoding="utf-8"))
    ledger = {n for m in intl.load_results_snapshot() for n in (m["home"], m["away"])}
    for code, comp in raw["competitions"].items():
        assert code in intl.PUBLISHABLE and comp["source"]
        busy = set()
        for m in comp["matches"]:
            for side in (m["home"], m["away"]):
                assert intl.canonical_nation(side) in ledger, side
                assert (m["date"][:10], side) not in busy, f"{side} twice on {m['date']}"
                busy.add((m["date"][:10], side))


# ---- results ----------------------------------------------------------------

def _row(n, home, away, hs, as_, tournament, neutral="FALSE"):
    return dict(zip(FIELDS, [day(n), home, away, hs, as_, tournament, "", "", neutral]))


@pytest.fixture
def ledger(monkeypatch, tmp_path):
    base = [{"id": "e1", "comp": "AFCONQ", "date": NOW - timedelta(days=10), "home": "Nigeria",
             "away": "Tanzania", "home_goals": 2, "away_goals": 0, "neutral_site": False, "completed": True}]
    base += [{**base[0], "id": f"old{i}", "home": h, "away": "Basque Country", "date": NOW - timedelta(days=500 + i)}
             for i, h in enumerate(("Kenya", "Japan", "Kyrgyz Republic"))]
    conf = {"Nigeria": "CAF", "Tanzania": "CAF", "Kenya": "CAF", "Japan": "AFC", "Kyrgyz Republic": "AFC"}
    monkeypatch.setattr(intl, "RESULTS_PATH", tmp_path / "ledger.json")
    monkeypatch.setattr(intl, "load_results_snapshot", lambda *a, **k: [dict(m) for m in base])
    monkeypatch.setattr(intl, "infer_confederations", lambda m: conf)

    def rows(*items):
        out = io.StringIO()
        w = csv.DictWriter(out, FIELDS)
        w.writeheader()
        w.writerows(items)
        monkeypatch.setattr(intl.requests, "get", lambda *a, **k: _Resp(content=out.getvalue().encode()))
    return rows


def test_only_missing_results_are_added(ledger):
    ledger(_row(-9, "Nigeria", "Tanzania", 2, 0, "African Cup of Nations qualification"),   # a day out: held
           _row(-3, "Kenya", "Nigeria", 1, 1, "African Cup of Nations qualification"),
           _row(-3, "Japan", "Kyrgyzstan", 4, 0, "FIFA World Cup qualification"),
           _row(-2, "Japan", "Kenya", 1, 0, "FIFA World Cup qualification"),                 # play-off
           _row(-2, "Kenya", "Tanzania", "NA", "NA", "Friendly"),                             # not played
           _row(-400, "Kenya", "Tanzania", 3, 0, "Friendly"),                                 # too old
           _row(-2, "Kenya", "Tanzania", 3, 0, "COSAFA Cup"),                                 # not rated
           _row(-2, "Basque Country", "Kenya", 1, 0, "Friendly"))                             # not a national team
    got = [(m["comp"], m["home"], m["away"], m["home_goals"]) for m in intl.fetch_results()
           if m["date"] > NOW - timedelta(days=400)]
    assert got == [("AFCONQ", "Nigeria", "Tanzania", 2), ("AFCONQ", "Kenya", "Nigeria", 1),
                   ("WCQ_AFC", "Japan", "Kyrgyz Republic", 4)]


def test_an_unreadable_list_raises(monkeypatch):
    monkeypatch.setattr(intl.requests, "get", lambda *a, **k: _Resp(content=b"<html>busy</html>"))
    with pytest.raises(intl.InternationalFeedError):
        intl.fetch_results()


def test_national_team_picks_settle_from_the_results(ledger, api):
    """They have no football-data file: unsettled they are voided after ten days."""
    from nigeria import refresh
    from nigeria.db import get_conn
    from nigeria.refresh import ensure_schema
    ledger(_row(-3, "Kenya", "Nigeria", 1, 2, "African Cup of Nations qualification"))
    ensure_schema()
    with get_conn() as c:
        for lg, h, a, label in (("AFCONQ", "Kenya", "Nigeria", "A"), ("NATIONS", "Kenya", "Nigeria", "A")):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
                "pick_prob, confidence, fair_odds, selection, created_at) VALUES "
                "(?, ?, ?, ?, ?, '', 0.6, 0.6, 1.67, 'Away win', '2026-12-01T00:00:00')",
                (day(-3), lg, h, a, label))
        c.commit()
    assert refresh.backfill_internationals() == 1
    with get_conn() as c:
        got = c.execute("SELECT league, correct FROM picks_history WHERE home='Kenya'").fetchall()
    assert {(r[0], r[1]) for r in got} == {("AFCONQ", 1), ("NATIONS", None)}
