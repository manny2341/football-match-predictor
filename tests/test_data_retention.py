"""The data-retention schedule (nigeria/data_retention.py), rule by rule.

Approved 24 Nov 2026. A job that deletes personal data has to be provably
narrow: each rule touches only what it names, a dry run touches nothing,
paid accounts are never auto-deleted, and coming back cancels a warning.
"""
from datetime import datetime, timedelta, timezone

import pytest

from nigeria import data_retention
from nigeria.db import create_user, ensure_schema, get_conn, touch_user_activity

NOW = datetime(2030, 6, 1, 12, 0, tzinfo=timezone.utc)


def _iso(days_ago: float) -> str:
    return (NOW - timedelta(days=days_ago)).isoformat(timespec="seconds")


def _user(email: str, *, seen_days_ago: float, name: str = "", whatsapp: str = "",
          paid: bool = False) -> None:
    create_user(name=name, email=email, whatsapp=whatsapp)
    with get_conn() as c:
        c.execute("UPDATE users SET created_at = ?, last_active_at = ? WHERE email = ?",
                  (_iso(seen_days_ago), _iso(seen_days_ago), email))
        if paid:
            c.execute("UPDATE users SET paystack_customer_code = 'CUS_1' WHERE email = ?", (email,))


def _one(sql: str, params: tuple = ()):
    with get_conn() as c:
        row = c.execute(sql, params).fetchone()
    return row[0] if row else None


@pytest.fixture
def db(api):
    ensure_schema()
    return api


def test_dry_run_reports_but_changes_nothing(db):
    _user("legacy@example.com", seen_days_ago=10, name="Steady Manny", whatsapp="+2348000000000")
    with get_conn() as c:
        c.execute("INSERT INTO feedback (user_email, page, rating, comment, created_at) "
                  "VALUES ('x@example.com', '/', 5, 'old', ?)", (_iso(800),))
    report = data_retention.run(dry_run=True, now=NOW)
    assert report["legacy_contact_fields_cleared"] == 1
    assert report["feedback_deleted"] == 1
    assert _one("SELECT whatsapp FROM users WHERE email = 'legacy@example.com'") == "+2348000000000"
    assert _one("SELECT COUNT(*) FROM feedback") == 1


def test_legacy_contact_fields_are_cleared_and_nothing_else(db):
    _user("legacy@example.com", seen_days_ago=10, name="Steady Manny", whatsapp="+2348000000000")
    data_retention.run(dry_run=False, now=NOW)
    with get_conn() as c:
        row = dict(c.execute("SELECT name, whatsapp, state, email, tier FROM users "
                             "WHERE email = 'legacy@example.com'").fetchone())
    assert (row["name"], row["whatsapp"], row["state"]) == ("", "", "")
    assert row["email"] == "legacy@example.com" and row["tier"]


def test_old_analytics_lose_the_email_new_ones_keep_it(db):
    with get_conn() as c:
        c.execute("INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
                  "VALUES ('old@example.com', 'client_page_view', '', ?)", (_iso(400),))
        c.execute("INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
                  "VALUES ('new@example.com', 'client_page_view', '', ?)", (_iso(300),))
    data_retention.run(dry_run=False, now=NOW)
    assert _one("SELECT COUNT(*) FROM analytics_events") == 2  # rows kept, totals intact
    assert _one("SELECT user_email FROM analytics_events WHERE created_at = ?", (_iso(400),)) is None
    assert _one("SELECT user_email FROM analytics_events WHERE created_at = ?", (_iso(300),)) == "new@example.com"


def test_feedback_older_than_24_months_is_deleted(db):
    with get_conn() as c:
        for days in (800, 700):
            c.execute("INSERT INTO feedback (user_email, page, rating, comment, created_at) "
                      "VALUES ('x@example.com', '/', 5, 'c', ?)", (_iso(days),))
    data_retention.run(dry_run=False, now=NOW)
    assert _one("SELECT COUNT(*) FROM feedback") == 1


