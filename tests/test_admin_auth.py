"""Every internal admin surface must share the same authorization boundary."""


def test_every_admin_route_uses_the_shared_token_dependency(api):
    _, module, _ = api

    admin_routes = [
        route for route in module.app.routes
        if getattr(route, "path", "").startswith("/admin/")
    ]
    assert admin_routes
    for route in admin_routes:
        dependency_calls = {
            dependency.call for dependency in route.dependant.dependencies
        }
        assert module.require_admin_token in dependency_calls, route.path


def test_shared_admin_dependency_fails_closed(api, monkeypatch):
    client, _, _ = api

    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    assert client.get("/admin/stats").status_code == 500

    monkeypatch.setenv("ADMIN_TOKEN", "one-server-secret")
    assert client.get("/admin/stats").status_code == 401
    assert client.get(
        "/admin/stats",
        headers={"X-Admin-Token": "different-secret"},
    ).status_code == 401
    assert client.get(
        "/admin/stats",
        headers={"X-Admin-Token": "one-server-secret"},
    ).status_code == 200
