"""Day-one reminder for a sign-up that was started and never finished.

Why: on 23 Nov 2026 Supabase held 142 sign-ups older than a day that had asked
for a code and never entered it, 2 days to 4 months old. A one-off reminder
went to the 119 deliverable addresses and, by 27 Nov, none of them had come
back. A reminder months later reaches nobody, so this one goes out once, a
day after the person last asked for a code, while the attempt is fresh.

Who gets it — every rule is applied before the per-run cap:
- a Supabase Auth user whose email is still unconfirmed (no app account exists
  until it is, so the auth list is the only place these people appear)
- whose last code request (created_at, confirmation_sent_at or
  recovery_sent_at, whichever is latest) is 24 to 72 hours old. The upper
  bound lets a missed daily run catch up without reaching back to old sign-ups.
- whose address looks deliverable (a typo'd domain bounces and costs sender
  reputation that sign-in codes depend on)
- who is not on the 23 Nov list, because that email promised not to write
  again (finish_signup_suppressed.txt, hashes only)
- who has never been sent this reminder. A sent row in notification_deliveries
  (kind finish_signup, key "once") is permanent, so the email's "this is the
  only reminder we'll send" holds even if the person tries again next month.

It is batch mail: it does nothing while the Brevo sign-in reserve is low,
since a missing sign-in code loses a visitor and a late reminder loses nothing.
Counts only ever leave this module, never addresses.
"""
from __future__ import annotations

import hashlib
import os
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Iterable
from zoneinfo import ZoneInfo

import requests

KIND = "finish_signup"
DEDUPE_KEY = "once"
MIN_AGE = timedelta(hours=24)
MAX_AGE = timedelta(hours=72)
MAX_PER_RUN = 25
_PER_PAGE = 1000
_MAX_PAGES = 50
_LAGOS = ZoneInfo("Africa/Lagos")
SUPPRESSED_FILE = Path(__file__).with_name("finish_signup_suppressed.txt")

# Domains seen mistyped in real unfinished sign-ups (gamil.com, gmil.com,
# hmail.com), plus the near-misses of gmail.com handled in looks_deliverable.
_TYPO_DOMAINS = frozenset({
    "gamil.com", "gmial.com", "gmil.com", "gmai.com", "gmal.com", "gnail.com",
    "hmail.com", "yahooo.com", "yaho.com", "yhoo.com", "outlok.com", "hotmial.com",
})


class FinishSignupUnavailable(RuntimeError):
    """The Supabase admin settings are missing, so no one can be selected."""


