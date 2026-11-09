"""One-off post: Super Eagles vs Tanzania, AFCON qualifying, Fri 13 Nov 2026.

Owner asked (9 Nov 2026) for something on TikTok and X during the
international break, when the daily job skips. No model numbers: public
chances cover league matches only, and international picks are not
published. Asks fans for their own call instead, and points to the leagues'
return. Fixture times from the live feed: Nigeria v Tanzania Fri 13 Nov
17:00 WAT, Tanzania v Nigeria Tue 17 Nov 14:00 WAT.

Usage: python3 marketing/tiktok/oneoff/super_eagles_2026_11_13.py
Writes ~/Desktop/BankerAI-TikTok/2026-11-13-super-eagles/.
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import x_posts  # noqa: E402
from make_three_posts import page, render  # noqa: E402

OUT = Path.home() / "Desktop" / "BankerAI-TikTok" / "2026-11-13-super-eagles"
STRIPE = ("<div style='display:flex;height:14px;width:240px;border-radius:7px;overflow:hidden;margin:6px 0 30px'>"
          "<i style='flex:1;background:#008751'></i><i style='flex:1;background:#F2F4F7'></i>"
          "<i style='flex:1;background:#008751'></i></div>")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    page(OUT, 0, "<div class='kicker'>AFCON qualifying</div>" + STRIPE +
         "<h1>Super Eagles<br>vs Tanzania.<br><em>Friday, 5pm.</em></h1>"
         "<div class='sub'>Nigerian time. Return leg in Tanzania on Tuesday, 2pm.</div>",
         foot="18+ · Not a bookmaker")
    page(OUT, 1, "<div class='kicker'>Your call</div>"
         "<h1>Wetin be<br>your score?</h1>"
         "<div class='sub'>Drop it in the comments 👇<br><br>Nigeria win, draw or Tanzania win?</div>",
         foot="18+ · Not a bookmaker")
    page(OUT, 2, "<div class='kicker'>Next week</div>"
         "<h1>The leagues<br><em>are back.</em></h1>"
         "<div class='sub'>Newcastle vs Arsenal · Liverpool vs Man United · Saturday 21 November.<br><br>"
         "The model's chance of a home win, a draw and an away win for every match, free.</div>",
         foot="18+ · Model estimates, not guarantees")
    page(OUT, 3, "<div class='brand'>Banker<b>AI</b></div><h1>Every match.<br><em>Free.</em></h1>"
                 "<div class='url'>bankerai.ng</div><div class='sub'>35 leagues. Every published pick graded "
                 "in public, losses included.</div>", foot="18+ · Not a bookmaker · Play responsibly")
    render(OUT, 4)
    for f in list(OUT.glob("s*.html")) + list(OUT.glob("s[0-9]*.png")) + [OUT / "shoot.cjs"]:
        f.unlink(missing_ok=True)

    (OUT / "caption.txt").write_text(
        "Super Eagles vs Tanzania, Friday 5pm Nigerian time 🇳🇬🦅 AFCON qualifying.\n\n"
        "Wetin be your score? Drop am for comments 👇\n\n"
        "Return leg Tuesday, 2pm. The leagues are back next week: Newcastle vs Arsenal, "
        "Liverpool vs Man United. The model's chances for every match, free at bankerai.ng (link in bio). 18+\n\n"
        "#SuperEagles #Nigeria #AFCON #naijafootball #football\n")

    x = OUT / "x"
    x_posts.shoot(x, "<div class='brand'>Banker<b>AI</b></div>" + STRIPE +
                  "<h1>Super Eagles vs Tanzania.<br><em>Friday, 5pm.</em></h1>"
                  "<div class='sub'>AFCON qualifying, Nigerian time. Return leg in Tanzania on Tuesday, 2pm.</div>"
                  "<div class='row'><div class='names'>Wetin be your score?<small>Reply with it 👇</small></div></div>"
                  "<div class='row'><div class='names'>The leagues are back next week"
                  "<small>Newcastle vs Arsenal · Liverpool vs Man United · Sat 21 Nov</small></div></div>")
    text = ("Super Eagles vs Tanzania, Friday 5pm WAT 🇳🇬🦅 AFCON qualifying.\n\n"
            "Wetin be your score? Reply with it 👇\n\n"
            f"Leagues back next week, every match free: {x_posts.LINK} 18+")
    assert x_posts.x_length(text) <= 280, x_posts.x_length(text)
    (x / "post.txt").write_text(text + "\n\n---\nPoll options (post as a reply): Nigeria win / Draw / Tanzania win (24 hours)\n")
    (OUT / "README.txt").write_text(
        "Super Eagles vs Tanzania: one-off post.\n\n"
        "When: Friday 13 November, between 9am and 12 noon WAT (before the 5pm kick-off).\n"
        "TikTok Studio: upload post.mp4, paste caption.txt, schedule, Everyone, comments on,\n"
        "Content disclosure 'Your brand', add a trending sound.\n"
        "X: post x/card.jpg with x/post.txt; add the poll as a reply.\n")
    print(OUT)


if __name__ == "__main__":
    main()
