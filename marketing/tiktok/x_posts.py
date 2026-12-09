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
  data-in="t"     rise and fade in, starting at t seconds
  data-pop="t"    stamp in (scale up with a slight overshoot) at t
  data-count="t"  appear at t and count a percentage up from 0 (data-to)
  data-grow="t"   a chance-bar segment growing to data-w percent from t
Since 1 Dec 2026 each video first shows a hook frame for HOOK_SECONDS (the
post's most striking fact from its own card, by fixed rules: match_hook,
board_hook, results_hook) and then builds the card; card.jpg is unchanged.

Look (30 Nov 2026): the brand kit's teal on ink with the real lockup, a date
chip, our own club badges (card_kit.py: a code on club colours, never a crest),
the chances as numbers over a bar split in the two clubs' colours, and the
content spread over the whole 4:5 frame.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from datetime import datetime
from html import escape
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
LINK = "bankerai.ng/?ref=XCOM"
RESULTS_LINK = "bankerai.ng/track-record?ref=XCOM"

sys.path.insert(0, str(HERE))
from card_kit import badge, short  # noqa: E402

# Brand kit (marketing/brand/README.md): teal on ink, gold only for the logo's
# dot, the real lockup rather than typed text. Space Grotesk + Inter as on the
# site. Redesigned 30 Nov 2026: the old cards were off-brand green, left the
# bottom third empty and showed chances as three identical grey pills.
LOCKUP = (REPO / "marketing" / "brand" / "svg" / "bankerai-horizontal-teal.svg").read_text()
LOCKUP = re.sub(r'width="[^"]*" height="[^"]*"', 'height="50"', LOCKUP, count=1)

