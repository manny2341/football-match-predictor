"""Founder journey posts 2-12: one frame, one visual per brief. 1200x1500.
Run: python3 build.py && node render.mjs"""
from pathlib import Path

CSS = """
:root{--ice:#E4DDD3;--mint:#00A19B;--deep:#006B67;--ink:#090C0C;--gold:#F0C34A;--card:#F7F3EE;--line:rgba(9,12,12,.12);--muted:rgba(9,12,12,.62);--loss:#B4483C}
*{margin:0;padding:0;box-sizing:border-box}
body{width:1200px;height:1500px;overflow:hidden;position:relative;background:var(--ice);color:var(--ink);font-family:'Space Grotesk',sans-serif}
.light{position:absolute;inset:0;background:radial-gradient(900px 700px at 10% 0%,rgba(255,255,255,.55),transparent 65%),linear-gradient(118deg,transparent 52%,rgba(9,12,12,.04) 52.2%,rgba(9,12,12,.04) 63%,transparent 63.2%),radial-gradient(700px 600px at 95% 100%,rgba(0,161,155,.10),transparent 70%)}
.top{position:absolute;left:90px;right:90px;top:84px;display:flex;align-items:center;justify-content:space-between}
.top img{height:54px}
.chip{border:2px solid var(--ink);border-radius:999px;padding:10px 20px;font-size:20px;font-weight:600;letter-spacing:.12em;text-transform:uppercase}
.chip b{color:var(--deep)}
h1{position:absolute;left:86px;right:86px;top:212px;font-weight:700;line-height:.95;letter-spacing:-.04em}
h1 em{display:block;font-family:'Instrument Serif',serif;font-weight:400;font-style:italic;color:var(--deep);letter-spacing:-.015em;font-size:1.16em;line-height:.98}
.stage{position:absolute;left:90px;right:90px;top:560px;bottom:200px;display:flex;flex-direction:column;justify-content:center}
.foot{position:absolute;left:90px;right:90px;bottom:80px;display:flex;justify-content:space-between;align-items:flex-end;border-top:2px solid rgba(9,12,12,.12);padding-top:26px}
.url{font-size:36px;font-weight:700;color:var(--deep)}
.small{font-size:19px;color:var(--muted);text-align:right;line-height:1.4}
.card{background:var(--card);border:2px solid var(--line);border-radius:28px;box-shadow:0 30px 60px -30px rgba(9,12,12,.35)}
.lbl{font-size:18px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.pill{display:inline-flex;align-items:center;gap:10px;border-radius:999px;padding:10px 20px;font-size:21px;font-weight:700}
.mint{background:var(--mint);color:var(--ink)}
.outline{border:2px solid var(--ink)}
.note{font-size:18px;color:var(--muted)}
.phone{border-radius:56px;background:var(--ink);padding:14px;box-shadow:0 50px 80px -30px rgba(9,12,12,.45),inset 0 0 0 2px #2a3030}
.phone .scr{border-radius:44px;overflow:hidden;height:100%;background:#f4f1ec}
.phone img{width:100%;display:block}
.steps{display:flex;gap:16px}
.step{flex:1;padding:26px 24px}
.num{font-family:'Instrument Serif',serif;font-style:italic;font-size:54px;color:var(--deep);line-height:1}
.st{font-size:27px;font-weight:700;margin-top:10px;line-height:1.15}
.sd{font-size:19px;color:var(--muted);margin-top:8px;line-height:1.35}
.bar{height:12px;border-radius:6px;background:rgba(9,12,12,.08);overflow:hidden}.bar i{display:block;height:100%;background:var(--mint)}
"""

def page(n, lead, accent, size, stage, foot_note="Informational platform. Not a bookmaker. 18+."):
    return f"""<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>{CSS}</style></head><body><div class="light"></div>
<div class="top"><img src="wordmark.svg" alt="BankerAI"><span class="chip">Founder journey <b>· {n:02d}</b></span></div>
<h1 style="font-size:{size}px">{lead}<em>{accent}</em></h1>
<div class="stage">{stage}</div>
<div class="foot"><div class="url">bankerai.ng</div><div class="small">{foot_note}<br>Model estimates, not guarantees.</div></div>
</body></html>"""

check = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
lock = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10.5" width="16" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>'
arrow = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#006B67" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>'

P = {}

# 2 — Wins and losses stay visible
def row(fx, sel, res, color, txt):
    return f"""<div style="display:flex;align-items:center;justify-content:space-between;padding:26px 34px;border-top:2px solid var(--line)">
<div><div style="font-size:28px;font-weight:700">{fx}</div><div style="font-size:21px;color:var(--muted);margin-top:4px">{sel}</div></div>
<span class="pill" style="background:{color};color:{txt};min-width:150px;justify-content:center">{res}</span></div>"""
P[2] = ("Wins and losses", "stay visible.", 118, f"""
<div class="card" style="overflow:hidden">
 <div style="display:flex;justify-content:space-between;align-items:center;padding:30px 34px">
  <div><div class="lbl">Track Record</div><div style="font-size:34px;font-weight:700;margin-top:6px">Every settled pick</div></div>
  <span class="pill mint">{check} Published before kickoff</span></div>
 {row("Match A","Home win","Won","var(--mint)","var(--ink)")}
 {row("Match B","Over 2.5 goals","Lost","var(--loss)","#fff")}
 {row("Match C","Both teams to score · postponed","Void","rgba(9,12,12,.14)","var(--ink)")}
</div>
<p class="note" style="margin-top:22px">Illustration. The live record, with every win and loss, is at bankerai.ng/track-record</p>""")

# 3 — Start with your own match
P[3] = ("Start with your", "own match.", 120, f"""
<div style="display:flex;gap:56px;align-items:flex-start">
 <div class="phone" style="width:400px;height:720px;flex:none;transform:rotate(-2deg)"><div class="scr"><img src="screens/predict-result.png"></div></div>
 <div style="display:grid;gap:22px;padding-top:40px">
  <div class="card step"><div class="num">01</div><div class="st">Choose a match</div><div class="sd">Any upcoming fixture you want to check.</div></div>
  <div class="card step"><div class="num">02</div><div class="st">Read the probabilities</div><div class="sd">Home, draw, away, fair odds and the risks.</div></div>
  <div class="card step"><div class="num">03</div><div class="st">Decide for yourself</div><div class="sd">A second opinion. The call stays yours.</div></div>
 </div></div>""")

# 4 — One match. One card.
def mini(sel, faded=True):
    return f"""<div class="card" style="padding:20px 24px;border-radius:20px;{'opacity:.9' if faded else ''}">
<div style="font-size:23px;font-weight:700">Eko FC v Kano City</div><div style="font-size:19px;color:var(--muted);margin-top:4px">{sel}</div></div>"""
def prow(sel, p):
    return f"""<div style="padding:16px 0;border-top:2px solid var(--line)"><div style="display:flex;justify-content:space-between;font-size:22px;font-weight:600"><span>{sel}</span><span>{p}%</span></div>
<div class="bar" style="margin-top:10px"><i style="width:{p}%"></i></div></div>"""
P[4] = ("One match.", "One card.", 140, f"""
<div style="display:flex;gap:30px;align-items:center">
 <div style="flex:1"><div class="lbl" style="margin-bottom:16px">Before</div>
  <div style="display:grid;gap:14px">{mini("Home win")}{mini("Both teams to score")}{mini("Over 1.5 goals")}</div>
  <p class="note" style="margin-top:14px">Same fixture, three cards.</p></div>
 <div style="flex:none">{arrow}</div>
 <div style="flex:1.15"><div class="lbl" style="margin-bottom:16px;color:var(--deep)">After</div>
  <div class="card" style="padding:26px 28px;border:4px solid var(--mint)">
   <div style="font-size:28px;font-weight:700">Eko FC v Kano City</div><div style="font-size:19px;color:var(--muted);margin:4px 0 10px">3 predictions</div>
   {prow("Home win",58)}{prow("Both teams to score",54)}{prow("Over 1.5 goals",71)}</div>
  <p class="note" style="margin-top:14px">One fixture, one card. Example fixture.</p></div>
</div>""")

