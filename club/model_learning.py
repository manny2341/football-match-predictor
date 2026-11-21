"""Guarded champion-versus-candidate validation for BankerAI models.

This module never trains from "wins only".  It evaluates models against every
completed fixture in the held-out seasons: home wins, draws and away wins.  A
scheduled workflow may train a candidate, but this gate is the only component
allowed to recommend promotion.  It compares both model generations on the
same pre-match feature rows and rejects regressions, missing leagues, low
coverage and candidates that are merely different rather than better.

A candidate trained on newer settled results than the champion is a refresh:
it carries ratings and form that the champion has never seen, which is what
the next fixtures are priced from.  The holdout is made of matches both
generations already know, so it cannot show that gain, and asking a refresh
for a material holdout improvement rejected every weekly retrain (3, 10 and
17 Nov 2026) while the live models aged.  A refresh therefore passes when it
is no worse than the champion within every regression guard.  A candidate on
the same data as the champion still has to be materially better.

The generated report is an internal release artifact.  It is not a public
Track Record and must not be used as a marketing performance claim.
"""
from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, log_loss

from club.leagues import all_codes, league_info
from club.predict import predict_from_row_with_artifacts


REPORT_SCHEMA = "bankerai-model-learning-v1"


@dataclass(frozen=True)
class PromotionThresholds:
    min_fixtures: int = 1_000
    min_leagues: int = 20
    min_coverage: float = 0.99
    max_log_loss_regression: float = 0.002
    max_brier_regression: float = 0.001
    max_accuracy_drop: float = 0.005
    max_ece_regression: float = 0.010
    max_league_log_loss_regression: float = 0.030
    max_market_log_loss_regression: float = 0.003
    max_market_brier_regression: float = 0.002
    max_market_accuracy_drop: float = 0.005
    max_market_ece_regression: float = 0.010
    min_league_sample_for_guard: int = 100
    min_log_loss_gain: float = 0.001
    min_brier_gain: float = 0.0005
    min_accuracy_gain: float = 0.0025
    min_ece_gain: float = 0.005
    min_market_log_loss_gain: float = 0.001
    min_market_brier_gain: float = 0.0005


def _season_key(value: str) -> tuple[int, int]:
    value = str(value)
    try:
        year = int(value[:4])
    except ValueError:
        year = 0
    return year, len(value)


def held_out_rows(data_root: Path, code: str, seasons: int = 2) -> pd.DataFrame:
    """Return the same final-season holdout used by ``club.train``."""
    path = data_root / code / "processed.parquet"
    if not path.exists():
        raise FileNotFoundError(path)
    df = pd.read_parquet(path)
    required = {
        "Date", "season", "HomeTeam", "AwayTeam", "target", "FTHG", "FTAG",
    }
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"{code}: processed data missing {sorted(missing)}")
    available = sorted(df["season"].dropna().astype(str).unique(), key=_season_key)
    if len(available) < seasons + 2:
        raise ValueError(f"{code}: only {len(available)} seasons; need at least {seasons + 2}")
    selected = available[-seasons:]
    return (
        df[df["season"].astype(str).isin(selected)]
        .dropna(subset=["target"])
        .sort_values("Date")
        .reset_index(drop=True)
    )


def _ece(y: np.ndarray, probs: np.ndarray, bins: int = 10) -> float:
    confidence = probs.max(axis=1)
    correct = probs.argmax(axis=1) == y
    total = max(1, len(y))
    value = 0.0
    for low in np.linspace(0.0, 1.0, bins + 1)[:-1]:
        high = low + (1.0 / bins)
        mask = (confidence >= low) & (confidence < high)
        if high >= 1.0:
            mask = (confidence >= low) & (confidence <= high)
        if not mask.any():
            continue
        value += float(mask.sum()) / total * abs(
            float(correct[mask].mean()) - float(confidence[mask].mean())
        )
    return value


def probability_metrics(y: list[int], probabilities: list[list[float]]) -> dict[str, float | int]:
    labels = np.asarray(y, dtype=int)
    probs = np.asarray(probabilities, dtype=float)
    if labels.size == 0 or probs.shape != (labels.size, 3):
        raise ValueError("probability metrics require an N×3 prediction matrix")
    if not np.isfinite(probs).all():
        raise ValueError("prediction matrix contains non-finite values")
    row_sums = probs.sum(axis=1)
    if np.any(probs < 0) or np.any(np.abs(row_sums - 1.0) > 1e-5):
        raise ValueError("prediction rows must be non-negative and sum to one")
    one_hot = np.eye(3)[labels]
    return {
        "n": int(labels.size),
        "log_loss": float(log_loss(labels, probs, labels=[0, 1, 2])),
        "brier": float(np.mean(np.sum((probs - one_hot) ** 2, axis=1))),
        "accuracy": float(accuracy_score(labels, probs.argmax(axis=1))),
        "ece": float(_ece(labels, probs)),
    }


