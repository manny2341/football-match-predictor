"""Build the day's three TikTok posts for BankerAI into one dated folder.

Usage:
    python3 marketing/tiktok/make_three_posts.py            # ~/Desktop/BankerAI-TikTok/<date>
    python3 marketing/tiktok/make_three_posts.py --out DIR

Writes:
    1-0900-todays-games/      the board: the day's best-followed fixtures with
                              Home / Draw / Away chances (make_daily_post.py)
    2-1500-match-of-the-day/  one big fixture: both sides' last five, the
                              head-to-head and the model's chances
    3-2100-results/           how the last WhatsApp drop's free picks settled,
                              every one of them, losses included
    README.txt                what is in each folder and when to schedule it

Each post folder holds post.mp4 (upload this to TikTok Studio and schedule
it), slide*.jpg (the same frames, for a photo post from the app) and
caption.txt (paste into the caption box). A post with nothing worth saying
is skipped and its folder holds SKIPPED.txt with the reason: no filler.

Owner decision 9 Nov 2026: three posts a day for the Nigerian audience,
scheduled by the owner in TikTok Studio. Public data only, no hit rate, no
odds, no bookmakers, 18+ on every frame.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_daily_post import (  # noqa: E402
    HEAD, POPULAR, TOP_LEAGUES, UEFA_CLUB, WAT, build_board, candidates, get, priced, render,
)

EXTRA_CSS = """<style>
.badges{display:flex;gap:16px;margin:18px 0 10px}
.badge{width:96px;height:96px;border-radius:20px;display:flex;align-items:center;justify-content:center;font-size:48px;font-weight:700}
.W{background:#00A65F;color:#0E1116}.D{background:#3A4250;color:#F2F4F7}.L{background:#E5484D;color:#F2F4F7}
.team{font-size:56px;font-weight:700;margin-top:40px}
.goals{font-size:36px;color:#98A1AD}
.trio{display:flex;justify-content:space-between;margin:40px 0 50px}
.trio div{text-align:center;flex:1}.trio b{display:block;font-size:120px;line-height:1;color:#F2F4F7}
.trio span{font-size:34px;color:#98A1AD}
.meet{font-size:40px;color:#98A1AD;margin:10px 0}.meet b{color:#F2F4F7}
.res{border-top:2px solid #1A1F27;padding:26px 0}
.res .lg{font-size:28px;color:#98A1AD;text-transform:uppercase;letter-spacing:.06em}
.res .fx{font-size:46px;font-weight:700;margin:6px 0}
.res .pk{display:flex;justify-content:space-between;align-items:center;font-size:38px;color:#98A1AD}
.pill{font-size:34px;font-weight:700;padding:8px 22px;border-radius:999px}
.won{background:#00A65F;color:#0E1116}.lost{background:#E5484D;color:#F2F4F7}
.void{background:#3A4250;color:#F2F4F7}.pending{background:#F0C34A;color:#0E1116}
</style>"""
FOOT = "18+ · Model estimates, not guarantees"
OUTRO = ("<div class='brand'>Banker<b>AI</b></div><h1>Every match.<br><em>Free.</em></h1>"
         "<div class='url'>bankerai.ng</div><div class='sub'>35 leagues. Every published pick graded "
         "in public, losses included.</div>")
HASHTAGS = "#football #naijafootball #nigeria #footballpredictions #matchday"


def page(out: Path, i: int, inner: str, foot: str = FOOT) -> None:
    (out / f"s{i}.html").write_text(
        HEAD + EXTRA_CSS + f"<div class='safe'>{inner}</div><div class='foot'>{foot}</div></body></html>")


def kickoff(when: datetime) -> str:
    return when.astimezone(WAT).strftime("%A %-d %b · %-I:%M%p WAT").replace("AM", "am").replace("PM", "pm")


def skip(out: Path, reason: str) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    (out / "SKIPPED.txt").write_text(reason + "\n")
    return {"status": "skip", "reason": reason}


# --- 2. Match of the day ----------------------------------------------------

def build_match(out: Path, now: datetime) -> dict:
    # Scheduled for 3pm WAT: only a match that has not kicked off by then.
    post_at = datetime.combine(now.astimezone(WAT).date(), datetime.min.time(), WAT) + timedelta(hours=15)
    start = max(now, post_at + timedelta(minutes=30))
    # ...and one played the same Lagos day. A 30-hour window let Thursday's
    # post pick a Friday game and Friday and Saturday both pick Newcastle v
    # Arsenal (simulated on 9 Nov 2026).
    today = now.astimezone(WAT).date()
    rows = [r for r in priced([f for f in candidates(start, 30) if f["when"].astimezone(WAT).date() == today], 6)
            if r["league"] in TOP_LEAGUES or r["home_name"] in POPULAR or r["away_name"] in POPULAR]
    if not rows:
        return skip(out, "No Champions League, Premier League, La Liga, Serie A, Bundesliga, Ligue 1 "
                         "or big-club fixture kicking off today after 3:30pm WAT.")
    r = rows[0]
    out.mkdir(parents=True, exist_ok=True)
    lg, home, away = r["league"], r["home"], r["away"]
    q = lambda **k: "&".join(f"{a}={__import__('urllib.parse').parse.quote(str(b))}" for a, b in k.items())
    if lg in UEFA_CLUB:
        # A European tie: each side's form is from its own league, under the
        # name that league's data uses, and there is no shared h2h feed.
        from club.cross_league import calibrated_team_elo, resolve_team_name

        def league_form(team):
            hit = calibrated_team_elo(team)
            if not hit:
                return {}
            return get(f"/team/form?{q(league=hit[1], team=resolve_team_name(team), last_n=5)}") or {}
        fh, fa = league_form(home), league_form(away)
        h2h = {}
        form_note = "last 5 league games"
    else:
        fh = get(f"/team/form?{q(league=lg, team=home, last_n=5)}") or {}
        fa = get(f"/team/form?{q(league=lg, team=away, last_n=5)}") or {}
        h2h = get(f"/h2h?{q(league=lg, home=home, away=away)}") or {}
        form_note = "last 5"

    page(out, 0, f"<div class='kicker'>Match of the day · {escape(r['league_name'])}</div>"
                 f"<div class='teams'>{escape(r['home_name'])}<span class='vs'>vs</span>{escape(r['away_name'])}</div>"
                 f"<div class='when'>{kickoff(r['when'])}</div>"
                 "<div class='sub'>Form, head-to-head and the model's chances.</div>")

    def form_block(name, f):
        letters = [c for c in (f.get("form_string") or "") if c in "WDL"][:5]
        if not letters:
            return f"<div class='team'>{escape(name)}</div><div class='goals'>No recent games on record.</div>"
        badges = "".join(f"<div class='badge {c}'>{c}</div>" for c in letters)
        return (f"<div class='team'>{escape(name)}</div><div class='badges'>{badges}</div>"
                f"<div class='goals'>{f.get('goals_for', 0)} scored · {f.get('goals_against', 0)} conceded</div>")

    page(out, 1, "<div class='kicker'>Last 5 games · latest on the left</div>"
                 + form_block(r["home_name"], fh) + form_block(r["away_name"], fa))

    total = int(h2h.get("total") or 0)
    if total:
        meets = "".join(
            f"<div class='meet'>{escape(m['date'][:4])} · {escape(m['home'])} <b>{escape(m['score'])}</b> {escape(m['away'])}</div>"
            for m in (h2h.get("meetings") or [])[:3])
        h2h_html = (f"<div class='kicker'>Head-to-head · last {total} meetings</div>"
                    f"<div class='trio'><div><b>{h2h.get('home_team_wins', 0)}</b><span>{escape(r['home_name'])}</span></div>"
                    f"<div><b>{h2h.get('draws', 0)}</b><span>Draws</span></div>"
                    f"<div><b>{h2h.get('away_team_wins', 0)}</b><span>{escape(r['away_name'])}</span></div></div>{meets}")
    else:
        h2h_html = ("<div class='kicker'>Head-to-head</div><h1>No meetings<br><em>on record.</em></h1>"
                    "<div class='sub'>A first meeting in our data.</div>")
    page(out, 2, h2h_html)

    top = max(r["p"])
    labels = [f"{r['home_name']} win", "Draw", f"{r['away_name']} win"]
    bars = "".join(
        f"<div class='row {'top' if p == top else ''}'><div class='lab'><span>{escape(l)}</span>"
        f"<b>{p}%</b></div><div class='bar'><i style='width:{max(p, 2)}%'></i></div></div>"
        for l, p in zip(labels, r["p"]))
    page(out, 3, f"<div class='kicker'>The model's chances</div><div class='when'>{escape(r['home_name'])} vs "
                 f"{escape(r['away_name'])}</div>{bars}")
    page(out, 4, OUTRO, foot="18+ · Not a bookmaker · Play responsibly")
    render(out, 5)

    i = r["p"].index(top)
    hook = ("Model sees a draw as most likely." if i == 1 else
            f"Model gives {r['home_name'] if i == 0 else r['away_name']} {top}%.")
    when = r["when"].astimezone(WAT).strftime("%a %-I:%M%p").replace("AM", "am").replace("PM", "pm")
    caption = (f"Match of the day: {r['home_name']} vs {r['away_name']} ⚽ {hook} Who you dey back?\n\n"
               f"{r['league_name']}, {when} Nigerian time.\n"
               f"{r['home_name']} last 5: {fh.get('form_string') or 'n/a'} · {r['away_name']} last 5: {fa.get('form_string') or 'n/a'}\n\n"
               "Full analysis free at bankerai.ng (link in bio). Model estimates, not guarantees. 18+\n\n"
               f"{HASHTAGS}")
    return {"status": "ok", "caption": caption, "match": f"{r['home_name']} vs {r['away_name']}",
            "chances": r["p"], "home": r["home_name"], "away": r["away_name"],
            "league": r["league_name"], "kickoff": when, "kickoff_wat": r["when"].astimezone(WAT).isoformat(),
            "form_home": fh.get("form_string") or "", "form_away": fa.get("form_string") or "",
            "form_note": form_note, "european": lg in UEFA_CLUB}


# --- 3. Results ---------------------------------------------------------------

def plain_selection(selection: str) -> str:
    """The pick in words the posts may use: "stake" and "DNB" are betting terms."""
    return re.sub(r"^(.+) DNB(?: \(stake back on draw\))?$", r"\1 to win (void if draw)", selection or "")


def build_results(out: Path, now: datetime) -> dict:
    data = get("/social/free-results") or {}
    # Every pick of the drop is shown, a pending one as PENDING: the post says
    # "every one we gave out", so none may be left off. Skip only when none
    # has settled yet.
    results = list(data.get("results") or [])
    if not data.get("day") or not any(x.get("outcome") != "pending" for x in results):
        return skip(out, "No settled free picks from the last WhatsApp drop yet.")
    names = {l["code"]: l["name"] for l in (get("/leagues") or [])}
    for x in results:
        x["league"] = names.get(x.get("league"), x.get("league"))
        x["selection"] = plain_selection(x.get("selection"))
    out.mkdir(parents=True, exist_ok=True)
    day = datetime.fromisoformat(data["day"]).date()
    today = now.astimezone(WAT).date()
    label = "Yesterday's" if day == today - timedelta(days=1) else f"{day:%A}'s"

    page(out, 0, f"<div class='brand'>Banker<b>AI</b></div><h1>{label} free picks.<br><em>How they did.</em></h1>"
                 "<div class='sub'>Every one we gave out, wins and losses, as published before kick-off.</div>")
    word = {"won": "WON", "lost": "LOST", "void": "VOID", "pending": "PENDING"}
    chunks = [results[i:i + 4] for i in range(0, len(results), 4)]
    for n, chunk in enumerate(chunks, 1):
        rows_html = "".join(
            f"<div class='res'><div class='lg'>{escape(str(x.get('league') or ''))}</div>"
            f"<div class='fx'>{escape(x['home'])} {escape(x.get('score') or 'vs')} {escape(x['away'])}</div>"
            f"<div class='pk'><span>{escape(str(x.get('selection') or ''))}</span>"
            f"<span class='pill {x['outcome']}'>{word.get(x['outcome'], x['outcome'].upper())}</span></div></div>"
            for x in chunk)
        page(out, n, f"<div class='kicker'>{label} free picks</div>{rows_html}")
    last = len(chunks) + 1
    page(out, last, "<div class='brand'>Banker<b>AI</b></div><h1>Saved before kick-off.<br><em>Losses stay on the record.</em></h1>"
                    "<div class='url'>bankerai.ng</div><div class='sub'>See every result on the Track Record.</div>",
         foot="18+ · Not a bookmaker · Play responsibly")
    render(out, last + 1)

    mark = {"won": "✅", "lost": "❌", "void": "↩️", "pending": "⏳"}
    lines = "\n".join(f"{mark.get(x['outcome'], '•')} "
                      f"{x['home']} vs {x['away']}: {x.get('selection')}" for x in results)
    caption = (f"{label} free picks, wins and losses 👇 We no dey hide the L's.\n\n{lines}\n\n"
               "Every pick is saved before kick-off and graded after the final whistle. "
               "Full record: bankerai.ng/track-record (link in bio). 18+\n\n"
               "#football #naijafootball #nigeria #footballresults #matchday")
    return {"status": "ok", "caption": caption, "day": data["day"], "results": len(results),
            "rows": results, "label": label}


# --- the three together --------------------------------------------------------

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--now", help="pretend it is this ISO time (testing only)")
    a = ap.parse_args()
    now = datetime.fromisoformat(a.now) if a.now else datetime.now(timezone.utc)
    root = Path(a.out or Path.home() / "Desktop" / "BankerAI-TikTok" / now.astimezone(WAT).date().isoformat())
    root.mkdir(parents=True, exist_ok=True)

    plan = [("1-0900-todays-games", "9:00am WAT"), ("2-1500-match-of-the-day", "3:00pm WAT"),
            ("3-2100-results", "9:00pm WAT")]
    summary = {}
    board = build_board(root / plan[0][0], now)
    if board.get("status") == "ok":
        (root / plan[0][0] / "caption.txt").write_text(board["description"] + "\n")
    else:
        (root / plan[0][0] / "SKIPPED.txt").write_text(board["reason"] + "\n")
    summary[plan[0][0]] = board
    summary[plan[1][0]] = build_match(root / plan[1][0], now)
    if summary[plan[1][0]].get("status") == "ok":
        (root / plan[1][0] / "caption.txt").write_text(summary[plan[1][0]]["caption"] + "\n")
    summary[plan[2][0]] = build_results(root / plan[2][0], now)
    if summary[plan[2][0]].get("status") == "ok":
        (root / plan[2][0] / "caption.txt").write_text(summary[plan[2][0]]["caption"] + "\n")

    # X versions: a 4:5 video (video.mp4), its last frame as card.jpg, and the post text (x_posts.py).
    import x_posts
    if summary[plan[0][0]].get("status") == "ok":
        x_posts.board(root / plan[0][0] / "x", summary[plan[0][0]])
    if summary[plan[1][0]].get("status") == "ok":
        x_posts.match(root / plan[1][0] / "x", summary[plan[1][0]])
    if summary[plan[2][0]].get("status") == "ok":
        x_posts.results(root / plan[2][0] / "x", summary[plan[2][0]])

    # Tidy: keep only what the owner uploads.
    for folder, _ in plan:
        for f in (root / folder).glob("s*.html"):
            f.unlink()
        for f in (root / folder).glob("s[0-9]*.png"):
            f.unlink()
        for name in ("shoot.cjs",):
            (root / folder / name).unlink(missing_ok=True)

    lines = [f"BankerAI TikTok posts for {now.astimezone(WAT):%A %-d %B %Y}", "",
             "In TikTok Studio (tiktok.com/tiktokstudio/upload): upload post.mp4, paste caption.txt,",
             "choose Schedule and the time below, Everyone can view, comments on,",
             "Content disclosure: Your brand. Add a trending sound if you like.",
             "",
             "X: each made post also has an x/ folder with video.mp4, card.jpg and post.txt.",
             "Post video.mp4 (card.jpg is its last frame, the fallback if the video won't upload)",
             "with the text at the same times; add the poll options where post.txt lists them",
             "(X does not allow media and a poll in one post: post the poll as a reply).", ""]
    for folder, when in plan:
        s = summary[folder]
        lines.append(f"{folder}: schedule for {when}" if s.get("status") == "ok"
                     else f"{folder}: SKIPPED ({s.get('reason')})")
    (root / "README.txt").write_text("\n".join(lines) + "\n")
    print(json.dumps({"folder": str(root), **{k: v.get("status") for k, v in summary.items()}}, indent=1))


if __name__ == "__main__":
    main()
