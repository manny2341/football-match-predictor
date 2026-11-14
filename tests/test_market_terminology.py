"""Bookmaker terminology stays consistent across BankerAI's user surfaces."""
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
MOBILE = ROOT / "mobile"
SHARED = ROOT / "shared"


def test_pick_codes_are_explained_in_bookmaker_language():
    source = (WEB / "lib" / "pickLabel.ts").read_text(encoding="utf-8")
    assert "Full-time result (1X2)" in source
    assert "Draw (X)" in source
    assert "No draw — either team wins (12)" in source
    assert "Double chance (1X / 12 / X2)" in source
    assert "Draw no bet (DNB / 2Way)" in source
    assert "Both teams to score (BTTS / GG–NG)" in source
    assert 'selection: "Either team"' not in source


def test_match_predictor_uses_the_same_terms_on_web_and_mobile():
    expected = (
        "Full-time result (1X2)",
        "Double chance (1X / 12 / X2)",
        "Both teams to score (BTTS / GG–NG)",
        "Total goals — Over/Under 2.5",
        "3-way handicap 0:1",
    )
    for path in (
        WEB / "components" / "predict" / "Predictor.tsx",
        MOBILE / "app" / "predict.tsx",
    ):
        source = path.read_text(encoding="utf-8")
        for term in expected:
            assert term in source, f"{path} does not explain {term}"


def test_ai_pick_surfaces_use_the_shared_display_mapper():
    paths = (
        WEB / "components" / "picks" / "PremiumMatchCard.tsx",
        WEB / "components" / "predict" / "TodaysPickCard.tsx",
        WEB / "app" / "accumulator" / "page.tsx",
        WEB / "app" / "tracker" / "page.tsx",
        MOBILE / "app" / "picks.tsx",
        MOBILE / "app" / "accumulator.tsx",
        MOBILE / "app" / "tracker.tsx",
    )
    for path in paths:
        assert "displayPickTerms" in path.read_text(encoding="utf-8"), (
            f"{path} bypasses the shared bookmaker terminology mapper"
        )


def test_preferences_use_full_market_names_on_web_and_mobile():
    vocabulary = (SHARED / "markets.ts").read_text(encoding="utf-8")
    assert "Full-time result (1X2)" in vocabulary
    assert "Both teams to score (BTTS / GG–NG)" in vocabulary
    assert "Total goals (Over/Under)" in vocabulary
    for path in (WEB / "lib" / "preferences.ts", MOBILE / "lib" / "preferences.ts"):
        source = path.read_text(encoding="utf-8")
        assert "shared/markets" in source
        assert "MARKET_LABELS" in source
