"""National-team ratings — a separate pool, and friendlies that rate but never publish.

Two product decisions are pinned here.

OPTION A — the ratings live in their own pool. Elo is zero-sum inside a closed
population, so a national-team number and a club number are not on a common
scale and must never be compared. Worse, the national pool is itself three
weakly-connected islands: measured on the 2,293-match history, only 4.3% of
matches cross confederations and every one of those is a friendly. The
published table therefore has Morocco above Spain, which is an artefact of CAF
sides playing more matches inside a smaller pool — not a claim about football.
It cancels within a competition, because every publishable competition is
intra-confederation, and the guard makes that enforced rather than lucky.

OPTION B — a friendly is a real result and belongs in the ratings, at a lower
K. It is also eleven substitutions and a dead rubber, so it never becomes a
published pick. Two independent mechanisms; turning one off must not turn off
the other.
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


def test_cross_confederation_fixtures_are_refused(rated):
    """The rating graph is three weakly-connected islands. Comparing across
    them is comparing two different scales."""
    assert intl.confederation_of("Nigeria") == "CAF"
    assert intl.confederation_of("Spain") == "UEFA"
    assert intl.predict_international("Nigeria", "Spain") is None
    assert intl.predict_international("Spain", "Nigeria") is None


def test_within_confederation_fixtures_are_priced(rated):
    p = intl.predict_international("Nigeria", "Ghana")
    assert p is not None
    assert abs(p["p_home"] + p["p_draw"] + p["p_away"] - 1.0) < 1e-9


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


def test_every_publishable_competition_is_single_confederation():
    """The guard above is only sound while this holds. If an intercontinental
    playoff is ever added to a publishable competition, this fails first."""
    for code in intl.PUBLISHABLE:
        assert intl._COMP_CONFEDERATION.get(code) is not None, code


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
