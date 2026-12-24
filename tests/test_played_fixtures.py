"""A match page outlives its kickoff: played matches are found by page slug,
with the final score and BankerAI's graded published picks, and nothing else."""
from datetime import datetime, timezone

import pandas as pd
import pytest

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


@pytest.fixture(autouse=True)
def _fresh_ledger_cache(monkeypatch):
    monkeypatch.setattr(pf, "_ledger_cache", None)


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
    # Never read live scores in a test.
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


# ---- national-team pages ----------------------------------------------------
def _intl_match(comp, day, home, away, hg, ag):
    return {"comp": comp, "date": datetime.fromisoformat(f"{day}T19:45:00+00:00"),
            "home": home, "away": away, "home_goals": hg, "away_goals": ag}


def _intl_feed(monkeypatch, rows, ready=True):
    from club import international
    comps = {c: {"name": n} for c, n in (("NATIONS", "UEFA Nations League"),
                                         ("AFCONQ", "AFCON Qualifying"),
                                         ("FRIENDLY", "International Friendly"))}
    monkeypatch.setattr(international, "INTL_COMPS", comps)
    monkeypatch.setattr(pf, "_international_snapshot", lambda: (ready, list(rows)))


def test_a_national_team_page_lists_its_recent_results_newest_first(monkeypatch):
    _intl_feed(monkeypatch, [
        _intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2),
        _intl_match("NATIONS", "2026-10-10", "Italy", "France", 0, 0),
        _intl_match("AFCONQ", "2026-11-14", "Malawi", "Egypt", 0, 3),
        _intl_match("NATIONS", "2026-05-01", "Italy", "Spain", 1, 1),   # outside 120 days
    ])
    out = pf.national_team_results("italy", now=NOW)
    assert out["ready"] is True and out["name"] == "Italy"
    assert [m["date"] for m in out["matches"]] == ["2026-11-15", "2026-10-10"]
    first = out["matches"][0]
    assert first["slug"] == "belgium-vs-italy"          # the match's own result page
    assert (first["home_goals"], first["away_goals"], first["league_name"]) == (1, 2, "UEFA Nations League")
    assert pf.national_team_results("arsenal", now=NOW)["name"] is None


def test_a_cold_results_cache_is_not_reported_as_no_team(monkeypatch):
    _intl_feed(monkeypatch, [], ready=False)
    out = pf.national_team_results("france", now=NOW)
    assert out == {"ready": False, "name": None, "matches": []}


def test_national_teams_lists_everyone_active_in_the_window(monkeypatch):
    _intl_feed(monkeypatch, [
        _intl_match("AFCONQ", "2026-11-14", "Malawi", "Egypt", 0, 3),
        _intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2),
        _intl_match("NATIONS", "2026-03-01", "Latvia", "Estonia", 1, 1),  # outside the window
    ])
    out = pf.national_teams(now=NOW)
    assert [t["slug"] for t in out["teams"]] == ["belgium", "egypt", "italy", "malawi"]


def test_national_teams_count_their_matches_in_the_window(monkeypatch):
    # The sitemap leaves out a team with too few results to make an indexable
    # page between windows, so the count covers the window only.
    _intl_feed(monkeypatch, [
        _intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2),
        _intl_match("NATIONS", "2026-10-10", "Italy", "Israel", 3, 0),
        _intl_match("NATIONS", "2026-03-01", "Italy", "Estonia", 1, 1),  # outside the window
    ])
    counts = {t["slug"]: t["matches"] for t in pf.national_teams(now=NOW)["teams"]}
    assert counts == {"belgium": 1, "israel": 1, "italy": 2}


def test_national_team_endpoints(api, monkeypatch):
    client, _, _ = api
    _intl_feed(monkeypatch, [_intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2)])
    monkeypatch.setattr(pf, "WINDOW_DAYS", 100_000)
    r = client.get("/teams/national/results", params={"slug": "italy"})
    assert r.status_code == 200 and r.json()["name"] == "Italy"
    assert client.get("/teams/national/results", params={"slug": "../etc"}).status_code == 400
    assert [t["slug"] for t in client.get("/teams/national").json()["teams"]] == ["belgium", "italy"]


# ---- club pages ---------------------------------------------------------------
def test_a_club_with_no_fixture_keeps_its_page_on_recent_results(api, monkeypatch):
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1),
                        ("2026-11-01", "Blackpool", "Sheffield Weds", 0, 0),
                        ("2026-11-14", "Sheffield Weds", "Luton", None, None),   # unplayed
                        ("2026-05-01", "Sheffield Weds", "Barnsley", 3, 3)])     # outside window
    _intl_feed(monkeypatch, [])
    out = pf.team_results("sheffield-wednesday", now=NOW)
    assert (out["kind"], out["name"], out["league_name"], out["ready"]) == (
        "club", "Sheffield Wednesday", "League One", True)
    assert [m["date"] for m in out["matches"]] == ["2026-11-10", "2026-11-01"]
    assert out["matches"][0]["slug"] == "sheffield-wednesday-vs-plymouth"
    # The feed-name slug finds the same club.
    assert pf.team_results("sheffield-weds", now=NOW)["name"] == "Sheffield Wednesday"
    assert pf.team_results("arsenal", now=NOW)["name"] is None


