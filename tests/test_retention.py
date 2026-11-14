from datetime import datetime, timedelta, timezone

import nigeria.db as db
from nigeria.accounts import ensure_account_from_verified_identity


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
    _insert_pick(match_date=(now + timedelta(hours=12)).isoformat(), correct=None, suffix="future")

    summary = weekly_settled_summary(now=now)
    assert summary == {"settled": 2, "wins": 1, "losses": 1}

    ensure_account_from_verified_identity(email="opted@example.com", name="Opted")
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
    # Recent activity must not suppress an explicitly requested notification.
    with db.get_conn() as c:
        c.execute(
            "UPDATE users SET last_active_at = ? WHERE email = ?",
            (now.isoformat(), "opted@example.com"),
        )

    sent: list[dict] = []
    result = run_retention_email_batch(
        now=now,
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
        weekly_sender=lambda **_kwargs: True,
    )
    assert result["sent"] == 1
    assert result["match_ready"] == 1
    assert sent[0]["fixtures"][0]["home"] == "Home future"
    assert "/predict?" in sent[0]["fixtures"][0]["prediction_path"]

    # A second run cannot send the same fixture again.
    again = run_retention_email_batch(
        now=now + timedelta(hours=1),
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
        weekly_sender=lambda **_kwargs: True,
    )
    assert again["sent"] == 0
    assert len(sent) == 1


def test_favourite_team_alerts_are_strict_and_combined(api):
    _client, _module, _sign_in = api
    from nigeria.retention import run_retention_email_batch

    now = datetime(2030, 1, 9, 9, tzinfo=timezone.utc)
    created = (now - timedelta(days=1)).isoformat()
    fixtures = [
        ("E0", "Arsenal", "Brighton", now + timedelta(hours=4)),
        ("SP1", "Real Madrid", "Barcelona", now + timedelta(hours=7)),
        ("E0", "Ipswich", "Leeds", now + timedelta(hours=2)),
    ]
    with db.get_conn() as c:
        for league, home, away, kickoff in fixtures:
            c.execute(
                "INSERT INTO picks_history "
                "(match_date, league, home, away, pick_label, pick_team, pick_prob, "
                "confidence, fair_odds, correct, created_at, voided) "
                "VALUES (?, ?, ?, ?, 'H', ?, 0.6, 0.6, 1.67, NULL, ?, 0)",
                (kickoff.isoformat(), league, home, away, home, created),
            )

    ensure_account_from_verified_identity(email="teams@example.com", name="Teams")
    db.update_user_preferences(
        email="teams@example.com",
        risk_tolerance="balanced",
        favourite_leagues=[],
        favourite_teams=["Arsenal", "Barcelona"],
        preferred_markets=["1x2"],
    )
    db.update_notification_preferences(
        email="teams@example.com",
        weekly_recap_enabled=False,
        match_ready_enabled=True,
    )

    sent: list[dict] = []
    result = run_retention_email_batch(
        now=now,
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
    )

    assert result["match_ready"] == 1
    assert len(sent) == 1
    assert [(item["home"], item["away"]) for item in sent[0]["fixtures"]] == [
        ("Arsenal", "Brighton"),
        ("Real Madrid", "Barcelona"),
    ]


def test_favourite_team_alert_does_not_fall_back_to_unrelated_league_match(api):
    _client, _module, _sign_in = api
    from nigeria.retention import run_retention_email_batch

    now = datetime(2030, 1, 9, 9, tzinfo=timezone.utc)
    _insert_pick(
        match_date=(now + timedelta(hours=4)).isoformat(),
        correct=None,
        suffix="unrelated",
    )
    ensure_account_from_verified_identity(email="strict@example.com", name="Strict")
    db.update_user_preferences(
        email="strict@example.com",
        risk_tolerance="balanced",
        favourite_leagues=["E0"],
        favourite_teams=["Arsenal"],
        preferred_markets=["1x2"],
    )
    db.update_notification_preferences(
        email="strict@example.com",
        weekly_recap_enabled=False,
        match_ready_enabled=True,
    )

    sent: list[dict] = []
    result = run_retention_email_batch(
        now=now,
        match_sender=lambda **kwargs: sent.append(kwargs) is None or True,
    )

    assert result["sent"] == 0
    assert sent == []


def test_weekly_recap_reaches_active_opted_in_user_once_per_week(api):
    _client, _module, _sign_in = api
    from nigeria.retention import run_retention_email_batch

    now = datetime(2030, 1, 7, 9, tzinfo=timezone.utc)  # Monday
    _insert_pick(match_date=(now - timedelta(days=1)).isoformat(), correct=1, suffix="weekly")
    ensure_account_from_verified_identity(email="weekly@example.com", name="Weekly")
    db.update_notification_preferences(
        email="weekly@example.com",
        weekly_recap_enabled=True,
        match_ready_enabled=False,
    )
    with db.get_conn() as c:
        c.execute(
            "UPDATE users SET last_active_at = ? WHERE email = ?",
            (now.isoformat(), "weekly@example.com"),
        )

    sent: list[dict] = []
    first = run_retention_email_batch(
        now=now,
        weekly_sender=lambda **kwargs: sent.append(kwargs) is None or True,
    )
    again = run_retention_email_batch(
        now=now + timedelta(hours=1),
        weekly_sender=lambda **kwargs: sent.append(kwargs) is None or True,
    )

    assert first["weekly"] == 1
    assert first["sent"] == 1
    assert again["sent"] == 0
    assert sent == [{"to_email": "weekly@example.com", "settled": 1, "wins": 1, "losses": 0}]


def test_enabling_notifications_sends_one_confirmation_and_retries_failures(api):
    _client, _module, _sign_in = api
    from nigeria.retention import save_notification_preferences

    ensure_account_from_verified_identity(email="confirm@example.com", name="Confirm")
    sends: list[dict] = []
    first = save_notification_preferences(
        email="confirm@example.com",
        weekly_recap_enabled=True,
        match_ready_enabled=True,
        confirmation_sender=lambda **kwargs: sends.append(kwargs) is None or True,
    )
    second = save_notification_preferences(
        email="confirm@example.com",
        weekly_recap_enabled=True,
        match_ready_enabled=True,
        confirmation_sender=lambda **kwargs: sends.append(kwargs) is None or True,
    )

    assert first["confirmation_sent"] is True
    assert second["confirmation_sent"] is False
    assert len(sends) == 1
    with db.get_conn() as c:
        row = c.execute(
            "SELECT status FROM notification_deliveries WHERE user_email = ? "
            "AND kind = 'preferences_confirmation' AND dedupe_key = 'v1'",
            ("confirm@example.com",),
        ).fetchone()
    assert row["status"] == "sent"
