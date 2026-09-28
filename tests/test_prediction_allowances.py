"""Server-enforced Match Predictor allowance ladder."""
from datetime import datetime, timedelta, timezone

from nigeria.config import ANONYMOUS_PREDICTS_PER_DAY, TIERS

FIXTURE = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}


def _pairs(client, n):
    teams = client.get("/teams", params={"league": "E0"}).json()
    return [
        {"league": "E0", "home": teams[i // (len(teams) - 1)],
         "away": teams[(i % (len(teams) - 1)) + 1]}
        for i in range(n)
    ]


def test_allowance_catalog_is_strictly_increasing():
    assert [TIERS[name]["predicts_per_day"] for name in ("Free", "Silver", "Gold", "Diamond")] == [5, 10, 30, 100]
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


def test_each_paid_plan_enforces_its_own_cap_and_upgrade(api, net):
    import nigeria.db as db
    client, _, sign_in = api
    for tier, next_tier in (("silver", "Gold"), ("gold", "Diamond"), ("diamond", None)):
        email = f"{tier}@example.com"
        sign_in(email)
        headers = {"Authorization": "Bearer t", **net()}
        client.post("/auth/ensure_user", json={}, headers=headers)
        db.update_user_tier(email=email, tier=tier)
        limit = TIERS[tier.title()]["predicts_per_day"]
        for i in range(limit):
            assert db.claim_prediction_usage(identity=email, fixture_key=f"seed-{i}", daily_limit=limit)["ok"]
        wall = client.post("/predict", json=FIXTURE, headers=headers)
        assert wall.status_code == 429
        detail = wall.json()["detail"]
        assert detail["daily_limit"] == limit
        assert detail["upgrade_tier"] == next_tier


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
