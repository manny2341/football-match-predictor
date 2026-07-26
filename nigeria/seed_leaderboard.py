"""
Seed picks_history from the backtest so the Leaderboard tab has data pre-launch.

Run once:  python -m nigeria.seed_leaderboard

Re-running is safe — INSERT OR REPLACE deduplicates by (date, league, home, away).
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from club.top_picks import rank_top_picks
from nigeria.db import record_pick, ensure_schema, get_conn


def seed() -> tuple[int, int]:
    ensure_schema()
    # Take a very wide backtest to fill the DB with meaningful volume.
    picks = rank_top_picks(n=200, mode="backtest", edge_filter=None)
    for p in picks:
        record_pick(
            match_date=str(p["date"].date()) if p.get("date") is not None else "",
            league=p["league"],
            home=p["home"], away=p["away"],
            pick_label=p["pick_label"], pick_team=p["pick_team"],
            pick_prob=float(p["pick_prob"]),
            confidence=float(p["confidence"]),
            fair_odds=float(p["fair_odds"]),
            edge_vs_book=(float(p["edge"]) if p.get("book_odds") is not None else None),
            expected_h=int(p["expected_score"][0]),
            expected_a=int(p["expected_score"][1]),
            actual_h=(int(p["actual_score"][0]) if p.get("actual_score") is not None else None),
            actual_a=(int(p["actual_score"][1]) if p.get("actual_score") is not None else None),
            correct=(1 if p.get("correct") is True else (0 if p.get("correct") is False else None)),
        )

    with get_conn() as c:
        total = c.execute("SELECT COUNT(*) FROM picks_history").fetchone()[0]
        scored = c.execute("SELECT COUNT(*) FROM picks_history WHERE correct IS NOT NULL"
                           ).fetchone()[0]
    return int(total), int(scored)


if __name__ == "__main__":
    total, scored = seed()
    print(f"✓ picks_history now holds {total} rows ({scored} with known outcome).")
