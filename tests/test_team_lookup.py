"""A club plays in one league, so nobody should be asked which.

THE BUG THIS PINS DOWN

The Coach was asked for "Real Madrid last 5 games" and replied: "I need to know
which league you're asking about. Real Madrid plays in La Liga (Spanish top
flight), but I want to confirm that's what you mean."

It answered the question inside the question it was asking. The cause was not
the model: `league` was a required argument on both Coach tools, so the model
had no way to call them without one and fell back to asking. The registry has
known which league a club plays in all along.
"""
import pytest


def test_form_resolves_the_league_from_the_club(api):
    client, m, _ = api
    r = client.get("/team/form?team=Real Madrid&last_n=5")
    assert r.status_code == 200
    assert r.json()["league"] == "SP1"


def test_h2h_resolves_the_league_from_the_home_club(api):
    client, m, _ = api
    r = client.get("/h2h?home=Real Madrid&away=Barcelona")
    assert r.status_code == 200
    assert r.json()["league"] == "SP1"


def test_an_explicit_league_is_still_honoured(api):
    """Optional means optional, not ignored — a caller naming a competition
    must still get that competition."""
    client, m, _ = api
    r = client.get("/team/form?team=Arsenal&league=E0")
    assert r.status_code == 200
    assert r.json()["league"] == "E0"


def test_two_clubs_from_different_leagues_say_so(api):
    """They share no domestic history. Saying that is more useful than a
    confident empty result."""
    client, m, _ = api
    r = client.get("/h2h?home=Real Madrid&away=Arsenal")
    assert r.status_code == 404
    detail = r.json()["detail"]
    assert "SP1" in detail and "E0" in detail


def test_an_unknown_club_is_refused_not_guessed(api):
    client, m, _ = api
    r = client.get("/team/form?team=Notreal FC")
    assert r.status_code == 404
    assert "not a club" in r.json()["detail"]


@pytest.mark.parametrize("club,league", [
    ("Real Madrid", "SP1"), ("Arsenal", "E0"), ("Bayern Munich", "D1"),
    ("Inter", "I1"), ("Barcelona", "SP1"),
])
def test_well_known_clubs_resolve(api, club, league):
    client, m, _ = api
    assert m._domestic_league_of(club) == league
