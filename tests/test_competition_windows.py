"""European and national-team competitions stay visible between matchdays, and
every surface that lists one can also open and predict it."""
from pathlib import Path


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


def test_internationals_are_listed_and_openable():
    """Priced competitions must be BROWSABLE, not only rankable.

    Internationals were predicted, ranked and published into the picks
    pool while being absent from /leagues entirely, so a user could only
    ever see one if it happened to rank into the top picks. Friendlies stay
    out of both, by the publish rule.
    """
    from club.international import INTL_COMPS, PUBLISHABLE

    assert "FRIENDLY" in INTL_COMPS
    assert "FRIENDLY" not in PUBLISHABLE
    assert PUBLISHABLE, "no international competition is publishable"
    for code in PUBLISHABLE:
        assert code in INTL_COMPS
        assert INTL_COMPS[code].get("name")
        assert INTL_COMPS[code].get("flag")


def test_every_listed_competition_is_predictable():
    """A competition you can browse to must be one you can predict on.

    /leagues listed the internationals and /fixtures opened them while
    /predict still rejected the codes, so the flow ended in
    "Unknown league 'NATIONS'" — a dead end reached by following the UI.
    Guards the three surfaces against drifting apart again.
    """
    from club.cross_league import UEFA_COMPS
    from club.international import INTL_COMPS, PUBLISHABLE

    main = open(
        Path(__file__).resolve().parent.parent / "api" / "main.py",
        encoding="utf-8",
    ).read()
    guard = main[main.index('@app.post("/predict")'):]
    # Cut at the raise statement, not at the phrase "Unknown league" — that
    # phrase also appears in the explanatory comment above the check, which
    # truncated the slice before the code it was meant to inspect.
    guard = guard[: guard.index('raise HTTPException(400, f"Unknown league')]
    assert "is_cross_league" in guard
    assert "is_international" in guard, \
        "/predict rejects the international codes that /leagues advertises"
    # The publish rule must hold here too, not just on the listing.
    assert "PUBLISHABLE" in guard, \
        "/predict must not price a competition it refuses to publish"
    assert PUBLISHABLE and UEFA_COMPS and INTL_COMPS


def test_friendlies_are_not_predictable():
    """The friendly rule has to hold on every surface, not just the list."""
    from club.international import INTL_COMPS, PUBLISHABLE

    assert "FRIENDLY" in INTL_COMPS and "FRIENDLY" not in PUBLISHABLE
