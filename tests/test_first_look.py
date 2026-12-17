"""First look: the first match a new visitor opens shows every market, so they
can see what a paid plan holds before paying. The server decides it from the
caller's own history, once per identity.
"""
import pytest

import api.main as main_mod
import nigeria.db as db

# The real wrapper, captured before the shared fixture switches it off.
REAL_FIRST_LOOK = main_mod._first_look


def _predict(client, home, away, headers, league="E0"):
    return client.post("/predict", json={"league": league, "home": home, "away": away},
                       headers=headers)


@pytest.fixture
def first_look(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m, "_first_look", REAL_FIRST_LOOK)
    return client, m, sign_in


def test_a_new_visitors_first_match_shows_every_market(first_look):
    client, m, sign_in = first_look
    d = _predict(client, "Arsenal", "Chelsea", {"X-Forwarded-For": "197.212.1.1"}).json()
    assert d["first_look"] is True
    assert d["markets"]["btts_yes"] > 0
    assert "markets_locked" not in d
    # Diamond's correct-score grid stays Diamond's.
    assert "score_breakdown" not in d
    # An ordinary check otherwise: it uses one of the day's analyses.
    assert d["used_today"] == 1


def test_only_the_first_match_and_it_stays_open_when_reopened(first_look):
    client, m, sign_in = first_look
    h = {"X-Forwarded-For": "197.212.1.2"}
    assert _predict(client, "Arsenal", "Chelsea", h).json()["first_look"] is True
    second = _predict(client, "Hull", "Man United", h).json()
    assert second["first_look"] is False
    assert second["markets_locked"] is True and "markets" not in second
    again = _predict(client, "Arsenal", "Chelsea", h).json()
    assert again["first_look"] is True and again["markets"]
    assert again["used_today"] == 2, "reopening the first match costs nothing more"


def test_a_visitor_with_earlier_checks_gets_no_first_look(api, monkeypatch):
    client, m, sign_in = api
    h = {"X-Forwarded-For": "197.212.1.3"}
    # A check made before first looks existed (the shared fixture has it off).
    assert _predict(client, "Hull", "Man United", h).json()["markets_locked"] is True
    monkeypatch.setattr(m, "_first_look", REAL_FIRST_LOOK)
    d = _predict(client, "Arsenal", "Chelsea", h).json()
    assert d["first_look"] is False
    assert d["markets_locked"] is True


def test_a_signed_in_free_account_gets_its_own_first_look(first_look):
    client, m, sign_in = first_look
    sign_in("new-free@example.com")
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.212.1.4"}
    client.post("/auth/ensure_user", json={}, headers=h)
    d = _predict(client, "Arsenal", "Chelsea", h).json()
    assert d["first_look"] is True and d["markets"]
    assert _predict(client, "Hull", "Man United", h).json()["markets_locked"] is True


def test_paid_members_are_unaffected(first_look):
    client, m, sign_in = first_look
    from nigeria.db import update_user_tier
    sign_in("silver-first@example.com")
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.212.1.5"}
    client.post("/auth/ensure_user", json={}, headers=h)
    update_user_tier(email="silver-first@example.com", tier="silver")
    d = _predict(client, "Arsenal", "Chelsea", h).json()
    assert d["first_look"] is False
    assert d["markets"]
    with db.get_conn() as c:
        assert c.execute("SELECT 1 FROM first_look_matches WHERE identity = ?",
                         ("silver-first@example.com",)).fetchone() is None, \
            "a paid check never touches the first look"


def test_the_open_match_does_not_use_up_the_first_look(first_look, monkeypatch):
    client, m, sign_in = first_look
    monkeypatch.setattr(m, "_open_match", lambda: {
        "league": "E0", "home": "Liverpool", "away": "Everton",
        "date": "2026-12-16T20:00:00+00:00", "pick_prob": 0.7})
    h = {"X-Forwarded-For": "197.212.1.6"}
    opened = _predict(client, "Liverpool", "Everton", h).json()
    assert opened["open_match"] is True and opened["first_look"] is False
    d = _predict(client, "Arsenal", "Chelsea", h).json()
    assert d["first_look"] is True and d["markets"]


def test_the_claim_is_written_once_per_identity(api):
    who = "ip:claim-once"
    assert db.claim_first_look(identity=who, fixture_key="E0|A|B") is True
    assert db.claim_first_look(identity=who, fixture_key="E0|C|D") is False
    assert db.claim_first_look(identity=who, fixture_key="E0|A|B") is True
    assert db.claim_first_look(identity="", fixture_key="E0|A|B") is False


def test_a_failing_claim_means_no_first_look_not_an_error(api, monkeypatch):
    def boom(**kw):
        raise RuntimeError("db down")
    monkeypatch.setattr(db, "claim_first_look", boom)
    assert REAL_FIRST_LOOK("ip:x", "E0|A|B") is False


def test_deleting_an_account_clears_its_first_look(first_look):
    client, m, sign_in = first_look
    who = "gone@example.com"
    sign_in(who)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": "197.212.1.7"}
    client.post("/auth/ensure_user", json={}, headers=h)
    assert _predict(client, "Arsenal", "Chelsea", h).json()["first_look"] is True
    db.delete_user_account(who)
    with db.get_conn() as c:
        assert c.execute("SELECT 1 FROM first_look_matches WHERE identity = ?",
                         (who,)).fetchone() is None