CSS = """
*{margin:0;box-sizing:border-box}
body{width:1080px;height:1350px;background:#090C0C;color:#F4F1EC;font-family:'Inter',sans-serif;overflow:hidden;position:relative}
.bg{position:absolute;inset:0;background:radial-gradient(900px 520px at 50% 30%,rgba(0,161,155,.15),transparent 70%),linear-gradient(180deg,rgba(255,255,255,.02),transparent 40%)}
.pitch{position:absolute;left:50%;top:430px;width:620px;height:620px;margin-left:-310px;border:2px solid rgba(228,221,211,.05);border-radius:50%}
.pitch:after{content:'';position:absolute;left:-400px;right:-400px;top:50%;border-top:2px solid rgba(228,221,211,.05)}
.wrap{position:absolute;inset:60px 72px 48px;display:flex;flex-direction:column;justify-content:space-between}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px}
.chip{font:700 22px 'Space Grotesk';letter-spacing:.14em;color:#E4DDD3;border:2px solid #26302F;border-radius:999px;padding:10px 22px;white-space:nowrap}
.kick{text-align:center}
.kick .k{font:700 26px 'Space Grotesk';letter-spacing:.22em;color:#00A19B}
.kick .l{font:500 27px 'Inter';color:#9AA5A3;margin-top:10px}
.lab{font:700 21px 'Space Grotesk';letter-spacing:.18em;color:#7D8886}
.badge{border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:'Space Grotesk';font-weight:700;flex:none}
.big{width:200px;height:200px;font-size:60px;letter-spacing:.04em}
.mini{width:52px;height:52px;font-size:16px}
.bar{display:flex;gap:6px;height:16px}
.seg{height:100%;border-radius:5px}
.n{font-family:'Space Grotesk';font-weight:700;color:#E4DDD3;letter-spacing:-.02em}
.n.fav{color:#00A19B}
/* match of the day */
.hero{display:grid;grid-template-columns:1fr 240px 1fr;align-items:center}
.team{display:flex;flex-direction:column;align-items:center;gap:22px}
.tname{font:700 40px 'Space Grotesk';text-align:center;line-height:1.1}
.ko{text-align:center}
.ko .t{font:700 84px 'Space Grotesk';line-height:1;letter-spacing:-.02em}
.ko .a{font:600 22px 'Space Grotesk';letter-spacing:.16em;color:#9AA5A3;margin-top:8px}
.panel{background:#111716;border:2px solid #1C2524;border-radius:28px;padding:34px 40px 40px}
.nums{display:grid;grid-template-columns:1fr 1fr 1fr;margin:20px 0 24px;text-align:center}
.nums .n{font-size:96px;line-height:1}
.nl{font:500 24px 'Inter';color:#9AA5A3;margin-top:8px}
.panel .bar{height:22px}
.form{display:flex;flex-direction:column;gap:18px}
.frow{display:flex;align-items:center;gap:18px}
.fname{flex:1;font:700 32px 'Space Grotesk'}
.tiles{display:flex;gap:10px}
.f{width:56px;height:56px;border-radius:12px;display:flex;align-items:center;justify-content:center;font:700 26px 'Space Grotesk'}
.W{background:#00A19B;color:#090C0C}.D{background:#2A3332;color:#E4DDD3}.L{background:#E5484D;color:#fff}
.none{font:500 26px 'Inter';color:#7D8886}
/* rows: today's games and results */
.rows{flex:1;display:flex;flex-direction:column;justify-content:center;gap:14px;margin:16px 0}
.card{background:#111716;border:2px solid #1C2524;border-radius:24px;padding:17px 28px 18px}
.line{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px}
.side{display:flex;align-items:center;gap:14px;min-width:0}
.side.r{justify-content:flex-end}
.nm{font:700 30px 'Space Grotesk';line-height:1.1;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.side.r .nm{text-align:right}
.mid{text-align:center;min-width:170px}
.mid b{display:block;font:700 30px 'Space Grotesk'}
.mid small{display:block;font:500 19px 'Inter';color:#7D8886;margin-top:2px;white-space:nowrap}
.trio{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:baseline;margin:10px 0 9px}
.trio .n{font-size:44px}
.trio .c{text-align:center}.trio .rt{text-align:right}
.trio small{font:600 17px 'Space Grotesk';letter-spacing:.14em;color:#7D8886;margin-left:8px}
.lg{font:700 19px 'Space Grotesk';letter-spacing:.16em;color:#7D8886;text-transform:uppercase;margin-bottom:12px}
.sc{font:700 44px 'Space Grotesk';background:#090C0C;border:2px solid #26302F;border-radius:14px;padding:4px 20px;letter-spacing:.02em;white-space:nowrap}
.pick{display:flex;justify-content:space-between;align-items:center;margin-top:16px;font:500 26px 'Inter';color:#9AA5A3}
.pick b{color:#F4F1EC;font-weight:600}
.stamp{font:700 24px 'Space Grotesk';letter-spacing:.12em;padding:8px 20px;border-radius:12px}
.won{background:#00A19B;color:#090C0C}.lost{background:#E5484D;color:#fff}.void{background:#3A4544;color:#E4DDD3}
.pending{border:2px solid #E4DDD3;color:#E4DDD3}
.dense .card{padding:14px 24px 14px}.dense .rows{gap:12px;margin:20px 0}.dense .mini{width:44px;height:44px;font-size:14px}
.dense .nm{font-size:26px}.dense .sc{font-size:34px;padding:2px 16px}.dense .pick{margin-top:8px;font-size:22px}
.dense .lg{display:none}.dense .stamp{font-size:20px;padding:5px 14px}.lgi{display:none;font-style:normal;color:#7D8886}.dense .lgi{display:inline}
.roomy .card{padding:26px 36px 27px}.roomy .rows{gap:22px}.roomy .mini{width:72px;height:72px;font-size:21px}
.roomy .nm{font-size:34px}.roomy .mid b{font-size:36px}.roomy .mid small{font-size:22px}.roomy .trio .n{font-size:60px}
.roomy .trio{margin:22px 0 16px}.roomy .bar{height:20px}.roomy .sc{font-size:56px;padding:6px 24px}
.roomy .pick{margin-top:22px;font-size:29px}.roomy .lg{font-size:21px;margin-bottom:18px}.roomy .stamp{font-size:27px;padding:10px 24px}
.foot{display:flex;justify-content:space-between;align-items:center;border-top:2px solid #1C2524;padding-top:22px;gap:24px}
.foot .who b{display:block;font:700 34px 'Space Grotesk';color:#00A19B}
.foot .who span{display:block;font:500 20px 'Inter';color:#7D8886;margin-top:8px;line-height:1.45}
.scan{display:flex;align-items:center;gap:18px}
.scan .cap{white-space:nowrap;text-align:right;font:700 19px 'Space Grotesk';letter-spacing:.14em;color:#E4DDD3;line-height:1.35}
.scan .cap small{display:block;font:500 17px 'Inter';letter-spacing:0;color:#7D8886;margin-top:4px}
.qr{background:#FFFFFF;border-radius:14px;padding:14px;width:178px;height:178px;flex:none}
.qr svg{width:150px;height:150px;display:block}
/* video opening hook: a full frame over the card, faded out before the card builds */
.hook{position:absolute;inset:0;z-index:5;opacity:0;background:#090C0C;display:flex;flex-direction:column;justify-content:center;padding:0 84px}
.hook .bg2{position:absolute;inset:0;background:radial-gradient(800px 520px at 50% 45%,rgba(0,161,155,.18),transparent 70%)}
.hook .hk{position:relative;font:700 26px 'Space Grotesk';letter-spacing:.22em;color:#00A19B;margin-bottom:34px}
.hook .h1{position:relative;font:700 92px 'Space Grotesk';line-height:1.02;letter-spacing:-.025em;color:#F4F1EC}
.hook .h2{position:relative;font:700 92px 'Space Grotesk';line-height:1.02;letter-spacing:-.025em;color:#00A19B;margin-top:22px}
.hook .hl{position:absolute;left:84px;top:64px}
.hook.sm .h1,.hook.sm .h2{font-size:76px}
"""
HEAD = ("<!doctype html><html><head><meta charset='utf-8'>"
        "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&"
        "family=Space+Grotesk:wght@500;600;700&display=swap' rel='stylesheet'>"
        f"<style>{CSS}</style></head><body><div class='bg'></div>")
