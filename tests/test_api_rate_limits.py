"""API rate limits: real per-address limits on every public route, and the
website's own server render exempt by proof (6 Dec 2026, Azure scraper at 334
calls a minute; 14 public routes had no limit because SlowAPIMiddleware was
never added)."""
import pytest

ORIGIN = {"Origin": "https://bankerai.ng"}


@pytest.fixture
def limited(api, monkeypatch):
    client, m, sign_in = api
    monkeypatch.setattr(m.limiter, "enabled", True)
    monkeypatch.setenv("ADMIN_TOKEN", "test-admin-token")
    m.limiter.reset()
    yield client, m
    m.limiter.reset()


def _hit(client, path, n, headers=None):
    return [client.get(path, headers={"X-Forwarded-For": "197.210.1.9", **(headers or {})}).status_code
            for _ in range(n)]


def test_an_unlimited_public_route_now_has_a_limit(limited):
    client, _m = limited
    codes = _hit(client, "/tiers", 61)
    assert codes[:60] == [200] * 60 and codes[60] == 429


def test_the_limit_is_per_address(limited):
    client, _m = limited
    _hit(client, "/tiers", 60)
    other = client.get("/tiers", headers={"X-Forwarded-For": "102.89.4.4"})
    assert other.status_code == 200


def test_the_track_record_is_limited_harder(limited):
    client, _m = limited
    codes = _hit(client, "/picks/history?n=5", 11)
    assert codes[10] == 429 and 429 not in codes[:10]


def test_all_routes_together_are_capped_per_address(limited):
    client, m = limited
    codes = []
    for path in ("/", "/tiers", "/leaderboard", "/announcements"):
        codes += _hit(client, path, 50)
    assert codes.count(429) == 200 - 180


def test_the_sites_own_server_render_is_not_limited(limited):
    client, m = limited
    proof = {"x-bankerai-server": m.server_render_proof()}
    assert set(_hit(client, "/tiers", 150, proof)) == {200}


def test_a_wrong_or_missing_proof_is_limited(limited, monkeypatch):
    client, m = limited
    codes = _hit(client, "/tiers", 61, {"x-bankerai-server": "not-the-proof"})
    assert codes[60] == 429
    monkeypatch.delenv("ADMIN_TOKEN")
    assert m.server_render_proof() == ""


def test_preflights_are_not_counted(limited):
    client, _m = limited
    for _ in range(80):
        client.options("/tiers", headers={**ORIGIN, "Access-Control-Request-Method": "GET",
                                          "X-Forwarded-For": "197.210.1.9"})
    assert client.get("/tiers", headers={"X-Forwarded-For": "197.210.1.9"}).status_code == 200


def test_the_web_proof_matches_the_api():
    """web/lib/serverAuth.ts must derive the same value as server_render_proof."""
    from pathlib import Path
    ts = (Path(__file__).resolve().parents[1] / "web" / "lib" / "serverAuth.ts").read_text()
    assert 'createHmac("sha256", token).update("bankerai-ssr-rate-limit-v1")' in ts
    assert '"x-bankerai-server"' in ts
