"""Cross-league team identity and Elo calibration.

Two failures are being guarded against, and neither announces itself:

  * resolving to the WRONG club. "Inter Milan" contains two Serie A teams,
    and a bad match does not raise — it publishes a confident price for a
    match nobody is playing.
  * comparing raw Elo across leagues. Every league's ratings centre on 1500
    because Elo is zero-sum within a closed division, so an unadjusted
    comparison rates the best team in Portugal above the best in England.
"""
from datetime import datetime, timedelta, timezone

import pytest

from club import cross_league as cl


@pytest.fixture
def uefa_fixture_feed(monkeypatch):
    """A deterministic scheduled tie for API tests.

    These tests verify BankerAI's competition scoping and response shape. A
    live ESPN request made their result depend on provider availability and
    would turn CI into an upstream-health check instead of a code gate.
    """
    fixtures = [{
        "code": "UCL",
        "name": "UEFA Champions League",
        "flag": "🇪🇺",
        "date": datetime.now(timezone.utc) + timedelta(days=10),
        "home": "Arsenal",
        "away": "Barcelona",
        "home_display": "Arsenal",
        "away_display": "Barcelona",
    }]
    monkeypatch.setattr(
        cl,
        "fetch_uefa_qualifier_fixtures",
        lambda code, days_ahead=cl.UEFA_FIXTURE_HORIZON_DAYS: fixtures
        if code == "UCL" else [],
    )
    return fixtures


# ---------------------------------------------------------------- resolution
@pytest.mark.parametrize("espn, registry", [
    ("Borussia Dortmund",   "Dortmund"),
    ("Bayer Leverkusen",    "Leverkusen"),
    ("VfB Stuttgart",       "Stuttgart"),
    ("AFC Bournemouth",     "Bournemouth"),
    ("Celta Vigo",          "Celta"),
    ("Feyenoord Rotterdam", "Feyenoord"),
    ("RB Salzburg",         "Salzburg"),
    ("TSG Hoffenheim",      "Hoffenheim"),
    ("NEC Nijmegen",        "Nijmegen"),
])
def test_longer_espn_names_resolve_to_shorter_registry_names(espn, registry):
    assert cl.resolve_team_name(espn) == registry


@pytest.mark.parametrize("espn, registry", [
    ("Sporting CP",   "Sp Lisbon"),   # shares no word with the registry name
    ("Stade Rennais", "Rennes"),
    ("Inter Milan",   "Inter"),       # ambiguous without the explicit alias
])
def test_explicit_aliases_cover_what_token_matching_cannot(espn, registry):
    assert cl.resolve_team_name(espn) == registry


def test_ambiguous_name_is_never_guessed():
    """'Inter' and 'Milan' are both registry teams. Without its curated alias
    the resolver must decline rather than pick one at random."""
    saved = cl.UEFA_TEAM_ALIASES.pop("Inter Milan", None)
    try:
        assert cl._resolve_by_tokens("Inter Milan") is None
    finally:
        if saved:
            cl.UEFA_TEAM_ALIASES["Inter Milan"] = saved


def test_identity_words_are_never_stripped():
    """Dropping 'Sporting' from 'Sporting CP' would reach Sporting Kansas City
    — a different club on a different continent."""
    assert cl._resolve_by_tokens("Sporting CP") != "Sporting Kansas City"


def test_unknown_team_resolves_to_nothing_usable():
    assert cl.calibrated_team_elo("Wakanda Athletic FC") is None


def test_every_curated_alias_still_resolves():
    reg = cl._load_registry()
    broken = [k for k, v in cl.UEFA_TEAM_ALIASES.items()
              if v in reg and cl.resolve_team_name(k) != v]
    assert broken == []


# --------------------------------------------------------------- calibration
def test_offsets_are_centred_and_bounded():
    vals = list(cl.UEFA_LEAGUE_STRENGTH_OFFSETS.values())
    assert abs(sum(vals) / len(vals)) < 60, "offsets should be roughly centred on zero"
    assert all(abs(v) < 400 for v in vals), "an offset near a full Elo class is a fit gone wrong"


def test_strong_leagues_outrank_weak_ones():
    o = cl.UEFA_LEAGUE_STRENGTH_OFFSETS
    for strong, weak in [("E0", "N1"), ("SP1", "SC0"), ("D1", "AUT"), ("I1", "SWE")]:
        assert o[strong] > o[weak], f"{strong} should calibrate above {weak}"


def test_calibration_makes_ratings_comparable():
    """The bug in one assertion: raw Elo rated Portugal's best above England's."""
    raw = cl._load_registry()
    benfica_raw, arsenal_raw = raw["Benfica"], raw["Arsenal"]
    assert benfica_raw > arsenal_raw          # the distortion this module fixes
    benfica_cal, _ = cl.calibrated_team_elo("Benfica")
    arsenal_cal, _ = cl.calibrated_team_elo("Arsenal")
    assert arsenal_cal > benfica_cal


