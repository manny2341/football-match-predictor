"""In-app hand-off URLs stay out of Google.

Every match page links the Predictor with decisionHref ("/predict?ctx=1&league=…
&home=…&away=…"). Search Console (16 Nov 2026) listed 553 of those as
"Duplicate without user-selected canonical": crawl spent on a gated tool
instead of the match pages. robots.txt blocks the hand-offs and the tool
pages declare one canonical address.
"""
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


def test_robots_blocks_every_handoff_url():
    robots = (WEB / "app" / "robots.ts").read_text()
    assert '"/*ctx=1"' in robots
    decision = (WEB / "lib" / "decision.ts").read_text()
    assert 'ctx: "1"' in decision, "hand-off marker changed; update robots.ts to match"


def test_tool_pages_declare_a_single_canonical():
    assert 'canonical: "/predict"' in (WEB / "app" / "predict" / "page.tsx").read_text()
    assert 'canonical: "/accumulator"' in (WEB / "app" / "accumulator" / "layout.tsx").read_text()


def test_robots_lets_google_load_the_pages_css_and_javascript():
    """Blocking /_next/ hid every stylesheet and script from Google's renderer."""
    robots = (WEB / "app" / "robots.ts").read_text()
    rules = [line.split("//")[0] for line in robots.splitlines()]
    assert not any('"/_next' in r for r in rules)
