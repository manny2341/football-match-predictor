"""X (Twitter) versions of the day's three posts.

For each made post, writes <post folder>/x/card.jpg (1080x1350, the 4:5 shape
X shows uncropped in the timeline) and x/post.txt (the text, under X's 280
characters with the link counted as 23, plus a poll suggestion where it fits).

Owner decision 9 Nov 2026, after a review of @steadymanny16: X needs timely,
conversational posts (polls, "who you dey back?"), results with the losses in,
and never a single day's win rate. Links carry ?ref=XCOM for the scorecard.

Each card also comes as x/video.mp4 (owner decision 24 Nov 2026: video gets
more reach on X than images). The video is the same page animated: rows slide
in, chances count up, form and results stamp in, then it holds on the finished
card. It is rendered frame by frame (window.frame(t) sets every element for
time t, then a screenshot), so there is no timing jitter and the last frame is
card.jpg exactly. Elements opt in with data attributes:
  data-in="t"     slide in from the right and fade up, starting at t seconds
  data-pop="t"    stamp in (scale down from large) at t
  data-count="t"  appear at t and count a percentage up from 0 (data-to),
                  turning green at the end if data-top="1"
"""
from __future__ import annotations

import json
import re
import subprocess
from html import escape
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
LINK = "bankerai.ng/?ref=XCOM"
RESULTS_LINK = "bankerai.ng/track-record?ref=XCOM"

CSS = """
*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;background:#0E1116;color:#F2F4F7;font-family:'Space Grotesk',sans-serif;overflow:hidden;position:relative}
.glow{position:absolute;inset:0;background:radial-gradient(800px 600px at 50% 30%,rgba(0,166,95,.18),transparent 70%)}
.wrap{position:absolute;inset:72px 72px 64px;display:flex;flex-direction:column}
.brand{font-weight:700;font-size:40px}.brand b{color:#2FCC7F}
h1{font-family:'Instrument Serif',serif;font-weight:400;font-size:84px;line-height:1.02;margin:22px 0 8px}
h1 em{color:#2FCC7F;font-style:italic}
.sub{font-size:30px;color:#98A1AD;margin-bottom:28px}
.heads{display:flex;justify-content:flex-end;gap:10px;font-size:22px;color:#98A1AD;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.heads span{width:110px;text-align:center}
.row{display:flex;align-items:center;gap:16px;border-top:2px solid #1A1F27;padding:18px 0}
.names{flex:1;min-width:0;font-size:34px;font-weight:700;line-height:1.2}
.names small{display:block;font-size:22px;color:#98A1AD;font-weight:500;margin-top:4px}
.pills{display:flex;gap:10px}
.p{width:110px;height:64px;border-radius:14px;background:#1A1F27;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:700;color:#98A1AD}
.p.top{background:#00A65F;color:#0E1116}
.form{display:flex;gap:8px;margin-top:6px}.f{width:44px;height:44px;border-radius:10px;font-size:24px;font-weight:700;display:flex;align-items:center;justify-content:center}
.W{background:#00A65F;color:#0E1116}.D{background:#3A4250}.L{background:#E5484D}
.pill{font-size:26px;font-weight:700;padding:8px 18px;border-radius:999px}
.won{background:#00A65F;color:#0E1116}.lost{background:#E5484D}.void{background:#3A4250}.pending{background:#F0C34A;color:#0E1116}
.foot{margin-top:auto;display:flex;justify-content:space-between;font-size:26px;color:#98A1AD}
.foot b{color:#2FCC7F;font-size:34px}
"""
HEAD = ("<!doctype html><html><head><meta charset='utf-8'>"
        "<link href='https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&"
        "family=Space+Grotesk:wght@400;500;600;700&display=swap' rel='stylesheet'>"
        f"<style>{CSS}</style></head><body><div class='glow'></div><div class='wrap'>")
FOOT = ("<div class='foot'><b>bankerai.ng</b><span>18+ · Model estimates, not guarantees · "
        "Not a bookmaker</span></div></div></body></html>")


FPS = 30
HOLD = 3.5  # seconds on the finished card at the end
ANIM_JS = """<script>
const ease = p => 1 - Math.pow(1 - Math.min(Math.max(p, 0), 1), 3);
window.frame = t => {
  for (const el of document.querySelectorAll('[data-in]')) {
    const p = ease((t - +el.dataset.in) / 0.45);
    el.style.opacity = p; el.style.transform = `translateX(${(1 - p) * 70}px)`;
  }
  for (const el of document.querySelectorAll('[data-pop]')) {
    const raw = (t - +el.dataset.pop) / 0.3, p = ease(raw);
    el.style.opacity = raw <= 0 ? 0 : 1; el.style.transform = `scale(${1 + (1 - p) * 0.9})`;
  }
  for (const el of document.querySelectorAll('[data-count]')) {
    const raw = (t - +el.dataset.count) / 0.7;
    el.textContent = Math.round(+el.dataset.to * ease(raw)) + '%';
    el.style.opacity = raw <= 0 ? 0 : 1;  // never a frame of "0% 0% 0%"
    el.classList.toggle('top', raw >= 1 && el.dataset.top === '1');
  }
};
</script>"""