def test_payment_records_older_than_7_years_are_deleted(db):
    with get_conn() as c:
        for ref, days in (("OLD", 2600), ("NEW", 2000)):
            c.execute("INSERT INTO payment_transactions (provider_reference, email, tier, amount_minor, "
                      "currency, status, paid_at, created_at) VALUES (?, 'p@example.com', 'silver', "
                      "150000, 'NGN', 'success', ?, ?)", (ref, _iso(days), _iso(days)))
    data_retention.run(dry_run=False, now=NOW)
    assert _one("SELECT COUNT(*) FROM payment_transactions") == 1
    assert _one("SELECT provider_reference FROM payment_transactions") == "NEW"


def test_inactive_unpaid_account_is_warned_then_deleted_after_30_days(db):
    _user("gone@example.com", seen_days_ago=800)
    sent, deleted = [], []

    first = data_retention.run(dry_run=False, now=NOW,
                               send_warning=lambda e: sent.append(e) or True,
                               delete_account=deleted.append)
    assert sent == ["gone@example.com"] and deleted == []
    assert first["inactive_accounts_warned"] == 1
    assert _one("SELECT retention_warning_sent_at FROM users WHERE email = 'gone@example.com'")

    # 10 days later: warned already, grace not over. Nothing happens.
    data_retention.run(dry_run=False, now=NOW + timedelta(days=10),
                       send_warning=lambda e: sent.append(e) or True, delete_account=deleted.append)
    assert sent == ["gone@example.com"] and deleted == []

    # 31 days later: deleted through the injected full-deletion path.
    data_retention.run(dry_run=False, now=NOW + timedelta(days=31),
                       send_warning=lambda e: True, delete_account=deleted.append)
    assert deleted == ["gone@example.com"]


def test_paid_and_recently_active_accounts_are_never_warned(db):
    _user("payer@example.com", seen_days_ago=900, paid=True)
    _user("active@example.com", seen_days_ago=100)
    sent = []
    data_retention.run(dry_run=False, now=NOW, send_warning=lambda e: sent.append(e) or True,
                       delete_account=lambda e: pytest.fail(f"deleted {e}"))
    assert sent == []


def test_coming_back_after_a_warning_cancels_the_deletion(db, monkeypatch):
    _user("back@example.com", seen_days_ago=800)
    data_retention.run(dry_run=False, now=NOW, send_warning=lambda e: True, delete_account=None)
    # The reader signs in (activity is stamped with the real clock, after NOW).
    touch_user_activity("back@example.com")
    assert _one("SELECT retention_warning_sent_at FROM users WHERE email = 'back@example.com'") is None
    deleted = []
    data_retention.run(dry_run=False, now=NOW + timedelta(days=31),
                       send_warning=lambda e: True, delete_account=deleted.append)
    assert deleted == []


def test_a_failed_warning_email_is_retried_not_skipped(db):
    _user("bounce@example.com", seen_days_ago=800)
    data_retention.run(dry_run=False, now=NOW, send_warning=lambda e: False, delete_account=None)
    assert _one("SELECT retention_warning_sent_at FROM users WHERE email = 'bounce@example.com'") is None
    # Never warned means never deleted, however much time passes.
    assert data_retention.due_for_deletion(NOW + timedelta(days=90)) == []


def test_admin_endpoint_needs_the_token_and_defaults_to_a_dry_run(db, monkeypatch):
    client, _m, _sign_in = db
    monkeypatch.setenv("ADMIN_TOKEN", "retention-token")
    _user("legacy@example.com", seen_days_ago=10, whatsapp="+2348000000000")
    assert client.post("/admin/run_data_retention").status_code == 401
    r = client.post("/admin/run_data_retention", headers={"X-Admin-Token": "retention-token"})
    assert r.status_code == 200 and r.json()["dry_run"] is True
    assert "legacy@example.com" not in r.text  # counts only, never addresses
    assert _one("SELECT whatsapp FROM users WHERE email = 'legacy@example.com'") == "+2348000000000"