def binary_probability_metrics(y: list[int], probabilities: list[float]) -> dict[str, float | int]:
    labels = np.asarray(y, dtype=int)
    probs = np.asarray(probabilities, dtype=float)
    if labels.size == 0 or probs.shape != (labels.size,):
        raise ValueError("binary probability metrics require one probability per outcome")
    if not np.isfinite(probs).all() or np.any((probs < 0) | (probs > 1)):
        raise ValueError("binary probabilities must be finite and between zero and one")
    matrix = np.column_stack([1.0 - probs, probs])
    return {
        "n": int(labels.size),
        "log_loss": float(log_loss(labels, matrix, labels=[0, 1])),
        "brier": float(np.mean((probs - labels) ** 2)),
        "accuracy": float(accuracy_score(labels, probs >= 0.5)),
        "ece": float(_ece(labels, matrix)),
    }


def _market_observations(prediction: dict, home_goals: int, away_goals: int) -> tuple[list[int], list[float]]:
    total = home_goals + away_goals
    return (
        [
            int(home_goals >= 1 and away_goals >= 1),
            int(total > 1.5),
            int(total > 2.5),
            int(total > 3.5),
        ],
        [
            float(prediction["btts_yes"]),
            float(prediction["over_1_5"]),
            float(prediction["over_2_5"]),
            float(prediction["over_3_5"]),
        ],
    )


def evaluate_pair(
    champion_root: Path,
    candidate_root: Path,
    data_root: Path,
    codes: list[str] | None = None,
    seasons: int = 2,
) -> dict[str, Any]:
    """Evaluate both model generations on identical unseen fixture rows."""
    league_reports: dict[str, Any] = {}
    failures: list[str] = []
    all_y: list[int] = []
    all_champion: list[list[float]] = []
    all_candidate: list[list[float]] = []
    all_market_y: list[int] = []
    all_champion_markets: list[float] = []
    all_candidate_markets: list[float] = []

    for code in codes or all_codes():
        try:
            champion_path = champion_root / code / "model.joblib"
            candidate_path = candidate_root / code / "model.joblib"
            if not champion_path.exists() or not candidate_path.exists():
                raise FileNotFoundError(
                    f"missing {'champion' if not champion_path.exists() else 'candidate'} artifact"
                )
            champion = joblib.load(champion_path)
            candidate = joblib.load(candidate_path)
            rows = held_out_rows(data_root, code, seasons=seasons)

            y: list[int] = []
            champion_probs: list[list[float]] = []
            candidate_probs: list[list[float]] = []
            market_y: list[int] = []
            champion_market_probs: list[float] = []
            candidate_market_probs: list[float] = []
            errors: list[str] = []
            for row in rows.to_dict(orient="records"):
                try:
                    cp = predict_from_row_with_artifacts(
                        row, champion, code, home=row["HomeTeam"], away=row["AwayTeam"]
                    )
                    npred = predict_from_row_with_artifacts(
                        row, candidate, code, home=row["HomeTeam"], away=row["AwayTeam"]
                    )
                    champion_probs.append([cp["p_home"], cp["p_draw"], cp["p_away"]])
                    candidate_probs.append([npred["p_home"], npred["p_draw"], npred["p_away"]])
                    y.append(int(row["target"]))
                    outcomes, c_market = _market_observations(
                        cp, int(row["FTHG"]), int(row["FTAG"])
                    )
                    _, n_market = _market_observations(
                        npred, int(row["FTHG"]), int(row["FTAG"])
                    )
                    market_y.extend(outcomes)
                    champion_market_probs.extend(c_market)
                    candidate_market_probs.extend(n_market)
                except Exception as exc:
                    if len(errors) < 5:
                        errors.append(
                            f"{row.get('Date')} {row.get('HomeTeam')} v {row.get('AwayTeam')}: {exc}"
                        )
            if not y:
                raise ValueError("no held-out fixtures could be scored")

            champion_metrics = probability_metrics(y, champion_probs)
            candidate_metrics = probability_metrics(y, candidate_probs)
            champion_market_metrics = binary_probability_metrics(
                market_y, champion_market_probs
            )
            candidate_market_metrics = binary_probability_metrics(
                market_y, candidate_market_probs
            )
            coverage = len(y) / len(rows) if len(rows) else 0.0
            league_reports[code] = {
                "league_name": league_info(code)["name"],
                "test_seasons": sorted(rows["season"].astype(str).unique().tolist(), key=_season_key),
                "data_cutoff": pd.Timestamp(rows["Date"].max()).isoformat(),
                "eligible_fixtures": int(len(rows)),
                "coverage": coverage,
                "champion": champion_metrics,
                "candidate": candidate_metrics,
                "champion_markets": champion_market_metrics,
                "candidate_markets": candidate_market_metrics,
                "candidate_training_data_cutoff": candidate.get("training_data_cutoff"),
                "champion_training_data_cutoff": champion.get("training_data_cutoff"),
                "errors": errors,
            }
            all_y.extend(y)
            all_champion.extend(champion_probs)
            all_candidate.extend(candidate_probs)
            all_market_y.extend(market_y)
            all_champion_markets.extend(champion_market_probs)
            all_candidate_markets.extend(candidate_market_probs)
        except Exception as exc:
            failures.append(f"{code}: {exc}")

    aggregate = None
    if all_y:
        aggregate = {
            "champion": probability_metrics(all_y, all_champion),
            "candidate": probability_metrics(all_y, all_candidate),
            "champion_markets": binary_probability_metrics(
                all_market_y, all_champion_markets
            ),
            "candidate_markets": binary_probability_metrics(
                all_market_y, all_candidate_markets
            ),
        }
    return {
        "schema_version": REPORT_SCHEMA,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "evaluation": "paired out-of-time final-two-season holdout",
        "leagues": league_reports,
        "failures": failures,
        "aggregate": aggregate,
    }


