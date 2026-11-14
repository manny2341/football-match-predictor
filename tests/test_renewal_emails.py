"""Emails around the end of a paid period (nigeria/renewals.py).

First-month customers were not coming back. Pay-once and USDT customers do
not renew by themselves, and the only nudge they got was one reminder that
told Naira customers their "USDT payment" was expiring. Nothing went out when
access ended, and nobody was asked why they left.
"""
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock
from pathlib import Path

import pytest

import nigeria.db as db
from nigeria.accounts import ensure_account_from_verified_identity

NOW = datetime(2026, 11, 2, 8, 0, tzinfo=timezone.utc)


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.db")
    db.ensure_schema()
    return db


def _customer(email, *, tier, expires, paid=True, sub_code=None, last_ref=None, status=None,
              paid_tier="gold"):
    ensure_account_from_verified_identity(email=email, name="Steady Manny")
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
    def __init__(self, subscriptions=None):
        self.sent = []
        self.subscriptions = subscriptions or {}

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
            heads_up_sender=self.sender("heads_up"),
            subscription_fetcher=self.fetch,
        )

    subscriptions: dict = {}

    def fetch(self, code):
        if code not in self.subscriptions:
            raise RuntimeError("unknown subscription")
        return self.subscriptions[code]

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


def test_overlapping_cron_runs_send_one_renewal_email(store):
    from nigeria.renewals import run_renewal_emails

    _customer("race@example.com", tier="free", expires=NOW - timedelta(hours=5))
    start = Barrier(2)
    sent = []
    sent_lock = Lock()

    def ended_sender(**kwargs):
        with sent_lock:
            sent.append(kwargs["to_email"])
        return True

    def run():
        start.wait()
        return run_renewal_emails(
            NOW,
            reminder_sender=lambda **_: True,
            ended_sender=ended_sender,
            winback_sender=lambda **_: True,
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: run(), range(2)))

    assert sent == ["race@example.com"]
    assert sum(result["access_ended_sent"] for result in results) == 1


def test_stale_notification_attempt_cannot_finish_a_newer_retry(store):
    first = store.claim_notification_delivery(
        email="retry@example.com", kind="match_ready", dedupe_key="fixture-1", now=NOW,
    )
    assert first
    second = store.claim_notification_delivery(
        email="retry@example.com", kind="match_ready", dedupe_key="fixture-1",
        now=NOW + timedelta(hours=3),
    )
    assert second and second != first

    assert store.finish_notification_delivery(
        email="retry@example.com", kind="match_ready", dedupe_key="fixture-1",
        attempt_id=first, sent=True, now=NOW + timedelta(hours=3, minutes=1),
    ) is False
    with store.get_conn() as c:
        row = c.execute(
            "SELECT status, attempt_id FROM notification_deliveries "
            "WHERE user_email = ? AND kind = ? AND dedupe_key = ?",
            ("retry@example.com", "match_ready", "fixture-1"),
        ).fetchone()
    saved = dict(row)
    assert saved == {"status": "pending", "attempt_id": second}

    assert store.finish_notification_delivery(
        email="retry@example.com", kind="match_ready", dedupe_key="fixture-1",
        attempt_id=second, sent=True, now=NOW + timedelta(hours=3, minutes=2),
    ) is True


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


# ---------------------------------------------------------------------------
# Card subscribers: heads-up before the charge, and customers from before the
# payment ledger began (every failed renewal so far was one of them).
# ---------------------------------------------------------------------------
def test_heads_up_three_days_before_the_card_charge(store):
    _customer("card@example.com", tier="silver", expires=NOW + timedelta(days=4), sub_code="SUB_1")
    charge = NOW + timedelta(days=2, hours=12)
    box = Outbox({"SUB_1": {"status": "active", "next_payment_date": charge.isoformat(), "amount": 150000}})
    box.run()
    box.run()
    sent = box.to("card@example.com")
    assert [kind for kind, _ in sent] == ["heads_up"]
    assert sent[0][1]["amount_naira"] == 1500
    assert sent[0][1]["charge_on"].startswith(charge.date().isoformat())


def test_no_heads_up_outside_the_window_or_for_a_stopped_subscription(store):
    _customer("later@example.com", tier="silver", expires=NOW + timedelta(days=6), sub_code="SUB_2")
    _customer("stopped@example.com", tier="silver", expires=NOW + timedelta(days=4), sub_code="SUB_3")
    box = Outbox({
        "SUB_2": {"status": "active", "next_payment_date": (NOW + timedelta(days=5)).isoformat()},
        "SUB_3": {"status": "non-renewing", "next_payment_date": (NOW + timedelta(days=2, hours=6)).isoformat()},
    })
    box.run()
    assert box.sent == []


def test_heads_up_skipped_when_paystack_cannot_be_reached(store):
    _customer("card@example.com", tier="silver", expires=NOW + timedelta(days=4), sub_code="SUB_GONE")
    box = Outbox({})
    counts = box.run()
    assert box.sent == [] and counts["failed"] == 0


def test_customer_from_before_the_ledger_is_emailed_with_the_tier_they_held(store):
    """No payment_transactions row, but Paystack told us about a failed renewal."""
    _customer("early@example.com", tier="free", expires=NOW - timedelta(hours=10), paid=False)
    with db.get_conn() as c:
        c.execute("UPDATE users SET paystack_subscription_tier = 'diamond', "
                  "paystack_subscription_status = 'attention' WHERE email = ?", ("early@example.com",))
        c.execute(
            "INSERT INTO payment_events (event_key, provider, event_type, user_email, payload_hash, "
            "first_received_at, last_received_at) VALUES ('e1', 'paystack', 'invoice.payment_failed', "
            "'early@example.com', 'h', ?, ?)", (NOW.isoformat(), NOW.isoformat()),
        )
    box = Outbox()
    box.run()
    sent = box.to("early@example.com")
    assert [kind for kind, _ in sent] == ["ended"]
    assert sent[0][1]["tier"] == "diamond"


def test_failed_payment_email_offers_transfer_or_ussd(monkeypatch):
    email, captured = _capture(monkeypatch)
    email.send_subscription_payment_failed(to_email="a@example.com", tier="gold",
                                           access_until="2026-11-09T00:00:00+00:00")
    assert "/subscribe/gold?pay=paystack" in captured["text"]
    assert "bank transfer or USSD" in captured["text"]
    assert "never charged twice" in captured["text"]


def test_heads_up_email_names_date_and_amount(monkeypatch):
    email, captured = _capture(monkeypatch)
    email.send_renewal_heads_up(to_email="a@example.com", tier="silver",
                                charge_on="2026-11-12T08:00:00+00:00", amount_naira=1500)
    assert captured["subject"] == "Your Silver renews on 2026-11-12"
    assert "₦1,500" in captured["text"]
