"""The public match pages: searched names, model chances, and nothing more.

On 9 Nov 2026 the ~1,000 /predictions/<home>-vs-<away> pages were titled
"X vs Y Prediction" and showed no prediction, under feed abbreviations
("Man City", "Ath Bilbao"). The owner approved showing the model's 1X2
chances there. These tests pin what that may and may not expose.
"""
from pathlib import Path

import pandas as pd

from club.display_names import display_selection, SEARCH_NAMES, display_name

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"


def _fake_model(m, monkeypatch, calls):
    def fake_predict(home, away, league=None, use_draw_boost=False, book_odds=None):
        calls.append((league, home, away))
        return {"p_home": 0.6, "p_draw": 0.25, "p_away": 0.15,
                "provisional_teams": [], "lambda_home": 1.9, "lambda_away": 0.8,
                "top_scores": [], "most_likely_score": (2, 0)}
    monkeypatch.setattr(m, "predict_match", fake_predict)


def test_chances_for_a_scheduled_fixture(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    monkeypatch.setattr(m, "_scheduled_fixture_row",
                        lambda code, home, away: {"HomeTeam": home, "AwayTeam": away, "Predictable": True})
    body = client.get("/fixtures/chances", params={"league": "E0", "home": "Man City", "away": "Fulham"}).json()
    assert (body["p_home"], body["p_draw"], body["p_away"]) == (0.6, 0.25, 0.15)
    # 1X2 only: no goals, scorelines or any paid market leaks onto a public page.
    assert set(body) == {"league", "home", "away", "p_home", "p_draw", "p_away", "provisional_teams"}
    client.get("/fixtures/chances", params={"league": "E0", "home": "Man City", "away": "Fulham"})
    assert len(calls) == 1, "cached"


def test_chances_refuse_a_pairing_that_is_not_scheduled(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    monkeypatch.setattr(m, "_scheduled_fixture_row", lambda code, home, away: None)
    r = client.get("/fixtures/chances", params={"league": "E0", "home": "Arsenal", "away": "Chelsea"})
    assert r.status_code == 404
    assert calls == [], "an arbitrary pairing would be an unmetered Match Predictor"


def test_chances_refuse_an_unpriceable_fixture(api, monkeypatch):
    client, m, _ = api
    calls = []
    _fake_model(m, monkeypatch, calls)
    monkeypatch.setattr(m, "_scheduled_fixture_row",
                        lambda code, home, away: {"HomeTeam": home, "AwayTeam": away, "Predictable": False})
    assert client.get("/fixtures/chances", params={"league": "E0", "home": "Hull", "away": "Ipswich"}).status_code == 404
    assert calls == []


def test_chances_are_domestic_only(api):
    client, _, _ = api
    r = client.get("/fixtures/chances", params={"league": "UCL", "home": "Arsenal", "away": "Napoli"})
    assert r.status_code == 404


def test_chances_count_no_usage_and_publish_nothing(api, monkeypatch):
    import nigeria.db as db
    client, m, _ = api
    _fake_model(m, monkeypatch, [])
    monkeypatch.setattr(m, "_scheduled_fixture_row",
                        lambda code, home, away: {"HomeTeam": home, "AwayTeam": away})
    client.get("/fixtures/chances", params={"league": "E0", "home": "Man City", "away": "Fulham"})
    with db.get_conn() as c:
        assert c.execute("SELECT COUNT(*) FROM picks_history").fetchone()[0] == 0
        assert c.execute(
            "SELECT COUNT(*) FROM analytics_events WHERE event_type = 'predict_call'"
        ).fetchone()[0] == 0


def test_scheduled_row_reads_only_upcoming_unplayed(tmp_path, monkeypatch, api):
    _, m, _ = api
    import club.leagues as leagues
    d = tmp_path / "E0"
    d.mkdir()
    future = (pd.Timestamp.utcnow() + pd.Timedelta(days=3)).isoformat()
    past = (pd.Timestamp.utcnow() - pd.Timedelta(days=3)).isoformat()
    pd.DataFrame([
        {"Date": past, "HomeTeam": "Arsenal", "AwayTeam": "Chelsea", "FTHG": 1},
        {"Date": future, "HomeTeam": "Man City", "AwayTeam": "Fulham", "FTHG": None},
    ]).to_csv(d / "fixtures.csv", index=False)
    monkeypatch.setattr(leagues, "league_data_dir", lambda code, root: tmp_path / code)
    assert m._scheduled_fixture_row("E0", "Man City", "Fulham")["HomeTeam"] == "Man City"
    assert m._scheduled_fixture_row("E0", "Arsenal", "Chelsea") is None
    assert m._scheduled_fixture_row("E0", "Fulham", "Man City") is None


def test_fixture_list_carries_searched_names(api, tmp_path, monkeypatch):
    client, _, _ = api
    import club.leagues as leagues
    d = tmp_path / "E0"
    d.mkdir()
    future = (pd.Timestamp.utcnow() + pd.Timedelta(days=3)).isoformat()
    pd.DataFrame([{"Date": future, "HomeTeam": "Man City", "AwayTeam": "Fulham"}]).to_csv(
        d / "fixtures.csv", index=False)
    monkeypatch.setattr(leagues, "league_data_dir", lambda code, root: tmp_path / code)
    fx = client.get("/fixtures", params={"league": "E0"}).json()["fixtures"][0]
    assert (fx["home"], fx["away"]) == ("Man City", "Fulham"), "feed names stay the keys"
    assert (fx["home_display"], fx["away_display"]) == ("Manchester City", "Fulham")


def test_display_names():
    assert display_name("Ath Bilbao") == "Athletic Bilbao"
    assert display_name("Arsenal") == "Arsenal"
    # Two feed names must never collapse onto one public URL.
    assert len(set(SEARCH_NAMES.values())) == len(SEARCH_NAMES)


def test_display_selection_swaps_only_the_two_clubs_whole_names():
    assert display_selection("Buyuksehyr or Draw", "Eyupspor", "Buyuksehyr") == "Istanbul Basaksehir or Draw"
    assert display_selection("Man City or Man United", "Man City", "Man United") == \
        "Manchester City or Manchester United"
    # Unmapped clubs, labels and other text are left exactly as they were.
    assert display_selection("Roma or Monza", "Roma", "Monza") == "Roma or Monza"
    assert display_selection("Over 2.5", "Man City", "Fulham") == "Over 2.5"
    assert display_selection("", "Man City", "Fulham") == ""
    # A feed name inside a longer word is not a match.
    assert display_selection("Man Cityzens", "Man City", "Fulham") == "Man Cityzens"


def test_fixture_page_uses_display_names_and_redirects_old_urls():
    src = (WEB / "app" / "predictions" / "[slug]" / "page.tsx").read_text(encoding="utf-8")
    assert "fixturePageSlug(f) === slug" in src
    assert "permanentRedirect(`/predictions/${resolution.movedTo}`)" in src
    # The page links the exact fixture into the Predictor, not its blank form.
    assert 'decisionHref("/predict"' in src
    for surface in ("sitemap.ts", "predictions/PredictionsIndexClient.tsx"):
        text = (WEB / "app" / surface).read_text(encoding="utf-8")
        assert "fixturePageSlug(" in text, f"{surface} still builds feed-name URLs"


def test_match_pages_are_not_marked_up_as_events():
    """Search Console, 10 Nov 2026: 7 Events structured-data issues (missing
    location, image, offers, performer, description, endDate). The pages are
    prediction analysis, not an event anyone attends; the honest markup is a
    WebPage with a breadcrumb trail, not a SportsEvent with invented fields."""
    src = (WEB / "app" / "predictions" / "[slug]" / "page.tsx").read_text(encoding="utf-8")
    assert '"@type": "SportsEvent"' not in src
    assert '"@type": "BreadcrumbList"' in src and '"@type": "WebPage"' in src


def test_played_pages_without_a_pick_are_not_indexed():
    """Search Console, 8 Dec 2026: 35 played-match pages with no published pick
    were crawled and not indexed. They stay up (no new 404s) but noindex,
    follow. A played page that shows a BankerAI pick stays indexable."""
    src = (WEB / "app" / "predictions" / "[slug]" / "page.tsx").read_text(encoding="utf-8")
    body = src.split("function playedMetadata", 1)[1].split("\nfunction ", 1)[0]
    assert "const hasPick = m.published_picks.length > 0;" in body
    assert "...(hasPick ? {} : { robots: { index: false, follow: true } })" in body
