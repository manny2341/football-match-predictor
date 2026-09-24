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


def _code_only(block: str) -> str:
    """Strip // comments so a guard inspects code, not prose about it.

    Written after three separate tests in this repo passed or failed on
    their own explanatory comments rather than the code they guard.
    """
    out = []
    for line in block.splitlines():
        stripped = line.strip()
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        if "//" in line:
            line = line[: line.index("//")]
        out.append(line)
    return "\n".join(out)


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


def test_no_request_path_uses_a_preflight_ping():
    """A probe must never decide whether to make the real request.

    predict/signup/feedback/event each gated on `await isApiUp()`, which
    fires a separate GET / first. A failed probe — Railway cold start,
    redeploy, one blip — skipped the real request entirely, and a `false`
    sticks for 20s without re-checking. The model answered 200 throughout
    while the UI reported "could not reach the model", and a real signup
    was written to localStorage with a fabricated "PROTO-" referral code.

    tryApiThenStatic() already records the verdict: "The request itself
    tells us everything the probe did." Only isPrototypeMode(), which
    renders a banner rather than deciding a request, may still call it.
    """
    src = API_TS.read_text(encoding="utf-8")
    offenders = []
    for i, line in enumerate(src.splitlines(), 1):
        if "await isApiUp()" not in line:
            continue
        stripped = line.strip()
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        if "return !(await isApiUp())" in stripped:      # isPrototypeMode
            continue
        offenders.append(f"{i}: {stripped}")
    assert not offenders, (
        "a request path is gated on a pre-flight ping again:\n  "
        + "\n  ".join(offenders)
    )


def test_a_server_refusal_is_not_reported_as_unreachable():
    """A reachable server that says no is not an unreachable server.

    Any status that was not 401/429 fell out of the live-API block into
    the offline chain, so an explained refusal — "national teams are only
    compared within a confederation" — reached the user as a connection
    problem, or as a substituted sample.
    """
    src = API_TS.read_text(encoding="utf-8")
    block = src[src.index("// 1. Try the live API"):]
    block = block[: block.index("// Can this competition honestly be priced")]
    assert "The server answered and refused" in block, \
        "predict() no longer surfaces the server's own refusal message"
    assert "throw new Error(msg)" in block


def test_predict_never_locks_itself_out_of_a_retry():
    """A failed prediction must not suppress the next attempt.

    markApiDown() sets a 20s window during which apiKnownDown() is true and
    the request is skipped without being made. predict() both set that flag
    on failure and honoured it, so one blip — a container waking, a dropped
    connection — made the NEXT press fail instantly and identically without
    touching the network. Waiting out the 20s made it work.

    Reported exactly that way: "first and second try fail, leave it for a
    bit and it then works." Predicting is a deliberate button press; it
    always attempts.
    """
    src = API_TS.read_text(encoding="utf-8")
    body = src[src.index("  predict:"):]
    body = _code_only(body[: body.index("  picks:")])
    assert "markApiDown()" not in body, (
        "predict() marks the API down on failure again — that is what made "
        "the user's retry a no-op for 20 seconds"
    )
    assert "apiKnownDown()" not in body, (
        "predict() is gated on the down-cache again; a deliberate retry must "
        "always reach the network"
    )


def test_predict_request_is_bounded():
    """An unbounded fetch hangs on a spinner instead of failing fast."""
    src = API_TS.read_text(encoding="utf-8")
    body = src[src.index("  predict:"):]
    body = _code_only(body[: body.index("  picks:")])
    assert "AbortSignal.timeout" in body, \
        "the predict request has no timeout; a hung call never returns"
