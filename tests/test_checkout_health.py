"""The hourly payments check: it must fail on the 20 Nov break and alert once."""
from datetime import datetime, timezone

import nigeria.checkout_health as ch
import nigeria.db as db

NOW = datetime(2026, 11, 30, 12, 0, tzinfo=timezone.utc)


class _R:
    def __init__(self, status, headers=None, payload=None):
        self.status_code, self.headers, self._p = status, headers or {}, payload

    def json(self):
        return self._p


def test_preflight_refusal_is_reported():
    bad = lambda url, **kw: _R(400, {"access-control-allow-origin": "https://bankerai.ng"})
    assert len(ch.check_preflight(get=bad)) == 2
    good = lambda url, **kw: _R(200, {"access-control-allow-origin": "https://bankerai.ng"})
    assert ch.check_preflight(get=good) == []


def test_the_real_api_preflight_passes(api):
    # The same request the check makes, against this app: must be 200 with
    # the header the web client sends (the 20 Nov regression).
    client, _m, _s = api
    get = lambda url, timeout, headers: client.options(url.split(".app", 1)[-1], headers=headers)
    assert ch.check_preflight(get=get) == []


def test_paystack_missing_key_and_bad_plan(monkeypatch):
    monkeypatch.delenv("PAYSTACK_SECRET_KEY", raising=False)
    assert "not set" in ch.check_paystack()[0]
    monkeypatch.setenv("PAYSTACK_SECRET_KEY", "sk_test")
    for t in ("SILVER", "GOLD", "DIAMOND"):
        monkeypatch.setenv(f"PAYSTACK_PLAN_{t}", f"PLN_{t}")
    ok = lambda url, headers, timeout: _R(200, payload={"status": True})
    assert ch.check_paystack(get=ok) == []
    bad = lambda url, headers, timeout: _R(404, payload={"status": False})
    assert len(ch.check_paystack(get=bad)) == 3


def _view(email, when, path="/subscribe/silver"):
    with db.get_conn() as c:
        c.execute("INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
                  "VALUES (?, 'client_page_view', ?, ?)", (email, '{"path":"%s"}' % path, when))


def test_visits_without_checkouts(api):
    for i in range(3):
        _view(f"p{i}@example.com", "2026-11-30T10:00:00+00:00")
    assert len(ch.check_visits_without_checkouts(NOW)) == 1
    with db.get_conn() as c:
        c.execute("INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
                  "VALUES ('p0@example.com', 'paystack_checkout_initiated', '{}', '2026-11-30T09:00:00+00:00')")
    assert ch.check_visits_without_checkouts(NOW) == []


def test_alerts_once_per_day_for_the_same_problem(api, monkeypatch):
    monkeypatch.setattr(ch, "check_preflight", lambda: ["pre-check refused"])
    monkeypatch.setattr(ch, "check_paystack", lambda: [])
    monkeypatch.setattr(ch, "check_prices", lambda: [])
    monkeypatch.setattr(ch, "check_visits_without_checkouts", lambda now=None: [])
    sent = []
    out = ch.run_checkout_health(now=NOW, sender=lambda **kw: sent.append(kw) or True)
    assert out["ok"] is False and out["alert"] == "sent" and len(sent) == 1
    again = ch.run_checkout_health(now=NOW, sender=lambda **kw: sent.append(kw) or True)
    assert again["alert"] == "skipped" and len(sent) == 1


def test_healthy_run_sends_nothing(api, monkeypatch):
    for name in ("check_preflight", "check_paystack", "check_prices"):
        monkeypatch.setattr(ch, name, lambda: [])
    monkeypatch.setattr(ch, "check_visits_without_checkouts", lambda now=None: [])
    out = ch.run_checkout_health(now=NOW, sender=lambda **kw: 1 / 0)
    assert out == {"ok": True, "problems": [], "alert": "not_needed"}
