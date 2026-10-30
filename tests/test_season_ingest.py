"""Season files must be the league they claim to be.

Before a season is published, football-data.co.uk does not return 404. Its
content negotiation serves a SIMILARLY NAMED file with HTTP 200 and a
structurally perfect CSV body: requesting 2627/E0.csv returned National League
fixtures (Div=EC), SP1 returned SC1, SP2 returned SC2 — single-character
substitutions.

Nothing downstream could detect it. The rows had real clubs, real scores and
valid dates; they were simply the wrong competition. Twelve Conference
fixtures sat in the Premier League file, their teams had no E0 history, so
every one was dropped at the final form-feature dropna — which silently cost
the model the entire current season while looking like a clean build.
"""
import pandas as pd
import pytest

import club.build_features as bf
from club.scrape_data import _first_division

HEADER = "Div,Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR"
BOM = "﻿"


def _csv(div: str, rows: int = 6, bom: bool = False) -> str:
    head = (BOM if bom else "") + HEADER
    body = [f"{div},{10+i:02d}/08/2026,Team{i},Team{i+1},{i%3},{(i+1)%3},H"
            for i in range(rows)]
    return "\n".join([head, *body]) + "\n"


# ------------------------------------------------------------- division check
def test_first_division_reads_a_plain_header():
    assert _first_division(_csv("E0").encode("latin-1")) == "E0"


def test_first_division_survives_the_bom():
    """Read as latin-1, a UTF-8 BOM decodes to "ï»¿" rather than a BOM
    character. Stripping only \\ufeff leaves "ï»¿Div" and the column is never
    recognised — which silently disabled this whole guard the first time."""
    raw = _csv("E0", bom=True).encode("utf-8")
    assert _first_division(raw) == "E0"


def test_first_division_reports_the_wrong_league_it_actually_got():
    assert _first_division(_csv("EC").encode("latin-1")) == "EC"


def test_first_division_returns_none_without_a_div_column():
    raw = b"Date,HomeTeam,AwayTeam\n10/08/2026,A,B\n"
    assert _first_division(raw) is None


def test_strip_bom_handles_both_encodings():
    assert bf._strip_bom("﻿Div") == "Div"
    assert bf._strip_bom("ï»¿Div") == "Div"
    assert bf._strip_bom('"Div"') == "Div"


# ------------------------------------------------------------------ load_raw
@pytest.fixture
def league_dir(tmp_path, monkeypatch):
    """A throwaway league directory load_raw will read from."""
    monkeypatch.setattr(bf, "league_data_dir", lambda code, root: tmp_path)
    monkeypatch.setattr(bf, "league_info",
                        lambda code: {"seasons": ["2526", "2627"], "name": code,
                                      "flag": "", "country": ""})
    return tmp_path


def test_current_season_matches_reach_the_feature_set(league_dir):
    (league_dir / "E0_2526.csv").write_text(_csv("E0", 8), encoding="latin-1")
    (league_dir / "E0_2627.csv").write_text(_csv("E0", 4), encoding="latin-1")
    df = bf.load_raw("E0")
    assert (df["season"] == "2026-2027").sum() == 4, "current season was dropped"


def test_a_wrong_division_file_is_skipped_not_ingested(league_dir, capsys):
    (league_dir / "E0_2526.csv").write_text(_csv("E0", 8), encoding="latin-1")
    (league_dir / "E0_2627.csv").write_text(_csv("EC", 4), encoding="latin-1")
    df = bf.load_raw("E0")
    assert (df["season"] == "2026-2027").sum() == 0
    assert len(df) == 8, "the good season must survive"
    assert "contains EC data" in capsys.readouterr().out, "the skip must be announced"


def test_an_html_error_page_is_skipped(league_dir, capsys):
    (league_dir / "E0_2526.csv").write_text(_csv("E0", 8), encoding="latin-1")
    (league_dir / "E0_2627.csv").write_text(
        "<!DOCTYPE HTML><html><title>300 Multiple Choices</title></html>", encoding="latin-1")
    df = bf.load_raw("E0")
    assert len(df) == 8
    assert "HTML error page" in capsys.readouterr().out


def test_one_bad_season_never_costs_the_whole_league(league_dir):
    """D1 lost twelve good seasons to a single unparseable file once."""
    (league_dir / "E0_2526.csv").write_text(_csv("E0", 8), encoding="latin-1")
    (league_dir / "E0_2627.csv").write_text(_csv("EC", 4), encoding="latin-1")
    assert len(bf.load_raw("E0")) > 0


def test_rows_stay_in_chronological_order(league_dir):
    (league_dir / "E0_2526.csv").write_text(_csv("E0", 8), encoding="latin-1")
    (league_dir / "E0_2627.csv").write_text(_csv("E0", 4), encoding="latin-1")
    df = bf.load_raw("E0")
    assert df["Date"].is_monotonic_increasing


# ------------------------------------------------- the real Premier League data
def test_premier_league_carries_the_current_season():
    """The end state this whole investigation was for: E0 must not silently
    lose 2026/27 again."""
    df = bf.load_raw("E0")
    assert (df["season"] == "2026-2027").sum() > 0, "E0 has no current-season data"


