"""The client must not carry its own copy of a price or a chain.

The USDT button on the subscribe page read:

    `Pay with USDT · ${tier.key === "silver" ? "$2" : ...} (TRC-20)`

Three hardcoded prices and a hardcoded network, none of which the server
was consulted about. When the USDT tiers moved to 5/10/15 and collection
moved to BEP-20 and Polygon, that button still advertised $2 on TRC-20 for
Silver — a price we would not charge, on a network we no longer collect on.
A customer would have been quoted $2 and asked for $5.

nigeria/pricing.py already states the rule for Naira: "The browser renders
a price; this module decides one. Putting the authority in the client would
create a second price table free to drift." This is that rule, enforced for
the USDT path.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
PAGE = WEB / "app" / "subscribe" / "[tier]" / "page.tsx"

#: Every surface that talks to a paying customer about money or networks.
#:
#: Scoped to one file first, which is precisely how this shipped twice: the
#: button on the tier page was fixed while the payment page kept instructing
#: "Send USDT on the TRON (TRC-20) network only" above an 0x address, and the
#: terms page kept quoting $2/$5 USDT prices we no longer charge.
PAYMENT_SURFACES = [
    WEB / "app" / "subscribe" / "[tier]" / "page.tsx",
    WEB / "app" / "subscribe" / "crypto" / "[payment_id]" / "page.tsx",
    WEB / "app" / "terms" / "page.tsx",
    WEB / "app" / "HomeClient.tsx",
]


def _strip(text: str) -> str:
    out = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        if "//" in line and "http" not in line:
            line = line[: line.index("//")]
        out.append(line)
    return "\n".join(out)


def test_no_payment_surface_names_a_fixed_network():
    """The chain is per-payment. Naming one in the UI goes stale silently.

    The payment page named TRON while rendering the 0x address issued for
    BEP-20. A customer following that instruction loses the money, which
    makes it the most dangerous string on the site.
    """
    offenders = []
    for page in PAYMENT_SURFACES:
        if not page.exists():
            continue
        body = _strip(page.read_text(encoding="utf-8"))
        for dead in ("TRC-20", "TRC20", "TRON"):
            if dead in body:
                offenders.append(f"{page.name}: {dead}")
    assert not offenders, (
        "a payment surface hardcodes a network: " + ", ".join(offenders)
    )


def test_the_receipt_email_does_not_hardcode_a_network():
    """The confirmation email is the receipt people keep.

    send_payment_confirmed() derived its method label as
    `"USDT-TRC20" if method == "crypto"` — a constant pretending to be a
    lookup, which after the chain move told customers they had paid on a
    network we do not collect on.
    """
    email_py = (Path(__file__).resolve().parent.parent
                / "nigeria" / "email.py").read_text(encoding="utf-8")
    fn = email_py[email_py.index("def send_payment_confirmed"):]
    fn = fn[: fn.index("\ndef ")]
    for dead in ("TRC-20", "TRC20", "TRON"):
        assert dead not in fn, (
            f"send_payment_confirmed still hardcodes {dead!r}; the network "
            f"comes from the payment row"
        )


def test_terms_quote_the_real_usdt_prices():
    """Terms are a contract. Stale prices there are worse than stale copy."""
    from nigeria.cryptapi import TIER_PRICES_USDT

    terms = (WEB / "app" / "terms" / "page.tsx").read_text(encoding="utf-8")
    for tier, amount in TIER_PRICES_USDT.items():
        assert f"${amount:g}" in terms, (
            f"terms do not state the real USDT price for {tier} (${amount:g})"
        )


def _source() -> str:
    """Page source with // comments stripped.

    Guards in this repo have now matched their own explanatory comments
    four separate times, passing or failing on prose rather than code.
    """
    out = []
    for line in PAGE.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        if "//" in line and "http" not in line:
            line = line[: line.index("//")]
        out.append(line)
    return "\n".join(out)


def test_the_usdt_button_does_not_hardcode_prices():
    src = _source()
    # A dollar amount written as a literal next to a tier comparison is the
    # exact shape of the bug: tier.key === "silver" ? "$2" : ...
    offenders = re.findall(r'tier\.key\s*===\s*"\w+"\s*\?\s*"\$\d+"', src)
    assert not offenders, (
        "the subscribe page is choosing a USDT price in the client again: "
        f"{offenders}"
    )


def test_the_usdt_button_does_not_hardcode_a_network():
    """We collect on more than one chain, chosen per payment."""
    src = _source()
    for dead in ("(TRC-20)", "TRC20", "trc20/usdt"):
        assert dead not in src, (
            f"the subscribe page still names {dead!r}; the network is chosen "
            f"per payment and comes from /subscribe/crypto/limits"
        )


def test_the_chosen_network_is_sent_to_checkout():
    """Offering a picker that the request ignores is worse than no picker."""
    src = _source()
    body = src[src.index("crypto/checkout"):]
    body = body[: body.index("router.push")]
    assert "coin" in body, (
        "the selected network is not included in the checkout request, so "
        "every payment would silently use the server default"
    )


def test_the_amount_comes_from_the_server():
    src = _source()
    assert "amount_usdt" in src, (
        "the page never reads the server's amount; it is rendering a number "
        "it decided for itself"
    )


def test_usdt_is_discoverable_on_the_pricing_page():
    """International buyers must be able to find out USDT is accepted.

    The pricing page showed Naira only and never mentioned USDT, while the
    pay-with-USDT button lives behind the login on /subscribe/[tier]. So
    the only people who could discover the payment method built for
    international buyers were people who had already signed up and chosen
    a tier — after seeing a price in a currency they do not hold.
    """
    page = (WEB / "app" / "pricing" / "page.tsx").read_text(encoding="utf-8")
    assert "fetchUsdtPricing" in page, (
        "the pricing page does not read USDT pricing, so international "
        "buyers cannot learn the option exists"
    )
    assert "USDT" in _strip(page)


def test_the_pricing_page_has_no_fallback_usdt_table():
    """Omit rather than guess.

    A stale copy of a price or a network in the client is the bug this
    repo keeps rediscovering. If the API is unreachable the USDT line is
    dropped, never rendered from a local constant.
    """
    lib = (WEB / "lib" / "pricing.ts").read_text(encoding="utf-8")
    fn = lib[lib.index("export async function fetchUsdtPricing"):]
    assert "return null;" in fn, (
        "fetchUsdtPricing must fail closed; a fallback price table is how "
        "the client starts quoting numbers the server never agreed to"
    )
    for dead in ("TRC-20", "TRC20", "bep20/usdt", "polygon/usdt"):
        assert dead not in _strip(
            (WEB / "app" / "pricing" / "page.tsx").read_text(encoding="utf-8")
        ), f"the pricing page hardcodes {dead!r}"
