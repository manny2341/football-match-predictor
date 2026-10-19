"""Stable public identity and outcome labels for published football picks.

The ledger stores one row per market selection, while the product presents
those rows as one fixture.  These helpers keep that presentation metadata out
of route handlers and, importantly, do not change or collapse ledger rows.
"""

from __future__ import annotations

import hashlib


def public_fixture_id(*, league: str, match_date: object, home: str, away: str) -> str:
    """Return a stable, non-secret ID shared by every pick for one fixture.

    Team names alone are not an identity: the competition and scheduled date
    are included so a later rematch receives a different ID.  ``match_date``
    is intentionally kept at the precision stored by the accountable ledger;
    we must not invent a kickoff time the source did not preserve.
    """

    def normalize(value: object) -> str:
        if value is not None and hasattr(value, "isoformat"):
            value = value.isoformat()
        text = " ".join(str(value or "").strip().casefold().split())
        # The same UTC instant can arrive as a datetime, a pandas timestamp or
        # an ISO string. Normalize harmless serialization differences so an ID
        # does not change merely because the caller used another date type.
        if len(text) > 10 and text[10] == " ":
            text = text[:10] + "t" + text[11:]
        if text.endswith("+00:00"):
            text = text[:-6] + "z"
        return text

    canonical = "|".join(
        (
            normalize(league),
            normalize(match_date),
            normalize(home),
            normalize(away),
        )
    )
    return "fx_" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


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
