"""Accumulator legs are multiplied with the chance they have actually landed.

Picks published at 80-85% have landed about 78% of the time. One pick a couple
of points over-confident is small; four of them multiplied overstated a slip by
about five points. /picks and /picks/pool now send `calibrated_prob` beside the
untouched `pick_prob`, worked out from settled picks only.
"""
import pytest

from nigeria import calibration as cal
from test_picks_pool_ordering import _pick, pool  # noqa: F401  (fixture reuse)


def test_a_full_bin_moves_toward_its_settled_hit_rate():
    # 1,000 picks at 82% that landed 780 times.
    table = cal.build_table([(0.82, 1)] * 780 + [(0.82, 0)] * 220)
    value = cal.calibrated(0.82, table)
    assert 0.78 < value < 0.785, value


def test_a_thin_bin_stays_near_the_published_chance():
    # Three 96% picks, all won: not enough to claim 100%.
    table = cal.build_table([(0.96, 1)] * 3)
    assert abs(cal.calibrated(0.96, table) - 0.96) < 0.01


def test_an_empty_bin_returns_the_published_chance():
    assert cal.calibrated(0.55, cal.build_table([(0.82, 1)])) == 0.55


def test_an_unreadable_ledger_means_no_calibration_not_an_empty_table():
    cal.reset_cache()

    def broken():
        raise RuntimeError("db down")

    assert cal.current_table(broken) is None
    assert cal.current_table(lambda: []) is None
    cal.reset_cache()


def test_the_pool_sends_calibrated_prob_beside_the_published_chance(pool, monkeypatch):  # noqa: F811
    client, m, _, install = pool
    install([_pick(+3, "Home A", "Away A", prob=0.82)])
    table = cal.build_table([(0.82, 1)] * 780 + [(0.82, 0)] * 220)
    monkeypatch.setattr(m, "_calibration_table", lambda: table)
    leg = client.get("/picks/pool?mode=upcoming").json()["picks"][0]
    assert leg["pick_prob"] == 0.82, "the published chance must never change"
    assert 0.78 < leg["calibrated_prob"] < 0.785


def test_no_calibration_sends_null_not_a_guess(pool, monkeypatch):  # noqa: F811
    client, m, _, install = pool
    install([_pick(+3, "Home A", "Away A", prob=0.82)])
    monkeypatch.setattr(m, "_calibration_table", lambda: None)
    leg = client.get("/picks/pool?mode=upcoming").json()["picks"][0]
    assert leg["calibrated_prob"] is None
