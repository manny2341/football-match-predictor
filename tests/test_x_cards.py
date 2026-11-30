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


def test_card_qr_stays_small_enough_to_scan_from_another_screen():
    # The /track-record link needed 29x29 modules and failed a blurred
    # half-size decode; the home link at level L is 25x25 (version 2).
    import qrcode
    import x_posts
    q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_L, border=0)
    q.add_data(x_posts.QR_HOME)
    q.make(fit=True)
    assert q.version <= 2
    assert x_posts.QR_HOME.startswith("https://bankerai.ng/") and "ref=XQR" in x_posts.QR_HOME
    assert "<svg" in x_posts.qr_svg(x_posts.QR_HOME) and "<?xml" not in x_posts.qr_svg(x_posts.QR_HOME)
