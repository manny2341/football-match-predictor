"""Emails around the end of a paid period (nigeria/renewals.py).

First-month customers were not coming back. Pay-once and USDT customers do
not renew by themselves, and the only nudge they got was one reminder that
told Naira customers their "USDT payment" was expiring. Nothing went out when
access ended, and nobody was asked why they left.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

import nigeria.db as db

NOW = datetime(2026, 11, 2, 8, 0, tzinfo=timezone.utc)


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.ensure_schema()
    return db


def _customer(email, *, tier, expires, paid=True, sub_code=None, last_ref=None, status=None,
              paid_tier="gold"):
    db.upsert_waitlist_user(email=email, name="Steady Manny")
    with db.get_conn() as c:
        c.execute(
            "UPDATE users SET tier = ?, tier_expires_at = ?, paystack_subscription_code = ?, "
            "paystack_last_reference = ?, paystack_subscription_status = ? WHERE email = ?",
            (tier, expires.isoformat(), sub_code, last_ref, status, email),
        )
        if paid:
            c.execute(
                "INSERT INTO payment_transactions (provider_reference, email, tier, amount_minor, "
                "currency, status, paid_at, created_at) VALUES (?, ?, ?, 350000, 'NGN', 'success', ?, ?)",
                (f"ref-{email}", email, paid_tier, (expires - timedelta(days=30)).isoformat(),
                 (expires - timedelta(days=30)).isoformat()),
            )


class Outbox:
    def __init__(self):
        self.sent = []

    def sender(self, kind):
        def send(**kwargs):
            self.sent.append((kind, kwargs))
            return True
        return send

    def run(self, now=NOW):
        from nigeria.renewals import run_renewal_emails
        return run_renewal_emails(
            now,
            reminder_sender=self.sender("reminder"),
            ended_sender=self.sender("ended"),
            winback_sender=self.sender("winback"),
        )

    def to(self, email):
        return [(kind, kw) for kind, kw in self.sent if kw["to_email"] == email]


def test_reminder_is_worded_for_how_the_customer_paid(store):
    _customer("naira@example.com", tier="gold", expires=NOW + timedelta(days=7))
    _customer("usdt@example.com", tier="gold", expires=NOW + timedelta(days=7), last_ref="crypto:abc")
    box = Outbox()
    box.run()
    assert box.to("naira@example.com")[0][1]["paid_with"] == "naira"
    assert box.to("usdt@example.com")[0][1]["paid_with"] == "usdt"


def test_auto_renewing_and_unpaid_accounts_get_no_reminder(store):
    _customer("card@example.com", tier="gold", expires=NOW + timedelta(days=7), sub_code="SUB_1")
    _customer("trial@example.com", tier="gold", expires=NOW + timedelta(days=7), paid=False)
    box = Outbox()
    box.run()
    assert box.sent == []


def test_access_ended_goes_out_once_with_the_tier_they_paid_for(store):
    # The sweep has already dropped them to free; the paid tier comes from the ledger.
    _customer("lapsed@example.com", tier="free", expires=NOW - timedelta(hours=20), paid_tier="diamond")
    box = Outbox()
    box.run()
    box.run()
    sent = box.to("lapsed@example.com")
    assert [kind for kind, _ in sent] == ["ended"]
    assert sent[0][1]["tier"] == "diamond"
    assert sent[0][1]["ended_on"] == (NOW - timedelta(hours=20)).isoformat()[:10]


def test_winback_once_and_never_to_someone_who_cancelled_on_purpose(store):
    _customer("drifted@example.com", tier="free", expires=NOW - timedelta(days=4))
    _customer("chose@example.com", tier="free", expires=NOW - timedelta(days=4), status="cancelled")
    box = Outbox()
    box.run()
    box.run(NOW + timedelta(days=1))
    assert [kind for kind, _ in box.to("drifted@example.com")] == ["winback"]
    assert box.to("chose@example.com") == []


def test_a_renewed_customer_is_left_alone(store):
    _customer("back@example.com", tier="gold", expires=NOW + timedelta(days=29))
    box = Outbox()
    box.run()
    assert box.sent == []


def test_failed_send_is_retried_next_run(store):
    from nigeria.renewals import run_renewal_emails
    _customer("flaky@example.com", tier="free", expires=NOW - timedelta(hours=5))
    counts = run_renewal_emails(NOW, reminder_sender=lambda **_: False,
                                ended_sender=lambda **_: False, winback_sender=lambda **_: False)
    assert counts["failed"] == 1
    box = Outbox()
    box.run()
    assert [kind for kind, _ in box.to("flaky@example.com")] == ["ended"]


def _capture(monkeypatch):
    import nigeria.email as email
    captured = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        subject=subject, html=html, text=text) or True)
    return email, captured


def test_naira_reminder_no_longer_mentions_usdt(monkeypatch):
    email, captured = _capture(monkeypatch)
    email.send_renewal_reminder(to_email="a@example.com", tier="gold", days_remaining=7,
                                expires_at="2026-11-09T00:00:00+00:00", paid_with="naira")
    assert "USDT" not in captured["html"] and "USDT" not in captured["text"]
    assert "paid once" in captured["text"]
    email.send_renewal_reminder(to_email="a@example.com", tier="gold", days_remaining=7,
                                expires_at="2026-11-09T00:00:00+00:00", paid_with="usdt")
    assert "USDT" in captured["text"]


def test_winback_asks_why_and_makes_no_performance_claim(monkeypatch):
    email, captured = _capture(monkeypatch)
    email.send_winback(to_email="a@example.com", tier="silver")
    assert captured["text"].count("https://wa.me/") == 4
    assert "/track-record" in captured["text"]
    assert "%" not in captured["text"].split("wa.me")[0], "no hit rate or ROI in the win-back copy"
    assert "only email" in captured["text"]


def test_cancel_reason_is_recorded(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer verified"}
    client.post("/auth/ensure_user", json={}, headers=headers)
    db.update_user_tier(email="owner@example.com", tier="gold", paystack_subscription_code="SUB_X")
    import nigeria.subscriptions as subs
    monkeypatch.setattr(subs, "cancel_all_customer_subscriptions", lambda code, expected_email: [code])

    response = client.post("/subscribe/cancel", headers=headers, json={
        "email": "owner@example.com", "reason": "confusing",
    })
    assert response.status_code == 200
    with db.get_conn() as c:
        row = c.execute(
            "SELECT event_data FROM analytics_events WHERE event_type = 'subscription_cancel_reason'"
        ).fetchone()
    assert row and '"confusing"' in dict(row)["event_data"]


def test_cancel_still_works_without_a_reason(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    headers = {"Authorization": "Bearer verified"}
    client.post("/auth/ensure_user", json={}, headers=headers)
    db.update_user_tier(email="owner@example.com", tier="gold", paystack_subscription_code="SUB_X")
    import nigeria.subscriptions as subs
    monkeypatch.setattr(subs, "cancel_all_customer_subscriptions", lambda code, expected_email: [code])
    assert client.post("/subscribe/cancel", headers=headers,
                       json={"email": "owner@example.com"}).status_code == 200


def test_account_page_asks_why_before_cancelling():
    page = (Path(__file__).resolve().parent.parent / "web" / "app" / "account" / "page.tsx").read_text()
    assert "window.confirm(" not in page.split("async function cancelRenewal")[1].split("async function")[0]
    assert "What&apos;s the main reason?" in page
    assert "reason: cancelReason || undefined" in page
