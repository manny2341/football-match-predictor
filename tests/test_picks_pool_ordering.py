"""The accumulator pool must filter BEFORE it caps.

THE BUG THIS PINS DOWN

/picks/pool ranked, then truncated to the caller's tier limit, and applied no
kickoff filter at all — the only one was dropKickedOff() in the browser, which
necessarily runs on what the server has ALREADY capped. So a free user entitled
to three picks whose first candidate had kicked off received three, the browser
discarded one, and the builder was left with two. The allowance was spent on a
fixture nobody could bet on.

Same shape as the confidence-filter and risk-band bugs before it: a correct
filter applied to a sample that had already been chosen for a different reason.
"""
import datetime

import pytest

UTC = datetime.timezone.utc


def _pick(hours_from_now: float, home: str, away: str, *, prob=0.80,
          odds=1.25, label="H", league="E0", market="1X2", **extra):
    """A row shaped like rank_diverse_pool output."""
    import pandas as pd
    row = {
        "league": league, "league_name": "Premier League", "flag": "🏴",
        "date": pd.Timestamp(datetime.datetime.now(UTC)
                             + datetime.timedelta(hours=hours_from_now)),
        "home": home, "away": away,
        "pick_team": home, "pick_label": label,
        "market": market, "selection": "H",
        "pick_prob": prob, "fair_odds": odds,
        "book_odds": None, "edge": 0.0, "confidence": prob,
        "expected_score": {"home": 2, "away": 0},
        "actual_score": None, "correct": None, "reasons": [],
    }
    row.update(extra)
    return row


@pytest.fixture
def pool(api, monkeypatch):
    """Install a fixed candidate pool in rank order."""
    client, m, sign_in = api

    def _install(rows):
        monkeypatch.setattr(m, "rank_diverse_pool", lambda **kw: list(rows))

    return client, m, sign_in, _install


def test_started_fixtures_do_not_consume_the_cap(pool):
    """The entitlement bug itself. Two of the three highest-ranked candidates
    have kicked off; a free user must still receive three usable picks."""
    client, m, _, install = pool
    install([
        _pick(-3, "Started A", "Opp A"),     # kicked off 3h ago
        _pick(-1, "Started B", "Opp B"),     # kicked off 1h ago
        _pick(+2, "Live One", "Opp 1"),
        _pick(+5, "Live Two", "Opp 2"),
        _pick(+9, "Live Three", "Opp 3"),
    ])
    r = client.get("/picks/pool?mode=upcoming").json()
    assert r["tier_limit"] == 3
    assert r["returned"] == 3, "cap was spent on fixtures that had kicked off"
    assert [p["home"] for p in r["picks"]] == ["Live One", "Live Two", "Live Three"]


def test_ineligible_rows_do_not_consume_the_cap(pool):
    """A row the builder rejects on sight must not take a slot either."""
    client, m, _, install = pool
    install([
        _pick(+2, "Sample FC", "Sample Rvrs", is_sample=True),
        _pick(+3, "No Price", "Opp", odds=None),
        _pick(+4, "Too Short", "Opp", odds=1.01),   # below the 1.05 floor
        _pick(+5, "Good One", "Opp 1"),
        _pick(+6, "Good Two", "Opp 2"),
        _pick(+7, "Good Three", "Opp 3"),
    ])
    r = client.get("/picks/pool?mode=upcoming").json()
    assert [p["home"] for p in r["picks"]] == ["Good One", "Good Two", "Good Three"]


def test_rank_order_survives_filtering(pool):
    """Filtering must not re-sort: rank_diverse_pool has already ranked, and
    the date-proximity boost in that ranking is what puts imminent fixtures
    first. A re-sort here would silently override it."""
    client, m, _, install = pool
    install([
        _pick(+20, "Ranked First", "Opp 1", prob=0.55),
        _pick(-1, "Started", "Opp X"),
        _pick(+2, "Ranked Second", "Opp 2", prob=0.92),
        _pick(+3, "Ranked Third", "Opp 3", prob=0.71),
    ])
    r = client.get("/picks/pool?mode=upcoming").json()
    assert [p["home"] for p in r["picks"]] == [
        "Ranked First", "Ranked Second", "Ranked Third",
    ]


