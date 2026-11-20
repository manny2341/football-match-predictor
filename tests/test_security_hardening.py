"""Hardening from the 20 Nov 2026 OWASP cheat-sheet audit.

Each test pins one gap that was open in production: a public OpenAPI schema,
a CORS rule that trusted a Vercel name anyone can register, an API with no
security headers, and a rate-limit key read from the client-typed end of
X-Forwarded-For.
"""
from types import SimpleNamespace

import pytest


def _req(xff: str | None):
    headers = {} if xff is None else {"x-forwarded-for": xff}
    return SimpleNamespace(headers=headers, client=SimpleNamespace(host="100.64.0.7"))


@pytest.mark.parametrize("xff, expected", [
    # Railway today: one value, the real client.
    ("102.89.33.10", "102.89.33.10"),
    # A forged entry on the left, the proxy's on the right: the forged one is ignored.
    ("1.2.3.4, 102.89.33.10", "102.89.33.10"),
    # Infrastructure hops (carrier NAT, private, loopback) are skipped.
    ("102.89.33.10, 100.64.0.2", "102.89.33.10"),
    ("102.89.33.10, 10.0.0.5, 127.0.0.1", "102.89.33.10"),
    # Garbage is skipped rather than used as a key.
    ("not-an-ip, 102.89.33.10", "102.89.33.10"),
    ("2c0f:f5c0:440::1", "2c0f:f5c0:440::1"),
    # Nothing public: no forwarded client.
    ("10.0.0.5", None),
    ("", None),
    (None, None),
])
def test_forwarded_client_ip_reads_the_proxy_end(xff, expected):
    import api.main as m
    assert m._forwarded_client_ip(_req(xff)) == expected


def test_rate_limit_key_ignores_a_forged_first_entry():
    import api.main as m
    a = m._client_ip(_req("1.1.1.1, 102.89.33.10"))
    b = m._client_ip(_req("9.9.9.9, 102.89.33.10"))
    assert a == b == "102.89.33.10"


def test_api_docs_are_off_on_railway_unless_asked_for(monkeypatch):
    import api.main as m
    monkeypatch.delenv("RAILWAY_ENVIRONMENT", raising=False)
    monkeypatch.delenv("API_DOCS", raising=False)
    assert m._serve_api_docs() is True
    monkeypatch.setenv("RAILWAY_ENVIRONMENT", "production")
    assert m._serve_api_docs() is False
    monkeypatch.setenv("API_DOCS", "1")
    assert m._serve_api_docs() is True


@pytest.mark.parametrize("origin", [
    "https://bankerai-attacker.vercel.app",
    "https://bankerai-evil-manny2341s-projects.vercel.app",
    "https://bankerai.vercel.app",
    "https://evil.example",
])
def test_cors_refuses_origins_outside_the_list(api, origin):
    client, _m, _sign_in = api
    r = client.options("/pricing", headers={
        "Origin": origin, "Access-Control-Request-Method": "GET",
    })
    assert "access-control-allow-origin" not in r.headers
    r = client.get("/pricing", headers={"Origin": origin})
    assert "access-control-allow-origin" not in r.headers


@pytest.mark.parametrize("origin", ["https://bankerai.ng", "https://bankerai-iota.vercel.app"])
def test_cors_allows_the_site_without_credentials(api, origin):
    client, _m, _sign_in = api
    r = client.options("/pricing", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    assert r.headers.get("access-control-allow-origin") == origin
    assert "access-control-allow-credentials" not in r.headers


def test_api_responses_carry_security_headers(api):
    client, _m, _sign_in = api
    r = client.get("/pricing")
    assert r.headers["strict-transport-security"].startswith("max-age=31536000")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
