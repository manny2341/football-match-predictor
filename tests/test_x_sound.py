"""The X video soundtrack: timed to the card, the right length, never clipping."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "marketing" / "tiktok"))

import sound  # noqa: E402

PAGE = ("<div class='top' data-in='0.1'></div><div class='badge big' style='a:b;c:d' data-pop='0.60'>ARS</div>"
        "<div class='n fav' data-count='1.90' data-to='41'>41%</div>"
        "<div class='f W' data-pop='3.20'>W</div><span class='stamp lost' data-pop='1.15'>LOST</span>")


def test_cues_read_every_animated_element():
    kinds = {(t, k, c.split()[0]) for t, k, c in sound.cues(PAGE)}
    assert (0.6, "pop", "badge") in kinds and (1.15, "pop", "stamp") in kinds
    assert (1.9, "count", "n") in kinds and (3.2, "pop", "f") in kinds and (0.1, "in", "top") in kinds


def test_soundtrack_matches_video_length_and_stays_under_full_scale():
    mix = sound.soundtrack(PAGE, build_end=3.5, total=7.0)
    assert len(mix) == int(7.0 * sound.SR)
    assert np.max(np.abs(mix)) <= 0.9


def test_soundtrack_is_loud_where_the_badge_lands():
    mix = sound.soundtrack(PAGE, build_end=3.5, total=7.0)
    rms = lambda a, b: float(np.sqrt(np.mean(mix[int(a * sound.SR):int(b * sound.SR)] ** 2)))
    assert rms(0.6, 0.75) > 2 * rms(0.4, 0.55)  # the boom stands out from the bed before it
