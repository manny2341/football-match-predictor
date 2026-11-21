"""Slip check: a member's own bookmaker slip, priced leg by leg by the model.

What this pins:
  - bookmaker wording maps to the model's own market, or is refused by name
  - a leg is priced only for a match on BankerAI's schedule, home/away right
  - every distinct match spends one Match Predictor analysis, never more
  - nothing is written to picks_history (the slip is not a published pick)
"""
import pytest

from nigeria import slip_check as sc

HOME, AWAY = ["Arsenal"], ["Chelsea"]


@pytest.mark.parametrize("market, selection, key", [
    ("1X2", "1", "p_home"),
    ("Match Result", "Arsenal", "p_home"),
    ("1X2", "X", "p_draw"),
    ("Full Time Result", "Chelsea to win", "p_away"),
    ("Double Chance", "1X", "dc_1x"),
    ("Double Chance", "Arsenal or Draw", "dc_1x"),
    ("Double Chance", "X2", "dc_x2"),
    ("Over/Under", "Over 2.5", "over_2_5"),
    ("Total Goals", "Under 3.5", "under_3_5"),
    ("GG/NG", "GG", "btts_yes"),
    ("Both Teams To Score", "No", "btts_no"),
    ("Draw No Bet", "Chelsea", "dnb_away"),
    ("Asian Handicap", "Arsenal +0.5", "ah_home_plus_0_5"),
    ("Handicap", "Chelsea (-0.5)", "ah_away_minus_0_5"),
    ("1X2 & GG/NG", "1 & GG", "home_and_gg"),
    ("Double Chance & Over/Under", "1X & Over 1.5", "dc_1x_and_over_1_5"),
    ("GG & Over/Under", "GG & Over 2.5", "gg_and_over_2_5"),
    ("Half Time Result", "X", "ht_draw"),
    ("Total Corners", "Over 9.5", "corners_over_9_5"),
    ("Total Bookings", "Under 4.5", "cards_under_4_5"),
    ("Arsenal Total Goals", "Over 1.5", "home_over_1_5"),
    # Line in the market, side in the selection (live bug, 21 Nov 2026).
    ("Over/Under 2.5", "Over", "over_2_5"),
    ("Over/Under 2.5", "Under", "under_2_5"),
    ("Total Corners Over/Under 9.5", "Over", "corners_over_9_5"),
    ("Arsenal Over/Under 1.5", "Under", "home_under_1_5"),
])
def test_bookmaker_wording_maps_to_the_model_market(market, selection, key):
    assert sc.parse_selection(market, selection, HOME, AWAY).key == key


@pytest.mark.parametrize("market, selection", [
    ("Over/Under", "Over 5.5"),
    ("Correct Score", "2:1"),
    ("Half Time/Full Time", "1/1"),
    ("Handicap", "Arsenal (0:1)"),
    ("2nd Half - 1X2", "1"),
    ("Anytime Goalscorer", "Saka"),
])
def test_unpriced_markets_are_refused_with_a_reason(market, selection):
    parsed = sc.parse_selection(market, selection, HOME, AWAY)
    assert parsed.key is None
    assert parsed.reason


def test_derived_probabilities_follow_the_result_chances():
    pred = {"p_home": 0.5, "p_draw": 0.3, "p_away": 0.2}
    assert sc.model_probability(pred, "dc_1x", elo_only=True) == pytest.approx(0.8)
    assert sc.model_probability(pred, "dnb_home", elo_only=True) == pytest.approx(0.5 / 0.7)
    assert sc.model_probability(pred, "ah_away_plus_0_5", elo_only=True) == pytest.approx(0.5)
    # A results-only (Elo) prediction never invents a goals price.
    assert sc.model_probability({**pred, "over_2_5": 0.6}, "over_2_5", elo_only=True) is None
    # Half-time is only priced where the league's data carries it.
    assert sc.model_probability({**pred, "ht_home": 0.4}, "ht_home", elo_only=False) is None
    assert sc.model_probability({**pred, "ht_home": 0.4, "ht_modelled": True}, "ht_home", elo_only=False) == 0.4


@pytest.fixture
def schedule(monkeypatch):
    fixtures = {"E0": [sc.Fixture("E0", "Arsenal", "Chelsea", "2026-11-22T16:30:00+00:00"),
                       sc.Fixture("E0", "Man United", "Everton", "2026-11-22T14:00:00+00:00")]}
    monkeypatch.setattr(sc, "league_fixtures", lambda code, now=None: fixtures.get(code, []))
    return fixtures


def test_a_leg_is_matched_to_the_schedule_with_bookmaker_names(schedule):
    found = sc.find_fixture("E0", "Manchester United", "Everton FC")
    assert found.status == "matched" and found.fixture.home == "Man United"
    # Without a league code the whole schedule is searched.
    assert sc.find_fixture(None, "Arsenal", "Chelsea").status == "matched"


