"""Pure football-market grading shared by publication, slips and trackers.

The stored ``picks_history.correct`` column predates push-aware markets and can
only hold 1, 0 or NULL.  ``GradeResult`` keeps the two meanings of NULL apart:
a push is a known settled result with the stake returned, while undecidable
means the available result data cannot grade the selection.  Compatibility
adapters remain explicit at persistence and response boundaries.
"""
from __future__ import annotations

from enum import Enum


class GradeResult(str, Enum):
    WIN = "win"
    LOSS = "loss"
    PUSH = "push"
    UNDECIDABLE = "undecidable"


def _binary(value: bool) -> GradeResult:
    return GradeResult.WIN if value else GradeResult.LOSS


def stored_correct(result: GradeResult) -> int | None:
    """Translate a typed verdict to the legacy ``correct`` column contract."""
    if result is GradeResult.WIN:
        return 1
    if result is GradeResult.LOSS:
        return 0
    return None


def grade_pick(
    pick_label: str,
    home: int,
    away: int,
    *,
    cards: int | None = None,
    ht: tuple[int, int] | None = None,
) -> GradeResult:
    """Grade one canonical market label from official result facts.

    Unknown or malformed labels are undecidable rather than losses.  Markets
    that require facts not present in the feed are also undecidable, while
    exact Draw-No-Bet and whole-line handicap ties are explicit pushes.
    """
    total = home + away
    label = str(pick_label or "").upper().strip()

    if label == "H":
        return _binary(home > away)
    if label == "D":
        return _binary(home == away)
    if label == "A":
        return _binary(away > home)

    if label == "1X":
        return _binary(home >= away)
    if label == "X2":
        return _binary(away >= home)
    if label == "12":
        return _binary(home != away)

    if label in {"BTTS_Y", "BTTSY"}:
        return _binary(home >= 1 and away >= 1)
    if label in {"BTTS_N", "BTTSN"}:
        return _binary(home == 0 or away == 0)

    if label.startswith(("O", "U")) and any(ch.isdigit() for ch in label):
        try:
            threshold = float(label[1:])
        except ValueError:
            return GradeResult.UNDECIDABLE
        return _binary(total > threshold if label.startswith("O") else total < threshold)

    if label in {"DNB_H", "DNBH"}:
        return GradeResult.PUSH if home == away else _binary(home > away)
    if label in {"DNB_A", "DNBA"}:
        return GradeResult.PUSH if home == away else _binary(away > home)

    if label.startswith("AH_"):
        try:
            body = label[3:]
            side = body[0]
            if side not in {"H", "A"}:
                return GradeResult.UNDECIDABLE
            handicap = float(body[1:])
        except (ValueError, IndexError):
            return GradeResult.UNDECIDABLE
        adjusted_home = home + (handicap if side == "H" else 0.0)
        adjusted_away = away + (handicap if side == "A" else 0.0)
        if adjusted_home == adjusted_away:
            return GradeResult.PUSH
        return _binary(adjusted_home > adjusted_away if side == "H" else adjusted_away > adjusted_home)

    if label.startswith(("YO", "YU")) and any(ch.isdigit() for ch in label):
        if cards is None:
            return GradeResult.UNDECIDABLE
        try:
            threshold = float(label[2:])
        except ValueError:
            return GradeResult.UNDECIDABLE
        return _binary(cards > threshold if label.startswith("YO") else cards < threshold)

    if label.startswith("HT_"):
        if ht is None:
            return GradeResult.UNDECIDABLE
        half_home, half_away = ht
        key = label[3:].lower()
        if key in {"ht_home", "home", "h"}:
            return _binary(half_home > half_away)
        if key in {"ht_away", "away", "a"}:
            return _binary(half_away > half_home)
        if key in {"ht_draw", "draw", "d"}:
            return _binary(half_home == half_away)
        return GradeResult.UNDECIDABLE

    if label.startswith("CS_") or "-" in label:
        try:
            expected_home, expected_away = label.removeprefix("CS_").split("-")
            return _binary(int(expected_home) == home and int(expected_away) == away)
        except (ValueError, TypeError):
            return GradeResult.UNDECIDABLE

    return GradeResult.UNDECIDABLE
