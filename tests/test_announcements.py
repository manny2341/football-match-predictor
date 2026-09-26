"""Product updates — the newsletter surface.

A changelog is only worth having if publishing one does not require a deploy,
and only safe if strangers cannot write to it. Both are pinned here.
"""
import pytest


def _publish(client, token="test-admin-token", **kw):
    body = {"slug": "a-valid-slug", "title": "Title here",
            "summary": "A summary.", "body": "The body text.",
            "category": "update"}
    body.update(kw)
    return client.post("/admin/announcements", json=body,
                       headers={"x-admin-token": token})


def test_publishing_requires_the_admin_token(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    assert _publish(client, token="wrong").status_code == 401
    assert client.post("/admin/announcements", json={
        "slug": "a-valid-slug", "title": "Title here",
        "summary": "A summary.", "body": "The body text.",
    }).status_code == 401


def test_a_published_update_is_readable_by_anyone(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    assert _publish(client, slug="intl", title="International fixtures",
                    summary="Nations are priced now.").status_code == 200
    m._UPDATES_CACHE = None

    r = client.get("/announcements")
    assert r.status_code == 200
    got = r.json()["updates"]
    assert got[0]["slug"] == "intl"
    assert got[0]["title"] == "International fixtures"


def test_republishing_a_slug_revises_rather_than_duplicates(api, monkeypatch):
    """Seeds and retries must be safe — a changelog that double-posts on a
    re-run is worse than one nobody reads."""
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    _publish(client, slug="same", title="First title")
    _publish(client, slug="same", title="Corrected title")
    m._UPDATES_CACHE = None

    updates = client.get("/announcements").json()["updates"]
    assert len([u for u in updates if u["slug"] == "same"]) == 1
    assert updates[0]["title"] == "Corrected title"


def test_a_future_dated_update_is_not_shown_yet(api, monkeypatch):
    """published_at is when it should appear, not when the row was written, so
    a note can be staged ahead of the change it describes."""
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    _publish(client, slug="later", published_at="2099-01-01T00:00:00+00:00")
    m._UPDATES_CACHE = None
    assert [u for u in client.get("/announcements").json()["updates"]
            if u["slug"] == "later"] == []


def test_the_payload_is_bounded(api, monkeypatch):
    """Validated at the boundary — types are not validation."""
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    assert _publish(client, title="x").status_code == 422           # too short
    assert _publish(client, body="y" * 9000).status_code == 422     # too long
    assert _publish(client, category="nonsense").status_code == 422  # not an enum
    assert _publish(client, slug="Not a URL fragment").status_code == 422
    assert _publish(client, published_at="not-a-date").status_code == 422
    assert _publish(client, published_at="2026-09-26T10:00:00").status_code == 422


def test_an_unknown_category_cannot_reach_the_database(api, monkeypatch):
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    _publish(client, slug="ok", category="feature")
    m._UPDATES_CACHE = None
    cats = {u["category"] for u in client.get("/announcements").json()["updates"]}
    assert cats <= {"update", "feature", "fix", "coverage"}


def test_a_small_request_cannot_shrink_the_shared_cache(api, monkeypatch):
    """The nav asks for one row, while the page asks for all rows. Cache the
    full window rather than whichever limit happened to arrive first."""
    client, m, _ = api
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    for index in range(3):
        assert _publish(client, slug=f"update-{index}", title=f"Update {index}").status_code == 200
    m._UPDATES_CACHE = None

    assert client.get("/announcements?limit=1").json()["count"] == 1
    assert client.get("/announcements?limit=30").json()["count"] == 3
