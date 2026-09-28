"""Sport-neutral ledger foundations for basketball and tennis."""
import json

import pytest

import nigeria.db as db
from nigeria.sports import SPORTS, sport_definition, validate_sport_market


def basketball_event() -> dict:
    return {
        "sport": "basketball",
        "competition": "NBA",
        "starts_at": "2099-01-10T20:00:00Z",
        "participant_a": "Lagos Islanders",
        "participant_b": "Abuja Capitals",
        "source": "test-feed",
        "source_event_id": "nba-1001",
    }


def test_sport_registry_keeps_new_sports_in_development():
    assert SPORTS["football"].status == "live"
    assert SPORTS["football"].prediction_ledger == "picks_history"
    assert SPORTS["basketball"].status == "development"
    assert SPORTS["basketball"].prediction_ledger == "sport_predictions"
    assert SPORTS["tennis"].status == "development"
    assert validate_sport_market("basketball", "SPREAD") == ("basketball", "spread")
    assert validate_sport_market("tennis", "match_winner") == ("tennis", "match_winner")

    with pytest.raises(ValueError, match="unsupported tennis market"):
        validate_sport_market("tennis", "btts")
    with pytest.raises(ValueError, match="unsupported sport"):
        sport_definition("cricket")


def test_schema_contains_equivalent_multisport_tables_for_both_databases():
    for schema in (db.SCHEMA_SQLITE, db.SCHEMA_POSTGRES):
        assert "CREATE TABLE IF NOT EXISTS sport_events" in schema
        assert "CREATE TABLE IF NOT EXISTS sport_predictions" in schema
        for column in (
            "sport", "competition", "source_event_id", "market_key",
            "selection_key", "rules_version", "visibility", "outcome",
            "recorded_at", "published_at", "settled_at", "result_data",
        ):
            assert column in schema


def test_shadow_prediction_is_recorded_but_never_returned_by_default(api):
    event_id = db.record_sport_event(**basketball_event())
    prediction_id = db.record_sport_prediction(
        event_id=event_id,
        market_key="spread",
        selection_key="participant_a",
        line_value=-4.5,
        model_probability=0.61,
        confidence=0.74,
        book_odds=1.91,
        reasons=["pace advantage", "rest advantage"],
        rules_version="basketball-v1",
        recorded_at="2099-01-09T12:00:00Z",
    )

    assert db.list_sport_predictions() == []
    shadow = db.list_sport_predictions(sport="basketball", visibility="shadow")
    assert len(shadow) == 1
    assert shadow[0]["id"] == prediction_id
    assert shadow[0]["visibility"] == "shadow"
    assert shadow[0]["reasons"] == ["pace advantage", "rest advantage"]
    assert shadow[0]["fair_odds"] == pytest.approx(1 / 0.61)


def test_development_sports_cannot_be_published(api):
    event_id = db.record_sport_event(**basketball_event())

    with pytest.raises(db.InvalidSportRecord, match="shadow-only"):
        db.record_sport_prediction(
            event_id=event_id,
            market_key="moneyline",
            selection_key="participant_a",
            model_probability=0.58,
            confidence=0.66,
            rules_version="basketball-v1",
            visibility="published",
            recorded_at="2099-01-09T12:00:00Z",
        )


def test_football_cannot_split_its_published_ledger(api):
    event_id = db.record_sport_event(
        sport="football",
        competition="Premier League",
        starts_at="2099-01-10T20:00:00Z",
        participant_a="Arsenal",
        participant_b="Leeds",
        source="test-feed",
        source_event_id="football-1001",
    )

    with pytest.raises(db.InvalidSportRecord, match="must use picks_history"):
        db.record_sport_prediction(
            event_id=event_id,
            market_key="match_result",
            selection_key="participant_a",
            model_probability=0.58,
            confidence=0.66,
            rules_version="football-v1",
            recorded_at="2099-01-09T12:00:00Z",
        )


def test_prediction_must_exist_before_the_event_starts(api):
    event_id = db.record_sport_event(**basketball_event())

    with pytest.raises(db.InvalidSportRecord, match="before the event starts"):
        db.record_sport_prediction(
            event_id=event_id,
            market_key="moneyline",
            selection_key="participant_a",
            model_probability=0.58,
            confidence=0.66,
            rules_version="basketball-v1",
            recorded_at="2099-01-10T20:00:00Z",
        )


