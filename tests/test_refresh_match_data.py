"""Production must rebuild features, not just fetch results.

Everything downstream reads the feature table (processed.parquet): live
predictions' form inputs, the pick pools, multi-market picks and the season
simulations. Production fetched fresh results nightly and rebuilt
none of it, so on 2026-10-30 its results were current to 26 October while its
feature table ended on 20 September.

These pin the order CLAUDE.md requires — results, then priors, then features —
and that no single failure takes the refresh down.
"""
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def test_espn_scoreboard_sources_require_authenticated_transport():
    for relative in ("club/fetch_fixtures.py", "nigeria/refresh.py"):
        source = (ROOT / relative).read_text(encoding="utf-8")
        assert "http://site.api.espn.com" not in source
        assert "https://site.api.espn.com" in source


@pytest.fixture
def stages(monkeypatch, tmp_path):
    import club.build_features as bf
    import club.cross_league_priors as clp
    import club.leagues as lg
    import club.scrape_data as sd

    calls: list[tuple] = []
    monkeypatch.setattr(lg, "all_codes", lambda: ["E0", "SP1"])
    monkeypatch.setattr(sd, "scrape_league",
                        lambda code: calls.append(("results", code)))
    registry = {"Arsenal": 1800.0}

    def fake_registry(codes):
        calls.append(("priors", tuple(codes)))
        return registry

    monkeypatch.setattr(clp, "build_registry", fake_registry)
    monkeypatch.setattr(clp, "PRIORS_PATH", tmp_path / "global_team_elos.json")

    def fake_build(code, prior_registry=None):
        calls.append(("features", code, prior_registry))

    monkeypatch.setattr(bf, "build_league", fake_build)
    return calls, registry, tmp_path


def test_stages_run_in_the_required_order(stages):
    from nigeria.refresh import refresh_match_data

    calls, registry, _ = stages
    out = refresh_match_data()
    kinds = [c[0] for c in calls]
    # Every results fetch, then priors once, then every feature build.
    assert kinds == ["results", "results", "priors", "features", "features"], kinds
    assert out["results"] == 2 and out["features"] == 2


def test_features_are_built_from_the_priors_just_rebuilt(stages):
    """Building features against the previous priors is the silent failure
    CLAUDE.md warns about: ~1,300 cold-start teams trained on stale ratings."""
    from nigeria.refresh import refresh_match_data

    calls, registry, tmp = stages
    refresh_match_data()
    for c in calls:
        if c[0] == "features":
            assert c[2] is registry
    assert (tmp / "global_team_elos.json").exists(), "priors were not written"


def test_a_failed_league_does_not_stop_the_rest(stages, monkeypatch):
    import club.build_features as bf
    from nigeria.refresh import refresh_match_data

    calls, _, _ = stages

    def flaky(code, prior_registry=None):
        if code == "E0":
            raise RuntimeError("boom")
        calls.append(("features", code, prior_registry))

    monkeypatch.setattr(bf, "build_league", flaky)
    out = refresh_match_data()
    assert out["features_failed"] == 1 and out["features"] == 1


def test_a_priors_failure_still_rebuilds_features(stages, monkeypatch):
    """Stale priors beat stale features: degrade, do not abort."""
    import club.cross_league_priors as clp
    from nigeria.refresh import refresh_match_data

    calls, _, _ = stages
    monkeypatch.setattr(clp, "build_registry",
                        lambda codes: (_ for _ in ()).throw(RuntimeError("x")))
    out = refresh_match_data()
    assert out["priors"] == 0 and out["features"] == 2


def test_both_production_paths_use_it():
    """The nightly refresh and the post-deploy warm-up. A deploy resets the
    container to the committed snapshot, so fixing only the nightly path left
    production on old data after every deploy until 03:00."""
    refresh = (ROOT / "nigeria" / "refresh.py").read_text(encoding="utf-8")
    body = refresh[refresh.index("def refresh_upcoming_picks("):]
    assert "refresh_match_data()" in body.split("\ndef ", 1)[0]

    main = (ROOT / "api" / "main.py").read_text(encoding="utf-8")
    warm = main[main.index("def warm_pick_caches("):main.index('@app.on_event("startup")')]
    # Strip comments first. The warm-up's own comment mentions
    # "refresh_match_data()", and the first draft of this test matched that
    # comment — it passed with the real call deleted.
    warm = "\n".join(line.split("#", 1)[0] for line in warm.splitlines())
    assert "refresh_match_data()" in warm
