"""The match predictor's price check covers every 1X2 outcome.

Users entering their bookmaker's odds could only check the model's favourite:
the panel had one odds box, tied to the highest-probability outcome, so an
underdog or draw price could not be compared at all. The predictor now hands
the panel all three outcomes, each with its own odds box and edge, and the one
the user chooses is what travels to the accumulator, tracker and coach.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
DECISION = WEB / "lib" / "decision.ts"
PANEL = WEB / "components" / "DecisionPanel.tsx"
PREDICTOR = WEB / "components" / "predict" / "Predictor.tsx"


def _code(p: Path) -> str:
    src = re.sub(r"/\*.*?\*/", "", p.read_text(encoding="utf-8"), flags=re.S)
    return "\n".join(l for l in src.splitlines() if not l.strip().startswith("//"))


def test_prediction_context_carries_all_three_outcomes():
    code = _code(DECISION)
    start = code.index("export function decisionFromPrediction")
    body = code[start:code.index("export function decisionSearch")]
    assert "outcomes," in body, "decisionFromPrediction dropped the non-favourite outcomes"


def test_predictor_prices_each_outcome_from_the_feed():
    code = _code(PREDICTOR)
    for side in ("H: fixture.book_home", "D: fixture.book_draw", "A: fixture.book_away"):
        assert side in code
    assert "bookmakerOdds: book[row.label]" in code


def test_panel_gives_each_outcome_its_own_odds_box():
    code = _code(PANEL)
    assert "outcomes.map((row)" in code
    assert "aria-label={`Bookmaker odds for ${row.selection}`}" in code
    assert 'type="radio"' in code, "the user can no longer choose which outcome to carry forward"
    # The chosen outcome, not the favourite, goes to the other tools.
    assert "pickLabel: chosen.label" in code
    assert 'decisionHref("/accumulator", pricedContext)' in code


def test_outcomes_never_reach_a_url():
    code = _code(DECISION)
    search = code[code.index("export function decisionSearch"):code.index("export function decisionHref")]
    assert "outcomes" not in search
