"""One word, three meanings — the counting bug that shipped three times.

/leagues returns 38 rows. Thirty-five are domestic leagues; three are the UEFA
competitions, and the international codes join them as they grade. "League" is
therefore not a safe noun for that total, and using it produced a product that
said 38 on the homepage, 33 on the picks page and 35 in its own metadata — all
correct about something, none agreeing.

It was fixed on the homepage, then found again on the picks page, then found
again on the track record by the person paying for the thing. This test is the
guard that should have existed after the first one.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
SOURCE_DIRS = ["app", "components", "lib"]


def _sources() -> list[Path]:
    out: list[Path] = []
    for d in SOURCE_DIRS:
        root = WEB / d
        if root.exists():
            out += [p for p in root.rglob("*.ts*") if "node_modules" not in p.parts]
    return out


#: A number interpolated immediately before the word "leagues" — the exact
#: shape of all three bugs. `{n} leagues`, `leagues (${n})`.
BAD_PATTERNS = [
    re.compile(r"leagues\s*\(\$\{"),
    re.compile(r"\$\{[^}]*\.length\}\s*leagues\b"),
    re.compile(r"\{[a-zA-Z]*[Ll]eague[a-zA-Z]*\.length\}\s*leagues\b"),
]


def test_no_raw_count_is_labelled_leagues():
    """A total taken from the full competition list must not be called
    "leagues". Either count domestic leagues with domesticLeagueCount(), or
    call the total "competitions"."""
    offenders = []
    for path in _sources():
        text = path.read_text(encoding="utf-8", errors="replace")
        for line_no, line in enumerate(text.splitlines(), 1):
            stripped = line.strip()
            # Comments explain the rule; they are allowed to name the mistake.
            if stripped.startswith("//") or stripped.startswith("*"):
                continue
            for pat in BAD_PATTERNS:
                if pat.search(line):
                    offenders.append(f"{path.relative_to(WEB)}:{line_no}: {stripped[:90]}")
    assert not offenders, (
        "A count of the full competition list is labelled 'leagues'.\n"
        "Use domesticLeagueCount() for a league figure, or call it "
        "'competitions':\n  " + "\n  ".join(offenders)
    )


def test_the_domestic_helper_still_excludes_uefa():
    """domesticLeagueCount is what makes a correct league figure possible, so
    its exclusion list has to stay right."""
    src = (WEB / "lib" / "api.ts").read_text(encoding="utf-8")
    assert "export function domesticLeagueCount" in src
    assert "UEFA_COMPETITIONS.has" in src, "the helper must filter the UEFA codes"


def test_uefa_codes_are_declared_once():
    """Two copies of the exclusion list is how the third bug gets written."""
    hits = []
    for path in _sources():
        text = path.read_text(encoding="utf-8", errors="replace")
        if re.search(r'new Set\(\s*\[\s*"UCL"', text):
            hits.append(str(path.relative_to(WEB)))
    assert len(hits) <= 1, f"UEFA competition list declared in several places: {hits}"
