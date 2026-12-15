"""How often picks at a given estimated chance have actually landed.

The accumulator's hit chance multiplies its legs' chances, so a small
over-confidence per leg compounds: picks published at 80-85% have landed about
78% of the time, and a four-leg slip of them read about 5 points too high.
Backtested on ~13,000 same-day slips built from settled picks (15 Dec 2026),
the slip chance overstated the real win rate at every size; recalibrating each
leg against this table, before the existing correlation discount, brought it
to within about 1.5 points on held-out days.

`pick_prob` is never changed. It is the published, graded figure. The
calibrated value is a separate field used only where chances are multiplied.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Callable, Iterable

BIN_WIDTH = 0.05
# Pseudo-observations pulling a thin bin back toward the model's own figure.
# A bin with 3 settled picks (the 95%+ shelf) must not swing a slip by itself.
PRIOR_WEIGHT = 50
CACHE_SECONDS = 3600

Table = dict[int, tuple[int, int]]  # bin index -> (hits, settled)


def _bin(prob: float) -> int:
    return max(0, min(int(prob / BIN_WIDTH), int(1 / BIN_WIDTH) - 1))


def build_table(outcomes: Iterable[tuple[float, int]]) -> Table:
    table: Table = {}
    for prob, correct in outcomes:
        if not 0 < prob <= 1:
            continue
        b = _bin(prob)
        hits, n = table.get(b, (0, 0))
        table[b] = (hits + (1 if correct else 0), n + 1)
    return table


def calibrated(prob: float, table: Table) -> float:
    """The settled hit rate for picks like this one, shrunk toward `prob`."""
    hits, n = table.get(_bin(prob), (0, 0))
    value = (hits + PRIOR_WEIGHT * prob) / (n + PRIOR_WEIGHT)
    return round(min(0.99, max(0.01, value)), 4)


_lock = threading.Lock()
_cache: dict[str, object] = {"table": None, "at": 0.0}


def current_table(load: Callable[[], Iterable[tuple[float, int]]] | None = None) -> Table | None:
    """Hourly-cached table, or None if the ledger cannot be read.

    None means "no calibration": callers send no calibrated field and the
    clients fall back to the published chance. A failed read is never cached,
    and it never turns into an empty table that would silently calibrate
    every leg to its own prior.
    """
    now = time.time()
    with _lock:
        if _cache["table"] is not None and now - float(_cache["at"]) < CACHE_SECONDS:
            return _cache["table"]  # type: ignore[return-value]
    try:
        if load is None:
            from nigeria.db import settled_pick_outcomes
            load = settled_pick_outcomes
        table = build_table(load())
    except Exception:
        logging.getLogger(__name__).warning("calibration table unavailable", exc_info=True)
        return None
    if not table:
        return None
    with _lock:
        _cache["table"], _cache["at"] = table, now
    return table


def reset_cache() -> None:
    with _lock:
        _cache["table"], _cache["at"] = None, 0.0
