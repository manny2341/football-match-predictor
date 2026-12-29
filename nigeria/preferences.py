"""Normalization and serialization for account personalization settings."""
from __future__ import annotations

import json
import re
from typing import Any


RISK_TOLERANCES = {"safe", "balanced", "aggressive"}
PREFERENCE_MARKETS = {
    "1x2", "double_chance", "btts", "over_under", "handicap",
    "correct_score", "accumulators",
}
DEFAULT_PREFERENCES = {
    "risk_tolerance": "balanced",
    "favourite_leagues": [],
    "favourite_teams": [],
    "preferred_markets": [
        "1x2", "double_chance", "btts", "over_under", "handicap",
    ],
}
_LEAGUE_CODE = re.compile(r"^[A-Za-z0-9_-]{1,16}$")


def _unique_strings(value: Any, *, limit: int, max_length: int) -> list[str]:
    if not isinstance(value, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in value[:limit]:
        if not isinstance(item, str):
            continue
        clean = item.strip()
        if not clean or len(clean) > max_length or clean in seen:
            continue
        seen.add(clean)
        out.append(clean)
    return out


def normalize_preferences(value: dict[str, Any]) -> dict[str, Any]:
    """Return the bounded preference shape accepted by every client."""
    risk = str(value.get("risk_tolerance") or "").strip().lower()
    if risk not in RISK_TOLERANCES:
        risk = DEFAULT_PREFERENCES["risk_tolerance"]

    leagues = [
        code for code in _unique_strings(
            value.get("favourite_leagues"), limit=50, max_length=16,
        )
        if _LEAGUE_CODE.fullmatch(code)
    ]
    teams = _unique_strings(
        value.get("favourite_teams"), limit=100, max_length=100,
    )
    markets = [
        market for market in _unique_strings(
            value.get("preferred_markets"), limit=len(PREFERENCE_MARKETS), max_length=32,
        )
        if market in PREFERENCE_MARKETS
    ]
    return {
        "risk_tolerance": risk,
        "favourite_leagues": leagues,
        "favourite_teams": teams,
        "preferred_markets": markets,
    }


def preferences_from_user(user: dict[str, Any] | None) -> dict[str, Any]:
    """Decode the legacy JSON columns defensively and include sync metadata."""
    if not user:
        return {
            "preferences": normalize_preferences(dict(DEFAULT_PREFERENCES)),
            "updated_at": None,
        }
    if not user.get("preferences_updated_at"):
        # These columns predate account sync and were populated with schema
        # defaults for every existing account. Until a user saves, they are
        # not evidence of a personal choice and must not override the current
        # product defaults (or a device's first-sync upload).
        return {
            "preferences": normalize_preferences(dict(DEFAULT_PREFERENCES)),
            "updated_at": None,
        }

    def decoded(column: str, fallback: list[str]) -> list[str]:
        raw = user.get(column)
        if isinstance(raw, list):
            return raw
        try:
            value = json.loads(raw) if raw else fallback
            return value if isinstance(value, list) else fallback
        except (TypeError, ValueError, json.JSONDecodeError):
            return fallback

    prefs = normalize_preferences({
        "risk_tolerance": user.get("risk_tolerance"),
        "favourite_leagues": decoded("favourite_leagues", []),
        "favourite_teams": decoded("favourite_teams", []),
        "preferred_markets": decoded(
            "preferred_markets", DEFAULT_PREFERENCES["preferred_markets"],
        ),
    })
    return {
        "preferences": prefs,
        "updated_at": user.get("preferences_updated_at"),
    }


def preference_market(market: str | None) -> str | None:
    """Map model market labels to the preference keys used by clients."""
    value = (market or "1X2").lower()
    if "1x2" in value:
        return "1x2"
    if "double chance" in value:
        return "double_chance"
    if "btts" in value or "both teams" in value:
        return "btts"
    if "over/under" in value or "over" in value or "under" in value:
        return "over_under"
    if "handicap" in value or "asian" in value:
        return "handicap"
    if "correct score" in value:
        return "correct_score"
    if "clean sheet" in value:
        return "1x2"
    return None


def filter_pick_preferences(
    rows: list[dict[str, Any]], preferences: dict[str, Any], *, limit: int,
) -> list[dict[str, Any]]:
    """Filter before the tier cap, then promote a bounded share of favourites.

    This changes only which already-audited rows are surfaced. It never edits
    a prediction, probability or price.
    """
    leagues = set(preferences.get("favourite_leagues") or [])
    match_markets = {
        market for market in (preferences.get("preferred_markets") or [])
        if market != "accumulators"
    }
    filtered = [
        row for row in rows
        if (not leagues or row.get("league") in leagues)
        and (
            not match_markets
            or preference_market(row.get("market")) in match_markets
        )
    ]

    favourite_teams = set(preferences.get("favourite_teams") or [])
    if not favourite_teams or not filtered:
        return filtered

    promoted = [
        row for row in filtered
        if row.get("home") in favourite_teams
        or row.get("away") in favourite_teams
    ]
    if not promoted:
        return filtered

    # Favourite teams may occupy at most 40% of the tier allowance. That is
    # enough to make the feed personal without turning it into a one-club page.
    favourite_cap = max(1, min(len(promoted), (max(1, limit) * 2 + 4) // 5))
    chosen = promoted[:favourite_cap]
    chosen_ids = {id(row) for row in chosen}
    return chosen + [row for row in filtered if id(row) not in chosen_ids]


def widen_pick_preferences(
    rows: list[dict[str, Any]], preferences: dict[str, Any], *, limit: int,
) -> tuple[list[dict[str, Any]], str | None]:
    """The reader's own picks or, when there are none, the nearest we have.

    Favourites are a preference, not an entitlement, so they must not empty a
    feed. An account following 11 leagues that were all on a winter break got
    no picks while a signed-out visitor got three. Leagues are dropped first,
    then markets, the order web/lib/personalize.ts already used; it never got
    the chance, because this list reached it empty.

    The second value says what was dropped ("leagues" or "all") so the page
    can tell the reader. Emails keep the strict filter: sending someone a
    league they did not choose is worse than sending nothing.
    """
    own = filter_pick_preferences(rows, preferences, limit=limit)
    if own or not rows:
        return own, None
    any_league = filter_pick_preferences(
        rows, {**preferences, "favourite_leagues": []}, limit=limit,
    )
    if any_league:
        return any_league, "leagues"
    return filter_pick_preferences(
        rows, {**preferences, "favourite_leagues": [], "preferred_markets": []}, limit=limit,
    ), "all"