# Every card carries a QR code to the site (owner request, 30 Nov 2026) for
# anyone seeing the card on another screen, a WhatsApp status or a screenshot.
# It is tagged ?ref=XQR so scans show up apart from link clicks (XCOM).
QR_HOME = "https://bankerai.ng/?ref=XQR"  # short on purpose: 25x25 modules; the
# /track-record link needs 29x29 and failed a blurred half-size decode test.


def qr_svg(url: str) -> str:
    """The QR as inline SVG paths. Level L keeps it to 25x25 modules, so each
    module is 5px+ on the card: a screen is never damaged, and bigger modules
    scan more easily from a phone held at another screen."""
    import qrcode
    import qrcode.image.svg
    q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_L, border=0,
                      image_factory=qrcode.image.svg.SvgPathImage)
    q.add_data(url)
    q.make(fit=True)
    svg = q.make_image().to_string(encoding="unicode")
    return re.sub(r"<\?xml[^>]*>", "", svg)


def foot(qr_url: str, caption: str) -> str:
    return ("<div class='foot'><div class='who'><b>bankerai.ng</b><span>18+ · Model estimates, not guarantees<br>"
            f"Not a bookmaker</span></div><div class='scan'><div class='cap'>{escape(caption)}<small>Point your camera</small></div>"
            f"<div class='qr'>{qr_svg(qr_url)}</div></div></div></div></body></html>")


