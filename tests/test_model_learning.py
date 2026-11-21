from __future__ import annotations

import pandas as pd

from club.model_learning import (
    PromotionThresholds,
    binary_probability_metrics,
    decide_promotion,
    held_out_rows,
    probability_metrics,
)


def _report(champion: dict, candidate: dict) -> dict:
    league_row = {
        "coverage": 1.0,
        "data_cutoff": "2026-10-26T00:00:00",
        "candidate_training_data_cutoff": "2026-10-26T00:00:00",
        "champion": champion,
        "candidate": candidate,
        "champion_markets": champion,
        "candidate_markets": candidate,
    }
    return {
        "aggregate": {
            "champion": champion,
            "candidate": candidate,
            "champion_markets": champion,
            "candidate_markets": candidate,
        },
        "leagues": {f"L{i}": dict(league_row) for i in range(20)},
        "failures": [],
    }


def test_probability_metrics_rewards_better_calibrated_predictions():
    y = [0, 1, 2, 0, 1, 2]
    strong = [
        [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8],
        [0.7, 0.2, 0.1], [0.2, 0.7, 0.1], [0.1, 0.2, 0.7],
    ]
    weak = [[1 / 3, 1 / 3, 1 / 3] for _ in y]

    strong_metrics = probability_metrics(y, strong)
    weak_metrics = probability_metrics(y, weak)

    assert strong_metrics["log_loss"] < weak_metrics["log_loss"]
    assert strong_metrics["brier"] < weak_metrics["brier"]
    assert strong_metrics["accuracy"] == 1.0


def test_binary_metrics_cover_goal_and_btts_style_probabilities():
    strong = binary_probability_metrics([1, 0, 1, 0], [0.8, 0.2, 0.7, 0.1])
    weak = binary_probability_metrics([1, 0, 1, 0], [0.5, 0.5, 0.5, 0.5])

    assert strong["log_loss"] < weak["log_loss"]
    assert strong["brier"] < weak["brier"]


def test_gate_promotes_material_improvement_without_guardrail_regression():
    champion = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.08}
    candidate = {"n": 2_000, "log_loss": 0.99, "brier": 0.59, "accuracy": 0.51, "ece": 0.07}

    result = decide_promotion(_report(champion, candidate))

    assert result["promotion"]["passed"] is True
    assert result["promotion"]["reasons"] == []


def test_gate_rejects_accuracy_gain_when_calibration_regresses():
    champion = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}
    candidate = {"n": 2_000, "log_loss": 0.99, "brier": 0.59, "accuracy": 0.52, "ece": 0.08}

    result = decide_promotion(_report(champion, candidate))

    assert result["promotion"]["passed"] is False
    assert any("calibration error" in reason for reason in result["promotion"]["reasons"])


def test_gate_rejects_outcome_gain_when_derived_markets_regress():
    champion = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}
    candidate = {"n": 2_000, "log_loss": 0.98, "brier": 0.58, "accuracy": 0.52, "ece": 0.04}
    report = _report(champion, candidate)
    report["aggregate"]["candidate_markets"] = {
        "n": 8_000, "log_loss": 1.02, "brier": 0.62, "accuracy": 0.48, "ece": 0.08,
    }

    result = decide_promotion(report)

    assert result["promotion"]["passed"] is False
    assert any("derived-market" in reason for reason in result["promotion"]["reasons"])


def test_gate_rejects_candidate_that_is_only_different_not_better():
    same = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}

    result = decide_promotion(_report(same, dict(same)))

    assert result["promotion"]["passed"] is False
    assert any(
        "did not deliver a material holdout improvement" in reason
        for reason in result["promotion"]["reasons"]
    )


def _refresh(report: dict, champion_cutoff: str = "2026-10-19T00:00:00") -> dict:
    """The candidate was trained on later results than the champion in every league."""
    for row in report["leagues"].values():
        row["champion_training_data_cutoff"] = champion_cutoff
    return report


