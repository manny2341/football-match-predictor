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


def test_domestic_count_excludes_by_flag_not_by_code_list():
    """The fourth instance, caught before shipping.

    domesticLeagueCount() filtered against a hardcoded set of UEFA codes.
    That set had to be edited by hand every time a non-league competition
    was added to /leagues, and it was not: adding the six international
    competitions (World Cup qualifying x3, Nations League, AFCON, AFCON
    qualifying) took the homepage's "N leagues" from 35 to 41 without a
    single line of that copy changing.

    The count now filters on `elo_only`, which the API already sets for
    exactly the rows that have no per-league model — so a competition added
    later is excluded automatically rather than waiting to be noticed.
    """
    src = (WEB / "lib" / "api.ts").read_text(encoding="utf-8")
    body = src[src.index("export function domesticLeagueCount"):]
    body = body[: body.index("\n}")]
    # Look at the FILTER, not the whole function: the parameter type also
    # mentions elo_only, so scanning the body as a whole passes even when the
    # filter still uses the hardcoded code list. That is exactly how the first
    # version of this test passed against the bug it was written to catch.
    predicate = body[body.index("rows.filter"):]
    assert "elo_only" in predicate, (
        "domesticLeagueCount must exclude non-league competitions by flag; "
        "a hardcoded code list silently miscounts every competition added later"
    )


def test_every_non_league_competition_is_flagged_elo_only():
    """The flag the count depends on must actually be set.

    UEFA and international competitions have no per-league model, so the
    API marks them elo_only. If a future competition is appended to
    /leagues without that flag it would be counted as a domestic league,
    which is the bug this whole file exists for.
    """
    import re as _re

    main = (Path(__file__).resolve().parent.parent / "api" / "main.py").read_text(
        encoding="utf-8"
    )
    leagues_src = main[main.index('@app.get("/leagues")'):]
    leagues_src = leagues_src[: leagues_src.index("@app.get(", 10)]
    appends = _re.findall(r"out\.append\(\{(.+?)\}\)", leagues_src, _re.S)
    assert len(appends) >= 2, "expected the UEFA and international append blocks"
    for block in appends:
        assert "elo_only" in block, (
            "a competition is appended to /leagues without elo_only; "
            f"block: {block[:120]}"
        )
