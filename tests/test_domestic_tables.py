"""Where each side of a European tie stands in its own league."""
import pytest
from fastapi.testclient import TestClient

import api.main as main
import club.cross_league as cross
import club.standings as standings
from club.standings import domestic_position

TABLES = {
    "E0": {"season": "2026-2027", "updated": "2026-12-26",
           "table": [{"team": "Arsenal", "position": 1}, {"team": "Leeds", "position": 2}]},
    "E1": {"season": "2026-2027", "updated": "2026-12-27",
           "table": [{"team": "Wrexham", "position": 1}]},
    "NOR": {"season": "2026", "updated": "2026-12-01",
            "table": [{"team": "Bodo/Glimt", "position": 2}]},
}


def _build(league, **_):
    if league not in TABLES:
        raise FileNotFoundError(league)
    return TABLES[league]


def test_a_promoted_club_is_read_from_the_division_it_plays_in_now():
    found = domestic_position("Leeds", ["E1", "E0"], build=_build)
    assert found == {"league": "E0", "season": "2026-2027", "updated": "2026-12-26",
                     "teams": 2, "row": {"team": "Leeds", "position": 2}}


def test_a_club_in_no_current_table_is_reported_absent():
    assert domestic_position("Leeds", ["E1", "XX"], build=_build) is None
    assert domestic_position("Leeds", [], build=_build) is None


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(standings, "build_standings", _build)
    monkeypatch.setattr(cross, "_load_league_registry", lambda: {
        "Bodo/Glimt": {"NOR": 1700.0}, "Arsenal": {"E0": 1800.0}, "Leeds": {"E1": 1600.0}})
    monkeypatch.setattr(cross, "resolve_team_name",
                        lambda t: {"Bodø/Glimt": "Bodo/Glimt"}.get(t, t))
    return TestClient(main.app)


def test_each_side_comes_from_its_own_league(client):
    body = client.get("/teams/domestic-tables",
                      params={"home": "Bodø/Glimt", "away": "Arsenal"}).json()
    assert body["home"]["row"]["position"] == 2
    assert (body["home"]["league"], body["home"]["name"]) == ("NOR", main.LEAGUES["NOR"]["name"])
    assert body["away"]["name"] == main.LEAGUES["E0"]["name"]


def test_an_unknown_side_is_null_and_not_a_guess(client):
    r = client.get("/teams/domestic-tables", params={"home": "Nowhere FC", "away": "Arsenal"})
    assert r.status_code == 200
    assert r.json()["home"] is None and r.json()["away"]["league"] == "E0"
