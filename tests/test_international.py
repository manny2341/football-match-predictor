"""National-team ratings — a separate pool, and friendlies that rate but never publish.

Three product decisions are pinned here.

OPTION A — the ratings live in their own pool. Elo is zero-sum inside a closed
population, so a national-team number and a club number are not on a common
scale and must never be compared. The expanded senior history includes World
Cups and continental finals so cross-confederation fixtures are represented,
but those comparisons remain identifiable in the model features.

OPTION B — a friendly is a real result and belongs in the ratings, at a lower
K. It is also eleven substitutions and a dead rubber, so it never becomes a
published pick. Two independent mechanisms; turning one off must not turn off
the other.

OPTION C — automated publication fails closed. Match Predictor may show an
explicitly under-validation estimate, but AI Picks and accumulators require a
fresh artefact plus an approval tied to the exact model version.
"""
import datetime

import pytest

from club import international as intl


UTC = datetime.timezone.utc


def _m(comp, home, away, hg, ag, day=1):
    # Offset from a base date rather than setting day-of-month, so a fixture
    # with more than 31 matches does not fall off the end of January.
    return {"id": f"{comp}-{home}-{away}-{day}", "comp": comp,
            "date": datetime.datetime(2026, 1, 1, tzinfo=UTC)
                    + datetime.timedelta(days=day),
            "home": home, "away": away,
            "home_goals": hg, "away_goals": ag, "completed": True}


@pytest.fixture
def rated(tmp_path, monkeypatch):
    """A small, fully-controlled history rated into a temp file."""
    monkeypatch.setattr(intl, "RATINGS_PATH", tmp_path / "intl.json")
    intl.reload_ratings()

    history = []
    day = 1
    # Two CAF sides with plenty of competitive matches between them.
    for _ in range(6):
        history.append(_m("AFCONQ", "Nigeria", "Ghana", 2, 0, day)); day += 1
        history.append(_m("AFCONQ", "Ghana", "Nigeria", 1, 1, day)); day += 1
    # Two UEFA sides, likewise.
    for _ in range(6):
        history.append(_m("NATIONS", "Spain", "Italy", 1, 0, day)); day += 1
        history.append(_m("NATIONS", "Italy", "Spain", 1, 1, day)); day += 1
    intl.build_ratings(matches=history, write=True)
    intl.reload_ratings()
    yield history
    intl.reload_ratings()


# ---------------------------------------------------------------------------
# Option A — the pool
# ---------------------------------------------------------------------------
def test_national_ratings_never_touch_club_ratings(rated):
    """The two stores are separate files and separate lookups. A club name
    must not resolve here, and a nation must not resolve in the club table."""
    from club.cross_league import calibrated_team_elo
    assert intl.national_team_elo("Arsenal") is None
    assert calibrated_team_elo("Nigeria") is None
    assert intl.RATINGS_PATH.name != "global_team_elos.json"


def test_a_nation_below_the_match_floor_is_not_priced(rated, tmp_path):
    """A rating built from three results is mostly still BASE_ELO. Declining
    to price is better than a confident number with nothing behind it."""
    history = list(rated)
    history.append(_m("AFCONQ", "Nigeria", "San Marino", 5, 0, 99))
    intl.build_ratings(matches=history, write=True)
    intl.reload_ratings()
    assert intl.national_team_elo("San Marino") is None
    assert intl.national_team_elo("Nigeria") is not None


def test_cross_confederation_fixtures_are_explicitly_flagged(rated):
    """World Cups need cross-confederation pricing, but the validation report
    must be able to slice those less-connected comparisons separately."""
    assert intl.confederation_of("Nigeria") == "CAF"
    assert intl.confederation_of("Spain") == "UEFA"
    prediction = intl.predict_international("Nigeria", "Spain")
    assert prediction is not None
    assert prediction["_features"]["cross_confederation"] is True


def test_within_confederation_fixtures_are_priced(rated):
    p = intl.predict_international("Nigeria", "Ghana")
    assert p is not None
    assert abs(p["p_home"] + p["p_draw"] + p["p_away"] - 1.0) < 1e-9


