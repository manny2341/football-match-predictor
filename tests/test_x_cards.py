"""The X card kit: percentages that add to 100, and club badges for any name."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "marketing" / "tiktok"))

from card_kit import badge, split100  # noqa: E402


def test_split100_always_adds_to_100():
    # 29 Nov 2026: Everton v Liverpool rounded one by one showed 26 + 22 + 53 = 101.
    assert sum(split100(0.255, 0.222, 0.523)) == 100
    for ph in range(1, 98):
        for pd in range(1, 99 - ph):
            p = (ph + 0.37) / 100, (pd + 0.41) / 100
            out = split100(p[0], p[1], max(1 - p[0] - p[1], 0.0))
            assert sum(out) == 100


def test_split100_keeps_exact_values():
    assert split100(0.41, 0.26, 0.33) == [41, 26, 33]


def test_badge_known_clubs_and_aliases():
    assert badge("Arsenal")["code"] == "ARS"
    assert badge("Man City")["code"] == badge("Manchester City")["code"] == "MCI"
    assert badge("Atlético Madrid")["code"] == badge("Ath Madrid")["code"] == "ATM"
    assert badge("Paris Saint-Germain")["code"] == "PSG"
    assert badge("Arsenal")["known"]


def test_badge_unknown_club_is_neutral_with_three_letters():
    b = badge("Go Ahead Eagles")
    assert not b["known"] and b["code"] == "GAE"
    assert badge("Famalicao")["code"] == "FAM"
    assert badge("FC Twente")["code"] == "TWE"


def test_badge_text_is_readable_on_its_colour():
    assert badge("Lens")["fg"] == "#090C0C"    # yellow badge, dark text
    assert badge("Chelsea")["fg"] == "#FFFFFF"  # blue badge, white text
