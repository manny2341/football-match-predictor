"""Silver+ weekly review: the member's own saved picks and logged bets,
graded, for the last complete Mon–Sun week, once, and never an empty email."""
from datetime import datetime, timezone

import nigeria.db as db
from nigeria.accounts import ensure_account_from_verified_identity

MONDAY = datetime(2030, 1, 14, 7, 0, tzinfo=timezone.utc)   # reviews 7–13 Jan


def _member(email: str, tier: str, *, on: bool = True) -> None:
    ensure_account_from_verified_identity(email=email, name="Steady Manny")
    with db.get_conn() as c:
        c.execute("UPDATE users SET tier = ? WHERE email = ?", (tier, email))
    db.update_notification_preferences(
        email=email, weekly_recap_enabled=False, match_ready_enabled=False,
        weekly_review_enabled=on,
    )


def _graded_pick(email: str, match_date: str, home: str, *, correct: int | None,
                 voided: int = 0, save: bool = True) -> None:
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO picks_history (match_date, league, home, away, pick_label, "
            "pick_team, pick_prob, confidence, fair_odds, selection, actual_h, actual_a, "
            "correct, voided, created_at) VALUES (?, 'E0', ?, 'Away FC', 'H', ?, 0.6, 0.6, "
            "1.67, ?, 2, 1, ?, ?, '2030-01-01T00:00:00')",
            (match_date, home, home, f"{home} to win", correct, voided),
        )
        if save:
            c.execute(
                "INSERT INTO saved_picks (email, match_date, league, home, away, pick_label, "
                "saved_at) VALUES (?, ?, 'E0', ?, 'Away FC', 'H', '2030-01-02T00:00:00')",
                (email, match_date, home),
            )


def _bet(email: str, bet_id: str, *, status: str, stake: float, odds: float,
         match_date: str | None = "2030-01-10T15:00:00", settled: str = "2030-01-10T18:00:00") -> None:
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO tracked_bets (id, email, date_placed, match_date, home, away, "
            "selection, odds, stake, source, status, date_settled, created_at, updated_at) "
            "VALUES (?, ?, '2030-01-09', ?, 'Arsenal', 'Chelsea', 'Arsenal to win', ?, ?, "
            "'custom', ?, ?, '2030-01-09', '2030-01-09')",
            (bet_id, email, match_date, odds, stake, status, settled),
        )


def _run(sent: list, now=MONDAY):
    from nigeria.weekly_review import run_weekly_review_batch
    return run_weekly_review_batch(
        now=now, sender=lambda **kw: sent.append(kw) is None or True, settle=lambda _e: 0,
    )


def test_window_is_the_last_complete_week_whatever_day_it_runs():
    from nigeria.weekly_review import review_window
    start, end = review_window(MONDAY)
    assert (start.date().isoformat(), end.date().isoformat()) == ("2030-01-07", "2030-01-14")
    wednesday = datetime(2030, 1, 16, 12, tzinfo=timezone.utc)
    assert review_window(wednesday) == (start, end)


def test_only_opted_in_silver_and_up_with_something_settled(api):
    for email, tier in [("silver@example.com", "silver"), ("gold@example.com", "gold"),
                        ("diamond@example.com", "diamond"), ("free@example.com", "free")]:
        _member(email, tier)
        _graded_pick(email, "2030-01-10T15:00:00", f"Home {tier}", correct=1)
    _member("quiet@example.com", "silver", on=False)
    _graded_pick("quiet@example.com", "2030-01-10T15:00:00", "Home quiet", correct=1)
    _member("empty@example.com", "gold")                      # nothing settled
    sent: list = []
    result = _run(sent)
    assert sorted(kw["to_email"] for kw in sent) == [
        "diamond@example.com", "gold@example.com", "silver@example.com"]
    assert result["empty"] == 1


