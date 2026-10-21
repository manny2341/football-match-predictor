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
from urllib.parse import urlparse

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

#: Plan codes at LIST price, for subscribers who arrive after the founding cap.
#:
#: A Paystack plan carries its own amount and OVERRIDES whatever `amount` the
#: transaction sends. That is the whole constraint behind founding pricing on
#: the recurring path: the server cannot simply compute ₦3,000 and charge it,
#: because a transaction carrying the ₦1,500 plan bills ₦1,500 whatever we ask
#: for. Raising the price for new subscribers therefore needs a SECOND plan per
#: tier, created in the Paystack dashboard at the list amount.
#:
#: Unset means "not created yet". Nothing falls back to the founding plan when
#: one is missing: that would sell a ₦3,000 subscription for ₦1,500 for ever,
#: silently, and the mistake would only surface in a revenue report months
#: later. subscription_plan_code() raises instead, and checkout refuses.
#:
#: The happy side of the same constraint: an EXISTING subscription keeps
#: billing against the plan it was created on, so a founding member is
#: grandfathered by Paystack itself for as long as they stay subscribed.
TIER_PLAN_CODE_LIST: dict[Tier, str] = {
    "free":    "",
    "silver":  os.getenv("PAYSTACK_PLAN_SILVER_LIST",  ""),   # ₦3,000 / month
    "gold":    os.getenv("PAYSTACK_PLAN_GOLD_LIST",    ""),   # ₦7,000 / month
    "diamond": os.getenv("PAYSTACK_PLAN_DIAMOND_LIST", ""),   # ₦15,000 / month
}


class PlanNotConfigured(RuntimeError):
    """No Paystack plan exists for the price we intend to charge."""


def subscription_plan_code(tier: Tier, amount_naira: int) -> str:
    """The plan code that bills exactly `amount_naira` for `tier`.

    Raises rather than guessing. A wrong plan code here is a mis-priced
    recurring subscription that renews wrongly every month.
    """
    from nigeria.pricing import plan_def
    plan = plan_def(tier)
    if amount_naira == plan["founding_price"]:
        code = TIER_PLAN_CODE.get(tier) or ""
        if not code:
            raise PlanNotConfigured(f"No founding plan code configured for '{tier}'")
        return code
    if amount_naira == plan["list_price"]:
        code = TIER_PLAN_CODE_LIST.get(tier) or ""
        if not code:
            raise PlanNotConfigured(
                f"Founding pricing has closed and no list-price Paystack plan "
                f"exists for '{tier}' (set PAYSTACK_PLAN_{tier.upper()}_LIST). "
                f"Refusing to bill the founding rate for a list-price signup."
            )
        return code
    raise PlanNotConfigured(
        f"₦{amount_naira} matches neither the founding nor the list price for '{tier}'"
    )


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

    # Two tiers must never share a plan code.
    #
    # PAYSTACK_PLAN_DIAMOND was set to Silver's code, so every customer who
    # chose Diamond was subscribed to the ₦1,500 plan. This function returned
    # `[]` throughout: it only checked that the KEY's mode matched the plans'
    # mode, never that a plan code belonged to the tier claiming it. A client
    # found it at checkout before the health endpoint did.
    #
    # Local and free, so it runs even when Paystack is unreachable.
    seen: dict[str, str] = {}
    for tier in ("silver", "gold", "diamond"):
        code = TIER_PLAN_CODE.get(tier) or ""
        if not code:
            continue
        if code in seen:
            out.append(
                f"'{tier}' and '{seen[code]}' share plan code {code} — "
                f"one of them bills at the other's price"
            )
        else:
            seen[code] = tier
    return out