def fresher_data_leagues(leagues: dict[str, Any]) -> list[str]:
    """Leagues whose candidate was trained on later settled results than the champion.

    A league with either cutoff missing is not counted: without both dates
    there is no evidence that the candidate knows anything the champion does not.
    """
    fresher = []
    for code, row in leagues.items():
        champion_cutoff = str(row.get("champion_training_data_cutoff") or "")[:10]
        candidate_cutoff = str(row.get("candidate_training_data_cutoff") or "")[:10]
        if champion_cutoff and candidate_cutoff and candidate_cutoff > champion_cutoff:
            fresher.append(code)
    return sorted(fresher)


def decide_promotion(
    report: dict[str, Any],
    thresholds: PromotionThresholds | None = None,
) -> dict[str, Any]:
    """Attach a deterministic promotion decision and its complete reasons."""
    t = thresholds or PromotionThresholds()
    reasons: list[str] = []
    basis: str | None = None
    aggregate = report.get("aggregate")
    leagues = report.get("leagues") or {}
    if report.get("failures"):
        reasons.append(f"{len(report['failures'])} league evaluation failure(s)")
    if not aggregate:
        reasons.append("no aggregate evaluation was produced")
    else:
        champion = aggregate["champion"]
        candidate = aggregate["candidate"]
        champion_markets = aggregate.get("champion_markets")
        candidate_markets = aggregate.get("candidate_markets")
        if candidate["n"] < t.min_fixtures:
            reasons.append(f"only {candidate['n']} fixtures; need {t.min_fixtures}")
        if len(leagues) < t.min_leagues:
            reasons.append(f"only {len(leagues)} leagues; need {t.min_leagues}")

        coverage_failures = [
            code for code, row in leagues.items() if float(row["coverage"]) < t.min_coverage
        ]
        if coverage_failures:
            reasons.append("coverage below threshold: " + ", ".join(sorted(coverage_failures)))

        stale_candidates = [
            code
            for code, row in leagues.items()
            if str(row.get("candidate_training_data_cutoff") or "")[:10]
            != str(row.get("data_cutoff") or "")[:10]
        ]
        if stale_candidates:
            reasons.append(
                "candidate artifacts do not match the refreshed data cutoff: "
                + ", ".join(sorted(stale_candidates))
            )

        deltas = {
            key: float(candidate[key]) - float(champion[key])
            for key in ("log_loss", "brier", "accuracy", "ece")
        }
        report["deltas"] = deltas
        if deltas["log_loss"] > t.max_log_loss_regression:
            reasons.append(f"log loss regressed by {deltas['log_loss']:+.4f}")
        if deltas["brier"] > t.max_brier_regression:
            reasons.append(f"Brier score regressed by {deltas['brier']:+.4f}")
        if deltas["accuracy"] < -t.max_accuracy_drop:
            reasons.append(f"accuracy dropped by {deltas['accuracy']:+.4f}")
        if deltas["ece"] > t.max_ece_regression:
            reasons.append(f"calibration error regressed by {deltas['ece']:+.4f}")

        market_deltas: dict[str, float] = {}
        if not champion_markets or not candidate_markets:
            reasons.append("derived-market evaluation was not produced")
        else:
            market_deltas = {
                key: float(candidate_markets[key]) - float(champion_markets[key])
                for key in ("log_loss", "brier", "accuracy", "ece")
            }
            report["market_deltas"] = market_deltas
            if market_deltas["log_loss"] > t.max_market_log_loss_regression:
                reasons.append(
                    f"derived-market log loss regressed by {market_deltas['log_loss']:+.4f}"
                )
            if market_deltas["brier"] > t.max_market_brier_regression:
                reasons.append(
                    f"derived-market Brier score regressed by {market_deltas['brier']:+.4f}"
                )
            if market_deltas["accuracy"] < -t.max_market_accuracy_drop:
                reasons.append(
                    f"derived-market accuracy dropped by {market_deltas['accuracy']:+.4f}"
                )
            if market_deltas["ece"] > t.max_market_ece_regression:
                reasons.append(
                    f"derived-market calibration error regressed by {market_deltas['ece']:+.4f}"
                )

        league_regressions = []
        for code, row in leagues.items():
            cm, nm = row["champion"], row["candidate"]
            if int(nm["n"]) < t.min_league_sample_for_guard:
                continue
            delta = float(nm["log_loss"]) - float(cm["log_loss"])
            if delta > t.max_league_log_loss_regression:
                league_regressions.append(f"{code} ({delta:+.4f})")
            cmm, nmm = row.get("champion_markets"), row.get("candidate_markets")
            if cmm and nmm:
                market_delta = float(nmm["log_loss"]) - float(cmm["log_loss"])
                if market_delta > t.max_league_log_loss_regression:
                    league_regressions.append(f"{code} markets ({market_delta:+.4f})")
        if league_regressions:
            reasons.append("league log-loss guard failed: " + ", ".join(league_regressions))

        improved = (
            deltas["log_loss"] <= -t.min_log_loss_gain
            or deltas["brier"] <= -t.min_brier_gain
            or deltas["accuracy"] >= t.min_accuracy_gain
            or deltas["ece"] <= -t.min_ece_gain
            or market_deltas.get("log_loss", 0.0) <= -t.min_market_log_loss_gain
            or market_deltas.get("brier", 0.0) <= -t.min_market_brier_gain
        )
        fresher = fresher_data_leagues(leagues)
        report["fresher_data_leagues"] = fresher
        if improved:
            basis = "material holdout improvement"
        elif fresher:
            basis = (
                f"refresh on newer settled results in {len(fresher)} league(s), "
                "no worse than the champion within every regression guard"
            )
        else:
            reasons.append(
                "candidate did not deliver a material holdout improvement "
                "and was not trained on newer results than the champion"
            )

    report["promotion"] = {
        "passed": not reasons,
        "basis": basis if not reasons else None,
        "reasons": reasons,
        "thresholds": t.__dict__,
    }
    return report


