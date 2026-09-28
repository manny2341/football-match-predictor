"""Nigeria launch configuration — brand, geo, tiers, distribution."""
from __future__ import annotations

from datetime import datetime, timezone

# ---- Brand -----------------------------------------------------------------
# Placeholder — swap for whichever of the 10 names you picked.
BRAND_NAME = "BankerAI"
BRAND_EMOJI = "💰"
TAGLINE = "AI predicts 12 top leagues — data-driven football tips built for Naija"

# ---- Launch ----------------------------------------------------------------
LAUNCH_DATE = datetime(2026, 8, 15, 12, 30, tzinfo=timezone.utc)  # EPL opening kick

# ---- Geo -------------------------------------------------------------------
# ISO-3166 alpha-2 codes. Start with Nigeria + a few key WhatsApp-heavy markets.
ALLOWED_COUNTRIES = {
    "NG",  # Nigeria (primary)
    "GH",  # Ghana
    "KE",  # Kenya
    "ZA",  # South Africa
    "TZ",  # Tanzania
    "UG",  # Uganda
    "CM",  # Cameroon
    "SN",  # Senegal
    "CI",  # Côte d'Ivoire
    "EG",  # Egypt
    "MA",  # Morocco
    "ZM", "ZW",  # Zambia, Zimbabwe
}
PRIMARY_COUNTRY = "NG"

# Skip geo-check for local development.
DEV_MODE = True

# ---- Distribution ----------------------------------------------------------
# Replace with real invite URLs once channels are created.
WHATSAPP_CHANNEL_URL = "https://whatsapp.com/channel/PLACEHOLDER"
TELEGRAM_CHANNEL_URL = "https://t.me/PLACEHOLDER"
INSTAGRAM_URL = "https://instagram.com/bankerai_ng"
TWITTER_URL = "https://x.com/bankerai_ng"

# Predictions a day before an account exists.
#
# Not a member of TIERS on purpose: TIERS is served publicly by /tiers as the
# pricing catalogue, and "Anonymous" is not a plan anyone can buy. It lives
# here so every prediction allowance is still owned by one file, and so raising
# it never means editing two.
#
# Must stay BELOW Free's predicts_per_day. If the two ever meet, registering
# costs the visitor something and the whole funnel inverts.
ANONYMOUS_PREDICTS_PER_DAY = 2

# ---- Pricing (Naira, monthly) ---------------------------------------------
TIERS = {
    "Free": {
        "ngn": 0,
        "picks_per_day": 3,
        "predicts_per_day": 5,
        "channels": ["Web dashboard"],
        "features": [
            "3 top picks daily",
            "Basic dashboard access",
            "Full public track record",
        ],
    },
    "Silver": {
        "ngn": 1_500,
        "picks_per_day": 10,
        "predicts_per_day": 10,
        "channels": ["Web dashboard"],
        "features": [
            "10 confidence-ranked picks daily",
            "10 Match Predictor analyses daily",
            "All prediction markets (BTTS, O/U, correct score)",
            "Accumulator builder (up to 10 legs)",
            "AI Coach — 10 questions/day",
            "No ads on dashboard",
        ],
    },
    "Gold": {
        "ngn": 3_500,
        "picks_per_day": 25,
        "predicts_per_day": 30,
        "channels": ["Web dashboard"],
        "features": [
            "25 confidence-ranked picks daily",
            "30 Match Predictor analyses daily",
            "AI Coach — 30 questions/day",
            "Match audit — 20/day",
            "Prediction history and correlation-adjusted hit chance",
        ],
    },
    "Diamond": {
        "ngn": 10_000,
        "picks_per_day": 40,
        "predicts_per_day": 100,
        "channels": ["Web dashboard"],
        # No outcome guarantee here, deliberately.
        #
        # This listed "Guaranteed refund if week hit-rate < 50%". That is a
        # money-back promise tied to betting results, and it contradicts the
        # disclaimer the product shows on its own pricing page — "not advice,
        # not a tip, and not a guarantee of any outcome". Two things follow.
        #
        # It is an open-ended liability: the refund triggers on a losing week,
        # which is exactly when the most subscribers would claim it at once.
        #
        # And it is the single worst line an acquirer can find in a file for a
        # prediction product. Paystack has already classified this category as
        # high risk for chargebacks; advertising a performance guarantee is the
        # thing that confirms the classification rather than arguing against it.
        #
        # Replaced with the Top 5 daily report, which is real, already built,
        # and already gated to this tier (PicksClient renders Top5DailyPanel
        # only when tier === "diamond"). It describes what the tier gives
        # rather than promising what the football will do.
        "features": [
            "All Gold features",
            "100 Match Predictor analyses daily",
            "Top 5 daily report — 30-day settled performance",
            "Dream Payout builder — 5 to 50 legs",
            "AI Coach — 110 questions/day",
        ],
    },
}

# ---- Legal -----------------------------------------------------------------
LEGAL_AGE = 18
DISCLAIMER = (
    "For entertainment and educational purposes only. Sports betting involves "
    "financial risk. 18+ only. Please gamble responsibly. If gambling is "
    "affecting you or a family member, contact the NLRC helpline."
)
