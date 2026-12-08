"""
Transactional email via Brevo's HTTPS REST API.

We use the REST API (not SMTP) because Railway/Fly/most managed cloud hosts
block outbound SMTP ports (25/465/587) as a spam-prevention policy. HTTPS on
443 is always open, faster, and Brevo's REST endpoint has the same delivery
guarantees as their SMTP relay.

Env vars:
  BREVO_API_KEY      required; starts with "xkeysib-…" (NOT the xsmtpsib SMTP key)
                     Get from https://app.brevo.com → SMTP & API → API Keys tab
  EMAIL_SENDER       default "noreply@bankerai.ng"
  EMAIL_SENDER_NAME  default "BankerAI"

Send failures are logged but never raise — email should never break a
payment or signup flow.
"""
from __future__ import annotations

import os
import threading
import time
from html import escape
from typing import Any

import requests


BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"


def _cfg() -> dict | None:
    key = os.environ.get("BREVO_API_KEY", "").strip()
    if not key:
        return None
    return {
        "key":    key,
        "sender": os.environ.get("EMAIL_SENDER", "noreply@bankerai.ng"),
        "name":   os.environ.get("EMAIL_SENDER_NAME", "BankerAI"),
    }


def is_configured() -> bool:
    return _cfg() is not None


def _send(to_email: str, subject: str, html: str, text: str,
          headers: dict[str, str] | None = None) -> bool:
    """Fire-and-forget send. Returns True on success, False on any failure
    (with a printed reason). Never raises so callers can chain."""
    cfg = _cfg()
    if not cfg:
        print(f"[email] not configured — skipped send to {to_email!r} ({subject!r})")
        return False

    payload = {
        "sender":      {"name": cfg["name"], "email": cfg["sender"]},
        "to":          [{"email": to_email}],
        "subject":     subject,
        "htmlContent": html,
        "textContent": text,
    }
    if headers:
        payload["headers"] = headers
    try:
        r = requests.post(
            BREVO_API_URL,
            json=payload,
            headers={"api-key": cfg["key"], "content-type": "application/json"},
            timeout=15,
        )
        if 200 <= r.status_code < 300:
            return True
        print(f"[email] Brevo API {r.status_code} for {to_email!r}: {r.text[:200]}")
        return False
    except Exception as e:
        print(f"[email] Brevo API send to {to_email!r} failed: {e}")
        return False


# ---------------------------------------------------------------------------
# Daily send budget — sign-in codes come first.
#
# Supabase sends every sign-in code through the same Brevo account (SMTP relay),
# and Brevo's free plan allows 300 emails a day across SMTP and API together.
# On 9 Nov 2026 the last 30 days averaged 8.6 a day (25 at most), so nothing is
# short today. But a weekly recap, a match-ready digest and a picks alert all go
# out in batches, and on a day a creator post brings a few hundred signups a
# batch run could spend the allowance and leave new visitors waiting for a code
# that never arrives. A missing sign-in code loses the visitor; a recap a day
# late loses nothing.
#
# So opt-in batch mail (_send_bulk) stops while fewer than EMAIL_SIGNIN_RESERVE
# sends are left today. The batch jobs record a held send as failed, which the
# delivery log lets a later run of the same job retry; a weekly email held on
# its only run that week is skipped, not sent late. Account mail (welcome, receipts,
# renewal and payment notices) is never held back. If Brevo's account endpoint
# cannot be read, or the plan has no daily limit, batches proceed: the guard
# must never be the reason email stops.
# ---------------------------------------------------------------------------
BREVO_ACCOUNT_URL = "https://api.brevo.com/v3/account"
_BUDGET_TTL_SECONDS = 300
_budget_cache: tuple[float, int | None] | None = None
_budget_lock = threading.Lock()


def _signin_reserve() -> int:
    try:
        return max(0, int(os.environ.get("EMAIL_SIGNIN_RESERVE", "100")))
    except ValueError:
        return 100


def daily_sends_left() -> int | None:
    """Sends left on Brevo's daily limit, or None if unknown or unlimited.

    Cached for five minutes so a batch of a few hundred sends costs one
    account read, not one per email.
    """
    global _budget_cache
    cfg = _cfg()
    if not cfg:
        return None
    with _budget_lock:
        hit = _budget_cache
        if hit is not None and time.monotonic() - hit[0] < _BUDGET_TTL_SECONDS:
            return hit[1]
        left: int | None = None
        try:
            r = requests.get(
                BREVO_ACCOUNT_URL,
                headers={"api-key": cfg["key"], "accept": "application/json"},
                timeout=10,
            )
            if r.ok:
                for plan in r.json().get("plan") or []:
                    if plan.get("creditsType") == "sendLimit":
                        left = int(plan.get("credits"))
                        break
            else:
                print(f"[email] Brevo account read {r.status_code}; batch mail not limited")
        except Exception as e:
            print(f"[email] Brevo account read failed ({type(e).__name__}); batch mail not limited")
        _budget_cache = (time.monotonic(), left)
        return left


def _note_bulk_send() -> None:
    """Count a batch send against the cached figure until the next read."""
    global _budget_cache
    with _budget_lock:
        if _budget_cache is not None and _budget_cache[1] is not None:
            _budget_cache = (_budget_cache[0], _budget_cache[1] - 1)


def _send_bulk(to_email: str, subject: str, html: str, text: str) -> bool:
    """_send for opt-in batch mail: held back while the sign-in reserve is low."""
    left = daily_sends_left()
    if left is not None and left <= _signin_reserve():
        print(f"[email] {left} sends left today; holding batch mail for sign-in codes")
        return False
    ok = _send(to_email, subject, html, text)
    if ok:
        _note_bulk_send()
    return ok


# ---------------------------------------------------------------------------
# Templates — keep short, mobile-first, Naija-friendly.
# ---------------------------------------------------------------------------
BRAND_TAG = "BankerAI · AI football tips for Nigeria"
SITE_URL = os.environ.get("SITE_URL", "https://bankerai.ng").rstrip("/")


def _shell(inner_html: str) -> str:
    """Minimal HTML shell shared by every template. Inline CSS only —
    every Nigerian ISP + Gmail app renders inline reliably."""
    return f"""<!doctype html>
<html><body style="margin:0;padding:0;background:#0b1310;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;color:#e8f0ee;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1310;padding:32px 12px;">
<tr><td align="center">
  <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#0f1a17;border:1px solid #1e2b26;border-radius:12px;padding:32px;max-width:480px;">
    <tr><td>
      <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;margin-bottom:24px;">
        <span style="color:#22c55e;">Banker</span><span style="color:#e8f0ee;">AI</span>
      </div>
      {inner_html}
      <div style="margin-top:32px;padding-top:16px;border-top:1px solid #1e2b26;color:#7a8e88;font-size:12px;line-height:1.6;">
        {BRAND_TAG}<br>
        Not financial advice · 18+ · Play responsibly.<br>
        <a href="{SITE_URL}" style="color:#7a8e88;text-decoration:underline;">{SITE_URL.replace('https://','')}</a>
      </div>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>"""