# 5 — 60% still leaves 40%
P[5] = ("60% still", "leaves 40%.", 140, f"""
<div style="display:flex;gap:70px;align-items:center">
 <div style="position:relative;width:440px;height:440px;flex:none">
  <div style="position:absolute;inset:0;border-radius:50%;background:conic-gradient(var(--mint) 0 60%,rgba(9,12,12,.16) 60% 100%)"></div>
  <div style="position:absolute;inset:70px;border-radius:50%;background:var(--ice);display:flex;flex-direction:column;align-items:center;justify-content:center">
   <div style="font-size:96px;font-weight:700;letter-spacing:-.04em">60%</div><div style="font-size:22px;color:var(--muted)">this outcome</div></div>
  <div style="position:absolute;left:50%;bottom:-74px;transform:translateX(-50%);white-space:nowrap" class="pill outline">40% another result</div>
 </div>
 <div style="display:grid;gap:24px">
  <div class="card" style="padding:30px 32px"><div class="lbl">Fair odds</div>
   <div style="font-size:40px;font-weight:700;margin-top:10px">= 1 ÷ probability</div>
   <div style="font-size:24px;color:var(--muted);margin-top:10px">1 ÷ 0.60 = <b style="color:var(--ink)">1.67</b></div></div>
  <span class="pill mint" style="justify-self:start">Estimate, not promise</span>
  <p class="note" style="max-width:420px">About 60 times in 100 similar matches. The other 40 still happen.</p>
 </div></div>""")

# 6 — Build every leg yourself
def leg(m, sel, p):
    return f"""<div style="display:flex;align-items:center;gap:18px;padding:20px 0;border-top:2px solid var(--line)">
<div style="flex:1"><div style="font-size:24px;font-weight:700">{m}</div><div style="font-size:20px;color:var(--muted);margin-top:4px">{sel} · {p}%</div></div>
<span style="font-size:18px;font-weight:600;border:2px solid var(--line);border-radius:12px;padding:8px 14px">Edit</span>
<span style="width:40px;height:40px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;font-size:24px;color:var(--muted)">×</span></div>"""
P[6] = ("Build every leg", "yourself.", 120, f"""
<div class="card" style="width:720px;margin:0 auto;padding:28px 34px">
 <div style="display:flex;gap:8px;background:rgba(9,12,12,.06);border-radius:16px;padding:6px">
  <div style="flex:1;text-align:center;padding:14px;font-size:22px;font-weight:600;color:var(--muted)">Quick Build</div>
  <div style="flex:1;text-align:center;padding:14px;font-size:22px;font-weight:700;background:var(--ink);color:var(--ice);border-radius:12px">Build Your Own</div></div>
 <div style="margin-top:16px">{leg("Eko FC v Kano City","Home win",70)}{leg("Lagos Rovers v Delta Stars","Over 1.5 goals",62)}{leg("Abuja United v Benin Town","Both teams to score",55)}</div>
 <div style="margin-top:8px;background:rgba(0,161,155,.12);border:2px solid rgba(0,161,155,.5);border-radius:20px;padding:22px 26px;display:flex;justify-content:space-between;align-items:center">
  <div><div class="lbl" style="color:var(--deep)">Combined chance</div><div style="font-size:19px;color:var(--muted);margin-top:4px">Falls with every leg you add</div></div>
  <div style="font-size:52px;font-weight:700">24%</div></div>
</div><p class="note" style="text-align:center;margin-top:18px">Example slip with fictional fixtures.</p>""")

# 7 — Start with 3 free picks a day
def fcard(m, mk, p, rot):
    return f"""<div class="card" style="padding:24px 30px;transform:rotate({rot}deg)">
<div style="display:flex;justify-content:space-between;align-items:baseline"><div style="font-size:26px;font-weight:700">{m}</div><div style="font-size:30px;font-weight:700">{p}%</div></div>
<div style="font-size:20px;color:var(--muted);margin:4px 0 14px">{mk}</div><div class="bar"><i style="width:{p}%"></i></div></div>"""
P[7] = ("Start with 3 free", "picks a day.", 116, f"""
<div style="display:flex;gap:60px;align-items:center">
 <div style="flex:1;display:grid;gap:20px">{fcard("Eko FC v Kano City","Home win or draw",81,-1.2)}{fcard("Lagos Rovers v Delta Stars","Over 1.5 goals",74,.8)}{fcard("Abuja United v Benin Town","Home win",66,-.6)}</div>
 <div style="width:330px;display:grid;gap:22px">
  <span class="pill mint" style="justify-self:start;font-size:24px;padding:14px 24px">{check} No card required</span>
  <p style="font-size:26px;line-height:1.35">Open it, check the picks, read the public record. Then decide.</p>
  <p class="note">Example cards with fictional fixtures.</p></div>
</div>""", "35 domestic leagues. Not a bookmaker. 18+.")

