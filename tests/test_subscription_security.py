"""Subscription mutations must be owned by the verified caller."""

import pytest


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/pricing/quote?tier=silver&email=victim@example.com", None),
        ("get", "/subscribe/verify?reference=fake&email=victim@example.com", None),
        ("post", "/subscribe/checkout", {
            "email": "victim@example.com", "tier": "silver",
            "callback_url": "https://bankerai.ng/subscribe/callback",
        }),
        ("post", "/subscribe/crypto/checkout", {
            "email": "victim@example.com", "tier": "silver",
        }),
    ],
)
def test_payment_operations_require_verified_identity(api, method, path, payload):
    client, _, _ = api
    response = client.request(method, path, json=payload)
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/pricing/quote?tier=silver&email=victim@example.com", None),
        ("get", "/subscribe/verify?reference=fake&email=victim@example.com", None),
        ("post", "/subscribe/checkout", {
            "email": "victim@example.com", "tier": "silver",
            "callback_url": "https://bankerai.ng/subscribe/callback",
        }),
        ("post", "/subscribe/crypto/checkout", {
            "email": "victim@example.com", "tier": "silver",
        }),
    ],
)
def test_payment_operations_reject_another_accounts_email(api, method, path, payload):
    client, _, sign_in = api
    sign_in("caller@example.com")
    response = client.request(
        method, path, json=payload,
        headers={"Authorization": "Bearer verified"},
    )
    assert response.status_code == 403


def test_cancel_requires_verified_identity(api):
    client, _, _ = api

    response = client.post(
        "/subscribe/cancel",
        json={"email": "victim@example.com"},
    )

    assert response.status_code == 401


def test_cancel_rejects_another_accounts_email(api):
    client, _, sign_in = api
    sign_in("caller@example.com")

    response = client.post(
        "/subscribe/cancel",
        json={"email": "victim@example.com"},
        headers={"Authorization": "Bearer verified"},
    )

    assert response.status_code == 403


def test_cancel_owner_reaches_subscription_validation(api):
    client, _, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer verified"}
    client.post("/auth/ensure_user", json={}, headers=headers)

    response = client.post(
        "/subscribe/cancel",
        json={"email": "OWNER@example.com"},
        headers=headers,
    )

    # The authenticated owner has no active subscription in the isolated DB.
    # Reaching this error proves identity/ownership passed without touching
    # Paystack or another account.
    assert response.status_code == 400
    assert response.json()["detail"] == "no active subscription on file"


def test_crypto_status_requires_the_payment_owner(api):
    client, _, sign_in = api
    from nigeria.db import create_crypto_payment

    create_crypto_payment(
        payment_id="payment-owner-test",
        email="owner@example.com",
        tier="gold",
        coin="polygon/usdt",
        deposit_address="0x1111111111111111111111111111111111111111",
        expected_amount=10,
        nonce="secret",
    )

    assert client.get("/subscribe/crypto/status/payment-owner-test").status_code == 401

    sign_in("intruder@example.com")
    denied = client.get(
        "/subscribe/crypto/status/payment-owner-test",
        headers={"Authorization": "Bearer verified"},
    )
    assert denied.status_code == 403

    sign_in("owner@example.com")
    allowed = client.get(
        "/subscribe/crypto/status/payment-owner-test",
        headers={"Authorization": "Bearer verified"},
    )
    assert allowed.status_code == 200
    body = allowed.json()
    assert "/polygon/usdt/qrcode/" in body["qr_code_url"]
    assert body["coin_label"] == "USDT on Polygon"
    assert body["explorer_url"] is None


def test_transaction_explorer_is_chain_specific():
    from nigeria.cryptapi import transaction_explorer_url

    assert transaction_explorer_url("trc20/usdt", "abc") == "https://tronscan.org/#/transaction/abc"
    assert transaction_explorer_url("bep20/usdt", "abc") == "https://bscscan.com/tx/abc"
    assert transaction_explorer_url("polygon/usdt", "abc") == "https://polygonscan.com/tx/abc"
    assert transaction_explorer_url("erc20/usdt", "abc") == "https://etherscan.io/tx/abc"
    assert transaction_explorer_url("unknown/usdt", "abc") is None
