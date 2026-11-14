from nigeria.grading import GradeResult, grade_pick, stored_correct
from nigeria.accounts import ensure_account_from_verified_identity


def test_grading_distinguishes_push_from_undecidable():
    assert grade_pick("DNB_H", 1, 1) is GradeResult.PUSH
    assert grade_pick("market_we_do_not_support", 1, 1) is GradeResult.UNDECIDABLE


def test_grading_covers_score_cards_and_half_time_markets():
    assert grade_pick("H", 2, 1) is GradeResult.WIN
    assert grade_pick("H", 0, 1) is GradeResult.LOSS
    assert grade_pick("BTTS_Y", 2, 1) is GradeResult.WIN
    assert grade_pick("O2.5", 2, 1) is GradeResult.WIN
    assert grade_pick("CS_2-1", 2, 1) is GradeResult.WIN
    assert grade_pick("AH_H-1", 2, 1) is GradeResult.PUSH
    assert grade_pick("YU4.5", 1, 0) is GradeResult.UNDECIDABLE
    assert grade_pick("YU4.5", 1, 0, cards=4) is GradeResult.WIN
    assert grade_pick("HT_ht_draw", 2, 1) is GradeResult.UNDECIDABLE
    assert grade_pick("HT_ht_draw", 2, 1, ht=(0, 0)) is GradeResult.WIN


def test_malformed_known_labels_are_undecidable_not_losses():
    assert grade_pick("O_NOT_A_LINE", 2, 1) is GradeResult.UNDECIDABLE
    assert grade_pick("AH_H_BROKEN", 2, 1) is GradeResult.UNDECIDABLE
    assert grade_pick("CS_TWO_ONE", 2, 1) is GradeResult.UNDECIDABLE


def test_storage_adapter_preserves_existing_correct_column_contract():
    assert stored_correct(GradeResult.WIN) == 1
    assert stored_correct(GradeResult.LOSS) == 0
    assert stored_correct(GradeResult.PUSH) is None
    assert stored_correct(GradeResult.UNDECIDABLE) is None


def test_tracker_records_a_known_push_without_guessing(monkeypatch):
    import nigeria.tracker as tracker

    saved = []
    monkeypatch.setattr(tracker, "tracked_bets_for", lambda email, limit: [{
        "id": "bet-1",
        "status": "pending",
        "source": "bankerai",
        "match_date": "2026-11-10",
        "league": "E0",
        "home": "Home",
        "away": "Away",
        "pick_label": "DNB_H",
    }])
    monkeypatch.setattr(
        tracker,
        "match_scores",
        lambda keys: {("2026-11-10", "E0", "Home", "Away"): (1, 1)},
    )
    monkeypatch.setattr(
        tracker,
        "set_tracked_bet_status",
        lambda **kwargs: saved.append(kwargs),
    )

    assert tracker.settle_tracked_bets("owner@example.com") == 1
    assert saved == [{
        "email": "owner@example.com",
        "bet_id": "bet-1",
        "status": "push",
        "source": "official_result",
    }]


def test_slip_response_keeps_undecidable_leg_open(api):
    client, _, sign_in = api
    sign_in("owner@example.com")
    from nigeria.db import get_conn, record_slip

    ensure_account_from_verified_identity(email="owner@example.com")
    legs = [
        {
            "match_date": "2026-11-10",
            "league": "E0",
            "home": "Home",
            "away": "Away",
            "pick_label": "UNKNOWN_MARKET",
        },
        {
            "match_date": "2026-11-10",
            "league": "E0",
            "home": "Home",
            "away": "Away",
            "pick_label": "H",
        },
    ]
    record_slip(email="owner@example.com", legs=legs, combined_odds=2.0)
    with get_conn() as connection:
        connection.execute(
            "INSERT INTO picks_history "
            "(match_date,league,home,away,pick_label,pick_team,pick_prob,fair_odds,"
            "confidence,actual_h,actual_a,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "2026-11-10", "E0", "Home", "Away", "H", "Home", 0.6, 1.67,
                60, 2, 1, "2026-11-10T08:00:00+00:00",
            ),
        )

    response = client.get(
        "/accumulator/slips?email=owner@example.com",
        headers={"Authorization": "Bearer token"},
    )

    assert response.status_code == 200
    slip = response.json()["slips"][0]
    assert slip["won"] is None
    assert [leg["grading_result"] for leg in slip["legs"]] == ["undecidable", "win"]