# 8 — Published. Stored. Graded.
def lstep(n, t, d):
    return f"""<div class="card step" style="padding:28px 20px"><div class="num" style="font-size:54px">{n}</div><div class="st" style="font-size:28px">{t}</div><div class="sd" style="font-size:19px">{d}</div></div>"""
P[8] = ("Published. Stored.", "Graded.", 120, f"""
<div style="display:flex;align-items:center;gap:14px">
 <div style="flex:none;text-align:center"><div style="width:84px;height:84px;border-radius:50%;background:var(--ink);color:var(--ice);display:grid;place-items:center;font-size:44px">⚽</div><div class="note" style="margin-top:8px">Fixture</div></div>
 <div class="steps" style="flex:1">{lstep("01","Recorded","Saved with its date and price before kickoff")}{lstep("02","Served","The site shows that same stored pick")}{lstep("03","Graded","The real result marks it won or lost")}{lstep("04","Counted","Settled picks enter the public figures")}</div>
 <div style="flex:none;text-align:center"><div style="width:84px;height:84px;border-radius:50%;background:var(--mint);color:var(--ink);display:grid;place-items:center">{check}</div><div class="note" style="margin-top:8px">Settled</div></div>
</div>
<div style="margin-top:44px;border:3px dashed rgba(9,12,12,.3);border-radius:24px;padding:26px 32px;display:flex;justify-content:space-between;align-items:center">
 <div><div style="font-size:26px;font-weight:700">Accumulator pool, audited separately</div><div class="sd">Building material, not published picks. Never in the hit rate.</div></div>
 <span class="pill outline">Separate log</span></div>""")

# 9 — Follow the matches you care about
P[9] = ("Follow the matches", "you care about.", 106, f"""
<div style="width:760px;margin:0 auto">
 <div class="card" style="padding:26px 30px;border-radius:30px;background:rgba(247,243,238,.92)">
  <div style="display:flex;gap:18px;align-items:center">
   <img src="symbol.svg" style="width:58px;height:58px;border-radius:14px;background:var(--ink);padding:9px">
   <div style="flex:1"><div style="display:flex;justify-content:space-between"><b style="font-size:23px">BankerAI</b><span class="note">now</span></div>
   <div style="font-size:24px;font-weight:600;margin-top:4px">Your team plays tomorrow</div></div></div>
  <p style="font-size:22px;color:var(--muted);margin-top:14px;line-height:1.4">Kickoff in 24 hours. Open the match in Match Predictor to see the chances and the risks.</p>
  <div style="margin-top:16px;font-size:21px;font-weight:700;color:var(--deep)">Open Match Predictor →</div>
 </div>
 <div style="display:flex;gap:16px;justify-content:center;margin-top:46px">
  <span class="pill mint" style="font-size:24px;padding:14px 26px">{check} Favourite teams</span>
  <span class="pill outline" style="font-size:24px;padding:14px 26px">{check} Saved leagues</span></div>
 <p class="note" style="text-align:center;margin-top:22px">You choose which emails you get, in Settings.</p>
</div>""")

# 10 — Scan. Review. Check.
def srow(t):
    return f"""<div style="display:flex;justify-content:space-between;align-items:center;padding:16px 0;border-top:2px solid var(--line)"><span style="font-size:21px;font-weight:600">{t}</span><span style="font-size:17px;font-weight:600;border:2px solid var(--line);border-radius:10px;padding:6px 12px">Edit</span></div>"""
