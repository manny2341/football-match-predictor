"""
Paystack integration — subscription tier billing for BankerAI.

We keep this module thin: two operations (initialize transaction, verify
webhook signature) + a couple of small helpers. Everything else lives in
the API handlers.

Env vars this module expects (fail loud if either is missing):
    PAYSTACK_SECRET_KEY    — sk_test_… or sk_live_… (server-side, never exposed)

Tier → plan_code mapping is hard-coded because we only have 3 plans and
they're created once in the Paystack dashboard. Rotating a plan means
updating the code + shipping a new deploy, which is exactly the friction
we want (accidental price changes matter).
"""
from __future__ import annotations

import hashlib
import hmac
import os
import time
from typing import Literal

import requests


PAYSTACK_SECRET_KEY = (os.getenv("PAYSTACK_SECRET_KEY") or "").strip()
PAYSTACK_BASE = "https://api.paystack.co"

# ---------------------------------------------------------------------------
# Tier catalog
# ---------------------------------------------------------------------------
Tier = Literal["free", "silver", "gold", "diamond"]

# Plan codes are per-MODE on Paystack: a plan created in test does not exist
# in live. The codes below were created against the test key, so going live
# without replacing them means every subscription attempt fails against a plan
# the live account has never heard of — and it fails at checkout, in front of
# a customer who is trying to pay.
#
# Read from the environment so switching modes is a Railway settings change,
# not a code change. The test codes remain as the fallback, which is the right
# default: a missing variable leaves you in test, never half-live.
TIER_PLAN_CODE: dict[Tier, str] = {
    "free":    "",
    "silver":  os.getenv("PAYSTACK_PLAN_SILVER",  "PLN_ce18lj360asigun"),   # ₦1,500 / month
    "gold":    os.getenv("PAYSTACK_PLAN_GOLD",    "PLN_lpefj9wvszr6vow"),   # ₦3,500 / month
    "diamond": os.getenv("PAYSTACK_PLAN_DIAMOND", "PLN_95ixryigo6pqks6"),   # ₦10,000 / month
}


def is_live_mode() -> bool:
    """True when running against a live Paystack key."""
    return PAYSTACK_SECRET_KEY.startswith("sk_live_")


def plan_config_warnings() -> list[str]:
    """Mismatches between the key's mode and the configured plans.

    Surfaced by /admin/pick-health so a half-configured switch to live is
    visible before a customer finds it at checkout.
    """
    out: list[str] = []
    if not PAYSTACK_SECRET_KEY:
        return ["PAYSTACK_SECRET_KEY is not set — payments are disabled"]
    if is_live_mode():
        for tier in ("silver", "gold", "diamond"):
            if not os.getenv(f"PAYSTACK_PLAN_{tier.upper()}"):
                out.append(
                    f"live key in use but PAYSTACK_PLAN_{tier.upper()} is unset — "
                    f"'{tier}' would use a TEST plan code and checkout will fail"
                )
    return out

TIER_AMOUNT_KOBO: dict[Tier, int] = {
    "free":     0,
    "silver":   150_000,   # ₦1,500
    "gold":     350_000,   # ₦3,500
    "diamond":  1_000_000, # ₦10,000
}

TIER_LABEL: dict[Tier, str] = {
    # "waitlist" is an internal state — an unidentified caller, or a row
    # predating launch. It grants exactly the free allowance, so that is what
    # the reader is told. There was no entry here at all, so the label fell
    # through to tier.title() and a visitor browsing on launch day was shown
    # "Waitlist", as though queuing for something already live.
    "waitlist": "Free",
    "free":     "Free",
    "silver":   "Silver",
    "gold":     "Gold",
    "diamond":  "Diamond",
}


def is_configured() -> bool:
    return bool(PAYSTACK_SECRET_KEY)


def _headers() -> dict[str, str]:
    if not PAYSTACK_SECRET_KEY:
        raise RuntimeError("PAYSTACK_SECRET_KEY env var is not set")
    return {
        "Authorization": f"Bearer {PAYSTACK_SECRET_KEY}",
        "Content-Type":  "application/json",
    }


