"""The opening hook on every X video: facts from the card only, never a win count."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "marketing" / "tiktok"))

import x_posts  # noqa: E402

BANNED = re.compile(r"\bsure\b|banker|\block\b|guarantee|\bbet|odds|stake|punter|hit rate|\broi\b|we called", re.I)


def m(home, away, chances, fh, fa, ko="2026-12-02T21:15:00+01:00"):
    return {"home": home, "away": away, "chances": chances, "form_home": fh, "form_away": fa, "kickoff_wat": ko}


# The 2-4 Dec 2026 posts the owner approved by hand, which the rules must reproduce.
APPROVED = [
    (m("Newcastle", "Manchester United", [33, 23, 44], "WDDLW", "LLDLL"),
     ("Match of the day · Wed 9:15 PM WAT", "Man United:|4 losses in 5.", "Still the favourites?")),
    (m("Toulouse", "PSG", [12, 12, 76], "WDWLD", "WWWWW", "2026-12-04T20:45:00+01:00"),
     ("Match of the day · Fri 8:45 PM WAT", "PSG: won|their last 5.", "Toulouse at home? Just 12%.")),
    (m("Tottenham", "Fulham", [39, 27, 34], "WWLWW", "LDDDW", "2026-12-03T21:00:00+01:00"),
     ("Match of the day · Thu 9:00 PM WAT", "Tottenham:|4 wins in 5.", "Only 39% against Fulham?")),
]


def test_match_hook_reproduces_the_approved_hooks():
    for match, want in APPROVED:
        assert x_posts.match_hook(match) == want


def numbers(text):
    return {int(n) for n in re.findall(r"\d+", text)}


def test_match_hook_only_uses_numbers_from_the_card():
    forms = ["WWWWW", "LLLLL", "WDLWD", "DDDDD", "WWWWL", "LLLWD", "", "WD"]
    for h in range(5, 90, 7):
        for d in (10, 20, 30):
            a = 100 - h - d
            if a < 1:
                continue
            for fh in forms:
                for fa in forms:
                    k, l1, l2 = x_posts.match_hook(m("Arsenal", "Chelsea", [h, d, a], fh, fa))
                    allowed = {h, d, a, 5, 9, 15} | {f.count(c) for f in (fh, fa) for c in "WDL"}
                    assert numbers(l1 + " " + l2) <= allowed, (l1, l2)
                    assert not BANNED.search(k + l1 + l2)


def test_match_hook_falls_back_without_form():
    k, l1, l2 = x_posts.match_hook(m("Bielefeld", "Dresden", [37, 29, 34], "", None, None))
    assert k == "Match of the day"
    assert (l1, l2) == ("Bielefeld 37%.|Dresden 34%.", "Too close to call?")


def test_board_hook_picks_the_biggest_chance_and_the_right_preposition():
    post = {"heading": "Today's big games.", "matches": [
        {"home": "Chelsea", "away": "Crystal Palace", "home_draw_away": [53, 21, 26], "kickoff_wat": "2026-12-02T20:30:00+01:00"},
        {"home": "Brentford", "away": "Arsenal", "home_draw_away": [15, 17, 68], "kickoff_wat": "2026-12-02T21:15:00+01:00"}]}
    assert x_posts.board_hook(post) == ("Today's big games · Wed 2 Dec", "Arsenal:|68% at Brentford.",
                                        "Biggest number on today's board.")
    post["heading"] = "The next big games."
    post["matches"][0]["home_draw_away"] = [87, 8, 5]
    assert x_posts.board_hook(post)[1:] == ("Chelsea:|87% vs Crystal Palace.", "Biggest number on the board.")


def test_results_hook_has_no_number_at_all():
    # A count of our own wins is banned in posts; the hook must not carry one.
    for label in ("Yesterday's", "Sunday's"):
        k, l1, l2 = x_posts.results_hook({"label": label, "rows": [{"outcome": "won"}, {"outcome": "lost"}]})
        assert not re.search(r"\d", l1 + l2)
        assert "L's" in l2


def test_hook_frame_is_hidden_on_the_still_card_and_delays_the_card():
    # card.jpg is the page before window.frame runs: the hook must start invisible.
    assert re.search(r"\.hook\{[^}]*opacity:0", x_posts.CSS)
    html = x_posts.hook_frame("Kicker", "Line one", "Line two")
    assert "data-out=" in html and "Line one" in html
    assert x_posts.delay("<b data-in='0.35'></b><i data-grow='1.90'></i>", 1.9) == \
        "<b data-in='2.25'></b><i data-grow='3.80'></i>"