FPS = 30
HOLD = 3.5  # seconds on the finished card at the end
ANIM_JS = """<script>
const out = p => 1 - Math.pow(1 - Math.min(Math.max(p, 0), 1), 3);
const back = p => { p = Math.min(Math.max(p, 0), 1); const c = 1.6; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };
window.frame = t => {
  for (const el of document.querySelectorAll('[data-in]')) {
    const p = out((t - +el.dataset.in) / 0.5);
    el.style.opacity = p; el.style.transform = `translateY(${(1 - p) * 34}px)`;
  }
  for (const el of document.querySelectorAll('[data-pop]')) {
    const raw = (t - +el.dataset.pop) / 0.45;
    el.style.opacity = raw <= 0 ? 0 : Math.min(raw * 3, 1);
    el.style.transform = `scale(${0.55 + 0.45 * back(raw)})`;
  }
  for (const el of document.querySelectorAll('[data-count]')) {
    const raw = (t - +el.dataset.count) / 0.8;
    el.firstChild.textContent = Math.round(+el.dataset.to * out(raw)) + '%';
    el.style.opacity = raw <= 0 ? 0 : 1;  // never a frame of "0% 0% 0%"
  }
  for (const el of document.querySelectorAll('[data-grow]')) {
    const p = out((t - +el.dataset.grow) / 0.9);
    el.style.flexBasis = `calc(${p * +el.dataset.w}% - ${p * 4}px)`; el.style.opacity = p > 0 ? 1 : 0;
  }
  for (const el of document.querySelectorAll('[data-out]')) {  // the opening hook frame
    el.style.opacity = 1 - out((t - +el.dataset.out) / 0.35);
  }
};
</script>"""


def top(date: str) -> str:
    chip = f"<div class='chip'>{escape(date)}</div>" if date else ""
    return f"<div class='top' data-in='0.1'>{LOCKUP}{chip}</div>"


def kick(title: str, sub: str) -> str:
    return (f"<div class='kick' data-in='0.35'><div class='k'>{escape(title.upper())}</div>"
            f"<div class='l'>{escape(sub)}</div></div>")


def club(name: str, size: str = "mini", at: float | None = None) -> str:
    b = badge(name)
    anim = f" data-pop='{at:.2f}'" if at is not None else ""
    ring = "8px" if size == "big" else "3px"
    shadow = ",0 24px 60px rgba(0,0,0,.5)" if size == "big" else ""
    return (f"<div class='badge {size}' style='background:{b['bg']};color:{b['fg']};"
            f"box-shadow:0 0 0 {ring} {b['ring']}{shadow}'{anim}>{escape(b['code'])}</div>")


def bar_colour(name: str) -> str:
    b = badge(name)
    if not b["known"]:
        return "#9AA5A3"  # light grey, so an unknown club never matches the draw segment
    r, g, bl =(int(b["bg"][i:i + 2], 16) for i in (1, 3, 5))
    dark = 0.299 * r + 0.587 * g + 0.114 * bl < 40
    return (b["ring"] if b["ring"].startswith("#") else "#E4DDD3") if dark else b["bg"]


def chance_bar(home: str, away: str, p: list[int], at: float) -> str:
    cols = [bar_colour(home), "#3A4544", bar_colour(away)]
    return "<div class='bar'>" + "".join(
        f"<div class='seg' style='background:{cols[i]};flex:0 0 calc({max(v, 1)}% - 4px)' "
        f"data-grow='{at + i * 0.12:.2f}' data-w='{max(v, 1)}'></div>" for i, v in enumerate(p)) + "</div>"


def count(v: int, at: float, fav: bool, extra: str = "", cls: str = "") -> str:
    """A percentage that counts up from `at`; the text node is what changes."""
    return (f"<div class='n{' fav' if fav else ''}{(' ' + cls) if cls else ''}' data-count='{at:.2f}' "
            f"data-to='{v}'>{v}%{extra}</div>")


def density(n: int) -> str:
    """Row size: roomy for up to 3 rows, normal for 4, dense for 5 or 6."""
    return "dense" if n > 4 else ("roomy" if n <= 3 else "")


def wat(iso: str | None) -> datetime | None:
    try:
        return datetime.fromisoformat(iso) if iso else None
    except ValueError:
        return None


def day_chip(days: list[datetime]) -> str:
    days = sorted({d.date() for d in days if d})
    if not days:
        return ""
    a, b = days[0], days[-1]
    if a == b:
        return f"{a:%a %-d %b}".upper()
    return (f"{a:%a %-d} – {b:%a %-d %b}" if a.month == b.month else f"{a:%a %-d %b} – {b:%a %-d %b}").upper()


def clock(d: datetime) -> str:
    return d.strftime("%-I:%M %p")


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


HOOK_SECONDS = 1.9  # how long the opening hook frame holds before the card builds


