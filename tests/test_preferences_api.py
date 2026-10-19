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
