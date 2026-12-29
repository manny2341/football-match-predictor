import json
from datetime import datetime, timedelta, timezone

import pandas as pd


def _preferences(**overrides):
    value = {
        "risk_tolerance": "safe",
        "favourite_leagues": ["E0", "SP1"],
        "favourite_teams": ["Arsenal", "Barcelona"],
        "preferred_markets": ["1x2", "double_chance", "handicap"],
    }
    value.update(overrides)
    return value


def test_preferences_require_a_verified_account(api):
    client, _module, _sign_in = api
    assert client.get("/preferences").status_code == 401
    assert client.put("/preferences", json=_preferences()).status_code == 401


def test_preferences_round_trip_only_for_the_verified_owner(api):
    client, module, sign_in = api
    sign_in("owner@example.com")

    saved = client.put(
        "/preferences",
        headers={"Authorization": "Bearer owner-token"},
        json=_preferences(),
    )
    assert saved.status_code == 200
    assert saved.json()["preferences"] == _preferences()
    assert saved.json()["updated_at"]

    row = module.get_user_by_email("owner@example.com")
    assert row is not None
    assert row["risk_tolerance"] == "safe"
    assert json.loads(row["favourite_leagues"]) == ["E0", "SP1"]
    assert json.loads(row["favourite_teams"]) == ["Arsenal", "Barcelona"]
    assert json.loads(row["preferred_markets"]) == ["1x2", "double_chance", "handicap"]

    loaded = client.get(
        "/preferences",
        headers={"Authorization": "Bearer owner-token"},
    )
    assert loaded.status_code == 200
    assert loaded.json() == saved.json()

    sign_in("other@example.com")
    other = client.get(
        "/preferences",
        headers={"Authorization": "Bearer other-token"},
    )
    assert other.status_code == 200
    assert other.json()["updated_at"] is None
    assert other.json()["preferences"]["favourite_teams"] == []
    assert other.json()["preferences"]["preferred_markets"] == [
        "1x2", "double_chance", "btts", "over_under", "handicap",
    ]


def test_preferences_validate_and_bound_untrusted_values(api):
    client, _module, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer owner-token"}

    unsupported = client.put(
        "/preferences",
        headers=headers,
        json=_preferences(preferred_markets=["booking_code"]),
    )
    assert unsupported.status_code == 422

    oversized = client.put(
        "/preferences",
        headers=headers,
        json=_preferences(favourite_leagues=[f"L{i}" for i in range(51)]),
    )
    assert oversized.status_code == 422

    normalized = client.put(
        "/preferences",
        headers=headers,
        json=_preferences(
            favourite_leagues=[" E0 ", "E0", "not a league code!"],
            favourite_teams=[" Arsenal ", "Arsenal", "x" * 101],
        ),
    )
    assert normalized.status_code == 200
    assert normalized.json()["preferences"]["favourite_leagues"] == ["E0"]
    assert normalized.json()["preferences"]["favourite_teams"] == ["Arsenal"]


def _pool_pick(home: str, league: str) -> dict:
    return {
        "league": league,
        "league_name": league,
        "flag": "",
        "date": pd.Timestamp(datetime.now(timezone.utc) + timedelta(days=1)),
        "home": home,
        "away": f"{home} Opponent",
        "pick_team": home,
        "pick_label": "H",
        "market": "1X2",
        "selection": "H",
        "pick_prob": 0.8,
        "fair_odds": 1.25,
        "book_odds": None,
        "edge": 0.0,
        "confidence": 0.8,
        "expected_score": {"home": 2, "away": 0},
        "reasons": [],
    }


def test_account_filters_run_before_the_accumulator_tier_cap(api, monkeypatch):
    client, module, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer owner-token"}
    saved = client.put(
        "/preferences",
        headers=headers,
        json=_preferences(
            favourite_leagues=["E0"],
            favourite_teams=[],
            preferred_markets=["1x2"],
        ),
    )
    assert saved.status_code == 200

    # The free cap is three and the preferred rows deliberately sit after
    # three other-league rows. Capping first would return an empty pool.
    rows = [
        _pool_pick("Spain One", "SP1"),
        _pool_pick("Spain Two", "SP1"),
        _pool_pick("Spain Three", "SP1"),
        _pool_pick("England One", "E0"),
        _pool_pick("England Two", "E0"),
        _pool_pick("England Three", "E0"),
    ]
    monkeypatch.setattr(module, "rank_diverse_pool", lambda **_kwargs: list(rows))

    response = client.get("/picks/pool?mode=upcoming", headers=headers)
    assert response.status_code == 200
    assert response.json()["returned"] == 3
    assert [pick["league"] for pick in response.json()["picks"]] == ["E0"] * 3


