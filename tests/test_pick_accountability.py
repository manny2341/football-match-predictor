"""Visible picks are immutable once graded and fail closed on audit writes."""
import pytest
from fastapi import HTTPException


def _pick(**overrides):
    row = {
        "date": "2026-11-20",
        "league": "E0",
        "home": "Arsenal",
        "away": "Chelsea",
        "pick_label": "H",
        "pick_team": "Arsenal",
        "market": "1X2",
        "selection": "Arsenal to win",
        "pick_prob": 0.62,
        "confidence": 0.62,
        "fair_odds": 1.61,
        "book_odds": None,
        "edge": 0,
        "expected_score": (2, 1),
        "reasons": [],
    }
    row.update(overrides)
    return row


def test_republication_cannot_erase_a_settled_pick(api):
    import nigeria.db as db

    db.record_pick(
        match_date="2026-11-20", league="E0", home="Arsenal", away="Chelsea",
        pick_label="H", pick_team="Arsenal", pick_prob=0.62, confidence=0.62,
        fair_odds=1.61, actual_h=2, actual_a=1, correct=1,
    )
    db.record_pick(
        match_date="2026-11-20", league="E0", home="Arsenal", away="Chelsea",
        pick_label="H", pick_team="Arsenal", pick_prob=0.66, confidence=0.66,
        fair_odds=1.52,
    )

    with db.get_conn() as conn:
        row = conn.execute(
            "SELECT actual_h,actual_a,correct,pick_prob FROM picks_history "
            "WHERE match_date=? AND league=? AND home=? AND away=? AND pick_label=?",
            ("2026-11-20", "E0", "Arsenal", "Chelsea", "H"),
        ).fetchone()
    assert (row["actual_h"], row["actual_a"], row["correct"]) == (2, 1, 1)
    assert row["pick_prob"] == pytest.approx(0.66)


def test_history_preserves_the_published_market_and_selection(api):
    client, _module, _sign_in = api
    import nigeria.db as db
    from nigeria.pick_identity import public_fixture_id, public_selection_id

    db.record_pick(
        match_date="2026-11-21", league="E0", home="Arsenal", away="Chelsea",
        pick_label="AH_H_-0.5", pick_team="Arsenal", pick_prob=0.58,
        confidence=0.58, fair_odds=1.72, market="Asian Handicap",
        selection="Arsenal -0.5", actual_h=2, actual_a=0, correct=1,
    )

    body = client.get("/picks/history?n=10").json()
    row = next(p for p in body["picks"] if p["pick_label"] == "AH_H_-0.5")
    fixture_id = public_fixture_id(
        league="E0", match_date="2026-11-21", home="Arsenal", away="Chelsea",
    )
    assert row["market"] == "Asian Handicap"
    assert row["selection"] == "Arsenal -0.5"
    assert row["selection_id"] == public_selection_id(
        fixture_id=fixture_id, market="Asian Handicap", pick_label="AH_H_-0.5",
    )


def test_schema_setup_never_reopens_or_deletes_a_graded_pick(api):
    import nigeria.db as db

    db.record_pick(
        match_date="2026-11-22", league="E0", home="Arsenal", away="Chelsea",
        pick_label="YU4.5", pick_team="Under 4.5 bookings", pick_prob=0.61,
        confidence=0.61, fair_odds=1.64, market="Total bookings",
        selection="Under 4.5 bookings", correct=0,
    )
    db.ensure_schema(force=True)

    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT correct FROM picks_history WHERE match_date=? AND league=? "
            "AND home=? AND away=? AND pick_label=?",
            ("2026-11-22", "E0", "Arsenal", "Chelsea", "YU4.5"),
        ).fetchall()
    assert len(rows) == 1
    assert rows[0]["correct"] == 0


def test_undated_maintenance_voids_only_pending_rows_and_keeps_the_ledger(api):
    import nigeria.db as db

    with db.get_conn() as conn:
        for label, correct in (("PENDING", None), ("GRADED", 1)):
            conn.execute(
                "INSERT INTO picks_history "
                "(match_date, league, home, away, pick_label, pick_team, pick_prob, "
                "confidence, fair_odds, correct, created_at) "
                "VALUES ('', 'E0', ?, 'Away', ?, ?, 0.6, 0.6, 1.67, ?, ?)",
                (f"{label} Home", label, f"{label} Home", correct, "2026-11-01T00:00:00Z"),
            )

    assert db.void_invalid_picks() == 1
    with db.get_conn() as conn:
        rows = conn.execute(
            "SELECT pick_label, correct, voided, void_reason FROM picks_history "
            "WHERE pick_label IN ('PENDING', 'GRADED') ORDER BY pick_label"
        ).fetchall()

    assert len(rows) == 2
    saved = {row["pick_label"]: dict(row) for row in rows}
    assert saved["PENDING"]["correct"] is None
    assert saved["PENDING"]["voided"] == 1
    assert "cannot grade" in saved["PENDING"]["void_reason"]
    assert saved["GRADED"]["correct"] == 1
    assert saved["GRADED"]["voided"] is None
    assert saved["GRADED"]["void_reason"] is None


def test_ordinary_pick_publication_fails_closed_when_ledger_write_fails(api, monkeypatch):
    _client, module, _sign_in = api
    import nigeria.db as db

    monkeypatch.setattr(db, "record_pick", lambda **_values: (_ for _ in ()).throw(RuntimeError("db down")))
    with pytest.raises(HTTPException) as caught:
        module._record_served([_pick()])
    assert caught.value.status_code == 503
    assert caught.value.detail["error"] == "pick_publication_unavailable"


def test_pool_publication_fails_closed_when_audit_write_fails(api, monkeypatch):
    _client, module, _sign_in = api
    import nigeria.db as db

    monkeypatch.setattr(db, "record_pool_served", lambda _rows: 0)
    with pytest.raises(HTTPException) as caught:
        module._record_pool_served([_pick()])
    assert caught.value.status_code == 503
    assert caught.value.detail["error"] == "pool_audit_incomplete"
