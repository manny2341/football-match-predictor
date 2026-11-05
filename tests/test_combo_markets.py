"""Result-and-goals combinations and team goal lines.

A combination must never read as more likely than either of the figures it
combines, and must agree with the 1X2 printed above it on the same page.
"""
import inspect

import pytest
from scipy.stats import poisson

from club import predict as P


def _combos(lam_h=1.6, lam_a=1.1, rho=-0.1, p=(0.50, 0.26, 0.24)):
    shown = P.build_markets(lam_h, lam_a, rho=rho)
    out = P.build_combo_markets(lam_h, lam_a, rho, *p, shown)
    return out, shown


@pytest.mark.parametrize("lams,p", [
    ((1.6, 1.1), (0.50, 0.26, 0.24)),
    ((0.7, 0.6), (0.36, 0.38, 0.26)),
    ((2.9, 0.4), (0.86, 0.10, 0.04)),
    # Classifier far more confident than the goals grid: the cap must bind.
    ((1.0, 1.0), (0.80, 0.12, 0.08)),
])
def test_no_combination_beats_one_of_its_parts(lams, p):
    out, shown = _combos(*lams, p=p)
    res = dict(zip(("home", "draw", "away"), p))
    goal = {"gg": shown["btts_yes"], "ng": shown["btts_no"],
            "over_1_5": shown["over_1_5"], "over_2_5": shown["over_2_5"],
            "under_2_5": shown["under_2_5"], "under_3_5": shown["under_3_5"]}
    for r in res:
        for c in P.COMBO_GOAL_CONDITIONS:
            v = out[f"{r}_and_{c}"]
            assert 0 <= v <= min(res[r], goal[c]) + 1e-12, (r, c)
    for d, (r1, r2) in P.COMBO_DC.items():
        for c in P.COMBO_DC_CONDITIONS:
            assert out[f"dc_{d}_and_{c}"] <= min(res[r1] + res[r2], goal[c]) + 1e-12
    assert out["gg_and_over_2_5"] <= min(goal["gg"], goal["over_2_5"]) + 1e-12


def test_combinations_agree_with_the_printed_1x2():
    """1 & GG plus 1 & NG is every home win, so it must equal the Home figure."""
    out, _ = _combos()
    assert out["home_and_gg"] + out["home_and_ng"] == pytest.approx(0.50, abs=1e-9)
    assert out["away_and_over_1_5"] + out["away_and_under_2_5"] >= out["away_and_over_2_5"]
    assert out["dc_1x_and_gg"] == pytest.approx(out["home_and_gg"] + out["draw_and_gg"])


def test_team_goals_match_the_clean_sheet_figures():
    out, shown = _combos()
    assert out["home_over_0_5"] == pytest.approx(1 - shown["clean_sheet_away"])
    assert out["away_over_0_5"] == pytest.approx(1 - shown["clean_sheet_home"])
    assert out["home_over_1_5"] == pytest.approx(1 - poisson.cdf(1, 1.6))
    for side in ("home", "away"):
        for line in ("0_5", "1_5", "2_5"):
            assert out[f"{side}_over_{line}"] + out[f"{side}_under_{line}"] == pytest.approx(1)


def test_combinations_that_failed_calibration_are_never_sent():
    """The held-out audit found these overconfident by 4+ points; they are
    computed for re-auditing but must not reach the API."""
    out, _ = _combos()
    for k in P.COMBO_WITHHELD:
        assert k in out
        assert k not in P.COMBO_MARKET_KEYS
    assert set(P.COMBO_MARKET_KEYS) <= set(out)


def test_the_paid_markets_block_forwards_every_offered_combination():
    from api import main
    src = inspect.getsource(main)
    assert "for k in COMBO_MARKET_KEYS:" in src


def test_a_real_prediction_carries_every_offered_combination():
    r = P.predict_match("Arsenal", "Chelsea", "E0")
    for k in P.COMBO_MARKET_KEYS:
        assert 0.0 <= r[k] <= 1.0, k
    assert r["home_and_gg"] + r["home_and_ng"] == pytest.approx(r["p_home"], abs=1e-6)
