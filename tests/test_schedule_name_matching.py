"""Clubs the schedule feed and our results data spell differently.

Unmatched, a club's games were locked with "No La Liga history for Racing
Santander" while our own data held its results from the week before
(found 24 Dec 2026: seven clubs, over 70 fixtures).
"""
import pytest

from club.display_names import display_name
from club.fetch_fixtures import ESPN_TEAM_ALIASES, resolve_team_name
from club.predict import load_artifacts

CLUBS = [
    ("SP1", "Racing Santander", "Santander"),
    ("SP1", "Deportivo", "La Coruna"),
    ("SP2", "RC Celta Fortuna", "Celta B"),
    ("D1", "SC Paderborn 07", "Paderborn"),
    ("D2", "Energie Cottbus", "Cottbus"),
    ("T1", "Amed SFK", "Amedspor"),
    ("ARG", "Independiente Rivadavia", "Ind. Rivadavia"),
]


@pytest.mark.parametrize("code,schedule,ours", CLUBS)
def test_schedule_name_reaches_a_club_the_model_rates(code, schedule, ours):
    known = set(load_artifacts(code)["elo_latest"])
    assert resolve_team_name(schedule, known, ESPN_TEAM_ALIASES[code]) == ours
    assert ours in known


@pytest.mark.parametrize("code,schedule,ours", CLUBS)
def test_match_pages_keep_their_address(code, schedule, ours):
    assert display_name(ours) == schedule


def test_the_two_independientes_stay_apart():
    known = set(load_artifacts("ARG")["elo_latest"])
    resolve = lambda n: resolve_team_name(n, known, ESPN_TEAM_ALIASES["ARG"])
    assert resolve("Independiente") == "Independiente"
    assert resolve("Independiente Rivadavia") == "Ind. Rivadavia"