def test_duplicate_prediction_cannot_rewrite_the_original_probability(api):
    event_id = db.record_sport_event(**basketball_event())
    original_id = db.record_sport_prediction(
        event_id=event_id,
        market_key="total_points",
        selection_key="over",
        line_value=219.5,
        model_probability=0.57,
        confidence=0.63,
        rules_version="basketball-v1",
        recorded_at="2099-01-09T12:00:00Z",
    )
    with pytest.raises(db.InvalidSportRecord, match="immutable"):
        db.record_sport_prediction(
            event_id=event_id,
            market_key="total_points",
            selection_key="over",
            line_value=219.5,
            model_probability=0.99,
            confidence=0.99,
            rules_version="basketball-v2",
            recorded_at="2099-01-09T13:00:00Z",
        )

    repeated_id = db.record_sport_prediction(
        event_id=event_id,
        market_key="total_points",
        selection_key="over",
        line_value=219.5,
        model_probability=0.57,
        confidence=0.63,
        rules_version="basketball-v1",
        recorded_at="2099-01-09T13:00:00Z",
    )
    assert repeated_id == original_id
    stored = db.list_sport_predictions(visibility="shadow")[0]
    assert stored["model_probability"] == pytest.approx(0.57)
    assert stored["rules_version"] == "basketball-v1"


def test_settlement_is_idempotent_but_cannot_be_changed(api):
    event_id = db.record_sport_event(**basketball_event())
    prediction_id = db.record_sport_prediction(
        event_id=event_id,
        market_key="moneyline",
        selection_key="participant_a",
        model_probability=0.58,
        confidence=0.66,
        rules_version="basketball-v1",
        recorded_at="2099-01-09T12:00:00Z",
    )
    result = {"participant_a_score": 108, "participant_b_score": 101, "overtime": False}

    with pytest.raises(db.InvalidSportRecord, match="before the event is final"):
        db.settle_sport_prediction(
            prediction_id, outcome="win", result_data=result,
            settled_at="2099-01-10T23:00:00Z",
        )
    db.record_sport_event(
        **{**basketball_event(), "status": "final", "result_data": result}
    )

    assert db.settle_sport_prediction(
        prediction_id, outcome="win", result_data=result,
        settled_at="2099-01-10T23:00:00Z",
    ) is True
    assert db.settle_sport_prediction(
        prediction_id, outcome="win", result_data=result,
        settled_at="2099-01-11T00:00:00Z",
    ) is False
    with pytest.raises(db.InvalidSportRecord, match="immutable"):
        db.settle_sport_prediction(
            prediction_id, outcome="loss", result_data=result,
            settled_at="2099-01-11T00:00:00Z",
        )

    stored = db.list_sport_predictions(
        sport="basketball", visibility="shadow", settled_only=True,
    )[0]
    assert stored["outcome"] == "win"
    assert stored["result_data"] == result


def test_void_requires_reason_and_final_events_are_immutable(api):
    event_id = db.record_sport_event(**basketball_event())
    prediction_id = db.record_sport_prediction(
        event_id=event_id,
        market_key="moneyline",
        selection_key="participant_a",
        model_probability=0.58,
        confidence=0.66,
        rules_version="basketball-v1",
        recorded_at="2099-01-09T12:00:00Z",
    )
    with pytest.raises(db.InvalidSportRecord, match="require a reason"):
        db.settle_sport_prediction(prediction_id, outcome="void")

    final = {**basketball_event(), "status": "final", "result_data": {"a": 108, "b": 101}}
    assert db.record_sport_event(**final) == event_id
    assert db.settle_sport_prediction(
        prediction_id,
        outcome="void",
        void_reason="provider did not publish the required market result",
        settled_at="2099-01-10T23:00:00Z",
    ) is True
    with pytest.raises(db.InvalidSportRecord, match="final event is immutable"):
        db.record_sport_event(**{**final, "participant_a": "Changed Team"})


def test_multisport_json_columns_store_valid_json(api):
    event_id = db.record_sport_event(**basketball_event())
    db.record_sport_prediction(
        event_id=event_id,
        market_key="team_total",
        selection_key="participant_b_under",
        line_value=104.5,
        model_probability=0.55,
        confidence=0.60,
        reasons=["slow projected pace"],
        rules_version="basketball-v1",
        recorded_at="2099-01-09T12:00:00Z",
    )
    with db.get_conn() as connection:
        row = connection.execute("SELECT reasons FROM sport_predictions").fetchone()
    assert json.loads(row["reasons"]) == ["slow projected pace"]