def test_review_counts_only_the_week_and_never_voids(api):
    email = "silver@example.com"
    _member(email, "silver")
    _graded_pick(email, "2030-01-08T15:00:00", "Won FC", correct=1)
    _graded_pick(email, "2030-01-12T15:00:00", "Lost FC", correct=0)
    _graded_pick(email, "2030-01-13T20:00:00", "Void FC", correct=None, voided=1)
    _graded_pick(email, "2030-01-03T15:00:00", "Last Week FC", correct=1)   # outside
    _graded_pick(email, "2030-01-15T15:00:00", "Next Week FC", correct=1)   # outside
    _graded_pick(email, "2030-01-09T15:00:00", "Not Saved FC", correct=1, save=False)
    _bet(email, "b1", status="win", stake=1000, odds=2.0)
    _bet(email, "b2", status="loss", stake=500, odds=1.8)
    _bet(email, "b3", status="push", stake=200, odds=1.5)
    # Sunday game graded on Monday morning still belongs to the week played.
    _bet(email, "b4", status="loss", stake=100, odds=3.0,
         match_date="2030-01-13T20:00:00", settled="2030-01-14T03:00:00")
    _bet(email, "b5", status="win", stake=999, odds=9.0,
         match_date="2030-01-02T15:00:00", settled="2030-01-02T18:00:00")   # outside
    _bet(email, "b6", status="pending", stake=50, odds=2.0)                  # unsettled
    sent: list = []
    _run(sent)
    review = sent[0]["review"]
    assert [r["home"] for r in review["saved"]] == ["Won FC", "Lost FC"]
    assert (review["saved_won"], review["saved_lost"]) == (1, 1)
    assert review["saved"][0]["score"] == "2–1"
    assert (review["bets_won"], review["bets_lost"], review["bets_push"]) == (1, 2, 1)
    assert review["staked"] == 1800 and review["returned"] == 2200 and review["net"] == 400


def test_one_review_per_week(api):
    _member("silver@example.com", "silver")
    _graded_pick("silver@example.com", "2030-01-10T15:00:00", "Home A", correct=1)
    sent: list = []
    _run(sent)
    again = _run(sent, now=datetime(2030, 1, 16, tzinfo=timezone.utc))
    assert again["sent"] == 0 and len(sent) == 1


def test_email_says_whose_record_it_is(api, monkeypatch):
    import nigeria.email as email
    captured: dict = {}
    monkeypatch.setattr(email, "_send", lambda to, subject, html, text: captured.update(
        subject=subject, text=text) or True)
    from nigeria.weekly_review import build_review, review_window
    _member("silver@example.com", "silver")
    _graded_pick("silver@example.com", "2030-01-10T15:00:00", "Home A", correct=1)
    _bet("silver@example.com", "b1", status="win", stake=1000, odds=1.5)
    start, end = review_window(MONDAY)
    assert email.send_weekly_review(
        to_email="silver@example.com",
        review=build_review("silver@example.com", start=start, end=end),
    )
    text = captured["text"]
    assert "not BankerAI's" in text and "net +₦500" in text
    for banned in ("hit rate", "win rate", "streak", "roi", "guarantee"):
        assert banned not in (captured["subject"] + text).lower()


def test_api_gates_the_switch_to_silver_and_up(api):
    client, _m, sign_in = api
    _member("free@example.com", "free", on=False)
    sign_in("free@example.com")
    assert client.get("/notification-preferences").json()["weekly_review_available"] is False
    refused = client.put("/notification-preferences", json={
        "weekly_recap_enabled": False, "match_ready_enabled": False,
        "weekly_review_enabled": True,
    })
    assert refused.status_code == 402

    _member("silver@example.com", "silver", on=False)
    sign_in("silver@example.com")
    loaded = client.get("/notification-preferences").json()
    assert loaded["weekly_review_available"] is True
    assert loaded["picks_alert_available"] is False      # Silver is below Gold
    ok = client.put("/notification-preferences", json={
        "weekly_recap_enabled": False, "match_ready_enabled": False,
        "weekly_review_enabled": True,
    })
    assert ok.status_code == 200 and ok.json()["weekly_review_enabled"] is True
    client.put("/notification-preferences", json={
        "weekly_recap_enabled": True, "match_ready_enabled": False,
    })
    assert client.get("/notification-preferences").json()["weekly_review_enabled"] is True


def test_admin_job_is_token_gated_and_hides_recipients(api, monkeypatch):
    client, _m, _sign_in = api
    monkeypatch.setenv("ADMIN_TOKEN", "review-test-token")
    assert client.post("/admin/send_weekly_reviews",
                       headers={"X-Admin-Token": "wrong"}).status_code == 401
    import nigeria.weekly_review as wr
    monkeypatch.setattr(wr, "run_weekly_review_batch",
                        lambda **_k: {"eligible": 2, "sent": 1, "skipped": 0, "empty": 1, "failed": 0})
    response = client.post("/admin/send_weekly_reviews",
                           headers={"X-Admin-Token": "review-test-token"})
    assert response.status_code == 200 and response.json()["sent"] == 1
    assert "emails" not in response.json()


def test_real_tracker_settlement_runs_inside_the_job(api):
    """No stand-in for settle: the default path must work end to end."""
    from nigeria.weekly_review import run_weekly_review_batch
    _member("silver@example.com", "silver")
    _bet("silver@example.com", "b1", status="win", stake=1000, odds=2.0)
    sent: list = []
    result = run_weekly_review_batch(
        now=MONDAY, sender=lambda **kw: sent.append(kw) is None or True,
    )
    assert result["sent"] == 1 and sent[0]["review"]["net"] == 1000
