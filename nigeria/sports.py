"""Sport and market registry for BankerAI's multi-sport foundation.

Football remains the only live product. Basketball and tennis are deliberately
``development`` so their shadow predictions cannot leak into customer-facing
surfaces before a real feed, grader, and settled track record are validated.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class SportDefinition:
    key: str
    label: str
    status: str
    prediction_ledger: str
    participant_label: str
    markets: frozenset[str]


SPORTS: dict[str, SportDefinition] = {
    "football": SportDefinition(
        key="football",
        label="Football",
        status="live",
        prediction_ledger="picks_history",
        participant_label="team",
        markets=frozenset({
            "match_result", "double_chance", "btts", "total_goals",
            "asian_handicap", "correct_score", "draw_no_bet",
        }),
    ),
    "basketball": SportDefinition(
        key="basketball",
        label="Basketball",
        status="development",
        prediction_ledger="sport_predictions",
        participant_label="team",
        markets=frozenset({
            "moneyline", "spread", "total_points", "team_total",
        }),
    ),
    "tennis": SportDefinition(
        key="tennis",
        label="Tennis",
        status="development",
        prediction_ledger="sport_predictions",
        participant_label="player",
        markets=frozenset({
            "match_winner", "set_handicap", "total_games", "correct_set_score",
        }),
    ),
}


def sport_definition(sport: str) -> SportDefinition:
    """Return a normalized sport definition or reject an unknown sport."""
    key = (sport or "").strip().lower()
    try:
        return SPORTS[key]
    except KeyError as exc:
        raise ValueError(f"unsupported sport: {sport!r}") from exc


def validate_sport_market(sport: str, market_key: str) -> tuple[str, str]:
    """Normalize and validate a sport/market pair."""
    definition = sport_definition(sport)
    market = (market_key or "").strip().lower()
    if market not in definition.markets:
        raise ValueError(f"unsupported {definition.key} market: {market_key!r}")
    return definition.key, market


def sport_is_live(sport: str) -> bool:
    return sport_definition(sport).status == "live"