def test_national_teams_win_and_a_cold_cache_is_not_no_team(api, monkeypatch):
    _feed(monkeypatch, [("2026-11-10", "Italy", "Plymouth", 2, 1)])
    _intl_feed(monkeypatch, [_intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2)])
    assert pf.team_results("italy", now=NOW)["kind"] == "national"
    _intl_feed(monkeypatch, [], ready=False)
    assert pf.team_results("france", now=NOW)["ready"] is False
    # A club answers even while the internationals are still loading.
    assert pf.team_results("plymouth", now=NOW)["kind"] == "club"


def test_team_results_endpoint(api, monkeypatch):
    client, _, _ = api
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1)])
    _intl_feed(monkeypatch, [])
    monkeypatch.setattr(pf, "WINDOW_DAYS", 100_000)
    r = client.get("/teams/results", params={"slug": "plymouth"})
    assert r.status_code == 200 and r.json()["kind"] == "club"
    assert client.get("/teams/results", params={"slug": "../etc"}).status_code == 400


# ---- results list unreachable: the stored ledger stands in -------

def _refresh_with(monkeypatch, *, live, stored, cache=None):
    from club import international

    def fetch(**kw):
        if isinstance(live, Exception):
            raise live
        return live

    monkeypatch.setattr(international, "fetch_results", fetch)
    monkeypatch.setattr(pf, "_stored_internationals", lambda: stored)
    monkeypatch.setattr(pf, "_intl_cache", cache)
    monkeypatch.setattr(pf, "_intl_refreshing", True)
    pf._refresh_internationals()
    return pf._intl_cache


def test_a_refused_feed_serves_the_stored_ledger(monkeypatch):
    stored = [_intl_match("WCQ_CAF", "2026-11-14", "Mali", "Rwanda", 2, 0)]
    cache = _refresh_with(monkeypatch, live=RuntimeError("403"), stored=stored)
    assert cache is not None and cache[1] == stored
    assert pf._intl_refreshing is False
    # Retried within the hour, not after the full three-hour TTL.
    import time
    age_left = pf._INTL_TTL_SEC - (time.time() - cache[0])
    assert 0 < age_left <= pf._INTL_RETRY_SEC + 1


def test_a_live_copy_is_never_replaced_by_the_ledger(monkeypatch):
    live_copy = (123.0, [_intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2)])
    cache = _refresh_with(monkeypatch, live=RuntimeError("403"),
                          stored=[_intl_match("WCQ_CAF", "2026-11-14", "Mali", "Rwanda", 2, 0)],
                          cache=live_copy)
    assert cache == live_copy


def test_a_working_feed_wins_over_the_ledger(monkeypatch):
    live = [_intl_match("NATIONS", "2026-11-15", "Belgium", "Italy", 1, 2)]
    cache = _refresh_with(monkeypatch, live=live, stored=[])
    assert cache[1] == live


def test_the_committed_ledger_has_the_live_row_shape():
    """The stand-in only works if the ledger reads like a live fetch."""
    rows = pf._stored_internationals()
    assert rows, "club/data/international_results.json is empty"
    for key in ("comp", "date", "home", "away", "home_goals", "away_goals"):
        assert key in rows[-1]
    assert rows[-1]["date"].tzinfo is not None


# ---- the ledger stands in when no results file holds the match ----------------

def _graded(league, day, home, away, hg, ag, *, label="H", sel="Home win", correct=1, voided=0):
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
            "pick_prob, confidence, fair_odds, selection, actual_h, actual_a, correct, voided, created_at) "
            "VALUES (?, ?, ?, ?, ?, '', 0.6, 0.6, 1.67, ?, ?, ?, ?, ?, '2026-11-01T00:00:00')",
            (day, league, home, away, label, sel, hg, ag, correct, voided))


def test_a_uefa_match_with_graded_picks_keeps_its_result_page(api, monkeypatch):
    """Lille v Bayern, UCL, 25 Nov 2026: two graded picks, page redirected
    to /predictions/team/lille because no results file covers the UCL."""
    _feed(monkeypatch, [])
    _graded("UCL", "2026-11-11T20:00:00", "Lille", "Bayern Munich", 1, 3, sel="Bayern Munich to win")
    _graded("UCL", "2026-11-11T20:00:00", "Lille", "Bayern Munich", 1, 3,
            label="O25", sel="Over 2.5 goals", correct=1)
    m = pf.find_played("lille-vs-bayern-munich", now=NOW)
    assert (m["league"], m["league_name"], m["date"]) == ("UCL", "UEFA Champions League", "2026-11-11")
    assert (m["home_goals"], m["away_goals"]) == (1, 3)
    assert {p["result"] for p in m["published_picks"]} == {"won"}
    assert len(m["published_picks"]) == 2


