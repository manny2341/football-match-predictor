"""Stable public identity and outcome labels for published football picks.

The ledger stores one row per market selection, while the product presents
those rows as one fixture.  These helpers keep that presentation metadata out
of route handlers and, importantly, do not change or collapse ledger rows.
"""

from __future__ import annotations

import hashlib


def _normalize_identity_part(value: object) -> str:
    if value is not None and hasattr(value, "isoformat"):
        value = value.isoformat()
    text = " ".join(str(value or "").strip().casefold().split())
    if len(text) > 10 and text[10] == " ":
        text = text[:10] + "t" + text[11:]
    if text.endswith("+00:00"):
        text = text[:-6] + "z"
    return text


def public_fixture_id(*, league: str, match_date: object, home: str, away: str) -> str:
    """Return a stable, non-secret ID shared by every pick for one fixture.

    Team names alone are not an identity: the competition and scheduled date
    are included so a later rematch receives a different ID.  ``match_date``
    is intentionally kept at the precision stored by the accountable ledger;
    we must not invent a kickoff time the source did not preserve.
    """

    canonical = "|".join(
        (
            _normalize_identity_part(league),
            _normalize_identity_part(match_date),
            _normalize_identity_part(home),
            _normalize_identity_part(away),
        )
    )
    return "fx_" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def public_selection_id(*, fixture_id: str, market: str, pick_label: str) -> str:
    """Return a stable public identity for one market selection.

    The ledger row ID remains private and database-specific.  This identity is
    derived only from the public fixture and canonical selection facts, so it
    is safe to carry through browsers, saved picks and accumulator state.
    """
    canonical = "|".join(
        (
            _normalize_identity_part(fixture_id),
            _normalize_identity_part(market),
            _normalize_identity_part(pick_label),
        )
    )
    return "sel_" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def published_pick_status(*, correct: object, voided: object = False) -> str:
    """Map ledger state to the plain result word shown beside one selection."""

    if bool(voided):
        return "void"
    if correct is None:
        return "pending"
    return "won" if bool(correct) else "lost"


def kickoff_precision(value: object, explicit: object = None) -> str:
    """Say whether a stored date contains a trustworthy kickoff time."""

    if explicit in {"date", "datetime"}:
        return str(explicit)
    if value is None:
        return "date"
    if hasattr(value, "hour"):
        has_time = any(int(getattr(value, part, 0) or 0) for part in ("hour", "minute", "second"))
        return "datetime" if has_time else "date"
    text = str(value).strip()
    return "date" if len(text) == 10 or "T" not in text and " " not in text else "datetime"
