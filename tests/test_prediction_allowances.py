"""The prediction ladder: anonymous < free < paid.

These exist because the allowances were once written in four places — config,
the API, the tier catalogue and the copy on the page — and raising one of them
silently left the others behind. A user was shown "25 daily predictions" while
the server enforced 40, and the predictor promised "5 a day" from a hardcoded
string that no longer had to agree with anything.

So the assertions below deliberately read the expected numbers from
nigeria/config.py rather than restating them. A test that hardcodes 2 and 5
would pass happily on the day someone changes the config and forgets the UI —
which is the exact failure it is supposed to catch.
"""
import json

from nigeria.config import ANONYMOUS_PREDICTS_PER_DAY, TIERS

FIXTURE = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}
FREE_PREDICTS = TIERS["Free"]["predicts_per_day"]


def test_anonymous_gets_its_allowance_then_the_wall(api, net):
    client, m, _ = api
    headers = net()

    for i in range(ANONYMOUS_PREDICTS_PER_DAY):
        r = client.post("/predict", json=FIXTURE, headers=headers)
        assert r.status_code == 200, f"anonymous call {i + 1} should have been allowed"

    r = client.post("/predict", json=FIXTURE, headers=headers)
    assert r.status_code == 401
    detail = r.json()["detail"]
    assert detail["error"] == "login_required"
    assert detail["used_today"] == ANONYMOUS_PREDICTS_PER_DAY
    assert detail["daily_limit"] == ANONYMOUS_PREDICTS_PER_DAY


def test_the_wall_states_what_an_account_actually_buys(api, net):
    """The number in the signup prompt comes from here.

    The component renders `upgrade_limit`; if the server stops sending it, the
    page falls back to its mirrored constant and can drift out of step with
    what the server enforces. Catch that here rather than on the page.
    """
    client, m, _ = api
    headers = net()
    for _ in range(ANONYMOUS_PREDICTS_PER_DAY + 1):
        r = client.post("/predict", json=FIXTURE, headers=headers)

    detail = r.json()["detail"]
    assert detail["upgrade_limit"] == FREE_PREDICTS
    assert str(FREE_PREDICTS) in detail["message"]
    assert detail["login_url"] == "/login"


def test_retrying_after_the_wall_does_not_get_through(api, net):
    client, m, _ = api
    headers = net()
    for _ in range(ANONYMOUS_PREDICTS_PER_DAY):
        client.post("/predict", json=FIXTURE, headers=headers)

    codes = [client.post("/predict", json=FIXTURE, headers=headers).status_code
             for _ in range(3)]
    assert codes == [401, 401, 401]


def test_one_network_does_not_spend_anothers_allowance(api, net):
    """Two visitors behind different networks are two visitors."""
    client, m, _ = api
    first, second = net(), net()

    for _ in range(ANONYMOUS_PREDICTS_PER_DAY + 1):
        client.post("/predict", json=FIXTURE, headers=first)

    assert client.post("/predict", json=FIXTURE, headers=second).status_code == 200


def test_free_account_gets_exactly_its_configured_allowance(api, net):
    client, m, sign_in = api
    sign_in("free-user@example.com")
    headers = {"Authorization": "Bearer t", **net()}
    client.post("/auth/ensure_user", json={}, headers=headers)

    for i in range(FREE_PREDICTS):
        r = client.post("/predict", json=FIXTURE, headers=headers)
        assert r.status_code == 200, f"free call {i + 1} should have been allowed"

    r = client.post("/predict", json=FIXTURE, headers=headers)
    assert r.status_code == 429
    detail = r.json()["detail"]
    assert detail["error"] == "predict_limit_reached"
    assert detail["daily_limit"] == FREE_PREDICTS
    assert detail["upgrade_url"].startswith("/subscribe/")


def test_signing_up_is_worth_more_than_staying_anonymous(api, net):
    """The whole point of the ladder. Guarded in config by an assert; asserted
    here too, because the assert only fires at import and a test that reads the
    live numbers documents *why* it exists."""
    assert ANONYMOUS_PREDICTS_PER_DAY < FREE_PREDICTS


def test_paying_tiers_are_not_capped(api, net):
    client, m, sign_in = api
    from nigeria.db import update_user_tier

    for tier in ("silver", "gold", "diamond"):
        email = f"{tier}-user@example.com"
        sign_in(email)
        headers = {"Authorization": "Bearer t", **net()}
        client.post("/auth/ensure_user", json={}, headers=headers)
        update_user_tier(email=email, tier=tier)

        codes = [client.post("/predict", json=FIXTURE, headers=headers).status_code
                 for _ in range(FREE_PREDICTS + 3)]
        assert set(codes) == {200}, f"{tier} was capped: {codes}"
