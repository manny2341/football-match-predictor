"""USDT payments must not be offered below the chain's minimum.

THE BUG THIS PINS DOWN

CRYPTAPI_COIN was hardcoded to trc20/usdt under a comment claiming Tron had
"the lowest fees" and "~$0.30 network fees". CryptAPI's own /info/ endpoint
reports a minimum transaction of 10.00 USDT on that chain. Silver at $2 and
Gold at $5 are below the floor, so CryptAPI issues a deposit address and then
never settles it. The payment page polls for ever and says nothing is wrong.

Eight attempts by six users, every one Silver, every one stuck pending. The
money was never at risk — the chain showed no incoming transactions — but the
customer's time and trust were.
"""
import pytest

import nigeria.cryptapi as k


@pytest.fixture
def fixed_minimum(monkeypatch):
    """Pin the minimum so the test does not depend on a live API."""
    def _set(value):
        monkeypatch.setattr(k, "minimum_transaction_coin", lambda coin=None: value)
    return _set


def test_an_amount_below_the_minimum_is_refused(fixed_minimum):
    fixed_minimum(10.0)
    assert k.unpayable_reason(2.0) is not None
    assert k.unpayable_reason(5.0) is not None


def test_an_amount_at_or_above_the_minimum_is_allowed(fixed_minimum):
    fixed_minimum(10.0)
    assert k.unpayable_reason(10.0) is None
    assert k.unpayable_reason(15.0) is None


def test_the_reason_names_both_numbers(fixed_minimum):
    """The message reaches a customer. "Unavailable" with no figures invites a
    support ticket; the minimum and the price together answer it."""
    fixed_minimum(10.0)
    msg = k.unpayable_reason(2.0)
    assert "10" in msg and "2" in msg


def test_an_unreachable_cryptapi_does_not_block_checkout(fixed_minimum):
    """Fails open. The defect being guarded against is a permanent
    mispricing, not a transient outage, so a third party being down must not
    take payments down with it."""
    fixed_minimum(None)
    assert k.unpayable_reason(2.0) is None


def test_checkout_refuses_instead_of_issuing_a_dead_address(api, monkeypatch):
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "cryptapi_configured", lambda: True)
    monkeypatch.setattr(k, "minimum_transaction_coin", lambda coin=None: 10.0)

    created = []
    monkeypatch.setattr(k, "create_payment_address",
                        lambda *a, **kw: created.append(a or kw) or
                        {"address_in": "x", "address_out": "y", "callback_url": "z"})

    r = client.post("/subscribe/crypto/checkout",
                    json={"email": "buyer@example.com", "tier": "silver"})
    assert r.status_code == 503
    assert "minimum" in r.json()["detail"].lower()
    assert created == [], "a deposit address was created for an unpayable amount"


def test_a_payable_tier_still_reaches_checkout(api, monkeypatch):
    """The guard must not block the tier that does clear the minimum."""
    client, m, sign_in = api
    sign_in("buyer@example.com")
    monkeypatch.setattr(m, "cryptapi_configured", lambda: True)
    monkeypatch.setattr(k, "minimum_transaction_coin", lambda coin=None: 10.0)
    r = client.post("/subscribe/crypto/checkout",
                    json={"email": "buyer@example.com", "tier": "diamond"})
    assert r.status_code != 503


def test_limits_endpoint_reports_what_the_ui_needs(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setattr(k, "minimum_transaction_coin", lambda coin=None: 10.0)
    d = client.get("/subscribe/crypto/limits").json()
    assert d["minimum_usdt"] == 10.0
    assert d["tiers"]["silver"]["payable"] is False
    assert d["tiers"]["diamond"]["payable"] is True


def test_the_wallet_address_is_chain_agnostic(monkeypatch):
    """Switching chains must not require editing a TRC-20-named variable.

    The address here is a full EVM address paired with an EVM chain. It used
    to be the placeholder "0xabc" against the default TRC-20 chain, which is
    two things a real deployment can never be: too short to be an address at
    all, and on the wrong network for the chain being collected on. That now
    fails the chain/address check in test_crypto_chain_address.py, which is
    the check that stops customer funds being forwarded to an address on a
    network that cannot receive them.

    The intent of this test is unchanged: CRYPTAPI_WALLET_ADDRESS is read in
    preference to the TRC-20-specific name, so switching chains does not mean
    editing a variable named after the chain being left behind.
    """
    addr = "0x" + "b" * 40
    monkeypatch.delenv("CRYPTAPI_USDT_TRC20_ADDRESS", raising=False)
    monkeypatch.setenv("CRYPTAPI_WALLET_ADDRESS", addr)
    monkeypatch.setenv("CRYPTAPI_COIN", "bep20/usdt")
    import importlib
    importlib.reload(k)
    assert k.is_configured()
    assert k._receiving_address() == addr
