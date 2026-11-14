"""Paid allowances are per match day, with a larger Saturday/Sunday number.

The bug this pins: the allowance ("40 picks a day") was applied once to the
whole upcoming slate, which runs several days ahead, soonest first. A Diamond
member on a Friday got Friday's and Saturday's early picks and none of
Sunday's, and the Weekend chip filtered that capped list. Separately, the
committed slate was read with LIMIT 200 before any cap, which alone cut most
of a 115 + 171 pick weekend.
"""
import datetime
import re
from pathlib import Path

import pytest

from nigeria.config import TIERS

ROOT = Path(__file__).resolve().parents[1]


def _next(weekday: int) -> datetime.date:
    """The next given weekday at least two days away (never today)."""
    d = datetime.date.today() + datetime.timedelta(days=2)
    while d.weekday() != weekday:
        d += datetime.timedelta(days=1)
    return d


@pytest.fixture
def weekend_slate(api):
    """60 picks on a Friday, 120 on the next Saturday and Sunday."""
    client, m, sign_in = api
    from nigeria.db import record_pick
    fri = _next(4)
    sat, sun = fri + datetime.timedelta(days=1), fri + datetime.timedelta(days=2)
    for day, count in ((fri, 60), (sat, 120), (sun, 120)):
        for i in range(count):
            record_pick(match_date=day.isoformat(), league="E0", home=f"Home {day} {i}",
                        away=f"Away {day} {i}", pick_label="H", pick_team=f"Home {day} {i}",
                        pick_prob=0.70 + (i % 20) / 100, confidence=1.0, fair_odds=1.3,
                        market="1X2", selection="H")
    return client, m, sign_in, (fri.isoformat(), sat.isoformat(), sun.isoformat())


def _as(client, sign_in, tier, ip):
    from nigeria.db import update_user_tier
    email = f"{tier}@example.com"
    sign_in(email)
    h = {"Authorization": "Bearer t", "X-Forwarded-For": ip}
    client.post("/auth/ensure_user", json={}, headers=h)
    if tier != "free":
        update_user_tier(email=email, tier=tier)
    return h


def _per_day(env):
    out = {}
    for p in env["picks"]:
        out[p["date"][:10]] = out.get(p["date"][:10], 0) + 1
    return out


@pytest.mark.parametrize("tier,weekday,weekend", [("silver", 10, 20), ("gold", 25, 50), ("diamond", 40, 80)])
def test_paid_plans_get_their_allowance_on_every_day(weekend_slate, tier, weekday, weekend):
    client, _m, sign_in, (fri, sat, sun) = weekend_slate
    h = _as(client, sign_in, tier, "197.210.7.7")
    env = client.get("/picks?mode=upcoming&n=400", headers=h).json()
    assert env["limit_scope"] == "per_day"
    assert env["tier_limit"] == weekday and env["tier_limit_weekend"] == weekend
    assert _per_day(env) == {fri: weekday, sat: weekend, sun: weekend}


def test_a_smaller_request_is_honoured_per_day(weekend_slate):
    client, _m, sign_in, (fri, sat, sun) = weekend_slate
    h = _as(client, sign_in, "diamond", "197.210.7.8")
    env = client.get("/picks?mode=upcoming&n=5", headers=h).json()
    assert _per_day(env) == {fri: 5, sat: 5, sun: 5}


def test_free_and_anonymous_keep_one_cap_over_the_slate(weekend_slate):
    client, m, sign_in, _days = weekend_slate
    sign_in(None)
    anon = client.get("/picks?mode=upcoming&n=400", headers={"X-Forwarded-For": "197.210.7.9"}).json()
    assert anon["limit_scope"] == "total" and len(anon["picks"]) == 3
    h = _as(client, sign_in, "free", "197.210.7.10")
    free = client.get("/picks?mode=upcoming&n=400", headers=h).json()
    assert free["limit_scope"] == "total" and len(free["picks"]) == 3
    # The public proof still covers exactly the anonymous slate.
    sign_in(None)
    proof = client.get("/picks/commitment").json()
    assert proof["pick_count"] == 3


def test_a_big_weekend_is_not_cut_before_the_cap(api):
    """300 committed rows ahead: the old LIMIT 200 lost Sunday entirely."""
    client, _m, sign_in = api
    from nigeria.db import record_pick
    fri = _next(4)
    sat, sun = fri + datetime.timedelta(days=1), fri + datetime.timedelta(days=2)
    for day, count in ((fri, 100), (sat, 100), (sun, 100)):
        for i in range(count):
            record_pick(match_date=day.isoformat(), league="E0", home=f"H{day}{i}",
                        away=f"A{day}{i}", pick_label="H", pick_team=f"H{day}{i}",
                        pick_prob=0.8, confidence=1.0, fair_odds=1.25, market="1X2", selection="H")
    h = _as(client, sign_in, "diamond", "197.210.7.11")
    env = client.get("/picks?mode=upcoming&n=400", headers=h).json()
    assert _per_day(env).get(sun.isoformat()) == 80


def test_web_cards_carry_the_same_weekend_numbers():
    src = (ROOT / "web/lib/tiers.ts").read_text()
    for name, cfg in TIERS.items():
        weekend = cfg.get("weekend_picks_per_day")
        block = re.search(rf'key: "{name.lower()}",(.*?)\n  \}}', src, re.S).group(1)
        if weekend is None:
            assert "weekend_picks_per_day" not in block, name
            continue
        assert f"weekend_picks_per_day: {weekend}," in block, name
        line = f"Up to {weekend} picks a day on Saturdays and Sundays"
        assert line in block, f"web {name} card does not say {line!r}"
        assert line in cfg["features"], f"config {name} card does not say {line!r}"
        assert weekend > cfg["picks_per_day"], name
