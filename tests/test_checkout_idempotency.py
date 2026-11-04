"""Idempotency-Key on the two checkout-start endpoints.

A double tap, a retry after a dropped connection on a Nigerian mobile network,
or the same request landing on two Railway replicas must not open a second
Paystack transaction or issue a second USDT deposit address. The client-side
`checkoutInFlight` lock stops a double tap in one tab. It cannot stop a retry
whose first response was lost, so the guarantee has to live on the server.

These tests pin:

  * the same key twice makes one provider call and returns the same body
  * the same key with a different body is 409, and makes no provider call
  * no key is exactly the old behaviour
  * a failure is never replayed: a retry with the same key starts again
  * a key belongs to one account and one route
"""
from datetime import datetime, timedelta, timezone
import uuid

import pytest

import nigeria.cryptapi as k
import nigeria.db as db

BUYER = "buyer@example.com"


def _key() -> str:
    return str(uuid.uuid4())


def _headers(key: str | None = None) -> dict:
    h = {"Authorization": "Bearer token"}
    if key is not None:
        h["Idempotency-Key"] = key
    return h


# ---- Paystack ----------------------------------------------------------------

@pytest.fixture
def paystack(api, monkeypatch):
    client, m, sign_in = api
    sign_in(BUYER)
    monkeypatch.setattr(m, "paystack_configured", lambda: True)
    calls = []
    failures = []

    def initialize(**kwargs):
        calls.append(kwargs)
        if failures:
            raise failures.pop(0)
        return {
            "authorization_url": f"https://checkout.test/{kwargs['reference']}",
            "reference": kwargs["reference"],
            "access_code": "access",
        }

    monkeypatch.setattr(m, "initialize_transaction", initialize)
    return client, m, sign_in, calls, failures


def _paystack(client, key=None, *, tier="silver", email=BUYER):
    return client.post(
        "/subscribe/checkout",
        headers=_headers(key),
        json={
            "email": email,
            "tier": tier,
            "callback_url": "https://bankerai.ng/subscribe/callback",
            "recurring": False,
        },
    )


def test_paystack_same_key_twice_is_one_transaction_and_the_same_body(paystack):
    client, _, _, calls, _ = paystack
    key = _key()
    first = _paystack(client, key)
    second = _paystack(client, key)
    assert first.status_code == 200
    assert second.status_code == 200
    # Without the key the second call is answered by the checkout reservation
    # with `"resumed": true`. With it, the repeat is the first body verbatim.
    assert second.json() == first.json()
    assert len(calls) == 1


def test_paystack_same_key_with_a_different_tier_is_refused(paystack):
    client, _, _, calls, _ = paystack
    key = _key()
    assert _paystack(client, key, tier="silver").status_code == 200
    r = _paystack(client, key, tier="gold")
    assert r.status_code == 409
    assert "different plan" in r.json()["detail"]
    assert len(calls) == 1


def test_paystack_without_a_key_is_unchanged(paystack):
    client, _, _, calls, _ = paystack
    first = _paystack(client)
    second = _paystack(client)
    assert first.status_code == 200
    assert second.status_code == 200
    # The pre-existing behaviour: the open checkout is resumed, not duplicated.
    assert second.json()["resumed"] is True
    assert second.json()["authorization_url"] == first.json()["authorization_url"]
    assert len(calls) == 1


def test_paystack_failed_attempt_is_not_replayed(paystack):
    client, _, _, calls, failures = paystack
    key = _key()
    failures.append(RuntimeError("paystack timed out"))
    first = _paystack(client, key)
    assert first.status_code == 502
    retry = _paystack(client, key)
    assert retry.status_code == 200
    assert retry.json()["authorization_url"].startswith("https://checkout.test/")
    assert len(calls) == 2


def test_a_malformed_key_is_rejected_before_any_checkout(paystack):
    client, _, _, calls, _ = paystack
    r = _paystack(client, "not-a-uuid")
    assert r.status_code == 400
    assert calls == []


def test_a_key_in_flight_is_not_started_twice(paystack):
    """Two replicas holding the same key: the second waits, it does not race."""
    client, m, _, calls, _ = paystack
    key = _key()
    # Stand in for the first request having claimed the key and not finished.
    import hashlib
    key_hash = hashlib.sha256(
        f"/subscribe/checkout\n{BUYER}\n{key}".encode()).hexdigest()
    body = {
        "email": BUYER, "tier": "silver",
        "callback_url": "https://bankerai.ng/subscribe/callback",
        "recurring": False,
    }
    fingerprint = hashlib.sha256(
        m._json.dumps(m.SubscribeRequest(**body).model_dump(mode="json"),
                      sort_keys=True).encode()).hexdigest()
    assert db.claim_checkout_idempotency_key(
        key_hash=key_hash, email=BUYER, route="/subscribe/checkout",
        fingerprint=fingerprint, window_seconds=900, lease_seconds=120,
    )["state"] == "acquired"

    r = _paystack(client, key)
    assert r.status_code == 409
    assert "still being set up" in r.json()["detail"]
    assert calls == []


