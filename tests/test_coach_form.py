"""Coach recent form.

Form is only meaningful as of a moment. Unbounded, a question about a fixture
that has already been played is answered with matches that happened AFTER it —
so the Coach explains a prediction using results that did not exist when the
prediction was made. For an upcoming fixture the two answers are identical,
which is why the bug sits unnoticed until someone asks about a settled pick.
"""
import pytest
import pandas as pd

from nigeria.h2h import head_to_head, invalidate_h2h_cache, team_form

TEAM, LEAGUE = "Arsenal", "E0"


def test_form_uses_completed_matches_only():
    """load_raw() drops rows without a final score, so a scheduled fixture
    cannot be counted as form."""
    f = team_form(LEAGUE, TEAM, 5)
    assert f["matches"], "expected some history"
    for m in f["matches"]:
        assert m["result"] in {"W", "D", "L"}
        assert "-" in m["score"]


def test_before_bounds_history_strictly():
    cutoff = "2025-09-01"
    f = team_form(LEAGUE, TEAM, 5, before=cutoff)
    assert f["matches"]
    for m in f["matches"]:
        assert m["date"] < cutoff, f"{m['date']} is not before {cutoff}"


def test_the_target_fixture_itself_is_never_counted():
    """Passing a fixture's own kickoff must exclude that fixture — otherwise
    the Coach cites the result it is supposed to be predicting."""
    recent = team_form(LEAGUE, TEAM, 1)["matches"][0]["date"]
    bounded = team_form(LEAGUE, TEAM, 5, before=recent)
    assert all(m["date"] < recent for m in bounded["matches"])


def test_bounding_actually_changes_the_answer():
    """Guards against `before` being accepted and ignored."""
    late = team_form(LEAGUE, TEAM, 5)
    early = team_form(LEAGUE, TEAM, 5, before="2025-09-01")
    assert [m["date"] for m in late["matches"]] != [m["date"] for m in early["matches"]]


def test_record_and_goals_match_the_listed_matches():
    """The summary the Coach quotes must describe the matches it lists."""
    f = team_form(LEAGUE, TEAM, 5, before="2025-09-01")
    results = [m["result"] for m in f["matches"]]
    assert f["record"] == {"W": results.count("W"),
                           "D": results.count("D"),
                           "L": results.count("L")}
    assert f["goals_for"] == sum(int(m["score"].split("-")[0]) for m in f["matches"])
    assert f["goals_against"] == sum(int(m["score"].split("-")[1]) for m in f["matches"])
    assert f["form_string"] == "".join(results)


def test_cutoff_is_echoed_back():
    """So the model can state the window, and a missing bound is visible."""
    assert team_form(LEAGUE, TEAM, 5, before="2025-09-01")["before"] == "2025-09-01"
    assert team_form(LEAGUE, TEAM, 5)["before"] is None


def test_form_and_h2h_report_source_freshness():
    form = team_form(LEAGUE, TEAM, 5)
    meetings = head_to_head(LEAGUE, "Arsenal", "Chelsea", 5)
    assert form["data_through"] >= form["latest_match_date"]
    assert meetings["data_through"] >= meetings["latest_meeting_date"]


def test_live_scoreboard_results_replace_a_stale_stored_window(monkeypatch):
    import nigeria.h2h as h2h

    stored = pd.DataFrame([{
        "Date": pd.Timestamp("2026-09-19"),
        "HomeTeam": "Brighton",
        "AwayTeam": "Arsenal",
        "FTHG": 3,
        "FTAG": 0,
        "FTR": "H",
    }])
    live = pd.DataFrame([{
        "Date": pd.Timestamp("2026-10-24"),
        "HomeTeam": "Arsenal",
        "AwayTeam": "Everton",
        "FTHG": 2,
        "FTAG": 0,
        "FTR": "H",
    }])

    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")
    monkeypatch.setattr(h2h, "_matches", lambda _league: stored.copy())
    monkeypatch.setattr(
        h2h, "_espn_completed_matches",
        lambda _league, _bucket: (live.copy(), "current"),
    )

    form = team_form(LEAGUE, TEAM, 2)
    assert form["latest_match_date"] == "2026-10-24"
    assert form["data_through"] == "2026-10-24"
    assert form["live_refresh_status"] == "current"
    assert [m["opponent"] for m in form["matches"]] == ["Everton", "Brighton"]


def test_live_refresh_failure_is_visible_while_stored_results_remain_usable(monkeypatch):
    import nigeria.h2h as h2h

    monkeypatch.setenv("BANKERAI_LIVE_RESULTS", "1")
    monkeypatch.setattr(
        h2h, "_espn_completed_matches",
        lambda _league, _bucket: (_ for _ in ()).throw(h2h.LiveResultsUnavailable()),
    )

    form = team_form(LEAGUE, TEAM, 1)
    assert form["matches"]
    assert form["live_refresh_status"] == "unavailable"


def test_refresh_can_invalidate_cached_coach_results(monkeypatch):
    import nigeria.h2h as h2h

    version = {"day": 1}

    def fake_load_raw(_league):
        day = version["day"]
        return pd.DataFrame([{
            "Date": pd.Timestamp(f"2030-01-0{day}"),
            "HomeTeam": "Arsenal",
            "AwayTeam": "Chelsea",
            "FTHG": day,
            "FTAG": 0,
            "FTR": "H",
        }])

    monkeypatch.setattr(h2h, "load_raw", fake_load_raw)
    invalidate_h2h_cache()
    assert team_form(LEAGUE, TEAM, 1)["latest_match_date"] == "2030-01-01"

    version["day"] = 2
    # Cached until the refresh pipeline explicitly invalidates it.
    assert team_form(LEAGUE, TEAM, 1)["latest_match_date"] == "2030-01-01"
    invalidate_h2h_cache()
    assert team_form(LEAGUE, TEAM, 1)["latest_match_date"] == "2030-01-02"


def test_unknown_team_returns_empty_not_invented():
    f = team_form(LEAGUE, "Wakanda Athletic", 5)
    assert f["matches"] == [] and f["record"] == {"W": 0, "D": 0, "L": 0}
