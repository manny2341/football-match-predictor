"""
Pull all available season CSVs for one (or all) football-data.co.uk league(s).

  python -m club.scrape_data                    # all supported leagues
  python -m club.scrape_data --league SP1       # La Liga only

For E0 (Premier League), reuses cached CSVs already sitting in the parent
project's data/ folder when available.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import pandas as pd
import requests

from club.leagues import LEAGUES, all_codes, league_data_dir, league_info

ROOT = Path(__file__).resolve().parent
PARENT_DATA = ROOT.parent / "data"

URL = "https://www.football-data.co.uk/mmz4281/{season}/{code}.csv"


def _fetch(code: str, season: str, refresh: bool = False) -> Path | None:
    """Download one season's results file.

    `refresh` re-downloads even when the file is already on disk, and the
    CURRENT season always passes it.

    A completed season never changes, so caching it is right. The season in
    progress gains rows every matchday, and this function used to return the
    cached copy for that one too — which meant _refresh_results_csv(), whose
    entire purpose is re-downloading before grading, fetched nothing at all
    once a file existed. Measured before the fix: 22 of 35 leagues held
    results more than nine days old, several more than fifty, and La Liga
    stopped at 7 September while football-data had it through the 20th,
    including Ath Madrid 2-1 Real Madrid.

    Nothing surfaced it because the log line said "present", which reads like
    success.
    """
    league_dir = league_data_dir(code, ROOT)
    league_dir.mkdir(parents=True, exist_ok=True)
    out = league_dir / f"{code}_{season}.csv"
    if out.exists() and not refresh:
        print(f"    ✓ {out.name} present ({out.stat().st_size / 1024:.0f} KB)")
        return out

    # Reuse the parent EPL project's cached E0 files if present.
    if code == "E0":
        parent_copy = PARENT_DATA / f"E0_{season}.csv"
        if parent_copy.exists():
            out.write_bytes(parent_copy.read_bytes())
            print(f"    ← copied {out.name} from parent project data/")
            return out

    url = URL.format(season=season, code=code)
    print(f"    ↓ {out.name} from football-data.co.uk…")
    try:
        r = requests.get(url, timeout=60)
        r.raise_for_status()
    except Exception as e:
        print(f"      ! {e}")
        return None
    if len(r.content) < 1024:
        print(f"      ! empty (season may not have started)")
        return None

    # Verify the file is the division we asked for.
    #
    # Before a season is published, football-data.co.uk does not 404 — its
    # content negotiation serves a SIMILARLY NAMED file instead. Requesting
    # 2627/E0.csv returned National League data (Div=EC); SP1 returned SC1,
    # SP2 returned SC2. Single-character substitutions, delivered with HTTP
    # 200 and a valid CSV body, so every existing check passed and twelve
    # Conference fixtures were filed as Premier League.
    #
    # Nothing downstream can recover from this: the rows look structurally
    # perfect. They are only wrong about which competition they belong to.
    div = _first_division(r.content)
    if div and div != code:
        print(f"      ! served {div} data for a {code} request — not saved "
              f"(season likely not published yet)")
        return None

    out.write_bytes(r.content)
    print(f"      saved ({out.stat().st_size / 1024:.0f} KB)")
    return out


def _first_division(raw: bytes) -> str | None:
    """The Div value on the first data row, or None if the file has no Div
    column. Tolerates the UTF-8 BOM football-data ships on some files."""
    try:
        text = raw.decode("latin-1", errors="replace")
        lines = [ln for ln in text.splitlines() if ln.strip()][:2]
        if len(lines) < 2:
            return None
        # Read as latin-1, football-data's UTF-8 BOM decodes to "ï»¿" rather
        # than to a BOM character, so stripping only "\ufeff" leaves "ï»¿Div"
        # and the column is never recognised.
        def clean(x: str) -> str:
            return x.strip().strip('"').lstrip("\ufeff").lstrip("ï»¿")
        header = [clean(h) for h in lines[0].split(",")]
        if not header or header[0] != "Div":
            return None
        return clean(lines[1].split(",")[0]) or None
    except Exception:
        return None

def _fetch_single_file(code: str, url: str) -> Path | None:
    """Download a league whose data lives in one all-seasons CSV (e.g. MLS)."""
    league_dir = league_data_dir(code, ROOT)
    league_dir.mkdir(parents=True, exist_ok=True)
    out = league_dir / f"{code}_all.csv"
    print(f"    ↓ {out.name} from {url}…")
    try:
        r = requests.get(url, timeout=60)
        r.raise_for_status()
    except Exception as e:
        print(f"      ! {e}")
        return None
    if len(r.content) < 1024:
        print(f"      ! empty response")
        return None
    out.write_bytes(r.content)
    print(f"      saved ({out.stat().st_size / 1024:.0f} KB)")
    return out


def scrape_league(code: str) -> list[Path]:
    info = league_info(code)
    print(f"\n=== {info['flag']} {info['name']} ({code}) ===")

    # Alternate downloader for single-file sources (MLS + friends).
    if info.get("source") == "new_leagues_single_file":
        p = _fetch_single_file(code, info["source_url"])
        if p is None:
            return []
        df = pd.read_csv(p, encoding="latin-1")
        print(f"  → single-file source · {len(df):,} matches across {df['Season'].nunique()} seasons")
        return [p]

    saved = []
    # The last entry is the season in progress; it is the only one that can
    # gain rows, and the only one worth spending a request on every run.
    seasons = list(info["seasons"])
    current = seasons[-1] if seasons else None
    for s in seasons:
        p = _fetch(code, s, refresh=(s == current))
        if p is not None and p.exists() and p.stat().st_size > 1024:
            saved.append(p)

    if saved:
        latest = pd.read_csv(saved[-1], encoding="latin-1")
        latest_date = pd.to_datetime(latest["Date"], dayfirst=True).max().date()
        print(f"  → {len(saved)} seasons · latest={saved[-1].name} · "
              f"{len(latest)} matches through {latest_date}")
    return saved


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--league", default=None,
                   help="League code (E0/SP1/D1/I1/F1). Default: all.")
    args = p.parse_args()
    codes = [args.league] if args.league else all_codes()
    for c in codes:
        scrape_league(c)
    print("\n→ Next: python -m club.build_features --league <code>")


if __name__ == "__main__":
    main()
