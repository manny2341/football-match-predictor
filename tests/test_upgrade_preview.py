"""The free reader's upgrade card names what Silver gets, and only that.

8 Dec 2026: 369 free accounts, 10 paying. The /picks paywall said "7 more
picks unlocked with Silver", a number with nothing behind it. /picks now sends
a free or signed-out reader the matches a Silver member is served from the
same slate, capped the same way, without the selection.
"""
from test_weekend_allowance import _as, weekend_slate  # noqa: F401


def test_free_reader_sees_silvers_matches_but_not_its_picks(weekend_slate):  # noqa: F811
    client, _m, sign_in, (fri, sat, _sun) = weekend_slate
    h = _as(client, sign_in, "free", "197.210.8.1")
    env = client.get("/picks?mode=upcoming&n=3", headers=h).json()
    prev = env["upgrade_preview"]
    assert prev["tier"] == "silver"
    # Silver's real allowance on each day: 10 on the Friday, 20 at weekends.
    assert prev["day"] == fri and prev["day_picks"] == 10
    assert prev["slate_picks"] == 10 + 20 + 20
    shown = {(p["home"], p["away"]) for p in env["picks"]}
    assert prev["matches"], "names the matches"
    assert len(prev["matches"]) <= 6
    for m in prev["matches"]:
        assert set(m) == {"league_name", "home", "away", "date", "kickoff_precision", "kickoff_at"}, "never the selection, chance or odds"
        assert (m["home"], m["away"]) not in shown, "the free three are not teased back"


def test_signed_out_reader_gets_the_preview_too(weekend_slate):  # noqa: F811
    client, _m, sign_in, _days = weekend_slate
    sign_in(None)
    env = client.get("/picks?mode=upcoming&n=3", headers={"X-Forwarded-For": "197.210.8.2"}).json()
    assert env["upgrade_preview"]["day_picks"] == 10


def test_paid_members_get_no_preview(weekend_slate):  # noqa: F811
    client, _m, sign_in, _days = weekend_slate
    h = _as(client, sign_in, "silver", "197.210.8.3")
    env = client.get("/picks?mode=upcoming&n=10", headers=h).json()
    assert env["upgrade_preview"] is None


def test_backtest_has_no_preview(weekend_slate):  # noqa: F811
    client, _m, sign_in, _days = weekend_slate
    sign_in(None)
    env = client.get("/picks?mode=backtest&n=3", headers={"X-Forwarded-For": "197.210.8.5"}).json()
    assert env["upgrade_preview"] is None


def test_web_upgrade_surfaces_make_no_result_claims():
    """The upgrade copy is plan facts only: allowances, prices, the Week Pass.
    A hit rate or win count belongs on the Track Record, computed from
    settled picks, never in a sales line."""
    from pathlib import Path
    import re
    web = Path(__file__).resolve().parents[1] / "web"
    for rel in ("lib/upgradeCta.ts", "components/retention/UpgradeBar.tsx",
                "components/picks/LockedPicksCard.tsx"):
        src = (web / rel).read_text(encoding="utf-8")
        code = "\n".join(l for l in src.splitlines()
                         if not l.strip().startswith(("*", "/*", "//")))
        assert not re.search(r"hit rate|win rate|\bwon\b|guarantee|sure win", code, re.I), rel
    card = (web / "components/picks/LockedPicksCard.tsx").read_text(encoding="utf-8")
    assert "pick_label" not in card and "selection" not in card.split("*/", 1)[1]


def test_upgrade_bar_only_for_a_confirmed_free_plan():
    from pathlib import Path
    src = (Path(__file__).resolve().parents[1] / "web/components/retention/UpgradeBar.tsx").read_text()
    assert 'const free = tier === "free" || tier === "waitlist";' in src
    assert "if (!user?.email || !free || dismissed || !today) return null;" in src
    for path in ("/subscribe", "/pricing", "/account", "/picks"):
        assert f'"{path}"' in src, f"bar must stay off {path}"
