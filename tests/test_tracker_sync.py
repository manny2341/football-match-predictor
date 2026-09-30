"""Account tracker ownership, migration and settlement guarantees."""
from uuid import uuid4

from nigeria.db import get_conn


def _bet(**overrides):
    row = {
        "id": str(uuid4()),
        "date_placed": "2026-09-29T10:00:00Z",
        "match_date": "2026-09-30T18:00:00Z",
        "league": "E0",
        "home": "Arsenal",
        "away": "Chelsea",
        "pick_label": "H",
        "market": "1X2",
        "selection": "Arsenal to win",
        "odds": 2.1,
        "stake": 1000,
        "pick_prob": 0.58,
        "fair_odds": 1.72,
        "source": "bankerai",
        "status": "pending",
    }
    row.update(overrides)
    return row


def _headers(sign_in, email="owner@example.com"):
    sign_in(email)
    return {"Authorization": "Bearer test"}


def test_tracker_requires_verified_identity(api):
    client, _module, sign_in = api
    sign_in(None)
    assert client.get("/tracker").status_code == 401
    assert client.post("/tracker/bets", json=_bet()).status_code == 401
    assert client.put("/tracker/bankroll", json={"bankroll": 5000}).status_code == 401


def test_tracker_rows_are_owned_and_not_addressable_by_email(api):
    client, _module, sign_in = api
    owner_headers = _headers(sign_in)
    created = client.post("/tracker/bets", json=_bet(), headers=owner_headers)
    assert created.status_code == 200
    assert "email" not in created.json()["bet"]

    other_headers = _headers(sign_in, "other@example.com")
    other = client.get("/tracker", headers=other_headers).json()
    assert other["bets"] == []

    owner_headers = _headers(sign_in)
    assert len(client.get("/tracker", headers=owner_headers).json()["bets"]) == 1


def test_two_accounts_can_use_the_same_browser_record_id(api):
    client, _module, sign_in = api
    shared = _bet(id="legacy-shared-id")
    first = _headers(sign_in, "first@example.com")
    assert client.post("/tracker/bets", json=shared, headers=first).status_code == 200
    second = _headers(sign_in, "second@example.com")
    assert client.post("/tracker/bets", json=shared, headers=second).status_code == 200
    assert len(client.get("/tracker", headers=second).json()["bets"]) == 1


def test_new_tracker_row_cannot_bypass_settlement_audit(api):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    response = client.post(
        "/tracker/bets",
        json=_bet(status="win", date_settled="2026-09-30T20:00:00Z"),
        headers=headers,
    )
    assert response.status_code == 400
    assert "must start pending" in response.json()["detail"]
    assert client.get("/tracker", headers=headers).json()["bets"] == []


def test_local_import_is_idempotent(api):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    legacy = _bet(
        match_date=None,
        pick_label=None,
        fair_odds=None,
        status="win",
        date_settled=None,
    )
    first = client.post("/tracker/import", json={"bets": [legacy]}, headers=headers)
    second = client.post("/tracker/import", json={"bets": [legacy]}, headers=headers)
    assert first.json() == {"imported": 1, "existing": 0, "rejected": 0, "errors": []}
    assert second.json() == {"imported": 0, "existing": 1, "rejected": 0, "errors": []}
    snapshot = client.get("/tracker", headers=headers).json()
    assert len(snapshot["bets"]) == 1
    assert snapshot["bets"][0]["outcome_source"] == "import"


def test_custom_status_changes_are_audited(api):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    bet = _bet(source="custom", match_date=None, pick_label=None,
               pick_prob=None, fair_odds=None)
    client.post("/tracker/bets", json=bet, headers=headers)
    changed = client.patch(
        f"/tracker/bets/{bet['id']}", json={"status": "loss"}, headers=headers,
    )
    assert changed.status_code == 200
    assert changed.json()["bet"]["status"] == "loss"
    assert changed.json()["bet"]["outcome_source"] == "manual"
    with get_conn() as c:
        rows = c.execute(
            "SELECT old_status,new_status,source FROM tracked_bet_events "
            "WHERE bet_id=? ORDER BY id", (bet["id"],),
        ).fetchall()
    assert [tuple(row) for row in rows] == [
        (None, "pending", "user"),
        ("pending", "loss", "manual"),
    ]


def test_linked_bet_settles_from_official_score_and_is_not_manually_editable(api, monkeypatch):
    client, _module, sign_in = api
    headers = _headers(sign_in)
    bet = _bet()
    assert client.post("/tracker/bets", json=bet, headers=headers).status_code == 200
    manual = client.patch(
        f"/tracker/bets/{bet['id']}", json={"status": "loss"}, headers=headers,
    )
    assert manual.status_code == 409

    monkeypatch.setattr(
        "nigeria.tracker.match_scores",
        lambda keys: {("2026-09-30", "E0", "Arsenal", "Chelsea"): (2, 0)},
    )
    snapshot = client.get("/tracker", headers=headers).json()
    assert snapshot["auto_settled"] == 1
    assert snapshot["bets"][0]["status"] == "win"
    assert snapshot["bets"][0]["outcome_source"] == "official_result"


def test_tracker_bankroll_is_per_account(api):
    client, _module, sign_in = api
    owner = _headers(sign_in)
    assert client.put("/tracker/bankroll", json={"bankroll": 25000}, headers=owner).json()["bankroll"] == 25000
    assert client.get("/tracker", headers=owner).json()["bankroll"] == 25000

    other = _headers(sign_in, "other@example.com")
    assert client.get("/tracker", headers=other).json()["bankroll"] == 10000


def test_delete_cannot_cross_accounts(api):
    client, _module, sign_in = api
    owner = _headers(sign_in)
    bet = _bet()
    client.post("/tracker/bets", json=bet, headers=owner)

    other = _headers(sign_in, "other@example.com")
    assert client.delete(f"/tracker/bets/{bet['id']}", headers=other).status_code == 404

    owner = _headers(sign_in)
    assert client.get("/tracker", headers=owner).json()["bets"]
