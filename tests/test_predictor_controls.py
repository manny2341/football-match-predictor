"""The match predictor uses the shared control, not a native <select>.

CLAUDE.md requires every filter, picker and pager to come from
components/ui. The predictor kept four native <select> elements, so the
competition picker could not show a flag, could not mark a competition as
having no schedule, and on iOS was replaced by the system picker that
ignores styling entirely — sitting in the same grid row as the track
record's styled dropdown, which does all three.
"""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
PICKER = WEB / "components" / "predict" / "FixturePicker.tsx"


def _code(p: Path) -> str:
    import re
    src = re.sub(r"/\*.*?\*/", "", p.read_text(encoding="utf-8"), flags=re.S)
    return "\n".join(
        l for l in src.splitlines() if not l.strip().startswith("//")
    )


def test_no_native_select_remains():
    code = _code(PICKER)
    assert "<select" not in code, (
        "FixturePicker still renders a native <select>; controls come from "
        "components/ui so every surface looks and behaves the same"
    )


def test_it_uses_the_shared_select():
    code = _code(PICKER)
    assert 'from "@/components/ui/Select"' in code
    assert "<Select" in code


def test_competitions_without_a_schedule_are_marked_not_hidden():
    """A missing schedule is temporary; hiding the competition is not."""
    code = _code(PICKER)
    assert 'hint: "no schedule"' in code, (
        "competitions with no fixtures are no longer marked, so a reader can "
        "pick one that has nothing to offer"
    )
    assert "has_fixtures !== false" in code and "has_fixtures === false" in code, (
        "competitions with a schedule must be listed before those without"
    )


def test_the_competition_option_carries_its_flag():
    """Forty-odd competitions — the flag is how people find one."""
    code = _code(PICKER)
    assert "${l.flag}" in code, "competition options render without a flag"


# ---------------------------------------------------------------------------
# Expanding the fixture list must be reversible
# ---------------------------------------------------------------------------
def test_expanding_the_fixture_list_can_be_undone():
    """"Show more" was one-way.

    The footer rendered only while `visibleFixtures.length <
    list.fixtures.length`, so once every fixture was on screen the whole row
    unmounted: the button was replaced by nothing, the "Showing X of Y"
    count went with it, and the only way back to ten was changing
    competition or reloading the page.
    """
    code = _code(PICKER)
    assert "Show less" in code, (
        "there is no way to collapse the fixture list back to one page"
    )
    assert "count: pageSize" in code, (
        "the collapse control does not reset the window to one page"
    )


def test_the_footer_survives_full_expansion():
    """The count must not vanish at the moment it is largest."""
    code = _code(PICKER)
    assert "list.fixtures.length > pageSize" in code, (
        "the footer is still gated on there being more to show, so it "
        "disappears once everything is visible"
    )


def test_collapse_is_offered_only_when_expanded():
    """No dead control on a list that is already one page."""
    code = _code(PICKER)
    assert "visibleCount > pageSize" in code, (
        "'Show less' is not gated on the list actually being expanded"
    )
