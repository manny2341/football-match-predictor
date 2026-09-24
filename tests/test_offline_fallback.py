"""The browser's offline fallback must never fabricate a prediction.

When the live API cannot be reached, web/lib/api.ts prices the match in the
browser from cached per-league ratings. A competition with no ratings file
has no such path, and the chain used to end at a generic sample —
/data/sample-predict.json, which is a Man City v Arsenal prediction with the
requested team names substituted in. Andorra v Malta was shown 52/30/18
because that is Man City at home to Arsenal.

The guard that prevented this named only the UEFA competitions, covering 3
of the 32 competitions with no ratings file. The other 29 — every league
outside the cached twelve, plus all six international competitions — still
reached the sample. It is now driven by the ratings actually shipped, and
this test keeps the two in step.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
DATA = WEB / "public" / "data"
API_TS = WEB / "lib" / "api.ts"


def _declared_codes() -> set[str]:
    src = API_TS.read_text(encoding="utf-8")
    m = re.search(
        r"BROWSER_PRICEABLE_LEAGUES\s*=\s*new Set\(\[(.*?)\]\)", src, re.S
    )
    assert m, "BROWSER_PRICEABLE_LEAGUES not found in web/lib/api.ts"
    return set(re.findall(r'"([A-Z0-9_]+)"', m.group(1)))


def _shipped_codes() -> set[str]:
    return {p.stem.replace("ratings-", "") for p in DATA.glob("ratings-*.json")}


def test_declared_offline_leagues_match_shipped_ratings():
    """Drift here silently reintroduces the fabricated-sample bug."""
    declared, shipped = _declared_codes(), _shipped_codes()
    assert shipped, "no ratings-*.json files found"
    assert declared == shipped, (
        f"declared-but-not-shipped: {sorted(declared - shipped)}; "
        f"shipped-but-not-declared: {sorted(shipped - declared)}"
    )


def test_fallback_is_gated_on_priceability_not_a_named_list():
    """The guard must be structural.

    Naming competitions explicitly is what let 29 of them through: the list
    had to be edited whenever a competition was added, and was not.
    """
    src = API_TS.read_text(encoding="utf-8")
    guard = src[src.index("// Can this competition honestly be priced"):]
    guard = guard[: guard.index("}")]
    assert "BROWSER_PRICEABLE_LEAGUES" in guard
    assert "UEFA_COMPETITIONS" not in guard, (
        "the fallback guard is naming competitions again instead of asking "
        "whether the browser can actually price one"
    )


def test_internationals_have_no_offline_path():
    """National-team ratings are a separate server-side pool.

    There is no ratings-NATIONS.json and there cannot be one, so every
    international competition must fail the guard rather than be sampled.
    """
    shipped = _shipped_codes()
    for code in ("NATIONS", "AFCONQ", "AFCON",
                 "WCQ_UEFA", "WCQ_CAF", "WCQ_CONMEBOL"):
        assert code not in shipped, f"unexpected offline ratings for {code}"
        assert code not in _declared_codes(), (
            f"{code} is declared browser-priceable; it would be answered "
            f"with a substituted Man City v Arsenal sample"
        )