def hook_frame(kicker: str, line1: str, line2: str) -> str:
    """A full frame shown first in the video: the post's most striking fact
    from the card, big, so the first frame in the timeline stops the scroll.
    Hidden on the still card.jpg (opacity 0 until window.frame runs). The
    kicker and first line are there from frame 0, because the first frame is
    what X shows before the video plays; "|" in a line is a line break."""
    br = lambda s: "<br>".join(escape(p) for p in s.split("|"))
    size = " sm" if max(len(p) for s in (line1, line2) for p in s.split("|")) > 20 else ""
    return (f"<div class='hook{size}' data-out='{HOOK_SECONDS - 0.35:.2f}'><div class='bg2'></div>"
            f"<div class='hl'>{LOCKUP}</div>"
            f"<div class='hk'>{escape(kicker.upper())}</div>"
            f"<div class='h1'>{br(line1)}</div>"
            f"<div class='h2' data-in='0.35'>{br(line2)}</div></div>")


# --- automatic hooks -----------------------------------------------------------
# Owner decision 1 Dec 2026: every X video opens on a hook frame, after a test on
# the 2-4 Dec posts. Each hook is picked by fixed rules from facts already on
# that post's card (a chance, a form run), never written freely, so it can never
# say something the card doesn't. The results hook carries no number at all: a
# win count of our own picks is banned in posts (CLAUDE.md rule 1, brand brief).

def _form(s: str | None) -> str:
    return "".join(c for c in (s or "")[:5] if c in "WDL")


def match_hook(m: dict) -> tuple[str, str, str]:
    h, d, a = m["chances"]
    home, away = short(m["home"]), short(m["away"])
    fh, fa = _form(m.get("form_home")), _form(m.get("form_away"))
    if h >= a:
        fav, fav_p, ff, other, other_p, other_where = home, h, fh, away, a, "away"
    else:
        fav, fav_p, ff, other, other_p, other_where = away, a, fa, home, h, "at home"
    k = wat(m.get("kickoff_wat"))
    kicker = "Match of the day" + (f" · {k:%a} {clock(k)} WAT" if k else "")
    if len(ff) == 5 and ff.count("L") >= 3:
        return kicker, f"{fav}:|{ff.count('L')} losses in 5.", "Still the favourites?"
    if ff == "WWWWW":
        return kicker, f"{fav}: won|their last 5.", f"{other} {other_where}? Just {other_p}%."
    if len(ff) == 5 and ff.count("W") >= 4:
        if fav_p < 50:
            return kicker, f"{fav}:|{ff.count('W')} wins in 5.", f"Only {fav_p}% against {other}?"
        return kicker, f"{fav}:|{ff.count('W')} wins in 5.", f"The model gives them {fav_p}%."
    if abs(h - a) <= 5:
        return kicker, f"{home} {h}%.|{away} {a}%.", "Too close to call?"
    return kicker, f"{fav}:|{fav_p}% to win.", f"{other} {other_p}%. Draw {d}%."


def board_hook(post: dict) -> tuple[str, str, str]:
    rows = post["matches"]
    best = max(((m["home_draw_away"][i], i, m) for m in rows for i in (0, 2)), key=lambda x: x[0])
    p, side, m = best
    team, opp = (short(m["home"]), short(m["away"])) if side == 0 else (short(m["away"]), short(m["home"]))
    heading = (post.get("heading") or "Today's big games.").rstrip(".")
    board_word = {"Today's": "today's", "Tomorrow's": "tomorrow's"}.get(heading.split(" ")[0], "the")
    chip = day_chip([wat(x.get("kickoff_wat")) for x in rows])
    return (heading + (f" · {chip.title()}" if chip else ""),
            f"{team}:|{p}% {'vs' if side == 0 else 'at'} {opp}.", f"Biggest number on {board_word} board.")


def results_hook(r: dict) -> tuple[str, str, str]:
    return f"{r['label']} free picks", "Every pick we gave out.|Wins and losses.", "We no dey hide the L's."


