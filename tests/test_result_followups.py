"""Email me the result: a member follows a match they checked, and the morning
after it is played gets the score beside the model's chances at check time.
Consent is explicit (the button or the switch), and nothing is added up."""
from datetime import datetime, timezone

import pandas as pd

import nigeria.db as db
import nigeria.result_followups as rf

NOW = datetime(2026, 12, 3, 7, 30, tzinfo=timezone.utc)
AUTH = {"Authorization": "Bearer test"}


def _results(monkeypatch, rows):
    frame = pd.DataFrame(rows, columns=["Date", "HomeTeam", "AwayTeam", "FTHG", "FTAG"])
    frame["Date"] = pd.to_datetime(frame["Date"])
    monkeypatch.setattr(rf, "_league_results", lambda code: frame)


def _follow(email="steady@example.com", home="Chelsea", away="Crystal Palace", day=NOW, league="E0"):
    return rf.follow_match(email=email, league=league, home=home, away=away,
                           p_home=0.52, p_draw=0.25, p_away=0.23,
                           now=day.replace(day=1))


def _status(email="steady@example.com"):
    with db.get_conn() as c:
        return [dict(r)["status"] for r in c.execute(
            "SELECT status FROM match_followups WHERE email = ?", (email,)).fetchall()]


def test_a_played_match_is_emailed_once_with_the_chances_at_check_time(api, monkeypatch):
    assert _follow()
    assert rf.is_following(email="steady@example.com", league="E0", home="Chelsea", away="Crystal Palace")
    _results(monkeypatch, [("2026-12-02", "Chelsea", "Crystal Palace", 1, 2)])
    sent = []
    out = rf.run_result_followups(now=NOW, sender=lambda **kw: sent.append(kw) or True)
    assert out["sent"] == 1 and len(sent) == 1
    m = sent[0]["matches"][0]
    assert (m["home_goals"], m["away_goals"], m["p_home"]) == (1, 2, 0.52)
    assert (m["likely"], m["actual"]) == ("home", "away")
    assert m["slug"] == "chelsea-vs-crystal-palace"
    assert _status() == ["sent"]
    # A second run sends nothing.
    rf.run_result_followups(now=NOW, sender=lambda **kw: sent.append(kw) or True)
    assert len(sent) == 1


def test_a_result_from_before_the_check_is_not_the_followed_match(api, monkeypatch):
    _follow()
    _results(monkeypatch, [("2026-11-20", "Chelsea", "Crystal Palace", 3, 0)])   # earlier meeting
    sent = []
    out = rf.run_result_followups(now=NOW, sender=lambda **kw: sent.append(kw) or True)
    assert sent == [] and out["sent"] == 0 and _status() == ["pending"]


def test_a_match_never_played_stops_being_looked_for(api, monkeypatch):
    _follow()
    _results(monkeypatch, [])
    later = NOW.replace(day=20)
    out = rf.run_result_followups(now=later, sender=lambda **kw: True)
    assert out["expired"] == 1 and _status() == ["expired"]


def test_a_failed_send_is_retried(api, monkeypatch):
    _follow()
    _results(monkeypatch, [("2026-12-02", "Chelsea", "Crystal Palace", 1, 1)])
    assert rf.run_result_followups(now=NOW, sender=lambda **kw: False)["failed"] == 1
    assert _status() == ["pending"]
    assert rf.run_result_followups(now=NOW, sender=lambda **kw: True)["sent"] == 1


def test_only_domestic_leagues_are_followed(api):
    assert not _follow(league="UCL")
    assert not _follow(league="NATIONS")


def test_the_email_reports_each_match_and_no_total(monkeypatch):
    import nigeria.email as email
    captured = {}
    monkeypatch.setattr(email, "_send_bulk",
                        lambda to, subject, html, text: captured.update(subject=subject, text=text) or True)
    m = {"home": "Chelsea", "away": "Crystal Palace", "date": "2026-12-02", "league_name": "Premier League",
         "home_goals": 1, "away_goals": 2, "p_home": 0.52, "p_draw": 0.25, "p_away": 0.23,
         "likely": "home", "actual": "away", "slug": "chelsea-vs-crystal-palace"}
    assert email.send_match_results(to_email="steady@example.com", matches=[m], total=1)
    assert captured["subject"] == "Result: Chelsea 1–2 Crystal Palace"
    assert "Chelsea 52% · Draw 25% · Crystal Palace 23%" in captured["text"]
    assert "It finished differently." in captured["text"]
    assert "not published picks" in captured["text"]
    assert "%" not in captured["text"].split("When you checked:")[0]   # no headline rate


def test_follow_endpoint_needs_a_verified_account_and_computes_chances_itself(api):
    client, _, sign_in = api
    body = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}
    assert client.post("/follow-match", json=body).status_code == 401
    sign_in("steady@example.com")
    r = client.post("/follow-match", json=body, headers=AUTH)
    assert r.status_code == 200 and r.json()["followed"]
    with db.get_conn() as c:
        row = dict(c.execute("SELECT * FROM match_followups").fetchone())
    assert abs(row["p_home"] + row["p_draw"] + row["p_away"] - 1) < 1e-6
    assert client.post("/follow-match", json={**body, "league": "UCL"}, headers=AUTH).status_code == 400


def test_predict_reports_follow_state_and_the_switch_follows_every_check(api):
    client, _, sign_in = api
    sign_in("steady@example.com")
    body = {"league": "E0", "home": "Arsenal", "away": "Chelsea"}
    first = client.post("/predict", json=body, headers=AUTH).json()
    assert first["followable"] is True and first["followed"] is False
    r = client.put("/notification-preferences", headers=AUTH, json={
        "weekly_recap_enabled": False, "match_ready_enabled": False, "result_emails_enabled": True})
    assert r.status_code == 200 and r.json()["result_emails_enabled"] is True
    assert client.get("/notification-preferences", headers=AUTH).json()["result_emails_enabled"] is True
    again = client.post("/predict", json=body, headers=AUTH).json()
    assert again["followed"] is True


def test_account_deletion_removes_follows(api):
    db.create_user(email="steady@example.com", name="Steady Manny", whatsapp="")
    _follow()
    db.delete_user_account("steady@example.com")
    with db.get_conn() as c:
        assert c.execute("SELECT count(*) FROM match_followups").fetchone()[0] == 0
