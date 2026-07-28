"""
Cross-league team-Elo priors — cold-start fix.

Fixes the "newly-promoted team gets flat 1500 Elo" bug in `add_elo()`. Runs
`add_elo` on every league we have data for, harvests the final Elo per team,
and writes a global registry that later feature builds consume.

Registry shape:
  { team_name: { league_code: final_elo, ... }, ... }

Output: `club/data/global_team_elos.json`

Usage:
  python -m club.cross_league_priors            # build + save
  python -m club.cross_league_priors --print    # build + print, no save
  python -m club.cross_league_priors --dry-run  # print what would change

Run this ONCE (or whenever you add new league data). Then re-run
`python -m club.build_features` for every league so their processed.parquet
files pick up the priors, then re-train.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd

from club.build_features import add_elo, load_raw, PRIORS_PATH
from club.leagues import all_codes, league_info


def harvest_league(code: str, as_of: str | None = None) -> dict[str, float]:
    """Elo per team for one league, using only matches played before `as_of`.

    LEAKAGE NOTE. This used to run over the *entire* history and return the
    final Elo — a team's rating as of today. `add_elo()` then used that value
    to seed the same team's cold start at an earlier date, so a club promoted
    in 2021 was seeded with strength derived from matches that had not been
    played yet. That is lookahead straight into the training features.

    `as_of` bounds the harvest. Callers building features for a point in time
    should pass that time; the registry is then honest for any row at or after
    it. Left as None only for the "current state" registry used for LIVE
    prediction, where using all history is correct — nothing is in the future
    relative to a fixture that hasn't kicked off.
    """
    df = load_raw(code)
    if as_of is not None:
        df = df[df["Date"] < pd.Timestamp(as_of)]
        if df.empty:
            return {}
    df = add_elo(df)   # no league/prior_registry — pure per-league run
    return df.attrs.get("final_elos", {})


def build_registry(codes: list[str], as_of: str | None = None) -> dict[str, dict[str, float]]:
    """Merge per-league final Elos into a `{team: {league: elo}}` registry.
    A team that appears in multiple leagues (rare but possible — cup ties,
    renamed clubs, promoted/relegated squads) gets one entry per league.
    """
    registry: dict[str, dict[str, float]] = {}
    for code in codes:
        info = league_info(code)
        try:
            elos = harvest_league(code, as_of=as_of)
        except FileNotFoundError as e:
            print(f"  ! {code}: skipped ({e})")
            continue
        print(f"  {info['flag']} {code:>5} · {len(elos)} teams harvested")
        for team, elo in elos.items():
            registry.setdefault(team, {})[code] = round(float(elo), 2)
    return registry


def diff_summary(new: dict, old: dict) -> None:
    """Print a compact diff so you know what changed since the last run."""
    added = set(new) - set(old)
    removed = set(old) - set(new)
    common = set(new) & set(old)
    changed = sum(1 for t in common if new[t] != old.get(t))
    print(f"\n  ↑ {len(added)} new team(s)   ↓ {len(removed)} dropped   ~ {changed} updated")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--print", action="store_true", help="dump JSON to stdout instead of saving")
    p.add_argument("--dry-run", action="store_true", help="show diff summary without saving")
    p.add_argument("--as-of", default=None,
                   help="Only use matches before this date (YYYY-MM-DD). Required when "
                        "building priors for a historical point — without it the registry "
                        "carries today's ratings backwards and leaks the future into "
                        "training features.")
    args = p.parse_args()

    print("Harvesting Elo across all leagues…")
    registry = build_registry(all_codes(), as_of=args.as_of)
    print(f"\nRegistry: {len(registry)} unique team(s) across "
          f"{len({lg for entries in registry.values() for lg in entries})} league(s)")

    if args.print:
        print(json.dumps(registry, indent=2, sort_keys=True))
        return

    old = {}
    if PRIORS_PATH.exists():
        try:
            old = json.loads(PRIORS_PATH.read_text())
        except (json.JSONDecodeError, OSError):
            old = {}
    diff_summary(registry, old)

    if args.dry_run:
        print(f"\n(dry-run — {PRIORS_PATH.name} not written)")
        return

    PRIORS_PATH.parent.mkdir(parents=True, exist_ok=True)
    PRIORS_PATH.write_text(json.dumps(registry, indent=2, sort_keys=True))
    print(f"\n→ wrote {PRIORS_PATH.relative_to(PRIORS_PATH.parents[2])}")


if __name__ == "__main__":
    main()
