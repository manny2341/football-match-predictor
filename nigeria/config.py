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

# The public WhatsApp Community (free picks and results), not support.
# web/lib/whatsapp.ts COMMUNITY_LINK holds the same invite for the site;
# tests/test_welcome_email.py fails if the two ever disagree.
COMMUNITY_LINK = "https://chat.whatsapp.com/Jxt6uuAkgo834tFW3Gmz9R"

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

# Referral reward (owner decision, 9 Nov 2026).
#
# A member whose invited friend creates an account and makes a first Match
# Predictor check earns REFERRAL_REWARD_DAYS of access, at most
# REFERRAL_MONTHLY_CAP_DAYS per calendar month (UTC). A Free member gets
# Silver for those days; a member already on a paid plan that ends on a date
# gets the days added to that plan. A recurring card subscription billed by
# Paystack is not touched: the reward is recorded only. The invited friend
# gets nothing extra. nigeria/referral_rewards.py applies it.
REFERRAL_REWARD_TIER = "silver"
REFERRAL_REWARD_DAYS = 3
REFERRAL_MONTHLY_CAP_DAYS = 30

# ---- Pricing (Naira, monthly) ---------------------------------------------
TIERS = {
    "Free": {
        "ngn": 0,
        "picks_per_day": 3,
        "predicts_per_day": 5,
        "predicts_scope": "daily",
        "channels": ["Web dashboard"],
        "features": [
            "3 top picks daily",
            "5 Match Predictor analyses daily",
            "Full public track record",
            "Bet Tracker — log your own bets, settled for you",
            "Save picks to your account",
        ],
    },
    "Silver": {
        "ngn": 1_500,
        "picks_per_day": 10,
        # Saturdays and Sundays, per match day. Weekends carry most of the
        # football: on 31 Oct-1 Nov 2026 the slate held 115 and 171 published
        # picks against 26-55 on weekdays, so a weekday cap hid most of it.
        "weekend_picks_per_day": 20,
        # A daily total, not a per-league allowance.
        #
        # Per-league was tried and does not limit anything: the predictor
        # offers 44 competitions, so "10 per league" is up to 440 analyses a
        # day — more than Gold's 30-per-day total, which inverts the ladder
        # and removes the reason to upgrade. It is also 44 separate counters
        # to explain, and "you have 3 left in La Liga but 10 in Serie A" is a
        # support ticket, not a limit anyone can reason about.
        "predicts_per_day": 20,
        "predicts_scope": "daily",
        "channels": ["Web dashboard"],
        "features": [
            "10 picks ranked by estimated chance daily",
            "20 picks a day on Saturdays and Sundays",
            "20 Match Predictor analyses daily",
            "All markets, including combos: 1 & GG, double chance & goals, team goals",
            "Quick Build + Build Your Own accumulators (up to 10 legs)",
            "AI Coach — 10 questions/day, typed or spoken",
            "Match audit — 5/day",
            "Weekly review email: your saved picks and logged bets, graded",
            "No ads on dashboard",
        ],
    },
    "Gold": {
        "ngn": 3_500,
        "picks_per_day": 25,
        "weekend_picks_per_day": 50,
        "predicts_per_day": 60,
        "predicts_scope": "daily",
        "channels": ["Web dashboard"],
        "features": [
            "25 picks ranked by estimated chance daily",
            "50 picks a day on Saturdays and Sundays",
            "60 Match Predictor analyses daily",
            "AI Coach — 30 questions/day, typed or spoken",
            "Match audit — 20/day",
            "Early pick alert by email, about 06:30 Lagos time",
            "Prediction history and correlation-adjusted hit chance",
        ],
    },
    "Diamond": {
        "ngn": 10_000,
        "picks_per_day": 40,
        "weekend_picks_per_day": 80,
        "predicts_per_day": None,
        "predicts_scope": "unlimited",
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
            "80 picks a day on Saturdays and Sundays",
            "Unlimited Match Predictor analyses",
            "Top 5 daily report — 30-day settled performance",
            "Diamond Accumulator Lab — compare and adjust advanced slips",
            "Correct-score breakdown: every score to 5–5, top 10 with fair odds, exact total goals",
            "AI Coach — 110 questions/day, typed or spoken",
            "Match audit — 100/day",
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
