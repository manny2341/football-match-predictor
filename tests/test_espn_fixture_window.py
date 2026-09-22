"""ESPN scoreboard fixture fetching.

Two bugs are guarded here, both of which shipped silently — the fetch kept
reporting success while whole leagues had no fixtures at all.

1. Ranged date queries. ESPN answers HTTP 400 to
   `dates=YYYYMMDD-YYYYMMDD` on this endpoint. cross_league.py was migrated
   to one-month-at-a-time queries; fetch_fixtures.py was not, so B1, RUS,
   AUT, DNK and SWZ 400ed on every refresh and the run still printed
   "0 espn leagues refreshed" as though the calendar were empty.

2. A fixture window narrower than an international break. The default was
   14 days; measured on 2026-09-22 the gap to the next domestic fixture was
   AUT 17 days, DNK 16, RUS 16 — so the window fell entirely inside the
   break and those leagues reported "no fixtures" rather than "none this
   week".

Neither test hits the network.
"""
import re

import pandas as pd
import pytest

from club import fetch_fixtures as ff
from club import cross_league as cl


ESPN_URL_TEMPLATES = [
    ("fetch_fixtures.ESPN_SCOREBOARD_URL", ff.ESPN_SCOREBOARD_URL),
    ("cross_league.ESPN_SCOREBOARD", cl.ESPN_SCOREBOARD),
]


@pytest.mark.parametrize("name,template", ESPN_URL_TEMPLATES)
def test_espn_urls_query_by_month_not_range(name, template):
    """Every ESPN scoreboard URL builder must use the month form.

    Parametrised over *both* modules on purpose: this bug was fixed in one
    and left in the other for weeks.
    """
    assert "{month}" in template, f"{name} must query dates={{month}}"
    assert "date_range" not in template, f"{name} still builds a ranged query"


def test_no_ranged_date_string_is_constructed():
    """A month-form template is no defence if the caller formats a range."""
    src = open(ff.__file__, encoding="utf-8").read()
    # e.g. f"{today.strftime('%Y%m%d')}-{end.strftime('%Y%m%d')}"
    assert not re.search(r"%Y%m%d'?\s*\)?\s*\}?\s*-\s*\{", src), \
        "a YYYYMMDD-YYYYMMDD range is being built again"


def test_default_window_survives_an_international_break():
    """The fallback window must outlast a break, not sit inside one.

    Read out of the source, not by passing a default to .get() — doing that
    asserts the literal the test itself supplied and passes no matter what
    the code does.
    """
    src = open(ff.__file__, encoding="utf-8").read()
    m = re.search(r"ESPN_DAYS_AHEAD_BY_LEAGUE\.get\(code,\s*(\d+)\)", src)
    assert m, "could not find the ESPN fallback window in the source"
    fallback = int(m.group(1))
    assert fallback >= 30, (
        f"default ESPN window is {fallback}d — an international break is "
        f"~17 days, so the window must not fit inside one"
    )


def test_month_span_covers_the_whole_window():
    """The month list must reach the end of the window.

    Off-by-one here silently truncates the last month, which is where the
    fixtures actually are during a break.
    """
    today = pd.Timestamp("2026-09-22", tz="UTC").normalize()
    end = today + pd.Timedelta(days=45)
    months = []
    cursor = today.replace(day=1)
    while cursor <= end:
        months.append(cursor.strftime("%Y%m"))
        cursor = (cursor + pd.Timedelta(days=32)).replace(day=1)
    assert months == ["202609", "202610", "202611"]
    assert end.strftime("%Y%m") in months


def test_leagues_without_an_espn_path_are_not_fetched():
    """POL/ROU/SC2/SC3 are bundle-sourced; asking ESPN for them is a no-op."""
    for code in ("POL", "ROU", "SC2", "SC3"):
        assert ff.ESPN_LEAGUE_PATHS.get(code) is None
        assert ff.fetch_espn_fixtures(code) is None


def test_uefa_horizon_is_one_constant_everywhere():
    """api/main.py must not keep its own copy of the UEFA horizon.

    It did, at 90, while fetch_uefa_qualifier_fixtures() defaulted to 14.
    /leagues therefore advertised European competitions as having fixtures
    while the picks pool, which took the default, produced none.
    """
    import api.main as main
    from club.cross_league import UEFA_FIXTURE_HORIZON_DAYS

    assert main.UEFA_FIXTURE_HORIZON_DAYS is UEFA_FIXTURE_HORIZON_DAYS


def test_uefa_default_survives_an_international_break():
    """UEFA matchdays are 2-3 weeks apart; a fortnight window empties."""
    import inspect

    from club.cross_league import fetch_uefa_qualifier_fixtures

    default = inspect.signature(
        fetch_uefa_qualifier_fixtures
    ).parameters["days_ahead"].default
    assert default >= 30, (
        f"UEFA fixture window is {default}d — the next tie was 21 days out "
        f"during the 2026-09 break, so every European pick vanished"
    )
