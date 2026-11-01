"""Users can build their own slip from any market on the match predictor.

Before this the "All markets" grid was read-only and the only way out of the
predictor was "Add to accumulator", which inserts nothing unless the exact
selection is already an audited BankerAI pick. The slip is the user's own:
browser-only, one leg per match, and kept out of the published record.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
SLIP = WEB / "lib" / "predictorSlip.ts"
TRAY = WEB / "components" / "predict" / "SlipTray.tsx"
PREDICTOR = WEB / "components" / "predict" / "Predictor.tsx"
PANEL = WEB / "components" / "DecisionPanel.tsx"
TRACKER = WEB / "app" / "tracker" / "page.tsx"


def _code(p: Path) -> str:
    src = re.sub(r"/\*.*?\*/", "", p.read_text(encoding="utf-8"), flags=re.S)
    return "\n".join(l for l in src.splitlines() if not l.strip().startswith("//"))


def test_one_leg_per_match():
    code = _code(SLIP)
    add = code[code.index("export function addSlipLeg"):code.index("export function removeSlipLeg")]
    # A second market for the same match replaces the first rather than stacking.
    assert "legs.find((row) => row.matchKey === leg.matchKey)" in add
    assert "row.matchKey === leg.matchKey ? leg : row" in add


def test_slip_stays_in_the_browser():
    code = _code(SLIP)
    assert "fetch(" not in code and "API_BASE" not in code, "the user's slip must not be sent to the API"
    # The tracker reads legs from this browser; they never ride in a URL.
    tray = _code(TRAY)
    assert 'href="/tracker?slip=1"' in tray
    assert "readSlip()" in _code(TRACKER)


def test_every_market_row_can_be_added():
    code = _code(PREDICTOR)
    assert "<MarketSlip.Provider value={slipContext}>" in code
    section = code[code.index("function MarketSection"):]
    assert "aria-pressed={inSlip}" in section
    assert "onClick={() => slip.add(title, o)}" in section
    assert "<SlipTray />" in code


def test_free_and_result_only_matches_can_still_add_1x2():
    """Free tier and Elo-only fixtures have no market grid; the price panel
    covers them with the outcome the user chose."""
    code = _code(PANEL)
    assert 'context.source === "predictor" && chosen' in code
    assert "Add to my slip" in code


def test_tray_is_portalled_out_of_the_glass_panels():
    """backdrop-filter on the predictor's panels traps position: fixed."""
    assert "createPortal(<SlipTrayContent />, document.body)" in _code(TRAY)


def test_slip_is_labelled_as_the_users_own():
    tray = TRAY.read_text(encoding="utf-8")
    assert "Not BankerAI picks, and not counted in the Track Record." in tray
    assert "my own selections, not BankerAI picks" in tray
    assert "treating the matches as independent" in tray


def test_tracked_slip_is_a_custom_bet():
    code = _code(TRACKER)
    assert 'market: linkedPick?.market ?? slipMarket' in code
    assert 'source: linkedPick ? "bankerai" : "custom"' in code


def test_slip_can_be_copied():
    tray = _code(TRAY)
    assert "navigator.clipboard.writeText(shareText)" in tray
    assert "Copy slip" in tray
    # Copy and WhatsApp share the same text, so the two never disagree.
    assert "encodeURIComponent(shareText)" in tray
