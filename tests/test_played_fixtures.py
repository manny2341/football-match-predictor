"""A match page outlives its kickoff: played matches are found by page slug,
with the final score and BankerAI's graded published picks, and nothing else."""
from datetime import datetime, timezone

import pandas as pd

import nigeria.db as db
import nigeria.played_fixtures as pf

NOW = datetime(2026, 11, 16, 12, tzinfo=timezone.utc)

# Expected values produced by web/lib/fixtureSlug.ts slugifyTeam on 16 Nov
# 2026. The two must agree, or a played page is looked up under a slug the
# website never builds.
TS_SLUGS = {
    "Bodø/Glimt": "bod-glimt", "Atlético Madrid": "atletico-madrid",
    "St. Mirren": "st-mirren", "Nott'm Forest": "nottm-forest",
    "Côte d’Ivoire": "cote-divoire", "1. FC Köln": "1-fc-koln",
    "Brighton & Hove Albion": "brighton-hove-albion", "İstanbul Başakşehir": "istanbul-basaksehir",
    "São Paulo": "sao-paulo", "Ñublense": "nublense", "  Leading Space": "leading-space",
}


def test_slug_matches_the_website():
    for name, slug in TS_SLUGS.items():
        assert pf.slugify_team(name) == slug, name


def _feed(monkeypatch, rows, intl=()):
    frame = pd.DataFrame(rows, columns=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"])
    frame["Date"] = pd.to_datetime(frame["Date"])
    monkeypatch.setattr(pf, "LEAGUES", {"E2": {"name": "League One"}})
    monkeypatch.setattr(pf, "latest_csv_for_league", lambda code: "E2.csv")
    monkeypatch.setattr(pf, "load_results_frame", lambda path: frame)
    monkeypatch.setattr(pf, "_internationals", lambda: list(intl))
    monkeypatch.setattr(pf, "display_name",
                        lambda t: {"Sheffield Weds": "Sheffield Wednesday"}.get(t, t))
    # Never reach ESPN from a test.
    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "0")


def test_played_domestic_match_is_found_by_its_display_slug(api, monkeypatch):
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1),
                        ("2026-11-10", "Luton", "Cambridge", None, None)])   # unplayed row
    m = pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW)
    assert (m["home_goals"], m["away_goals"], m["league_name"]) == (2, 1, "League One")
    # The pre-display-name URL still finds it.
    assert pf.find_played("sheffield-weds-vs-plymouth", now=NOW)["home"] == "Sheffield Weds"
    # A row without a score is not a played match.
    assert pf.find_played("luton-vs-cambridge", now=NOW) is None
    # Reversed pairing is a different fixture.
    assert pf.find_played("plymouth-vs-sheffield-wednesday", now=NOW) is None


def test_old_matches_fall_outside_the_window(api, monkeypatch):
    _feed(monkeypatch, [("2026-05-01", "Sheffield Weds", "Plymouth", 0, 0)])
    assert pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW) is None


def test_internationals_come_from_the_background_cache(api, monkeypatch):
    _feed(monkeypatch, [], intl=[{
        "comp": "NATIONS", "date": datetime(2026, 11, 13, 19, 45, tzinfo=timezone.utc),
        "home": "Scotland", "away": "North Macedonia", "home_goals": 2, "away_goals": 1,
    }])
    m = pf.find_played("scotland-vs-north-macedonia", now=NOW)
    assert (m["league"], m["date"], m["home_goals"]) == ("NATIONS", "2026-11-13", 2)


def test_only_ledger_picks_are_shown_and_graded(api, monkeypatch):
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1)])
    with db.get_conn() as c:
        for label, sel, correct, voided in (("H", "Sheffield Wednesday to win", 1, 0),
                                            ("O25", "Over 2.5 goals", 0, 0),
                                            ("BTTS", "Both teams to score", None, 1)):
            c.execute(
                "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
                "pick_prob, confidence, fair_odds, selection, correct, voided, created_at) "
                "VALUES ('2026-11-10T15:00:00', 'E2', 'Sheffield Weds', 'Plymouth', ?, '', 0.6, 0.6, "
                "1.67, ?, ?, ?, '2026-11-09T00:00:00')", (label, sel, correct, voided))
    m = pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW)
    results = {p["selection"]: p["result"] for p in m["published_picks"]}
    assert results == {"Sheffield Wednesday to win": "won", "Over 2.5 goals": "lost",
                       "Both teams to score": "void"}


def test_endpoint(api, monkeypatch):
    client, _m, _sign_in = api
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1)])
    assert client.get("/fixtures/played?slug=not-a-fixture").status_code == 400
    found = client.get("/fixtures/played?slug=sheffield-wednesday-vs-plymouth").json()
    assert found["found"] is True and found["match"]["home_goals"] == 2
    missing = client.get("/fixtures/played?slug=arsenal-vs-chelsea").json()
    assert missing == {"found": False, "match": None}


def test_live_overlay_finds_a_match_the_csv_has_not_caught_up_with(api, monkeypatch):
    # The stored CSV knows both teams but not the weekend's result.
    _feed(monkeypatch, [("2026-11-01", "Sheffield Weds", "Blackpool", 1, 1),
                        ("2026-10-20", "Plymouth", "Luton", 0, 2)])
    import nigeria.h2h as h2h
    live = pd.DataFrame([{"Date": pd.Timestamp("2026-11-14T15:00:00Z"), "HomeTeam": "Sheffield Weds",
                          "AwayTeam": "Plymouth", "FTHG": 3, "FTAG": 0, "FTR": "H"}])
    calls = []
    monkeypatch.setattr(h2h, "recent_live_results", lambda code: calls.append(code) or live)
    m = pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW)
    assert (m["date"], m["home_goals"], m["away_goals"]) == ("2026-11-14", 3, 0)
    # A slug whose teams are not in the league never triggers a live fetch.
    calls.clear()
    assert pf.find_played("arsenal-vs-chelsea", now=NOW) is None
    assert calls == []