def test_a_key_is_scoped_to_its_owner(paystack):
    """Another account presenting the same key gets its own checkout, never
    the first account's payment link."""
    client, _, sign_in, calls, _ = paystack
    key = _key()
    mine = _paystack(client, key)
    sign_in("other@example.com")
    theirs = _paystack(client, key, email="other@example.com")
    assert mine.status_code == 200 and theirs.status_code == 200
    assert theirs.json()["reference"] != mine.json()["reference"]
    assert len(calls) == 2


def test_a_key_expires_after_the_window(paystack):
    client, m, _, calls, _ = paystack
    key = _key()
    first = _paystack(client, key)
    assert first.status_code == 200
    old = (datetime.now(timezone.utc)
           - timedelta(seconds=m.CHECKOUT_IDEMPOTENCY_WINDOW_SECONDS + 60)
           ).isoformat(timespec="seconds")
    with db.get_conn() as c:
        c.execute("UPDATE checkout_idempotency_keys SET created_at = ?", (old,))
    # The open Paystack checkout is still resumed by the reservation, so this
    # is a resume, not a replay of the stored body, and no new transaction.
    again = _paystack(client, key)
    assert again.status_code == 200
    assert again.json().get("resumed") is True
    assert len(calls) == 1
    with db.get_conn() as c:
        rows = c.execute("SELECT created_at FROM checkout_idempotency_keys").fetchall()
    assert [r["created_at"] for r in rows] != [old], "the expired row was not pruned"


# ---- CryptAPI ----------------------------------------------------------------

@pytest.fixture
def crypto(api, monkeypatch):
    client, m, sign_in = api
    sign_in(BUYER)
    monkeypatch.setattr(m, "cryptapi_configured", lambda: True)
    monkeypatch.setattr(k, "minimum_transaction_coin", lambda coin=None: 1.0)
    calls = []
    failures = []

    def create_address(**kwargs):
        calls.append(kwargs)
        if failures:
            raise failures.pop(0)
        n = len(calls)
        return {"address_in": f"TAddr{n:030d}", "address_out": "out",
                "callback_url": "cb"}

    monkeypatch.setattr(m, "crypto_create_address", create_address)
    return client, m, calls, failures


def _crypto(client, key=None, *, tier="diamond"):
    return client.post(
        "/subscribe/crypto/checkout",
        headers=_headers(key),
        json={"email": BUYER, "tier": tier},
    )


def test_crypto_same_key_twice_is_one_address_and_the_same_body(crypto):
    client, _, calls, _ = crypto
    key = _key()
    first = _crypto(client, key)
    second = _crypto(client, key)
    assert first.status_code == 200, first.text
    assert second.json() == first.json()
    assert len(calls) == 1
    assert db.get_crypto_payment(first.json()["payment_id"]) is not None


def test_crypto_same_key_with_a_different_tier_is_refused(crypto):
    client, _, calls, _ = crypto
    key = _key()
    assert _crypto(client, key, tier="diamond").status_code == 200
    r = _crypto(client, key, tier="gold")
    assert r.status_code == 409
    assert len(calls) == 1


def test_crypto_without_a_key_is_unchanged(crypto):
    """Before this change every crypto checkout issued a new address. A client
    that sends no key still gets exactly that."""
    client, _, calls, _ = crypto
    first = _crypto(client)
    second = _crypto(client)
    assert first.status_code == 200 and second.status_code == 200
    assert first.json()["payment_id"] != second.json()["payment_id"]
    assert len(calls) == 2


def test_crypto_failed_attempt_is_not_replayed(crypto):
    client, _, calls, failures = crypto
    key = _key()
    failures.append(RuntimeError("cryptapi down"))
    assert _crypto(client, key).status_code == 502
    retry = _crypto(client, key)
    assert retry.status_code == 200
    assert len(calls) == 2


def test_the_same_key_on_the_other_route_is_independent(paystack, crypto):
    """A key is scoped to its route, so one attempt id reused across the two
    payment methods cannot hand a Paystack body to a crypto request."""
    client, _, _, paystack_calls, _ = paystack
    _, _, crypto_calls, _ = crypto
    key = _key()
    assert _paystack(client, key).status_code == 200
    r = _crypto(client, key)
    assert r.status_code == 200
    assert "payment_id" in r.json()
    assert len(paystack_calls) == 1 and len(crypto_calls) == 1


# ---- schema ------------------------------------------------------------------

def test_the_table_exists_in_both_dialects():
    for schema in (db.SCHEMA_SQLITE, db.SCHEMA_POSTGRES):
        assert "CREATE TABLE IF NOT EXISTS checkout_idempotency_keys" in schema


def test_the_raw_key_is_never_stored(paystack):
    client, _, _, _, _ = paystack
    key = _key()
    assert _paystack(client, key).status_code == 200
    with db.get_conn() as c:
        rows = [dict(r) for r in c.execute("SELECT * FROM checkout_idempotency_keys")]
    assert len(rows) == 1
    assert all(key not in str(v) for v in rows[0].values())