def test_no_league_file_holds_another_leagues_matches():
    """Catches the contamination across every league at once, so the next
    August cannot reintroduce it quietly."""
    import glob, os
    offenders = []
    for path in glob.glob("club/data/*/[A-Z0-9]*_[0-9][0-9][0-9][0-9].csv"):
        code = os.path.basename(path).split("_")[0]
        try:
            head = pd.read_csv(path, encoding="latin-1", nrows=1)
        except Exception:
            continue
        col = next((c for c in head.columns if bf._strip_bom(c) == "Div"), None)
        if col is None or head.empty:
            continue
        found = bf._strip_bom(head[col].iloc[0])
        if found and found != code:
            offenders.append(f"{os.path.basename(path)} holds {found}")
    assert offenders == [], f"wrong-division data on disk: {offenders}"


# ------------------------------------------------------- player availability
def _stub_fpl(monkeypatch, m):
    from nigeria import fpl_fetch

    payload = {
        "teams": [{"id": 1, "name": "Arsenal"}],
        "elements": [{
            "team": 1,
            "status": "i",
            "web_name": "Test Player",
            "element_type": 3,
            "news": "Hamstring injury",
            "chance_of_playing_next_round": 0,
            "goals_scored": 1,
            "minutes": 450,
        }],
    }
    monkeypatch.setattr(fpl_fetch, "fetch_bootstrap", lambda: payload)
    monkeypatch.setattr(m, "_INJURY_CACHE", None)


def test_injuries_endpoint_returns_the_same_shape_as_the_bundled_file(api, monkeypatch):
    """The client reads whichever answers first, so the envelopes must match.
    build_injuries() returns a bare {team: [...]} map — the wrapper is added by
    the file writer, and an endpoint returning the bare map looked empty to
    every consumer."""
    client, m, _ = api
    _stub_fpl(monkeypatch, m)
    d = client.get("/injuries").json()
    for key in ("updated", "unavailable_players", "source", "teams"):
        assert key in d, f"response is missing {key}"
    assert isinstance(d["teams"], dict) and d["teams"], "no teams returned"


def test_injury_data_is_actually_current(api, monkeypatch):
    """The bug: a snapshot generated 2026-07-29 and never refreshed still
    listed 24 players as unavailable who had returned."""
    import datetime as dt
    client, m, _ = api
    _stub_fpl(monkeypatch, m)
    d = client.get("/injuries").json()
    updated = dt.datetime.fromisoformat(d["updated"])
    age_days = (dt.datetime.now(dt.timezone.utc) - updated).days
    assert age_days <= 1, f"availability data is {age_days} days old"


def test_injury_feed_failure_is_sanitised(api, monkeypatch):
    from nigeria import fpl_fetch

    client, m, _ = api
    monkeypatch.setattr(m, "_INJURY_CACHE", None)
    monkeypatch.setattr(
        fpl_fetch,
        "fetch_bootstrap",
        lambda: (_ for _ in ()).throw(RuntimeError("upstream-secret")),
    )

    response = client.get("/injuries")

    assert response.status_code == 503
    assert response.json()["detail"]["error"] == "injury_feed_unavailable"
    assert "upstream-secret" not in response.text


# ---------------------------------------------------------------------------
# The current season has to be re-downloaded
# ---------------------------------------------------------------------------
def test_the_season_in_progress_is_refetched_not_cached(tmp_path, monkeypatch):
    """_fetch returned any file already on disk, including the season still
    being played. So _refresh_results_csv — whose whole job is re-downloading
    before grading — fetched nothing once a file existed, and 21 of 35 leagues
    drifted more than nine days behind while the log said "present".

    A finished season never changes and stays cached; the current one does not.
    """
    import inspect
    from club import scrape_data

    src = inspect.getsource(scrape_data._fetch)
    assert "refresh: bool" in src, "_fetch must accept a refresh flag"
    assert "not refresh" in src, "the cache check must honour that flag"

    league_src = inspect.getsource(scrape_data.scrape_league)
    assert "refresh=(s == current)" in league_src, (
        "scrape_league must force a re-download for the season in progress"
    )


def test_results_are_refreshed_for_every_league_daily():
    """Refreshing only leagues with a pending pick is a loop: a league we do
    not currently pick never refreshes, so its form goes stale, so it is
    picked even less."""
    import inspect
    from nigeria import refresh

    # The results pass now lives in refresh_match_data(), which also rebuilds
    # priors and features from those results. Follow the call rather than
    # looking for the loop where it used to be.
    daily = inspect.getsource(refresh.refresh_upcoming_picks)
    assert "refresh_match_data()" in daily, (
        "the daily refresh no longer refreshes match data"
    )
    src = inspect.getsource(refresh.refresh_match_data)
    assert "scrape_league" in src and "all_codes" in src, (
        "the daily refresh must pull results for every league, not only "
        "those holding an ungraded pick"
    )
