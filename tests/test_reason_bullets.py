"""Pick reasons describe only what the model priced.

Head-to-head left the model on 2026-11-19, and for upcoming fixtures its
value was a neutral 1.5 placeholder, so the old "H2H record split evenly
(1.5 pts/gm)" bullet could sit on any draw pick with no meetings looked at.
"""
import pytest

from club.top_picks import _reason_bullets


def _pred(features: dict) -> dict:
    return {"p_home": 0.34, "p_draw": 0.33, "p_away": 0.33,
            "lambda_home": 1.1, "lambda_away": 1.1, "_features": features}


LEVEL = {"elo_diff": 5.0, "att_diff": 0.0, "def_diff": 0.0, "form_diff_pts5": 0.0,
         "home_streak_unbeaten": 0, "away_streak_unbeaten": 0,
         "home_streak_wins": 0, "away_streak_wins": 0}


@pytest.mark.parametrize("pick_label, h2h", [("D", 1.5), ("H", 2.6), ("A", 0.0)])
def test_no_head_to_head_reason_even_when_a_value_is_supplied(pick_label, h2h):
    reasons = _reason_bullets(_pred({**LEVEL, "h2h_home_pts": h2h}), "Ayr", "Partick", pick_label)
    assert reasons
    assert not any("H2H" in r or "head-to-head" in r.lower() for r in reasons), reasons


def test_a_level_draw_still_gets_reasons_from_what_the_model_priced():
    reasons = _reason_bullets(_pred(LEVEL), "Ayr", "Partick", "D")
    assert any("Elo" in r for r in reasons), reasons


def test_draw_parity_reasons_only_appear_when_the_sides_are_level():
    apart = {**LEVEL, "elo_diff": 180.0, "form_diff_pts5": 1.6}
    reasons = _reason_bullets(_pred(apart), "Ayr", "Partick", "D")
    assert not any("level contest" in r for r in reasons), reasons
    assert not any("near-identical" in r for r in reasons), reasons

    level = _reason_bullets(_pred(LEVEL), "Ayr", "Partick", "D")
    assert any("level contest" in r for r in level), level
    assert any("near-identical" in r for r in level), level
