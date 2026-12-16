"""Today's open match: one fixture a day whose full market grid any visitor
can see, so a free reader knows what the paid grid holds before paying.

The free tier used to meet a lock and a list of market names ("BTTS, Over/
Under 0.5-5.5, European + Asian handicaps"). Someone who does not already
know those terms has nothing to picture, so the lock sold nothing.

The rule: from the PUBLIC slate (the free picks an anonymous visitor already
sees on /picks), the domestic-league fixtures only, since a European or
international tie is priced on Elo and has no goals markets to show. Of
those, the earliest Lagos kickoff day, then the highest published chance,
then the earlier kickoff. Choosing from the public slate means the open
match never reveals a fixture only paid plans see a pick on. The slate drops
kicked-off matches, so once the open match starts the next one takes over.

Everything shown for it is a live, pre-kickoff model run: nothing here is
worked out after a result.
"""
from __future__ import annotations

import time
from typing import Any, Callable

from nigeria.banker import _kickoff_day

CACHE_SECONDS = 300
_cache: dict[str, Any] = {"at": 0.0, "value": None}


def choose(public_slate: list[dict[str, Any]], domestic: Callable[[str], bool]) -> dict[str, Any] | None:
    """The open match by the fixed rule, or None. Pure: no I/O."""
    rows = [r for r in public_slate
            if domestic(str(r.get("league") or "")) and r.get("home") and r.get("away")
            and _kickoff_day(r) is not None]
    if not rows:
        return None
    return sorted(rows, key=lambda r: (
        _kickoff_day(r), -float(r.get("pick_prob") or 0), str(r.get("date")),
    ))[0]


def current(load: Callable[[], list[dict[str, Any]]],
            domestic: Callable[[str], bool]) -> dict[str, Any] | None:
    """The open match now, cached for five minutes. A failure to read the
    slate means no open match, never an error on the predictor."""
    now = time.monotonic()
    if _cache["at"] and now - _cache["at"] < CACHE_SECONDS:
        return _cache["value"]
    try:
        value = choose(load(), domestic)
    except Exception as e:
        print(f"! [open_match] choosing the open match failed: {type(e).__name__}")
        value = None
    _cache.update(at=now, value=value)
    return value


def reset_cache() -> None:
    _cache.update(at=0.0, value=None)
