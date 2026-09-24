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

PAGE = (Path(__file__).resolve().parent.parent
        / "web" / "app" / "subscribe" / "[tier]" / "page.tsx")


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
