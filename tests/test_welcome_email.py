"""Every new account gets one welcome email, and batch mail leaves room for sign-in codes.

Until 9 Nov 2026 only the /signup form and /auth/on_signin sent a welcome.
/auth/ensure_user, which the web session hook and the mobile app call, created
the account silently, so anyone who signed in with a typed code (never touching
the web callback) or from the app got no email at all. The welcome itself still
said "you're on the waitlist", and its HTML and text halves disagreed about the
free allowance.
"""
import re
from pathlib import Path

import pytest

from nigeria import email
from nigeria.config import COMMUNITY_LINK, TIERS

ROOT = Path(__file__).resolve().parent.parent
H = {"Authorization": "Bearer t"}


@pytest.fixture
def welcomes(api, monkeypatch):
    client, m, sign_in = api
    sent: list[str] = []
    monkeypatch.setattr(m, "email_welcome",
                        lambda *, to_email, name="", referral_code=None: sent.append(to_email) or True)
    return client, m, sign_in, sent


def test_ensure_user_sends_the_welcome_once(welcomes):
    client, _, sign_in, sent = welcomes
    sign_in("steady@example.com")
    assert client.post("/auth/ensure_user", json={}, headers=H).json()["created"] is True
    client.post("/auth/ensure_user", json={}, headers=H)
    assert sent == ["steady@example.com"]


def test_on_signin_after_ensure_user_does_not_send_a_second(welcomes):
    client, _, sign_in, sent = welcomes
    sign_in("steady@example.com")
    client.post("/auth/ensure_user", json={}, headers=H)
    client.post("/auth/on_signin", json={"email": "steady@example.com"}, headers=H)
    assert sent == ["steady@example.com"]


def test_on_signin_first_still_sends_once(welcomes):
    client, _, sign_in, sent = welcomes
    sign_in("manny@example.com")
    assert client.post("/auth/on_signin", json={"email": "manny@example.com"},
                       headers=H).json()["is_new"] is True
    client.post("/auth/ensure_user", json={}, headers=H)
    assert sent == ["manny@example.com"]


def test_a_failed_send_is_not_marked_sent(api, monkeypatch):
    _, m, _ = api
    monkeypatch.setattr(m, "email_welcome", lambda **k: False)
    assert m.send_welcome_once(email="steady@example.com") is False
    sent: list[str] = []
    monkeypatch.setattr(m, "email_welcome", lambda **k: sent.append(k["to_email"]) or True)
    # A failed delivery is retryable; a sent one is not.
    assert m.send_welcome_once(email="steady@example.com") is True
    assert m.send_welcome_once(email="steady@example.com") is False
    assert sent == ["steady@example.com"]


def test_welcome_copy_reads_the_allowances_and_quotes_no_price(monkeypatch):
    captured = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        subject=subject, html=html, text=text) or True)
    assert email.send_welcome(to_email="steady@example.com", name="Steady Manny",
                              referral_code="ABC123")
    free = TIERS["Free"]
    for body in (captured["html"], captured["text"]):
        assert "waitlist" not in body.lower()
        assert f"{free['picks_per_day']} top picks" in body
        assert f"{free['predicts_per_day']} Match Predictor checks" in body
        assert COMMUNITY_LINK in body
        assert "/pricing" in body
        # Prices move with the founding offer; the email links, it never quotes.
        assert not re.search(r"₦\s?\d", body)
    assert "waitlist" not in captured["subject"].lower()


def test_community_link_matches_the_site():
    ts = (ROOT / "web" / "lib" / "whatsapp.ts").read_text(encoding="utf-8")
    assert f'export const COMMUNITY_LINK = "{COMMUNITY_LINK}";' in ts


# --- the sign-in reserve ---------------------------------------------------

@pytest.fixture
def bulk(monkeypatch):
    sent: list[str] = []
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: sent.append(to) or True)
    monkeypatch.setattr(email, "_budget_cache", None)
    monkeypatch.delenv("EMAIL_SIGNIN_RESERVE", raising=False)
    return sent


def test_batch_mail_is_held_when_the_reserve_is_reached(bulk, monkeypatch):
    monkeypatch.setattr(email, "daily_sends_left", lambda: 100)
    assert email._send_bulk("a@example.com", "s", "h", "t") is False
    assert bulk == []


def test_batch_mail_goes_out_above_the_reserve(bulk, monkeypatch):
    monkeypatch.setattr(email, "daily_sends_left", lambda: 101)
    assert email._send_bulk("a@example.com", "s", "h", "t") is True
    assert bulk == ["a@example.com"]


def test_batch_mail_goes_out_when_the_limit_is_unknown(bulk, monkeypatch):
    monkeypatch.setattr(email, "daily_sends_left", lambda: None)
    assert email._send_bulk("a@example.com", "s", "h", "t") is True


def test_account_mail_is_never_held(bulk, monkeypatch):
    monkeypatch.setattr(email, "daily_sends_left", lambda: 0)
    assert email.send_welcome(to_email="a@example.com") is True
    assert email.send_weekly_recap(to_email="b@example.com", settled=3, wins=2, losses=1) is False
    assert bulk == ["a@example.com"]


class _Resp:
    def __init__(self, ok, payload=None, status=200):
        self.ok, self._p, self.status_code = ok, payload, status

    def json(self):
        return self._p


def test_daily_sends_left_reads_the_brevo_send_limit(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-test")
    monkeypatch.setattr(email, "_budget_cache", None)
    calls = []

    def fake_get(url, headers, timeout):
        calls.append(url)
        return _Resp(True, {"plan": [{"type": "free", "credits": 294, "creditsType": "sendLimit"}]})

    monkeypatch.setattr(email.requests, "get", fake_get)
    assert email.daily_sends_left() == 294
    assert email.daily_sends_left() == 294
    assert len(calls) == 1, "the account read is cached"
    email._note_bulk_send()
    assert email.daily_sends_left() == 293


@pytest.mark.parametrize("response", [
    _Resp(False, None, 401),
    _Resp(True, {"plan": [{"type": "payAsYouGo", "credits": 5000, "creditsType": "sendLimit_x"}]}),
    RuntimeError("network down"),
])
def test_daily_sends_left_fails_open(monkeypatch, response):
    monkeypatch.setenv("BREVO_API_KEY", "xkeysib-test")
    monkeypatch.setattr(email, "_budget_cache", None)

    def fake_get(url, headers, timeout):
        if isinstance(response, Exception):
            raise response
        return response

    monkeypatch.setattr(email.requests, "get", fake_get)
    assert email.daily_sends_left() is None