def delay(html: str, by: float) -> str:
    """Every animation start in the page moved `by` seconds later."""
    return re.sub(r"data-(in|pop|count|grow)='([\d.]+)'",
                  lambda m: f"data-{m.group(1)}='{float(m.group(2)) + by:.2f}'", html)


def shoot(folder: Path, html: str, seconds: float | None = None,
          qr: tuple[str, str] = (QR_HOME, "SCAN TO VISIT"),
          hook: tuple[str, str, str] | None = None) -> Path:
    """card.jpg from the finished page; with `seconds` (when the last
    animation ends) also video.mp4, holding HOLD seconds on the end.
    With `hook` (kicker, line 1, line 2) the video opens on hook_frame() for
    HOOK_SECONDS and the card builds after it; card.jpg is unchanged."""
    if hook and seconds:
        html = hook_frame(*hook) + delay(html, HOOK_SECONDS)
        seconds += HOOK_SECONDS
    folder.mkdir(parents=True, exist_ok=True)
    page = folder / "card.html"
    page.write_text(HEAD + html + foot(*qr) + (ANIM_JS if seconds else ""))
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
        # A one-word name wider than its side of the row can't wrap, so the
        # row clipped it: the 8 Dec results card showed "Middlesbrougl".
        # Shrink each too-wide name until it fits, and fail the run if one
        # still can't, rather than ship a cut-off name.
        "const clipped = await p.evaluate(() => { const bad = [];"
        " for (const el of document.querySelectorAll('.nm')) {"
        " let s = parseFloat(getComputedStyle(el).fontSize);"
        " while (el.scrollWidth > el.clientWidth && s > 20) { s -= 1; el.style.fontSize = s + 'px'; }"
        " if (el.scrollWidth > el.clientWidth) bad.push(el.textContent); } return bad; });\n"
        "if (clipped.length) { console.error('team name cut off: ' + clipped.join(', ')); await b.close(); process.exit(4); }\n"
        "const over = await p.evaluate(() => { const w = document.querySelector('.wrap');"
        " return w ? w.scrollHeight - w.clientHeight : 0; });\n"
        "if (over > 0) { console.error('card overflows its frame by ' + over + 'px'); await b.close(); process.exit(3); }\n"
        f"await p.screenshot({{ path: {json.dumps(str(png))} }});\n"
        f"for (let i = 0; i < {total}; i++) {{\n"
        f"  await p.evaluate(t => window.frame(t), i / {FPS});\n"
        f"  await p.screenshot({{ path: {json.dumps(str(frames))} + '/' + String(i).padStart(4, '0') + '.jpg',"
        " type: 'jpeg', quality: 95 });\n"
        "}\nawait b.close(); })();\n")
    subprocess.run(["node", str(script)], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(png), "-q:v", "2", str(jpg)], check=True)
    if total:
        # H.264 + yuv420p + faststart: what X accepts and plays inline. The
        # soundtrack (sound.py) is synthesised from this page's own animation
        # timings, so every whoosh, tick and stamp lands on its frame. X
        # autoplays muted; the sound is for viewers who tap in.
        import sound
        wav = sound.write_wav(sound.soundtrack(html, seconds, total / FPS), folder / "sound.wav")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
                        "-i", str(frames / "%04d.jpg"), "-i", str(wav),
                        "-c:v", "libx264", "-preset", "slow",
                        "-crf", "18", "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p",
                        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                        "-color_range", "tv", "-c:a", "aac", "-b:a", "160k", "-ar", "48000",
                        "-shortest", "-movflags", "+faststart",
                        str(folder / "video.mp4")], check=True)
        wav.unlink()
        for f in frames.glob("*.jpg"):
            f.unlink()
        frames.rmdir()
    for f in (page, png, script):
        f.unlink(missing_ok=True)
    return jpg


AUTO = "auto"  # default for board/match/results: the hook from the rules above; None = no hook


