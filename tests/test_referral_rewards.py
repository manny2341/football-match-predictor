"""Referral rewards: what an invite earns, once, and only for a real member.

Invite links were recorded from launch but nothing was ever given back
(`referrals.rewarded` was never set). Owner decision, 9 Nov 2026: 3 days of
Silver per friend who signs up and makes a first Match Predictor check, at
most 30 days a month; days are added to a dated paid plan; card
subscriptions are recorded only; the friend gets nothing extra.
"""
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor

import pytest

import nigeria.db as db
from nigeria.config import (
    REFERRAL_MONTHLY_CAP_DAYS, REFERRAL_REWARD_DAYS, REFERRAL_REWARD_TIER,
)
from nigeria.referral_rewards import referral_summary, reward_for_first_check

NOW = datetime(2026, 11, 9, 12, 0, tzinfo=timezone.utc)
INVITER = "steady@example.com"


@pytest.fixture
def inviter(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "t.db")
    db.ensure_schema()
    code, _ = db.create_user(name="Steady Manny", email=INVITER, whatsapp="")
    return code


def _friend(code: str, n: int = 1) -> str:
    email = f"friend{n}@example.com"
    db.create_user(name="", email=email, whatsapp="", referred_by=code)
    return email


def _user(email=INVITER) -> dict:
    return db.get_user_by_email(email)


def _set(email=INVITER, **cols):
    with db.get_conn() as c:
        for k, v in cols.items():
            c.execute(f"UPDATE users SET {k} = ? WHERE email = ?", (v, email))


def test_a_free_inviter_gets_silver_for_the_reward_days(inviter):
    result = reward_for_first_check(_friend(inviter), now=NOW)
    assert result["kind"] == f"{REFERRAL_REWARD_TIER}_{REFERRAL_REWARD_DAYS}d"
    u = _user()
    assert u["tier"] == REFERRAL_REWARD_TIER
    assert u["tier_expires_at"] == (NOW + timedelta(days=REFERRAL_REWARD_DAYS)).isoformat(timespec="seconds")
    # A grant, not a payment: no founding spot is consumed.
    assert u.get("locked_price_naira") is None


def test_each_friend_pays_once(inviter):
    friend = _friend(inviter)
    assert reward_for_first_check(friend, now=NOW)
    assert reward_for_first_check(friend, now=NOW + timedelta(hours=1)) is None
    assert _user()["tier_expires_at"] == (NOW + timedelta(days=REFERRAL_REWARD_DAYS)).isoformat(timespec="seconds")


def test_rewards_stack_on_an_active_grant(inviter):
    reward_for_first_check(_friend(inviter, 1), now=NOW)
    reward_for_first_check(_friend(inviter, 2), now=NOW + timedelta(hours=2))
    assert _user()["tier_expires_at"] == (NOW + timedelta(days=2 * REFERRAL_REWARD_DAYS)).isoformat(timespec="seconds")


def test_a_dated_paid_plan_is_extended_not_downgraded(inviter):
    ends = NOW + timedelta(days=10)
    _set(tier="diamond", tier_expires_at=ends.isoformat(timespec="seconds"))
    result = reward_for_first_check(_friend(inviter), now=NOW)
    assert result["kind"] == "extended_diamond"
    u = _user()
    assert u["tier"] == "diamond"
    assert u["tier_expires_at"] == (ends + timedelta(days=REFERRAL_REWARD_DAYS)).isoformat(timespec="seconds")


def test_a_card_subscription_is_recorded_not_touched(inviter):
    ends = (NOW + timedelta(days=10)).isoformat(timespec="seconds")
    _set(tier="gold", tier_expires_at=ends, paystack_subscription_code="SUB_x",
         paystack_subscription_status="active")
    result = reward_for_first_check(_friend(inviter), now=NOW)
    assert result["kind"] == "recorded_card"
    assert (_user()["tier"], _user()["tier_expires_at"]) == ("gold", ends)


def test_a_lapsed_paid_plan_is_treated_as_free(inviter):
    _set(tier="gold", tier_expires_at=(NOW - timedelta(days=2)).isoformat(timespec="seconds"))
    result = reward_for_first_check(_friend(inviter), now=NOW)
    assert result["tier"] == REFERRAL_REWARD_TIER
    assert _user()["tier"] == REFERRAL_REWARD_TIER


def test_the_monthly_cap(inviter):
    allowed = REFERRAL_MONTHLY_CAP_DAYS // REFERRAL_REWARD_DAYS
    for n in range(allowed):
        assert reward_for_first_check(_friend(inviter, n), now=NOW)["days"] == REFERRAL_REWARD_DAYS
    capped = reward_for_first_check(_friend(inviter, 99), now=NOW)
    assert capped["kind"] == "capped"
    # A new month starts a new allowance.
    nxt = reward_for_first_check(_friend(inviter, 100), now=datetime(2026, 12, 1, 9, tzinfo=timezone.utc))
    assert nxt["days"] == REFERRAL_REWARD_DAYS


def test_different_friends_cannot_race_past_the_monthly_cap(inviter):
    allowed = REFERRAL_MONTHLY_CAP_DAYS // REFERRAL_REWARD_DAYS
    for n in range(allowed - 1):
        reward_for_first_check(_friend(inviter, n), now=NOW)

    first = _friend(inviter, 90)
    second = _friend(inviter, 91)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(
            lambda email: reward_for_first_check(email, now=NOW),
            (first, second),
        ))

    assert sorted(result["kind"] for result in results) == [
        "capped",
        f"extended_{REFERRAL_REWARD_TIER}",
    ]
    assert referral_summary(inviter, now=NOW)["days_this_month"] \
        == REFERRAL_MONTHLY_CAP_DAYS