def test_pool_total_counts_usable_picks_only(pool):
    """pool_total is what the UI uses to say how much is being withheld, so it
    must not count candidates the caller could never have used."""
    client, m, _, install = pool
    install([
        _pick(-5, "Started A", "Opp A"),
        _pick(-4, "Started B", "Opp B"),
        _pick(+1, "Live One", "Opp 1"),
        _pick(+2, "Live Two", "Opp 2"),
    ])
    r = client.get("/picks/pool?mode=upcoming").json()
    assert r["pool_total"] == 2, "withheld count included unusable rows"


def test_paused_international_rows_do_not_consume_pool_cap(pool, monkeypatch):
    """A warm cache can contain national-team rows from before a model pause;
    they must be removed while domestic replacements can still fill the cap."""
    from club import international

    monkeypatch.setattr(international, "international_model_status", lambda: {
        "ready_for_automated_picks": False,
    })
    client, _, _, install = pool
    install([
        _pick(+1, "Croatia", "Spain", league="NATIONS"),
        _pick(+2, "England", "Czechia", league="NATIONS"),
        _pick(+3, "Domestic One", "Opp 1"),
        _pick(+4, "Domestic Two", "Opp 2"),
        _pick(+5, "Domestic Three", "Opp 3"),
    ])

    payload = client.get("/picks/pool?mode=upcoming").json()

    assert payload["returned"] == 3
    assert payload["pool_total"] == 3
    assert [pick["home"] for pick in payload["picks"]] == [
        "Domestic One", "Domestic Two", "Domestic Three",
    ]


def test_date_only_fixtures_survive_until_the_day_ends(pool):
    """A feed giving a date but no kickoff time yields 00:00. Treating that as
    'started at midnight' hides whole leagues, so those rows are kept until the
    day is over — the same rule _drop_kicked_off applies for /picks."""
    import pandas as pd
    client, m, _, install = pool
    midnight = pd.Timestamp(datetime.datetime.now(UTC).replace(
        hour=0, minute=0, second=0, microsecond=0))
    row = _pick(+1, "Date Only", "Opp")
    row["date"] = midnight
    install([row])
    r = client.get("/picks/pool?mode=upcoming").json()
    assert [p["home"] for p in r["picks"]] == ["Date Only"]


def test_empty_after_filtering_is_not_an_error(pool):
    """Everything kicked off is a legitimate state late in a matchday."""
    client, m, _, install = pool
    install([_pick(-2, "A", "B"), _pick(-1, "C", "D")])
    r = client.get("/picks/pool?mode=upcoming")
    assert r.status_code == 200
    assert r.json()["returned"] == 0
    assert r.json()["pool_total"] == 0


def test_served_pool_picks_are_audited_not_published(pool):
    """The audit trail must land in served_pool_picks and must NOT reach
    picks_history, whose count the published hit rate is computed from."""
    import time
    from nigeria.db import get_conn
    client, m, _, install = pool
    install([_pick(+2, "Audit FC", "Audit Rvrs"), _pick(+3, "Audit Two", "Opp")])
    assert client.get("/picks/pool?mode=upcoming").status_code == 200

    for _ in range(50):                      # the write is a daemon thread
        with get_conn() as c:
            n = c.execute("SELECT COUNT(*) AS n FROM served_pool_picks").fetchone()
            n = n["n"] if hasattr(n, "keys") else n[0]
        if n:
            break
        time.sleep(0.05)

    with get_conn() as c:
        served = c.execute("SELECT COUNT(*) AS n FROM served_pool_picks").fetchone()
        published = c.execute("SELECT COUNT(*) AS n FROM picks_history").fetchone()
    served = served["n"] if hasattr(served, "keys") else served[0]
    published = published["n"] if hasattr(published, "keys") else published[0]
    assert served == 2
    assert published == 0, "pool candidates leaked into the published slate"


# ---------------------------------------------------------------------------
# Rescheduled fixtures — the orphan rows a moved match leaves behind
# ---------------------------------------------------------------------------
def _iso(days):
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


