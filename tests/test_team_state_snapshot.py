"""The model's team snapshot must describe a team going into its NEXT match.

Training rows hold pre-match values, so a team's last row describes it before
its most recent result. The snapshot used to be read from that row, and every
live prediction left each team's latest match out. These tests pin the
definition: the snapshot taken from history before a match equals that
match's own pre-match feature row, computed the way training computes it.
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from club.build_features import (
    TEAM_STATE_FILE,
    add_attack_defence,
    add_elo,
    build_team_log,
    merge_team_features,
    next_match_state,
)
from club.train import team_snapshot

TEAMS = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"]


def _league(seed: int = 7) -> pd.DataFrame:
    """A double round robin with shots data, one match per day."""
    rng = np.random.default_rng(seed)
    rows, day = [], pd.Timestamp("2026-08-01")
    for _ in range(2):
        for h in TEAMS:
            for a in TEAMS:
                if h == a:
                    continue
                hg, ag = int(rng.integers(0, 4)), int(rng.integers(0, 3))
                hs, as_ = int(rng.integers(5, 20)), int(rng.integers(4, 16))
                rows.append({
                    "Date": day, "HomeTeam": h, "AwayTeam": a,
                    "FTHG": hg, "FTAG": ag,
                    "FTR": "H" if hg > ag else ("A" if ag > hg else "D"),
                    "HS": hs, "AS": as_,
                    "HST": int(rng.integers(0, hs + 1)), "AST": int(rng.integers(0, as_ + 1)),
                })
                day += pd.Timedelta(days=1)
    return pd.DataFrame(rows)


def _pre_match_row(full: pd.DataFrame) -> pd.Series:
    """Training's pre-match features for the last match of `full`."""
    df = add_elo(full.copy())
    df = add_attack_defence(df)
    df = merge_team_features(df, build_team_log(df))
    return df.iloc[-1]


FORM = {
    "gf5": "gf_last5", "ga5": "ga_last5", "pts5": "pts_last5",
    "gf10": "gf_last10", "ga10": "ga_last10", "pts10": "pts_last10",
    "sot5": "sot_last5", "sot_opp5": "sot_opp_last5",
    "xg5": "xg_last5", "xga5": "xga_last5", "xg10": "xg_last10", "xga10": "xga_last10",
    "form_deriv": "form_deriv",
    "streak_unbeaten": "streak_unbeaten", "streak_wins": "streak_wins",
    "matches_21d": "matches_21d",
}


@pytest.mark.parametrize("seed", [7, 11, 23])
def test_snapshot_equals_the_next_matchs_pre_match_features(seed):
    full = _league(seed)
    history, nxt = full.iloc[:-1], full.iloc[-1]
    state = next_match_state(history)
    row = _pre_match_row(full)

    for side, team in (("home", nxt.HomeTeam), ("away", nxt.AwayTeam)):
        assert state["elo"][team] == pytest.approx(row[f"{side}_elo"])
        assert state["att"][team] == pytest.approx(row[f"{side}_att"])
        assert state["def"][team] == pytest.approx(row[f"{side}_def"])
        for key, col in FORM.items():
            assert state["form"][team][key] == pytest.approx(row[f"{side}_{col}"]), (team, key)


def test_snapshot_includes_the_most_recent_result():
    """The old snapshot, read from a team's last training row, could not."""
    full = _league()
    state = next_match_state(full)
    last = full.iloc[-1]
    team = last.HomeTeam
    games = full[(full.HomeTeam == team) | (full.AwayTeam == team)].tail(5)
    pts = [
        3 if (r.HomeTeam == team) == (r.FTR == "H") and r.FTR != "D" else (1 if r.FTR == "D" else 0)
        for r in games.itertuples()
    ]
    assert state["form"][team]["pts5"] == pytest.approx(sum(pts) / 5)
    pre = _pre_match_row(full)
    assert state["elo"][team] != pytest.approx(pre["home_elo"])


def test_league_without_shots_leaves_shot_keys_to_the_predictor_default():
    full = _league().drop(columns=["HS", "AS", "HST", "AST"])
    form = next_match_state(full)["form"]["Alpha"]
    assert "sot5" not in form and "sot_opp5" not in form
    assert form["xg5"] == pytest.approx(form["gf5"])


def _processed(full: pd.DataFrame) -> pd.DataFrame:
    df = add_elo(full.copy())
    df = add_attack_defence(df)
    return merge_team_features(df, build_team_log(df))


def test_training_uses_the_state_file(tmp_path):
    full = _league()
    (tmp_path / TEAM_STATE_FILE).write_text(json.dumps(next_match_state(full)))
    elo, att, dfn, form = team_snapshot(_processed(full), tmp_path)
    expected = next_match_state(full)
    assert set(elo) == set(TEAMS)
    assert elo["Alpha"] == pytest.approx(expected["elo"]["Alpha"])
    assert form["Alpha"] == pytest.approx(expected["form"]["Alpha"])


def test_training_ignores_a_state_file_from_another_build(tmp_path, capsys):
    full = _league()
    stale = next_match_state(full.iloc[:-3])
    (tmp_path / TEAM_STATE_FILE).write_text(json.dumps(stale))
    elo, *_ = team_snapshot(_processed(full), tmp_path)
    assert "not using it" in capsys.readouterr().out
    last = _processed(full).sort_values("Date").iloc[-1]
    assert elo[last.HomeTeam] == pytest.approx(last.home_elo)
