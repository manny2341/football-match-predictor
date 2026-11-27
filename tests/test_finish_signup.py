"""Day-one "finish signing up" reminder (nigeria/finish_signup.py).

The email says "this is the only reminder we'll send", and the 23 Nov one-off
promised its 119 recipients that nobody would write again. These tests pin
both promises, the 24-72 hour window, the bounce filter, the cap, the
sign-in reserve, and that a dry run writes nothing.
"""
from datetime import datetime, timedelta, timezone

import pytest

from nigeria import finish_signup as fs
from nigeria.db import ensure_schema, get_conn

NOW = datetime(2030, 3, 5, 9, 0, tzinfo=timezone.utc)


def _iso(hours_ago: float) -> str:
    return (NOW - timedelta(hours=hours_ago)).isoformat().replace("+00:00", "Z")


def _auth(email: str, *, hours_ago: float, confirmed: bool = False,
          resent_hours_ago: float | None = None) -> dict:
    return {
        "email": email,
        "created_at": _iso(hours_ago),
        "confirmation_sent_at": _iso(resent_hours_ago if resent_hours_ago is not None else hours_ago),
        "email_confirmed_at": _iso(1) if confirmed else None,
    }


def _run(users, sent, *, now=NOW, dry_run=False, ok=True, left=250, limit=fs.MAX_PER_RUN):
    def sender(**kw):
        sent.append(kw)
        return ok
    return fs.run_finish_signup_reminders(
        dry_run=dry_run, now=now, users=users, sender=sender,
        sends_left=lambda: left, limit=limit,
    )


def _status(email: str):
    with get_conn() as c:
        row = c.execute(
            "SELECT status FROM notification_deliveries WHERE user_email = ? AND kind = ?",
            (email, fs.KIND),
        ).fetchone()
    return row[0] if row else None


@pytest.fixture
def db(api, monkeypatch):
    ensure_schema()
    monkeypatch.setattr(fs, "suppressed_hashes", lambda: frozenset())
    return api


def test_only_unconfirmed_sign_ups_24_to_72_hours_old(db):
    users = [
        _auth("day1@example.com", hours_ago=30),
        _auth("day3@example.com", hours_ago=70),
        _auth("too-new@example.com", hours_ago=10),
        _auth("too-old@example.com", hours_ago=24 * 10),
        _auth("finished@example.com", hours_ago=30, confirmed=True),
        # Started long ago, asked for a fresh code yesterday: counts from the code.
        _auth("retried@example.com", hours_ago=24 * 40, resent_hours_ago=26),
        # Started yesterday, still asking for codes an hour ago: not yet.
        _auth("trying@example.com", hours_ago=30, resent_hours_ago=1),
    ]
    sent: list[dict] = []
    result = _run(users, sent)
    assert sorted(kw["to_email"] for kw in sent) == [
        "day1@example.com", "day3@example.com", "retried@example.com",
    ]
    assert result["sent"] == 3 and result["failed"] == 0


def test_sent_once_ever_even_when_they_try_again(db):
    sent: list[dict] = []
    _run([_auth("once@example.com", hours_ago=30)], sent)
    # Same person asks for a new code a month later and leaves it again.
    later = NOW + timedelta(days=30)
    again = [{"email": "once@example.com", "created_at": _iso(30),
              "confirmation_sent_at": (later - timedelta(hours=30)).isoformat()}]
    result = _run(again, sent, now=later)
    assert len(sent) == 1
    assert result["already_sent"] == 1 and result["sent"] == 0
    assert _status("once@example.com") == "sent"


def test_the_23_november_list_is_never_emailed(db, monkeypatch):
    monkeypatch.setattr(
        fs, "suppressed_hashes", lambda: frozenset({fs.email_hash("Promised@Example.com")}),
    )
    sent: list[dict] = []
    result = _run([_auth("promised@example.com", hours_ago=30),
                   _auth("new@example.com", hours_ago=30)], sent)
    assert [kw["to_email"] for kw in sent] == ["new@example.com"]
    assert result["suppressed"] == 1
    assert _status("promised@example.com") is None


def test_the_real_suppression_file_holds_the_119_hashes():
    fs.suppressed_hashes.cache_clear()
    hashes = fs.suppressed_hashes()
    assert len(hashes) == 119
    assert all(len(h) == 64 and int(h, 16) >= 0 for h in hashes)
    assert "@" not in fs.SUPPRESSED_FILE.read_text()  # hashes only, never addresses


@pytest.mark.parametrize("email", [
    "someone@gmail", "someone@gmail.co", "someone@gmail.con", "someone@gmail.comm",
    "someone@gamil.com", "someone@hmail.com", "394543@chukws", "someone@gmail.c0m",
])
def test_typo_addresses_are_not_sent(email):
    assert not fs.looks_deliverable(email)


@pytest.mark.parametrize("email", [
    "someone@gmail.com", "someone@yahoo.com", "someone@hotmail.co.uk", "someone@email.com",
])
def test_real_addresses_are_sent(email):
    assert fs.looks_deliverable(email)


