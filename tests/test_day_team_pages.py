"""Day pages (/predictions/today, /tomorrow, /weekend) and team pages
(/predictions/team/<team>): what they may show and how they read it.

13 Nov 2026: "football predictions today" and "arsenal prediction" had no
page on the site. These pages list fixtures with the same public 1X2 chances
the match pages show (owner-approved 9 Nov 2026), and nothing else. Their
chances come from one call per league, because a weekend page priced fixture
by fixture made ~70 requests at once against a 120/minute limit.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
LIB = WEB / "lib" / "fixtureLists.ts"
LIST = WEB / "components" / "predictions" / "FixtureChanceList.tsx"
DAY = WEB / "components" / "predictions" / "DayPredictions.tsx"
TEAM = WEB / "app" / "predictions" / "team" / "[team]" / "page.tsx"


def _fake_model(m, monkeypatch, calls, unpriceable=()):
    def fake_predict(home, away, league=None, use_draw_boost=False, book_odds=None):
        calls.append((league, home, away))
        if home in unpriceable or away in unpriceable:
            raise KeyError(f"{home} not rated")
        return {"p_home": 0.5, "p_draw": 0.3, "p_away": 0.2, "provisional_teams": [],
                "lambda_home": 1.5, "lambda_away": 1.0, "top_scores": [], "most_likely_score": (1, 0)}
    monkeypatch.setattr(m, "predict_match", fake_predict)


def test_league_chances_lists_priceable_fixtures_and_nothing_else(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls, unpriceable={"Hull"})
    monkeypatch.setattr(m, "_scheduled_fixture_rows", lambda code, days: [
        {"HomeTeam": "Arsenal", "AwayTeam": "Chelsea", "Predictable": True},
        {"HomeTeam": "Leeds", "AwayTeam": "Burnley", "Predictable": False},
        {"HomeTeam": "Hull", "AwayTeam": "Fulham", "Predictable": True},
    ])
    body = client.get("/fixtures/chances/league", params={"league": "E0"}).json()
    assert [(f["home"], f["away"]) for f in body["fixtures"]] == [("Arsenal", "Chelsea")]
    # 1X2 only, exactly as /fixtures/chances: no paid market reaches a public page.
    assert set(body["fixtures"][0]) == {"league", "home", "away", "p_home", "p_draw", "p_away", "provisional_teams"}
    assert ("E0", "Leeds", "Burnley") not in calls, "a non-predictable fixture is never priced"


def test_league_chances_share_the_single_fixture_cache(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    monkeypatch.setattr(m, "_scheduled_fixture_rows",
                        lambda code, days: [{"HomeTeam": "Arsenal", "AwayTeam": "Chelsea", "Predictable": True}])
    monkeypatch.setattr(m, "_scheduled_fixture_row",
                        lambda code, home, away: {"HomeTeam": home, "AwayTeam": away, "Predictable": True})
    client.get("/fixtures/chances/league", params={"league": "E0"})
    single = client.get("/fixtures/chances", params={"league": "E0", "home": "Arsenal", "away": "Chelsea"}).json()
    assert single["p_home"] == 0.5
    assert len(calls) == 1, "the match page reuses what the day page priced"


def _wait_for_worker(m):
    import time
    for _ in range(600):
        if not m._CHANCES_WORKING:
            return
        time.sleep(0.01)
    raise AssertionError("the background pricing never finished")


def test_an_expired_league_is_answered_at_once_and_repriced_behind(api, monkeypatch):
    """A reader never waits for a league that has been priced before."""
    import time
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    monkeypatch.setattr(m, "_scheduled_fixture_rows",
                        lambda code, days: [{"HomeTeam": "Arsenal", "AwayTeam": "Chelsea", "Predictable": True}])
    queued = []
    monkeypatch.setattr(m, "queue_chances", lambda codes=None: queued.append(codes))
    old = {"league": "E0", "home": "Arsenal", "away": "Chelsea",
           "p_home": 0.4, "p_draw": 0.3, "p_away": 0.3, "provisional_teams": []}
    key = ("E0", "Arsenal", "Chelsea")
    m._CHANCES_CACHE[key] = (time.time() - 2 * m._CHANCES_TTL_SECONDS, old)
    body = client.get("/fixtures/chances/league", params={"league": "E0"}).json()
    assert body["fixtures"] == [old]
    assert calls == [] and queued == [["E0"]]
    # A day old is too old to show: that one is priced before answering.
    m._CHANCES_CACHE[key] = (time.time() - m._CHANCES_MAX_STALE_SECONDS - 1, old)
    body = client.get("/fixtures/chances/league", params={"league": "E0"}).json()
    assert body["fixtures"][0]["p_home"] == 0.5 and calls == [key]


def test_the_background_worker_reprices_fresh_entries_after_a_data_refresh(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls, unpriceable={"Hull"})
    monkeypatch.setattr(m, "_scheduled_fixture_rows", lambda code, days: [
        {"HomeTeam": "Hull", "AwayTeam": "Fulham", "Predictable": True},
        {"HomeTeam": "Leeds", "AwayTeam": "Burnley", "Predictable": False},
        {"HomeTeam": "Arsenal", "AwayTeam": "Chelsea", "Predictable": True},
    ])
    for _ in range(2):
        m.queue_chances(["E0"])
        _wait_for_worker(m)
    assert calls.count(("E0", "Arsenal", "Chelsea")) == 2, "new match data must replace an hour-fresh price"
    assert ("E0", "Leeds", "Burnley") not in calls
    # Readers now cost the model nothing, the unpriceable match included.
    before = len(calls)
    body = client.get("/fixtures/chances/league", params={"league": "E0"}).json()
    assert [f["home"] for f in body["fixtures"]] == ["Arsenal"]
    assert len(calls) == before


def test_a_reader_goes_ahead_of_the_background_worker(api, monkeypatch):
    """After a restart the worker has every league to price. Somebody opening
    a page meanwhile must not wait for all of it."""
    import time
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    fake = m.predict_match

    def slow(*a, **k):
        time.sleep(0.02)
        return fake(*a, **k)
    monkeypatch.setattr(m, "predict_match", slow)
    monkeypatch.setattr(m, "_scheduled_fixture_rows", lambda code, days: [
        {"HomeTeam": f"{code} {i}", "AwayTeam": "Away", "Predictable": True}
        for i in range(2 if code == "T1" else 40)])
    m.queue_chances(["E0", "SP1", "I1"])            # 120 fixtures, 2.4 s of work
    time.sleep(0.1)
    started = time.monotonic()
    body = client.get("/fixtures/chances/league", params={"league": "T1"}).json()
    took = time.monotonic() - started
    assert len(body["fixtures"]) == 2
    assert m._CHANCES_WORKING, "the worker should still have been busy"
    assert took < 0.6, f"the reader waited {took:.2f}s"
    assert m._CHANCES_READERS == 0
    m._CHANCES_QUEUE.clear()
    _wait_for_worker(m)


def test_one_broken_league_does_not_stop_the_rest(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)

    def rows(code, days):
        if code == "E0":
            raise OSError("unreadable")
        return [{"HomeTeam": "Getafe", "AwayTeam": "Betis", "Predictable": True}]
    monkeypatch.setattr(m, "_scheduled_fixture_rows", rows)
    m.queue_chances(["E0", "SP1"])
    _wait_for_worker(m)
    assert calls == [("SP1", "Getafe", "Betis")]


def test_league_chances_refuse_non_domestic_and_clamp_the_window(api, monkeypatch):
    client, m, _ = api
    seen = []
    monkeypatch.setattr(m, "_scheduled_fixture_rows", lambda code, days: seen.append(days) or [])
    # National-team and UEFA chances stay unpublished while that model is checked.
    for code in ("NATIONS", "UCL", "AFCONQ"):
        assert client.get("/fixtures/chances/league", params={"league": code}).status_code == 404
    client.get("/fixtures/chances/league", params={"league": "E0", "days": 365})
    assert seen == [m._LEAGUE_CHANCES_MAX_DAYS]


def test_pages_exist_and_are_in_the_sitemap():
    for kind in ("today", "tomorrow", "weekend"):
        page = (WEB / "app" / "predictions" / kind / "page.tsx").read_text(encoding="utf-8")
        assert f'DayPredictions({{ kind: "{kind}" }})' in page
    assert TEAM.exists()
    sitemap = (WEB / "app" / "sitemap.ts").read_text(encoding="utf-8")
    for path in ("/predictions/today", "/predictions/tomorrow", "/predictions/weekend", "/predictions/team/"):
        assert path in sitemap, path
    # Linked from every page, not only reachable through the sitemap.
    assert 'href="/predictions/today"' in (WEB / "components" / "Footer.tsx").read_text(encoding="utf-8")
    match_page = (WEB / "app" / "predictions" / "[slug]" / "page.tsx").read_text(encoding="utf-8")
    assert "/predictions/team/${slugifyTeam(team)}" in match_page


def test_lists_show_chances_and_nothing_tier_gated():
    src = "".join(p.read_text(encoding="utf-8") for p in (LIB, LIST, DAY, TEAM))
    for field in ("pick_prob", "pick_label", "confidence", "fair_odds", "serverPublicPicks", "/picks"):
        assert field not in src, field
    lib = LIB.read_text(encoding="utf-8")
    # National-team and UEFA games are decided before any chances lookup.
    assert lib.index('if (f.elo_only) note = "national-or-uefa"') < lib.index("index.get(chanceKey(")
    # One read per league, not one per fixture.
    assert "serverLeagueChances" in lib and "serverFixtureChances" not in lib
    for page in (DAY, TEAM):
        assert "not published picks" in " ".join(page.read_text(encoding="utf-8").split())


def test_homepage_links_every_day_page_with_counts():
    """13 Nov 2026: the owner found "predictions today" too hidden. The board
    lists only priced league games, so it showed one match (Leganes v Burgos)
    while 23 were on, and only the footer linked the day pages."""
    home = (WEB / "app" / "HomeClient.tsx").read_text(encoding="utf-8")
    board = (WEB / "components" / "home" / "PredictionBoard.tsx").read_text(encoding="utf-8")
    links = (WEB / "components" / "home" / "DayLinks.tsx").read_text(encoding="utf-8")
    assert "<DayLinks" in board and "<DayLinks" in home
    assert 'hidden md:flex' in home, "desktop gets the links too, where the board is hidden"
    # The link under the list goes to the nearest day that has matches: on
    # 24 Dec 2026 "All of today's matches" opened a page with none.
    for path in ("/predictions/today", "/predictions/tomorrow", "/predictions/weekend"):
        assert f'href: "{path}"' in board
    assert "if (n === 0)" in links and "No matches" in links
    assert "dayCounts()" in (WEB / "app" / "page.tsx").read_text(encoding="utf-8")
    # A dead schedule must not read as "0 matches".
    assert "if (!result.reachable) return null;" in LIB.read_text(encoding="utf-8")
    assert '"All matches"' in links
    nav = (WEB / "lib" / "nav.ts").read_text(encoding="utf-8")
    assert 'href: "/predictions/today"' in nav and "ROUTES.predictions" in nav


def test_a_thin_team_page_asks_not_to_be_indexed_until_it_has_a_fixture():
    # 8 Dec 2026: Search Console held seven no-fixture team pages as
    # "Discovered - currently not indexed". Clubs with no fixture, and national
    # teams with fewer than TEAM_PAGE_MIN_RESULTS results, say noindex; the
    # page re-renders hourly, so the rule lifts once a fixture is listed.
    src = TEAM.read_text(encoding="utf-8")
    no_fixture = src[src.index("if (!next) {"):src.index("const opp = opponent(next, team);")]
    assert "robots: { index: false, follow: true }" in no_fixture
    assert 'results?.kind === "club"' in no_fixture and "TEAM_PAGE_MIN_RESULTS" in no_fixture
    assert "list.complete" in no_fixture          # a failed schedule feed never deindexes
    assert "revalidate = 3600" in src
    sitemap = (WEB / "app" / "sitemap.ts").read_text(encoding="utf-8")
    assert "t.matches ?? TEAM_PAGE_MIN_RESULTS) >= TEAM_PAGE_MIN_RESULTS" in sitemap
    assert "TEAM_PAGE_MIN_RESULTS = 3" in (WEB / "lib" / "teamPages.ts").read_text(encoding="utf-8")