def x_length(text: str) -> int:
    """X counts any URL as 23 characters."""
    return len(re.sub(r"\S*bankerai\.ng\S*", "x" * 23, text))


def fit(lines: list[str], tail: str, limit: int = 280) -> str:
    """Join as many body lines as fit with the tail under X's limit."""
    kept = list(lines)
    while kept:
        text = "\n".join(kept) + "\n\n" + tail
        if x_length(text) <= limit:
            return text
        kept.pop()
    return tail


def pills(p: list[int], at: float | None = None) -> str:
    """Home/draw/away pills. With `at`, they count up from that second."""
    top = max(p)

    def one(i, v):
        anim = (f" data-count='{at + i * 0.15:.2f}' data-to='{v}' data-top='{int(v == top)}'"
                if at is not None else "")
        return f"<div class='p {'top' if v == top else ''}'{anim}>{v}%</div>"
    return "<div class='pills'>" + "".join(one(i, v) for i, v in enumerate(p)) + "</div>"


def shoot(folder: Path, html: str, seconds: float | None = None) -> Path:
    """card.jpg from the finished page; with `seconds` (when the last
    animation ends) also video.mp4, holding HOLD seconds on the end."""
    folder.mkdir(parents=True, exist_ok=True)
    page = folder / "card.html"
    page.write_text(HEAD + html + FOOT + (ANIM_JS if seconds else ""))
    png, jpg = folder / "card.png", folder / "card.jpg"
    frames = folder / "frames"
    script = folder / "shoot.cjs"
    total = round((seconds + HOLD) * FPS) if seconds else 0
    if total:
        frames.mkdir(exist_ok=True)
    script.write_text(
        f"const {{ chromium }} = require({json.dumps(str(REPO / 'web' / 'node_modules' / 'playwright'))});\n"
        "(async () => { const b = await chromium.launch();\n"
        "const p = await b.newPage({ viewport: { width: 1080, height: 1350 } });\n"
        f"await p.goto('file://' + {json.dumps(str(page))});\n"
        "await p.waitForLoadState('networkidle'); await p.evaluate(() => document.fonts.ready);\n"
        f"await p.screenshot({{ path: {json.dumps(str(png))} }});\n"
        f"for (let i = 0; i < {total}; i++) {{\n"
        f"  await p.evaluate(t => window.frame(t), i / {FPS});\n"
        f"  await p.screenshot({{ path: {json.dumps(str(frames))} + '/' + String(i).padStart(4, '0') + '.jpg',"
        " type: 'jpeg', quality: 95 });\n"
        "}\nawait b.close(); })();\n")
    subprocess.run(["node", str(script)], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(png), "-q:v", "2", str(jpg)], check=True)
    if total:
        # H.264 + yuv420p + faststart: what X accepts and plays inline. No
        # audio track: X autoplays muted, and the cards carry no sound.
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
                        "-i", str(frames / "%04d.jpg"), "-c:v", "libx264", "-preset", "slow",
                        "-crf", "18", "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p",
                        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                        "-color_range", "tv", "-movflags", "+faststart",
                        str(folder / "video.mp4")], check=True)
        for f in frames.glob("*.jpg"):
            f.unlink()
        frames.rmdir()
    for f in (page, png, script):
        f.unlink(missing_ok=True)
    return jpg