def send_welcome(*, to_email: str, name: str = "", referral_code: str | None = None) -> bool:
    """The first email a new account gets, whichever way it was created.

    The free allowances come from nigeria.config.TIERS, and no price is
    written here: the plan prices change with the founding offer, so the
    email links to /pricing rather than quoting a figure that can drift.
    It used to say "you're on the waitlist" months after launch, and its
    HTML and text halves disagreed about the free allowance (5 vs 1).
    """
    from nigeria.config import (
        COMMUNITY_LINK, REFERRAL_REWARD_DAYS, REFERRAL_REWARD_TIER, TIERS,
    )

    free = TIERS["Free"]
    picks = int(free["picks_per_day"])
    checks = int(free["predicts_per_day"])
    greet = f", {escape(name)}" if name else ""
    subject = "Welcome to BankerAI: your free account is ready"
    ref_line_html = ""
    ref_line_text = ""
    if referral_code:
        link = f"{SITE_URL}/?ref={referral_code}"
        ref_line_html = (
            f'<p style="margin:16px 0 0;color:#c8d5d0;">Your referral code: '
            f'<b style="color:#22c55e;font-family:ui-monospace,monospace;">{escape(referral_code)}</b>. '
            f'Each friend who joins with this link and checks a match earns you '
            f'{REFERRAL_REWARD_DAYS} days of {REFERRAL_REWARD_TIER.capitalize()}.<br>'
            f'<a href="{escape(link, quote=True)}" style="color:#22c55e;">{escape(link)}</a></p>'
        )
        ref_line_text = (
            f"\nYour referral code: {referral_code}\n"
            f"Each friend who joins with this link and checks a match earns you "
            f"{REFERRAL_REWARD_DAYS} days of {REFERRAL_REWARD_TIER.capitalize()}.\n"
            f"{link}\n"
        )
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Welcome{greet}.</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Your free account is ready. Every day you get:
</p>
<ul style="margin:0 0 12px;padding-left:18px;color:#c8d5d0;line-height:1.6;">
  <li><b style="color:#22c55e;">{picks} top picks</b>, published before kickoff</li>
  <li><b style="color:#22c55e;">{checks} Match Predictor checks</b> on any fixture we cover</li>
  <li>The full public Track Record, wins and losses alike</li>
</ul>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Three things to try first:
  <a href="{SITE_URL}/picks" style="color:#22c55e;">today's picks</a>,
  <a href="{SITE_URL}/predict" style="color:#22c55e;">check a match you're watching</a>, and
  <a href="{SITE_URL}/track-record" style="color:#22c55e;">the record behind them</a>.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Free picks and yesterday's results are also posted daily in our
  <a href="{COMMUNITY_LINK}" style="color:#22c55e;">WhatsApp Community</a>.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Paid plans add more picks, every market, the accumulator builder and the AI Coach.
  <a href="{SITE_URL}/pricing" style="color:#22c55e;">See plans and prices</a>.
</p>
{ref_line_html}
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/picks" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Open today's picks →
  </a>