def board(folder: Path, post: dict, hook: tuple[str, str, str] | str | None = AUTO) -> None:
    hook = board_hook(post) if hook == AUTO else hook
    rows = post["matches"]
    heading = post.get("heading") or "Today's big games."
    # Each game is a row: both clubs with their badges, the kick-off (Nigerian
    # time) between them, the three chances under them and a split bar.
    # Video: one row every 0.55s, its chances counting up as the bar fills.
    step = 0.55
    kicks = [wat(m.get("kickoff_wat")) for m in rows]
    days = {k.date() for k in kicks if k}

    def row(i, m):
        at, p, k = 0.7 + i * step, m["home_draw_away"], kicks[i]
        fav = p.index(max(p))
        when = ((f"{k:%a} " if len(days) > 1 else "") + clock(k)).upper() if k else ""
        return (f"<div class='card' data-in='{at:.2f}'><div class='line'>"
                f"<div class='side'>{club(m['home'])}<span class='nm'>{escape(short(m['home']))}</span></div>"
                f"<div class='mid'><b>{escape(when)}</b><small>{escape(m['league'])}</small></div>"
                f"<div class='side r'><span class='nm'>{escape(short(m['away']))}</span>{club(m['away'])}</div></div>"
                "<div class='trio'>"
                + count(p[0], at + 0.3, fav == 0)
                + count(p[1], at + 0.42, fav == 1, "<small>DRAW</small>", "c")
                + count(p[2], at + 0.54, fav == 2, "", "rt")
                + "</div>" + chance_bar(m["home"], m["away"], p, at + 0.3) + "</div>")
    shoot(folder, f"<div class='wrap {density(len(rows))}'>" + top(day_chip(kicks))
                  + kick(heading.rstrip("."), "The model's chances · kick-off in Nigerian time")
                  + "<div class='rows'>" + "".join(row(i, m) for i, m in enumerate(rows)) + "</div>",
          seconds=0.7 + (len(rows) - 1) * step + 0.54 + 0.9, hook=hook)
    lines = [f"{m['home']} {m['home_draw_away'][0]}% · Draw {m['home_draw_away'][1]}% · "
             f"{m['away']} {m['home_draw_away'][2]}%" for m in rows]
    # European chances are not free on the site (no public feed), so a board
    # with any European tie must not promise "every match free".
    european = any(m.get("code") in ("UCL", "UEL", "UECL") for m in rows)
    tail = "Check any match" if european else "Every match free"
    text = fit([f"{heading} What the model gives them 👇", ""] + lines,
               f"Who you dey back? {tail}: {LINK} 18+")
    (folder / "post.txt").write_text(text + "\n")


def match(folder: Path, m: dict, hook: tuple[str, str, str] | str | None = AUTO) -> None:
    hook = match_hook(m) if hook == AUTO else hook
    # Both badges with the kick-off between them, the model's chances as big
    # numbers over a split bar, then each side's form as tiles.
    # Video: badges stamp in, the chances count up as the bar fills, then the
    # form tiles stamp in one result at a time.
    def tiles(s, at):
        letters = [c for c in (s or "")[:5] if c in "WDL"]
        if not letters:
            return "<div class='none'>No recent games on record</div>"
        return "<div class='tiles'>" + "".join(
            f"<div class='f {c}' data-pop='{at + i * 0.12:.2f}'>{c}</div>" for i, c in enumerate(letters)) + "</div>"
    k = wat(m.get("kickoff_wat"))
    t, ampm = (k.strftime("%-I:%M"), k.strftime("%p") + " WAT") if k else (m["kickoff"], "WAT")
    p = m["chances"]
    fav = p.index(max(p))
    labels = [f"{short(m['home'])} win", "Draw", f"{short(m['away'])} win"]
    nums = "".join(f"<div>{count(v, 1.9 + i * 0.15, i == fav)}<div class='nl'>{escape(labels[i])}</div></div>"
                   for i, v in enumerate(p))
    note = (m.get("form_note") or "last 5").upper()
    shoot(folder, "<div class='pitch'></div><div class='wrap'>" + top(day_chip([k]) if k else "")
                  + kick("Match of the day", m["league"])
                  + "<div class='hero'>"
                  f"<div class='team'>{club(m['home'], 'big', 0.6)}<div class='tname' data-in='1.0'>{escape(m['home'])}</div></div>"
                  f"<div class='ko' data-in='1.15'><div class='t'>{escape(t)}</div><div class='a'>{escape(ampm)}</div></div>"
                  f"<div class='team'>{club(m['away'], 'big', 0.8)}<div class='tname' data-in='1.0'>{escape(m['away'])}</div></div>"
                  "</div>"
                  f"<div class='panel' data-in='1.55'><div class='lab'>THE MODEL'S CHANCES</div><div class='nums'>{nums}</div>"
                  + chance_bar(m["home"], m["away"], p, 1.9) + "</div>"
                  f"<div class='form'><div class='lab' data-in='2.9'>{escape(note)} · LATEST FIRST</div>"
                  f"<div class='frow' data-in='3.0'>{club(m['home'])}<div class='fname'>{escape(m['home'])}</div>{tiles(m['form_home'], 3.2)}</div>"
                  f"<div class='frow' data-in='3.5'>{club(m['away'])}<div class='fname'>{escape(m['away'])}</div>{tiles(m['form_away'], 3.7)}</div>"
                  "</div>",
          seconds=4.6, hook=hook)
    p = m["chances"]
    text = fit([f"Match of the day: {m['home']} vs {m['away']}, {m['kickoff']} WAT ⚽", "",
                f"Model: {m['home']} {p[0]}% · Draw {p[1]}% · {m['away']} {p[2]}%",
                f"{(m.get('form_note') or 'last 5').capitalize()}: {m['home']} {m['form_home'] or 'n/a'} · "
                f"{m['away']} {m['form_away'] or 'n/a'}"],
               f"You agree? Vote 👇 Full analysis: {LINK} 18+")
    poll = f"Poll options: {m['home']} win / Draw / {m['away']} win (24 hours)"
    (folder / "post.txt").write_text(text + "\n\n---\n" + poll + "\n")


