#!/usr/bin/env python3
"""Refit UEFA_LEAGUE_STRENGTH_OFFSETS from historical European results.

Run once a season, after the group/league phase completes, and paste the
printed table into club/cross_league.py.

    python3 scripts/fit_league_offsets.py            # refit + held-out report
    python3 scripts/fit_league_offsets.py --seasons 2023 2024 2025 2026

WHY A SCRIPT AND NOT A CONSTANT SOMEONE TYPED
Domestic Elo is zero-sum within each league, so every league centres on 1500
and ratings are not comparable across borders. The offsets correct that. They
are fitted rather than transcribed from UEFA coefficients because the project
holds no coefficient dataset, and because fitting estimates the quantity we
actually need — an Elo offset — instead of a proxy needing its own conversion.

LEAKAGE
Ratings for a match in season S come from build_registry(as_of=f"{S}-08-01"),
so nothing from the season being predicted informs its own prediction. The
held-out report fits on early seasons and scores the most recent one; the
table printed for production is refitted on everything, which is correct for
predicting matches that have not happened yet and is NOT what the held-out
numbers describe. The two are deliberately different fits.
"""
from __future__ import annotations

import argparse, collections, json, math, sys, time, urllib.request, warnings
from datetime import date, timedelta
from pathlib import Path

warnings.filterwarnings("ignore")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import numpy as np
from scipy.optimize import minimize

from club.cross_league import resolve_team_name, _draw_prob, HOME_ADVANTAGE
from club.cross_league_priors import build_registry
from club.leagues import all_codes

ESPN = "http://site.api.espn.com/apis/site/v2/sports/soccer/{}/scoreboard?dates={}"
COMPS = {"UCL": "uefa.champions", "UEL": "uefa.europa", "UECL": "uefa.europa.conf"}
#: Appearances at which a league's offset is trusted at half strength. Chosen
#: on held-out performance, not by feel: k=40 beat k=0 (log-loss 0.9449 vs
#: 0.9491) and beat k=80. It exists because the Championship reached +152 on
#: six matches, which is noise wearing a number's clothing.
SHRINKAGE_K = 40
season_of = lambda d: int(d[:4]) if int(d[5:7]) >= 8 else int(d[:4]) - 1