def test_offset_is_applied_exactly_once():
    raw = cl._load_registry()["Arsenal"]
    cal, league = cl.calibrated_team_elo("Arsenal")
    assert league == "E0"
    assert cal == pytest.approx(raw + cl.UEFA_LEAGUE_STRENGTH_OFFSETS["E0"])


def test_league_without_a_measured_offset_yields_no_rating(monkeypatch):
    """An unmeasured league is unknown, not average. Treating it as neutral is
    how a Cypriot side gets priced like a Bundesliga side."""
    monkeypatch.setitem(cl._load_league_registry(), "Testville FC", {"ZZZ": 1700.0})
    assert cl.calibrated_team_elo("Testville FC") is None


# ---------------------------------------------------------------- prediction
def test_european_prediction_uses_calibrated_elo():
    p = cl.predict_cross_league("Benfica", "AC Milan")
    assert p is not None
    assert p["p_home"] + p["p_draw"] + p["p_away"] == pytest.approx(1.0, abs=1e-6)


def test_no_prediction_without_calibration(monkeypatch):
    monkeypatch.setitem(cl._load_league_registry(), "Testville FC", {"ZZZ": 1700.0})
    assert cl.predict_cross_league("Testville FC", "Arsenal") is None
    assert cl.predict_cross_league("Arsenal", "Testville FC") is None


def test_no_prediction_for_unknown_team():
    assert cl.predict_cross_league("Wakanda Athletic FC", "Arsenal") is None


def test_probabilities_stay_plausible_across_the_strength_range():
    """A calibrated mismatch should be lopsided but never absurd — a model
    that prices anything at 99% has stopped describing football."""
    for h, a in [("Ajax", "Real Madrid"), ("Arsenal", "Bayern Munich"),
                 ("Barcelona", "Liverpool"), ("Galatasaray", "Marseille")]:
        p = cl.predict_cross_league(h, a)
        assert p is not None, f"{h} v {a} should be predictable"
        for k in ("p_home", "p_draw", "p_away"):
            assert 0.01 < p[k] < 0.95, f"{h} v {a} produced an implausible {k}={p[k]:.2f}"


def test_pending_competitions_are_not_published_by_accident():
    """rank_diverse_pool() iterates UEFA_COMPS. Anything staged for later must
    not be sitting in it."""
    staged = set(getattr(cl, "UEFA_COMPS_PENDING_CALIBRATION", {}))
    assert staged.isdisjoint(cl.UEFA_COMPS)


# ------------------------------------------------------- gradability of picks
def test_every_live_competition_can_be_graded():
    """A committed pick whose league is missing from ESPN_LEAGUE_PATHS can
    never be settled — backfill_from_espn() skips unknown codes, so the row
    sits at correct IS NULL for ever. Committing European picks without this
    mapping would rebuild the ungraded-pick backlog on purpose.
    """
    from club.fetch_fixtures import ESPN_LEAGUE_PATHS
    missing = [c for c in cl.UEFA_COMPS if c not in ESPN_LEAGUE_PATHS]
    assert missing == [], f"no grading path for {missing}"


def test_european_pick_rows_carry_what_record_pick_needs():
    """Shape check, no network: every field nigeria.refresh writes must exist,
    or the pick is dropped at commit time and never reaches the record."""
    import inspect
    from nigeria import refresh
    src = inspect.getsource(refresh._european_picks)
    for field in ("league", "home", "away", "date", "pick_label",
                  "pick_team", "pick_prob", "market", "selection"):
        assert f'"{field}"' in src, f"_european_picks must set {field}"


def test_committed_and_graded_names_come_from_one_resolver():
    """The fixture writer and the grader must canonicalise identically.
    Two resolvers would drift, and drift here means a pick that is published
    before kickoff and then never matched to its result."""
    import inspect
    from nigeria import refresh
    src = inspect.getsource(refresh.backfill_from_espn)
    assert "_cross_league_name" in src, "grader must use the cross-league resolver for UEFA codes"
    for espn, stored in [("Borussia Dortmund", "Dortmund"),
                         ("Ajax Amsterdam", "Ajax"),
                         ("Tottenham Hotspur", "Tottenham")]:
        assert cl.resolve_team_name(espn) == stored


