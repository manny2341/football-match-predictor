"""Gold+ early pick alert: who gets it, what it contains, and that it never
emails a pick the ledger will not grade."""
from datetime import datetime, timedelta, timezone

import nigeria.db as db
from nigeria.accounts import ensure_account_from_verified_identity

NOW = datetime(2030, 1, 8, 5, 30, tzinfo=timezone.utc)   # 06:30 Lagos


def _member(email: str, tier: str, *, alert: bool = True, leagues=None) -> None:
    ensure_account_from_verified_identity(email=email, name="Steady Manny")
    with db.get_conn() as c:
        c.execute("UPDATE users SET tier = ? WHERE email = ?", (tier, email))
    if leagues is not None:
        db.update_user_preferences(
            email=email, risk_tolerance="balanced", favourite_leagues=leagues,
            favourite_teams=[], preferred_markets=[],
        )
    db.update_notification_preferences(
        email=email, weekly_recap_enabled=False, match_ready_enabled=False,
        picks_alert_enabled=alert,
    )


def _slate(n: int = 8) -> list[dict]:
    return [
        {
            "league": "E0" if i % 2 == 0 else "SP1",
            "league_name": "Premier League" if i % 2 == 0 else "La Liga",
            "home": f"Home {i}", "away": f"Away {i}",
            "date": NOW + timedelta(hours=6 + i),
            "kickoff_precision": "datetime",
            "pick_label": "H", "selection": f"Home {i} to win",
            "market": "1X2", "pick_prob": 0.7,
        }
        for i in range(n)
    ]


def _run(slate, sent, now=NOW):
    from nigeria.picks_alert import run_picks_alert_batch
    return run_picks_alert_batch(
        slate=slate, now=now,
        tier_limits={"free": 3, "silver": 10, "gold": 25, "diamond": 40},
        tier_labels={"gold": "Gold", "diamond": "Diamond"},
        sender=lambda **kw: sent.append(kw) is None or True,
    )


def test_only_opted_in_gold_and_diamond_receive_it(api):
    _member("gold@example.com", "gold")
    _member("diamond@example.com", "diamond")
    _member("silver@example.com", "silver")          # wrong tier
    _member("free@example.com", "free")              # wrong tier
    _member("quiet@example.com", "gold", alert=False)  # never switched on
    sent: list[dict] = []
    result = _run(_slate(), sent)
    assert sorted(kw["to_email"] for kw in sent) == ["diamond@example.com", "gold@example.com"]
    assert result["sent"] == 2


def test_lists_the_top_five_of_the_members_own_list(api):
    _member("gold@example.com", "gold", leagues=["SP1"])
    sent: list[dict] = []
    _run(_slate(12), sent)
    picks = sent[0]["picks"]
    assert len(picks) == 5
    # Preferences applied exactly as /picks applies them: La Liga only.
    assert {p["league"] for p in picks} == {"SP1"}
    assert picks[0]["chance_pct"] == 70
    assert picks[0]["kickoff"].endswith("Lagos")
    assert sent[0]["tier_limit"] == 25


def test_one_email_per_member_per_lagos_day(api):
    _member("gold@example.com", "gold")
    sent: list[dict] = []
    _run(_slate(), sent)
    again = _run(_slate(), sent, now=NOW + timedelta(hours=3))
    assert again["sent"] == 0 and len(sent) == 1
    _run(_slate(), sent, now=NOW + timedelta(days=1))
    assert len(sent) == 2


def test_empty_slate_sends_nothing(api):
    _member("gold@example.com", "gold")
    sent: list[dict] = []
    result = _run([], sent)
    assert sent == [] and result["sent"] == 0


def test_email_carries_no_record_claim(api, monkeypatch):
    import nigeria.email as email
    captured: dict = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        subject=subject, html=html, text=text) or True)
    from nigeria.picks_alert import email_rows
    assert email.send_picks_alert(
        to_email="gold@example.com", picks=email_rows(_slate(3)),
        tier_label="Gold", tier_limit=25,
    )
    body = (captured["subject"] + captured["text"]).lower()
    assert "estimated chance" in body
    for banned in ("hit rate", "win rate", "streak", "roi", "guarantee "):
        assert banned not in body