def _parse_ts(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def last_attempt_at(user: dict[str, Any]) -> datetime | None:
    """When this person last asked for a code (or first signed up)."""
    stamps = [
        _parse_ts(user.get(field))
        for field in ("created_at", "confirmation_sent_at", "recovery_sent_at")
    ]
    stamps = [s for s in stamps if s is not None]
    return max(stamps) if stamps else None


def looks_deliverable(email: str) -> bool:
    """False for addresses that would bounce: no dot in the domain, a letter
    stuck on the TLD (gmail.comm), or a known typo of a big provider."""
    local, sep, domain = email.strip().lower().rpartition("@")
    if not sep or not local or not domain or " " in email:
        return False
    labels = domain.split(".")
    if len(labels) < 2 or any(not label for label in labels):
        return False
    tld = labels[-1]
    if not tld.isalpha() or len(tld) < 2:
        return False
    if domain in _TYPO_DOMAINS:
        return False
    # gmail.co, gmail.con, gmail.comm, gmail.vom ... are all gmail.com typed wrong.
    if labels[0] == "gmail" and domain != "gmail.com":
        return False
    return True


def email_hash(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode()).hexdigest()


@lru_cache(maxsize=1)
def suppressed_hashes() -> frozenset[str]:
    """The 23 Nov list. A missing file is an error, not an empty list: an empty
    list would quietly break the promise made to those 119 people."""
    lines = SUPPRESSED_FILE.read_text().splitlines()
    return frozenset(
        line.strip() for line in lines if line.strip() and not line.startswith("#")
    )


def fetch_auth_users(
    *, supabase_url: str | None = None, service_key: str | None = None,
    session: Any = requests,
) -> list[dict[str, Any]]:
    """Every Supabase Auth user, via the admin API. Raises on any failure: a
    dead admin API must not look like a day with no unfinished sign-ups."""
    url = (supabase_url or os.getenv("SUPABASE_URL")
           or os.getenv("NEXT_PUBLIC_SUPABASE_URL") or "").rstrip("/")
    key = service_key or os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
    if not url or not key:
        raise FinishSignupUnavailable("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set")
    if not url.startswith("https://"):
        raise FinishSignupUnavailable("SUPABASE_URL must be https")

    users: list[dict[str, Any]] = []
    for page in range(1, _MAX_PAGES + 1):
        response = session.get(
            f"{url}/auth/v1/admin/users",
            params={"page": page, "per_page": _PER_PAGE},
            headers={"apikey": key, "Authorization": f"Bearer {key}"},
            timeout=20,
        )
        if not 200 <= response.status_code < 300:
            raise RuntimeError(f"Supabase admin users returned {response.status_code}")
        batch = (response.json() or {}).get("users") or []
        users.extend(batch)
        if len(batch) < _PER_PAGE:
            return users
    raise RuntimeError(f"Supabase admin users did not end within {_MAX_PAGES} pages")


def select_candidates(
    users: Iterable[dict[str, Any]], *, now: datetime,
    suppressed: frozenset[str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Apply every rule except "already sent". Oldest attempt first, so a
    capped run serves the people closest to leaving the window."""
    suppressed = suppressed_hashes() if suppressed is None else suppressed
    counts = {"unconfirmed_in_window": 0, "suppressed": 0, "undeliverable": 0}
    chosen: dict[str, dict[str, Any]] = {}
    for user in users:
        email = (user.get("email") or "").strip().lower()
        if not email or user.get("email_confirmed_at") or user.get("confirmed_at"):
            continue
        attempt = last_attempt_at(user)
        if attempt is None or not (now - MAX_AGE <= attempt <= now - MIN_AGE):
            continue
        counts["unconfirmed_in_window"] += 1
        if email_hash(email) in suppressed:
            counts["suppressed"] += 1
            continue
        if not looks_deliverable(email):
            counts["undeliverable"] += 1
            continue
        started = _parse_ts(user.get("created_at")) or attempt
        chosen[email] = {"email": email, "attempt": attempt, "started": started}
    ordered = sorted(chosen.values(), key=lambda c: c["attempt"])
    return ordered, counts


def _already_sent(emails: list[str]) -> set[str]:
    """Read-only: which of these addresses already have a sent reminder."""
    if not emails:
        return set()
    from nigeria.db import IS_POSTGRES, ensure_schema, get_conn

    ensure_schema()
    placeholders = ",".join("?" for _ in emails)
    with get_conn() as c:
        rows = c.execute(
            "SELECT user_email FROM notification_deliveries "
            f"WHERE kind = ? AND dedupe_key = ? AND status = 'sent' AND user_email IN ({placeholders})",
            (KIND, DEDUPE_KEY, *emails),
        ).fetchall()
    out = set()
    for row in rows:
        data = row._d if IS_POSTGRES and hasattr(row, "_d") else dict(row)
        out.add(str(data["user_email"]))
    return out


def _started_on(started: datetime) -> str:
    local = started.astimezone(_LAGOS)
    return f"{local.strftime('%a')} {local.day} {local.strftime('%b')}"


def run_finish_signup_reminders(
    *, dry_run: bool = True, now: datetime | None = None,
    users: list[dict[str, Any]] | None = None,
    sender: Callable[..., bool] | None = None,
    sends_left: Callable[[], int | None] | None = None,
    limit: int = MAX_PER_RUN,
) -> dict[str, Any]:
    """Select and (unless dry_run) send. Returns counts only.

    dry_run writes nothing: no delivery claims and no email, so it can be run
    against production to see what a real run would do.
    """
    from nigeria import email as mail
    from nigeria.db import claim_notification_delivery, finish_notification_delivery

    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    auth_users = fetch_auth_users() if users is None else users
    candidates, counts = select_candidates(auth_users, now=current)
    sent_before = _already_sent([c["email"] for c in candidates])
    due = [c for c in candidates if c["email"] not in sent_before]
    result: dict[str, Any] = {
        "dry_run": dry_run,
        **counts,
        "already_sent": len(sent_before),
        "due": len(due),
        "sent": 0,
        "failed": 0,
        "deferred": max(0, len(due) - limit),
        "held_for_signin_codes": False,
    }
    if dry_run or not due:
        return result

    left = (sends_left or mail.daily_sends_left)()
    if left is not None and left <= mail._signin_reserve():
        # Nothing is claimed, so tomorrow's run picks these people up while
        # they are still inside the window.
        result["held_for_signin_codes"] = True
        result["deferred"] = len(due)
        return result

    send = sender or mail.send_finish_signup_reminder
    for candidate in due[:limit]:
        email = candidate["email"]
        attempt_id = claim_notification_delivery(
            email=email, kind=KIND, dedupe_key=DEDUPE_KEY, now=current,
        )
        if not attempt_id:
            result["already_sent"] += 1
            continue
        error = ""
        try:
            ok = bool(send(to_email=email, started_on=_started_on(candidate["started"])))
        except Exception as exc:  # recorded as failed, retried by the next run
            ok = False
            error = type(exc).__name__
        finish_notification_delivery(
            email=email, kind=KIND, dedupe_key=DEDUPE_KEY, attempt_id=attempt_id,
            sent=ok, error=error or "provider_rejected", now=current,
        )
        result["sent" if ok else "failed"] += 1
    return result
