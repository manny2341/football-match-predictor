"""Invited visitors should meet Match Predictor before generic marketing."""
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
REFERRALS = (ROOT / "web/lib/referrals.ts").read_text(encoding="utf-8")
PREDICTOR = (ROOT / "web/components/predict/Predictor.tsx").read_text(encoding="utf-8")
LOGIN = (ROOT / "web/components/auth/AuthPanel.tsx").read_text(encoding="utf-8")


def test_referral_links_land_on_match_predictor():
    assert "${SITE_URL}/predict?ref=" in REFERRALS
    assert "welcome=match-predictor" in REFERRALS


def test_invitation_explains_personal_decision_support_without_a_guarantee():
    assert "Start with BankerAI&apos;s Match Predictor" in PREDICTOR
    assert "alongside your own knowledge" in PREDICTOR
    assert "does not place bets or guarantee outcomes" in PREDICTOR


def test_invited_signup_returns_to_match_predictor():
    # The sign-up card at the limit (SignupAtLimit) returns an invited visitor
    # to the welcome view, everyone else to the match they were checking.
    assert 'next={invitedWelcome\n            ? "/predict?welcome=match-predictor"' in PREDICTOR
    assert "consumeReferralWelcome()" in LOGIN
    assert '"/predict?welcome=match-predictor"' in LOGIN


def test_invitation_is_keyboard_navigable_and_has_a_named_section():
    assert 'aria-labelledby="invited-predictor-title"' in PREDICTOR
    assert 'href="#match-predictor-tool"' in PREDICTOR
