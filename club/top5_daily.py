"""
"Top 5 picks a day" — what it actually returned over the last 30 days.

WHY THIS ISN'T JUST A WIN RATE
------------------------------
"Combined win rate of the top 5 daily" sounds like one number. It's three, and
they disagree with each other:

  hit rate    what share of the individual picks won
  acca rate   how often ALL FIVE landed on the same day — which is what
              "combined" implies to most readers, and is dramatically lower
              (five picks at 65% each land together ~12% of the time)
  ROI         what flat staking them at real closing prices actually returned

Only the third one tells you whether the strategy makes money. A high hit rate
on short-odds favourites loses — that is precisely the shape of this product's
live record (64.7% hit rate at -9.2% ROI), so publishing the win rate alone
would be the most flattering and least honest number available.

It also runs two selections side by side over the identical fixtures:

  by CONFIDENCE   the model's raw probability — what the product ranks on today
  by EV           expected value against the closing price

That comparison is the real question. If confidence-ranking can't beat
EV-ranking, the ranking is picking favourites rather than value.

LEAK CONTROL
------------
Models are trained ONLY on matches before the 30-day window opens, then score
every day inside it. Nothing the model learned from happened after the fixture
it is predicting. Scoring uses the stored pre-match feature row, never a
current-day team snapshot.

    python -m club.top5_daily
    python -m club.top5_daily --days 30 --top 5
"""
from __future__ import annotations

import argparse
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

from club.leagues import all_codes, league_data_dir

warnings.filterwarnings("ignore")

ROOT = Path(__file__).resolve().parent
CLOSE = ["close_h", "close_d", "close_a"]
OUTCOME = ["H", "D", "A"]           # target 0/1/2


def devig(o: np.ndarray) -> np.ndarray:
    inv = 1.0 / o
    return inv / inv.sum(axis=1, keepdims=True)


def score_league(code: str, cutoff: pd.Timestamp, min_train: int = 600):
    """Train before `cutoff`, score everything on/after it. Returns scored rows."""
    pq = league_data_dir(code, ROOT) / "processed.parquet"
    if not pq.exists():
        return None
    df = pd.read_parquet(pq).sort_values("Date").reset_index(drop=True)
    if not set(CLOSE).issubset(df.columns):
        return None

    train = df[df["Date"] < cutoff]
    test = df[(df["Date"] >= cutoff) & df[CLOSE].notna().all(axis=1)]
    if len(train) < min_train or test.empty:
        return None

    from club.train import FEATURE_COLS
    from xgboost import XGBClassifier

    feats = [c for c in FEATURE_COLS if c in df.columns]
    model = XGBClassifier(
        n_estimators=400, max_depth=4, learning_rate=0.05,
        subsample=0.9, colsample_bytree=0.9, reg_lambda=1.0,
        objective="multi:softprob", num_class=3, eval_metric="mlogloss",
        random_state=42, tree_method="hist", n_jobs=-1,
    )
    model.fit(train[feats], train["target"].values, verbose=False)
    probs = model.predict_proba(test[feats])

    book = devig(test[CLOSE].values.astype(float))
    out = []
    for i, (_, row) in enumerate(test.iterrows()):
        # The model's own best call on this fixture.
        k = int(probs[i].argmax())
        p_model = float(probs[i][k])
        price = float(row[CLOSE[k]])           # closing price for that outcome
        p_book = float(book[i][k])
        out.append({
            "date": pd.Timestamp(row["Date"]).normalize(),
            "league": code,
            "home": row.get("HomeTeam"), "away": row.get("AwayTeam"),
            "sel": OUTCOME[k],
            "confidence": p_model,
            "book_prob": p_book,
            "price": price,
            # EV per 1 unit staked at the closing price.
            "ev": p_model * price - 1.0,
            "edge": p_model - p_book,
            "won": bool(int(row["target"]) == k),
        })
    return pd.DataFrame(out)


def summarise(daily: pd.DataFrame, label: str, top: int) -> dict:
    """Hit rate / ROI / acca rate for one selection rule."""
    n = len(daily)
    if n == 0:
        return {}
    hits = int(daily["won"].sum())
    # Flat 1 unit per pick at the closing price.
    pnl = np.where(daily["won"], daily["price"] - 1.0, -1.0).sum()

    # "Combined" as most people mean it: all N of that day's picks landing.
    by_day = daily.groupby("date")["won"]
    full_days = by_day.apply(lambda s: bool(s.all()) and len(s) == top)
    eligible = by_day.apply(lambda s: len(s) == top)
    n_days = int(eligible.sum())
    n_clean = int((full_days & eligible).sum())

    # What an acca of that day's picks would have paid, flat 1 unit per day.
    acca_pnl = 0.0
    for d, grp in daily.groupby("date"):
        if len(grp) != top:
            continue
        acca_pnl += (grp["price"].prod() - 1.0) if grp["won"].all() else -1.0

    return {
        "label": label,
        "picks": n,
        "hits": hits,
        "hit_rate": hits / n,
        "roi": pnl / n,
        "units": pnl,
        "avg_price": float(daily["price"].mean()),
        "days": n_days,
        "acca_wins": n_clean,
        "acca_rate": (n_clean / n_days) if n_days else 0.0,
        "acca_units": acca_pnl,
        "acca_roi": (acca_pnl / n_days) if n_days else 0.0,
        "book_hit_rate": float(daily["book_prob"].mean()),
    }