def test_rescheduled_orphan_is_voided_not_deleted(api):
    """A league moves a match; we republish under the new date. The original
    row can never grade — result lookup matches on the exact date — so it is
    voided, with the row kept for audit."""
    client, m, _ = api
    from nigeria.db import record_pick, get_conn
    from nigeria.refresh import void_unresolvable

    common = dict(league="T1", home="Besiktas", away="Erzurum BB",
                  pick_label="1X", pick_team="Besiktas", pick_prob=0.91,
                  confidence=1.0)
    record_pick(match_date=_iso(-3), correct=1, **common)    # played + graded
    record_pick(match_date=_iso(-1), **common)               # orphaned original

    out = void_unresolvable()
    assert out["rescheduled"] == 1

    with get_conn() as c:
        rows = c.execute(
            "SELECT match_date, correct, voided, void_reason FROM picks_history "
            "ORDER BY match_date"
        ).fetchall()
    rows = [dict(r) for r in rows]
    assert len(rows) == 2, "the row must be kept, not deleted"
    orphan = [r for r in rows if r["correct"] is None][0]
    assert orphan["voided"] == 1
    assert "rescheduled" in orphan["void_reason"]


def test_legitimate_repeat_fixture_is_not_voided(api):
    """Some leagues stage the same home/away pairing twice a season. Only a
    move of a fortnight or less counts as a reschedule."""
    client, m, _ = api
    from nigeria.db import get_conn, record_pick
    from nigeria.refresh import void_unresolvable

    common = dict(league="SC0", home="Falkirk", away="Hearts", pick_label="X2",
                  pick_team="Hearts", pick_prob=0.60, confidence=1.0)
    record_pick(match_date=_iso(-40), correct=1, **common)   # first meeting
    record_pick(match_date=_iso(+2), **common)               # second meeting

    assert void_unresolvable()["rescheduled"] == 0
    with get_conn() as c:
        row = c.execute(
            "SELECT voided FROM picks_history WHERE correct IS NULL"
        ).fetchone()
    assert (dict(row)["voided"] or 0) == 0


def test_a_graded_pick_does_not_stay_voided(api):
    """Voiding says "we cannot settle this". When a feed later arrives and the
    pick grades, the flag is stale — and while it stands the row is both
    settled and declared unsettleable, breaking void_unresolvable's own
    contract that voided picks are outside the track record."""
    client, m, _ = api
    from nigeria.db import get_conn, record_pick
    from nigeria.refresh import void_unresolvable

    record_pick(match_date=_iso(-5), league="E1", home="Derby", away="West Brom",
                pick_label="YU4.5", pick_team="Derby", pick_prob=0.7,
                confidence=1.0, correct=1)
    with get_conn() as c:
        c.execute("UPDATE picks_history SET voided=1, void_reason=? "
                  "WHERE pick_label=?", ("no data to settle YU4.5", "YU4.5"))

    assert void_unresolvable()["regraded"] == 1
    with get_conn() as c:
        row = dict(c.execute(
            "SELECT correct, voided, void_reason FROM picks_history").fetchone())
    assert row["correct"] == 1, "the grade must be kept, not discarded"
    assert (row["voided"] or 0) == 0
    assert row["void_reason"] is None


def test_void_mutation_rechecks_that_the_pick_is_still_pending(api):
    """A grader may win the race after void candidates are selected.

    The mutation itself must reject the now-settled row rather than relying on
    the earlier SELECT or a later repair pass.
    """
    client, m, _ = api
    from nigeria.db import get_conn, record_pick
    from nigeria.refresh import _void_pick_if_pending

    record_pick(match_date=_iso(-3), league="E1", home="Derby", away="Leeds",
                pick_label="H", pick_team="Derby", pick_prob=0.6,
                confidence=1.0)
    with get_conn() as c:
        row = c.execute("SELECT id FROM picks_history").fetchone()
        pick_id = dict(row)["id"]
        c.execute(
            "UPDATE picks_history SET correct=1, actual_h=2, actual_a=0 WHERE id=?",
            (pick_id,),
        )
        changed = _void_pick_if_pending(
            c,
            pick_id=pick_id,
            reason="fixture rescheduled",
            placeholder="?",
        )

    assert changed is False
    with get_conn() as c:
        settled = dict(c.execute(
            "SELECT correct, voided, void_reason FROM picks_history WHERE id=?",
            (pick_id,),
        ).fetchone())
    assert settled["correct"] == 1
    assert not settled["voided"]
    assert settled["void_reason"] is None