def test_api_gates_the_switch_to_gold_and_up(api):
    client, _m, sign_in = api
    _member("silver@example.com", "silver", alert=False)
    sign_in("silver@example.com")
    loaded = client.get("/notification-preferences").json()
    assert loaded["picks_alert_available"] is False
    refused = client.put("/notification-preferences", json={
        "weekly_recap_enabled": False, "match_ready_enabled": False,
        "picks_alert_enabled": True,
    })
    assert refused.status_code == 402

    _member("gold@example.com", "gold", alert=False)
    sign_in("gold@example.com")
    assert client.get("/notification-preferences").json()["picks_alert_available"] is True
    ok = client.put("/notification-preferences", json={
        "weekly_recap_enabled": False, "match_ready_enabled": False,
        "picks_alert_enabled": True,
    })
    assert ok.status_code == 200 and ok.json()["picks_alert_enabled"] is True
    # A client that leaves the field out does not switch it off.
    client.put("/notification-preferences", json={
        "weekly_recap_enabled": True, "match_ready_enabled": False,
    })
    assert client.get("/notification-preferences").json()["picks_alert_enabled"] is True


def test_admin_job_uses_only_the_committed_ledger(api, monkeypatch):
    client, m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "alert-test-token")
    assert client.post("/admin/send_picks_alerts",
                       headers={"X-Admin-Token": "wrong"}).status_code == 401

    def no_fresh_ranking(*_a, **_k):
        raise AssertionError("alert must never email an uncommitted ranking")
    monkeypatch.setattr(m, "rank_multi_market", no_fresh_ranking)
    _member("gold@example.com", "gold")
    import nigeria.email as email
    sent: list = []
    monkeypatch.setattr(email, "_send", lambda *a, **k: sent.append(a) or True)
    response = client.post("/admin/send_picks_alerts",
                           headers={"X-Admin-Token": "alert-test-token"})
    assert response.status_code == 200
    assert response.json()["sent"] == 0 and sent == []
    assert "emails" not in response.json()


def test_admin_job_emails_a_committed_upcoming_pick(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "alert-test-token")
    now = datetime.now(timezone.utc).replace(microsecond=0)
    kickoff = (now + timedelta(hours=10)).isoformat()
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO picks_history (match_date, league, home, away, pick_label, "
            "pick_team, pick_prob, confidence, fair_odds, market, selection, "
            "created_at, voided) VALUES (?, 'E0', 'Arsenal', 'Chelsea', 'H', "
            "'Arsenal', 0.66, 0.66, 1.52, '1X2', 'Arsenal to win', ?, 0)",
            (kickoff, (now - timedelta(hours=2)).isoformat()),
        )
    _member("gold@example.com", "gold")
    import nigeria.email as email
    sent: list = []
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: sent.append(
        (to, subject, text)) or True)
    response = client.post("/admin/send_picks_alerts",
                           headers={"X-Admin-Token": "alert-test-token"})
    assert response.status_code == 200, response.text
    assert response.json()["sent"] == 1
    to, subject, text = sent[0]
    assert to == "gold@example.com"
    assert "Arsenal v Chelsea" in subject and "66% estimated chance" in text


def test_weekend_alert_quotes_the_weekend_allowance(api):
    from nigeria.picks_alert import run_picks_alert_batch
    _member("gold@example.com", "gold")
    sent: list[dict] = []
    saturday = datetime(2030, 1, 12, 5, 30, tzinfo=timezone.utc)
    run_picks_alert_batch(
        slate=_slate(), now=saturday,
        tier_limits={"gold": 25, "diamond": 40},
        tier_weekend_limits={"gold": 50, "diamond": 80},
        tier_labels={"gold": "Gold"},
        sender=lambda **kw: sent.append(kw) is None or True,
    )
    assert sent[0]["tier_limit"] == 50
