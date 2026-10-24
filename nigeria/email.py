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


def _send(to_email: str, subject: str, html: str, text: str) -> bool:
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
    subject = "Welcome to BankerAI — you're on the list"
    ref_line_html = ""
    ref_line_text = ""
    if referral_code:
        link = f"{SITE_URL}/?ref={referral_code}"
        ref_line_html = (
            f'<p style="margin:16px 0 0;color:#c8d5d0;">Your referral code: '
            f'<b style="color:#22c55e;font-family:ui-monospace,monospace;">{referral_code}</b>. '
            f'Share this link so your invitation can be attributed.<br>'
            f'<a href="{link}" style="color:#22c55e;">{link}</a></p>'
        )
        ref_line_text = (
            f"\nYour referral code: {referral_code}\n"
            f"Share this link so your invitation can be attributed.\n"
            f"{link}\n"
        )
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Welcome{f", {name}" if name else ""}. 🚀</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  You're on the BankerAI waitlist. As a Free-tier member you get <b style="color:#22c55e;">3 picks per day</b>
  plus <b style="color:#22c55e;">5 predictor requests per day</b>.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  When you're ready for more picks, the accumulator builder, and the AI Coach, upgrade to
  <b>Silver (₦1,500/mo)</b>, <b>Gold (₦3,500/mo)</b>, or <b>Diamond (₦10,000/mo)</b>. Pay with Naira
  (Paystack) or USDT-TRC20.
</p>
{ref_line_html}
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/picks" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Open today's picks →
  </a>
</p>
"""
    text = (
        f"Welcome to BankerAI{f', {name}' if name else ''}!\n\n"
        f"You're on the waitlist. Free tier = 3 picks/day + 1 prediction/day.\n\n"
        f"Upgrade options: Silver ₦1,500/mo · Gold ₦3,500/mo · Diamond ₦10,000/mo.\n"
        f"Pay with Naira (Paystack) or USDT-TRC20.\n"
        f"{ref_line_text}\n"
        f"Open today's picks: {SITE_URL}/picks\n\n"
        f"— BankerAI · Not financial advice · 18+"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_payment_confirmed(*, to_email: str, tier: str, method: str,
                           amount_display: str, expires_at: str,
                           method_label: str | None = None) -> bool:
    """Confirm a payment. `method_label` names how they actually paid.

    This used to derive the label from a single hardcoded chain name — a
    constant pretending to be a lookup. After collection moved to BEP-20
    and Polygon it told customers they had paid on a network we no longer
    collect on, in the one message they keep as their receipt.
    Callers pass the real network; the old constant is gone rather than
    defaulted to, so a caller that forgets says "Crypto" instead of
    something specific and wrong.
    """
    tier_label = tier.capitalize()
    subject = f"You're now {tier_label} tier · BankerAI"
    if not method_label:
        method_label = "Crypto" if method.lower() == "crypto" else "Paystack"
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
  {"Paystack will auto-renew your subscription monthly. Cancel any time from your account page." if method.lower() != "crypto" else "USDT payments are one-off. We'll email you 7 days before your tier expires so you can top up."}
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
        f"{'Paystack auto-renews monthly. Cancel any time.' if method.lower() != 'crypto' else 'USDT payments are one-off. We will email 7 days before expiry.'}\n\n"
        f"Open your picks: {SITE_URL}/picks\n\n"
        f"— BankerAI"
    )
    return _send(to_email, subject, _shell(inner), text)


def send_renewal_reminder(*, to_email: str, tier: str, days_remaining: int,
                          expires_at: str) -> bool:
    tier_label = tier.capitalize()
    subject = f"Your {tier_label} tier expires in {days_remaining} days"
    inner = f"""
<h1 style="font-size:22px;margin:0 0 8px;color:#e8f0ee;font-weight:700;">Top up to keep {tier_label} 🔁</h1>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  Your USDT payment for the <b style="color:#22c55e;">{tier_label}</b> tier expires on
  <b style="color:#e8f0ee;">{expires_at[:10]}</b> — {days_remaining} days from now.
</p>
<p style="margin:0 0 12px;color:#c8d5d0;line-height:1.5;">
  USDT payments don't auto-renew (Paystack does). Send another payment now to avoid losing access mid-week.
  It takes ~90 seconds.
</p>
<p style="margin:20px 0 0;">
  <a href="{SITE_URL}/subscribe/{tier}" style="display:inline-block;background:linear-gradient(135deg,#22c55e,#16a34a);color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">
    Renew {tier_label} →
  </a>
</p>
<p style="margin:20px 0 0;color:#7a8e88;font-size:13px;">
  Prefer to switch to Naira auto-renewal? <a href="{SITE_URL}/subscribe/{tier}" style="color:#22c55e;">Pay with Paystack instead</a>.
</p>
"""
    text = (
        f"Your {tier_label} tier expires in {days_remaining} days ({expires_at[:10]}).\n\n"
        f"USDT payments don't auto-renew. Top up now to avoid losing access:\n"
        f"{SITE_URL}/subscribe/{tier}\n\n"
        f"Or switch to Paystack auto-renewal from the same page.\n\n"
        f"— BankerAI"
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
    Fix payment →
  </a>
</p>
"""
    text = (
        f"Your {tier_label} renewal did not go through.\n\n"
        f"Your existing paid access remains available until {date_label}. "
        "We will not make extra charge attempts during this billing cycle.\n\n"
        f"Update your payment method or renew from: {account_url}\n\n"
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
    return _send(to_email, subject, _shell(inner), text)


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
    return _send(to_email, subject, _shell(inner), text)


def send_match_ready(
    *, to_email: str, league: str, home: str, away: str,
    match_date: str, prediction_path: str,
) -> bool:
    """Backward-compatible single-fixture wrapper."""
    return send_match_ready_digest(
        to_email=to_email,
        fixtures=[{
            "league": league,
            "home": home,
            "away": away,
            "match_date": match_date,
            "prediction_path": prediction_path,
        }],
    )


#: Where owner alerts go. Not a customer address — these carry subscriber
#: counts and revenue implications.
SUPPORT_EMAIL = os.environ.get("SUPPORT_EMAIL", "oitechdev@bankerai.ng").strip()

#: Where owner alerts go. Defaults to the support address but is separately
#: overridable, because they are different jobs: one is published to
#: customers, the other carries subscriber counts and should be able to point
#: at a personal inbox without appearing on the website.
OWNER_ALERT_EMAIL = os.environ.get("OWNER_ALERT_EMAIL", SUPPORT_EMAIL).strip()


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