# ---------------------------------------------------------------------------
# Transaction initialisation
# ---------------------------------------------------------------------------
def initialize_transaction(
    *,
    email: str,
    tier: Tier,
    callback_url: str,
    referred_by: str | None = None,
) -> dict:
    """
    Create a Paystack transaction for the given tier.

    Returns Paystack's response dict, including:
      - authorization_url — send the user here to pay
      - reference         — track this end-to-end (also in the webhook payload)
      - access_code       — used for inline JS if we ever move off hosted checkout
    """
    if tier == "free":
        raise ValueError("Free tier does not require a Paystack transaction.")
    plan_code = TIER_PLAN_CODE[tier]
    if not plan_code:
        raise ValueError(f"No plan_code configured for tier '{tier}'")

    body = {
        "email":       email.strip().lower(),
        "amount":      TIER_AMOUNT_KOBO[tier],
        "currency":    "NGN",
        "plan":        plan_code,
        "callback_url": callback_url,
        "metadata": {
            "tier": tier,
            "referred_by": referred_by,
            "source": "web",
            "initiated_at": int(time.time()),
        },
    }
    r = requests.post(
        f"{PAYSTACK_BASE}/transaction/initialize",
        json=body, headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    if not j.get("status"):
        raise RuntimeError(f"Paystack init failed: {j.get('message', 'unknown error')}")
    return j["data"]


# ---------------------------------------------------------------------------
# Transaction verification (belt + braces alongside the webhook)
# ---------------------------------------------------------------------------
def verify_transaction(reference: str) -> dict:
    """Look up a transaction by reference. Called from the /subscribe/callback
    page as a fallback in case the webhook is late. Idempotent."""
    r = requests.get(
        f"{PAYSTACK_BASE}/transaction/verify/{reference}",
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    if not j.get("status"):
        raise RuntimeError(f"Paystack verify failed: {j.get('message', 'unknown error')}")
    return j["data"]


# ---------------------------------------------------------------------------
# Subscription management (used once KYC clears and live-mode auto-renews)
# ---------------------------------------------------------------------------
def fetch_subscription(subscription_code: str) -> dict:
    """Get a subscription's full details — status, next_payment_date, plan,
    email_token (needed to disable). Called when the user opens their account
    page so we can render the accurate renewal date + cancel button state."""
    r = requests.get(
        f"{PAYSTACK_BASE}/subscription/{subscription_code}",
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    if not j.get("status"):
        raise RuntimeError(f"Paystack fetch_subscription failed: {j.get('message')}")
    return j["data"]


def list_subscriptions(customer_code: str) -> list[dict]:
    """List every subscription for a customer. In practice a user has 0 or 1
    active subscription — we take the newest active one and ignore the rest."""
    r = requests.get(
        f"{PAYSTACK_BASE}/subscription?customer={customer_code}",
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    return j.get("data", []) if j.get("status") else []


def disable_subscription(subscription_code: str, email_token: str) -> dict:
    """Cancel a subscription. Paystack requires both the sub code AND the
    email_token that was emitted at creation. After disable, Paystack fires
    `subscription.disable` and stops billing; the user keeps access until
    `tier_expires_at` since they've already paid for the current period."""
    r = requests.post(
        f"{PAYSTACK_BASE}/subscription/disable",
        json={"code": subscription_code, "token": email_token},
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    if not j.get("status"):
        raise RuntimeError(f"Paystack disable_subscription failed: {j.get('message')}")
    return j["data"]


# ---------------------------------------------------------------------------
# Webhook signature verification
# ---------------------------------------------------------------------------
def verify_webhook_signature(body: bytes, signature: str) -> bool:
    """Paystack signs webhook bodies with HMAC-SHA512(secret_key)."""
    if not PAYSTACK_SECRET_KEY:
        return False
    expected = hmac.new(
        PAYSTACK_SECRET_KEY.encode("utf-8"),
        body,
        hashlib.sha512,
    ).hexdigest()
    return hmac.compare_digest(expected, (signature or "").strip())
