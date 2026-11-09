"""/leagues is served from a stale-while-revalidate cache.

Computing it took 1-2s alone and 5.3-5.7s under light concurrency (6 Nov
2026), which left the Predict page's competition rail on its skeleton.
"""
import time


def test_second_call_is_served_from_cache(api, monkeypatch):
    client, m, _ = api
    calls = []
    real = m._compute_leagues
    monkeypatch.setattr(m, "_compute_leagues", lambda: calls.append(1) or real())
    first = client.get("/leagues").json()
    second = client.get("/leagues").json()
    assert first == second and len(first) > 30
    assert len(calls) == 1


def test_expired_cache_serves_stale_and_rebuilds_in_background(api, monkeypatch):
    client, m, _ = api
    rebuilt = []
    monkeypatch.setattr(m, "_LEAGUES_CACHE", (time.time() - m._LEAGUES_TTL_SECONDS - 1,
                                              [{"code": "OLD", "name": "Old", "country": "",
                                                "flag": "", "has_fixtures": True, "elo_only": False}]))
    monkeypatch.setattr(m, "_rebuild_leagues_in_background", lambda: rebuilt.append(1))
    body = client.get("/leagues").json()
    assert body[0]["code"] == "OLD"          # served at once, not recomputed inline
    assert rebuilt == [1]


def test_a_failed_rebuild_keeps_the_previous_answer(api, monkeypatch):
    _client, m, _ = api
    previous = (time.time(), [{"code": "KEEP"}])
    monkeypatch.setattr(m, "_LEAGUES_CACHE", previous)
    def boom():
        raise RuntimeError("fixtures unreadable")
    monkeypatch.setattr(m, "_compute_leagues", boom)
    m.refresh_leagues_cache()
    assert m._LEAGUES_CACHE is previous
