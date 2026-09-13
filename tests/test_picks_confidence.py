"""The AI Picks confidence filter.

THE BUG THIS PINS DOWN

committed_picks() orders by (match_date ASC, confidence DESC) and /picks then
truncates to the caller's tier limit. So the cap kept the SOONEST picks, not
the strongest, and the browser filtered what survived. A free user choosing
"80%+" was filtering three fixtures that had been chosen for kicking off first
— on a day when those three sat at 0.71-0.79 the page went empty while 63
qualifying picks sat unseen in the published slate.

The filter therefore has to run BEFORE the cap: the threshold selects from
everything published, and the tier limit then says how many of the qualifying
picks a reader is entitled to.
"""
import datetime

import pytest

FIXTURE = {"league": "E0", "market": "1X2", "selection": "H"}


def _future(days=2):
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


@pytest.fixture
def seeded(api):
    """A published slate whose soonest picks are the WEAKEST — the shape that
    made the old ordering visibly wrong."""
    client, m, sign_in = api
    from nigeria.db import record_pick

    slate = [
        (_future(1), "Weak United",   "Weak City",   0.52),
        (_future(1), "Modest Town",   "Modest Rvrs", 0.60),
        (_future(2), "Mid Albion",    "Mid County",  0.65),   # exactly 65%
        (_future(2), "Half Athletic", "Half Rovers", 0.50),   # exactly 50%
        (_future(3), "Strong FC",     "Strong AFC",  0.80),   # exactly 80%
        (_future(3), "Elite United",  "Elite City",  0.88),
        (_future(4), "Prime Rangers", "Prime Stars", 0.94),
    ]
    for date, home, away, prob in slate:
        record_pick(match_date=date, home=home, away=away, pick_label="H",
                    pick_team=home, pick_prob=prob, confidence=1.0,
                    fair_odds=round(1 / prob, 2), **FIXTURE)
    return client, m, sign_in


def _probs(client, min_conf=None, email=None):
    q = "/picks?mode=upcoming&n=50"
    if min_conf is not None:
        q += f"&min_conf={min_conf}"
    r = client.get(q)
    assert r.status_code == 200
    return [p["pick_prob"] for p in r.json()["picks"]]


def _as_paid(m, sign_in, client):
    """Diamond, so the tier cap is not what limits the result."""
    from nigeria.db import update_user_tier
    sign_in("filter@example.com")
    client.post("/auth/ensure_user", json={},
                headers={"Authorization": "Bearer t", "X-Forwarded-For": "197.210.1.1"})
    update_user_tier(email="filter@example.com", tier="diamond")
    return {"Authorization": "Bearer t"}


def test_any_returns_the_whole_slate(seeded):
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    assert len(client.get("/picks?mode=upcoming&n=50", headers=h).json()["picks"]) == 7


@pytest.mark.parametrize("threshold, expected", [(50, 7), (65, 4), (80, 3)])
def test_threshold_returns_every_qualifying_pick(seeded, threshold, expected):
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    r = client.get(f"/picks?mode=upcoming&n=50&min_conf={threshold}", headers=h)
    probs = [p["pick_prob"] for p in r.json()["picks"]]
    assert len(probs) == expected
    assert all(p >= threshold / 100 for p in probs)


@pytest.mark.parametrize("threshold", [50, 65, 80])
def test_boundary_value_is_included(seeded, threshold):
    """'80%+' must include a pick sitting exactly on 0.80. An exclusive
    comparison silently drops the fixture a user most expects to see."""
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    probs = _probs_with(client, h, threshold)
    assert any(abs(p - threshold / 100) < 1e-9 for p in probs), \
        f"the pick at exactly {threshold}% was dropped"


def _probs_with(client, headers, threshold):
    r = client.get(f"/picks?mode=upcoming&n=50&min_conf={threshold}", headers=headers)
    return [p["pick_prob"] for p in r.json()["picks"]]


def test_threshold_accepts_percent_or_decimal(seeded):
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    assert _probs_with(client, h, 80) == _probs_with(client, h, 0.8)


def test_no_qualifying_games_returns_empty_not_substitutes(seeded):
    """The honest answer to "nothing meets 99%" is nothing. Returning weaker
    picks to fill the page would silently lower the threshold the reader set."""
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    r = client.get("/picks?mode=upcoming&n=50&min_conf=99", headers=h)
    assert r.status_code == 200
    assert r.json()["picks"] == []


def test_filter_runs_before_the_tier_cap(seeded):
    """The regression itself, stated as a test.

    A free caller is capped at 3. Ordered by date the soonest three are 0.52,
    0.60 and 0.65, so filtering after the cap yields NOTHING at 80%. Filtering
    first must yield three qualifying picks instead."""
    client, m, sign_in = seeded
    unfiltered = _probs(client)
    assert len(unfiltered) == 3 and max(unfiltered) < 0.80, \
        "precondition: the soonest three are all below 80%"

    filtered = _probs(client, min_conf=80)
    assert filtered, "80%+ returned nothing while qualifying picks existed"
    assert all(p >= 0.80 for p in filtered)


def test_tier_cap_still_limits_qualifying_picks(seeded):
    """Filtering first must not become a way around the entitlement."""
    client, m, sign_in = seeded
    assert len(_probs(client, min_conf=50)) <= 3


# ---------------------------------------------------------------- risk bands
def test_risk_band_selects_from_the_whole_slate_not_the_capped_list(seeded):
    """The Balanced/Go Big regression.

    committed_picks() orders by (match_date ASC, confidence DESC), so the tier
    cap keeps the highest-confidence picks — which are by definition the
    shortest odds. Measured on production: the slate held 91 safe, 19 balanced
    and 20 aggressive picks while a Diamond caller's 40 contained 37 safe and
    none of the other two, so choosing "Balanced" filtered a list that could
    not contain one.
    """
    client, m, sign_in = seeded
    from nigeria.db import record_pick
    # Long-odds picks, deliberately dated LAST so the cap would drop them.
    for i, prob in enumerate([0.50, 0.52, 0.55]):
        record_pick(match_date=_future(9), home=f"Longshot{i}", away=f"Rival{i}",
                    pick_label="H", pick_team=f"Longshot{i}", pick_prob=prob,
                    confidence=0.4, fair_odds=round(1 / prob, 2), **FIXTURE)

    h = _as_paid(m, sign_in, client)
    band = client.get("/picks?mode=upcoming&n=50&min_odds=1.85&max_odds=6.0",
                      headers=h).json()["picks"]
    assert band, "the aggressive band returned nothing while qualifying picks existed"
    assert all(1.85 <= p["fair_odds"] <= 6.0 for p in band)


def test_risk_band_and_confidence_floor_compose(seeded):
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    picks = client.get("/picks?mode=upcoming&n=50&min_conf=50&min_odds=1.10&max_odds=1.75",
                       headers=h).json()["picks"]
    for p in picks:
        assert p["pick_prob"] >= 0.50
        assert 1.10 <= p["fair_odds"] <= 1.75


def test_an_unfillable_band_returns_nothing_rather_than_substitutes(seeded):
    client, m, sign_in = seeded
    h = _as_paid(m, sign_in, client)
    r = client.get("/picks?mode=upcoming&n=50&min_odds=20&max_odds=50", headers=h)
    assert r.status_code == 200 and r.json()["picks"] == []