def test_recording_a_grade_clears_an_old_void_atomically(api):
    """A settled row cannot retain a stale void marker."""
    client, m, _ = api
    from nigeria.db import get_conn, record_pick

    fields = dict(match_date=_iso(-4), league="E1", home="Hull", away="Leeds",
                  pick_label="A", pick_team="Leeds", pick_prob=0.6,
                  confidence=1.0)
    record_pick(**fields)
    with get_conn() as c:
        c.execute(
            "UPDATE picks_history SET voided=1, void_reason=?",
            ("result feed delayed",),
        )

    record_pick(actual_h=0, actual_a=1, correct=1, **fields)

    with get_conn() as c:
        settled = dict(c.execute(
            "SELECT correct, voided, void_reason FROM picks_history"
        ).fetchone())
    assert settled == {"correct": 1, "voided": 0, "void_reason": None}


def test_the_pool_can_fill_the_largest_tier_allowance(monkeypatch):
    """Diamond advertises 40 picks a day. A pool that builds 28 cannot deliver
    that at any hour, let alone after the kicked-off filter has taken its
    share — which is how "it says 40 picks but my pool shows 20" happened.

    Asserted against the ranker's own defaults rather than a live slate, so
    this pins the CONFIGURATION, not the weather: it fails if someone lowers
    the knobs back under the allowance they feed.
    """
    import inspect
    from club.top_picks import rank_diverse_pool, _LARGEST_TIER_ALLOWANCE

    sig = inspect.signature(rank_diverse_pool)
    n_bankers = sig.parameters["n_bankers"].default
    n_value = sig.parameters["n_value"].default
    per_family = sig.parameters["max_per_market_family"].default
    per_league = sig.parameters["max_per_league"].default

    # The candidate set offered to the diversity caps must be at least double
    # the allowance, because the caps and the kicked-off filter both cut into
    # it before a reader sees anything.
    assert n_bankers + n_value >= 2 * _LARGEST_TIER_ALLOWANCE, (
        f"pool offers {n_bankers + n_value} candidates for a "
        f"{_LARGEST_TIER_ALLOWANCE}-pick allowance"
    )
    # And the family cap may not sit below the allowance itself, or a
    # one-market slate makes it the ceiling.
    assert per_family >= _LARGEST_TIER_ALLOWANCE
    # The largest allowance is a weekend one, and weekend slates run 20+
    # leagues; eight leagues at the cap must be able to fill it.
    assert per_league * 8 >= _LARGEST_TIER_ALLOWANCE


def test_the_allowance_matches_what_the_api_enforces():
    """_LARGEST_TIER_ALLOWANCE is a sizing target, and it is only meaningful
    if it tracks the real tier table."""
    from club.top_picks import _LARGEST_TIER_ALLOWANCE
    from nigeria.config import TIERS
    assert _LARGEST_TIER_ALLOWANCE == max(
        c.get("weekend_picks_per_day", c["picks_per_day"]) for c in TIERS.values()
    )


@pytest.mark.parametrize("today, expected", [
    (datetime.date(2026, 11, 13), {"free": 3, "silver": 10, "gold": 25, "diamond": 40}),  # Friday
    (datetime.date(2026, 11, 14), {"free": 3, "silver": 20, "gold": 50, "diamond": 80}),  # Saturday
    (datetime.date(2026, 11, 15), {"free": 3, "silver": 20, "gold": 50, "diamond": 80}),  # Sunday
])
def test_the_pool_doubles_on_saturdays_and_sundays(pool, monkeypatch, today, expected):
    """The accumulator pool follows AI Picks: tier_limit is today's allowance
    in Lagos, the weekend number on a Saturday or Sunday, free unchanged."""
    client, m, sign_in, install = pool
    install([_pick(2 + i * 0.01, f"Home {i}", f"Away {i}", league=f"L{i % 30}")
             for i in range(150)])
    monkeypatch.setattr(m, "_lagos_today", lambda: today)
    from nigeria.db import update_user_tier
    for tier, cap in expected.items():
        email = f"pool-{tier}@example.com"
        sign_in(email)
        h = {"Authorization": "Bearer t", "X-Forwarded-For": f"197.210.9.{len(tier)}"}
        client.post("/auth/ensure_user", json={}, headers=h)
        if tier != "free":
            update_user_tier(email=email, tier=tier)
        r = client.get("/picks/pool?mode=upcoming", headers=h).json()
        assert r["tier"] == tier
        assert r["tier_limit"] == cap, tier


def _next(weekday: int, hour: int = 15) -> datetime.datetime:
    """The next given weekday (Mon=0) at least two days away, at `hour` UTC."""
    now = datetime.datetime.now(UTC)
    day = now.date() + datetime.timedelta(days=2)
    while day.weekday() != weekday:
        day += datetime.timedelta(days=1)
    return datetime.datetime(day.year, day.month, day.day, hour, tzinfo=UTC)