def test_predict_response_identifies_the_national_team_model(api, monkeypatch):
    """The client must not mistake national-team Elo for European club Elo."""
    client, _, _ = api
    monkeypatch.setattr(intl, "predict_international", lambda home, away, **kwargs: {
        "p_home": 0.3572, "p_draw": 0.28, "p_away": 0.3628,
        "lambda_home": 1.0, "lambda_away": 1.4,
        "most_likely_score": {"h": 1, "a": 1}, "top_scores": [],
        "btts_yes": 0.0, "btts_no": 0.0,
        "over_1_5": 0.0, "under_1_5": 0.0,
        "over_2_5": 0.0, "under_2_5": 0.0,
        "over_3_5": 0.0, "under_3_5": 0.0,
        "clean_sheet_home": 0.0, "clean_sheet_away": 0.0,
    })

    response = client.post(
        "/predict",
        json={"league": "NATIONS", "home": "Croatia", "away": "Spain"},
        headers={"X-Forwarded-For": "197.210.99.5"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["model_kind"] == "international_elo"
    assert body["elo_only"] is True
    assert body["model_status"] == "under_validation"
    assert isinstance(body["model_fresh"], bool)
    assert "excluded from AI Picks" in body["model_warning"]


def test_missing_validation_metadata_fails_closed(tmp_path, monkeypatch):
    monkeypatch.setattr(intl, "RATINGS_PATH", tmp_path / "legacy.json")
    (tmp_path / "legacy.json").write_text(
        '{"updated":"2026-10-06T12:00:00+00:00","nations":{}}'
    )
    intl.reload_ratings()
    status = intl.international_model_status(
        datetime.datetime(2026, 10, 6, 13, 0, tzinfo=UTC)
    )
    assert status["fresh"] is True
    assert status["automated_picks_approved"] is False
    assert status["ready_for_automated_picks"] is False
    intl.reload_ratings()


def test_stale_approved_model_still_fails_closed(tmp_path, monkeypatch):
    monkeypatch.setattr(intl, "RATINGS_PATH", tmp_path / "approved.json")
    (tmp_path / "approved.json").write_text(
        '{"updated":"2026-10-01T12:00:00+00:00",'
        f'"model_version":"{intl.MODEL_VERSION}",'
        f'"validation":{{"automated_picks_approved":true,'
        f'"model_version":"{intl.MODEL_VERSION}"}},"nations":{{}}}}'
    )
    intl.reload_ratings()
    status = intl.international_model_status(
        datetime.datetime(2026, 10, 6, 13, 0, tzinfo=UTC)
    )
    assert status["automated_picks_approved"] is True
    assert status["fresh"] is False
    assert status["state"] == "stale"
    assert status["ready_for_automated_picks"] is False
    intl.reload_ratings()


def test_unvalidated_model_never_calls_the_automated_fixture_feed(rated, monkeypatch):
    from club import top_picks

    def should_not_run(*args, **kwargs):
        raise AssertionError("paused automated picks must not call the fixture feed")

    monkeypatch.setattr(intl, "fetch_international_fixtures", should_not_run)
    assert top_picks._international_picks() == []


def test_paused_model_filters_old_automated_rows_without_reordering(monkeypatch):
    monkeypatch.setattr(intl, "international_model_status", lambda: {
        "ready_for_automated_picks": False,
    })
    rows = [
        {"league": "E0", "home": "Domestic first"},
        {"league": "NATIONS", "home": "Paused international"},
        {"league": "SP1", "home": "Domestic second"},
    ]

    filtered = intl.filter_automated_picks(rows)

    assert [row["home"] for row in filtered] == [
        "Domestic first", "Domestic second",
    ]
    assert rows[1]["home"] == "Paused international", "ledger row was mutated"


def test_approved_model_allows_international_automated_rows(monkeypatch):
    monkeypatch.setattr(intl, "international_model_status", lambda: {
        "ready_for_automated_picks": True,
    })
    rows = [{"league": "NATIONS", "home": "Croatia", "away": "Spain"}]

    assert intl.filter_automated_picks(rows) == rows


def test_a_draw_is_never_impossible(rated):
    """The measured tail had seven matches and zero draws. Encoding that would
    price Double Chance absurdly."""
    for gap in (0, 100, 300, 800, 5000):
        assert intl._draw_prob(gap) > 0.0


def test_ratings_are_reproducible_from_the_same_history(rated):
    a = intl.build_ratings(matches=rated, write=False)
    b = intl.build_ratings(matches=rated, write=False)
    assert a == b, "the forward walk must be deterministic"


def test_the_stronger_side_is_rated_higher(rated):
    """Nigeria won six and drew six against Ghana."""
    ng, _ = intl.national_team_elo("Nigeria")
    gh, _ = intl.national_team_elo("Ghana")
    assert ng > gh


# ---------------------------------------------------------------------------
# Option B — friendlies rate, friendlies do not publish
# ---------------------------------------------------------------------------
def test_a_friendly_moves_a_rating_less_than_a_qualifier():
    """Same scoreline, same sides, different competition."""
    comp = [_m("AFCONQ", "Nigeria", "Ghana", 1, 0, 1)]
    frnd = [_m("FRIENDLY", "Nigeria", "Ghana", 1, 0, 1)]
    moved_comp = intl.build_ratings(matches=comp, write=False)["Nigeria"]["elo"]
    moved_frnd = intl.build_ratings(matches=frnd, write=False)["Nigeria"]["elo"]
    assert moved_comp > moved_frnd > intl.BASE_ELO


def test_friendlies_are_rated_not_discarded():
    """Option B excludes them from PICKS, not from history."""
    history = [_m("FRIENDLY", "Nigeria", "Ghana", 3, 0, 1)]
    table = intl.build_ratings(matches=history, write=False)
    assert table["Nigeria"]["matches"] == 1
    assert table["Nigeria"]["elo"] > intl.BASE_ELO


def test_no_friendly_is_publishable():
    assert intl.INTL_COMPS["FRIENDLY"]["publish"] is False
    assert "FRIENDLY" not in intl.PUBLISHABLE
    assert intl.PUBLISHABLE, "every competitive competition cannot also be excluded"


def test_only_the_world_cup_crosses_confederation_pools():
    cross_pool = {
        code for code in intl.PUBLISHABLE
        if intl._COMP_CONFEDERATION.get(code) is None
    }
    assert cross_pool == {"WORLD_CUP"}


def test_major_senior_competitions_are_in_the_rating_history():
    assert {
        "WORLD_CUP", "EURO", "COPA_AMERICA", "GOLD_CUP", "ASIAN_CUP",
        "WCQ_AFC", "WCQ_CONCACAF",
    } <= set(intl.INTL_COMPS)


def test_neutral_results_do_not_receive_home_advantage():
    home = _m("NATIONS", "Spain", "Italy", 1, 0, 1)
    away = {**home, "neutral_site": True}
    venue_table = intl.build_ratings(matches=[home], write=False)
    neutral_table = intl.build_ratings(matches=[away], write=False)
    assert neutral_table["Spain"]["elo"] > venue_table["Spain"]["elo"]


def test_snapshot_refresh_failure_preserves_the_last_good_file(tmp_path, monkeypatch):
    snapshot = tmp_path / "international_results.json"
    monkeypatch.setattr(intl, "RESULTS_PATH", snapshot)
    old = {
        "schema_version": 1,
        "updated": "2026-10-05T00:00:00+00:00",
        "matches": [{
            "id": "old-1", "comp": "AFCONQ",
            "date": "2026-09-01T12:00:00+00:00",
            "home": "Nigeria", "away": "Ghana",
            "home_goals": 1, "away_goals": 0,
            "neutral_site": False, "completed": True,
        }],
    }
    intl._atomic_write_json(snapshot, old)
    before = snapshot.read_text()

    def fail(*args, **kwargs):
        raise intl.InternationalFeedError("feed down")

    monkeypatch.setattr(intl, "_events", fail)
    with pytest.raises(intl.InternationalFeedError):
        intl.refresh_results_snapshot(
            months_back=1, recent_months=1, comps=["AFCONQ"], workers=1,
        )
    assert snapshot.read_text() == before


def test_walk_forward_report_cannot_self_approve_without_market_data():
    matches = []
    start = datetime.datetime(2023, 1, 1, tzinfo=UTC)
    scores = ((2, 0), (1, 1), (0, 1))
    teams = (("Spain", "Italy"), ("France", "Croatia"))
    for i in range(100):
        home, away = teams[i % len(teams)]
        hg, ag = scores[i % len(scores)]
        matches.append({
            "id": f"m-{i}", "comp": "NATIONS",
            "date": start + datetime.timedelta(days=i * 14),
            "home": home, "away": away,
            "home_goals": hg, "away_goals": ag,
            "neutral_site": False, "completed": True,
        })
    report = intl.walk_forward_validation(
        matches, holdout_start=datetime.date(2025, 1, 1),
    )
    assert report["overall"]["matches"] > 0
    assert report["by_competition"]["NATIONS"]["matches"] > 0
    assert report["launch_gate"]["bookmaker_benchmark_available"] is False
    assert report["launch_gate"]["automated_picks_approved"] is False


def test_fetch_fixtures_defaults_to_publishable_only(monkeypatch):
    """The default must be the safe one — no caller should have to remember."""
    import inspect
    sig = inspect.signature(intl.fetch_international_fixtures)
    assert sig.parameters["publishable_only"].default is True


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
def test_alias_spellings_collapse_to_one_nation():
    """Two spellings would otherwise split one nation's rating across two keys."""
    assert intl.canonical_nation("Côte d'Ivoire") == "Ivory Coast"
    assert intl.canonical_nation("Korea Republic") == "South Korea"
    assert intl.canonical_nation("Türkiye") == "Turkey"
    assert intl.canonical_nation("Nigeria") == "Nigeria"


def test_goal_margin_credit_is_dampened():
    """A 4-0 says more than a 1-0, but not four times as much."""
    assert intl._goal_multiplier(1) == 1.0
    assert intl._goal_multiplier(2) > intl._goal_multiplier(1)
    assert intl._goal_multiplier(6) < 4 * intl._goal_multiplier(1) + 1
    assert intl._goal_multiplier(-3) == intl._goal_multiplier(3)


# ---------------------------------------------------------------------------
# Reaching the product
# ---------------------------------------------------------------------------
def test_international_competitions_are_gradable(monkeypatch):
    """Picks that cannot be graded are worse than no picks: they sit pending,
    then auto-void ten days later as "never played", while the match was on
    television. The ESPN grader is keyed on a domestic league path, so an
    international code resolved to nothing until it carried its own slug."""
    from club.international import INTL_COMPS
    from club.fetch_fixtures import ESPN_LEAGUE_PATHS

    for code in intl.PUBLISHABLE:
        # Nothing in the domestic table...
        assert code not in ESPN_LEAGUE_PATHS
        # ...so the grader must find the slug here instead.
        assert INTL_COMPS[code]["espn"]


def test_the_grader_resolves_nations_through_the_same_alias_map():
    """Ratings and grading must share one spelling, or a graded result never
    matches the pick it should settle."""
    import inspect
    from nigeria import refresh
    src = inspect.getsource(refresh.backfill_from_espn)
    assert "canonical_nation" in src, "grading must use the ratings' spelling"
    assert "INTL_COMPS" in src, "grading must know the international slugs"


def test_pool_picks_are_spread_across_competitions():
    """Sorting purely by confidence gave all ten reserved slots to AFCON
    qualifying, because CAF groups hold the biggest mismatches and a mismatch
    scores highest. A reader would have seen no Nations League at all."""
    import inspect
    from club import top_picks
    src = inspect.getsource(top_picks.rank_diverse_pool)
    assert "by_comp" in src and "interleaved" in src
