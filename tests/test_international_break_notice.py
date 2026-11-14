"""The international-break notice: why there are no picks, and what is on.

12 Nov 2026: with no league games and national-team picks paused
(club/international.py international_model_status), the picks page said
"Today (0)" and the homepage started at tomorrow's single match. The owner
read it as "no games on BankerAI". These tests pin what the notice may show:
the games, their match pages and the Predictor, and never a chance or a pick
for a model that is under validation.
"""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
NOTICE = WEB / "components" / "home" / "InternationalBreakNotice.tsx"
LIB = WEB / "lib" / "internationalBreak.ts"
COMPETITIONS = WEB / "lib" / "competitions.ts"


def test_notice_is_on_the_homepage_and_the_picks_page():
    for page, client in (("page.tsx", "HomeClient.tsx"), ("picks/page.tsx", "picks/PicksClient.tsx")):
        assert "internationalBreak()" in (WEB / "app" / page).read_text(encoding="utf-8"), page
        assert "<InternationalBreakNotice" in (WEB / "app" / client).read_text(encoding="utf-8"), client


def test_notice_shows_no_chance_or_pick_for_national_teams():
    src = NOTICE.read_text(encoding="utf-8") + LIB.read_text(encoding="utf-8")
    # No probability reaches the notice: it links to the match page and the
    # Predictor (which carries the model's own under-review warning) instead.
    for field in ("p_home", "pHome", "probability:", "serverFixtureChances", "pick_prob"):
        assert field not in src, field
    assert "Not published picks, and not on the record." in NOTICE.read_text(encoding="utf-8")


def test_uefa_club_nights_are_not_called_a_break():
    src = LIB.read_text(encoding="utf-8")
    competition_src = COMPETITIONS.read_text(encoding="utf-8")
    assert 'new Set(["UCL", "UEL", "UECL", "UCLQ", "UELQ"])' in competition_src
    assert 'import { UEFA_COMPETITIONS } from "@/lib/competitions"' in src
    assert "!!f.elo_only && !UEFA_COMPETITIONS.has" in src
