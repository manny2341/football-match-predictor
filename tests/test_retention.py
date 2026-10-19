from datetime import datetime, timedelta, timezone

import nigeria.db as db


def test_notification_preferences_require_verified_owner(api):
    client, _module, sign_in = api
    assert client.get("/notification-preferences").status_code == 401

    sign_in("owner@example.com")
    saved = client.put(
        "/notification-preferences",
        json={"weekly_recap_enabled": True, "match_ready_enabled": False},
    )
    assert saved.status_code == 200
    assert saved.json()["weekly_recap_enabled"] is True
    assert saved.json()["match_ready_enabled"] is False

    loaded = client.get("/notification-preferences")
    assert loaded.status_code == 200
    assert loaded.json()["weekly_recap_enabled"] is True

    sign_in("other@example.com")
    other = client.get("/notification-preferences")
    assert other.status_code == 200
    assert other.json()["weekly_recap_enabled"] is False


def test_signed_in_activity_uses_verified_identity(api):
    client, _module, sign_in = api
    sign_in("active@example.com")
    client.put(
        "/notification-preferences",
        json={"weekly_recap_enabled": False, "match_ready_enabled": False},
    )
    response = client.post(
        "/event",
        json={
            "email": "active@example.com",
            "event_type": "page_view",
            "event_data": '{"path":"/picks"}',
        },
    )
    assert response.status_code == 200
    assert db.get_user_by_email("active@example.com")["last_active_at"]

    forged = client.post(
        "/event",
        json={"email": "someone@example.com", "event_type": "page_view"},
    )
    assert forged.status_code == 403


def test_retention_admin_job_is_token_gated_and_hides_recipients(api, monkeypatch):
    client, _module, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "retention-test-token")
    assert client.post(
        "/admin/send_retention_emails",
        headers={"X-Admin-Token": "wrong"},
    ).status_code == 401

    import nigeria.retention as retention
    monkeypatch.setattr(
        retention,
        "run_retention_email_batch",
        lambda **_kwargs: {
            "eligible": 3, "sent": 2, "weekly": 1,
            "match_ready": 1, "failed": 0,
        },
    )
    response = client.post(
        "/admin/send_retention_emails",
        headers={"X-Admin-Token": "retention-test-token"},
    )
    assert response.status_code == 200
    assert response.json()["sent"] == 2
    assert "emails" not in response.json()


def _insert_pick(*, match_date: str, correct: int | None, suffix: str) -> None:
    created = (datetime.fromisoformat(match_date) - timedelta(days=10)).isoformat()
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO picks_history "
            "(match_date, league, home, away, pick_label, pick_team, pick_prob, "
            "confidence, fair_odds, correct, created_at, voided) "
            "VALUES (?, 'E0', ?, ?, 'H', ?, 0.6, 0.6, 1.67, ?, ?, 0)",
            (match_date, f"Home {suffix}", f"Away {suffix}", f"Home {suffix}", correct, created),
        )


def test_retention_batch_is_opt_in_capped_and_ledger_based(api):
    _client, _module, _sign_in = api
    from nigeria.retention import run_retention_email_batch, weekly_settled_summary

    now = datetime(2030, 1, 8, 9, tzinfo=timezone.utc)  # Tuesday
    _insert_pick(match_date=(now - timedelta(days=2)).isoformat(), correct=1, suffix="win")
    _insert_pick(match_date=(now - timedelta(days=1)).isoformat(), correct=0, suffix="loss")
    _insert_pick(match_date=(now + timedelta(days=2)).isoformat(), correct=None, suffix="future")

    summary = weekly_settled_summary(now=now)
    assert summary == {"settled": 2, "wins": 1, "losses": 1}

    db.upsert_waitlist_user(email="opted@example.com", name="Opted")
    db.update_user_preferences(
        email="opted@example.com",
        risk_tolerance="balanced",
        favourite_leagues=["E0"],
        favourite_teams=[],
        preferred_markets=["1x2"],
    )
    db.update_notification_preferences(
        email="opted@example.com",
        weekly_recap_enabled=False,
        match_ready_enabled=True,
    )
    with db.get_conn() as c:
        c.execute(
            "UPDATE users SET last_active_at = ? WHERE email = ?",
            ((now - timedelta(days=4)).isoformat(), "opted@example.com"),
        )

    sent: list[dict] = []
    result = run_retention_email_batch(
        now=now,
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
        weekly_sender=lambda **_kwargs: True,
    )
    assert result["sent"] == 1
    assert result["match_ready"] == 1
    assert sent[0]["home"] == "Home future"
    assert "/predict?" in sent[0]["prediction_path"]

    # A second run inside seven days cannot send again.
    again = run_retention_email_batch(
        now=now + timedelta(days=1),
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
        weekly_sender=lambda **_kwargs: True,
    )
    assert again["sent"] == 0
    assert len(sent) == 1
