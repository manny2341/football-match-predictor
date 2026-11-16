"""Banker of the Day: chosen from the public slate by a fixed rule, recorded
when chosen, graded from picks_history. Never a paid pick, never retro-picked."""
from datetime import datetime, timezone

import pandas as pd

import nigeria.db as db
from nigeria import banker

NOW = datetime(2026, 11, 16, 7, tzinfo=timezone.utc)      # 08:00 Lagos, Mon 16 Nov


def row(home, prob, when="2026-11-16 19:45", precision="datetime", label="H"):
    return {"league": "E0", "league_name": "Premier League", "home": home, "away": f"{home} Opp",
            "pick_label": label, "selection": f"{home} to win", "market": "1X2",
            "pick_prob": prob, "fair_odds": round(1 / prob, 2), "date": pd.Timestamp(when),
            "kickoff_precision": precision}


def ledger(r, *, correct=None, voided=0):
    when = pd.Timestamp(r["date"])
    md = when.isoformat() if r["kickoff_precision"] != "date" else when.date().isoformat()
    with db.get_conn() as c:
        c.execute(
            "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
            "pick_prob, confidence, fair_odds, selection, market, correct, voided, actual_h, actual_a, "
            "created_at) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, '2026-11-15T00:00:00')",
            (md, r["league"], r["home"], r["away"], r["pick_label"], r["pick_prob"], r["pick_prob"],
             r["fair_odds"], r["selection"], r["market"], correct, voided,
             None if correct is None else 2, None if correct is None else 0),
        )


def test_rule_takes_todays_highest_chance_from_the_public_slate():
    day = banker.lagos_day(NOW)
    slate = [row("Late", 0.70, "2026-11-16 20:00"), row("Best", 0.81, "2026-11-16 15:00"),
             row("Tomorrow", 0.95, "2026-11-17 15:00"),
             row("LateNightUTC", 0.99, "2026-11-16 23:30")]      # 00:30 Lagos on the 17th
    assert banker.choose(slate, day)["home"] == "Best"
    # Ties go to the earlier kickoff; a date-only kickoff counts as that day.
    tie = [row("Second", 0.8, "2026-11-16 18:00"), row("First", 0.8, "2026-11-16", "date")]
    assert banker.choose(tie, day)["home"] == "First"
    assert banker.choose([row("Tomorrow", 0.9, "2026-11-17 12:00")], day) is None


def test_choice_is_recorded_once_and_must_be_on_the_ledger(api):
    best, other = row("Best", 0.81), row("Other", 0.7)
    ledger(best)
    ledger(other)
    banker.record_today([best, other], now=NOW)
    # Later the slate changes (a stronger pick appears): the recorded banker stands.
    stronger = row("Stronger", 0.9)
    ledger(stronger)
    banker.record_today([stronger, best], now=NOW)
    rows = banker.history(now=NOW)
    assert [r["home"] for r in rows] == ["Best"]

    # A pick that is not a committed ledger row is never recorded.
    later = datetime(2026, 11, 17, 7, tzinfo=timezone.utc)
    banker.record_today([row("Ghost", 0.9, "2026-11-17 15:00")], now=later)
    assert [r["day"] for r in banker.history(now=later)] == ["2026-11-16"]


def test_history_is_graded_from_the_ledger(api):
    won = row("Won", 0.8, "2026-11-14 15:00")
    ledger(won, correct=1)
    with db.get_conn() as c:
        c.execute("INSERT INTO banker_of_the_day VALUES ('2026-11-14', ?, 'E0', 'Won', 'Won Opp', 'H', 'x')",
                  (pd.Timestamp(won["date"]).isoformat(),))
    r = banker.history(now=NOW)[0]
    assert (r["result"], r["actual_h"], r["actual_a"]) == ("won", 2, 0)


def test_endpoint_uses_only_the_public_slate(api, monkeypatch):
    client, m, _sign_in = api
    public, paid_only = row("Public", 0.72), row("PaidOnly", 0.93)
    for r in (public, paid_only):
        ledger(r)
    # The full committed slate holds a stronger pick, but the public slate is
    # the first TIER_PICK_LIMIT["waitlist"] fixtures in slate order.
    monkeypatch.setattr(m, "_upcoming_slate_rows", lambda minimum_n=40: [public] + [paid_only])
    monkeypatch.setitem(m.TIER_PICK_LIMIT, "waitlist", 1)
    import nigeria.banker as nb
    real_day = nb.lagos_day
    monkeypatch.setattr(nb, "lagos_day", lambda now=None: real_day(NOW))
    body = client.get("/banker-of-the-day").json()
    assert body["today"] == "2026-11-16"
    assert body["banker"]["home"] == "Public" and body["banker"]["result"] == "pending"
    assert body["history"] == []