def test_a_channel_tag_rewards_nobody(inviter):
    db.create_user(name="", email="tagged@example.com", whatsapp="", referred_by="WACOMMUNITY")
    assert reward_for_first_check("tagged@example.com", now=NOW) is None


def test_no_reward_for_someone_who_was_not_referred(inviter):
    db.create_user(name="", email="walkin@example.com", whatsapp="")
    assert reward_for_first_check("walkin@example.com", now=NOW) is None


def test_the_reward_is_logged_as_a_grant(inviter):
    reward_for_first_check(_friend(inviter), now=NOW)
    with db.get_conn() as c:
        rows = c.execute(
            "SELECT user_email FROM analytics_events WHERE event_type = 'referral_reward'"
        ).fetchall()
    assert [r[0] for r in rows] == [INVITER]


def test_summary_counts_without_naming_friends(inviter):
    reward_for_first_check(_friend(inviter, 1), now=NOW)
    _friend(inviter, 2)   # joined, no check yet
    s = referral_summary(inviter, now=NOW)
    assert (s["joined"], s["qualified"], s["days_this_month"]) == (2, 1, REFERRAL_REWARD_DAYS)
    assert (s["reward_days"], s["monthly_cap_days"]) == (REFERRAL_REWARD_DAYS, REFERRAL_MONTHLY_CAP_DAYS)
    assert not any("@" in str(v) for v in s.values())


# --- through the API -------------------------------------------------------

def test_a_friends_first_signed_in_check_rewards_the_inviter(api, monkeypatch):
    client, m, sign_in = api
    code, _ = db.create_user(name="Steady Manny", email=INVITER, whatsapp="")
    sign_in("friend@example.com")
    h = {"Authorization": "Bearer t"}
    client.post("/auth/ensure_user", json={"referred_by": code}, headers=h)
    sent = []
    monkeypatch.setattr("nigeria.email._send", lambda to, subject, html, text: sent.append((to, subject)) or True)

    r = client.post("/predict", json={"league": "E0", "home": "Arsenal", "away": "Chelsea"}, headers=h)
    assert r.status_code == 200
    assert _user()["tier"] == REFERRAL_REWARD_TIER
    assert [to for to, _ in sent if "friend you invited" in _] == [INVITER]


def test_an_anonymous_check_rewards_nobody(api, net):
    client, m, _ = api
    code, _ = db.create_user(name="Steady Manny", email=INVITER, whatsapp="")
    client.post("/predict", json={"league": "E0", "home": "Arsenal", "away": "Chelsea"}, headers=net())
    assert _user()["tier"] != REFERRAL_REWARD_TIER


def test_referrals_me_is_the_members_own_counts(api):
    client, _, sign_in = api
    code, _ = db.create_user(name="Steady Manny", email=INVITER, whatsapp="")
    assert client.get("/referrals/me").status_code == 401
    sign_in(INVITER)
    body = client.get("/referrals/me", headers={"Authorization": "Bearer t"}).json()
    assert body["referral_code"] == code
    assert body["reward_days"] == REFERRAL_REWARD_DAYS and body["joined"] == 0


# --- the sign-in race ------------------------------------------------------

def test_an_invite_survives_another_authenticated_write_creating_the_account_first(api):
    client, _, sign_in = api
    code, _ = db.create_user(name="Steady Manny", email=INVITER, whatsapp="")
    sign_in("friend@example.com")
    h = {"Authorization": "Bearer t"}
    # Another authenticated write can win the race without the invite code.
    client.put("/preferences", json={}, headers=h)
    client.post("/auth/ensure_user", json={"referred_by": code}, headers=h)
    assert db.get_user_by_email("friend@example.com")["referred_by"] == code
    assert reward_for_first_check("friend@example.com")["inviter"] == INVITER


def test_a_late_code_cannot_claim_an_old_or_already_referred_account(inviter):
    from nigeria.db import attach_late_referral
    db.create_user(name="", email="old@example.com", whatsapp="")
    with db.get_conn() as c:
        c.execute("UPDATE users SET created_at = ? WHERE email = ?",
                  ("2026-01-01T00:00:00+00:00", "old@example.com"))
    assert attach_late_referral(email="old@example.com", referral_code=inviter) is False
    _friend(inviter, 7)
    other, _ = db.create_user(name="", email="other@example.com", whatsapp="")
    assert attach_late_referral(email="friend7@example.com", referral_code=other) is False
    assert attach_late_referral(email=INVITER, referral_code=inviter) is False, "self-referral"
    assert attach_late_referral(email="new@example.com", referral_code="WACOMMUNITY") is False


def test_referral_nudge_reads_the_rule_from_the_server():
    """The nudge under Predictor results and on Picks must not advertise a
    reward the server would not grant, nor promise the friend anything (the
    owner chose: inviter only)."""
    from pathlib import Path
    web = Path(__file__).resolve().parent.parent / "web"
    src = (web / "components" / "referral" / "ReferralNudge.tsx").read_text(encoding="utf-8")
    assert "/referrals/me" in src
    assert "summary.reward_days" in src and "summary.monthly_cap_days" in src
    assert "3 days" not in src and "30 days" not in src, "reward numbers typed into the copy"
    assert "both win" not in src.lower() and "your friend gets" not in src.lower()
    predictor = (web / "components" / "predict" / "Predictor.tsx").read_text(encoding="utf-8")
    picks = (web / "app" / "picks" / "PicksClient.tsx").read_text(encoding="utf-8")
    assert '<ReferralNudge placement="predictor" />' in predictor
    assert '<ReferralNudge placement="picks" />' in picks