# ------------------------------------------------- predictor: European ties
def test_predictor_accepts_european_competitions(api, monkeypatch):
    """A UEFA code used to 400 as an "Unknown league" because it is not in
    LEAGUES — it has no per-league model, its teams coming from twenty-odd
    domestic leagues. It is still predictable, via calibrated Elo."""
    client, m, _ = api
    monkeypatch.setattr(m, "ANON_PREDICT_DAILY_LIMIT", 999)
    r = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Villarreal"})
    assert r.status_code == 200
    d = r.json()
    assert d["elo_only"] is True
    assert d["p_home"] + d["p_draw"] + d["p_away"] == pytest.approx(1.0, abs=1e-6)


def test_european_prediction_omits_goal_markets(api, monkeypatch):
    """Elo prices a result, not goals. A markets block of zeros would render a
    grid of 0% BTTS and 0% Over 2.5 — a broken-looking response rather than an
    honest limit."""
    client, m, _ = api
    monkeypatch.setattr(m, "ANON_PREDICT_DAILY_LIMIT", 999)
    d = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Villarreal"}).json()
    assert "markets" not in d


def test_unrated_team_is_refused_not_guessed(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setattr(m, "ANON_PREDICT_DAILY_LIMIT", 999)
    r = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Wakanda Athletic FC"})
    assert r.status_code == 404


def test_team_list_is_scoped_to_the_competition(api, uefa_fixture_feed):
    """Returning every calibrated team offered 540 names, including Swedish
    lower-league sides, under a heading reading "Champions League"."""
    client, m, _ = api
    teams = client.get("/teams?league=UCL").json()
    # Non-empty matters as much as scoped: /teams asked ESPN for 14 days while
    # /fixtures asked for 90, so between matchdays the predictor offered the
    # competition and then showed an empty team dropdown.
    assert len(teams) > 0, "Champions League returned no teams"
    assert len(teams) < 100, "team list is not scoped to the competition"
    assert "AFC Eskilstuna" not in teams


def test_domestic_prediction_is_unchanged(api, monkeypatch):
    """The European path must not alter how a normal league is priced."""
    client, m, _ = api
    monkeypatch.setattr(m, "ANON_PREDICT_DAILY_LIMIT", 999)
    d = client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                      "away": "Chelsea"}).json()
    assert d.get("elo_only") is False


def test_fixtures_endpoint_serves_european_competitions(api, uefa_fixture_feed):
    """/fixtures reads a per-league fixtures.csv, which UEFA competitions do
    not have — their schedule is a live ESPN feed. Without a branch for them
    the predictor listed "UEFA Champions League" and then said "no scheduled
    fixtures in the next 90 days", which reads as a fact about football
    rather than a wire we never connected."""
    client, m, _ = api
    d = client.get("/fixtures?league=UCL&days=90").json()
    assert d["count"] > 0, "Champions League returned no fixtures"
    f = d["fixtures"][0]
    assert f["home"] and f["away"] and f["date"]
    # Everything offered must be priceable — the fetch drops what is not.
    assert all(x["predictable"] for x in d["fixtures"])


def test_fixtures_endpoint_still_serves_domestic_leagues(api):
    client, m, _ = api
    assert client.get("/fixtures?league=E0&days=90").json()["count"] > 0


def test_unknown_league_still_404s(api):
    client, m, _ = api
    assert client.get("/fixtures?league=ZZZ").status_code == 404


# ------------------------------------------------------ insight for Euro ties
def test_form_for_a_european_tie_uses_each_club_domestic_league(api):
    """A UEFA code is not a league anyone plays a season in, so it has no form
    of its own. /team/form used to 400 on it; the predictor swallowed that and
    rendered an empty insight panel, so the reasoning silently vanished for
    every European fixture."""
    client, m, _ = api
    d = client.get("/team/form?league=UCL&team=Dortmund&last_n=5").json()
    assert d["form_string"], "no form returned for a European tie"
    assert d["form_league"] == "D1", "Dortmund's form must come from the Bundesliga"
    assert d["form_league_name"]


def test_form_states_which_competition_it_came_from(api):
    """"WWDLW" under a Champions League heading would read as European form."""
    client, m, _ = api
    d = client.get("/team/form?league=UCL&team=Villarreal&last_n=5").json()
    assert d["form_league_name"] == "La Liga"


def test_h2h_across_leagues_explains_itself_rather_than_erroring(api):
    """Clubs from different countries share no domestic history. Saying so
    beats a 400 the UI turns into a blank panel."""
    client, m, _ = api
    d = client.get("/h2h?league=UCL&home=Dortmund&away=Villarreal").json()
    assert d["matches"] == []
    assert "different leagues" in d["reason"]


def test_domestic_form_is_unchanged(api):
    client, m, _ = api
    d = client.get("/team/form?league=E0&team=Arsenal&last_n=5").json()
    assert d["form_string"] and "form_league" not in d