def test_each_match_day_gets_its_own_allowance(pool, monkeypatch):
    """21 Nov 2026: a Diamond member's pool was 77 Saturday picks, 2 Sunday
    and 1 in January out of 146 that qualified, because one cap of 80 covered
    every date and the ranker put Saturday first. Each day now has its own
    cap, as on /picks, so Sunday slips can be built on a Saturday."""
    import pandas as pd
    client, m, sign_in, install = pool
    friday, saturday, sunday = _next(4), _next(5), _next(6)
    if saturday < friday:
        friday -= datetime.timedelta(days=7)
    if sunday < saturday:
        sunday += datetime.timedelta(days=7)
    rows = []
    for label, when in (("sat", saturday), ("sun", sunday), ("fri", friday)):
        for i in range(100):
            row = _pick(0, f"{label} Home {i}", f"{label} Away {i}", league=f"L{i % 30}")
            row["date"] = pd.Timestamp(when + datetime.timedelta(minutes=i))
            rows.append(row)
    install(rows)   # Saturday ranked first, as on the day it went wrong
    from nigeria.db import update_user_tier
    for tier, weekday_cap, weekend_cap in (("diamond", 40, 80), ("silver", 10, 20)):
        email = f"days-{tier}@example.com"
        sign_in(email)
        h = {"Authorization": "Bearer t", "X-Forwarded-For": f"197.210.8.{len(tier)}"}
        client.post("/auth/ensure_user", json={}, headers=h)
        update_user_tier(email=email, tier=tier)
        r = client.get("/picks/pool?mode=upcoming", headers=h).json()
        assert r["limit_scope"] == "per_day"
        per_day = {}
        for p in r["picks"]:
            per_day[p["home"][:3]] = per_day.get(p["home"][:3], 0) + 1
        assert per_day == {"sat": weekend_cap, "sun": weekend_cap, "fri": weekday_cap}, tier

    # Free keeps one cap of 3 over everything.
    sign_in(None)
    r = client.get("/picks/pool?mode=upcoming").json()
    assert r["limit_scope"] == "total" and r["returned"] == 3


def test_the_pool_uses_the_lagos_date(monkeypatch):
    """23:30 UTC on a Friday is already Saturday in Lagos."""
    import api.main as m

    class _Late(datetime.datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.datetime(2026, 11, 13, 23, 30, tzinfo=UTC)

    monkeypatch.setattr(m, "datetime", _Late)
    assert m._lagos_today() == datetime.date(2026, 11, 14)
    assert m._pool_allowance("diamond") == 80


def test_pool_picks_carry_the_identity_the_accumulator_keys_on(pool):
    """The accumulator allows one leg per fixture_id and swaps legs by
    selection_id. The pool shipped neither, every pick keyed to `undefined`,
    and the builder read a whole day's pool as one match — no 2+ leg slip
    could be built for anyone from 14 to 21 Nov 2026."""
    from nigeria.pick_identity import public_fixture_id, public_selection_id
    client, m, _, install = pool
    win = _pick(+2, "Alpha", "Beta", label="H")
    goals = _pick(+2, "Alpha", "Beta", label="O2.5", market="Over/Under 2.5",
                  date=win["date"])   # one kickoff, two markets
    install([win, goals, _pick(+4, "Gamma", "Delta")])
    picks = client.get("/picks/pool?mode=upcoming").json()["picks"]
    assert len(picks) == 3
    assert all(p.get("fixture_id") and p.get("selection_id") for p in picks)
    by = {(p["home"], p["pick_label"]): p for p in picks}
    # Two selections on one match share a fixture, but not a selection.
    assert by[("Alpha", "H")]["fixture_id"] == by[("Alpha", "O2.5")]["fixture_id"]
    assert by[("Alpha", "H")]["fixture_id"] != by[("Gamma", "H")]["fixture_id"]
    assert len({p["selection_id"] for p in picks}) == 3
    # Same derivation as /picks, so a pick handed between pages keeps its id.
    expected = public_fixture_id(league="E0", match_date=win["date"],
                                 home="Alpha", away="Beta")
    assert by[("Alpha", "H")]["fixture_id"] == expected
    assert by[("Alpha", "H")]["selection_id"] == public_selection_id(
        fixture_id=expected, market="1X2", pick_label="H")