def results(folder: Path, r: dict, hook: tuple[str, str, str] | str | None = AUTO) -> None:
    hook = results_hook(r) if hook == AUTO else hook
    word = {"won": "WON", "lost": "LOST", "void": "VOID", "pending": "PENDING"}
    # Each pick as a scoreline between the two badges, the pick under it and
    # its result stamped beside it. Video: each pick slides in, then its
    # result stamps on; next pick.
    shown = r["rows"][:6]
    step = 0.8

    def row(i, x):
        at = 0.7 + i * step
        score = (x.get("score") or "").replace("-", " – ") or "vs"
        return (f"<div class='card' data-in='{at:.2f}'><div class='lg'>{escape(str(x.get('league') or ''))}</div>"
                "<div class='line'>"
                f"<div class='side'>{club(x['home'])}<span class='nm'>{escape(short(x['home']))}</span></div>"
                f"<div class='sc'>{escape(score)}</div>"
                f"<div class='side r'><span class='nm'>{escape(short(x['away']))}</span>{club(x['away'])}</div></div>"
                f"<div class='pick'><span><i class='lgi'>{escape(str(x.get('league') or ''))} · </i>Pick · <b>{escape(str(x.get('selection') or ''))}</b></span>"
                f"<span class='stamp {x['outcome']}' data-pop='{at + 0.45:.2f}'>"
                f"{word.get(x['outcome'], x['outcome'].upper())}</span></div></div>")
    day = wat(r.get("day"))
    shoot(folder, f"<div class='wrap {density(len(shown))}'>" + top(day_chip([day]) if day else "")
                  + kick(f"{r['label']} free picks", "As published before kick-off. Losses included.")
                  + "<div class='rows'>" + "".join(row(i, x) for i, x in enumerate(shown)) + "</div>",
          seconds=0.7 + (len(shown) - 1) * step + 0.45 + 0.45, hook=hook)
    mark = {"won": "✅", "lost": "❌", "void": "↩️", "pending": "⏳"}
    lines = [f"{mark.get(x['outcome'], '•')} {x['home']} vs {x['away']}: {x.get('selection')}" for x in r["rows"]]
    text = fit([f"{r['label']} free picks, all of them 👇", ""] + lines,
               f"We no dey hide the L's. Full record: {RESULTS_LINK} 18+")
    (folder / "post.txt").write_text(text + "\n")
