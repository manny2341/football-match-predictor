"""Read-only audit of picks_history and the results feeds.

Answers two questions the Track Record could not:
  · which stored picks can never be graded, and
  · which leagues' result feeds are too far behind to settle what's pending.

Deletes nothing. The companion cleanup_invalid_picks.sql is generated
alongside so the removal can be reviewed before it runs.

    python -m scripts.audit_picks                 # report
    python -m scripts.audit_picks --write-sql     # + regenerate the SQL
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from club.leagues import LEAGUES, league_data_dir          # noqa: E402
from nigeria.db import invalid_picks, pick_health, pick_health_by_league  # noqa: E402
from nigeria.refresh import _latest_csv_for_league          # noqa: E402

STALE_DAYS = 30


def _latest_result(code: str) -> str | None:
    try:
        path = _latest_csv_for_league(code)
        if path is None:
            return None
        df = pd.read_csv(path, encoding="latin-1")
        if "HG" in df.columns and "HomeTeam" not in df.columns:
            df = df.rename(columns={"Home": "HomeTeam", "Away": "AwayTeam",
                                    "HG": "FTHG", "AG": "FTAG", "Res": "FTR"})
        if "FTHG" in df.columns:
            df = df[df["FTHG"].notna()]
        d = pd.to_datetime(df.get("Date"), dayfirst=True, errors="coerce").max()
        return str(d)[:10] if pd.notna(d) else None
    except Exception:
        return None


def _latest_fixture(code: str) -> str | None:
    fp = league_data_dir(code, ROOT / "club") / "fixtures.csv"
    if not fp.exists():
        return None
    try:
        d = pd.to_datetime(pd.read_csv(fp, usecols=["Date"])["Date"],
                           errors="coerce", utc=True).max()
        return str(d)[:10] if pd.notna(d) else None
    except Exception:
        return None


def report() -> dict:
    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    h = pick_health()
    bad = invalid_picks()
    per = {r["league"]: r for r in pick_health_by_league()}

    print("=" * 78)
    print("PICK STORE")
    print("=" * 78)
    for k in ("total", "graded", "pending", "missing_date",
              "latest_graded", "earliest_pending", "last_write"):
        print(f"  {k:18} {h.get(k)}")

    print()
    print("=" * 78)
    print(f"OBJECTIVE 4 — UNGRADABLE ROWS (match_date IS NULL OR ''): {len(bad)}")
    print("=" * 78)
    if not bad:
        print("  none")
    else:
        print(f"  {'id':>6}  {'league':6}  {'home':22}  {'away':22}  created_at")
        print("  " + "-" * 74)
        for r in bad:
            print(f"  {str(r['id']):>6}  {(r['league'] or ''):6}  "
                  f"{(r['home'] or '')[:22]:22}  {(r['away'] or '')[:22]:22}  "
                  f"{r.get('created_at') or ''}")
        print(f"\n  affected ids: {[r['id'] for r in bad]}")

    print()
    print("=" * 78)
    print("OBJECTIVE 6 — FEED HEALTH BY LEAGUE")
    print("=" * 78)
    print(f"  {'code':5} {'league':26} {'fixture':11} {'result':11} {'behind':>7} "
          f"{'pend':>5}  source")
    print("  " + "-" * 92)
    stale, dormant = [], []
    rows = []
    for code, info in LEAGUES.items():
        lr, lf = _latest_result(code), _latest_fixture(code)
        behind = int((today - pd.Timestamp(lr)).days) if lr else None
        pend = int((per.get(code) or {}).get("pending") or 0)
        src = ("fd.co.uk single" if info.get("source") == "new_leagues_single_file"
               else "fd.co.uk season")
        # Behind AND blocking is a problem; behind with nothing pending is a
        # closed season, which is most of Europe in July.
        if behind is not None and behind > STALE_DAYS:
            (stale if pend else dormant).append(code)
        rows.append((code, info["name"], lf, lr, behind, pend, src))
        flag = "  <-- STALE" if (behind and behind > STALE_DAYS and pend) else ""
        print(f"  {code:5} {info['name'][:26]:26} {(lf or '—'):11} {(lr or '—'):11} "
              f"{('—' if behind is None else str(behind)):>7} {pend:>5}  {src}{flag}")

    print()
    print(f"  STALE (behind >{STALE_DAYS}d with picks that cannot settle): {stale or 'none'}")
    print(f"  DORMANT (behind >{STALE_DAYS}d, nothing pending — closed season): {len(dormant)} leagues")
    print()
    print("  RECOMMENDATIONS")
    if stale:
        for c in stale:
            print(f"   · {c}: results feed is blocking grading. Check the download "
                  f"and whether the season code in club/leagues.py is current.")
    else:
        print("   · No league is currently blocking grading.")
    print("   · Dormant leagues need no action; they resume when their season starts.")
    if bad:
        print(f"   · {len(bad)} ungradable rows: review scripts/cleanup_invalid_picks.sql, "
              f"then run it manually.")
    return {"health": h, "invalid": bad, "stale": stale, "dormant": dormant}


def write_sql(bad: list[dict]) -> Path:
    out = ROOT / "scripts" / "cleanup_invalid_picks.sql"
    ids = [str(r["id"]) for r in bad]
    lines = [
        "-- Cleanup: picks_history rows that can never be graded.",
        "--",
        "-- These rows have an empty match_date. backfill_results() selects on",
        "--   correct IS NULL AND match_date < today AND match_date != ''",
        "-- so they are skipped forever, and match_date is part of the UNIQUE key,",
        "-- so an undated fixture can overwrite another one.",
        "--",
        "-- record_pick() now rejects these at the write path (nigeria/db.py,",
        "-- validate_pick), so this is a one-off cleanup of pre-validation rows.",
        "--",
        "-- REVIEW BEFORE RUNNING. Nothing here executes automatically.",
        f"-- Generated from live data: {len(ids)} row(s).",
        "",
        "BEGIN;",
        "",
        "-- 1. Confirm the scope before deleting.",
        "SELECT id, match_date, league, home, away, pick_label, created_at",
        "  FROM picks_history",
        " WHERE match_date IS NULL OR TRIM(match_date) = '';",
        "",
        "-- 2. Expected row count.",
        "SELECT COUNT(*) AS rows_to_delete",
        "  FROM picks_history",
        " WHERE match_date IS NULL OR TRIM(match_date) = '';",
        "",
        "-- 3. The delete. Predicate-based, so it stays correct even if ids shift.",
        "DELETE FROM picks_history",
        " WHERE match_date IS NULL OR TRIM(match_date) = '';",
        "",
    ]
    if ids:
        lines += [
            "-- Equivalent explicit form, for the ids present when this was generated:",
            "-- DELETE FROM picks_history WHERE id IN (" + ", ".join(ids) + ");",
            "",
        ]
    lines += [
        "-- 4. Verify, then COMMIT. ROLLBACK if the count looks wrong.",
        "SELECT COUNT(*) AS remaining_invalid",
        "  FROM picks_history",
        " WHERE match_date IS NULL OR TRIM(match_date) = '';",
        "",
        "-- COMMIT;",
        "ROLLBACK;  -- default to safe; change to COMMIT deliberately",
        "",
    ]
    out.write_text("\n".join(lines), encoding="utf-8")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--write-sql", action="store_true",
                    help="regenerate scripts/cleanup_invalid_picks.sql")
    args = ap.parse_args()
    res = report()
    if args.write_sql:
        p = write_sql(res["invalid"])
        print(f"\n  wrote {p.relative_to(ROOT)} ({len(res['invalid'])} row(s), not executed)")
