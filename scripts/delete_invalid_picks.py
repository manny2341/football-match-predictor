"""Delete picks_history rows that can never be graded.

Companion to audit_picks.py. Reports first, backs up to JSON, then deletes in a
single transaction and verifies. Requires --confirm; without it this is a dry
run and touches nothing.

The rows targeted have an empty or missing match_date. backfill_results()
selects on `correct IS NULL AND match_date < today AND match_date != ''`, so
they are skipped forever, and match_date is part of the UNIQUE key, so an
undated fixture can silently overwrite another one. record_pick() now rejects
them at the write path (nigeria/db.py, validate_pick), so this clears
pre-validation leftovers rather than papering over an ongoing bug.

    python -m scripts.delete_invalid_picks              # dry run
    python -m scripts.delete_invalid_picks --confirm    # delete

Against production, supply the DB the API uses:
    DATABASE_URL="$DATABASE_PUBLIC_URL" python -m scripts.delete_invalid_picks --confirm
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from nigeria.db import get_conn, IS_POSTGRES  # noqa: E402

PREDICATE = "match_date IS NULL OR TRIM(match_date) = ''"


def _rows(c) -> list[dict]:
    res = c.execute(
        "SELECT id, match_date, league, home, away, pick_label, pick_team, "
        "       pick_prob, confidence, fair_odds, created_at "
        f"FROM picks_history WHERE {PREDICATE} ORDER BY id"
    ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in res]


def _count(c, where: str) -> int:
    r = c.execute(f"SELECT COUNT(*) AS n FROM picks_history WHERE {where}").fetchone()
    return int(list((r._d if IS_POSTGRES else dict(r)).values())[0]) if r else 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--confirm", action="store_true", help="actually delete")
    args = ap.parse_args()

    with get_conn() as c:
        total_before = _count(c, "1=1")
        graded_before = _count(c, "correct IS NOT NULL")
        rows = _rows(c)

    print(f"backend        : {'postgres' if IS_POSTGRES else 'sqlite'}")
    print(f"total rows     : {total_before}")
    print(f"graded rows    : {graded_before}")
    print(f"ungradable     : {len(rows)}")
    if not rows:
        print("\nnothing to delete")
        return 0

    print(f"\n{'id':>7}  {'league':6}  {'home':22}  {'away':22}  created_at")
    print("-" * 78)
    for r in rows:
        print(f"{str(r['id']):>7}  {(r['league'] or ''):6}  {(r['home'] or '')[:22]:22}  "
              f"{(r['away'] or '')[:22]:22}  {r.get('created_at') or ''}")

    # Back up before removing anything, so this is reversible.
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup = ROOT / "scripts" / f"invalid_picks_backup_{stamp}.json"
    backup.write_text(json.dumps(rows, indent=2, default=str), encoding="utf-8")
    print(f"\nbacked up {len(rows)} row(s) -> {backup.relative_to(ROOT)}")

    if not args.confirm:
        print("\nDRY RUN — nothing deleted. Re-run with --confirm.")
        return 0

    with get_conn() as c:
        deleted = _count(c, PREDICATE)
        c.execute(f"DELETE FROM picks_history WHERE {PREDICATE}")
        remaining = _count(c, PREDICATE)
        total_after = _count(c, "1=1")
        graded_after = _count(c, "correct IS NOT NULL")

    print(f"\ndeleted            : {deleted}")
    print(f"remaining invalid  : {remaining}")
    print(f"total rows         : {total_before} -> {total_after}")
    print(f"graded rows        : {graded_before} -> {graded_after}"
          + ("   (unchanged, as expected)" if graded_before == graded_after else "   ** CHANGED — investigate **"))
    if remaining or graded_before != graded_after:
        print("\n! unexpected result — restore from the backup above if needed")
        return 1
    print("\nok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