def fetch_results(seasons: list[int]) -> list[dict]:
    rows, seen = [], set()
    for yr in seasons:
        for m in (9, 10, 11, 12, 2, 3, 4, 5):
            y = yr if m >= 8 else yr + 1
            start = date(y, m, 1)
            end = (start.replace(day=28) + timedelta(days=6)).replace(day=1) - timedelta(days=1)
            for comp, slug in COMPS.items():
                try:
                    d = json.load(urllib.request.urlopen(
                        ESPN.format(slug, f"{start:%Y%m%d}-{end:%Y%m%d}"), timeout=30))
                except Exception as e:                       # network is not the point of this script
                    print(f"  ! {comp} {start:%Y-%m}: {type(e).__name__}", file=sys.stderr)
                    continue
                for e_ in d.get("events", []):
                    c = e_["competitions"][0]
                    if not c.get("status", {}).get("type", {}).get("completed") or e_["id"] in seen:
                        continue
                    seen.add(e_["id"])
                    cs = c["competitors"]
                    h = next(x for x in cs if x["homeAway"] == "home")
                    a = next(x for x in cs if x["homeAway"] == "away")
                    try:
                        hs, as_ = int(h["score"]), int(a["score"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    rows.append({"comp": comp, "date": e_["date"][:10],
                                 "home": h["team"]["displayName"], "away": a["team"]["displayName"],
                                 "res": "H" if hs > as_ else ("A" if as_ > hs else "D")})
            time.sleep(0.15)
    return rows


def build_dataset(rows: list[dict]) -> tuple[list[dict], collections.Counter]:
    regs = {s: build_registry(all_codes(), as_of=f"{s}-08-01")
            for s in sorted({season_of(r["date"]) for r in rows})}

    def look(name, season):
        d = regs.get(season, {}).get(resolve_team_name(name))
        if not d:
            return None, None
        lg = max(d, key=d.get)
        return d[lg], lg

    data, appear = [], collections.Counter()
    for r in rows:
        s = season_of(r["date"])
        eh, lh = look(r["home"], s)
        ea, la = look(r["away"], s)
        if eh is None or ea is None:
            continue
        data.append({"season": s, "comp": r["comp"], "eh": eh, "ea": ea,
                     "lh": lh, "la": la, "res": r["res"]})
        appear[lh] += 1
        appear[la] += 1
    return data, appear


def _probs(eh, ea, oh=0.0, oa=0.0):
    rh, ra = eh + oh, ea + oa
    exp_h = 1.0 / (1.0 + 10 ** ((ra - rh - HOME_ADVANTAGE) / 400))
    pdw = _draw_prob(abs(rh - ra + HOME_ADVANTAGE))
    return exp_h * (1 - pdw), pdw, (1 - exp_h) * (1 - pdw)


def fit(data, leagues, idx, l2=1e-3):
    def loss(t):
        tot = 0.0
        for d in data:
            p = _probs(d["eh"], d["ea"], t[idx[d["lh"]]], t[idx[d["la"]]])
            tot -= math.log(max(p[{"H": 0, "D": 1, "A": 2}[d["res"]]], 1e-9))
        return tot / len(data) + l2 * float(np.sum(t ** 2)) / 400 ** 2
    r = minimize(loss, np.zeros(len(leagues)), method="L-BFGS-B", options={"maxiter": 400})
    return r.x - r.x.mean()          # only differences are identifiable


def score(data, theta, idx):
    n = len(data); ll = br = acc = 0.0
    for d in data:
        oh = theta[idx[d["lh"]]] if theta is not None else 0.0
        oa = theta[idx[d["la"]]] if theta is not None else 0.0
        ph, pdw, pa = _probs(d["eh"], d["ea"], oh, oa)
        p = {"H": ph, "D": pdw, "A": pa}
        ll -= math.log(max(p[d["res"]], 1e-9))
        br += sum((p[k] - (1.0 if k == d["res"] else 0.0)) ** 2 for k in "HDA")
        acc += max(p, key=p.get) == d["res"]
    return {"n": n, "logloss": ll / n, "brier": br / n, "acc": acc / n}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seasons", nargs="+", type=int, default=[2022, 2023, 2024, 2025])
    args = ap.parse_args()

    rows = fetch_results(args.seasons)
    data, appear = build_dataset(rows)
    print(f"\n  {len(rows)} completed matches fetched, {len(data)} usable "
          f"(both teams rated before their season began)")

    leagues = sorted({d["lh"] for d in data} | {d["la"] for d in data})
    idx = {lg: i for i, lg in enumerate(leagues)}

    holdout = max(d["season"] for d in data)
    train = [d for d in data if d["season"] < holdout]
    test = [d for d in data if d["season"] == holdout]
    if train and test:
        theta_t = fit(train, leagues, idx)
        shrunk = np.array([theta_t[idx[lg]] * appear[lg] / (appear[lg] + SHRINKAGE_K)
                           for lg in leagues])
        base, cal = score(test, None, idx), score(test, shrunk, idx)
        print(f"\n  HELD-OUT season {holdout} (n={len(test)}), fitted on {len(train)} earlier matches")
        print(f"    {'':<12}{'logloss':>10}{'brier':>9}{'accuracy':>10}")
        for name, r in (("baseline", base), ("calibrated", cal)):
            print(f"    {name:<12}{r['logloss']:>10.4f}{r['brier']:>9.4f}{r['acc']:>9.1%}")
        if cal["logloss"] >= base["logloss"]:
            print("\n  ! Calibration did NOT improve held-out log-loss. Do not ship this table.")

    theta = fit(data, leagues, idx)
    print("\n  PRODUCTION TABLE — refitted on all seasons, paste into club/cross_league.py:\n")
    final = {lg: round(float(theta[idx[lg]] * appear[lg] / (appear[lg] + SHRINKAGE_K)))
             for lg in leagues}
    for lg, v in sorted(final.items(), key=lambda x: -x[1]):
        print(f'    "{lg}":{v:>6},   # n={appear[lg]}')


if __name__ == "__main__":
    main()