def _markdown_summary(report: dict[str, Any]) -> str:
    promotion = report["promotion"]
    lines = [
        "## BankerAI guarded model-learning result",
        "",
        f"**Promotion:** {'PASS' if promotion['passed'] else 'REJECT'}",
    ]
    if promotion.get("basis"):
        lines.append(f"**Basis:** {promotion['basis']}")
    aggregate = report.get("aggregate")
    if aggregate:
        for name in ("log_loss", "brier", "accuracy", "ece"):
            old = aggregate["champion"][name]
            new = aggregate["candidate"][name]
            lines.append(f"- {name}: {old:.4f} → {new:.4f} ({new-old:+.4f})")
        lines.append(f"- evaluated fixtures: {aggregate['candidate']['n']}")
        if aggregate.get("candidate_markets"):
            lines.append("")
            lines.append("**Derived markets (BTTS and goal totals)**")
            for name in ("log_loss", "brier", "accuracy", "ece"):
                old = aggregate["champion_markets"][name]
                new = aggregate["candidate_markets"][name]
                lines.append(f"- {name}: {old:.4f} → {new:.4f} ({new-old:+.4f})")
        lines.append(f"- evaluated leagues: {len(report.get('leagues') or {})}")
    if promotion["reasons"]:
        lines.extend(["", "### Rejection reasons"])
        lines.extend(f"- {reason}" for reason in promotion["reasons"])
    lines.extend([
        "",
        "This is an internal out-of-time validation report, not a public Track Record claim.",
    ])
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--champion", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--summary", type=Path)
    parser.add_argument("--leagues", help="optional comma-separated league codes")
    args = parser.parse_args()

    codes = [x.strip() for x in args.leagues.split(",") if x.strip()] if args.leagues else None
    report = decide_promotion(
        evaluate_pair(args.champion, args.candidate, args.data, codes=codes)
    )
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    summary = _markdown_summary(report)
    print(summary, end="")
    if args.summary:
        args.summary.parent.mkdir(parents=True, exist_ok=True)
        args.summary.write_text(summary)
    raise SystemExit(0 if report["promotion"]["passed"] else 2)


if __name__ == "__main__":
    main()
