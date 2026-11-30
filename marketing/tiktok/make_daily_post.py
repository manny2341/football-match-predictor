"""Build one day's TikTok post for BankerAI from the live model.

Usage:
    python3 marketing/tiktok/make_daily_post.py --out /some/empty/dir

Writes into --out:
    slide0.jpg ... slideN.jpg   1080x1920 JPEG photo-slideshow frames
    post.mp4                    the same slides as a video (30 fps, fades)
    post.json                   {"status": "ok"|"skip", "title", "description",
                                 "images": [...], "video": "...", "matches": [...]}

What it picks: the next domestic-league and European club fixtures (UCL, UEL,
UECL; national teams stay out while international picks are paused) kicking
off within 36 hours, widening to 72 hours if fewer
than three are found. Clubs with big Nigerian followings come first, then the
bigger leagues. Fewer than three fixtures even at 72 hours = status "skip":
better no post than a filler post.

Domestic chances come from the public /fixtures/chances feed, the numbers
every match page on bankerai.ng shows. European ties have no public feed, so
they are priced here with club.cross_league.predict_cross_league, the same
calibrated-Elo path production /predict and /picks use (on 24 Nov 2026 it
matched that day's UCL rows in picks_history exactly). Before this, a
Champions League Tuesday read as "a quiet midweek" and both posts skipped. No published picks, no hit rate, no odds, no bookmakers.

Needs: python3, ffmpeg, node 22 with the repo's web/node_modules (Playwright).
Owner decision 9 Nov 2026: audience is Nigeria, times in WAT, light Pidgin in
the caption, 18+ on every frame.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path

API = "https://bankerai-production.up.railway.app"
WAT = timezone(timedelta(hours=1))
HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(HERE))
from card_kit import split100  # noqa: E402

# European club competitions: in /leagues as elo_only, priced locally (above).
UEFA_CLUB = {"UCL": "Champions League", "UEL": "Europa League", "UECL": "Conference League"}

# Clubs with the biggest Nigerian followings, by the names /fixtures returns as
# home_display / away_display. A fixture with one of these leads the post.
POPULAR = {
    "Arsenal", "Chelsea", "Manchester United", "Manchester City", "Liverpool",
    "Tottenham", "Newcastle", "Aston Villa", "Real Madrid", "Barcelona",
    "Atletico Madrid", "Bayern Munich", "Borussia Dortmund", "Juventus",
    "Inter Milan", "AC Milan", "Napoli", "PSG",
    # The same clubs as the UEFA fixture feed names them.
    "Paris Saint-Germain", "Internazionale", "Atlético Madrid",
}
# Tie-break when several fixtures each have one big club (a Champions League
# night, all kicking off at 9pm): the most-followed in Nigeria lead. Without it
# Atlético v Viking was picked over Club Brugge v Liverpool (25 Nov 2026 test).
FOLLOWING = ["Manchester United", "Arsenal", "Chelsea", "Liverpool", "Manchester City",
             "Real Madrid", "Barcelona", "Bayern Munich", "Paris Saint-Germain", "PSG",
             "Juventus", "Tottenham", "Newcastle", "Aston Villa", "Inter Milan", "Internazionale",
             "AC Milan", "Napoli", "Borussia Dortmund", "Atletico Madrid", "Atlético Madrid"]
TOP_LEAGUES = {"UCL", "E0", "SP1", "I1", "D1", "F1"}
LEAGUE_ORDER = ["UCL", "E0", "SP1", "I1", "D1", "F1", "UEL", "E1", "N1", "P1", "T1", "SC0",
                "B1", "E2", "SP2", "I2", "D2", "F2", "MLS", "BRA"]


def get(path: str):
    """GET from the public API; None on failure. A 429 (the API allows 120
    fixture reads a minute) is retried after a pause rather than read as
    "no data", which once made a match day look empty."""
    import time
    import urllib.error
    for attempt in range(4):
        try:
            with urllib.request.urlopen(API + path, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 3:
                time.sleep(20 * (attempt + 1))
                continue
            return None
        except Exception:
            return None
    return None


_ALL_FIXTURES: list[dict] | None = None


def all_fixtures() -> list[dict]:
    """Every domestic fixture for the next three weeks, fetched once per run."""
    global _ALL_FIXTURES
    if _ALL_FIXTURES is None:
        leagues = [l for l in (get("/leagues") or [])
                   if (not l.get("elo_only") or l["code"] in UEFA_CLUB)
                   and l.get("has_fixtures") is not False]

        def league_fixtures(l):
            d = get(f"/fixtures?league={l['code']}&days=21") or {}
            name = UEFA_CLUB.get(l["code"], l["name"])
            return [dict(f, league=l["code"], league_name=name) for f in d.get("fixtures", [])]

        with ThreadPoolExecutor(6) as ex:
            _ALL_FIXTURES = [f for fs in ex.map(league_fixtures, leagues) for f in fs]
    return _ALL_FIXTURES


def candidates(now: datetime, hours: int) -> list[dict]:
    rows = [dict(f) for f in all_fixtures()]
    end = now + timedelta(hours=hours)
    out = []
    for f in rows:
        when = datetime.fromisoformat(f["date"])
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        if now < when <= end and f.get("predictable", True):
            f["when"] = when
            f["home_name"] = f.get("home_display") or f["home"]
            f["away_name"] = f.get("away_display") or f["away"]
            out.append(f)

    def rank(f):
        # Two big-following clubs (Newcastle vs Arsenal) beat one (City vs Fulham).
        popular = (f["home_name"] in POPULAR) + (f["away_name"] in POPULAR)
        lo = LEAGUE_ORDER.index(f["league"]) if f["league"] in LEAGUE_ORDER else len(LEAGUE_ORDER)
        follow = min((FOLLOWING.index(n) for n in (f["home_name"], f["away_name"]) if n in FOLLOWING),
                     default=len(FOLLOWING))
        return (-popular, follow, lo, f["when"])

    return sorted(out, key=rank)


def priced(fixtures: list[dict], want: int) -> list[dict]:
    def chances(f):
        if f["league"] in UEFA_CLUB:
            from club.cross_league import predict_cross_league
            c = predict_cross_league(f["home"], f["away"])
            if not c:
                return None
            return dict(f, p=split100(c["p_home"], c["p_draw"], c["p_away"]))
        q = urllib.parse.urlencode({"league": f["league"], "home": f["home"], "away": f["away"]})
        c = get(f"/fixtures/chances?{q}")
        if not c:
            return None
        return dict(f, p=split100(c["p_home"], c["p_draw"], c["p_away"]))

    with ThreadPoolExecutor(8) as ex:
        rows = [r for r in ex.map(chances, fixtures[:want * 3]) if r]
    return rows[:want]


def day_word(when: datetime, now: datetime) -> str:
    d, n = when.astimezone(WAT).date(), now.astimezone(WAT).date()
    if d == n:
        return "Today"
    if d == n + timedelta(days=1):
        return "Tomorrow"
    return when.astimezone(WAT).strftime("%A")


CSS = """
*{margin:0;box-sizing:border-box}
body{width:1080px;height:1920px;background:#0E1116;color:#F2F4F7;font-family:'Space Grotesk',sans-serif;overflow:hidden;position:relative}
.glow{position:absolute;inset:0;background:radial-gradient(900px 700px at 50% 38%,rgba(0,166,95,.20),transparent 70%)}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:72px 72px}
.safe{position:absolute;left:96px;right:150px;top:300px;bottom:420px;display:flex;flex-direction:column;justify-content:center}
.brand{font-weight:700;font-size:44px}.brand b{color:#2FCC7F}
.kicker{font-size:34px;color:#98A1AD;letter-spacing:.08em;text-transform:uppercase;font-weight:600}
h1{font-family:'Instrument Serif',serif;font-weight:400;font-size:118px;line-height:1.02;margin:28px 0}
h1 em{color:#2FCC7F;font-style:italic}
.sub{font-size:42px;color:#98A1AD;line-height:1.35}
.teams{font-size:84px;font-weight:700;line-height:1.08;letter-spacing:-.02em;margin:26px 0 8px}
.vs{color:#98A1AD;font-weight:500;font-size:52px;display:block;margin:6px 0}
.when{font-size:36px;color:#98A1AD;margin-bottom:64px}
.row{margin:0 0 40px}
.lab{display:flex;justify-content:space-between;font-size:44px;margin-bottom:14px;color:#98A1AD}
.lab b{color:#F2F4F7;font-size:56px}
.top .lab{color:#F2F4F7;font-weight:700}.top .lab b{color:#2FCC7F}
.bar{height:26px;border-radius:13px;background:#1A1F27;overflow:hidden}.bar i{display:block;height:100%;border-radius:13px;background:#3A4250}
.top .bar i{background:#00A65F}
.foot{position:absolute;left:96px;bottom:430px;font-size:30px;color:#98A1AD}
.url{font-size:92px;font-weight:700;color:#2FCC7F;margin:30px 0}
"""
HEAD = ("<!doctype html><html><head><meta charset='utf-8'>"
        "<link href='https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&"
        "family=Space+Grotesk:wght@400;500;600;700&display=swap' rel='stylesheet'>"
        f"<style>{CSS}</style></head><body><div class='glow'></div><div class='grid'></div>")


def write_slides(out: Path, rows: list[dict], heading: str) -> int:
    def page(i, inner, foot="18+ · Model estimates, not guarantees"):
        (out / f"s{i}.html").write_text(
            HEAD + f"<div class='safe'>{inner}</div><div class='foot'>{foot}</div></body></html>")

    page(0, f"<div class='brand'>Banker<b>AI</b></div><h1>{escape(heading)}<br><em>Nigerian time.</em></h1>"
            f"<div class='sub'>What the model gives {len(rows)} of them. Swipe.</div>")
    for i, r in enumerate(rows, 1):
        top = max(r["p"])
        labels = [f"{r['home_name']} win", "Draw", f"{r['away_name']} win"]
        bars = "".join(
            f"<div class='row {'top' if p == top else ''}'><div class='lab'><span>{escape(l)}</span>"
            f"<b>{p}%</b></div><div class='bar'><i style='width:{max(p, 2)}%'></i></div></div>"
            for l, p in zip(labels, r["p"]))
        when = r["when"].astimezone(WAT).strftime("%A %-d %b · %-I:%M%p WAT").replace("AM", "am").replace("PM", "pm")
        page(i, f"<div class='kicker'>{escape(r['league_name'])}</div><div class='teams'>{escape(r['home_name'])}"
                f"<span class='vs'>vs</span>{escape(r['away_name'])}</div><div class='when'>{when}</div>{bars}")
    last = len(rows) + 1
    page(last, "<div class='brand'>Banker<b>AI</b></div><h1>Every match.<br><em>Free.</em></h1>"
               "<div class='url'>bankerai.ng</div><div class='sub'>35 leagues. Every published pick graded "
               "in public, losses included.</div>", foot="18+ · Not a bookmaker · Play responsibly")
    return last + 1


def render(out: Path, count: int) -> None:
    shoot = out / "shoot.cjs"
    shoot.write_text(
        f"const {{ chromium }} = require({json.dumps(str(REPO / 'web' / 'node_modules' / 'playwright'))});\n"
        "(async () => { const b = await chromium.launch();\n"
        "const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });\n"
        f"for (let i = 0; i < {count}; i++) {{\n"
        f"  await p.goto('file://' + {json.dumps(str(out))} + `/s${{i}}.html`);\n"
        "  await p.waitForLoadState('networkidle'); await p.evaluate(() => document.fonts.ready);\n"
        f"  await p.screenshot({{ path: {json.dumps(str(out))} + `/s${{i}}.png` }}); }}\n"
        "await b.close(); })();\n")
    subprocess.run(["node", str(shoot)], check=True)
    for i in range(count):
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(out / f"s{i}.png"),
                        "-q:v", "2", str(out / f"slide{i}.jpg")], check=True)
    durations = [3.0] + [3.0] * (count - 2) + [3.5]
    fade = 0.35
    args, chain, prev, offset = [], [], "0:v", 0.0
    for i, d in enumerate(durations):
        args += ["-loop", "1", "-t", str(d), "-i", str(out / f"s{i}.png")]
    for i in range(1, count):
        offset += durations[i - 1] - fade
        chain.append(f"[{prev}][{i}:v]xfade=transition=fade:duration={fade}:offset={offset:.2f}[v{i}]")
        prev = f"v{i}"
    graph = ";".join(chain) + f";[{prev}]format=yuv420p,fps=30[out]"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args, "-filter_complex", graph, "-map", "[out]",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-movflags", "+faststart",
                    str(out / "post.mp4")], check=True)


def captions(rows: list[dict], heading: str) -> tuple[str, str]:
    lead = max(rows, key=lambda r: max(r["p"]))
    i = lead["p"].index(max(lead["p"]))
    if i == 1:
        hook = f"Model sees a draw as most likely in {lead['home_name']} vs {lead['away_name']}."
    else:
        team, opp = (lead["home_name"], lead["away_name"]) if i == 0 else (lead["away_name"], lead["home_name"])
        hook = f"Model gives {team} {max(lead['p'])}% vs {opp}."
    games = "Matchday games" if heading == "Matchday" else f"{heading}'s games"
    title = f"{games} don land ⚽ {hook} Who you dey back?"
    if len(title) > 150:
        title = f"{games} don land ⚽ Who you dey back?"
    lines = [f"{r['home_name']} vs {r['away_name']}, "
             + r["when"].astimezone(WAT).strftime("%a %-I:%M%p").replace("AM", "am").replace("PM", "pm")
             for r in rows]
    description = (
        f"{games} don land ⚽ What the BankerAI model gives {len(rows)} of them, Nigerian time (WAT):\n\n"
        + "\n".join(lines)
        + "\n\nSwipe for the home, draw and away chances. Drop your own call in the comments 👇\n\n"
        + ("Check any match: bankerai.ng (link in bio)." if any(r["league"] in UEFA_CLUB for r in rows)
           else "Every match, free: bankerai.ng (link in bio).") + " Model estimates, not guarantees. 18+\n\n"
        "#football #naijafootball #nigeria #footballpredictions #matchday"
    )
    return title, description


def build_board(out: Path, now: datetime, matches: int = 4) -> dict:
    """Today's games: the board post. Returns the post dict (also post.json)."""
    out.mkdir(parents=True, exist_ok=True)

    # A Nigerian audience follows the big European leagues and clubs. A day
    # whose fixtures are all Eliteserien and Segunda B is skipped rather than
    # posted: an obscure post teaches the algorithm the wrong audience.
    def headline(r):
        return r["league"] in TOP_LEAGUES or r["home_name"] in POPULAR or r["away_name"] in POPULAR

    rows = priced(candidates(now, 36), matches)
    if len(rows) < 3 or not any(headline(r) for r in rows):
        rows = priced(candidates(now, 72), matches)
    if len(rows) < 3 or not any(headline(r) for r in rows):
        post = {
            "status": "skip",
            "reason": "no Premier League, La Liga, Serie A, Bundesliga, Ligue 1 or big-club fixture "
                      "with chances in the next 72 hours (international break or a quiet midweek)",
        }
        (out / "post.json").write_text(json.dumps(post, indent=1))
        return post

    rows.sort(key=lambda r: r["when"])
    words = {day_word(r["when"], now) for r in rows}
    heading = f"{words.pop()}'s big games." if len(words) == 1 else "The next big games."
    heading_word = heading.split("'")[0] if "'s" in heading else "Matchday"
    count = write_slides(out, rows, heading)
    render(out, count)
    title, description = captions(rows, heading_word)
    post = {
        "status": "ok",
        "heading": heading,
        "title": title,
        "description": description,
        "images": [str(out / f"slide{i}.jpg") for i in range(count)],
        "video": str(out / "post.mp4"),
        "matches": [{"league": r["league_name"], "code": r["league"], "home": r["home_name"], "away": r["away_name"],
                     "kickoff_wat": r["when"].astimezone(WAT).isoformat(), "home_draw_away": r["p"]}
                    for r in rows],
    }
    (out / "post.json").write_text(json.dumps(post, indent=1, ensure_ascii=False))
    return post


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--matches", type=int, default=4)
    a = ap.parse_args()
    post = build_board(Path(a.out).resolve(), datetime.now(timezone.utc), a.matches)
    print(json.dumps(post, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