def test_favourite_team_promotion_is_bounded_and_deterministic():
    from nigeria.preferences import filter_pick_preferences

    rows = [
        {"home": "Neutral 1", "away": "Other", "league": "E0", "market": "1X2"},
        {"home": "Neutral 2", "away": "Other", "league": "E0", "market": "1X2"},
        {"home": "Arsenal", "away": "Other", "league": "E0", "market": "1X2"},
        {"home": "Arsenal", "away": "Another", "league": "E0", "market": "1X2"},
        {"home": "Neutral 3", "away": "Other", "league": "E0", "market": "1X2"},
    ]
    preferences = _preferences(
        favourite_leagues=[], favourite_teams=["Arsenal"], preferred_markets=["1x2"],
    )
    ordered = filter_pick_preferences(rows, preferences, limit=3)

    # The ceiling of 40% of a three-pick allowance promotes two favourites;
    # the original ranking fills the rest and remains stable.
    assert [row["home"] for row in ordered[:3]] == [
        "Arsenal", "Arsenal", "Neutral 1",
    ]


def _seed_two_leagues() -> None:
    from nigeria.db import record_pick
    day = (datetime.now(timezone.utc) + timedelta(days=1)).date().isoformat()
    for league, home, label, market, prob in [
        ("E0", "Everton", "X2", "Double Chance", 0.86),
        ("E0", "Everton", "A", "1X2", 0.62),
        ("E2", "Bromley", "X2", "Double Chance", 0.83),
        ("E2", "Bromley", "O1.5", "Over/Under 1.5", 0.70),
    ]:
        record_pick(
            match_date=day, league=league, home=home, away=f"{home} Opponent",
            pick_label=label, pick_team=home, pick_prob=prob, confidence=prob,
            fair_odds=round(1 / prob, 2), market=market, selection=label,
        )


def _feed(api, **preferences):
    client, _module, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer owner-token"}
    body = _preferences(favourite_teams=[], **preferences)
    assert client.put("/preferences", headers=headers, json=body).status_code == 200
    _seed_two_leagues()
    return client.get("/picks?mode=upcoming&n=20", headers=headers).json()


def test_favourite_leagues_with_no_picks_widen_the_feed_and_say_so(api):
    """29 Dec 2026: a free account following 11 leagues on their winter break
    got 0 picks while a signed-out visitor got 3."""
    feed = _feed(api, favourite_leagues=["DNK", "AUT"], preferred_markets=["double_chance"])
    assert [(p["league"], p["market"]) for p in feed["picks"]] == [
        ("E0", "Double Chance"), ("E2", "Double Chance"),
    ]
    assert feed["preferences_widened"] == "leagues"


def test_a_market_we_never_publish_widens_to_everything(api):
    feed = _feed(api, favourite_leagues=[], preferred_markets=["correct_score"])
    assert feed["returned"] == 2
    assert feed["preferences_widened"] == "all"


def test_preferences_that_match_are_never_widened(api):
    feed = _feed(api, favourite_leagues=["E2"], preferred_markets=["double_chance"])
    assert [p["league"] for p in feed["picks"]] == ["E2"]
    assert feed["preferences_widened"] is None


def test_preferred_market_is_chosen_before_one_pick_per_match(api):
    """The match's strongest pick was kept first, so a reader who follows
    another market on it lost the match altogether."""
    feed = _feed(api, favourite_leagues=[], preferred_markets=["1x2", "over_under"])
    assert [(p["league"], p["market"]) for p in feed["picks"]] == [
        ("E2", "Over/Under 1.5"), ("E0", "1X2"),
    ]
    assert feed["preferences_widened"] is None


def test_the_accumulator_pool_widens_instead_of_emptying(api, monkeypatch):
    client, module, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer owner-token"}
    rows = [_pool_pick("Spain One", "SP1"), _pool_pick("England One", "E0")]
    monkeypatch.setattr(module, "rank_diverse_pool", lambda **_kwargs: list(rows))

    def pool(leagues):
        body = _preferences(favourite_leagues=leagues, favourite_teams=[], preferred_markets=["1x2"])
        assert client.put("/preferences", headers=headers, json=body).status_code == 200
        return client.get("/picks/pool?mode=upcoming", headers=headers).json()

    widened = pool(["DNK"])
    assert [p["league"] for p in widened["picks"]] == ["SP1", "E0"]
    assert widened["preferences_widened"] == "leagues"
    own = pool(["E0"])
    assert [p["league"] for p in own["picks"]] == ["E0"]
    assert own["preferences_widened"] is None


def test_the_picks_email_is_never_widened():
    """An email from a league the reader did not choose is worse than none."""
    import inspect
    from nigeria import picks_alert
    from nigeria.preferences import filter_pick_preferences

    assert "widen_pick_preferences" not in inspect.getsource(picks_alert)
    rows = [{"home": "A", "away": "B", "league": "E0", "market": "1X2"}]
    assert filter_pick_preferences(rows, _preferences(favourite_leagues=["DNK"]), limit=3) == []