def plan_price_warnings(timeout: float = 8.0) -> list[str]:
    """Ask Paystack what each configured plan actually charges.

    The local checks above catch a code reused across tiers, but not a code
    that is simply wrong — pointing at a real plan belonging to neither tier.
    Only Paystack knows what a plan costs, so this asks it and compares the
    answer to TIER_AMOUNT_KOBO.

    Network-dependent, so it fails OPEN: an unreachable Paystack yields a
    single "could not verify" note rather than a page of alarming warnings.
    Silence here must mean "checked and fine", never "did not check".
    """
    if not PAYSTACK_SECRET_KEY:
        return []

    import json as _json
    import urllib.error
    import urllib.request

    out: list[str] = []
    for tier in ("silver", "gold", "diamond"):
        code = TIER_PLAN_CODE.get(tier) or ""
        if not code:
            continue
        expected = TIER_AMOUNT_KOBO.get(tier, 0)
        req = urllib.request.Request(
            f"https://api.paystack.co/plan/{code}",
            headers={
                "Authorization": f"Bearer {PAYSTACK_SECRET_KEY}",
                # Paystack 403s urllib's default "Python-urllib/3.x" agent.
                # The same request through curl succeeds, which made this look
                # like an auth failure rather than a blocked client.
                "User-Agent": "BankerAI-health/1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = _json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                out.append(f"'{tier}' plan code {code} does not exist on Paystack — "
                           f"checkout for this tier will fail")
            else:
                out.append(f"could not verify '{tier}' plan ({e.code}) — check skipped")
            continue
        except Exception:
            out.append(f"could not reach Paystack to verify '{tier}' — check skipped")
            continue

        data = (body or {}).get("data") or {}
        actual = data.get("amount")
        name = data.get("name") or "?"
        if actual is None:
            out.append(f"'{tier}' plan {code} returned no amount — check skipped")
        elif actual != expected:
            out.append(
                f"'{tier}' is configured to plan '{name}' ({code}) which charges "
                f"₦{actual // 100:,} — the site advertises ₦{expected // 100:,}"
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
    recurring: bool = True,
    amount_naira: int | None = None,
    reference: str | None = None,
) -> dict:
    """
    Create a Paystack transaction for the given tier.

    `recurring` decides WHICH PAYMENT METHODS the customer is offered, which
    is not obvious and cost us the most popular channel in Nigeria:

      recurring=True  → sends `plan`, so Paystack creates a subscription and
                        bills automatically each month. Subscriptions can only
                        be charged to a stored instrument, so Paystack offers
                        CARD ONLY. Nothing in our code restricted the channels
                        — passing `plan` did.
      recurring=False → no `plan`; a one-off charge for the same amount. Every
                        channel enabled on the integration is offered, which in
                        Nigeria means bank transfer and USSD alongside card.
                        Access is time-boxed by tier_expires_at (32 days) and
                        the renewal-reminder cron drives the next payment,
                        exactly as the USDT flow already works.

    `channels` is deliberately NOT set. Leaving it empty offers everything the
    integration has enabled; naming channels explicitly cannot enable one that
    is switched off in the dashboard, and would silently drop any channel
    added there later.

    The amount is safe to send without the plan: plan_price_warnings() checks
    each plan's real price against TIER_AMOUNT_KOBO, so the two cannot drift.

    Returns Paystack's response dict, including:
      - authorization_url — send the user here to pay
      - reference         — track this end-to-end (also in the webhook payload)
      - access_code       — used for inline JS if we ever move off hosted checkout
    """
    if tier == "free":
        raise ValueError("Free tier does not require a Paystack transaction.")

    # The amount is decided by the caller, from the live spot count and the
    # member's locked price — never looked up from a constant here, and never
    # accepted from the browser. TIER_AMOUNT_KOBO remains only as the founding
    # baseline that plan_price_warnings() checks Paystack against.
    from nigeria.pricing import plan_def, to_kobo as _to_kobo
    if amount_naira is None:
        amount_naira = plan_def(tier)["founding_price"]

    body = {
        "email":       email.strip().lower(),
        "amount":      _to_kobo(amount_naira),
        "currency":    "NGN",
        "callback_url": callback_url,
        "metadata": {
            "tier": tier,
            "referred_by": referred_by,
            "source": "web",
            # The webhook reads this. A one-off charge carries no plan object,
            # so the plan code cannot identify the tier — without this the
            # payment would succeed and grant nothing.
            "recurring": recurring,
            # The webhook re-validates against this rather than trusting the
            # charged amount alone.
            "amount_naira": int(amount_naira),
            "initiated_at": int(time.time()),
        },
    }
    if reference:
        body["reference"] = reference
    if recurring:
        # Raises PlanNotConfigured if no plan bills this exact amount, which
        # the endpoint turns into a refusal rather than a cheaper charge.
        body["plan"] = subscription_plan_code(tier, int(amount_naira))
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


def fetch_customer(email_or_code: str) -> dict:
    """Fetch a Paystack customer by email address or customer code."""
    r = requests.get(
        f"{PAYSTACK_BASE}/customer/{email_or_code}",
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    if not j.get("status"):
        raise RuntimeError(f"Paystack fetch_customer failed: {j.get('message')}")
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


def subscription_manage_link(subscription_code: str) -> str:
    """Return Paystack's hosted page for updating a subscription payment method.

    The URL is provider-returned data, so validate it before handing it to a
    browser.  Only HTTPS pages on Paystack's own domain are accepted.
    """
    code = subscription_code.strip()
    if not code:
        raise ValueError("subscription code is required")
    r = requests.get(
        f"{PAYSTACK_BASE}/subscription/{code}/manage/link",
        headers=_headers(), timeout=15,
    )
    r.raise_for_status()
    j = r.json()
    link = str((j.get("data") or {}).get("link") or "").strip()
    parsed = urlparse(link)
    host = (parsed.hostname or "").lower()
    if (
        not j.get("status")
        or parsed.scheme != "https"
        or not (host == "paystack.com" or host.endswith(".paystack.com"))
    ):
        raise RuntimeError("Paystack returned an invalid subscription management link")
    return link


def list_subscriptions(customer_id: str | int) -> list[dict]:
    """List every subscription for a Paystack customer.

    Paystack accepts the numeric customer ID as the documented filter.  Never
    collapse this list to the newest row: older active subscriptions are still
    billable and must be visible to cancellation and replacement logic.
    """
    r = requests.get(
        f"{PAYSTACK_BASE}/subscription?customer={customer_id}",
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