def test_dry_run_writes_nothing_and_sends_nothing(db):
    sent: list[dict] = []
    result = _run([_auth("dry@example.com", hours_ago=30)], sent, dry_run=True)
    assert sent == [] and result["due"] == 1 and result["dry_run"] is True
    assert _status("dry@example.com") is None
    # The real run afterwards still sends.
    _run([_auth("dry@example.com", hours_ago=30)], sent)
    assert [kw["to_email"] for kw in sent] == ["dry@example.com"]


def test_cap_applies_after_filtering_oldest_attempt_first(db):
    users = [_auth(f"u{i}@example.com", hours_ago=30 + i) for i in range(5)]
    users.append(_auth("finished@example.com", hours_ago=71, confirmed=True))
    sent: list[dict] = []
    result = _run(users, sent, limit=2)
    # u4 and u3 asked longest ago, so they are closest to leaving the window.
    assert [kw["to_email"] for kw in sent] == ["u4@example.com", "u3@example.com"]
    assert result["deferred"] == 3


def test_a_failed_send_is_retried_next_run(db):
    sent: list[dict] = []
    first = _run([_auth("bounce@example.com", hours_ago=30)], sent, ok=False)
    assert first["failed"] == 1 and _status("bounce@example.com") == "failed"
    second = _run([_auth("bounce@example.com", hours_ago=30)], sent,
                  now=NOW + timedelta(hours=24))
    assert second["sent"] == 1 and _status("bounce@example.com") == "sent"


def test_held_while_sign_in_codes_need_the_allowance(db):
    sent: list[dict] = []
    result = _run([_auth("wait@example.com", hours_ago=30)], sent, left=100)
    assert sent == [] and result["held_for_signin_codes"] is True
    assert _status("wait@example.com") is None  # nothing claimed: tomorrow can still send


def test_started_on_is_the_lagos_date():
    # 23:30 UTC on 4 Mar is 00:30 on 5 Mar in Lagos.
    assert fs._started_on(datetime(2030, 3, 4, 23, 30, tzinfo=timezone.utc)) == "Tue 5 Mar"


class _Resp:
    def __init__(self, status, users):
        self.status_code = status
        self._users = users

    def json(self):
        return {"users": self._users}


class _Session:
    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def get(self, url, params, headers, timeout):
        self.calls.append(params["page"])
        return self.pages[params["page"] - 1]


def test_fetch_pages_through_every_auth_user(monkeypatch):
    monkeypatch.setattr(fs, "_PER_PAGE", 2)
    session = _Session([_Resp(200, [{}, {}]), _Resp(200, [{}, {}]), _Resp(200, [{}])])
    users = fs.fetch_auth_users(supabase_url="https://x.supabase.co", service_key="k",
                                session=session)
    assert len(users) == 5 and session.calls == [1, 2, 3]


def test_fetch_fails_loudly_never_returns_an_empty_day():
    with pytest.raises(RuntimeError):
        fs.fetch_auth_users(supabase_url="https://x.supabase.co", service_key="k",
                            session=_Session([_Resp(500, [])]))
    with pytest.raises(fs.FinishSignupUnavailable):
        fs.fetch_auth_users(supabase_url="", service_key="")


def test_email_copy_points_at_login_and_makes_no_claims(monkeypatch):
    from nigeria import email as mail

    captured = {}
    monkeypatch.setattr(mail, "_send_bulk",
                        lambda to, subject, html, text: captured.update(
                            to=to, subject=subject, html=html, text=text) or True)
    assert mail.send_finish_signup_reminder(to_email="steady@example.com", started_on="Tue 5 Mar")
    assert f"{mail.SITE_URL}/login" in captured["html"] and f"{mail.SITE_URL}/login" in captured["text"]
    assert "only reminder" in captured["text"] and "Tue 5 Mar" in captured["text"]
    assert "%" not in captured["text"] and "₦" not in captured["text"]
    assert "steady@example.com" not in captured["html"]  # nothing personal in the body or link


def test_admin_endpoint_needs_the_token_defaults_to_dry_run_and_returns_counts(db, monkeypatch):
    client, _m, _sign_in = db
    monkeypatch.setenv("ADMIN_TOKEN", "finish-token")
    monkeypatch.setattr(fs, "fetch_auth_users",
                        lambda: [_auth("count-only@example.com", hours_ago=30)])
    assert client.post("/admin/send_finish_signup_reminders").status_code == 401
    r = client.post("/admin/send_finish_signup_reminders",
                    headers={"X-Admin-Token": "finish-token"})
    assert r.status_code == 200
    body = r.json()
    assert body["dry_run"] is True and body["sent"] == 0
    assert "count-only@example.com" not in r.text
    assert _status("count-only@example.com") is None


def test_admin_endpoint_reports_a_dead_source_instead_of_zero(db, monkeypatch):
    client, _m, _sign_in = db
    monkeypatch.setenv("ADMIN_TOKEN", "finish-token")

    def boom():
        raise RuntimeError("Supabase admin users returned 500")

    monkeypatch.setattr(fs, "fetch_auth_users", boom)
    r = client.post("/admin/send_finish_signup_reminders",
                    headers={"X-Admin-Token": "finish-token"})
    assert r.status_code == 502
