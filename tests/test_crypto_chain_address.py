"""A wallet must match the chain it collects on.

CryptAPI forwards collected funds to whatever address we hand it. It does
not check that the address belongs to the chain we are collecting on, so
changing CRYPTAPI_COIN without changing CRYPTAPI_WALLET_ADDRESS does not
fail loudly — it forwards real customer payments to an address on the wrong
network, where they cannot be recovered.

This matters right now: the only wallet configured in production is a Tron
address, and moving off TRC-20 is required because its 10 USDT minimum is
above the Silver ($2) and Gold ($5) tier prices. Both variables have to
change together, and this is what makes "together" enforced rather than
remembered.
"""
import importlib
import os

import pytest

TRON = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE"          # 34 chars, T-prefixed
EVM = "0x" + "a" * 40                                 # 42 chars, 0x-prefixed


def _mod(monkeypatch, address: str, coin: str):
    monkeypatch.setenv("CRYPTAPI_WALLET_ADDRESS", address)
    monkeypatch.setenv("CRYPTAPI_COIN", coin)
    import nigeria.cryptapi as c
    return importlib.reload(c)


@pytest.mark.parametrize("coin", ["bep20/usdt", "erc20/usdt", "polygon/usdt"])
def test_tron_wallet_is_refused_on_evm_chains(monkeypatch, coin):
    c = _mod(monkeypatch, TRON, coin)
    assert c.address_chain_mismatch() is not None
    with pytest.raises(RuntimeError):
        c._receiving_address()


def test_evm_wallet_is_refused_on_tron(monkeypatch):
    c = _mod(monkeypatch, EVM, "trc20/usdt")
    assert c.address_chain_mismatch() is not None
    with pytest.raises(RuntimeError):
        c._receiving_address()


@pytest.mark.parametrize("address,coin", [
    (TRON, "trc20/usdt"),
    (EVM, "bep20/usdt"),
    (EVM, "polygon/usdt"),
])
def test_matching_pairs_are_allowed(monkeypatch, address, coin):
    c = _mod(monkeypatch, address, coin)
    assert c.address_chain_mismatch() is None
    assert c._receiving_address() == address


def test_unknown_chain_is_not_blocked(monkeypatch):
    """Unknown is not the same as wrong."""
    c = _mod(monkeypatch, EVM, "somechain/usdt")
    assert c.address_chain_mismatch() is None


def test_tier_prices_clear_the_chain_minimum(monkeypatch):
    """Every sellable tier must be payable on the configured chain.

    TRC-20's 10 USDT minimum is above Silver (2) and Gold (5), which is why
    eight payment attempts from six users hung for ever. Documented here as
    the reason the chain has to move, not just as a preference.
    """
    c = _mod(monkeypatch, EVM, "bep20/usdt")
    prices = c.TIER_PRICES_USDT
    assert prices["silver"] < 10, "Silver would be unpayable on TRC-20"
    assert prices["gold"] < 10, "Gold would be unpayable on TRC-20"
    # BEP-20's minimum is 1.00; every tier must clear it.
    assert min(prices.values()) >= 1.0, (
        "a tier is priced below the BEP-20 minimum transaction"
    )
