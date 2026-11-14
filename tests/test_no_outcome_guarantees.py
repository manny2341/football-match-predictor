"""No tier may promise an outcome.

Diamond advertised "Guaranteed refund if week hit-rate < 50%". That is a
money-back promise tied to betting results, and it contradicts the
disclaimer the product shows on its own pricing page: "not advice, not a
tip, and not a guarantee of any outcome."

It also matters commercially. Paystack declined international payments for
this business category, citing chargeback and dispute risk. A published
performance guarantee is the single strongest confirmation of that
classification an acquirer could find, and it triggers on a losing week —
precisely when the largest number of subscribers would claim it together.

TIERS is served publicly as the pricing catalogue, so anything added here
is a public promise.
"""
import re
from pathlib import Path

from nigeria.config import TIERS


#: Phrases that promise a result rather than describe what the tier gives.
#: Deliberately narrow: "guarantee" alone is fine in a disclaimer that says
#: something is NOT guaranteed, so the patterns target the promise form.
GUARANTEE_PATTERNS = [
    re.compile(r"\bguarantee(d|s)?\b", re.I),
    re.compile(r"\bmoney[- ]back\b", re.I),
    re.compile(r"\brefund(ed|able)?\b.*\b(if|when|unless)\b", re.I),
    re.compile(r"\bwin(ning)?\s+(rate|guarantee)\b", re.I),
    re.compile(r"\bprofit\s+guarantee", re.I),
    re.compile(r"\bno\s+loss\b", re.I),
]


def _tier_strings() -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for name, cfg in TIERS.items():
        for key in ("features", "channels"):
            for item in cfg.get(key) or []:
                out.append((f"{name}.{key}", str(item)))
    return out


def test_no_tier_promises_an_outcome():
    offenders = [
        f"{where}: {text!r}"
        for where, text in _tier_strings()
        for p in GUARANTEE_PATTERNS
        if p.search(text)
    ]
    assert not offenders, (
        "a tier advertises an outcome guarantee:\n  " + "\n  ".join(offenders)
    )


def test_the_specific_line_that_shipped_cannot_come_back():
    for where, text in _tier_strings():
        assert "hit-rate" not in text.lower(), (
            f"{where} ties a tier benefit to a hit rate: {text!r}"
        )


def test_diamond_still_describes_what_it_gives():
    """Removing the promise must not leave the tier looking empty."""
    feats = TIERS["Diamond"]["features"]
    assert len(feats) >= 3, "Diamond lost its feature list with the guarantee"
    assert any("Accumulator Lab" in f for f in feats), (
        "expected the Diamond-only accumulator tools to remain listed"
    )


def test_old_top5_feature_is_removed_instead_of_falling_back(api):
    """The retired report must not survive as a compatibility surface."""
    client, _, _ = api

    response = client.get("/picks/top5-daily")
    assert response.status_code == 404
    root = Path(__file__).resolve().parents[1]
    assert not (root / "club" / "top5_daily.py").exists()
    assert not (root / "club" / "data" / "top5-daily.json").exists()
    assert not (root / "web" / "public" / "data" / "top5-daily.json").exists()


def test_retired_streamlit_product_surfaces_are_not_shippable():
    """The current product is FastAPI + Next; old claim-bearing UIs stay gone."""
    root = Path(__file__).resolve().parents[1]
    for path in (
        root / "app.py",
        root / "nigeria" / "landing.py",
        root / "nigeria" / "prototype.py",
        root / "nigeria" / "legal_page.py",
    ):
        assert not path.exists(), f"retired Streamlit surface returned: {path}"
