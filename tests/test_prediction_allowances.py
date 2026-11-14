"""Server-enforced Match Predictor allowance ladder."""
from datetime import datetime, timedelta, timezone

from nigeria.config import ANONYMOUS_PREDICTS_PER_DAY, TIERS

FIXTURE = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}


def _pairs(client, n, league="E0"):
    teams = client.get("/teams", params={"league": league}).json()
    return [
        {"league": league, "home": teams[i // (len(teams) - 1)],
         "away": teams[(i % (len(teams) - 1)) + 1]}
        for i in range(n)
    ]


def test_allowance_catalog_matches_the_published_plan_shape():
    # Daily totals, not per-league. The predictor offers 44 competitions, so
    # a per-league cap of 10 is up to 440 analyses a day — more than Gold's
    # whole allowance, which removes the reason to upgrade from Silver.
    assert [TIERS[name]["predicts_per_day"] for name in ("Free", "Silver", "Gold", "Diamond")] == [5, 20, 60, None]
    assert [TIERS[name]["predicts_scope"] for name in ("Free", "Silver", "Gold", "Diamond")] == [
        "daily", "daily", "daily", "unlimited",
    ]
    # Each paid tier must beat the one below it, or the ladder sells nothing.
    paid = [TIERS[n]["predicts_per_day"] for n in ("Free", "Silver", "Gold")]
    assert paid == sorted(paid) and len(set(paid)) == len(paid)
    assert TIERS["Diamond"]["predicts_per_day"] is None
    assert ANONYMOUS_PREDICTS_PER_DAY < TIERS["Free"]["predicts_per_day"]


def test_anonymous_unique_matches_hit_wall_but_reopen_is_free(api, net):
    client, _, _ = api
    headers = net()
    pairs = _pairs(client, ANONYMOUS_PREDICTS_PER_DAY + 1)
    for fixture in pairs[:ANONYMOUS_PREDICTS_PER_DAY]:
        assert client.post("/predict", json=fixture, headers=headers).status_code == 200
    reopened = client.post("/predict", json=pairs[0], headers=headers)
    assert reopened.status_code == 200
    assert reopened.json()["already_counted"] is True
    assert reopened.json()["used_today"] == ANONYMOUS_PREDICTS_PER_DAY
    wall = client.post("/predict", json=pairs[-1], headers=headers)
    assert wall.status_code == 401
    assert wall.json()["detail"]["error"] == "login_required"


def test_failed_prediction_does_not_consume_allowance(api, net):
    client, _, _ = api
    headers = net()
    failed = client.post("/predict", json={"league": "E0", "home": "Not A Club", "away": "Chelsea"}, headers=headers)
    assert failed.status_code == 404
    successful = client.post("/predict", json=FIXTURE, headers=headers)
    assert successful.status_code == 200
    assert successful.json()["used_today"] == 1


def test_free_account_gets_five_unique_analyses(api, net):
    client, _, sign_in = api
    email = "free-user@example.com"
    sign_in(email)
    headers = {"Authorization": "Bearer t", **net()}
    client.post("/auth/ensure_user", json={}, headers=headers)
    pairs = _pairs(client, TIERS["Free"]["predicts_per_day"] + 1)
    for fixture in pairs[:-1]:
        assert client.post("/predict", json=fixture, headers=headers).status_code == 200
    wall = client.post("/predict", json=pairs[-1], headers=headers)
    assert wall.status_code == 429
    assert wall.json()["detail"]["upgrade_tier"] == "Silver"


def test_silver_and_gold_share_one_daily_cap_across_all_leagues(api, net):
    """One allowance for the whole day, not one per competition.

    Per-league was the first shape and it did not limit anything: the
    predictor offers 44 competitions, so Silver at 10 per league was up to
    440 analyses a day — more than Gold's entire allowance. The ladder
    inverted and there was no reason to upgrade. It also meant 44 counters
    to explain, and being blocked in one league while free in another.
    """
    import nigeria.db as db
    client, _, sign_in = api
    for tier, next_tier in (("silver", "Gold"), ("gold", "Diamond")):
        email = f"{tier}@example.com"
        sign_in(email)
        headers = {"Authorization": "Bearer t", **net()}
        client.post("/auth/ensure_user", json={}, headers=headers)
        db.update_user_tier(email=email, tier=tier)
        limit = TIERS[tier.title()]["predicts_per_day"]
        me = client.get("/me", params={"email": email}, headers=headers).json()
        assert me["entitlements"]["version"] == 1
        assert me["entitlements"]["predictor"]["daily_limit"] == limit
        assert me["entitlements"]["predictor"]["scope"] == "daily"
        assert me["entitlements"]["predictor"]["per_league_limit"] is None

        for i in range(limit):
            assert db.claim_prediction_usage(
                identity=email, fixture_key=f"seed-{i}", daily_limit=limit,
                scope_key=None,
            )["ok"]

        wall = client.post("/predict", json=FIXTURE, headers=headers)
        assert wall.status_code == 429
        detail = wall.json()["detail"]
        assert detail["daily_limit"] == limit
        assert detail["upgrade_tier"] == next_tier
        assert detail["allowance_scope"] == "daily"
        assert detail["allowance_league"] is None

        # A different competition does NOT hand back a fresh allowance —
        # that is the whole difference from the per-league shape.
        other = _pairs(client, 1, league="D1")[0]
        blocked = client.post("/predict", json=other, headers=headers)
        assert blocked.status_code == 429, (
            "switching competition reset the cap; the allowance is daily"
        )


def test_diamond_predictor_is_unlimited(api, net):
    import nigeria.db as db
    client, _, sign_in = api
    email = "diamond@example.com"
    sign_in(email)
    headers = {"Authorization": "Bearer t", **net()}
    client.post("/auth/ensure_user", json={}, headers=headers)
    db.update_user_tier(email=email, tier="diamond")
    me = client.get("/me", params={"email": email}, headers=headers).json()
    assert me["entitlements"]["predictor"]["used_today"] is None
    assert me["entitlements"]["predictor"]["daily_limit"] is None
    assert me["entitlements"]["predictor"]["scope"] == "unlimited"

    # Seed far beyond the old 100/day cap. It must not block Diamond now.
    for i in range(125):
        assert db.claim_prediction_usage(
            identity=email, fixture_key=f"seed-{i}", daily_limit=10_000,
        )["ok"]
    result = client.post("/predict", json=FIXTURE, headers=headers)
    assert result.status_code == 200
    assert result.json()["daily_limit"] is None
    assert result.json()["allowance_scope"] == "unlimited"


def test_existing_paid_account_can_be_grandfathered(api, net):
    import nigeria.db as db
    client, _, sign_in = api
    email = "existing-silver@example.com"
    sign_in(email)
    headers = {"Authorization": "Bearer t", **net()}
    client.post("/auth/ensure_user", json={}, headers=headers)
    db.update_user_tier(email=email, tier="silver")
    until = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
    with db.get_conn() as c:
        c.execute("UPDATE users SET predict_limit_exempt_until = ? WHERE email = ?", (until, email))
    r = client.post("/predict", json=FIXTURE, headers=headers)
    assert r.status_code == 200
    assert r.json()["daily_limit"] is None
    assert r.json()["grandfathered_until"] == until