def test_the_ledger_uses_the_display_slug_and_the_old_one(api, monkeypatch):
    _feed(monkeypatch, [])
    _graded("E2", "2026-11-10T15:00:00", "Sheffield Weds", "Plymouth", 0, 0, correct=0)
    assert pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW)["away_goals"] == 0
    assert pf.find_played("sheffield-weds-vs-plymouth", now=NOW) is not None
    assert pf.find_played("plymouth-vs-sheffield-wednesday", now=NOW) is None


def test_the_results_file_wins_over_the_ledger(api, monkeypatch):
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1)])
    _graded("E2", "2026-11-10T15:00:00", "Sheffield Weds", "Plymouth", 9, 9)
    m = pf.find_played("sheffield-wednesday-vs-plymouth", now=NOW)
    assert (m["home_goals"], m["away_goals"]) == (2, 1)


def test_the_ledger_never_invents_a_result(api, monkeypatch):
    _feed(monkeypatch, [])
    # Published but not yet graded: no score, so no result page.
    _graded("UCL", "2026-11-15T20:00:00", "Arsenal", "Real Madrid", None, None, correct=None)
    assert pf.find_played("arsenal-vs-real-madrid", now=NOW) is None
    # Graded, but outside the 120-day window.
    _graded("RUS", "2026-05-01T15:00:00", "Krylya Sovetov", "Dynamo Moscow", 1, 0)
    assert pf.find_played("krylya-sovetov-vs-dynamo-moscow", now=NOW) is None


def test_a_club_whose_two_feeds_name_it_differently_keeps_its_page(api, monkeypatch):
    # 9 Dec 2026: the fixtures said "Independiente Rivadavia", the results
    # feed "Ind. Rivadavia". Pages were addressed by the fixture name, so with
    # no fixture left /predictions/team/independiente-rivadavia found no
    # results and 404'd. The display name joins the two.
    from club.display_names import display_name
    _feed(monkeypatch, [("2026-11-03", "Ind. Rivadavia", "Banfield", 3, 1)])
    monkeypatch.setattr(pf, "display_name", display_name)
    for slug in ("independiente-rivadavia", "ind-rivadavia"):
        out = pf.club_team_results(slug, now=NOW)
        assert out["name"] == "Independiente Rivadavia"
        assert out["matches"][0]["slug"] == "independiente-rivadavia-vs-banfield"   # the preview's URL
    # The result page answers on the preview's URL and the old one.
    assert pf.find_played("independiente-rivadavia-vs-banfield", now=NOW)["home_goals"] == 3
    assert pf.find_played("ind-rivadavia-vs-banfield", now=NOW)["home_goals"] == 3


# ---- just after a deploy --------------------------------------------------------
def test_a_miss_is_not_an_answer_while_results_reload_after_a_deploy(api, monkeypatch):
    # 9 Dec 2026: a deploy put club/data back to the committed snapshot (the
    # Argentine file ended 8 Nov) for the ~3 minutes startup took to download
    # results again. Boca Juniors 2-0 Independiente Rivadavia (26 Nov) was
    # "not found" meanwhile, and the web turns "not found" into a cached 404.
    client, _, _ = api
    _feed(monkeypatch, [("2026-11-10", "Sheffield Weds", "Plymouth", 2, 1)])
    _intl_feed(monkeypatch, [])
    monkeypatch.setattr(pf, "WINDOW_DAYS", 100_000)
    pf.mark_results_refreshing()
    try:
        # A hit is still a hit.
        hit = client.get("/fixtures/played?slug=sheffield-wednesday-vs-plymouth")
        assert hit.status_code == 200 and hit.json()["found"] is True
        assert client.get("/teams/results", params={"slug": "plymouth"}).json()["ready"] is True
        # A miss says "not known yet", which the web never caches as a 404.
        miss = client.get("/fixtures/played?slug=arsenal-vs-chelsea")
        assert miss.status_code == 503 and miss.headers["retry-after"] == "120"
        assert client.get("/teams/results", params={"slug": "arsenal"}).json()["ready"] is False
        # A refresh that hangs cannot hold misses there for ever.
        monkeypatch.setattr(pf, "RESULTS_REFRESH_GRACE_SEC", 0)
        assert client.get("/fixtures/played?slug=arsenal-vs-chelsea").status_code == 200
    finally:
        pf.mark_results_current()
    # Once the reload has finished, a miss is a definite "no such match" again.
    assert client.get("/fixtures/played?slug=arsenal-vs-chelsea").json() == {"found": False, "match": None}
    assert client.get("/teams/results", params={"slug": "arsenal"}).json()["ready"] is True


def test_startup_marks_results_reloading_until_the_warm_thread_ends():
    import inspect
    from api import main
    startup = inspect.getsource(main._startup)
    # Marked before the warm thread starts, so no request lands in between.
    assert startup.index("mark_results_refreshing()") < startup.index('warm_pick_caches("startup"')
    warm = inspect.getsource(main.warm_pick_caches)
    # Cleared in the thread's outermost finally: every exit path, failures too.
    assert "mark_results_current()" in warm.split("finally:")[-1]


def test_team_slugs_are_worked_out_once():
    pf.slugify_team.cache_clear()
    pf.slugify_team("Sheffield Weds")
    pf.slugify_team("Sheffield Weds")
    assert pf.slugify_team.cache_info().hits == 1
