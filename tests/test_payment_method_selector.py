"""The homepage payment selector must separate the two rails and still work.

Paystack has declined international payments for this business category, so
the rails are not interchangeable: a subscriber outside Nigeria cannot use
Paystack at all. The homepage used to compress both into a trust strip
beside "Cancel anytime", which flattened that distinction into trivia.

These check the selector exists, says the right things, owns no payment
logic, and routes into the checkout that already worked.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
CHOOSER = WEB / "components" / "pricing" / "PaymentMethodChooser.tsx"
PRICING = WEB / "app" / "pricing" / "page.tsx"
SUBSCRIBE = WEB / "app" / "subscribe" / "[tier]" / "page.tsx"


def _code(p: Path) -> str:
    """Source with comments removed, including multi-line JSX blocks.

    Line-by-line prefix matching is not enough: a `{/* ... */}` comment's
    continuation lines start with ordinary prose, so a guard reading them
    matches the very strings it was written to forbid. Six guards in this
    repo have now passed or failed on their own explanatory comments.
    """
    src = p.read_text(encoding="utf-8")
    # Block comments first — /* ... */ covers {/* ... */} too.
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    out = []
    for line in src.splitlines():
        if line.strip().startswith("//"):
            continue
        if "//" in line and "http" not in line:
            line = line[: line.index("//")]
        out.append(line)
    return "\n".join(out)


def test_both_rails_are_named_with_their_audience():
    src = _code(CHOOSER)
    for needed in ("Nigeria", "International",
                   "Pay with Paystack", "Pay with USDT",
                   "For customers in Nigeria", "For customers outside Nigeria"):
        assert needed in src, f"the selector never says {needed!r}"


def test_paystack_is_not_offered_to_international_customers():
    """Paystack declined this category for international payments."""
    src = _code(CHOOSER)
    block = src[src.index('id: "paystack"'):src.index('id: "usdt"')]
    assert "outside Nigeria" not in block, (
        "Paystack is being offered to customers outside Nigeria; it is "
        "declined for this business category"
    )


def test_the_selector_owns_no_payment_logic():
    """It routes. Both checkouts stay where they already were."""
    src = _code(CHOOSER)
    for forbidden in ("paystack.co", "cryptapi", "/subscribe/crypto/checkout",
                      "PAYSTACK", "fetch("):
        assert forbidden not in src, (
            f"the selector contains payment logic ({forbidden!r}); it must "
            f"delegate to the existing checkout"
        )
    assert "/subscribe/${plan}?pay=${next}" in src


def test_the_pricing_page_mounts_it_and_drops_the_duplicate_pills():
    src = _code(PRICING)
    assert "PaymentMethodChooser" in src
    for gone in ("Card & transfer via Paystack", "Or pay with USDT"):
        assert gone not in src, (
            f"{gone!r} is still in the trust strip, duplicating the selector"
        )
    # The reassurances stay.
    assert "Cancel anytime" in src
    assert "Prices in Nigerian Naira" in src


def test_the_checkout_page_honours_the_choice():
    src = _code(SUBSCRIBE)
    assert 'get("pay")' in src, "the checkout never reads the chosen rail"
    assert "paymentChoice" in src
    # Both rails must remain reachable regardless of what was chosen.
    assert "goToPaystack" in src and "goToUsdt" in src


def test_checkout_makes_the_billing_choice_explicit_before_redirecting():
    src = _code(SUBSCRIBE)
    for needed in (
        "Monthly subscription", "Pay once", "Pay with USDT",
        "Payment summary", "Pay today", "Access", "Next payment",
        "Recommended", "Continue securely with Paystack",
    ):
        assert needed in src, f"checkout is missing {needed!r}"
    assert 'role="radiogroup"' in src
    assert 'role="radio"' in src
    assert "aria-checked" in src
    assert "Sending on a different network can permanently lose the payment" in src


def test_google_pay_is_explained_without_claiming_it_is_always_available():
    checkout = _code(SUBSCRIBE)
    chooser = _code(CHOOSER)
    assert "Google Pay" in checkout
    assert "Google Pay" in chooser
    for qualifier in ("eligible", "supported"):
        assert qualifier in checkout, (
            f"checkout advertises Google Pay without the {qualifier!r} qualifier"
        )
    assert "inside Paystack Checkout" in checkout


def test_analytics_follow_the_existing_convention():
    """@vercel/analytics track(), snake_case, as used elsewhere."""
    src = _code(CHOOSER)
    assert 'from "@vercel/analytics"' in src
    for ev in ("payment_method_view", "payment_method_selected",
               "checkout_started"):
        assert f'track("{ev}"' in src, f"missing {ev}"


def test_selection_is_not_signalled_by_colour_alone():
    src = _code(CHOOSER)
    assert "Selected" in src, (
        "the selected card is distinguished only by colour; it needs a text "
        "or icon indicator too"
    )
    assert "aria-checked" in src or "aria-pressed" in src


def test_the_two_rails_are_laid_out_side_by_side_then_stacked():
    src = _code(CHOOSER)
    assert re.search(r"grid-cols-1[^\"']*md:grid-cols-2", src), (
        "the rails must stack on mobile and sit side by side from md up"
    )
