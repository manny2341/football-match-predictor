"""Search-result titles fit, so Google shows ours instead of rewriting them.

9 Dec 2026: 663 of 734 upcoming match titles ran past 60 characters and
Google replaced them ("Rayo Vallecano vs Athletic Bilbao Prediction (9 Dec):
Athletic Bilbao 43% · BankerAI" showed as "... Prediction - BankerAI"), so the
date and the model's lean never reached a results page.
"""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
MATCH = WEB / "app" / "predictions" / "[slug]" / "page.tsx"
TEAM = WEB / "app" / "predictions" / "team" / "[team]" / "page.tsx"


def _run(tmp_path, body: str):
    shutil.copy(WEB / "lib" / "searchTitle.ts", tmp_path / "searchTitle.mts")
    script = tmp_path / "run.mts"
    script.write_text('import { fitTitle, leanPhrases } from "./searchTitle.mts";\n'
                      f"console.log(JSON.stringify({body}));\n", encoding="utf-8")
    out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(script)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def test_the_richest_title_that_fits_wins(tmp_path):
    long_names = _run(tmp_path, """(() => {
      const l = leanPhrases({ home: 0.31, draw: 0.26, away: 0.43 }, "Rayo Vallecano", "Athletic Bilbao");
      const b = "Rayo Vallecano vs Athletic Bilbao Prediction";
      return [l, fitTitle([`${b} (9 Dec): ${l.long}`, `${b} (9 Dec): ${l.short}`, `${b}: ${l.long}`, `${b}: ${l.short}`, `${b} (9 Dec)`, b])];
    })()""")
    assert long_names[0] == {"long": "Athletic Bilbao 43%", "short": "Away win 43%"}
    assert long_names[1] == "Rayo Vallecano vs Athletic Bilbao Prediction: Away win 43%"
    short_names = _run(tmp_path, 'fitTitle(["Rennes vs Brest Prediction (6 Dec): Rennes 52%", "Rennes vs Brest Prediction"])')
    assert short_names == "Rennes vs Brest Prediction (6 Dec): Rennes 52%"
    # Nothing fits: the shortest candidate, never an empty title.
    assert _run(tmp_path, 'fitTitle(["x".repeat(80), "y".repeat(70)])') == "y" * 70
    assert _run(tmp_path, 'leanPhrases({ home: 0.3, draw: 0.4, away: 0.3 }, "A", "B")')["short"] == "Draw 40%"


def test_match_result_and_team_pages_use_fitted_absolute_titles():
    for page in (MATCH, TEAM):
        src = page.read_text(encoding="utf-8")
        assert "fitTitle(" in src and "title: { absolute: title }" in src
        # A bare `title,` would get the layout's " · BankerAI" suffix back.
        assert "\n    title,\n" not in src and "\n      title,\n" not in src
    assert src.count("title: { absolute: title }") == 2   # team page: both branches


def test_chance_rows_do_not_run_together_and_spanish_pages_read_right():
    src = MATCH.read_text(encoding="utf-8")
    assert '<span className="sr-only">: </span>' in src
    preview = (WEB / "lib" / "matchPreview.ts").read_text(encoding="utf-8")
    assert "in the ${i.leagueName}" not in preview and "competitionPhrase(i.leagueName)" in preview
