from __future__ import annotations

import pandas as pd

from club import backtest_aux_markets as audit
from club.multi_market_picks import _extract_markets


def _prediction() -> dict:
    return {
        "p_home": 0.5,
        "p_draw": 0.3,
        "p_away": 0.2,
        "dnb_home": 0.7,
        "dnb_away": 0.3,
        "btts_yes": 0.55,
        "btts_no": 0.45,
        "over_1_5": 0.75,
        "under_1_5": 0.25,
        "over_2_5": 0.52,
        "under_2_5": 0.48,
        "over_3_5": 0.3,
        "under_3_5": 0.7,
        "clean_sheet_home": 0.35,
        "clean_sheet_away": 0.2,
        "top_scores": [],
        "draw_at_90": 0.3,
        "ht_modelled": True,
        "ht_home": 0.35,
        "ht_draw": 0.4,
        "ht_away": 0.25,
        "ah_home_minus_0_5": 0.5,
        "ah_home_plus_0_5": 0.8,
        "ah_away_minus_0_5": 0.2,
        "ah_away_plus_0_5": 0.5,
        "corners_over_8_5": 0.6,
        "corners_over_9_5": 0.5,
        "corners_over_10_5": 0.4,
        "cards_over_3_5": 0.6,
        "cards_over_4_5": 0.4,
    }


def test_market_audit_uses_each_fixture_pre_match_row(monkeypatch, tmp_path):
    rows = pd.DataFrame([
        {
            "Date": "2024-05-01", "season": "2023", "HomeTeam": "Old", "AwayTeam": "Older",
            "FTR": "H", "FTHG": 2, "FTAG": 0, "home_elo": 1400,
        },
        {
            "Date": "2026-02-01", "season": "2025", "HomeTeam": "Late", "AwayTeam": "Later",
            "FTR": "A", "FTHG": 0, "FTAG": 1, "home_elo": 1600,
        },
        {
            "Date": "2025-01-01", "season": "2024", "HomeTeam": "Middle", "AwayTeam": "Midway",
            "FTR": "D", "FTHG": 1, "FTAG": 1, "home_elo": 1500,
        },
    ])
    rows.to_parquet(tmp_path / "processed.parquet", index=False)
    monkeypatch.setattr(audit, "league_data_dir", lambda _code, _root: tmp_path)

    seen: list[tuple[str, float, str, str]] = []

    def fake_predict(row, league, *, home, away):
        seen.append((str(row["Date"])[:10], float(row["home_elo"]), home, away))
        assert league == "TEST"
        return _prediction()

    monkeypatch.setattr(audit, "predict_from_row", fake_predict)

    scored = audit._score_league("TEST", n_seasons=2)

    assert seen == [
        ("2025-01-01", 1500.0, "Middle", "Midway"),
        ("2026-02-01", 1600.0, "Late", "Later"),
    ]
    assert scored["date"].tolist() == ["2025-01-01", "2026-02-01"]
    assert scored["1X2 Home__y"].tolist() == [False, False]


def test_cards_remain_predictor_data_but_not_ranked_recommendations():
    pred = _prediction()

    markets = _extract_markets(pred, "Home", "Away")

    assert pred["cards_over_3_5"] == 0.6
    assert not any(item["market"].startswith("Cards O/U") for item in markets)
    assert any(item["market"].startswith("Over/Under") for item in markets)