def test_reversed_or_unscheduled_legs_are_not_priced(schedule):
    assert sc.find_fixture("E0", "Chelsea", "Arsenal").status == "teams_reversed"
    assert sc.find_fixture("E0", "Arsenal", "Liverpool").status == "fixture_not_found"
    assert sc.find_fixture("NATIONS", "Nigeria", "Ghana").status == "competition_not_covered"


def _paid_member(client, m, sign_in, email, tier):
    import nigeria.db as db
    sign_in(email)
    headers = {"Authorization": "Bearer t"}
    client.post("/auth/ensure_user", json={}, headers=headers)
    if tier:
        db.update_user_tier(email=email, tier=tier)
    return headers


SLIP = {"legs": [
    {"league_code": "E0", "home": "Arsenal", "away": "Chelsea", "market": "Double Chance",
     "selection": "1X", "odds": 1.25},
    {"league_code": "E0", "home": "Arsenal", "away": "Chelsea", "market": "GG/NG",
     "selection": "GG", "odds": 1.80},
    {"league_code": "E0", "home": "Manchester United", "away": "Everton", "market": "Correct Score",
     "selection": "2:0", "odds": 7.5},
    {"league_code": "E0", "home": "Arsenal", "away": "Liverpool", "market": "1X2",
     "selection": "1", "odds": 2.1},
]}


def test_slip_check_prices_each_leg_and_explains_the_rest(api, schedule):
    client, m, sign_in = api
    headers = _paid_member(client, m, sign_in, "silver-slip@example.com", "silver")
    r = client.post("/slip/check", json=SLIP, headers=headers)
    assert r.status_code == 200, r.text
    legs = r.json()["legs"]
    assert [leg["status"] for leg in legs] == [
        "priced", "priced", "market_not_modelled", "fixture_not_found"]
    dc = legs[0]
    assert 0 < dc["model_prob"] < 1
    assert dc["model_fair_odds"] == round(1 / dc["model_prob"], 2)
    assert dc["edge"] == pytest.approx(dc["model_prob"] - 1 / 1.25)
    assert dc["model_selection"] == "Arsenal or draw (double chance)"
    summary = r.json()["summary"]
    # Two legs cannot win while one is unpriced: no all-legs chance is shown.
    assert summary["all_priced"] is False and summary["model_chance"] is None
    assert summary["same_match_legs"] is True
    assert summary["book_total_odds"] == round(1.25 * 1.80 * 7.5 * 2.1, 2)


def test_one_analysis_per_distinct_match(api, schedule):
    import nigeria.db as db
    client, m, sign_in = api
    email = "count-slip@example.com"
    headers = _paid_member(client, m, sign_in, email, "silver")
    client.post("/slip/check", json=SLIP, headers=headers)
    # Arsenal v Chelsea appears twice and costs one analysis. Man United v
    # Everton is a correct-score leg, refused before the model runs, so it
    # costs nothing; Arsenal v Liverpool is not on the schedule.
    status = db.prediction_usage_status(identity=email, fixture_key="unused")
    assert status["used"] == 1
    # Checking the same slip again spends nothing.
    client.post("/slip/check", json=SLIP, headers=headers)
    assert db.prediction_usage_status(identity=email, fixture_key="unused")["used"] == 1


def test_spent_allowance_is_reported_per_leg(api, schedule):
    import nigeria.db as db
    client, m, sign_in = api
    email = "spent-slip@example.com"
    headers = _paid_member(client, m, sign_in, email, "silver")
    for i in range(20):
        db.claim_prediction_usage(identity=email, fixture_key=f"seed-{i}", daily_limit=20)
    legs = client.post("/slip/check", json=SLIP, headers=headers).json()["legs"]
    assert legs[0]["status"] == "allowance_reached"
    assert legs[0]["model_prob"] is None


def test_slip_check_is_for_paid_signed_in_members(api, schedule):
    client, m, sign_in = api
    assert client.post("/slip/check", json=SLIP).status_code == 401
    headers = _paid_member(client, m, sign_in, "free-slip@example.com", None)
    r = client.post("/slip/check", json=SLIP, headers=headers)
    assert r.status_code == 402
    assert r.json()["detail"]["error"] == "tier_required"


def test_slip_check_never_writes_published_picks(api, schedule):
    import nigeria.db as db
    client, m, sign_in = api
    headers = _paid_member(client, m, sign_in, "ledger-slip@example.com", "diamond")
    def count():
        with db.get_conn() as conn:
            return conn.execute("SELECT COUNT(*) FROM picks_history").fetchone()[0]
    before = count()
    assert client.post("/slip/check", json=SLIP, headers=headers).status_code == 200
    assert count() == before