lines = "".join(f'<div style="height:14px;border-radius:7px;background:rgba(9,12,12,{a});width:{w}%;margin-top:14px"></div>' for a,w in [(.18,80),(.1,60),(.18,90),(.1,50),(.18,75),(.1,65),(.18,85)])
P[10] = ("Scan. Review.", "Check.", 140, f"""
<div style="display:flex;align-items:center;gap:26px">
 <div style="position:relative;width:300px;height:520px;flex:none">
  <div style="position:absolute;inset:-18px;border:4px dashed var(--mint);border-radius:28px"></div>
  <div class="card" style="position:absolute;inset:0;padding:26px;background:#fff">
   <div class="lbl">Bet slip</div>{lines}<div style="margin-top:30px;height:44px;border-radius:12px;background:rgba(9,12,12,.08)"></div></div>
 </div>
 <div style="flex:none">{arrow}</div>
 <div class="card" style="flex:1;padding:26px 30px">
  <div class="lbl">Recognised selections</div>
  <div style="margin-top:10px">{srow("Match 1 · Home win")}{srow("Match 2 · Over 2.5 goals")}{srow("Match 3 · Both teams to score")}</div>
  <div style="margin-top:14px;font-size:19px;color:var(--muted);line-height:1.4">Chance implied by the bookmaker's odds. It may include their margin. It is not BankerAI's model probability.</div>
 </div></div>
<div style="margin-top:34px;display:flex;justify-content:center"><span class="pill mint" style="font-size:22px">{lock} Processed in memory. Not retained.</span></div>""")

# 11 — Payment success is a workflow
def pstep(n, t, d, last=False):
    badge = f'<div style="width:64px;height:64px;border-radius:50%;background:var(--mint);color:var(--ink);display:grid;place-items:center">{check}</div>' if last else f'<div class="num" style="font-size:48px">{n}</div>'
    return f"""<div class="card" style="display:flex;gap:26px;align-items:center;padding:24px 30px;{'border:4px solid var(--mint)' if last else ''}">{badge}
<div><div style="font-size:28px;font-weight:700">{t}</div><div class="sd" style="margin-top:4px">{d}</div></div></div>"""
P[11] = ("Payment success", "is a workflow.", 122, f"""
<div style="display:flex;gap:50px;align-items:center">
 <div style="width:190px;height:190px;border-radius:44px;background:var(--ink);color:var(--ice);display:grid;place-items:center;flex:none;transform:rotate(-4deg)"><div style="transform:scale(3.4)">{lock}</div></div>
 <div style="flex:1;display:grid;gap:14px">
  {pstep("01","Checkout","The browser sends the plan, never the amount")}
  {pstep("02","Provider verification","The server confirms the payment with the provider")}
  {pstep("03","Account ownership","The payment must belong to the signed-in customer")}
  {pstep("04","Plan activation","One correct plan, even if callbacks repeat", True)}
 </div></div>""")

# 12 — 30 days of building BankerAI
tiles = [("Match Predictor","predict-list-crop.png"),("AI Picks","picks-crop.png"),("Track Record","record-crop.png"),("Accumulator","acca-crop.png"),("Notifications","alerts-crop.png"),("Slip Scan","slipscan-crop.png")]
tile_html = "".join(f"""<div style="min-height:0;border-radius:24px;overflow:hidden;background:#f4f1ec;border:2px solid var(--line);position:relative;box-shadow:0 20px 40px -24px rgba(9,12,12,.4)">
<img src="screens/{f}" style="width:100%;height:100%;object-fit:cover;object-position:top"><span class="pill" style="position:absolute;left:12px;bottom:12px;background:var(--ink);color:var(--ice);font-size:17px;padding:8px 14px">{t}</span></div>""" for t,f in tiles)
P[12] = ("30 days of", "building BankerAI.", 120, f"""
<div style="position:relative;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,minmax(0,1fr));gap:18px;height:700px">{tile_html}
 <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:150px;height:150px;border-radius:36px;background:var(--ink);display:grid;place-items:center;box-shadow:0 20px 50px -10px rgba(9,12,12,.6)"><img src="symbol.svg" style="width:96px"></div>
</div>""")

for n,(lead,acc,size,stage,*rest) in P.items():
    Path(f"post-{n:02d}.html").write_text(page(n, lead, acc, size, stage, *rest))
print("built", sorted(P))