def test_signed_in_user_can_predict_a_european_tie(api, monkeypatch):
    """The 500 that only ever hit paying users.

    The markets block reads Poisson outputs by direct key access —
    r["draw_at_90"], r["home_margin_1"] — and the Elo path returns none of
    them. Anonymous callers skip that block entirely, so every anonymous test
    passed while every signed-in European prediction raised
    KeyError: 'draw_at_90' and returned 500.
    """
    client, m, sign_in = api
    from nigeria.db import update_user_tier
    sign_in("paid-euro@example.com")
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.210.3.3"}
    client.post("/auth/ensure_user", json={}, headers=h)
    update_user_tier(email="paid-euro@example.com", tier="diamond")

    r = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Villarreal"}, headers=h)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["elo_only"] is True
    assert "markets" not in d, "Elo prices a result, not a scoreline"
    assert d["p_home"] > 0


def test_signed_in_user_still_gets_markets_domestically(api, monkeypatch):
    """The guard must not cost paying users their market grid."""
    client, m, sign_in = api
    from nigeria.db import update_user_tier
    sign_in("paid-dom@example.com")
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.210.4.4"}
    client.post("/auth/ensure_user", json={}, headers=h)
    update_user_tier(email="paid-dom@example.com", tier="diamond")

    d = client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                      "away": "Chelsea"}, headers=h).json()
    assert d["markets"]["draw_at_90"] is not None


def _diamond(client, sign_in, email, ip):
    from nigeria.db import update_user_tier
    sign_in(email)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": ip}
    client.post("/auth/ensure_user", json={}, headers=h)
    update_user_tier(email=email, tier="diamond")
    return h


def test_paid_user_is_not_told_to_upgrade_on_a_european_tie(api):
    """markets_locked drives an upgrade teaser. A European tie has no goals
    markets to unlock at any price, so a Diamond subscriber was reading
    "40+ markets unlocked with Silver" on a plan four times that."""
    client, m, sign_in = api
    h = _diamond(client, sign_in, "up@example.com", "197.210.7.1")
    d = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Villarreal"}, headers=h).json()
    assert d["markets_locked"] is False


def test_european_tie_reports_no_scoreline_or_expected_goals(api):
    """predict_cross_league picks a scoreline off an Elo-difference ladder and
    reports a flat 0.15 with lambdas fixed at 1.4/1.0. Rendered as
    "2-1 · 15% likely · Expected goals 1.40 - 1.00" those constants read as
    model output. They are withheld rather than dressed up."""
    client, m, sign_in = api
    h = _diamond(client, sign_in, "sc@example.com", "197.210.7.2")
    d = client.post("/predict", json={"league": "UCL", "home": "Dortmund",
                                      "away": "Villarreal"}, headers=h).json()
    assert d["most_likely_score"] is None
    assert d["top_scores"] == []
    assert d["lambda_home"] is None and d["lambda_away"] is None
    # What IS real must survive.
    assert d["p_home"] > 0 and d["odds_home"] > 1


def test_domestic_prediction_keeps_its_scoreline_and_markets(api):
    client, m, sign_in = api
    h = _diamond(client, sign_in, "dom2@example.com", "197.210.7.3")
    d = client.post("/predict", json={"league": "E0", "home": "Arsenal",
                                      "away": "Chelsea"}, headers=h).json()
    assert d["most_likely_score"] is not None
    assert d["lambda_home"] is not None
    assert d["top_scores"] and d["markets"]


def test_free_tier_still_sees_the_upgrade_teaser_domestically(api):
    client, m, sign_in = api
    d = client.post("/predict", json={"league": "E0", "home": "Liverpool",
                                      "away": "Everton"},
                    headers={"X-Forwarded-For": "197.211.9.9"}).json()
    assert d["markets_locked"] is True


def test_league_list_and_fixtures_agree_about_availability(api):
    """A competition reported as having no fixtures is sorted last in the chip
    row and greyed out, so a user cannot find it. /leagues, /teams and
    /fixtures previously used different horizons — 14 days against 90 — and
    Champions League read "no fixtures" mid-league-phase while sixty matches
    sat in the feed."""
    client, m, _ = api
    leagues = {l["code"]: l for l in client.get("/leagues").json() if l.get("elo_only")}
    for code, meta in leagues.items():
        count = client.get(f"/fixtures?league={code}&days=90").json()["count"]
        assert meta["has_fixtures"] == (count > 0), (
            f"{code}: /leagues says has_fixtures={meta['has_fixtures']} "
            f"but /fixtures returns {count}"
        )


def test_a_listed_competition_always_offers_teams(api):
    """Offering a league whose team dropdown is empty is worse than not
    offering it."""
    client, m, _ = api
    for l in client.get("/leagues").json():
        if l.get("elo_only") and l["has_fixtures"]:
            teams = client.get(f"/teams?league={l['code']}").json()
            assert len(teams) > 0, f"{l['code']} is listed as available but has no teams"