def board(folder: Path, post: dict) -> None:
    rows = post["matches"]
    # Video: one row every 0.6s, its chances counting up as it lands.
    step = 0.6
    body = "".join(
        f"<div class='row' data-in='{0.5 + i * step:.2f}'><div class='names'>{escape(m['home'])} vs {escape(m['away'])}"
        f"<small>{escape(m['league'])}</small></div>{pills(m['home_draw_away'], 0.8 + i * step)}</div>"
        for i, m in enumerate(rows))
    heading = post.get("heading") or "Today's big games."
    shoot(folder, f"<div class='brand'>Banker<b>AI</b></div><h1>{escape(heading)}<br><em>Nigerian time.</em></h1>"
                  "<div class='sub'>The model's chance of a home win, a draw and an away win.</div>"
                  "<div class='heads'><span>Home</span><span>Draw</span><span>Away</span></div>" + body,
          seconds=0.8 + (len(rows) - 1) * step + 0.3 + 0.7)
    lines = [f"{m['home']} {m['home_draw_away'][0]}% · Draw {m['home_draw_away'][1]}% · "
             f"{m['away']} {m['home_draw_away'][2]}%" for m in rows]
    # European chances are not free on the site (no public feed), so a board
    # with any European tie must not promise "every match free".
    european = any(m.get("code") in ("UCL", "UEL", "UECL") for m in rows)
    tail = "Check any match" if european else "Every match free"
    text = fit([f"{heading} What the model gives them 👇", ""] + lines,
               f"Who you dey back? {tail}: {LINK} 18+")
    (folder / "post.txt").write_text(text + "\n")


def match(folder: Path, m: dict) -> None:
    # Video: home form stamps in one result at a time, then away form, then
    # the chances count up.
    def form(s, at):
        letters = [c for c in s[:5] if c in "WDL"]
        return "<div class='form'>" + "".join(
            f"<div class='f {c}' data-pop='{at + i * 0.18:.2f}'>{c}</div>" for i, c in enumerate(letters)) + "</div>"
    note = escape(m.get("form_note") or "last 5")
    body = (f"<div class='row' data-in='0.5'><div class='names'>{escape(m['home'])}<small>{note}, latest first</small>"
            f"{form(m['form_home'], 0.9)}</div></div>"
            f"<div class='row' data-in='2.0'><div class='names'>{escape(m['away'])}<small>{note}, latest first</small>"
            f"{form(m['form_away'], 2.4)}</div></div>"
            "<div class='heads' style='margin-top:30px' data-in='3.6'><span>Home</span><span>Draw</span><span>Away</span></div>"
            f"<div class='row' data-in='3.6'><div class='names'>Model's chances</div>{pills(m['chances'], 3.9)}</div>")
    shoot(folder, f"<div class='brand'>Banker<b>AI</b></div><h1>Match of the day.<br><em>{escape(m['home'])} vs {escape(m['away'])}</em></h1>"
                  f"<div class='sub'>{escape(m['league'])} · {escape(m['kickoff'])} Nigerian time</div>" + body,
          seconds=3.9 + 0.3 + 0.7)
    p = m["chances"]
    text = fit([f"Match of the day: {m['home']} vs {m['away']}, {m['kickoff']} WAT ⚽", "",
                f"Model: {m['home']} {p[0]}% · Draw {p[1]}% · {m['away']} {p[2]}%",
                f"{(m.get('form_note') or 'last 5').capitalize()}: {m['home']} {m['form_home'] or 'n/a'} · "
                f"{m['away']} {m['form_away'] or 'n/a'}"],
               f"You agree? Vote 👇 Full analysis: {LINK} 18+")
    poll = f"Poll options: {m['home']} win / Draw / {m['away']} win (24 hours)"
    (folder / "post.txt").write_text(text + "\n\n---\n" + poll + "\n")


def results(folder: Path, r: dict) -> None:
    word = {"won": "WON", "lost": "LOST", "void": "VOID", "pending": "PENDING"}
    # Video: each pick slides in, then its result stamps on; next pick.
    shown = r["rows"][:6]
    step = 0.9
    body = "".join(
        f"<div class='row' data-in='{0.5 + i * step:.2f}'><div class='names'>{escape(x['home'])} {escape(x.get('score') or 'vs')} {escape(x['away'])}"
        f"<small>{escape(str(x.get('selection') or ''))}</small></div>"
        f"<span class='pill {x['outcome']}' data-pop='{1.0 + i * step:.2f}'>{word.get(x['outcome'], x['outcome'].upper())}</span></div>"
        for i, x in enumerate(shown))
    shoot(folder, f"<div class='brand'>Banker<b>AI</b></div><h1>{escape(r['label'])} free picks.<br><em>Every one.</em></h1>"
                  "<div class='sub'>As published before kick-off, losses included.</div>" + body,
          seconds=1.0 + (len(shown) - 1) * step + 0.3)
    mark = {"won": "✅", "lost": "❌", "void": "↩️", "pending": "⏳"}
    lines = [f"{mark.get(x['outcome'], '•')} {x['home']} vs {x['away']}: {x.get('selection')}" for x in r["rows"]]
    text = fit([f"{r['label']} free picks, all of them 👇", ""] + lines,
               f"We no dey hide the L's. Full record: {RESULTS_LINK} 18+")
    (folder / "post.txt").write_text(text + "\n")
