#!/usr/bin/env python3
"""Recount the historical match set quoted on the landing page.

The landing page states how many matches the model is fitted on. That figure
has to be recomputable, not remembered — this is the script the constant in
web/lib/trackRecord.ts points at. Run it after adding leagues or seasons and
update TRAINING_MATCHES / TRAINING_SPAN if the count has moved.

    python3 scripts/count_training_matches.py

Counts distinct (date, home, away) triples so a fixture appearing in both a
league file and a per-season file is not counted twice.
"""
from __future__ import annotations

import csv
import glob
import re

# Season-probability and fixture files are model *output* and upcoming games,
# not played matches — including them would inflate the count.
EXCLUDE = ("season_probs", "fixtures", "_bundle")
PATTERNS = ("club/data/*/*.csv", "data/*.csv", "epl/data/*.csv")


def year_of(date_str: str) -> int | None:
    """Extract a 4-digit year, expanding dd/mm/yy correctly.

    Naive splitting reads the DAY as the year on two-digit dates, which is how
    a "2012-2031" span appeared for a dataset ending in 2026.
    """
    m = re.search(r"(?:^|\D)(\d{4})(?:\D|$)", date_str)
    if m:
        return int(m.group(1))
    m = re.match(r"^\d{1,2}[/-]\d{1,2}[/-](\d{2})$", date_str)
    if not m:
        return None
    yy = int(m.group(1))
    return 2000 + yy if yy < 80 else 1900 + yy


def main() -> None:
    seen: set[tuple[str, str, str]] = set()
    years: dict[int, int] = {}
    leagues: set[str] = set()

    for pattern in PATTERNS:
        for path in glob.glob(pattern):
            if any(k in path for k in EXCLUDE):
                continue
            try:
                with open(path, encoding="utf-8", errors="ignore") as fh:
                    rows = list(csv.DictReader(fh))
            except OSError:
                continue
            for row in rows:
                home = row.get("HomeTeam") or row.get("Home")
                away = row.get("AwayTeam") or row.get("Away")
                date = (row.get("Date") or row.get("date") or "").strip()
                if not (home and away and date):
                    continue
                key = (date, home, away)
                if key in seen:
                    continue
                seen.add(key)
                leagues.add(path.split("/")[2] if path.startswith("club/") else path)
                y = year_of(date)
                if y and 1990 <= y <= 2027:
                    years[y] = years.get(y, 0) + 1

    print(f"unique matches : {len(seen):,}")
    if years:
        print(f"span           : {min(years)}–{max(years)}")
    print("\nSet TRAINING_MATCHES in web/lib/trackRecord.ts to the count above.")


if __name__ == "__main__":
    main()
