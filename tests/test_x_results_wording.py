"""The results post never shows the betting wording of a Draw No Bet pick."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "marketing" / "tiktok"))
from make_three_posts import plain_selection  # noqa: E402


@pytest.mark.parametrize("saved, shown", [
    ("Arsenal DNB (stake back on draw)", "Arsenal to win (void if draw)"),
    ("Crystal Palace DNB", "Crystal Palace to win (void if draw)"),
    ("Hearts or Draw", "Hearts or Draw"),
    ("Coventry or Chelsea", "Coventry or Chelsea"),
    ("", ""),
    (None, ""),
])
def test_plain_selection(saved, shown):
    assert plain_selection(saved) == shown