def test_gate_promotes_a_refresh_that_is_no_worse_than_the_champion():
    # The 17 Nov 2026 run, which the old gate rejected for lack of a material gain.
    champion = {"n": 16_748, "log_loss": 1.0187, "brier": 0.6099, "accuracy": 0.4955, "ece": 0.0081}
    candidate = {"n": 16_748, "log_loss": 1.0184, "brier": 0.6097, "accuracy": 0.4940, "ece": 0.0071}

    result = decide_promotion(_refresh(_report(champion, candidate)))

    assert result["promotion"]["passed"] is True, result["promotion"]["reasons"]
    assert result["promotion"]["basis"].startswith("refresh on newer settled results in 20 league(s)")
    assert len(result["fresher_data_leagues"]) == 20


def test_gate_still_rejects_a_refresh_that_regresses():
    champion = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}
    candidate = {"n": 2_000, "log_loss": 1.01, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}

    result = decide_promotion(_refresh(_report(champion, candidate)))

    assert result["promotion"]["passed"] is False
    assert result["promotion"]["basis"] is None
    assert any("log loss regressed" in reason for reason in result["promotion"]["reasons"])


def test_same_data_or_unknown_champion_cutoff_is_not_a_refresh():
    same = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.05}
    # Champion already trained on the same results as the candidate.
    same_data = decide_promotion(_refresh(_report(same, dict(same)), "2026-10-26T00:00:00"))
    # An older champion artifact that does not record its cutoff proves nothing.
    unknown = decide_promotion(_refresh(_report(same, dict(same)), ""))

    for result in (same_data, unknown):
        assert result["promotion"]["passed"] is False
        assert result["fresher_data_leagues"] == []


def test_gate_rejects_missing_leagues_and_low_coverage():
    champion = {"n": 2_000, "log_loss": 1.00, "brier": 0.60, "accuracy": 0.50, "ece": 0.08}
    candidate = {"n": 2_000, "log_loss": 0.98, "brier": 0.58, "accuracy": 0.52, "ece": 0.06}
    report = _report(champion, candidate)
    report["leagues"] = {"E0": report["leagues"]["L0"]}
    report["leagues"]["E0"]["coverage"] = 0.9

    result = decide_promotion(report, PromotionThresholds(min_leagues=2))

    assert result["promotion"]["passed"] is False
    assert any("only 1 leagues" in reason for reason in result["promotion"]["reasons"])
    assert any("coverage below threshold" in reason for reason in result["promotion"]["reasons"])


def test_probability_metrics_rejects_invalid_rows():
    bad = [[0.8, 0.8, -0.6]]
    try:
        probability_metrics([0], bad)
    except ValueError as exc:
        assert "non-negative" in str(exc)
    else:
        raise AssertionError("invalid probability row was accepted")


def test_held_out_rows_uses_only_final_two_seasons_in_order(tmp_path):
    league_dir = tmp_path / "E0"
    league_dir.mkdir()
    pd.DataFrame([
        {"Date": "2023-01-01", "season": "2022", "HomeTeam": "A", "AwayTeam": "B", "target": 0, "FTHG": 2, "FTAG": 0},
        {"Date": "2024-01-01", "season": "2023", "HomeTeam": "C", "AwayTeam": "D", "target": 1, "FTHG": 1, "FTAG": 1},
        {"Date": "2026-02-01", "season": "2025", "HomeTeam": "G", "AwayTeam": "H", "target": 2, "FTHG": 0, "FTAG": 1},
        {"Date": "2025-01-01", "season": "2024", "HomeTeam": "E", "AwayTeam": "F", "target": 0, "FTHG": 3, "FTAG": 1},
    ]).to_parquet(league_dir / "processed.parquet", index=False)

    result = held_out_rows(tmp_path, "E0")

    assert result["season"].astype(str).tolist() == ["2024", "2025"]
    assert result["HomeTeam"].tolist() == ["E", "G"]
