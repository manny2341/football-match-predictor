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
    # Railway rewrites the header as "client, edge-proxy": the client is first.
    ("102.89.33.10", "102.89.33.10"),
    ("102.89.33.10, 35.212.1.9", "102.89.33.10"),
    ("102.89.33.10, 35.212.77.4, 100.64.0.2", "102.89.33.10"),
    # Garbage is skipped rather than used as a key.
    ("not-an-ip, 102.89.33.10", "102.89.33.10"),
    ("2c0f:f5c0:440::1, 35.212.1.9", "2c0f:f5c0:440::1"),
    ("", None),
    (None, None),
])
def test_forwarded_client_ip_is_the_client_railway_wrote_first(xff, expected):
    import api.main as m
    assert m._forwarded_client_ip(_req(xff)) == expected


def test_rate_limit_key_does_not_follow_the_rotating_edge_address():
    # The regression in 1153706: the right-hand entry is Railway's edge, which
    # changes between requests, so one visitor got a new bucket each time.
    import api.main as m
    a = m._client_ip(_req("102.89.33.10, 35.212.1.9"))
    b = m._client_ip(_req("102.89.33.10, 35.212.77.4"))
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


@pytest.mark.parametrize("path", ["/subscribe/checkout", "/subscribe/crypto/checkout"])
def test_checkout_preflight_allows_the_idempotency_key(api, path):
    # The 20 Nov CORS tightening dropped this header and every website
    # payment failed before reaching the server for ten days.
    client, _m, _sign_in = api
    r = client.options(path, headers={
        "Origin": "https://bankerai.ng", "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type,idempotency-key",
    })
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == "https://bankerai.ng"


def test_every_header_the_browser_sends_is_allowed():
    """Scan the client code for request headers and check each is allowed."""
    import re
    from pathlib import Path
    import api.main as m
    root = Path(__file__).resolve().parents[1] / "web"
    sent: set[str] = set()
    for f in list((root / "app").rglob("*.tsx")) + list((root / "lib").rglob("*.ts")) + list((root / "components").rglob("*.tsx")):
        text = f.read_text(encoding="utf-8", errors="ignore")
        if '"use client"' not in text and "lib/" not in str(f):
            continue
        for block in re.findall(r"headers:\s*\{([^}]*)\}", text):
            sent.update(h.lower() for h in re.findall(r'"([A-Za-z][A-Za-z-]+)"\s*:', block))
    allowed = {h.lower() for h in next(
        mw for mw in m.app.user_middleware if mw.cls.__name__ == "CORSMiddleware"
    ).kwargs["allow_headers"]}
    # Server-only (Next route handlers, cron proxy) and CORS-safelisted names.
    exempt = {"x-admin-token", "accept", "accept-language", "content-language", "cache-control"}
    assert "idempotency-key" in sent
    assert sent - allowed - exempt == set()


def test_api_responses_carry_security_headers(api):
    client, _m, _sign_in = api
    r = client.get("/pricing")
    assert r.headers["strict-transport-security"].startswith("max-age=31536000")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
