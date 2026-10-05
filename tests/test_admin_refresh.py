import threading


def test_scheduled_refresh_returns_before_the_job_finishes(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    started = threading.Event()
    release = threading.Event()

    def slow_refresh(only, n):
        started.set()
        assert release.wait(timeout=5)
        return {"upcoming_written": n, "backfilled": 0, "errors": []}

    monkeypatch.setattr(m, "_perform_admin_refresh", slow_refresh)
    response = client.post(
        "/admin/refresh?only=upcoming&n=80&wait=false",
        headers={"X-Admin-Token": "test-admin-token"},
    )
    assert response.status_code == 202
    assert response.json() == {
        "ok": True, "accepted": True, "only": "upcoming", "n": 80,
    }
    assert started.wait(timeout=2)

    duplicate = client.post(
        "/admin/refresh?only=upcoming&n=80&wait=false",
        headers={"X-Admin-Token": "test-admin-token"},
    )
    assert duplicate.status_code == 202
    assert duplicate.json()["already_running"] is True

    release.set()
    for _ in range(100):
        if m._REFRESH_LOCK.acquire(blocking=False):
            m._REFRESH_LOCK.release()
            break
        threading.Event().wait(0.01)
    else:
        raise AssertionError("background refresh did not release its lock")


def test_refresh_health_reads_the_analytics_event_log():
    from pathlib import Path

    source = Path("api/main.py").read_text()
    assert "FROM analytics_events WHERE event_type = ?" in source
    assert "FROM events WHERE event_type = ?" not in source
