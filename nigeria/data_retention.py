"""Data-retention schedule: personal data is kept no longer than needed.

Approved by the owner on 24 Nov 2026 (docs/security/03-data-rules.md §3).
Before this, nothing personal was ever deleted on a time limit, which every
data-protection law BankerAI is subject to (NDPA, Ghana, Kenya, Uganda,
POPIA) expects. The schedule:

  1. Legacy waitlist fields (users.name, whatsapp, state): cleared. No screen
     has collected them since Aug 2026, and the endpoint was retired.
  2. Analytics events older than 13 months: the email is removed. The event
     row stays, so totals still add up, but it no longer names anybody.
  3. Feedback older than 24 months: deleted.
  4. Payment records older than 7 years (the accounting period the privacy
     policy states): deleted.
  5. Accounts with no sign-in or activity for 24 months AND no payment
     history: emailed a warning; still inactive 30 days later, deleted the
     same way a reader deletes their own account. Any sign-in in between
     cancels it.

Paid accounts are never auto-deleted: their payment rows are the accounting
record, and rule 4 lets them age out after 7 years. Every rule reports what
it would do with dry_run=True and is idempotent, so a missed or repeated run
is harmless.

Timestamps in this database are ISO-8601 UTC text, so cut-offs compare as
strings.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Callable

from nigeria.db import IS_POSTGRES, ensure_schema, get_conn

ANALYTICS_EMAIL_DAYS = 396        # 13 months
FEEDBACK_DAYS = 730               # 24 months
PAYMENT_RECORD_DAYS = 2557        # 7 years
INACTIVE_ACCOUNT_DAYS = 730       # 24 months
WARNING_GRACE_DAYS = 30
MAX_ACCOUNT_DELETIONS_PER_RUN = 50
MAX_WARNINGS_PER_RUN = 100


def _cutoff(days: int, now: datetime) -> str:
    return (now - timedelta(days=days)).isoformat(timespec="seconds")


def _rows(c, sql: str, params: tuple = ()) -> list[dict]:
    return [r._d if IS_POSTGRES else dict(r) for r in c.execute(sql, params).fetchall()]


def _count(c, sql: str, params: tuple = ()) -> int:
    row = c.execute(sql, params).fetchone()
    return int((row._d if IS_POSTGRES else dict(row))["n"]) if row else 0


_PAID_HISTORY = (
    "(COALESCE(u.paystack_customer_code, '') <> '' "
    " OR EXISTS (SELECT 1 FROM payment_transactions p WHERE p.email = u.email) "
    " OR EXISTS (SELECT 1 FROM crypto_payments cp WHERE cp.email = u.email) "
    " OR EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.email = u.email AND pi.status = 'fulfilled'))"
)
_LAST_SEEN = "COALESCE(u.last_active_at, u.created_at)"
_REAL_ACCOUNT = "u.email NOT LIKE 'deleted:%'"


def due_for_warning(now: datetime | None = None, limit: int = MAX_WARNINGS_PER_RUN) -> list[str]:
    now = now or datetime.now(timezone.utc)
    ensure_schema()
    with get_conn() as c:
        return [r["email"] for r in _rows(c,
            f"SELECT u.email FROM users u WHERE {_REAL_ACCOUNT} "
            f"AND {_LAST_SEEN} < ? AND u.retention_warning_sent_at IS NULL "
            f"AND NOT {_PAID_HISTORY} ORDER BY {_LAST_SEEN} LIMIT ?",
            (_cutoff(INACTIVE_ACCOUNT_DAYS, now), int(limit)))]


def due_for_deletion(now: datetime | None = None,
                     limit: int = MAX_ACCOUNT_DELETIONS_PER_RUN) -> list[str]:
    """Warned at least 30 days ago and not seen since the warning."""
    now = now or datetime.now(timezone.utc)
    ensure_schema()
    with get_conn() as c:
        return [r["email"] for r in _rows(c,
            f"SELECT u.email FROM users u WHERE {_REAL_ACCOUNT} "
            f"AND u.retention_warning_sent_at IS NOT NULL "
            f"AND u.retention_warning_sent_at < ? "
            f"AND {_LAST_SEEN} < u.retention_warning_sent_at "
            f"AND {_LAST_SEEN} < ? "
            f"AND NOT {_PAID_HISTORY} ORDER BY u.retention_warning_sent_at LIMIT ?",
            (_cutoff(WARNING_GRACE_DAYS, now), _cutoff(INACTIVE_ACCOUNT_DAYS, now), int(limit)))]


def run(*, dry_run: bool = True, now: datetime | None = None,
        send_warning: Callable[[str], bool] | None = None,
        delete_account: Callable[[str], None] | None = None) -> dict:
    """Apply the schedule once. Returns counts per rule, never addresses.

    send_warning(email) -> bool and delete_account(email) are injected by the
    API (Brevo and the full account-deletion path incl. the Supabase identity)
    so this module never sends mail or calls the auth provider on its own.
    """
    now = now or datetime.now(timezone.utc)
    stamp = now.isoformat(timespec="seconds")
    ensure_schema()
    out: dict[str, object] = {"dry_run": dry_run, "at": stamp}

    legacy_where = ("(COALESCE(name, '') <> '' OR COALESCE(whatsapp, '') <> '' "
                    "OR COALESCE(state, '') <> '')")
    analytics_cut = _cutoff(ANALYTICS_EMAIL_DAYS, now)
    feedback_cut = _cutoff(FEEDBACK_DAYS, now)
    payment_cut = _cutoff(PAYMENT_RECORD_DAYS, now)
    payment_tables = (
        ("payment_transactions", "COALESCE(paid_at, created_at)"),
        ("payment_intents", "created_at"),
        ("payment_events", "first_received_at"),
        ("crypto_payments", "created_at"),
    )

    with get_conn() as c:
        out["legacy_contact_fields_cleared"] = _count(
            c, f"SELECT COUNT(*) AS n FROM users WHERE {legacy_where}")
        out["analytics_emails_removed"] = _count(
            c, "SELECT COUNT(*) AS n FROM analytics_events "
               "WHERE user_email IS NOT NULL AND created_at < ?", (analytics_cut,))
        out["feedback_deleted"] = _count(
            c, "SELECT COUNT(*) AS n FROM feedback WHERE created_at < ?", (feedback_cut,))
        payments = 0
        for table, col in payment_tables:
            payments += _count(c, f"SELECT COUNT(*) AS n FROM {table} WHERE {col} < ?", (payment_cut,))
        out["payment_records_deleted"] = payments

        if not dry_run:
            c.execute(f"UPDATE users SET name = '', whatsapp = '', state = '' WHERE {legacy_where}")
            c.execute("UPDATE analytics_events SET user_email = NULL "
                      "WHERE user_email IS NOT NULL AND created_at < ?", (analytics_cut,))
            c.execute("DELETE FROM feedback WHERE created_at < ?", (feedback_cut,))
            for table, col in payment_tables:
                c.execute(f"DELETE FROM {table} WHERE {col} < ?", (payment_cut,))

    to_warn = due_for_warning(now)
    to_delete = due_for_deletion(now)
    out["inactive_accounts_due_warning"] = len(to_warn)
    out["inactive_accounts_due_deletion"] = len(to_delete)
    warned = deleted = failed = 0
    if not dry_run:
        for email in to_warn:
            if send_warning is None or not send_warning(email):
                failed += 1
                continue  # not stamped, so the warning is retried next run
            with get_conn() as c:
                c.execute("UPDATE users SET retention_warning_sent_at = ? WHERE email = ?",
                          (stamp, email))
            warned += 1
        for email in to_delete:
            if delete_account is None:
                failed += 1
                continue
            try:
                delete_account(email)
                deleted += 1
            except Exception:
                failed += 1  # left in place and retried next run
    out["inactive_accounts_warned"] = warned
    out["inactive_accounts_deleted"] = deleted
    out["failures"] = failed
    return out

