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


def test_usdt_prices_are_the_agreed_international_rates():
    """Set deliberately, not converted from Naira.

    Pinned so a later edit to the NGN tiers does not silently drag these
    with it: they are separate decisions about separate markets.
    """
    import nigeria.cryptapi as c
    assert c.TIER_PRICES_USDT == {"silver": 5.0, "gold": 10.0, "diamond": 15.0}


def test_every_tier_clears_every_offered_chain_minimum(monkeypatch):
    """No tier may be unpayable on a network we offer.

    This is the failure that stranded eight payments: a tier priced below
    the chain's minimum transaction still issues a deposit address and
    still polls, for ever.
    """
    c = _multi(monkeypatch, "bep20/usdt,polygon/usdt", "bep20/usdt")
    MINIMUMS = {"bep20/usdt": 1.0, "polygon/usdt": 0.5}
    for coin, minimum in MINIMUMS.items():
        for tier, amount in c.TIER_PRICES_USDT.items():
            assert amount >= minimum, (
                f"{tier} at {amount} USDT is below {coin}'s {minimum} minimum"
            )


def test_tier_prices_clear_the_chain_minimum(monkeypatch):
    """Every sellable tier must be payable on the configured chain.

    TRC-20's 10 USDT minimum was above Silver and Gold when they were priced
    at 2 and 5 USDT, which is why eight payment attempts from six users hung
    for ever. Prices are now 5/10/15, so Gold would scrape past that floor —
    but Silver still would not, and the floor was never the reason to stay.
    Documented here as the reason the chain moved, not as a preference.
    """
    c = _mod(monkeypatch, EVM, "bep20/usdt")
    prices = c.TIER_PRICES_USDT
    assert prices["silver"] < 10, "Silver is payable on TRC-20; the move was unnecessary"
    # BEP-20's minimum is 1.00; every tier must clear it.
    assert min(prices.values()) >= 1.0, (
        "a tier is priced below the BEP-20 minimum transaction"
    )


# ---------------------------------------------------------------------------
# Offering more than one network
# ---------------------------------------------------------------------------
def _multi(monkeypatch, coins: str, default: str, address: str = EVM):
    monkeypatch.setenv("CRYPTAPI_WALLET_ADDRESS", address)
    monkeypatch.setenv("CRYPTAPI_COINS", coins)
    monkeypatch.setenv("CRYPTAPI_COIN", default)
    import nigeria.cryptapi as c
    return importlib.reload(c)


def test_a_network_we_do_not_offer_is_rejected(monkeypatch):
    """The coin string goes straight into the CryptAPI URL that issues the
    deposit address, so it is validated rather than trusted."""
    c = _multi(monkeypatch, "bep20/usdt,polygon/usdt", "bep20/usdt")
    assert c.resolve_coin("polygon/usdt") == "polygon/usdt"
    with pytest.raises(ValueError):
        c.resolve_coin("trc20/usdt")
    with pytest.raises(ValueError):
        c.resolve_coin("../../etc/passwd")


def test_omitting_the_network_picks_the_first_enabled(monkeypatch):
    c = _multi(monkeypatch, "bep20/usdt,polygon/usdt", "bep20/usdt")
    assert c.resolve_coin(None) == "bep20/usdt"


def test_both_evm_chains_share_one_wallet(monkeypatch):
    """The reason offering two networks costs nothing in key management."""
    c = _multi(monkeypatch, "bep20/usdt,polygon/usdt", "bep20/usdt")
    assert c._receiving_address("bep20/usdt") == EVM
    assert c._receiving_address("polygon/usdt") == EVM


def test_every_offered_network_has_a_human_label(monkeypatch):
    """A customer picks a network in their wallet, not a chain slug.

    Choosing the wrong one is the most common way a crypto payment is lost,
    so every chain we offer must be nameable in words.
    """
    c = _multi(monkeypatch, "bep20/usdt,polygon/usdt", "bep20/usdt")
    for coin in c.ENABLED_COINS:
        label = c.coin_label(coin)
        assert label and label != coin, f"{coin} has no human-readable label"


def test_payability_is_decided_per_network(monkeypatch):
    """The same tier can be payable on one chain and impossible on another.

    Silver is 5 USDT. Tron's minimum is 10, BEP-20's is 1. This is the whole
    reason the chain moved, so it is asserted rather than assumed.
    """
    c = _multi(monkeypatch, "trc20/usdt,bep20/usdt", "bep20/usdt", address=TRON)
    minimums = {"trc20/usdt": 10.0, "bep20/usdt": 1.0}
    monkeypatch.setattr(c, "minimum_transaction_coin", lambda coin=None: minimums[coin])
    silver = c.TIER_PRICES_USDT["silver"]
    assert c.unpayable_reason(silver, "trc20/usdt") is not None
    assert c.unpayable_reason(silver, "bep20/usdt") is None
