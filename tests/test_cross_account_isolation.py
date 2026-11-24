"""Reader B, signed in with a real token, can never reach reader A's records.

The outside-in self-test of 24 Nov 2026 proved the private routes refuse a
caller with NO token. That leaves the case a penetration tester tries first:
a genuine signed-in reader who changes an id in the URL or an email in the
request (OWASP API1, broken object-level authorisation). These tests pin it
for every private record type: tracker bets, bankroll, saved picks, saved
slips and Coach conversations (docs/security/05-launch-checklist.md S-9).

Each test writes as A, then switches the verified identity to B and tries to
list, read, change and delete A's rows, including by sending A's email.
"""
import json
from uuid import uuid4

from nigeria.db import get_conn, record_slip, save_pick_for

A = "reader-a@example.com"
B = "reader-b@example.com"
AUTH = {"Authorization": "Bearer test"}


def _as(sign_in, email):
    sign_in(email)
    return AUTH


def _manual_bet():
    return {
        "id": str(uuid4()),
        "date_placed": "2026-09-29T10:00:00Z",
        "match_date": "2026-09-30T18:00:00Z",
        "league": "E0", "home": "Arsenal", "away": "Chelsea",
        "pick_label": "H", "market": "1X2", "selection": "Arsenal to win",
        "odds": 2.1, "stake": 1000, "source": "custom", "status": "pending",
        "notes": "A's private note",
    }


def test_tracker_bets_and_bankroll_stay_with_their_owner(api):
    client, _m, sign_in = api
    bet = _manual_bet()
    assert client.post("/tracker/bets", json=bet, headers=_as(sign_in, A)).status_code == 200
    assert client.put("/tracker/bankroll", json={"bankroll": 50000}, headers=AUTH).status_code == 200

    headers_b = _as(sign_in, B)
    snapshot = client.get("/tracker", headers=headers_b).json()
    assert snapshot["bets"] == []
    # B sees the new-account default, never A's figure.
    assert snapshot.get("bankroll") != 50000
    # A's email on the query string changes nothing: identity is the token.
    spoofed = client.get(f"/tracker?email={A}", headers=headers_b).json()
    assert spoofed["bets"] == []
    # Guessing A's bet id: not found, and A's row is untouched.
    assert client.patch(f"/tracker/bets/{bet['id']}", json={"status": "win"},
                        headers=headers_b).status_code == 404
    assert client.delete(f"/tracker/bets/{bet['id']}", headers=headers_b).status_code == 404

    mine = client.get("/tracker", headers=_as(sign_in, A)).json()
    assert [b["id"] for b in mine["bets"]] == [bet["id"]]
    assert mine["bets"][0]["status"] == "pending"
    assert mine["bets"][0]["notes"] == "A's private note"
    assert mine["bankroll"] == 50000
    assert "email" not in mine["bets"][0]


def test_saved_picks_cannot_be_listed_or_removed_by_another_reader(api):
    client, _m, sign_in = api
    with get_conn() as c:
        c.execute(
            "INSERT INTO picks_history (match_date, league, home, away, pick_label, pick_team, "
            "pick_prob, confidence, fair_odds, market, selection, reasons, created_at) "
            "VALUES ('2099-05-12','E0','Arsenal','Chelsea','H','Arsenal',0.63,0.63,1.59,"
            "'1X2','Arsenal to win',?, '2099-05-11T08:00:00+00:00')",
            (json.dumps(["Home form"]),),
        )
    saved = save_pick_for(email=A, match_date="2099-05-12", league="E0",
                          home="Arsenal", away="Chelsea", pick_label="H")

    headers_b = _as(sign_in, B)
    assert client.get("/saved-picks", headers=headers_b).json()["total"] == 0
    assert client.delete(f"/saved-picks/{saved['id']}", headers=headers_b).status_code == 404
    assert client.get("/saved-picks", headers=_as(sign_in, A)).json()["total"] == 1


def test_saved_slips_are_read_from_the_token_not_the_email_parameter(api):
    client, _m, sign_in = api
    record_slip(email=A, combined_odds=3.2, legs=[
        {"match_date": "2099-05-12", "league": "E0", "home": "Arsenal",
         "away": "Chelsea", "pick_label": "H"},
        {"match_date": "2099-05-12", "league": "SP1", "home": "Getafe",
         "away": "Sevilla", "pick_label": "A"},
    ])
    headers_b = _as(sign_in, B)
    listing = client.get(f"/accumulator/slips?email={A}", headers=headers_b)
    assert listing.status_code == 200
    assert listing.json().get("slips", []) == []
    # Planting a slip "for" A while signed in as B writes it to B, never to A.
    planted = client.post("/accumulator/slips", headers=headers_b, json={
        "email": A, "combined_odds": 2.0, "legs": [
        {"match_date": "2099-05-12", "league": "E0", "home": "Arsenal",
         "away": "Chelsea", "pick_label": "H"},
        {"match_date": "2099-05-12", "league": "SP1", "home": "Getafe",
         "away": "Sevilla", "pick_label": "A"},
    ],
    })
    if planted.status_code == 200:
        with get_conn() as c:
            owners = {r[0] for r in c.execute("SELECT email FROM accumulator_slips").fetchall()}
        assert owners == {A, B}
        a_slips = client.get(f"/accumulator/slips?email={A}", headers=_as(sign_in, A)).json()["slips"]
        assert len(a_slips) == 1


def test_coach_conversations_cannot_be_read_overwritten_or_deleted_by_id(api):
    client, _m, sign_in = api
    body = {
        "title": "A's chat",
        "context": {"league": "E0", "home": "Arsenal", "away": "Chelsea"},
        "messages": [{"id": "u1", "role": "user", "parts": [{"type": "text", "text": "private question"}]}],
    }
    assert client.put("/coach/conversations/c-a", json=body, headers=_as(sign_in, A)).status_code == 200

    headers_b = _as(sign_in, B)
    assert client.get("/coach/conversations", headers=headers_b).json()["conversations"] == []
    assert client.get("/coach/conversations/c-a", headers=headers_b).status_code == 404
    assert client.delete("/coach/conversations/c-a", headers=headers_b).status_code == 404
    # Writing to the same id as B creates B's own copy; A's text is untouched.
    hijack = dict(body, title="B overwrote it")
    assert client.put("/coach/conversations/c-a", json=hijack, headers=headers_b).status_code == 200

    a_copy = client.get("/coach/conversations/c-a", headers=_as(sign_in, A)).json()["conversation"]
    assert a_copy["title"] == "A's chat"
