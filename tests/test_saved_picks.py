"""Account-owned Saved Picks must preserve ledger and entitlement boundaries."""
import json

from nigeria.db import get_conn


PICK = {
    "match_date": "2099-05-12",
    "league": "E0",
    "home": "Arsenal",
    "away": "Chelsea",
    "pick_label": "H",
}


def _seed_pick() -> None:
    with get_conn() as c:
        c.execute(
            "INSERT INTO picks_history "
            "(match_date, league, home, away, pick_label, pick_team, pick_prob, "
            "confidence, fair_odds, edge_vs_book, expected_h, expected_a, market, "
            "selection, reasons, correct, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)",
            (
                PICK["match_date"], PICK["league"], PICK["home"], PICK["away"],
                PICK["pick_label"], PICK["home"], 0.63, 0.63, 1.59, 0.04,
                2, 1, "1X2", "Arsenal to win", json.dumps(["Home form"]),
                "2099-05-11T08:00:00+00:00",
            ),
        )


def _visible_pick():
    return {
        "date": PICK["match_date"], "league": PICK["league"],
        "home": PICK["home"], "away": PICK["away"],
        "pick_label": PICK["pick_label"],
    }


def test_saved_picks_require_verified_identity(api):
    client, _m, _sign_in = api
    assert client.get("/saved-picks").status_code == 401
    assert client.post("/saved-picks", json=PICK).status_code == 401
    assert client.delete("/saved-picks/1").status_code == 401


def test_only_currently_entitled_published_pick_can_be_saved(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    _seed_pick()
    monkeypatch.setattr(m, "picks", lambda **_kwargs: {"picks": []})

    denied = client.post("/saved-picks", json=PICK, headers={"Authorization": "Bearer test"})
    assert denied.status_code == 403
    with get_conn() as c:
        assert c.execute("SELECT COUNT(*) FROM saved_picks").fetchone()[0] == 0


def test_save_reuses_real_tier_gated_picks_flow(api):
    """Catches decorator/signature drift in the direct entitlement check."""
    client, _m, sign_in = api
    sign_in("owner@example.com")
    _seed_pick()
    response = client.post(
        "/saved-picks", json=PICK, headers={"Authorization": "Bearer test"},
    )
    assert response.status_code == 200, response.text


def test_save_is_idempotent_private_and_uses_canonical_ledger(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    _seed_pick()
    monkeypatch.setattr(m, "picks", lambda **_kwargs: {"picks": [_visible_pick()]})
    headers = {"Authorization": "Bearer test"}

    first = client.post("/saved-picks", json=PICK, headers=headers)
    second = client.post("/saved-picks", json=PICK, headers=headers)
    assert first.status_code == second.status_code == 200
    assert first.json()["pick"]["selection"] == "Arsenal to win"
    assert first.json()["pick"]["pick_prob"] == 0.63
    assert first.json()["pick"]["status"] == "pending"
    assert first.json()["pick"]["saved_id"] == second.json()["pick"]["saved_id"]

    listing = client.get("/saved-picks", headers=headers).json()
    assert listing["total"] == 1
    assert len(listing["picks"]) == 1

    sign_in("somebody-else@example.com")
    other = client.get("/saved-picks", headers=headers).json()
    assert other["total"] == 0
    saved_id = first.json()["pick"]["saved_id"]
    assert client.delete(f"/saved-picks/{saved_id}", headers=headers).status_code == 404


def test_removing_bookmark_never_deletes_published_pick(api, monkeypatch):
    client, m, sign_in = api
    sign_in("owner@example.com")
    _seed_pick()
    monkeypatch.setattr(m, "picks", lambda **_kwargs: {"picks": [_visible_pick()]})
    headers = {"Authorization": "Bearer test"}
    saved_id = client.post("/saved-picks", json=PICK, headers=headers).json()["pick"]["saved_id"]

    assert client.delete(f"/saved-picks/{saved_id}", headers=headers).status_code == 200
    with get_conn() as c:
        assert c.execute("SELECT COUNT(*) FROM saved_picks").fetchone()[0] == 0
        assert c.execute("SELECT COUNT(*) FROM picks_history").fetchone()[0] == 1
