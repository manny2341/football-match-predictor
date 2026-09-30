"""User-owned bet tracker validation and automatic settlement.

Tracker rows are deliberately separate from ``picks_history``. They contain a
customer's own bookmaker price and stake, so their P&L is personal history and
must never enter BankerAI's published model-performance denominator.
"""
from __future__ import annotations

from datetime import datetime, timezone
from math import isfinite
from typing import Iterable

from nigeria.db import (
    InvalidPick,
    create_tracked_bet,
    grade_leg,
    match_scores,
    set_tracked_bet_status,
    tracked_bets_for,
)


TRACKER_STATUSES = {"pending", "win", "loss", "push"}
TRACKER_SOURCES = {"bankerai", "custom"}


def _bounded_text(value: object, *, field: str, maximum: int,
                  required: bool = False) -> str | None:
    text = str(value or "").strip()
    if required and not text:
        raise InvalidPick(f"{field} is required")
    if len(text) > maximum:
        raise InvalidPick(f"{field} is too long")
    return text or None


def _finite_number(value: object, *, field: str, minimum: float,
                   maximum: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise InvalidPick(f"{field} must be a number") from None
    if not isfinite(number) or number < minimum or number > maximum:
        raise InvalidPick(f"{field} must be between {minimum:g} and {maximum:g}")
    return number


def _optional_number(value: object, *, field: str, minimum: float,
                     maximum: float) -> float | None:
    if value is None or value == "":
        return None
    return _finite_number(value, field=field, minimum=minimum, maximum=maximum)


def _iso(value: object, *, field: str, required: bool = False) -> str | None:
    text = _bounded_text(value, field=field, maximum=40, required=required)
    if text is None:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise InvalidPick(f"{field} must be an ISO date") from None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc).isoformat(timespec="seconds")


def normalise_tracked_bet(raw: dict, *, imported: bool = False) -> dict:
    """Validate browser input before it reaches either database dialect."""
    source = str(raw.get("source") or "custom").strip().lower()
    status = str(raw.get("status") or "pending").strip().lower()
    if source not in TRACKER_SOURCES:
        raise InvalidPick("source must be bankerai or custom")
    if status not in TRACKER_STATUSES:
        raise InvalidPick("invalid tracker status")

    bet_id = _bounded_text(raw.get("id"), field="id", maximum=64, required=True)
    # Current clients generate UUIDs. Older browser-only builds used a short
    # random fallback, so migration accepts a conservative identifier alphabet
    # rather than discarding those customers' records.
    if not all(ch.isalnum() or ch in "_.:-" for ch in str(bet_id)):
        raise InvalidPick("id contains unsupported characters")

    date_placed = _iso(raw.get("date_placed"), field="date_placed", required=True)
    date_settled = _iso(raw.get("date_settled"), field="date_settled")
    if status == "pending":
        date_settled = None
    elif date_settled is None:
        # Legacy local records did not always keep this field. Preserve their
        # settled state without inventing an earlier time than the import.
        date_settled = datetime.now(timezone.utc).isoformat(timespec="seconds")

    return {
        "id": bet_id,
        "date_placed": date_placed,
        "match_date": _iso(raw.get("match_date"), field="match_date"),
        "league": _bounded_text(raw.get("league"), field="league", maximum=32),
        "home": _bounded_text(raw.get("home"), field="home", maximum=120),
        "away": _bounded_text(raw.get("away"), field="away", maximum=120),
        "pick_label": _bounded_text(raw.get("pick_label"), field="pick_label", maximum=80),
        "market": _bounded_text(raw.get("market"), field="market", maximum=100),
        "selection": _bounded_text(raw.get("selection"), field="selection", maximum=160, required=True),
        "odds": _finite_number(raw.get("odds"), field="odds", minimum=1.01, maximum=10000),
        "stake": _finite_number(raw.get("stake"), field="stake", minimum=0.01, maximum=1_000_000_000_000),
        "pick_prob": _optional_number(raw.get("pick_prob"), field="pick_prob", minimum=0, maximum=1),
        "fair_odds": _optional_number(raw.get("fair_odds"), field="fair_odds", minimum=1, maximum=10000),
        "source": source,
        "status": status,
        "outcome_source": "import" if imported and status != "pending" else None,
        "date_settled": date_settled,
        "bookmaker": _bounded_text(raw.get("bookmaker"), field="bookmaker", maximum=80),
        "notes": _bounded_text(raw.get("notes"), field="notes", maximum=500),
    }


def save_tracked_bet(*, email: str, raw: dict, imported: bool = False) -> dict:
    bet = normalise_tracked_bet(raw, imported=imported)
    return create_tracked_bet(
        email=email,
        bet=bet,
        event_source="import" if imported else "user",
    )


def import_tracked_bets(*, email: str, rows: Iterable[dict]) -> dict:
    imported = existing = rejected = 0
    errors: list[dict] = []
    known_ids = {b["id"] for b in tracked_bets_for(email, 1000)}
    for index, raw in enumerate(rows):
        try:
            row = save_tracked_bet(email=email, raw=raw, imported=True)
            if row["id"] in known_ids:
                existing += 1
            else:
                imported += 1
                known_ids.add(row["id"])
        except (InvalidPick, KeyError) as exc:
            rejected += 1
            if len(errors) < 20:
                errors.append({"index": index, "error": str(exc)})
    return {
        "imported": imported,
        "existing": existing,
        "rejected": rejected,
        "errors": errors,
    }


def _score_settleable(label: str) -> bool:
    value = label.upper().strip()
    if value in {"H", "D", "A", "1X", "X2", "12", "BTTS_Y", "BTTSY", "BTTS_N", "BTTSN", "DNB_H", "DNBH", "DNB_A", "DNBA"}:
        return True
    return value.startswith(("O", "U", "CS_", "AH_")) and any(ch.isdigit() for ch in value)


def _known_push(label: str, home: int, away: int) -> bool:
    value = label.upper().strip()
    if value in {"DNB_H", "DNBH", "DNB_A", "DNBA"}:
        return home == away
    if value.startswith("AH_"):
        try:
            body = value[3:]
            side, handicap = body[0], float(body[1:])
            adjusted_home = home + (handicap if side == "H" else 0)
            adjusted_away = away + (handicap if side == "A" else 0)
            return adjusted_home == adjusted_away
        except (ValueError, IndexError):
            return False
    return False


def settle_tracked_bets(email: str) -> int:
    """Settle only BankerAI-linked score markets from official result rows."""
    pending = [
        row for row in tracked_bets_for(email, 1000)
        if row["status"] == "pending"
        and row["source"] == "bankerai"
        and row.get("match_date")
        and row.get("league")
        and row.get("home")
        and row.get("away")
        and row.get("pick_label")
        and _score_settleable(str(row["pick_label"]))
    ]
    scores = match_scores([
        (str(row["match_date"])[:10], row["league"], row["home"], row["away"])
        for row in pending
    ])
    settled = 0
    for row in pending:
        score = scores.get((str(row["match_date"])[:10], row["league"], row["home"], row["away"]))
        if score is None:
            continue
        verdict = grade_leg(str(row["pick_label"]), score[0], score[1])
        if verdict is None and not _known_push(str(row["pick_label"]), score[0], score[1]):
            continue
        status = "push" if verdict is None else "win" if verdict else "loss"
        set_tracked_bet_status(
            email=email,
            bet_id=str(row["id"]),
            status=status,
            source="official_result",
        )
        settled += 1
    return settled