def show(s: dict) -> None:
    if not s:
        print("  (no picks)")
        return
    print(f"  {s['label']}")
    print(f"    picks {s['picks']:>4}   hit rate {100*s['hit_rate']:>5.1f}%   "
          f"(market implied {100*s['book_hit_rate']:.1f}%)   avg price {s['avg_price']:.2f}")
    print(f"    flat stake:  {s['units']:+.2f} u over {s['picks']} bets   "
          f"ROI {100*s['roi']:+.1f}% per bet")
    print(f"    all-{s.get('top','N')} acca: {s['acca_wins']}/{s['days']} days "
          f"({100*s['acca_rate']:.1f}%)   {s['acca_units']:+.2f} u   "
          f"ROI {100*s['acca_roi']:+.1f}% per day")


def build_report(days: int = 30, top: int = 5, json_path: "Path | None" = None) -> dict:
    """Compute the Top-N-per-day report, persist it, and return the payload.

    Extracted from main() so the daily refresh and the CLI share one code
    path. Always writes club/data/top5-daily.json, which is what the API
    serves; the copy under web/public is a build-time fallback for when the
    API is cold.
    """
    import json as _json
    from datetime import datetime, timezone

    end = pd.Timestamp.utcnow().tz_localize(None).normalize()
    cutoff = end - pd.Timedelta(days=days)

    frames = []
    for code in all_codes():
        try:
            r = score_league(code, cutoff)
        except Exception:
            continue
        if r is not None and not r.empty:
            frames.append(r)
    if not frames:
        raise RuntimeError("no leagues produced scored matches in this window")

    allrows = pd.concat(frames, ignore_index=True)

    def pick_top(by: str) -> pd.DataFrame:
        return (allrows.sort_values(by, ascending=False)
                       .groupby("date", group_keys=False)
                       .head(top))

    conf = summarise(pick_top("confidence"), "confidence", top); conf["top"] = top
    ev   = summarise(pick_top("ev"),         "ev",         top); ev["top"]   = top

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "window_days": days,
        "from": str(cutoff.date()),
        "to": str(end.date()),
        "top_n": top,
        "matches_scored": int(len(allrows)),
        "match_days": int(allrows["date"].nunique()),
        "leagues": int(allrows["league"].nunique()),
        "by_confidence": conf,
        "by_ev": ev,
        "full_days": conf.get("days", 0),
    }

    targets = [ROOT / "data" / "top5-daily.json"]
    if json_path is not None:
        targets.append(Path(json_path))
    for out in targets:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(_json.dumps(payload, indent=2))
    return payload


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--top", type=int, default=5)
    ap.add_argument("--json", default=None,
                    help="Also write the summary here (the web app reads this; "
                         "the report is far too heavy to compute per request).")
    args = ap.parse_args()

    end = pd.Timestamp.utcnow().tz_localize(None).normalize()
    cutoff = end - pd.Timedelta(days=args.days)
    print(f"Window: {cutoff.date()} → {end.date()}  ({args.days} days)")
    print("Models trained only on matches BEFORE the window opens.\n")

    frames = []
    for code in all_codes():
        try:
            r = score_league(code, cutoff)
        except Exception as e:
            print(f"  ! {code}: {e}")
            continue
        if r is not None and not r.empty:
            frames.append(r)
            print(f"  {code:<5} scored {len(r):>4} matches")
    if not frames:
        print("\nNo leagues produced scored matches in this window.")
        return

    allrows = pd.concat(frames, ignore_index=True)
    print(f"\nTotal graded matches in window: {len(allrows):,} "
          f"across {allrows['league'].nunique()} leagues, "
          f"{allrows['date'].nunique()} days\n")

    def pick_top(by: str) -> pd.DataFrame:
        return (allrows.sort_values(by, ascending=False)
                       .groupby("date", group_keys=False)
                       .head(args.top))

    print("=" * 74)
    print(f"TOP {args.top} PER DAY — last {args.days} days")
    print("=" * 74)
    for by, label in [("confidence", f"Ranked by ESTIMATED CHANCE (what the product does today)"),
                      ("ev",         f"Ranked by EV vs closing price")]:
        sel = pick_top(by)
        s = summarise(sel, label, args.top)
        s["top"] = args.top
        show(s)
        print()

    # Everything, for context: is the top-5 filter adding anything at all?
    base = summarise(allrows, "ALL matches in window (no selection)", args.top)
    base["top"] = args.top
    print("-" * 74)
    show(base)

    if args.json:
        import json
        from datetime import datetime, timezone

        conf = summarise(pick_top("confidence"), "confidence", args.top)
        ev = summarise(pick_top("ev"), "ev", args.top)
        payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "window_days": args.days,
            "from": str(cutoff.date()),
            "to": str(end.date()),
            "top_n": args.top,
            "matches_scored": int(len(allrows)),
            "match_days": int(allrows["date"].nunique()),
            "leagues": int(allrows["league"].nunique()),
            "by_confidence": conf,
            "by_ev": ev,
            # Carried so the UI can state the sample honestly rather than
            # implying these rates are settled. At n=70 the ROI confidence
            # interval spans roughly -24%..+35%.
            "full_days": conf.get("days", 0),
        }
        out = Path(args.json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(payload, indent=2))
        print(f"\n→ wrote {out}")


if __name__ == "__main__":
    main()
