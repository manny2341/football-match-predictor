"""The one-off Free-to-Silver offer email (nigeria/offers.py), Dec 2026.

Pins the promises the privacy notice now makes about offer emails: only
recently active Free accounts, never twice, never after an opt-out, an
unsubscribe link in every copy that carries no address, and no result
claims in the copy.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import re

import pytest

from nigeria import offers
from nigeria.db import create_user, get_conn

NOW = datetime(2030, 3, 5, 9, 0, tzinfo=timezone.utc)
ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def db(api, monkeypatch):
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    return api


def _user(email, *, days_ago=5, tier="free", expired_days_ago=None, name="Steady Manny"):
    create_user(name=name, email=email, whatsapp="", tier=tier)
    with get_conn() as c:
        c.execute("UPDATE users SET last_active_at = ?, tier_expires_at = ? WHERE email = ?", (
            (NOW - timedelta(days=days_ago)).isoformat(),
            (NOW - timedelta(days=expired_days_ago)).isoformat() if expired_days_ago is not None else None,
            email,
        ))
        return c.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()[0]


def _run(sent, *, dry_run=False, left=250, ok=True, limit=offers.MAX_PER_RUN):
    def sender(**kw):
        sent.append(kw)
        return ok
    return offers.run_free_to_silver_offer(
        dry_run=dry_run, now=NOW, sender=sender, sends_left=lambda: left, limit=limit)


def test_only_recently_active_free_accounts(db):
    _user("active@example.com")
    _user("stale@example.com", days_ago=200)
    _user("silver@example.com", tier="silver")
    _user("lapsed@example.com", expired_days_ago=10)        # gets the win-back instead
    _user("long-lapsed@example.com", expired_days_ago=60)
    _user("typo@gmail.con")
    sent: list[dict] = []
    res = _run(sent)
    assert sorted(s["to_email"] for s in sent) == ["active@example.com", "long-lapsed@example.com"]
    assert res["sent"] == 2 and res["recently_paid"] == 1 and res["undeliverable"] == 1
    assert sent[0]["first_name"] == "Steady"


def test_dry_run_writes_nothing_and_sends_nothing(db):
    _user("active@example.com")
    sent: list[dict] = []
    res = _run(sent, dry_run=True)
    assert res["due"] == 1 and res["sent"] == 0 and sent == []
    with get_conn() as c:
        assert c.execute("SELECT COUNT(*) FROM notification_deliveries").fetchone()[0] == 0


def test_never_twice(db):
    _user("active@example.com")
    first: list[dict] = []
    second: list[dict] = []
    _run(first)
    res = _run(second)
    assert len(first) == 1 and second == []
    assert res["already_sent"] == 1 and res["due"] == 0


def test_holds_for_sign_in_codes_and_respects_the_budget(db, monkeypatch):
    for i in range(5):
        _user(f"u{i}@example.com")
    monkeypatch.setenv("EMAIL_SIGNIN_RESERVE", "100")
    held: list[dict] = []
    res = _run(held, left=100)
    assert held == [] and res["held_for_signin_codes"] and res["deferred"] == 5
    some: list[dict] = []
    res = _run(some, left=103)
    assert len(some) == 3 and res["deferred"] == 2


def test_links_carry_no_address_and_the_unsubscribe_works(db):
    client, _m, _sign_in = db
    uid = _user("active@example.com")
    sent: list[dict] = []
    _run(sent)
    page, one_click = sent[0]["unsubscribe_url"], sent[0]["one_click_url"]
    assert "@" not in page and "example" not in page and "@" not in one_click
    assert page.startswith("https://bankerai.ng/unsubscribe?u=")

    assert client.post(f"/offers/unsubscribe?u={uid}&t=wrong").status_code == 403
    token = re.search(r"t=([0-9a-f]+)", page).group(1)
    assert client.post(f"/offers/unsubscribe?u={uid}&t={token}").json() == {"ok": True}
    # Idempotent, and the person is never selected again.
    assert client.post(f"/offers/unsubscribe?u={uid}&t={token}").json() == {"ok": True}
    with get_conn() as c:
        c.execute("DELETE FROM notification_deliveries")
    again: list[dict] = []
    res = _run(again)
    assert again == [] and res["opted_out"] == 1


def test_no_signing_key_no_mail(db, monkeypatch):
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    _user("active@example.com")
    with pytest.raises(offers.OffersUnavailable):
        _run([])


def test_email_is_plan_facts_with_an_unsubscribe(monkeypatch):
    from nigeria import email as mail
    captured = {}
    monkeypatch.setattr(mail, "_send", lambda to, subject, html, text, headers=None:
                        captured.update(subject=subject, html=html, text=text, headers=headers) or True)
    assert mail.send_free_to_silver_offer(
        to_email="a@example.com", first_name="", silver_price=1500, silver_list_price=3000,
        week_price=500, week_days=7, founding_open=True,
        unsubscribe_url="https://bankerai.ng/unsubscribe?u=1&t=x",
        one_click_url="https://api.example/offers/unsubscribe?u=1&t=x")
    body = captured["html"] + captured["text"]
    assert "₦500" in body and "₦1,500/mo" in body and "₦3,000" in body
    assert "Hi there," in body
    assert "unsubscribe?u=1&t=x" in captured["html"] and "unsubscribe?u=1&t=x" in captured["text"]
    assert captured["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert not re.search(r"hit rate|win rate|\d+% of|sure win|guarantee", body, re.I)


def test_admin_endpoint_dry_runs_by_default(db):
    client, _m, _ = db
    _user("active@example.com")
    r = client.post("/admin/send_free_to_silver", headers={"X-Admin-Token": "test-admin-token"})
    assert r.status_code == 200 and r.json()["dry_run"] is True
    assert client.post("/admin/send_free_to_silver").status_code == 401


def test_privacy_notice_covers_offer_emails():
    src = (ROOT / "web/app/privacy/page.tsx").read_text(encoding="utf-8")
    assert "Plan offers" in src and "Don&apos;t send me offers like this" in src
