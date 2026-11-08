import pandas as pd

from club.standings import standings_from_matches


def _matches(rows):
    return pd.DataFrame(rows, columns=[
        "Date", "season", "HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR",
    ])


def test_standings_points_goal_difference_and_form():
    table = standings_from_matches(_matches([
        ("2026-08-01", "2026-2027", "Alpha", "Beta", 2, 0, "H"),
        ("2026-08-02", "2026-2027", "Gamma", "Alpha", 1, 1, "D"),
        ("2026-08-03", "2026-2027", "Beta", "Gamma", 3, 1, "H"),
    ]))
    assert [row["team"] for row in table] == ["Alpha", "Beta", "Gamma"]
    alpha = table[0]
    assert alpha == {
        "team": "Alpha", "played": 2, "won": 1, "drawn": 1, "lost": 0,
        "goals_for": 3, "goals_against": 1, "goal_difference": 2,
        "points": 4, "form": ["W", "D"], "position": 1,
    }


def test_standings_ignores_ungraded_rows():
    table = standings_from_matches(_matches([
        ("2026-08-01", "2026-2027", "Alpha", "Beta", 1, 0, "H"),
        ("2026-08-08", "2026-2027", "Alpha", "Gamma", None, None, None),
    ]))
    assert len(table) == 2
    assert table[0]["played"] == 1
