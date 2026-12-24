import datetime

from nigeria.pick_identity import (
    kickoff_precision,
    public_fixture_id,
    public_selection_id,
    published_pick_status,
)


def _future(days: int) -> str:
    return (datetime.date.today() + datetime.timedelta(days=days)).isoformat()


def test_public_fixture_id_groups_markets_but_separates_rematches():
    first = public_fixture_id(
        league="E0", match_date="2026-10-20", home="Arsenal", away="Chelsea"
    )
    another_market = public_fixture_id(
        league="E0", match_date="2026-10-20", home=" Arsenal ", away="CHELSEA"
    )
    rematch = public_fixture_id(
        league="E0", match_date="2027-02-11", home="Arsenal", away="Chelsea"
    )

    assert first == another_market
    assert first != rematch
    assert first.startswith("fx_")


def test_public_selection_id_keeps_markets_separate_inside_one_fixture():
    fixture_id = public_fixture_id(
        league="E0", match_date="2026-10-20", home="Arsenal", away="Chelsea"
    )
    home = public_selection_id(fixture_id=fixture_id, market="1X2", pick_label="H")
    same = public_selection_id(fixture_id=fixture_id, market=" 1x2 ", pick_label=" h ")
    btts = public_selection_id(fixture_id=fixture_id, market="BTTS", pick_label="BTTS_Y")

    assert home == same
    assert home != btts
    assert home.startswith("sel_")


def test_pick_status_keeps_void_out_of_wins_and_losses():
    assert published_pick_status(correct=None) == "pending"
    assert published_pick_status(correct=1) == "won"
    assert published_pick_status(correct=0) == "lost"
    assert published_pick_status(correct=0, voided=1) == "void"


def test_midnight_storage_does_not_invent_a_kickoff_time():
    assert kickoff_precision("2026-10-20") == "date"
    assert kickoff_precision(datetime.datetime(2026, 10, 20)) == "date"
    assert kickoff_precision("2026-10-20T19:45:00Z") == "datetime"


def test_picks_api_exposes_one_fixture_id_for_all_allowed_markets(api):
    client, module, sign_in = api
    from nigeria.db import record_pick, update_user_tier

    match_date = _future(2)
    common = {
        "match_date": match_date,
        "league": "E0",
        "home": "Arsenal",
        "away": "Chelsea",
        "pick_prob": 0.72,
        "confidence": 0.80,
        "fair_odds": 1.39,
    }
    record_pick(pick_label="H", pick_team="Arsenal", market="1X2",
                selection="Arsenal to win", **common)
    record_pick(pick_label="BTTS_Y", pick_team="Both teams", market="BTTS",
                selection="Both teams to score", **common)
    record_pick(match_date=_future(8), league="E0", home="Arsenal", away="Chelsea",
                pick_label="H", pick_team="Arsenal", market="1X2",
                selection="Arsenal to win", pick_prob=0.70, confidence=0.78,
                fair_odds=1.43)

    sign_in("grouping@example.com")
    client.post(
        "/auth/ensure_user",
        json={},
        headers={"Authorization": "Bearer token", "X-Forwarded-For": "197.210.10.5"},
    )
    update_user_tier(email="grouping@example.com", tier="diamond")

    response = client.get(
        "/picks?mode=upcoming&n=40", headers={"Authorization": "Bearer token"}
    )
    assert response.status_code == 200
    picks = response.json()["picks"]

    first_fixture = [pick for pick in picks if pick["date"].startswith(match_date)]
    rematch = [pick for pick in picks if pick["date"].startswith(_future(8))]
    assert len(first_fixture) == 2
    assert len({pick["fixture_id"] for pick in first_fixture}) == 1
    assert len({pick["selection_id"] for pick in first_fixture}) == 2
    assert first_fixture[0]["fixture_id"] != rematch[0]["fixture_id"]
    assert first_fixture[0]["selection_id"] != rematch[0]["selection_id"]
    assert all(pick["status"] == "pending" for pick in picks)
    assert all(pick["kickoff_precision"] == "date" for pick in picks)


def test_a_pick_carries_the_scheduled_kickoff_without_changing_its_identity(api, tmp_path, monkeypatch):
    """24 Dec 2026: every published pick read "time TBC" while /fixtures had
    the hour. kickoff_at is added beside the stored day, which the fixture ID,
    allowance and grading are built from."""
    client, module, _ = api
    import club.leagues
    from nigeria.db import record_pick

    day, other_day, midnight = _future(2), _future(3), _future(4)
    (tmp_path / "fixtures.csv").write_text(
        "Date,HomeTeam,AwayTeam\n"
        f"{day} 15:00:00+00:00,Arsenal,Chelsea\n"
        # Moved: the schedule now has it a day after the stored day.
        f"{_future(4)} 15:00:00+00:00,Everton,Fulham\n"
        # A feed with no hour stores midnight. That is not a kick-off time.
        f"{midnight} 00:00:00+00:00,Leeds,Burnley\n"
    )
    monkeypatch.setattr(club.leagues, "league_data_dir", lambda code, base: tmp_path)
    module._KICKOFF_CACHE.clear()
    for d, home, away in ((day, "Arsenal", "Chelsea"), (other_day, "Everton", "Fulham"),
                          (midnight, "Leeds", "Burnley")):
        record_pick(match_date=d, league="E0", home=home, away=away, pick_label="H",
                    pick_team=home, market="1X2", selection=f"{home} to win",
                    pick_prob=0.72, confidence=0.80, fair_odds=1.39)

    picks = {p["home"]: p for p in client.get("/picks?mode=upcoming&n=3").json()["picks"]}
    module._KICKOFF_CACHE.clear()
    assert picks["Arsenal"]["kickoff_at"] == f"{day}T15:00:00+00:00"
    assert picks["Everton"]["kickoff_at"] is None
    assert picks["Leeds"]["kickoff_at"] is None
    for p in picks.values():
        assert p["kickoff_precision"] == "date"
        assert p["date"].endswith("T00:00:00")
        assert p["fixture_id"] == public_fixture_id(
            league="E0", match_date=module.pd.Timestamp(p["date"]), home=p["home"], away=p["away"])
