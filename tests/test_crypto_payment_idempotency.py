"""Crypto settlements grant one entitlement per authenticated transaction."""

import pytest

from nigeria.accounts import ensure_account_from_verified_identity
from nigeria.db import (
    create_crypto_payment,
    get_conn,
    get_crypto_payment,
)


@pytest.fixture(autouse=True)
def cryptapi_provider_signature(api, monkeypatch):
    """These settlement tests model an already authenticated provider call."""
    _, module, _ = api
    monkeypatch.setattr(
        module,
        "crypto_verify_callback_signature",
        lambda **_: True,
    )


def _payment(payment_id: str, *, email: str, nonce: str, address: str) -> None:
    ensure_account_from_verified_identity(email=email)
    create_crypto_payment(
        payment_id=payment_id,
        email=email,
        tier="silver",
        coin="bep20/usdt",
        deposit_address=address,
        expected_amount=5.0,
        nonce=nonce,
    )


def test_confirmed_callback_is_idempotent(api, monkeypatch):
    client, m, _ = api
    sent = []
    monkeypatch.setattr(m, "email_payment_confirmed", lambda **kw: sent.append(kw) or True)
    _payment(
        "crypto-payment-1",
        email="crypto@example.com",
        nonce="nonce-1",
        address="0x1111111111111111111111111111111111111111",
    )
    url = (
        "/subscribe/crypto/callback?payment_id=crypto-payment-1&nonce=nonce-1"
        "&value_coin=5&confirmations=1&txid_in=chain-tx-1"
    )

    assert client.get(url).status_code == 200
    first = get_crypto_payment("crypto-payment-1")
    assert client.get(url).status_code == 200
    second = get_crypto_payment("crypto-payment-1")

    assert first["status"] == second["status"] == "paid"
    assert first["entitlement_expires_at"] == second["entitlement_expires_at"]
    assert len(sent) == 1
    with get_conn() as c:
        assert c.execute(
            "SELECT count(*) FROM payment_transactions WHERE provider_reference=?",
            ("crypto:chain-tx-1",),
        ).fetchone()[0] == 1


def test_one_chain_transaction_cannot_settle_two_checkouts(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setattr(m, "email_payment_confirmed", lambda **kw: True)
    _payment(
        "crypto-payment-a",
        email="a@example.com",
        nonce="nonce-a",
        address="0x2222222222222222222222222222222222222222",
    )
    _payment(
        "crypto-payment-b",
        email="b@example.com",
        nonce="nonce-b",
        address="0x3333333333333333333333333333333333333333",
    )

    first = client.get(
        "/subscribe/crypto/callback?payment_id=crypto-payment-a&nonce=nonce-a"
        "&value_coin=5&confirmations=1&txid_in=shared-chain-tx"
    )
    second = client.get(
        "/subscribe/crypto/callback?payment_id=crypto-payment-b&nonce=nonce-b"
        "&value_coin=5&confirmations=1&txid_in=shared-chain-tx"
    )

    assert first.status_code == second.status_code == 200
    assert get_crypto_payment("crypto-payment-a")["status"] == "paid"
    assert get_crypto_payment("crypto-payment-b")["status"] == "pending"
    assert m.get_user_by_email("b@example.com")["tier"] == "free"