</p>
"""
    text = (
        f"Welcome to BankerAI{f', {name}' if name else ''}.\n\n"
        f"Your free account is ready. Every day you get:\n"
        f"- {picks} top picks, published before kickoff\n"
        f"- {checks} Match Predictor checks on any fixture we cover\n"
        f"- The full public Track Record, wins and losses alike\n\n"
        f"Today's picks: {SITE_URL}/picks\n"
        f"Check a match: {SITE_URL}/predict\n"
        f"The record: {SITE_URL}/track-record\n\n"
        f"Free picks and results daily in our WhatsApp Community: {COMMUNITY_LINK}\n\n"
        f"Paid plans add more picks, every market, the accumulator builder and the AI Coach: "
        f"{SITE_URL}/pricing\n"
        f"{ref_line_text}\n"
        f"— BankerAI · Not financial advice · 18+"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_referral_reward(*, to_email: str, result: dict) -> bool:
    """Tell an inviter their friend qualified and what it earned them.

    Account mail, never held for the sign-in reserve: it reports a change to
    the member's own plan. The friend is not named: the inviter shared a link,
    and which inbox it reached is the friend's business.
    """
    kind = str(result.get("kind") or "")
    days = int(result.get("days") or 0)
    tier = str(result.get("tier") or "").capitalize()
    until_raw = str(result.get("until") or "")
    try:
        from datetime import datetime
        until = datetime.fromisoformat(until_raw).strftime("%-d %B %Y")
    except ValueError:
        until = ""
    if kind.startswith("extended_"):
        headline = f"{days} more days of {tier}"
        body = f"Your {tier} plan now runs until <b>{escape(until)}</b>."
        body_text = f"Your {tier} plan now runs until {until}."
    elif days:
        headline = f"{days} days of {tier}, on us"
        body = (f"Your account is on <b>{escape(tier)}</b> until <b>{escape(until)}</b>: more picks, "
                "every market in the Match Predictor, the accumulator builder and the AI Coach.")
        body_text = (f"Your account is on {tier} until {until}: more picks, every market in the "
                     "Match Predictor, the accumulator builder and the AI Coach.")
    else:
        return False
    subject = f"A friend you invited joined BankerAI: {headline}"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">{escape(headline)}</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Someone you invited created an account and checked their first match.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">{body}</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Every friend who joins and checks a match earns you more. Your link is on
  <a href="{SITE_URL}/account" style="color:#22c55e;">your account page</a>.
</p>
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/picks" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Open today's picks →
  </a>
</p>
"""
    text = (
        f"{headline}\n\n"
        "Someone you invited created an account and checked their first match.\n"
        f"{body_text}\n\n"
        f"Every friend who joins and checks a match earns you more. Your link: {SITE_URL}/account\n\n"
        "— BankerAI · Not financial advice · 18+"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_payment_confirmed(*, to_email: str, tier: str, method: str,
                           amount_display: str, expires_at: str,
                           method_label: str | None = None,
                           auto_renews: bool = True) -> bool:
    """Confirm a payment. `method_label` names how they actually paid.

    This used to derive the label from a single hardcoded chain name — a
    constant pretending to be a lookup. After collection moved to BEP-20
    and Polygon it told customers they had paid on a network we no longer
    collect on, in the one message they keep as their receipt.
    Callers pass the real network; the old constant is gone rather than
    defaulted to, so a caller that forgets says "Crypto" instead of
    something specific and wrong.

    `auto_renews` is False for a one-off Naira payment (transfer, USSD, card
    paid once, or a Week Pass). Every Naira receipt used to say "Paystack
    will auto-renew your subscription monthly", including to customers who
    had paid once and would never be charged again.
    """
    tier_label = tier.capitalize()
    subject = f"You're now {tier_label} tier · BankerAI"
    if not method_label:
        method_label = "Crypto" if method.lower() == "crypto" else "Paystack"
    if method.lower() == "crypto":
        renewal_html = "USDT payments are one-off. We'll email you 7 days before your tier expires so you can top up."
        renewal_text = "USDT payments are one-off. We will email 7 days before expiry."
    elif auto_renews:
        renewal_html = "Paystack will auto-renew your subscription monthly. Cancel any time from your account page."
        renewal_text = "Paystack auto-renews monthly. Cancel any time."
    else:
        renewal_html = "This was a one-off payment, so nothing renews and nothing more will be charged. We'll email you before your access ends."
        renewal_text = "This was a one-off payment. Nothing renews. We will email you before your access ends."
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Payment confirmed ✅</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  You're now on the <b style="color:#22c55e;">{tier_label}</b> tier. Access is active immediately.
</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:16px 0;border-collapse:collapse;">
  <tr><td style="padding:6px 0;color:#7a8e88;font-size:13px;">Amount</td><td style="padding:6px 0;color:#e8f0ee;text-align:right;font-weight:600;">{amount_display}</td></tr>
  <tr><td style="padding:6px 0;color:#7a8e88;font-size:13px;">Paid via</td><td style="padding:6px 0;color:#e8f0ee;text-align:right;">{method_label}</td></tr>
  <tr><td style="padding:6px 0;color:#7a8e88;font-size:13px;">Renews / expires</td><td style="padding:6px 0;color:#e8f0ee;text-align:right;">{expires_at[:10]}</td></tr>
</table>
<p style="margin:12px 0;color:#c8d5d0;font-size:14px;line-height:1.5;">
  {renewal_html}
</p>
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/picks" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Open your picks →
  </a>
</p>
"""
    text = (
        f"Payment confirmed. You're now on the {tier_label} tier.\n\n"
        f"Amount:  {amount_display}\n"
        f"Paid via: {method_label}\n"
        f"Expires:  {expires_at[:10]}\n\n"
        f"{renewal_text}\n\n"
        f"Open your picks: {SITE_URL}/picks\n\n"
        f"— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_renewal_reminder(*, to_email: str, tier: str, days_remaining: int,
                          expires_at: str, paid_with: str,
                          week_pass: bool = False) -> bool:
    """A week's notice for a customer nothing will charge automatically.

    ``paid_with`` is "usdt" or "naira". This email used to say "your USDT
    payment" to everyone, including Naira customers who paid once by card or
    bank transfer, and read as someone else's email.
    """
    tier_label = tier.capitalize()
    day = escape(expires_at[:10])
    renew_url = f"{SITE_URL}/subscribe/{tier}"
    days = f"{days_remaining} day{'s' if days_remaining != 1 else ''}"
    subject = f"Your {tier_label} access ends in {days}"
    if week_pass:
        # Their renew button opens the Week Pass again, not the monthly
        # checkout they did not choose. Monthly is offered beside it.
        renew_url = f"{SITE_URL}/subscribe/{tier}?plan=week"
        how = ("You bought a Week Pass, which does not renew by itself. Another week "
               "is one payment by card, bank transfer or USSD, and it starts when "
               "this one ends.")
        how_text = how
        month_url = f"{SITE_URL}/subscribe/{tier}"
        alt = (f'<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;">Using it every week? '
               f'<a href="{month_url}" style="color:#22c55e;">A month of {escape(tier_label)} costs less than four Week Passes</a>.</p>')
        alt_text = f"Using it every week? A month costs less than four Week Passes: {month_url}"
    elif paid_with == "usdt":
        how = ("You paid with USDT, which does not renew by itself. Renew now and "
               "the new month starts when this one ends, so you keep the days left.")
        how_text = how
        alt = (f'<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;">Prefer not to remember each month? '
               f'<a href="{renew_url}" style="color:#22c55e;">Pay in Naira with monthly auto-renewal</a>.</p>')
        alt_text = f"Prefer automatic renewal? Pay in Naira monthly: {renew_url}"
    else:
        how = ("You paid once, so it does not renew by itself. Paying once again takes about "
               "a minute by card, bank transfer or USSD, and the new month starts when this one "
               "ends, so renewing early keeps the days you have left.")
        how_text = how
        alt = ('<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;">Want it to renew on its own? '
               'Choose the monthly card option at checkout. It starts on the day you subscribe, '
               'and you can cancel any time from your account page.</p>')
        alt_text = ("Want it to renew on its own? Choose the monthly card option at checkout. "
                    "It starts on the day you subscribe. Cancel any time from your account page.")
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Your {escape(tier_label)} access ends on {day}</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  That is {escape(days)} from now. {escape(how)}
</p>
<p style="margin:20px 0 0;">
  <a href="{renew_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Renew {escape(tier_label)} →
  </a>
</p>
{alt}
"""
    text = (
        f"Your {tier_label} access ends on {expires_at[:10]}, {days} from now.\n\n"
        f"{how_text}\n\nRenew: {renew_url}\n\n{alt_text}\n\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_renewal_heads_up(*, to_email: str, tier: str, charge_on: str,
                          amount_naira: int | None) -> bool:
    """Three days before Paystack charges a card subscription.

    Failed card renewals, not cancellations, were where paying customers were
    being lost, and a failed charge is not retried that cycle. Telling them
    when, how much, and what to check is the cheapest prevention.
    """
    tier_label = tier.capitalize()
    account_url = f"{SITE_URL}/account"
    amount = f"₦{amount_naira:,}" if amount_naira else "your monthly amount"
    subject = f"Your {tier_label} renews on {charge_on[:10]}"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Your {escape(tier_label)} renews in 3 days</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Paystack will charge <b style="color:#e8f0ee;">{escape(amount)}</b> to your saved card on
  <b style="color:#e8f0ee;">{escape(charge_on[:10])}</b>.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Please make sure the card has enough funds that day. If the charge fails, Paystack does not try
  again until next month, and your access ends when the current period does.
</p>
<p style="margin:20px 0 0;">
  <a href="{account_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Check my card →
  </a>
</p>
<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;">
  Don't want to renew? You can cancel from your account page before {escape(charge_on[:10])} and keep access until the end of the period.
</p>
"""
    text = (
        f"Your {tier_label} renews on {charge_on[:10]}. Paystack will charge {amount} to your saved card.\n\n"
        "Please make sure the card has enough funds that day. A failed charge is not retried until next month.\n\n"
        f"Check your card: {account_url}\n\n"
        f"Don't want to renew? Cancel from your account page before {charge_on[:10]}.\n\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_access_ended(*, to_email: str, tier: str, ended_on: str) -> bool:
    """The day a paid period ends without a renewal. A notice about the
    customer's own account: what changed and how to get it back."""
    tier_label = tier.capitalize()
    renew_url = f"{SITE_URL}/subscribe/{tier}"
    subject = f"Your {tier_label} access has ended"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Your {escape(tier_label)} access has ended</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Your paid period finished on <b style="color:#e8f0ee;">{escape(ended_on[:10])}</b>, so your account is on the Free plan now.
  Your saved picks, Bet Tracker and settings are all still there.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  If you meant to keep {escape(tier_label)}, you can renew in about a minute and pick up where you left off.
</p>
<p style="margin:20px 0 0;">
  <a href="{renew_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Renew {escape(tier_label)} →
  </a>
</p>
"""
    text = (
        f"Your {tier_label} paid period finished on {ended_on[:10]}, so your account is on the Free plan now. "
        "Your saved picks, Bet Tracker and settings are all still there.\n\n"
        f"Renew {tier_label}: {renew_url}\n\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_inactivity_warning(*, to_email: str, delete_on: str) -> bool:
    """Data-retention schedule: an unpaid account unused for 24 months is told,
    30 days ahead, that it will be deleted unless the reader signs in.
    A notice about the customer's own account, required before deletion."""
    login_url = f"{SITE_URL}/login"
    subject = "Your BankerAI account will be deleted unless you sign in"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">We'll delete your unused account on {escape(delete_on)}</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  You haven't used your free BankerAI account for two years. We don't keep personal data longer
  than we need it, so we'll delete the account and the data in it on
  <b style="color:#e8f0ee;">{escape(delete_on)}</b>.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Want to keep it? Just sign in once before then and nothing will be deleted.
  If you don't need it any more, you don't have to do anything.
</p>
<p style="margin:20px 0 0;">
  <a href="{login_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Sign in to keep my account →
  </a>
</p>
"""
    text = (
        "You haven't used your free BankerAI account for two years. We don't keep personal data "
        f"longer than we need it, so we'll delete the account and its data on {delete_on}.\n\n"
        f"To keep it, sign in once before then: {login_url}\n"
        "If you don't need it any more, you don't have to do anything.\n\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_finish_signup_reminder(*, to_email: str, started_on: str) -> bool:
    """One reminder, a day after someone asked for a sign-in code and never
    entered it (nigeria/finish_signup.py). It is about the step they started,
    so it carries no picks, prices or results, and it says it is the only one.
    Batch mail: held while the sign-in reserve is low, like the other jobs."""
    login_url = f"{SITE_URL}/login"
    subject = "Finish signing up to BankerAI"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">You didn't finish signing up</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  On {escape(started_on)} you started creating a BankerAI account with this email address,
  but the code or link we sent was never used, so the account isn't ready yet.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  It has expired now. Open the sign-in page, enter this email address, and type the
  6-digit code we send you. It takes under a minute.
</p>
<p style="margin:20px 0 0;">
  <a href="{login_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Get a new code →
  </a>
</p>
<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;line-height:1.5;">
  If this wasn't you, ignore this email: no account is created until the code is entered.
  This is the only reminder we'll send.
</p>
"""
    text = (
        f"On {started_on} you started creating a BankerAI account with this email address, "
        "but the code or link we sent was never used, so the account isn't ready yet.\n\n"
        "It has expired now. Open the sign-in page, enter this email address, and type the "
        f"6-digit code we send you: {login_url}\n\n"
        "If this wasn't you, ignore this email: no account is created until the code is "
        "entered. This is the only reminder we'll send.\n\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


SUPPORT_WHATSAPP = os.environ.get("SUPPORT_WHATSAPP", "2348123112505").strip()

WINBACK_REASONS = (
    ("I wasn't winning enough", "I didn't renew BankerAI because I wasn't winning enough."),
    ("It was confusing to use", "I didn't renew BankerAI because it was confusing to use."),
    ("It costs too much", "I didn't renew BankerAI because it costs too much."),
    ("I didn't use it enough", "I didn't renew BankerAI because I didn't use it enough."),
)


def send_winback(*, to_email: str, tier: str) -> bool:
    """Sent once, three days after a lapse, to customers who did not cancel
    on purpose. Asks why, rather than selling: the reason is what we lack.

    No results are quoted here. The Track Record link lets the reader check
    the record themselves, which is the only performance statement we make.
    """
    from urllib.parse import quote

    tier_label = tier.capitalize()
    renew_url = f"{SITE_URL}/subscribe/{tier}"
    record_url = f"{SITE_URL}/track-record"
    subject = "Can you tell us why you didn't renew?"
    links_html = "".join(
        f'<li style="margin:8px 0;"><a href="https://wa.me/{SUPPORT_WHATSAPP}?text={quote(message)}" '
        f'style="color:#22c55e;font-weight:600;">{escape(label)}</a></li>'
        for label, message in WINBACK_REASONS
    )
    links_text = "\n".join(
        f"- {label}: https://wa.me/{SUPPORT_WHATSAPP}?text={quote(message)}"
        for label, message in WINBACK_REASONS
    )
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">What would bring you back?</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Your {escape(tier_label)} access ended a few days ago. If something didn't work for you, we'd like to know.
  Tap the closest reason: it opens WhatsApp with the message written, and a person reads every one.
</p>
<ul style="margin:0 0 16px;padding-left:18px;color:#c8d5d0;">{links_html}</ul>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Every pick is still published before kickoff, wins and losses alike, on the
  <a href="{record_url}" style="color:#22c55e;">public Track Record</a>.
</p>
<p style="margin:20px 0 0;">
  <a href="{renew_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Renew {escape(tier_label)} →
  </a>
</p>
<p style="margin:20px 0 0;color:#7a8e88;font-size:12px;line-height:1.6;">
  This is the only email we send about it. You won't get another.
</p>
"""
    text = (
        f"Your {tier_label} access ended a few days ago. If something didn't work for you, we'd like to know. "
        "Tap the closest reason; it opens WhatsApp with the message written:\n\n"
        f"{links_text}\n\n"
        f"Every pick is still published before kickoff, wins and losses alike: {record_url}\n\n"
        f"Renew {tier_label}: {renew_url}\n\n"
        "This is the only email we send about it.\n\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_subscription_payment_failed(*, to_email: str, tier: str,
                                     access_until: str | None) -> bool:
    """Tell a recurring subscriber how to recover after one failed charge.

    Paystack does not retry the failed invoice during the same billing cycle.
    The account page generates the provider-hosted card-update link only after
    the signed-in owner asks for it, so no reusable management URL is emailed.
    """
    tier_label = tier.capitalize()
    date_label = access_until[:10] if access_until else "the date shown in your account"
    subject = f"Action needed: your {tier_label} renewal did not go through"
    account_url = f"{SITE_URL}/account"
    once_url = f"{SITE_URL}/subscribe/{tier}?pay=paystack"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Payment did not go through</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Paystack could not complete the monthly payment for your
  <b style="color:#22c55e;">{escape(tier_label)}</b> subscription.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Your existing paid access remains available until <b style="color:#e8f0ee;">{escape(date_label)}</b>.
  We will not make extra charge attempts during this billing cycle.
</p>
<p style="margin:20px 0 0;">
  <a href="{account_url}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Update my card →
  </a>
</p>
<p style="margin:16px 0 0;color:#c8d5d0;line-height:1.5;">
  Card keeps declining? Pay for this month by <b style="color:#e8f0ee;">bank transfer or USSD</b> instead.
  We'll switch off the old card renewal once it's paid, so you're never charged twice.
</p>
<p style="margin:12px 0 0;">
  <a href="{once_url}" style="display:inline-block;border:1px solid #22c55e;color:#22c55e;text-decoration:none;font-weight:600;padding:11px 18px;border-radius:8px;">
    Pay by transfer or USSD →
  </a>
</p>
"""
    text = (
        f"Your {tier_label} renewal did not go through.\n\n"
        f"Your existing paid access remains available until {date_label}. "
        "We will not make extra charge attempts during this billing cycle.\n\n"
        f"Update your card: {account_url}\n\n"
        "Card keeps declining? Pay for this month by bank transfer or USSD instead. "
        "We'll switch off the old card renewal once it's paid, so you're never charged twice:\n"
        f"{once_url}\n\n"
        "— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def _email_preferences_footer() -> tuple[str, str]:
    url = f"{SITE_URL}/notifications"
    return (
        '<p style="margin:24px 0 0;color:#7a8e88;font-size:12px;line-height:1.6;">'
        'You chose these BankerAI emails. '
        f'<a href="{url}" style="color:#7a8e88;text-decoration:underline;">'
        'Change or turn them off</a>.</p>',
        f"\nYou chose these BankerAI emails. Change or turn them off: {url}\n",
    )


def send_notification_confirmation(
    *, to_email: str, weekly_recap_enabled: bool, match_ready_enabled: bool,
    picks_alert_enabled: bool = False,
    weekly_review_enabled: bool = False,
) -> bool:
    """Confirm that optional email choices are active.

    This is deliberately separate from the scheduled messages: saving a
    preference should give the customer immediate, observable evidence that
    the email channel works.
    """
    enabled: list[str] = []
    if weekly_recap_enabled:
        enabled.append("Weekly settled-record recap")
    if match_ready_enabled:
        enabled.append("Favourite match ready")
    if picks_alert_enabled:
        enabled.append("Early pick alert — about 06:30 Lagos time each day")
    if weekly_review_enabled:
        enabled.append("Weekly review — your saved picks and logged bets, every Monday")
    if not enabled:
        return False
    manage_html, manage_text = _email_preferences_footer()
    items_html = "".join(
        f'<li style="margin:6px 0;color:#c8d5d0;">{escape(label)}</li>'
        for label in enabled
    )
    items_text = "\n".join(f"- {label}" for label in enabled)
    subject = "Your BankerAI email notifications are on"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Notifications enabled</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  BankerAI will now send the email choices below when their content is ready.
</p>
<ul style="margin:0 0 12px;padding-left:20px;">{items_html}</ul>
<p style="margin:0;color:#c8d5d0;font-size:14px;line-height:1.5;">
  Match alerts use accountable fixtures from your saved teams. If no team is saved,
  BankerAI uses your saved competitions.
  Weekly recaps contain only settled picks from the public record.
</p>
{manage_html}
"""
    text = (
        "Your BankerAI email notifications are on\n\n"
        f"{items_text}\n\n"
        "Match alerts use accountable fixtures from your saved teams, or your saved "
        "competitions when no team is saved. "
        "Weekly recaps use only settled picks from the public record.\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_weekly_recap(*, to_email: str, settled: int, wins: int, losses: int) -> bool:
    """Send only reconstructible settled-ledger counts; never inferred ROI."""
    if settled <= 0 or wins < 0 or losses < 0 or wins + losses != settled:
        return False
    subject = f"BankerAI weekly record: {settled} settled picks"
    manage_html, manage_text = _email_preferences_footer()
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">The last seven days, settled plainly</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  The published ledger contains <b style="color:#e8f0ee;">{settled} settled picks</b>:
  <b style="color:#22c55e;">{wins} wins</b> and <b style="color:#e8f0ee;">{losses} losses</b>.
  Only graded picks count in these figures.
</p>
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/track-record" style="display:inline-block;background:#22c55e;color:#07110d;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Check every result →
  </a>
</p>
{manage_html}
"""
    text = (
        f"BankerAI weekly record\n\n{settled} settled picks: "
        f"{wins} wins and {losses} losses. Only graded picks count.\n\n"
        f"Check every result: {SITE_URL}/track-record\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


def send_match_ready_digest(*, to_email: str, fixtures: list[dict[str, Any]]) -> bool:
    """Send one email containing every newly ready favourite-team fixture."""
    if not fixtures:
        return False
    rows_html: list[str] = []
    rows_text: list[str] = []
    for fixture in fixtures:
        league = str(fixture.get("league") or "")
        home = str(fixture.get("home") or "")
        away = str(fixture.get("away") or "")
        match_date = str(fixture.get("match_date") or "")
        prediction_path = str(fixture.get("prediction_path") or "")
        if not league or not home or not away or not match_date:
            return False
        path = prediction_path if prediction_path.startswith("/predict?") else "/predict"
        url = f"{SITE_URL}{path}"
        kickoff = escape(match_date[:16].replace("T", " "))
        rows_html.append(
            '<li style="margin:0 0 14px;color:#c8d5d0;line-height:1.5;">'
            f'<b style="color:#e8f0ee;">{escape(home)} v {escape(away)}</b><br>'
            f'{escape(league)} · {kickoff} UTC<br>'
            f'<a href="{escape(url, quote=True)}" style="color:#22c55e;font-weight:600;">'
            'Analyse this match →</a></li>'
        )
        rows_text.append(
            f"{home} v {away}\n{league} · {match_date[:16].replace('T', ' ')} UTC\n"
            f"Analyse: {url}"
        )
    manage_html, manage_text = _email_preferences_footer()
    subject = (
        f"{fixtures[0]['home']} v {fixtures[0]['away']} is ready to analyse"
        if len(fixtures) == 1
        else f"{len(fixtures)} favourite matches are ready to analyse"
    )
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Your favourite matches are ready</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Open Match Predictor to see the probabilities, fair odds and risks before kickoff.
  These are analysis reminders, not guaranteed outcomes.
</p>
<ul style="margin:16px 0 0;padding-left:20px;">{''.join(rows_html)}</ul>
{manage_html}
"""
    text = (
        "Your favourite matches are ready\n\n"
        + "\n\n".join(rows_text)
        + "\n\nOpen Match Predictor for probabilities, fair odds and risks. "
        "These are not guaranteed outcomes.\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


def send_picks_alert(
    *, to_email: str, picks: list[dict[str, Any]], tier_label: str,
    tier_limit: int,
) -> bool:
    """Gold+ early pick alert: the top of the member's own /picks list.

    Every row passed in is a committed picks_history row that has not kicked
    off, so the email shows nothing the ledger will not grade. It carries no
    hit rate, streak or ROI: the Track Record link is the only performance
    claim, because a number frozen into an inbox outlives the day it was true.
    """
    if not picks:
        return False
    rows_html: list[str] = []
    rows_text: list[str] = []
    for pick in picks:
        home = str(pick.get("home") or "")
        away = str(pick.get("away") or "")
        selection = str(pick.get("selection") or "")
        if not home or not away or not selection:
            return False
        league = str(pick.get("league_name") or pick.get("league") or "")
        kickoff = str(pick.get("kickoff") or "")
        chance = pick.get("chance_pct")
        chance_txt = f"{int(chance)}% estimated chance" if isinstance(chance, (int, float)) else ""
        meta = " · ".join(part for part in (league, kickoff) if part)
        rows_html.append(
            '<li style="margin:0 0 14px;color:#c8d5d0;line-height:1.5;">'
            f'<b style="color:#e8f0ee;">{escape(home)} v {escape(away)}</b><br>'
            f'<span style="color:#22c55e;font-weight:600;">{escape(selection)}</span>'
            + (f' · {escape(chance_txt)}' if chance_txt else "")
            + (f'<br><span style="color:#7a8e88;">{escape(meta)}</span>' if meta else "")
            + "</li>"
        )
        rows_text.append(
            f"{home} v {away}\n{selection}"
            + (f" · {chance_txt}" if chance_txt else "")
            + (f"\n{meta}" if meta else "")
        )
    picks_url = f"{SITE_URL}/picks"
    record_url = f"{SITE_URL}/track-record"
    manage_html, manage_text = _email_preferences_footer()
    subject = f"Your {tier_label} picks are in: {picks[0]['home']} v {picks[0]['away']} and more"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Today's picks are published</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  The first {len(picks)} on your {escape(tier_label)} list. Every one is on the record before kickoff
  and will be graded win or loss.
</p>
<ul style="margin:16px 0 0;padding-left:20px;">{''.join(rows_html)}</ul>
<p style="margin:16px 0 0;">
  <a href="{escape(picks_url, quote=True)}" style="display:inline-block;background:#00A19B;color:#08090C;font-weight:700;padding:12px 18px;border-radius:8px;text-decoration:none;">See all {int(tier_limit)} picks →</a>
</p>
<p style="margin:16px 0 0;color:#7a8e88;font-size:13px;line-height:1.5;">
  Estimated chances are the model's, not guaranteed outcomes. Every result is on the
  <a href="{escape(record_url, quote=True)}" style="color:#7a8e88;text-decoration:underline;">Track Record</a>.
</p>
{manage_html}
"""
    text = (
        "Today's picks are published\n\n"
        f"The first {len(picks)} on your {tier_label} list:\n\n"
        + "\n\n".join(rows_text)
        + f"\n\nSee all {int(tier_limit)} picks: {picks_url}\n"
        "Estimated chances are the model's, not guaranteed outcomes. "
        f"Every result is on the Track Record: {record_url}\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


def _naira(amount: float, *, signed: bool = False) -> str:
    sign = ("+" if amount > 0 else "−" if amount < 0 else "") if signed else ""
    return f"{sign}₦{abs(round(amount)):,}"


def send_weekly_review(*, to_email: str, review: dict[str, Any]) -> bool:
    """Silver+ Monday review of the member's own saved picks and logged bets.

    Both sections are the member's own selections, so the copy says so and
    the email carries no site-wide hit rate; the Track Record link is where
    BankerAI's own record lives.
    """
    saved = review.get("saved") or []
    bets = review.get("bets") or []
    if not saved and not bets:
        return False
    week = str(review.get("week_label") or "last week")
    blocks_html: list[str] = []
    blocks_text: list[str] = []

    if saved:
        items = "".join(
            '<li style="margin:0 0 10px;color:#c8d5d0;line-height:1.5;">'
            f'<b style="color:#e8f0ee;">{escape(str(r["home"]))} v {escape(str(r["away"]))}</b>'
            + (f' · {escape(r["score"])}' if r.get("score") else "")
            + f'<br>{escape(r["selection"])} · '
            + ('<b style="color:#22c55e;">Won</b>' if r["won"] else '<b style="color:#f87171;">Lost</b>')
            + "</li>"
            for r in saved
        )
        more = review["saved_total"] - len(saved)
        blocks_html.append(
            '<h2 style="font-size:16px;margin:20px 0 6px;color:#e8f0ee;">Picks you saved</h2>'
            f'<p style="margin:0 0 10px;color:#c8d5d0;">{review["saved_total"]} settled: '
            f'{review["saved_won"]} won, {review["saved_lost"]} lost.</p>'
            f'<ul style="margin:0;padding-left:20px;">{items}</ul>'
            + (f'<p style="margin:0;color:#7a8e88;font-size:13px;">and {more} more on your saved picks page.</p>' if more > 0 else "")
        )
        blocks_text.append(
            f"PICKS YOU SAVED\n{review['saved_total']} settled: {review['saved_won']} won, {review['saved_lost']} lost.\n"
            + "\n".join(
                f"- {r['home']} v {r['away']}{' · ' + r['score'] if r.get('score') else ''}: "
                f"{r['selection']} · {'Won' if r['won'] else 'Lost'}"
                for r in saved
            )
        )

    if bets:
        status_word = {"win": "Won", "loss": "Lost", "push": "Void"}
        items = "".join(
            '<li style="margin:0 0 10px;color:#c8d5d0;line-height:1.5;">'
            + (f'<b style="color:#e8f0ee;">{escape(b["label"])}</b><br>' if b.get("label") else "")
            + f'{escape(b["selection"])} @ {b["odds"]:.2f} · {_naira(b["stake"])} · '
            + escape(status_word.get(b["status"], b["status"]))
            + "</li>"
            for b in bets
        )
        summary = (
            f'{review["bets_total"]} settled: {review["bets_won"]} won, {review["bets_lost"]} lost'
            + (f', {review["bets_push"]} void' if review.get("bets_push") else "")
            + f'. Staked {_naira(review["staked"])}, returned {_naira(review["returned"])}, '
            f'net {_naira(review["net"], signed=True)}.'
        )
        blocks_html.append(
            '<h2 style="font-size:16px;margin:20px 0 6px;color:#e8f0ee;">Bets you logged</h2>'
            f'<p style="margin:0 0 10px;color:#c8d5d0;">{escape(summary)}</p>'
            f'<ul style="margin:0;padding-left:20px;">{items}</ul>'
            '<p style="margin:0;color:#7a8e88;font-size:13px;">From your own Bet Tracker entries, at your prices and stakes.</p>'
        )
        blocks_text.append(
            f"BETS YOU LOGGED\n{summary}\n"
            + "\n".join(
                f"- {(b['label'] + ': ') if b.get('label') else ''}{b['selection']} @ {b['odds']:.2f} · "
                f"{_naira(b['stake'])} · {status_word.get(b['status'], b['status'])}"
                for b in bets
            )
        )

    saved_url = f"{SITE_URL}/saved-picks"
    tracker_url = f"{SITE_URL}/tracker"
    record_url = f"{SITE_URL}/track-record"
    manage_html, manage_text = _email_preferences_footer()
    subject = f"Your week on BankerAI: {week}"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 6px;color:#e8f0ee;font-weight:700;">Your week, graded</h1>
<p style="margin:0;color:#7a8e88;">{escape(week)}</p>
{''.join(blocks_html)}
<p style="margin:20px 0 0;">
  <a href="{escape(tracker_url, quote=True)}" style="color:#22c55e;font-weight:600;">Open your tracker →</a>
  &nbsp;·&nbsp;
  <a href="{escape(saved_url, quote=True)}" style="color:#22c55e;font-weight:600;">Saved picks →</a>
</p>
<p style="margin:16px 0 0;color:#7a8e88;font-size:13px;line-height:1.5;">
  This covers only the picks you saved and the bets you logged, so it is your record, not BankerAI's.
  Every published pick is on the <a href="{escape(record_url, quote=True)}" style="color:#7a8e88;text-decoration:underline;">Track Record</a>.
</p>
{manage_html}
"""
    text = (
        f"Your week, graded\n{week}\n\n"
        + "\n\n".join(blocks_text)
        + f"\n\nTracker: {tracker_url}\nSaved picks: {saved_url}\n"
        "This covers only the picks you saved and the bets you logged, so it is your "
        f"record, not BankerAI's. Every published pick: {record_url}\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


def send_match_results(*, to_email: str, matches: list[dict[str, Any]], total: int) -> bool:
    """The results of matches the member asked to follow (nigeria/result_followups.py).

    Each match is reported on its own: the score, and the model's chances as
    they stood when the member checked it. No total and no hit rate: these are
    matches the member chose, not BankerAI's published picks.
    """
    if not matches:
        return False

    def pct(p: float) -> str:
        return f"{round(float(p) * 100)}%"

    def outcome_line(m: dict[str, Any]) -> str:
        side = {"home": m["home"], "away": m["away"], "draw": "a draw"}
        likely = side[m["likely"]]
        if m["likely"] == m["actual"]:
            return f"The model's most likely outcome was {likely}, and that is how it finished."
        return f"The model's most likely outcome was {likely}. It finished differently."

    items_html, items_text = [], []
    for m in matches:
        url = f"{SITE_URL}/predictions/{m['slug']}"
        score = f"{m['home']} {m['home_goals']}–{m['away_goals']} {m['away']}"
        chances = (f"{m['home']} {pct(m['p_home'])} · Draw {pct(m['p_draw'])} · "
                   f"{m['away']} {pct(m['p_away'])}")
        items_html.append(
            '<div style="margin:0 0 16px;padding:14px 16px;border:1px solid #1f2d29;border-radius:10px;">'
            f'<p style="margin:0;color:#7a8e88;font-size:13px;">{escape(m["league_name"])} · {escape(m["date"])}</p>'
            f'<p style="margin:4px 0 8px;font-size:18px;font-weight:700;color:#e8f0ee;">{escape(score)}</p>'
            f'<p style="margin:0;color:#c8d5d0;font-size:14px;">When you checked: {escape(chances)}</p>'
            f'<p style="margin:6px 0 0;color:#c8d5d0;font-size:14px;">{escape(outcome_line(m))}</p>'
            f'<p style="margin:8px 0 0;"><a href="{escape(url, quote=True)}" style="color:#22c55e;font-weight:600;">Match page →</a></p>'
            "</div>"
        )
        items_text.append(f"{score} ({m['league_name']}, {m['date']})\n"
                          f"When you checked: {chances}\n{outcome_line(m)}\n{url}")
    more = total - len(matches)
    predict_url = f"{SITE_URL}/predict"
    record_url = f"{SITE_URL}/track-record"
    manage_html, manage_text = _email_preferences_footer()
    first = matches[0]
    subject = (f"Result: {first['home']} {first['home_goals']}–{first['away_goals']} {first['away']}"
               if total == 1 else f"Results for the {total} matches you followed")
    heading = "The match you followed" if total == 1 else "The matches you followed"
    more_html = f'<p style="margin:0 0 12px;color:#7a8e88;font-size:13px;">and {more} more.</p>' if more > 0 else ""
    inner = f"""
<h1 style="font-size:22px;margin:0 0 14px;color:#e8f0ee;font-weight:700;">{heading}</h1>
{''.join(items_html)}
{more_html}
<p style="margin:8px 0 0;">
  <a href="{escape(predict_url, quote=True)}" style="color:#22c55e;font-weight:600;">Check the next match →</a>
</p>
<p style="margin:16px 0 0;color:#7a8e88;font-size:13px;line-height:1.5;">
  These are the model's chances on matches you chose, not published picks.
  Every published pick is graded on the <a href="{escape(record_url, quote=True)}" style="color:#7a8e88;text-decoration:underline;">Track Record</a>, losses included.
</p>
{manage_html}
"""
    text = (
        f"{heading}\n\n"
        + "\n\n".join(items_text)
        + (f"\n\nand {more} more." if more > 0 else "")
        + f"\n\nCheck the next match: {predict_url}\n"
        "These are the model's chances on matches you chose, not published picks. "
        f"Every published pick is graded on the Track Record: {record_url}\n"
        f"{manage_text}\n— BankerAI"
    )
    return _send_bulk(to_email, subject, _shell(inner), text)


#: Where owner alerts go. Not a customer address — these carry subscriber
#: counts and revenue implications.
SUPPORT_EMAIL = os.environ.get("SUPPORT_EMAIL", "oitechdev@bankerai.ng").strip()

#: Where owner alerts go. Defaults to the support address but is separately
#: overridable, because they are different jobs: one is published to
#: customers, the other carries subscriber counts and should be able to point
#: at a personal inbox without appearing on the website.
OWNER_ALERT_EMAIL = os.environ.get("OWNER_ALERT_EMAIL", SUPPORT_EMAIL).strip()


def send_checkout_alert(*, problems: list[str], to_email: str | None = None) -> bool:
    """Owner alert from nigeria/checkout_health.py: customers may not be able to pay."""
    to = (to_email or OWNER_ALERT_EMAIL).strip()
    if not problems:
        return False
    items = "".join(f'<li style="margin:0 0 8px;">{escape(p)}</li>' for p in problems)
    subject = "BankerAI payments check failed: customers may not be able to pay"
    html = _shell(
        '<h1 style="font-size:20px;margin:0 0 12px;color:#e8f0ee;">Payments check failed</h1>'
        f'<ul style="margin:0;padding-left:20px;color:#c8d5d0;line-height:1.5;">{items}</ul>'
        '<p style="margin:16px 0 0;color:#7a8e88;font-size:13px;">Checked hourly. You get this '
        "once a day for the same problem. Test it yourself: open bankerai.ng/subscribe/silver and "
        "press Continue securely with Paystack (you can close Paystack without paying).</p>"
    )
    text = "Payments check failed:\n" + "\n".join(f"- {p}" for p in problems) + (
        "\n\nChecked hourly; sent once a day for the same problem. Test: open "
        "bankerai.ng/subscribe/silver and press Continue securely with Paystack.\n")
    return _send(to, subject, html, text)


def send_founding_cap_alert(*, count: int, cap: int, reached: bool,
                            to_email: str | None = None) -> bool:
    """Tell the owner the founding window is closing, or has closed.

    Two moments, because they need different actions. The warning exists so
    there is time to create the list-price Paystack plans; without them the
    cap arrives and recurring checkout returns 503 rather than quietly selling
    a ₦3,000 plan for ₦1,500. The cap alert is the confirmation that new
    subscribers are now on list prices.
    """
    to = (to_email or OWNER_ALERT_EMAIL).strip()
    if not to:
        return False

    if reached:
        subject = f"Founding pricing has closed — {count} paid members"
        headline = "Founding pricing is now closed"
        body = (
            f"<p>The {cap}th paid subscription has been taken "
            f"(<b>{count}</b> total). New subscribers now see and pay list "
            f"prices: Silver ₦3,000, Gold ₦7,000, Diamond ₦15,000.</p>"
            "<p>Existing founding members keep their rate for as long as they "
            "stay subscribed — that is stored per account and is not affected "
            "by this.</p>"
            "<p><b>Check now:</b> if the list-price Paystack plans "
            "(PAYSTACK_PLAN_SILVER_LIST, _GOLD_LIST, _DIAMOND_LIST) are not "
            "set, monthly-subscription checkout is returning 503 rather than "
            "billing the founding rate. One-off payments are unaffected.</p>"
        )
        text = (
            f"Founding pricing closed. {count} paid members ({cap} cap).\n"
            "New subscribers pay list prices. Existing founding members keep theirs.\n"
            "If PAYSTACK_PLAN_*_LIST are unset, monthly checkout is returning 503."
        )
    else:
        left = max(0, cap - count)
        subject = f"Founding pricing: {left} spots left"
        headline = f"{left} founding spots left"
        body = (
            f"<p><b>{count}</b> of {cap} founding spots are taken.</p>"
            "<p>Before the last one goes, create the list-price plans in "
            "Paystack (₦3,000 / ₦7,000 / ₦15,000) and set "
            "PAYSTACK_PLAN_SILVER_LIST, PAYSTACK_PLAN_GOLD_LIST and "
            "PAYSTACK_PLAN_DIAMOND_LIST on Railway.</p>"
            "<p>A Paystack plan carries its own price and overrides the amount "
            "a transaction sends, so the server cannot raise a subscription "
            "price without a second plan. If the cap arrives without them, "
            "monthly checkout returns 503 instead of under-charging.</p>"
        )
        text = (
            f"{count} of {cap} founding spots taken; {left} left.\n"
            "Create list-price Paystack plans and set PAYSTACK_PLAN_*_LIST "
            "before the cap, or monthly checkout will 503."
        )

    html = _shell(f"<h2 style='margin:0 0 12px'>{headline}</h2>{body}")
    return _send(to, subject, html, text)


def send_whatsapp_drop(*, day_label: str, text: str, link: str, picks: int,
                       results: int, to_email: str | None = None) -> bool:
    """The morning WhatsApp Community post, ready for the owner to send.

    WhatsApp's API cannot post into a Community, so the post comes here with
    a wa.me link: tapping it on the phone opens WhatsApp with the message
    written, and the owner picks the Community and presses send."""
    to = (to_email or OWNER_ALERT_EMAIL).strip()
    if not to:
        return False
    if picks:
        subject = f"WhatsApp drop ready: {picks} pick{'s' if picks != 1 else ''} for {day_label}"
    else:
        subject = f"WhatsApp drop ready: results only for {day_label}"
    body = (
        "<p>Open this on your phone, tap the button, choose your Community's "
        "announcement group and press send.</p>"
        f'<p><a href="{escape(link)}" style="display:inline-block;background:#22c55e;'
        'color:#0b1310;font-weight:700;padding:12px 18px;border-radius:8px;'
        'text-decoration:none;">Open in WhatsApp →</a></p>'
        "<p style='color:#7a8e88;font-size:13px;'>Or copy the message:</p>"
        "<pre style='white-space:pre-wrap;font-family:inherit;font-size:14px;"
        "line-height:1.5;background:#0b1310;border:1px solid #1e2b26;"
        f"border-radius:8px;padding:12px;'>{escape(text)}</pre>"
    )
    plain = (
        "Open this link on your phone, choose your Community and press send:\n"
        f"{link}\n\nOr copy the message:\n\n{text}"
    )
    html = _shell(f"<h2 style='margin:0 0 12px'>Today's WhatsApp drop</h2>{body}")
    return _send(to, subject, html, plain)


def send_free_to_silver_offer(
    *, to_email: str, first_name: str, silver_price: int, silver_list_price: int,
    week_price: int | None, week_days: int, founding_open: bool,
    unsubscribe_url: str, one_click_url: str,
) -> bool:
    """The one-off Free-to-Silver offer (nigeria/offers.py), Dec 2026.

    Plan facts only: allowances and features from nigeria.config.TIERS,
    prices passed in from nigeria.pricing at send time. No hit rate, no win
    count: the Track Record link is the only performance statement. Every
    copy carries an unsubscribe link and a one-click List-Unsubscribe
    header, as the privacy notice promises for offer emails.
    """
    from nigeria.config import TIERS

    free, silver = TIERS["Free"], TIERS["Silver"]
    weekend = int(silver.get("weekend_picks_per_day") or silver["picks_per_day"])
    hello = f"Hi {first_name}," if first_name else "Hi there,"
    week_url = f"{SITE_URL}/subscribe/silver?plan=week"
    month_url = f"{SITE_URL}/subscribe/silver"
    record_url = f"{SITE_URL}/track-record"
    naira = lambda n: f"₦{int(n):,}"  # noqa: E731

    subject = (f"This weekend: {weekend} picks a day on Silver, "
               f"or {free['picks_per_day']} on Free")
    founding = founding_open and silver_list_price > silver_price
    month_line = (
        f"Silver monthly at {naira(silver_price)}/mo: the founding price, "
        f"half the {naira(silver_list_price)} list price, and you keep it for as long as you stay subscribed."
        if founding else f"Silver monthly at {naira(silver_price)}/mo."
    )
    items_html = "".join(
        f'<li style="margin:6px 0;">{escape(f)}</li>' for f in silver["features"])
    items_text = "\n".join(f"- {f}" for f in silver["features"])
    button = ("display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;"
              "text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;")
    week_html = (
        f'<p style="margin:20px 0 4px;"><a href="{week_url}" style="{button}">'
        f'Try Silver for {week_days} days · {naira(week_price)}</a></p>'
        f'<p style="margin:0 0 12px;color:#9fb1ab;font-size:13px;">Paid once by transfer, USSD or card. '
        f'It does not renew.</p>'
    ) if week_price else ""
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">{weekend} picks a day this weekend</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">{escape(hello)}</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  You're on BankerAI Free, which shows {free['picks_per_day']} picks a day. On Saturdays and Sundays
  Silver members get {weekend} a day, and {silver['picks_per_day']} a day midweek.
</p>
<p style="margin:0 0 6px;color:#e8f0ee;font-weight:600;">What Silver includes</p>
<ul style="margin:0 0 8px;padding-left:18px;color:#c8d5d0;line-height:1.5;">{items_html}</ul>
{week_html}
<p style="margin:12px 0 0;color:#c8d5d0;line-height:1.5;">
  <a href="{month_url}" style="color:#22c55e;font-weight:600;">{escape(month_line)}</a>
</p>
<p style="margin:16px 0 0;color:#c8d5d0;line-height:1.5;">
  Every pick is recorded before kickoff and graded afterwards, wins and losses alike, on the
  <a href="{record_url}" style="color:#22c55e;">public Track Record</a>.
</p>
<p style="margin:16px 0 0;color:#7a8e88;font-size:12px;line-height:1.6;">
  BankerAI gives predictions and analysis. It is not a bookmaker and does not take bets.<br>
  You're getting this because you have a BankerAI account.
  <a href="{unsubscribe_url}" style="color:#7a8e88;text-decoration:underline;">Don't send me offers like this</a>.
</p>
"""
    week_text = (f"Try Silver for {week_days} days for {naira(week_price)}, paid once, no renewal:\n{week_url}\n\n"
                 if week_price else "")
    text = (
        f"{hello}\n\n"
        f"You're on BankerAI Free, which shows {free['picks_per_day']} picks a day. On Saturdays and Sundays "
        f"Silver members get {weekend} a day, and {silver['picks_per_day']} a day midweek.\n\n"
        f"What Silver includes:\n{items_text}\n\n"
        f"{week_text}"
        f"{month_line}\n{month_url}\n\n"
        f"Every pick is recorded before kickoff and graded afterwards, wins and losses alike: {record_url}\n\n"
        "BankerAI is not a bookmaker and does not take bets. 18+. Play responsibly.\n\n"
        f"Don't send me offers like this: {unsubscribe_url}\n\n— BankerAI"
    )
    headers = {
        "List-Unsubscribe": f"<{one_click_url}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    return _send(to_email, subject, _shell(inner), text, headers=headers)
