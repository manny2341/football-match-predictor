"""Phone-layout regressions measured on the live site, 30 October 2026.

Checked at iPhone 13 size (390px), logged out:

- The homepage scrolled itself ~990px down within two seconds of loading.
  ScrollChips called scrollIntoView() on its active chip at mount, and
  scrollIntoView scrolls every ancestor, the page included, so the
  predictor's league rail dragged the reader past the headline.
- On /picks the first pick started ~1,900px down, under seven cards (plan,
  coverage, log-in prompt, personalise, stats, "Not convinced?", filters),
  for a reader who had tapped "Picks".

Comments are stripped before matching, because the explanatory comments in
both files name exactly the thing the guards look for.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def _code(path: Path) -> str:
    src = path.read_text(encoding="utf-8")
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)       # /* */ and {/* */}
    src = re.sub(r"(?m)(^|[^:])//.*$", r"\1", src)         # // line comments, not URLs
    return src


def test_chip_rail_never_scrolls_the_page():
    code = _code(WEB / "components" / "ui" / "ScrollChips.tsx")
    assert "scrollIntoView" not in code, (
        "ScrollChips must scroll its own rail (rail.scrollTo), not call "
        "scrollIntoView, which also scrolls the page on mount"
    )


def test_picks_feed_comes_before_secondary_cards():
    code = _code(WEB / "app" / "picks" / "PicksClient.tsx")
    feed = code.index("<PremiumMatchCard")
    for secondary in ("<LiveCoverageCard", "<StatsBar", "<PreferencesCard",
                      "Not convinced by an AI Pick?"):
        assert secondary in code, f"{secondary} disappeared from the picks page"
        assert code.index(secondary) > feed, (
            f"{secondary} renders above the picks feed again; on a phone that "
            "pushes the first pick off the first screens"
        )
