"""Every committed club model must be servable by the live feature row.

`club.predict._row` builds the feature frame for upcoming fixtures and then
selects the artifact's `feature_cols`. If an artifact was trained on an input
the live row no longer supplies (h2h_home_pts was removed on 2026-11-19), every
prediction for that league raises KeyError and its picks silently disappear.
"""
from pathlib import Path

import joblib
import pytest

from club.leagues import all_codes
from club.predict import _row
from club.train import FEATURE_COLS

MODELS = Path(__file__).resolve().parents[1] / "club" / "models"


def test_head_to_head_is_not_a_model_input():
    assert "h2h_home_pts" not in FEATURE_COLS


@pytest.mark.parametrize("code", all_codes())
def test_live_row_supplies_every_trained_feature(code):
    path = MODELS / code / "model.joblib"
    if not path.exists():
        pytest.skip(f"no artifact for {code}")
    a = joblib.load(path)
    assert "h2h_home_pts" not in a["feature_cols"], f"{code} artifact still expects h2h_home_pts"
    home, away = a["teams"][0], a["teams"][1]
    X = _row(home, away, code)
    assert list(X.columns) == list(a["feature_cols"])
