"""
FastAPI backend for the Next.js web + Expo mobile clients.

All UI logic (React) hits these JSON endpoints. Deployable to Railway (free
tier fits comfortably), Render, or Fly.io. Not recommended for Vercel Python
serverless — our XGBoost + LightGBM stack blows the 50MB deployment limit.

Endpoints:
  GET  /                          → health check
  GET  /ready                     → may this deploy take visitors yet (Railway)
  GET  /leagues                    → list of leagues
  GET  /teams?league=E0            → teams cached for that league
  POST /predict                    → single-match prediction + markets
  GET  /picks?mode=…&n=…           → top-N picks across all leagues
  GET  /picks/commitment           → reproducible anonymous-slate fingerprint
  GET  /leaderboard                → hit rate per league / confidence tier
  POST /signup                     → waitlist signup (returns referral code)
  POST /feedback                   → tester feedback
  POST /event                      → analytics event

Run locally:
    uvicorn api.main:app --host 0.0.0.0 --port 8080 --reload
"""
from __future__ import annotations

import json
import json as _json
import asyncio
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import sys
import time
import threading
import uuid
from fastapi.responses import JSONResponse
from collections import Counter as _Counter
from datetime import date as _date, datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

import pandas as pd

# Make repo root importable so `club.*` and `nigeria.*` work.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field

from api.readiness import Gate
from club.display_names import display_name, display_selection
from club.leagues import LEAGUES, DEFAULT_LEAGUE
from club.predict import COMBO_MARKET_KEYS, load_artifacts, predict_match, to_odds
from club.top_picks import rank_top_picks, rank_diverse_pool
from club.multi_market_picks import rank_multi_market
from club.international import filter_automated_picks
from nigeria.config import BRAND_NAME, TIERS, ANONYMOUS_PREDICTS_PER_DAY
from nigeria.db import (
    ensure_schema, log_event, save_feedback,
    all_picks,
    get_user_by_email, update_user_tier,
    record_partner_attribution,
    update_user_preferences,
    notification_preferences,
    touch_user_activity,
    count_events_today, claim_event_quota, prediction_usage_status, claim_prediction_usage,
    payment_history_for_email,
)
from nigeria.results import latest_result_date
from nigeria.paystack import (
    initialize_transaction, verify_transaction, verify_webhook_signature,
    is_configured as paystack_configured, TIER_PLAN_CODE, TIER_PLAN_CODE_LIST,
    TIER_LABEL,
)
from nigeria.cryptapi import (
    is_configured as cryptapi_configured,
    create_payment_address as crypto_create_address,
    qr_code_url as crypto_qr_url,
    new_nonce as crypto_new_nonce,
    verify_callback_signature as crypto_verify_callback_signature,
    TIER_PRICES_USDT,
)
from nigeria.db import (
    create_crypto_payment, get_crypto_payment, fulfill_crypto_payment,
    claim_checkout_idempotency_key, complete_checkout_idempotency_key,
    release_checkout_idempotency_key,
)
from nigeria.email import (
    send_welcome as email_welcome,
    send_payment_confirmed as email_payment_confirmed,
    send_subscription_payment_failed as email_subscription_payment_failed,
)
from nigeria.h2h import team_form, head_to_head
from nigeria.calibration import calibrated as _calibrated_prob, current_table as _calibration_table
from nigeria.preferences import (
    normalize_preferences, preferences_from_user,
    widen_pick_preferences,
)
from nigeria.pick_identity import (
    kickoff_precision,
    public_fixture_id,
    public_selection_id,
    published_pick_status,
)
from nigeria.accounts import ensure_account_from_verified_identity

# The interactive docs and the OpenAPI schema listed every route, the admin
# and webhook ones included, to anyone (OWASP FastAPI cheat sheet, "hardening
# documentation in production"; audit 20 Nov 2026). Nothing reads them: the
# web and mobile clients are hand-typed. They stay on locally and in tests,
# and API_DOCS=1 brings them back on a deployment that needs them.
def _serve_api_docs() -> bool:
    return (not os.getenv("RAILWAY_ENVIRONMENT")
            or os.getenv("API_DOCS", "").strip() == "1")


_SERVE_API_DOCS = _serve_api_docs()

app = FastAPI(
    title=f"{BRAND_NAME} API",
    version="0.1.0",
    description="Backend for BankerAI web + mobile clients.",
    docs_url="/docs" if _SERVE_API_DOCS else None,
    redoc_url="/redoc" if _SERVE_API_DOCS else None,
    openapi_url="/openapi.json" if _SERVE_API_DOCS else None,
)

# ---------------------------------------------------------------------------
# Rate limiting — IP-based via SlowAPI. Applied per-endpoint via decorators.
# Prevents anyone from hammering compute-heavy endpoints (/picks/pool,
# /predict, cross-league fetches). Uses in-memory storage so limits reset
# on redeploy — fine for our scale, upgrade to Redis if we ever hit
# multi-instance Railway (currently single-instance).
# ---------------------------------------------------------------------------
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware


def _forwarded_client_ip(request: Request) -> str | None:
    """The client address as the edge proxy saw it, or None.

    Railway proxies every request, so `remote_addr` is a `100.64.0.x`
    internal address and the client lives in X-Forwarded-For.

    Railway REWRITES that header rather than appending to what the client
    sent, as "client, edge-proxy". So the LEFTMOST entry is the client and a
    forged header never survives: checked live on 20 Nov 2026, a request
    carrying `X-Forwarded-For: 203.0.113.77` was counted against the
    sender's real address.

    Do not read from the right. 1153706 did, following the generic "take the
    proxy's end" advice, and the right-hand entry here is Railway's edge
    server, which changes between requests: the same machine asking for the
    same match got two different allowance counters within seconds, so every
    anonymous allowance and rate limit was keyed on a rotating edge address.
    Reverted the same day.

    Entries that are not IP addresses are skipped rather than used as keys.
    If this service ever moves behind a proxy that appends instead of
    rewriting, this must change with it.
    """
    xff = request.headers.get("x-forwarded-for") or ""
    for raw in [p.strip() for p in xff.split(",") if p.strip()]:
        try:
            ipaddress.ip_address(raw)
            return raw
        except ValueError:
            continue
    return None


def server_render_proof() -> str:
    """What the website's own server sends as x-bankerai-server.

    Derived from ADMIN_TOKEN, which Vercel and Railway already share, so no
    new secret exists to leak or rotate; the admin token itself never travels
    with these requests. web/lib/serverAuth.ts computes the same value.
    """
    token = os.environ.get("ADMIN_TOKEN", "").strip()
    if not token:
        return ""
    return hmac.new(token.encode(), b"bankerai-ssr-rate-limit-v1", hashlib.sha256).hexdigest()


def _is_server_render(request: Request) -> bool:
    sent = request.headers.get("x-bankerai-server") or ""
    proof = server_render_proof()
    return bool(proof and sent and hmac.compare_digest(sent, proof))


def _client_ip(request: Request) -> str:
    """Rate-limit key: the client address, falling back to the socket peer.

    The website's own server renders pages from a few Vercel addresses, up
    to ~110 API calls a minute each (6 Dec 2026), so it must not share a
    per-address counter. With a valid proof it gets a key no other request
    will ever have, i.e. it is never limited.
    """
    if _is_server_render(request):
        return f"server-render:{uuid.uuid4().hex}"
    return _forwarded_client_ip(request) or get_remote_address(request)


#: Per address, every route together. On 6 Dec 2026 the busiest real visitor
#: made 28 API calls in a minute; a scraper on an Azure address (Chrome and
#: Pixel 7 user agents, the same one blocked on the website) made 334.
API_LIMIT_PER_ADDRESS = "180/minute"
#: Per address, per route, for routes without their own @limiter.limit.
#: Fourteen public routes (leagues, teams, form, head-to-head, track record,
#: announcements, pricing...) had no limit at all: default_limits needs
#: SlowAPIMiddleware, which was never added.
ROUTE_LIMIT_DEFAULT = "60/minute"

limiter = Limiter(
    key_func=_client_ip,
    default_limits=[ROUTE_LIMIT_DEFAULT],
    application_limits=[API_LIMIT_PER_ADDRESS],
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
# Added before CORSMiddleware, so CORS stays outermost: preflights are
# answered without counting, and a 429 still carries CORS headers.
app.add_middleware(SlowAPIMiddleware)

# CORS — exact origins only (OWASP CORS and FastAPI cheat sheets; audit
# 20 Nov 2026).
#
# The old regex `bankerai(-[a-z0-9]+)?(-manny2341s-projects)?\.vercel\.app`
# also matched `bankerai-<anything>.vercel.app`, a name anyone can register
# on Vercel, and answered it with Allow-Credentials: true. Production deploys
# from the CLI, preview URLs are not used, so there is no regex at all now:
# the list below plus Railway's ALLOWED_ORIGINS variable is the whole set.
#
# Credentials are off: the web client authenticates with a Bearer header and
# never sends cookies here (no fetch uses credentials: "include"), so
# allowing them only widened what a trusted-looking origin could do. Methods
# and headers are the ones the clients actually send.
ALLOWED_ORIGINS = [
    o.strip() for o in os.environ.get(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://localhost:19006,https://bankerai.ng,https://www.bankerai.ng",
    ).split(",") if o.strip()
]
# The project's own fixed Vercel aliases, which only this Vercel team can hold.
for _alias in ("https://bankerai-iota.vercel.app", "https://bankerai-manny2341s-projects.vercel.app"):
    if _alias not in ALLOWED_ORIGINS:
        ALLOWED_ORIGINS.append(_alias)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    # Every header a browser client sends. Idempotency-Key rides on both
    # checkout starts (/subscribe/checkout, /subscribe/crypto/checkout); left
    # off this list on 20 Nov 2026, the browser's preflight got a 400 and
    # every website payment failed with "Failed to fetch" until 30 Nov.
    # tests/test_security_hardening.py checks this list against the web code.
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
)


# Security headers on every API response (OWASP HTTP Headers and HSTS cheat
# sheets). The website already sent these from next.config.js; the API sent
# none. It serves JSON only, so the CSP forbids everything and framing is
# denied outright.
_SECURITY_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
}


@app.middleware("http")
async def _add_security_headers(request: Request, call_next):
    response = await call_next(request)
    is_html = response.headers.get("content-type", "").startswith("text/html")
    for name, value in _SECURITY_HEADERS.items():
        # The API returns no HTML today; the local Swagger page is the one
        # exception and needs its scripts, so the CSP stays off HTML.
        if name == "Content-Security-Policy" and is_html:
            continue
        response.headers.setdefault(name, value)
    return response


# Admin audit log (docs/security/05-launch-checklist.md A-7, 24 Nov 2026).
#
# Every /admin/ request is recorded, refused ones too: one shared ADMIN_TOKEN
# runs plan changes, trials and campaign sends, and nothing said which
# happened when, or that someone was guessing the token. A pure ASGI wrapper,
# not @app.middleware: it has to see the request body that the endpoint reads
# (to name whose plan changed) without consuming it. Recording is best-effort
# and can never fail or slow the admin request itself.
_AUDIT_MAX_BODY = 4096
_AUDIT_REDACT = ("token", "secret", "password", "key", "authorization")


def _audit_detail(raw: bytes) -> tuple[str | None, str | None]:
    """(target email, redacted JSON detail) from a request body."""
    if not raw:
        return None, None
    try:
        data = json.loads(raw[:_AUDIT_MAX_BODY])
    except Exception:
        return None, f"<{len(raw)} bytes, not JSON>"
    if not isinstance(data, dict):
        return None, None
    clean = {}
    for k, v in list(data.items())[:30]:
        if any(word in str(k).lower() for word in _AUDIT_REDACT):
            clean[k] = "<redacted>"
        elif isinstance(v, (str, int, float, bool)) or v is None:
            clean[k] = v if not isinstance(v, str) else v[:200]
        else:
            clean[k] = f"<{type(v).__name__}>"
    email = data.get("email") if isinstance(data.get("email"), str) else None
    return email, json.dumps(clean)[:2000]


class _AdminAuditMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http" or not str(scope.get("path", "")).startswith("/admin/"):
            await self.app(scope, receive, send)
            return
        body = bytearray()
        status_holder: dict = {}

        async def receive_wrapper():
            message = await receive()
            if message.get("type") == "http.request" and len(body) < _AUDIT_MAX_BODY:
                body.extend(message.get("body", b"")[: _AUDIT_MAX_BODY - len(body)])
            return message

        async def send_wrapper(message):
            if message.get("type") == "http.response.start":
                status_holder["status"] = message.get("status")
            await send(message)

        try:
            await self.app(scope, receive_wrapper, send_wrapper)
        finally:
            try:
                request = Request(scope)
                target, detail = _audit_detail(bytes(body))
                if detail is None and request.query_params:
                    # set_tier, grant_trial and friends take their arguments
                    # on the query string, so that is what names the change.
                    target, detail = _audit_detail(json.dumps(dict(request.query_params)).encode())
                target = target or request.query_params.get("email")
                ip = _forwarded_client_ip(request) or (scope.get("client") or ("unknown",))[0]
                salt = os.getenv("GUIDE_IP_SALT") or os.getenv("CRON_SECRET") or "bankerai-local-only"
                from nigeria.db import record_admin_action
                await asyncio.to_thread(
                    record_admin_action,
                    method=scope.get("method", ""),
                    path=scope.get("path", ""),
                    status=status_holder.get("status"),
                    target_email=target,
                    detail=detail,
                    client_hash=hashlib.sha256(f"{salt}:{ip}".encode()).hexdigest()[:16],
                    user_agent=request.headers.get("user-agent"),
                )
            except Exception as exc:  # never let the audit break an admin call
                print(f"admin audit write failed: {type(exc).__name__}", file=sys.stderr)


app.add_middleware(_AdminAuditMiddleware)


#: Holds a new deploy back from visitors until it has loaded (api/readiness.py).
_GATE = Gate.from_env(os.environ)

#: Guards against two warms running at once (startup racing a refresh).
_WARMING = threading.Event()


def warm_pick_caches(reason: str, refresh_fixtures: bool = False) -> None:
    """Build the accumulator's pick pool off the request path.

    /picks/pool is served from an in-process TTL cache that already does
    stale-while-revalidate, so an EXPIRED cache never blocks anyone. An EMPTY
    one does: rank_diverse_pool runs ~12 leagues x ~50 predictions inline and
    measured 41s cold against 1.1s warm.

    Only two things empty it, and both used to hand that 41s to whichever
    visitor happened to arrive next:

      * a fresh process — every deploy and restart starts with nothing cached
      * /admin/refresh — the daily cron calls invalidate_picks_cache()

    So the pool is built here instead, in a daemon thread, which keeps startup
    non-blocking: after a crash this server must answer while it loads. A new
    deploy is held back from visitors until this finishes (_GATE). Failure is
    logged and left alone: a warm that raises must never be worse than no warm
    at all, and thanks to _force_rebuild the previous pool stays served
    throughout.

    /picks needs no equivalent — it serves committed rows from Postgres and
    measured 0.305s.

    `refresh_fixtures` re-pulls the schedule before ranking, and startup is the
    one caller that needs it. fixtures.csv lives in the container filesystem,
    so a deploy resets every league's schedule to whatever was committed to
    git — and the only thing that rewrote it was the 03:00 cron. Any deploy
    between two crons therefore rolled the schedule back to a snapshot that
    could be weeks old, and those snapshots carry PROVISIONAL kickoff times:
    football-data publishes an 18:00 placeholder for fixtures the league has
    not slotted yet, then corrects it. Measured on production: 22 matches
    across 5 leagues had already been played while the reverted file still
    advertised them as upcoming — Real Madrid v Vallecano kicked off 12 Sep
    19:00 and was being offered as a 13 Sep 18:00 accumulator leg.

    _drop_kicked_off cannot defend against this: it compares against the very
    timestamp that is wrong. The schedule has to be re-pulled, so it is pulled
    here, inside the same daemon thread, where it stays off the request
    path.
    """
    if _WARMING.is_set():
        return

    def _run() -> None:
        _WARMING.set()
        try:
            if refresh_fixtures:
                # Before ranking, not after: a pool built from reverted
                # fixtures would be cached and served for the next 30 minutes.
                try:
                    from club.fetch_fixtures import fetch_all_fixtures
                    started_fx = time.time()
                    fetch_all_fixtures()
                    print(f"[warm] fixtures re-pulled in {time.time() - started_fx:.1f}s")
                    refresh_leagues_cache()     # has_fixtures follows the re-pull
                except Exception as e:              # noqa: BLE001 - never fatal
                    # Stale beats absent, exactly as elsewhere: the committed
                    # snapshot still lets the product work, and the 03:00 cron
                    # gets another attempt.
                    print(f"! [warm] fixture re-pull failed: {e} — using committed snapshot")
            started = time.time()
            rows = rank_diverse_pool(mode="upcoming")
            print(f"[warm] pool ready in {time.time() - started:.1f}s "
                  f"({len(rows)} picks, trigger={reason})")
            queue_chances()

            # Then bring the data the pool was built from up to date.
            #
            # A deploy resets the container to whatever is committed, and the
            # committed feature table had not moved since 20 September — so
            # every one of October's 46 deploys put production back on
            # five-week-old form until the next 03:00 refresh, and the Top 5
            # report could never find a match in its 30-day window. The pool
            # above is built first, from the committed snapshot, so a server
            # restarted by a crash has picks to serve soon; this then replaces it with
            # one built on current results. Startup only — /admin/refresh runs
            # refresh_match_data() itself before it gets here.
            if refresh_fixtures:
                try:
                    from nigeria.refresh import refresh_match_data
                    from club.top_picks import invalidate_picks_cache
                    from nigeria.h2h import invalidate_h2h_cache
                    started_md = time.time()
                    summary = refresh_match_data()
                    invalidate_picks_cache()
                    invalidate_h2h_cache()
                    rows = rank_diverse_pool(mode="upcoming")
                    print(f"[warm] match data refreshed in "
                          f"{time.time() - started_md:.1f}s {summary}; pool "
                          f"rebuilt on current data ({len(rows)} picks)")
                    queue_chances()     # and the public chances with it
                except Exception as e:              # noqa: BLE001 - never fatal
                    print(f"! [warm] match data refresh failed: {e} — "
                          f"serving the committed snapshot")

        except Exception as e:                      # noqa: BLE001 - never fatal
            print(f"! [warm] pool build failed (trigger={reason}): {e}")
        finally:
            if refresh_fixtures:
                # Every exit, including a pool build that raised before the
                # re-download: misses are definite answers again from here.
                from nigeria.played_fixtures import mark_results_current
                mark_results_current()
                # The chances priced from that data come last: they keep this
                # server busy for another minute or two.
                while _CHANCES_WORKING and not _GATE.ready:
                    time.sleep(0.25)
                _GATE.open("data loaded")
            _WARMING.clear()

    threading.Thread(target=_run, daemon=True, name="warm-pool").start()


@app.on_event("startup")
def _startup() -> None:
    _GATE.start()
    ensure_schema()
    # Played-match pages need recent international results, which take ~4s
    # to download. Fetch them now in the background, not on a page view.
    try:
        from nigeria.played_fixtures import warm_internationals
        warm_internationals()
    except Exception as exc:
        print(f"! [startup] played-fixture warm failed: {type(exc).__name__}")
    # Say out loud whether tokens can be verified at all.
    #
    # SUPABASE_URL and SUPABASE_ANON_KEY used to have hardcoded fallbacks.
    # Removing them was right — but they were never added to the deployment,
    # and caller_identity() answers a missing config by returning None, which
    # is indistinguishable from "this token is invalid". Every signed-in user
    # silently became anonymous: /me answered 401, the account page showed
    # "Your sign-in has expired", and the picks page could not confirm a
    # paying member's plan. Nothing errored anywhere.
    #
    # A misconfiguration that logs out every customer must not be silent.
    if SUPABASE_URL and SUPABASE_ANON_KEY:
        print(f"[auth] token verification enabled ({SUPABASE_URL})")
    else:
        missing = ", ".join(n for n, v in (
            ("SUPABASE_URL", SUPABASE_URL),
            ("SUPABASE_ANON_KEY", SUPABASE_ANON_KEY)) if not v)
        print(f"!! [auth] {missing} not set — NO token can be verified. "
              f"Every signed-in user will be treated as anonymous: /me will "
              f"401 and the app will report expired sign-ins.")
    # refresh_fixtures=True only here. /admin/refresh reaches this via
    # refresh.py, which has already called fetch_all_fixtures() itself.
    # /leagues from the committed snapshot straight away; the warm thread
    # rebuilds it again once it has re-pulled the schedule.
    _rebuild_leagues_in_background()
    # Until the warm thread has re-downloaded results over the committed
    # snapshot, a played match it lacks is "not known yet", not "no such match"
    # (nigeria/played_fixtures.py). Set before the thread starts, so no request
    # can arrive in between.
    from nigeria.played_fixtures import mark_results_refreshing
    mark_results_refreshing()
    warm_pick_caches("startup", refresh_fixtures=True)


# ---------------------------------------------------------------------------
# Health / meta
# ---------------------------------------------------------------------------
@app.get("/")
def root() -> dict:
    return {"ok": True, "brand": BRAND_NAME, "leagues": len(LEAGUES),
            "deployment": _GATE.tag}


@app.get("/ready", include_in_schema=False)
@limiter.exempt
async def ready() -> JSONResponse:
    """Railway's healthcheck: 503 while a new deploy is still loading.

    `async` so it is answered even when every worker thread is busy. Railway
    restarts a live server that keeps failing this."""
    return JSONResponse({"ready": _GATE.ready}, status_code=200 if _GATE.ready else 503)


# Internationals are fetched once and shared by /leagues and /fixtures.
#
# fetch_international_fixtures() makes one request per competition, and /leagues
# is hit on nearly every page load — without this, listing the competitions
# would fire dozens of upstream requests per visitor. The window is deliberately
# wide: international football runs in bursts a month or more apart, so a
# competition between windows must read "no fixtures", not disappear.
_INTL_FIXTURE_TTL_SEC = 15 * 60
_INTL_FIXTURE_HORIZON_DAYS = 90
_INTL_FIXTURES_CACHE: tuple[float, dict[str, list[dict]]] | None = None
#: When the last fetch failed, and how long to answer from that failure
#: before asking again. A failed sweep is not quick: on 18 Dec 2026, with the
#: feed of the time refusing the API, one /fixtures?league=ASIAN_CUP call took 127 s
#: to fail, and every call repeated the whole sweep because only successes
#: were remembered. The website asks for all 13 national-team competitions
#: on each fixture-index build, so each build pinned workers for minutes.
_INTL_FIXTURES_FAILED_AT: float | None = None
_INTL_RETRY_AFTER_SEC = 10 * 60
#: One sweep at a time: a caller that finds one running answers from what is
#: already known instead of starting a second.
_INTL_FETCH_LOCK = threading.Lock()


def _international_fixtures_by_code(force: bool = False) -> dict[str, list[dict]] | None:
    """Publishable international fixtures, grouped by competition code, or
    None when the feed failed and there is no earlier answer to fall back on.

    Never raises, so a dead upstream cannot take /leagues down. But it does
    not answer {} either: that read as "no international football scheduled",
    so /leagues marked every competition has_fixtures=false, the website left
    them out of its fixture index, and every international match page
    answered 404 until the feed came back. Google re-crawled
    /predictions/uzbekistan-vs-jordan (AFC Asian Cup, 8 Jan) during one such
    gap on 15 Dec 2026 and failed the whole 404 validation on it.
    """
    global _INTL_FIXTURES_CACHE, _INTL_FIXTURES_FAILED_AT
    now = time.time()
    last_good = _INTL_FIXTURES_CACHE[1] if _INTL_FIXTURES_CACHE else None
    if (not force and _INTL_FIXTURES_CACHE
            and now - _INTL_FIXTURES_CACHE[0] < _INTL_FIXTURE_TTL_SEC):
        return last_good
    if (not force and _INTL_FIXTURES_FAILED_AT is not None
            and now - _INTL_FIXTURES_FAILED_AT < _INTL_RETRY_AFTER_SEC):
        return last_good
    if not _INTL_FETCH_LOCK.acquire(blocking=False):
        return last_good
    try:
        grouped: dict[str, list[dict]] = {}
        try:
            from club.international import fetch_international_fixtures
            for f in fetch_international_fixtures(
                    days_ahead=_INTL_FIXTURE_HORIZON_DAYS, publishable_only=True):
                grouped.setdefault(f["code"], []).append(f)
        except Exception as e:                      # noqa: BLE001 - never fatal
            print(f"! [international] fixture fetch failed: {e}")
            _INTL_FIXTURES_FAILED_AT = time.time()
            return last_good
        _INTL_FIXTURES_FAILED_AT = None
        _INTL_FIXTURES_CACHE = (now, grouped)
        return grouped
    finally:
        _INTL_FETCH_LOCK.release()


#: /leagues answer, served stale-while-revalidate. Computing it reads 35
#: fixture CSVs with pandas plus the European and international feeds: 1-2s
#: alone and 5.3-5.7s with a handful of concurrent requests (measured
#: 6 Nov 2026), which left the Predict page's competition rail on its
#: loading skeleton. Schedules change at the nightly refresh, so a cached
#: answer is right; an expired one is still served while a background
#: thread rebuilds it, and only an empty cache makes a caller wait.
_LEAGUES_TTL_SECONDS = 10 * 60
_LEAGUES_CACHE: tuple[float, list[dict]] | None = None
_LEAGUES_LOCK = threading.Lock()
_LEAGUES_REBUILDING = threading.Event()


def _rebuild_leagues_cache() -> list[dict]:
    global _LEAGUES_CACHE
    rows = _compute_leagues()
    _LEAGUES_CACHE = (time.time(), rows)
    return rows


def refresh_leagues_cache() -> None:
    """Rebuild now (after fixtures change). Never raises: the previous
    answer stays served if the rebuild fails."""
    try:
        with _LEAGUES_LOCK:
            _rebuild_leagues_cache()
    except Exception as e:  # noqa: BLE001 - a failed rebuild keeps the old answer
        print(f"! [leagues] cache rebuild failed: {e}")


def _rebuild_leagues_in_background() -> None:
    if _LEAGUES_REBUILDING.is_set():
        return
    _LEAGUES_REBUILDING.set()

    def _run() -> None:
        try:
            refresh_leagues_cache()
        finally:
            _LEAGUES_REBUILDING.clear()

    threading.Thread(target=_run, daemon=True, name="leagues-cache").start()


@app.get("/leagues")
def leagues() -> list[dict]:
    """Every league with has_fixtures, from the stale-while-revalidate cache."""
    hit = _LEAGUES_CACHE
    if hit is not None:
        if time.time() - hit[0] >= _LEAGUES_TTL_SECONDS:
            _rebuild_leagues_in_background()
        return hit[1]
    with _LEAGUES_LOCK:
        # A second caller waiting on the lock finds the answer already built.
        if _LEAGUES_CACHE is not None:
            return _LEAGUES_CACHE[1]
        return _rebuild_leagues_cache()


def _compute_leagues() -> list[dict]:
    """Every league, each flagged with whether it currently has a schedule.

    `has_fixtures` is computed live from fixtures.csv rather than a hardcoded
    exclusion list, because the reason a league has no schedule is temporary
    and varies: a winter-break league has no events listed yet,
    football-data's Scottish lower-tier files appear a week before kickoff.
    A static list would hide those leagues permanently and need a code change
    to bring each one back; this restores them the moment a feed lands.

    Note this says nothing about whether the MODEL works — all of these are
    trained and can price a match. It only reports whether we know what
    they're playing next.
    """
    from pathlib import Path
    from club.leagues import league_data_dir

    club_root = Path(__file__).resolve().parents[1] / "club"
    now = pd.Timestamp.utcnow()

    def _has_upcoming(code: str) -> bool:
        path = league_data_dir(code, club_root) / "fixtures.csv"
        if not path.exists():
            return False
        try:
            df = pd.read_csv(path, usecols=["Date"])
        except Exception:
            return False
        if df.empty:
            return False
        d = pd.to_datetime(df["Date"], errors="coerce", utc=True)
        return bool((d >= now.normalize()).any())

    out = [
        {"code": code, "name": info["name"],
         "country": info["country"], "flag": info["flag"],
         "has_fixtures": _has_upcoming(code), "elo_only": False}
        for code, info in LEAGUES.items()
    ]

    # European competitions, listed last and marked.
    #
    # They are not in LEAGUES because they have no per-league model — the
    # teams come from twenty-odd domestic leagues, so there is nothing to
    # train a Champions League model on. They are still predictable, via
    # league-calibrated Elo, and elo_only lets the UI say which markets it can
    # and cannot offer instead of showing empty Over/Under cards.
    #
    # has_fixtures is live: European football runs in bursts, and a
    # competition between matchdays should read "no fixtures", not vanish.
    from club.cross_league import UEFA_COMPS, fetch_uefa_qualifier_fixtures
    for code, comp in UEFA_COMPS.items():
        try:
            # Same 90-day horizon as /fixtures and /teams. European football
            # runs in bursts, and at 14 days a competition mid-league-phase
            # reported has_fixtures=False between matchdays — which sorts its
            # chip to the end of the row and greys it out as "no fixtures"
            # while sixty matches sat in the feed.
            has = bool(fetch_uefa_qualifier_fixtures(code, days_ahead=UEFA_FIXTURE_HORIZON_DAYS))
        except Exception:
            # Unknown, not "none": false made the website drop the competition
            # from its fixture index and 404 its match pages while the feed
            # was down. None keeps it in, and /fixtures then answers 502.
            has = None
        out.append({"code": code, "name": comp["name"], "country": "Europe",
                    "flag": comp["flag"], "has_fixtures": has, "elo_only": True})

    # International competitions, listed last.
    #
    # These were priced, ranked and published in the picks pool but were not
    # in this list at all, so there was no way to BROWSE to them: a user only
    # ever saw an international if one happened to rank into the top picks.
    # Same shape as the European block — no per-competition model, so
    # elo_only, and the friendly rule is enforced upstream by
    # publishable_only, which is why FRIENDLY never appears here.
    from club.international import INTL_COMPS, PUBLISHABLE
    grouped = _international_fixtures_by_code()
    for code in INTL_COMPS:
        if code not in PUBLISHABLE:
            continue
        comp = INTL_COMPS[code]
        out.append({"code": code, "name": comp["name"],
                    "country": "International", "flag": comp["flag"],
                    # None while the feed is down: unknown, not "no fixtures".
                    "has_fixtures": None if grouped is None else bool(grouped.get(code)),
                    "elo_only": True})
    return out


@app.get("/standings/{league}")
def league_standings(league: str) -> dict:
    """A reconstructed current table for one supported domestic league."""
    code = league.strip().upper()
    if code not in LEAGUES:
        raise HTTPException(status_code=404, detail="League table is not available.")
    from club.standings import build_standings
    from nigeria.h2h import recent_live_results
    try:
        # football-data.co.uk publishes days late; the daily scores fill the gap.
        result = build_standings(code, live_results=recent_live_results)
    except (FileNotFoundError, ValueError):
        raise HTTPException(
            status_code=404,
            detail="No completed current-season matches are available for this league.",
        )
    info = LEAGUES[code]
    return {**result, "name": info["name"], "country": info["country"], "flag": info["flag"]}


@app.get("/teams/domestic-tables")
def domestic_tables(home: str, away: str) -> dict:
    """Where each side of a European tie stands in its own league.

    A side is null when no current table holds it. The two leagues differ in
    strength, so this is context for a reader and not a ranking.
    """
    from functools import partial
    from club import cross_league, standings
    from nigeria.h2h import recent_live_results

    build = partial(standings.build_standings, live_results=recent_live_results)

    def side(team: str) -> dict | None:
        name = cross_league.resolve_team_name(team.strip()[:100])
        rated_in = cross_league._load_league_registry().get(name) or {}
        found = standings.domestic_position(
            name, [lg for lg in rated_in if lg in LEAGUES], build=build)
        if found is None:
            return None
        info = LEAGUES[found["league"]]
        return {**found, "name": info["name"], "country": info["country"], "flag": info["flag"]}

    return {"home": side(home), "away": side(away)}


@app.get("/fixtures")
@limiter.limit("120/minute")
def fixtures(request: Request, league: str, team: str | None = None,
             days: int = 30, limit: int = 60) -> dict:
    """Upcoming fixtures for a league, optionally filtered to one team.

    Added for the fixture-selection flow. Nothing exposed a real fixture list
    before: /picks returns the model's tier-limited SELECTIONS, not the
    schedule, so a user could only ever predict on pairings the ranker had
    already chosen — or on arbitrary team-vs-team combinations that may not be
    scheduled at all.

    `updated` is the fixtures.csv modification time, i.e. the actual last sync
    with the upstream feed. It is deliberately not "now" and not a build
    constant: a freshness label that always reads "just now" is worse than
    none, because it tells the user data is current when it may be days old.

    Reads a file the ingest pipeline already writes. No prediction logic here.
    """
    from pathlib import Path
    from datetime import datetime, timezone
    from club.leagues import league_data_dir

    code = league.strip().upper()

    # European competitions have no fixtures.csv — their schedule is not a
    # football-data download but a live feed, and the file this endpoint
    # reads simply does not exist for them. Without this branch the predictor
    # offered "UEFA Champions League" in the league list and then reported
    # "no scheduled fixtures in the next 90 days", which reads as a statement
    # about football rather than a missing wire.
    from club.cross_league import UEFA_COMPS
    if code in UEFA_COMPS:
        from club.cross_league import fetch_uefa_qualifier_fixtures
        from datetime import datetime as _dt, timezone as _tz
        try:
            fx = fetch_uefa_qualifier_fixtures(code, days_ahead=days)
        except Exception as e:
            print(f"! [fixtures] upstream feed failed: {type(e).__name__}")
            raise HTTPException(502, detail="could not reach the fixture feed")
        if team:
            fx = [f for f in fx if team in (f["home"], f["away"])]
        fx = sorted(fx, key=lambda f: f["date"])[:limit]
        return {
            "league": code,
            "updated": _dt.now(_tz.utc).isoformat(timespec="seconds"),
            "count": len(fx),
            "fixtures": [{
                "date": f["date"].isoformat(),
                "home": f["home"], "away": f["away"],
                "neutral_site": bool(f.get("neutral_site")),
                # fetch_uefa_qualifier_fixtures already drops anything we
                # cannot price, so everything returned here is predictable.
                "predictable": True,
                "unpriced_teams": [], "provisional_teams": [],
                # The feed's own names, for display — the values above are the
                # canonical registry names the model and grader use.
                "home_display": f.get("home_display", f["home"]),
                "away_display": f.get("away_display", f["away"]),
            } for f in fx],
        }

    # International competitions. Listed by /leagues, so they must open.
    #
    # There is no fixtures.csv for these — they are fetched live, like the
    # European competitions above — so falling through to the file read would
    # 404 a competition the league list had just advertised.
    from club.international import INTL_COMPS, PUBLISHABLE
    if code in INTL_COMPS:
        from datetime import datetime as _dt, timezone as _tz
        if code not in PUBLISHABLE:
            # Friendlies inform the ratings but are never published, and that
            # must not read as "no matches on" — it is a deliberate omission.
            raise HTTPException(
                404, detail=f"{code} is not published")
        grouped = _international_fixtures_by_code()
        if grouped is None:
            # The feed is down and there is no earlier answer. Saying "no
            # fixtures" here would make the website 404 every match page in
            # the competition, so say the feed is unavailable instead.
            raise HTTPException(503, detail="could not reach the fixture feed")
        fx = list(grouped.get(code, []))
        if team:
            fx = [f for f in fx if team in (f["home"], f["away"])]
        horizon = _dt.now(_tz.utc) + timedelta(days=max(1, min(days, 120)))
        fx = [f for f in fx if f["date"] <= horizon]
        fx = sorted(fx, key=lambda f: f["date"])[:limit]
        return {
            "league": code,
            "updated": _dt.now(_tz.utc).isoformat(timespec="seconds"),
            "count": len(fx),
            "fixtures": [{
                # A bare date when the kick-off time is not announced: the
                # website then says "time TBC" instead of a made-up 1am.
                "date": (f["date"].date() if f.get("date_only") else f["date"]).isoformat(),
                "home": f["home"], "away": f["away"],
                "neutral_site": bool(f.get("neutral_site")),
                # fetch_international_fixtures only returns ties both sides of
                # which are priceable, so everything here is predictable.
                "predictable": True,
                "unpriced_teams": [], "provisional_teams": [],
                "home_display": f.get("home_display", f["home"]),
                "away_display": f.get("away_display", f["away"]),
            } for f in fx],
        }

    if code not in LEAGUES:
        raise HTTPException(404, detail=f"unknown league {code}")

    club_root = Path(__file__).resolve().parents[1] / "club"
    path = league_data_dir(code, club_root) / "fixtures.csv"
    if not path.exists():
        # Distinct from "in season, nothing scheduled soon". The UI must not
        # tell a user a league is between seasons when we simply have no feed
        # for it — that reads as a football fact rather than our gap.
        return {"league": code, "updated": None, "count": 0, "fixtures": [],
                "reason": "no_feed"}

    updated = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat(timespec="seconds")
    try:
        df = pd.read_csv(path)
    except Exception as e:
        print(f"! [fixtures] local feed read failed: {type(e).__name__}")
        raise HTTPException(500, detail="could not read fixtures")
    if df.empty or "Date" not in df.columns:
        return {"league": code, "updated": updated, "count": 0, "fixtures": []}

    df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True)
    now = pd.Timestamp.utcnow()
    horizon = now + pd.Timedelta(days=max(1, min(days, 120)))
    df = df[df["Date"].notna() & (df["Date"] >= now.normalize()) & (df["Date"] <= horizon)]
    # Already-played rows carry a score; the fixture list must exclude them.
    if "FTHG" in df.columns:
        df = df[df["FTHG"].isna()]
    if team:
        t = team.strip().lower()
        df = df[(df["HomeTeam"].astype(str).str.lower() == t)
                | (df["AwayTeam"].astype(str).str.lower() == t)]
    df = df.sort_values("Date").head(max(1, min(limit, 200)))

    def _odds(row, k):
        v = row.get(k)
        try:
            f = float(v)
            return f if f > 0 else None
        except (TypeError, ValueError):
            return None

    out = []
    for _, r in df.iterrows():
        # Absent column = older feed written before the flag existed; treat as
        # predictable so a stale file doesn't grey out a whole league.
        pred = r.get("Predictable", True)
        unpriced = r.get("UnpricedTeams")
        prov = r.get("Provisional")
        prov_list = ([t for t in str(prov).split("; ") if t]
                     if prov is not None and pd.notna(prov) else [])
        out.append({
            "date": r["Date"].isoformat(),
            "home": r["HomeTeam"],
            "away": r["AwayTeam"],
            # The names people search for ("Manchester City", not "Man City"),
            # for the public fixture pages. Display only: home/away above stay
            # the feed names every model and grade is keyed on.
            "home_display": display_name(str(r["HomeTeam"])),
            "away_display": display_name(str(r["AwayTeam"])),
            # False means the fixture is real but at least one side has no
            # history in this league's model (usually just promoted), so we
            # can show the match and must not price it.
            "predictable": bool(pred) if pd.notna(pred) else True,
            # The specific club(s) with no history in this competition, so the
            # UI can name them rather than assert a reason it hasn't checked.
            "unpriced_teams": (
                [t for t in str(unpriced).split("; ") if t]
                if unpriced is not None and pd.notna(unpriced) else []
            ),
            # Club(s) priceable only from a lower division. The fixture can be
            # predicted on request but the result is an estimate, and it never
            # enters the automated picks.
            "provisional_teams": prov_list,
            # Present only where the feed carries them (European bundle).
            # Absent is absent — no placeholder.
            "book_home": _odds(r, "B365H"),
            "book_draw": _odds(r, "B365D"),
            "book_away": _odds(r, "B365A"),
        })
    info = LEAGUES[code]
    return {
        "league": code, "league_name": info["name"], "flag": info["flag"],
        "updated": updated, "count": len(out), "fixtures": out,
    }


# ---------------------------------------------------------------------------
# Home/draw/away chances for the public fixture pages.
#
# The ~1,000 /predictions/<home>-vs-<away> pages were titled "X vs Y
# Prediction" and showed no prediction, only form and head-to-head. The owner
# approved (9 Nov 2026) showing the model's 1X2 chances there: the same three
# numbers a free account sees in the Match Predictor. Every other market and
# every published pick stays behind the account and the tiers.
#
# Scheduled, predictable domestic fixtures only. An arbitrary pairing is not
# priced here: that would be an unmetered Match Predictor. No usage is counted
# and nothing is written to picks_history: these are model estimates on a
# preview page, not published selections.
# ---------------------------------------------------------------------------
_CHANCES_TTL_SECONDS = 60 * 60
#: None in place of the chances: the model cannot price one of the teams.
_CHANCES_CACHE: dict[tuple[str, str, str], tuple[float, dict | None]] = {}
_CHANCES_LOCK = threading.Lock()


def _scheduled_fixture_row(code: str, home: str, away: str) -> dict | None:
    """The upcoming, unplayed fixtures.csv row for this pairing, or None."""
    from pathlib import Path
    from club.leagues import league_data_dir

    path = league_data_dir(code, Path(__file__).resolve().parents[1] / "club") / "fixtures.csv"
    if not path.exists():
        return None
    df = pd.read_csv(path)
    if df.empty or not {"Date", "HomeTeam", "AwayTeam"} <= set(df.columns):
        return None
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True)
    df = df[(df["HomeTeam"] == home) & (df["AwayTeam"] == away)
            & df["Date"].notna() & (df["Date"] >= pd.Timestamp.utcnow().normalize())]
    if "FTHG" in df.columns:
        df = df[df["FTHG"].isna()]
    if df.empty:
        return None
    return df.sort_values("Date").iloc[0].to_dict()


def _scheduled_fixture_rows(code: str, days: int) -> list[dict]:
    """Upcoming, unplayed fixtures.csv rows kicking off within `days`."""
    from pathlib import Path
    from club.leagues import league_data_dir

    path = league_data_dir(code, Path(__file__).resolve().parents[1] / "club") / "fixtures.csv"
    if not path.exists():
        return []
    df = pd.read_csv(path)
    if df.empty or not {"Date", "HomeTeam", "AwayTeam"} <= set(df.columns):
        return []
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True)
    today = pd.Timestamp.utcnow().normalize()
    df = df[df["Date"].notna() & (df["Date"] >= today)
            & (df["Date"] < today + pd.Timedelta(days=days + 1))]
    if "FTHG" in df.columns:
        df = df[df["FTHG"].isna()]
    return df.sort_values("Date").to_dict("records")


@app.get("/banker-of-the-day")
@limiter.limit("120/minute")
def banker_of_the_day(request: Request) -> dict:
    """Today's Banker of the Day and the graded history of past ones.

    Chosen from the public slate (what an anonymous reader already sees), by
    the fixed rule in nigeria/banker.py, and recorded on first request so it
    can be graded later. Every figure comes from picks_history.
    """
    from club.display_names import display_name
    from nigeria.banker import history, lagos_day, record_today
    public_limit = TIER_PICK_LIMIT["waitlist"]
    try:
        slate = _one_per_fixture(_upcoming_slate_rows(minimum_n=public_limit))[:public_limit]
        record_today(slate)
    except Exception as e:
        # A failed choice must not hide the recorded history.
        print(f"! [banker] choosing today's banker failed: {type(e).__name__}")
    rows = history()
    today = lagos_day().isoformat()
    def shape(r: dict) -> dict:
        meta = LEAGUES.get(r["league"], {})
        return {
            "day": r["day"], "match_date": r["match_date"], "league": r["league"],
            "league_name": meta.get("name", r["league"]), "flag": meta.get("flag", ""),
            "home": r["home"], "away": r["away"],
            "home_display": display_name(r["home"]), "away_display": display_name(r["away"]),
            "selection": r.get("selection") or r.get("pick_label"), "market": r.get("market"),
            "pick_prob": r.get("pick_prob"), "fair_odds": r.get("fair_odds"),
            "score": (f"{int(r['actual_h'])}–{int(r['actual_a'])}"
                      if r.get("actual_h") is not None and r.get("actual_a") is not None else None),
            "result": r["result"],
        }
    shaped = [shape(r) for r in rows]
    current = next((r for r in shaped if r["day"] == today), None)
    return {"today": today, "banker": current,
            "history": [r for r in shaped if r["day"] != today]}


def _open_match() -> dict | None:
    """Today's open match (nigeria/open_match.py): one domestic fixture from
    the public slate whose full market grid any visitor may see."""
    from nigeria import open_match
    public_limit = TIER_PICK_LIMIT["waitlist"]
    return open_match.current(
        lambda: _one_per_fixture(_upcoming_slate_rows(minimum_n=public_limit))[:public_limit],
        lambda code: code in LEAGUES,
    )


def _is_open_match(league: str, home: str, away: str) -> bool:
    om = _open_match()
    return bool(om) and (_fixture_usage_key(str(om["league"]), str(om["home"]), str(om["away"]))
                         == _fixture_usage_key(league, home, away))


def _first_look(identity: str, fixture_key: str) -> bool:
    """Whether this caller sees every market on this fixture as their first
    look (nigeria/db.py claim_first_look). A failure to read or write the
    claim means no first look, never an error on the predictor."""
    from nigeria.db import claim_first_look
    try:
        return claim_first_look(identity=identity, fixture_key=fixture_key)
    except Exception as e:
        print(f"! [predict] first look failed: {type(e).__name__}")
        return False


@app.get("/predict/open-match")
@limiter.limit("120/minute")
def predict_open_match(request: Request) -> dict:
    """Which match free readers can open with every market showing today.

    `match: null` is a real answer (no domestic fixture on the public slate),
    and the clients then show only the locked preview."""
    from club.display_names import display_name
    om = _open_match()
    if not om:
        return {"match": None}
    meta = LEAGUES.get(om["league"], {})
    when = om.get("date")
    return {"match": {
        "league": om["league"], "league_name": meta.get("name", om["league"]),
        "flag": meta.get("flag", ""),
        "home": om["home"], "away": om["away"],
        "home_display": display_name(om["home"]), "away_display": display_name(om["away"]),
        "date": when.isoformat() if hasattr(when, "isoformat") else (str(when) if when else None),
    }}


@app.get("/fixtures/played")
@limiter.limit("120/minute")
def fixtures_played(request: Request, slug: str) -> dict:
    """A recently played match, found by its /predictions/<slug> page slug.

    Lets a match page stay up after kickoff as a result page instead of
    returning 404 (see nigeria/played_fixtures.py). Public data only: the
    final score and the picks BankerAI published on the match, as graded.
    `found: false` is a real answer; an upstream failure is a 502.
    """
    s = (slug or "").strip().lower()
    if not s or len(s) > 200 or "-vs-" not in s:
        raise HTTPException(400, detail="invalid fixture slug")
    from nigeria.played_fixtures import find_played, results_refreshing
    try:
        match = find_played(s)
    except Exception as e:
        print(f"! [fixtures/played] lookup failed: {type(e).__name__}")
        raise HTTPException(502, detail="could not read results")
    if not match and results_refreshing():
        # Just deployed: the results on disk are the committed snapshot until
        # startup's re-download finishes, so a miss is not yet an answer.
        raise HTTPException(503, detail="results are reloading",
                            headers={"Retry-After": "120"})
    return {"found": bool(match), "match": match}


@app.get("/teams/national/results")
@limiter.limit("120/minute")
def national_team_results(request: Request, slug: str) -> dict:
    """A national team's recent internationals, by its /predictions/team/<slug>.

    Lets a national team's page stand between international windows, when it
    has no upcoming fixture (see nigeria/played_fixtures.py). Public data
    only: dates, competitions and final scores. ``ready: false`` means the
    results feed has not loaded since the last restart, not "no team".
    """
    s = (slug or "").strip().lower()
    if not s or len(s) > 80 or not re.fullmatch(r"[a-z0-9-]+", s):
        raise HTTPException(400, detail="invalid team slug")
    from nigeria.played_fixtures import national_team_results as lookup
    try:
        return lookup(s)
    except Exception as e:
        print(f"! [teams/national/results] lookup failed: {type(e).__name__}")
        raise HTTPException(502, detail="could not read results")


@app.get("/teams/results")
@limiter.limit("120/minute")
def team_results(request: Request, slug: str) -> dict:
    """Any team's recent results, by its /predictions/team/<slug>: a national
    team's internationals or a club's league games (``kind``). Lets a team
    page stand when its schedule is empty (see nigeria/played_fixtures.py).
    Public data only: dates, competitions and final scores."""
    s = (slug or "").strip().lower()
    if not s or len(s) > 80 or not re.fullmatch(r"[a-z0-9-]+", s):
        raise HTTPException(400, detail="invalid team slug")
    from nigeria.played_fixtures import team_results as lookup
    try:
        return lookup(s)
    except Exception as e:
        print(f"! [teams/results] lookup failed: {type(e).__name__}")
        raise HTTPException(502, detail="could not read results")


@app.get("/teams/national")
@limiter.limit("60/minute")
def national_teams_list(request: Request) -> dict:
    """National teams with an international in the results window: the
    sitemap lists their pages between windows."""
    from nigeria.played_fixtures import national_teams
    try:
        return national_teams()
    except Exception as e:
        print(f"! [teams/national] lookup failed: {type(e).__name__}")
        raise HTTPException(502, detail="could not read results")


@app.get("/fixtures/chances")
@limiter.limit("120/minute")
def fixture_chances(request: Request, league: str, home: str, away: str) -> dict:
    code = league.strip().upper()
    if code not in LEAGUES:
        raise HTTPException(404, detail="chances are shown for domestic league fixtures only")
    key = (code, home, away)
    now = time.time()
    hit = _CHANCES_CACHE.get(key)
    if hit and hit[1] is not None and now - hit[0] < _CHANCES_TTL_SECONDS:
        return hit[1]
    try:
        row = _scheduled_fixture_row(code, home, away)
    except Exception as e:
        print(f"! [chances] fixture read failed: {type(e).__name__}")
        raise HTTPException(500, detail="could not read fixtures")
    if row is None:
        raise HTTPException(404, detail="not an upcoming fixture")
    predictable = row.get("Predictable", True)
    if predictable is not None and not pd.isna(predictable) and not bool(predictable):
        raise HTTPException(404, detail="this fixture cannot be priced yet")
    try:
        return _price_chances(code, home, away, now)
    except KeyError as e:
        raise HTTPException(404, str(e))


def _price_chances(code: str, home: str, away: str, now: float,
                   newer_than: float | None = None) -> dict:
    """1X2 chances for a fixture already checked to be scheduled and
    predictable, through the shared hourly cache. KeyError when the model
    cannot price a team. `newer_than` reprices anything cached before that
    moment, whatever its age."""
    key = (code, home, away)
    hit = _CHANCES_CACHE.get(key)
    if newer_than is None:
        newer_than = now - _CHANCES_TTL_SECONDS
    if hit and hit[0] > newer_than:
        if hit[1] is None:
            raise KeyError(f"{home} v {away} cannot be priced")
        return hit[1]
    try:
        r = predict_match(home, away, league=code)
    except KeyError:
        with _CHANCES_LOCK:
            _CHANCES_CACHE[key] = (now, None)
        raise
    body = {
        "league": code, "home": home, "away": away,
        "p_home": r["p_home"], "p_draw": r["p_draw"], "p_away": r["p_away"],
        # Shown beside the numbers when set: priced from a lower division.
        "provisional_teams": r.get("provisional_teams") or [],
    }
    with _CHANCES_LOCK:
        _CHANCES_CACHE[key] = (now, body)
        if len(_CHANCES_CACHE) > 4000:
            for stale in sorted(_CHANCES_CACHE, key=lambda k: _CHANCES_CACHE[k][0])[:1000]:
                _CHANCES_CACHE.pop(stale, None)
    return body


# One league's chances in one call, for the day and team pages
# (/predictions/today, /predictions/team/arsenal). Priced one fixture at a
# time, a weekend page asked for ~70 chances in the same second against a
# 120/minute limit keyed on the caller's IP, which for a server render is
# Vercel's: a cold cache would have shown "Preview" where the numbers belong.
# Same rules as /fixtures/chances (scheduled, unplayed, predictable, domestic
# only, nothing counted or recorded) and the same cache.
_LEAGUE_CHANCES_MAX_DAYS = 28

# Priced ahead of the reader. Every league used to be priced inside whichever
# request first asked after its hour ran out, one fixture at a time, and a day
# page asks for ~20 leagues at once. With the server busy after a restart those
# requests took a median 15 s and up to 41 s (24 Dec 2026), and the league page
# waited for them. One worker now prices leagues in turn, and a league whose
# hour is up is answered from the last prices while the worker redoes it.
# A price only changes when the match data does, and the data refresh queues
# every league again, so what is served meanwhile is not a different opinion.
_CHANCES_MAX_STALE_SECONDS = 24 * 60 * 60
_CHANCES_QUEUE: dict[str, float] = {}          # league -> reprice what is older than this
_CHANCES_QUEUE_LOCK = threading.Lock()
_CHANCES_WORKING = False
#: Leagues are priced one after another, never side by side. load_artifacts
#: keeps eight leagues' models in memory, so a day page's ~20 leagues at once
#: kept evicting each other and reloading from disk between fixtures. A caller
#: that waited also finds the answer already worked out.
_CHANCES_PRICING_LOCK = threading.Lock()
#: Requests waiting for that lock. The background worker lets go of it after
#: every fixture and stands aside while anybody is waiting: holding it for a
#: whole league, and taking it straight back for the next, left readers
#: queueing behind all 35 leagues for up to a minute after a restart.
_CHANCES_READERS = 0


def _stand_aside_for_readers(limit: float = 30.0) -> None:
    """Bounded, so steady traffic cannot stop the background pricing."""
    end = time.monotonic() + limit
    while _CHANCES_READERS and time.monotonic() < end:
        time.sleep(0.01)


def _priceable(row: dict) -> bool:
    flag = row.get("Predictable", True)
    return flag is None or pd.isna(flag) or bool(flag)


def _price_league(code: str, newer_than: float) -> int:
    priced = 0
    for row in _scheduled_fixture_rows(code, _LEAGUE_CHANCES_MAX_DAYS):
        if not _priceable(row):
            continue
        _stand_aside_for_readers()
        try:
            with _CHANCES_PRICING_LOCK:
                _price_chances(code, row["HomeTeam"], row["AwayTeam"], time.time(), newer_than)
            priced += 1
        except KeyError:
            continue  # unpriceable team, as in league_fixture_chances
        except Exception as e:
            print(f"! [chances] {code} {row['HomeTeam']} v {row['AwayTeam']}: {type(e).__name__}")
        time.sleep(0.005)  # let requests in between fixtures
    return priced


def _chances_worker() -> None:
    global _CHANCES_WORKING
    started, priced, leagues_done = time.time(), 0, 0
    while True:
        with _CHANCES_QUEUE_LOCK:
            if not _CHANCES_QUEUE:
                _CHANCES_WORKING = False
                break
            code = next(iter(_CHANCES_QUEUE))
            newer_than = _CHANCES_QUEUE.pop(code)
        try:
            priced += _price_league(code, newer_than)
            leagues_done += 1
        except Exception as e:  # noqa: BLE001 - the next league still gets priced
            print(f"! [chances] pricing {code} ahead failed: {type(e).__name__}")
    print(f"[chances] {priced} fixtures in {leagues_done} leagues ready "
          f"in {time.time() - started:.1f}s")


def queue_chances(codes=None) -> None:
    """Reprice these leagues (default all) in the background."""
    global _CHANCES_WORKING
    now = time.time()
    with _CHANCES_QUEUE_LOCK:
        for code in (codes if codes is not None else LEAGUES):
            _CHANCES_QUEUE[code] = now
        if _CHANCES_WORKING or not _CHANCES_QUEUE:
            return
        _CHANCES_WORKING = True
    threading.Thread(target=_chances_worker, daemon=True, name="chances").start()


@app.get("/fixtures/chances/league")
@limiter.limit("60/minute")
def league_fixture_chances(request: Request, league: str, days: int = 14) -> dict:
    code = league.strip().upper()
    if code not in LEAGUES:
        raise HTTPException(404, detail="chances are shown for domestic league fixtures only")
    days = max(1, min(int(days), _LEAGUE_CHANCES_MAX_DAYS))
    try:
        rows = _scheduled_fixture_rows(code, days)
    except Exception as e:
        print(f"! [chances] fixture read failed: {type(e).__name__}")
        raise HTTPException(500, detail="could not read fixtures")
    rows = [row for row in rows if _priceable(row)]
    now = time.time()
    oldest_ok = now - _CHANCES_MAX_STALE_SECONDS

    def cached(row: dict) -> tuple[float, dict] | None:
        hit = _CHANCES_CACHE.get((code, row["HomeTeam"], row["AwayTeam"]))
        return hit if hit and hit[0] > oldest_ok else None

    def collect() -> list[dict]:
        out = []
        for row in rows:
            try:
                out.append(_price_chances(code, row["HomeTeam"], row["AwayTeam"], now, oldest_ok))
            except KeyError:
                continue  # unpriceable team: the page shows the fixture without numbers
            except Exception as e:
                # One bad fixture must not blank the league; logged, not hidden.
                print(f"! [chances] {code} {row['HomeTeam']} v {row['AwayTeam']}: {type(e).__name__}")
                continue
        return out

    hits = [cached(row) for row in rows]
    if all(hits):
        out = [hit[1] for hit in hits if hit[1] is not None]
    else:
        global _CHANCES_READERS
        with _CHANCES_LOCK:
            _CHANCES_READERS += 1
        try:
            with _CHANCES_PRICING_LOCK:
                out = collect()
        finally:
            with _CHANCES_LOCK:
                _CHANCES_READERS -= 1
    if any(hit and now - hit[0] >= _CHANCES_TTL_SECONDS for hit in hits):
        queue_chances([code])
    return {"league": code, "days": days, "fixtures": out}


@app.get("/social/free-results")
@limiter.limit("60/minute")
def social_free_results(request: Request) -> dict:
    """How the last WhatsApp drop's free picks settled, for the daily social
    results post. Every pick of that drop, losses included; nothing paid."""
    from nigeria.whatsapp_drop import latest_settled_drop
    drop = latest_settled_drop()
    if not drop:
        return {"day": None, "results": []}
    return {
        "day": drop["day"],
        "results": [{
            "league": r.get("league"),
            "home": display_name(r.get("home") or ""),
            "away": display_name(r.get("away") or ""),
            "selection": display_selection(r.get("selection") or "", r.get("home") or "",
                                           r.get("away") or ""),
            "outcome": r.get("outcome"),
            "score": r.get("score"),
        } for r in drop["results"]],
    }


@app.get("/leagues/live")
@limiter.limit("120/minute")   # cheap endpoint but banner polls it on every page load
def leagues_live(request: Request) -> dict:
    """Which leagues currently have real upcoming fixtures (fixtures.csv on
    disk). Consumed by the frontend banner to accurately show 'MLS live ·
    European leagues from Aug 15' style messaging. Recomputed each request
    (cheap — just a directory stat)."""
    from pathlib import Path
    from club.leagues import league_data_dir
    club_root = Path(__file__).resolve().parents[1] / "club"
    live: list[dict] = []
    upcoming_all: list[dict] = []
    for code, info in LEAGUES.items():
        fixtures = league_data_dir(code, club_root) / "fixtures.csv"
        has_fixtures = fixtures.exists()
        fixture_count = 0
        earliest = latest = None
        if has_fixtures:
            try:
                df = pd.read_csv(fixtures)
                if "FTHG" in df.columns:
                    df = df[df["FTHG"].isna()]
                fixture_count = int(len(df))
                if fixture_count > 0 and "Date" in df.columns:
                    dates = pd.to_datetime(df["Date"], errors="coerce").dropna()
                    if not dates.empty:
                        earliest = dates.min().isoformat()
                        latest = dates.max().isoformat()
            except Exception:
                fixture_count = 0
        entry = {
            "code": code, "name": info["name"], "flag": info["flag"],
            "has_fixtures": bool(has_fixtures and fixture_count > 0),
            "fixture_count": fixture_count,
            "earliest": earliest, "latest": latest,
        }
        upcoming_all.append(entry)
        if entry["has_fixtures"]:
            live.append(entry)
    return {
        "live_count": len(live),
        "total_count": len(upcoming_all),
        "live": live,
        "all": upcoming_all,
    }


_INJURY_CACHE: tuple[float, dict] | None = None
#: Six hours. FPL updates player status a few times a week, usually around
#: press conferences, so this is fresh enough without hammering their API.
_INJURY_TTL_SEC = 6 * 60 * 60


@app.get("/injuries")
@limiter.limit("60/minute")
def injuries(request: Request) -> dict:
    """Current Premier League availability, live from the FPL API.

    This used to be a static file committed under web/public/data. It was
    generated once, on 2026-07-29, and never refreshed — so six weeks into the
    season the app still listed 24 players as injured or suspended who had long
    since returned: Timber, White, Abraham, Kamara, Fofana among them.

    Nothing was wrong with the fetcher; nothing ran it. A file shipped with the
    front end can only be as current as the last deploy, and availability
    changes several times a week. Serving it from here means it refreshes on
    its own, and the static file stays as the offline fallback.
    """
    global _INJURY_CACHE
    now = time.time()
    if _INJURY_CACHE and now - _INJURY_CACHE[0] < _INJURY_TTL_SEC:
        return _INJURY_CACHE[1]

    try:
        from datetime import timezone as _tz
        from nigeria.fpl_fetch import build_injuries, fetch_bootstrap
        data = fetch_bootstrap()
        # Same envelope the static file uses, so the client can read either
        # source without caring which answered.
        teams = build_injuries(data)
        payload = {
            "updated": datetime.now(_tz.utc).isoformat(timespec="seconds"),
            # Count of players actually unavailable. NOT FPL's "total_players",
            # which is its registered-manager count (~10.7m) and meant this
            # endpoint used to advertise ten million injured footballers.
            "unavailable_players": sum(len(v) for v in teams.values()),
            "source": "Fantasy Premier League API (EPL clubs only)",
            "teams": teams,
        }
        _INJURY_CACHE = (now, payload)
        return payload
    except Exception as e:
        # Stale beats absent: keep serving the last good copy rather than an
        # empty list, which the UI would render as "nobody is injured".
        if _INJURY_CACHE:
            stale = dict(_INJURY_CACHE[1])
            stale["stale"] = True
            return stale
        print(f"injury feed unavailable: {type(e).__name__}", file=sys.stderr)
        raise HTTPException(
            503,
            detail={"error": "injury_feed_unavailable",
                    "message": "Player availability is temporarily unavailable."},
        )


@app.get("/teams")
def teams(league: str = DEFAULT_LEAGUE) -> list[str]:
    from club.cross_league import UEFA_COMPS

    if league in UEFA_COMPS:
        # Teams actually in THIS competition's current fixtures, not every
        # team we can rate. Returning the whole calibrated registry offered
        # 540 names including Swedish lower-league sides under a heading
        # reading "Champions League", which is not a team list — it is noise.
        #
        # fetch_uefa_qualifier_fixtures already drops fixtures we cannot
        # price, so everything here is predictable: a name in this list can
        # never 404 at the moment the user presses Predict.
        from club.cross_league import fetch_uefa_qualifier_fixtures
        try:
            # 90 days, not the 14-day default. European football runs in
            # bursts: between matchdays there is nothing in the next fortnight,
            # and the team list went empty while /fixtures (which asks for 90)
            # still returned 60 matches. A competition the predictor offers
            # must never present an empty team dropdown.
            fx = fetch_uefa_qualifier_fixtures(league, days_ahead=UEFA_FIXTURE_HORIZON_DAYS)
        except Exception:
            fx = []
        return sorted({t for f in fx for t in (f["home"], f["away"])})
    if league not in LEAGUES:
        raise HTTPException(400, f"Unknown league '{league}'")
    return load_artifacts(league)["teams"]


@app.get("/tiers")
def tiers() -> dict:
    return TIERS


# ---------------------------------------------------------------------------
# Prediction
# ---------------------------------------------------------------------------
class PredictRequest(BaseModel):
    league: str = Field(..., min_length=1, max_length=16, examples=["E0"])
    home: str = Field(..., min_length=1, max_length=100)
    away: str = Field(..., min_length=1, max_length=100)
    use_draw_boost: bool = False
    neutral_site: bool = False
    email: EmailStr | None = None


# Match Predictor allowances are distinct from the published-picks allowance.
# Every plan uses the same model; paid plans unlock the full market grid.
# Reopening a fixture on the same UTC day does not consume another analysis.
#
# These were two literals in this file while the tier catalogue lived in
# another — the same split that let PAYSTACK_PLAN_DIAMOND point at Silver's
# plan and bill Diamond customers ₦1,500. One file owns every allowance now.
ANON_PREDICT_DAILY_LIMIT = ANONYMOUS_PREDICTS_PER_DAY
FREE_PREDICT_DAILY_LIMIT = TIERS["Free"]["predicts_per_day"]

# Guard the invariant rather than trusting a comment to hold it. If anonymous
# ever meets the free allowance, registering gains the visitor nothing and the
# funnel inverts — better to fail at import than to ship it.
assert ANON_PREDICT_DAILY_LIMIT < FREE_PREDICT_DAILY_LIMIT, (
    "anonymous allowance must stay below the free-account one, or signing up "
    "buys nothing"
)
PAID_TIERS = {"silver", "gold", "diamond"}


def _predict_limit(tier: str) -> int | None:
    if tier == "anonymous":
        return ANON_PREDICT_DAILY_LIMIT
    label = tier.title() if tier in PAID_TIERS else "Free"
    value = TIERS[label]["predicts_per_day"]
    return int(value) if value is not None else None


def _predict_scope(tier: str) -> str:
    """Return whether the plan's predictor allowance is daily, per-league,
    or unlimited. Unknown/waitlist accounts deliberately inherit Free."""
    if tier == "anonymous":
        return "daily"
    label = tier.title() if tier in PAID_TIERS else "Free"
    return str(TIERS[label].get("predicts_scope") or "daily")


def _predict_upgrade(tier: str) -> tuple[str | None, str | None, int | None]:
    next_tier = {"free": "silver", "waitlist": "silver", "silver": "gold", "gold": "diamond"}.get(tier)
    if not next_tier:
        return None, None, None
    return (
        f"/subscribe/{next_tier}",
        next_tier.title(),
        _predict_limit(next_tier),
    )


def _future_iso(value: str | None) -> bool:
    if not value:
        return False
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")) > datetime.now(timezone.utc)
    except (TypeError, ValueError):
        return False


def _fixture_usage_key(league: str, home: str, away: str) -> str:
    canonical = "|".join((league.strip().upper(), home.strip().casefold(), away.strip().casefold()))
    return hashlib.sha256(canonical.encode()).hexdigest()


def _predict_limit_detail(*, tier: str, used: int, limit: int, anonymous: bool,
                          allowance_scope: str = "daily",
                          league: str | None = None) -> dict:
    upgrade_url, upgrade_tier, upgrade_limit = _predict_upgrade(tier)
    if anonymous:
        return {
            "error": "login_required",
            "message": f"That's your {limit} free match analyses for today. Create a free account for {FREE_PREDICT_DAILY_LIMIT} a day — no card needed.",
            "login_url": "/login",
            "used_today": used,
            "daily_limit": limit,
            "upgrade_limit": FREE_PREDICT_DAILY_LIMIT,
            "allowance_scope": "daily",
            "allowance_league": None,
        }
    current = (
        f"{limit} unique match analyses in {league} per day"
        if allowance_scope == "per_league" and league
        else f"{limit} unique match analyses per day"
    )
    if upgrade_tier:
        upgrade_scope = _predict_scope(upgrade_tier.lower())
        upgrade = (
            "unlimited Match Predictor analyses"
            if upgrade_limit is None
            else f"{upgrade_limit} per league each day"
            if upgrade_scope == "per_league"
            else f"{upgrade_limit} per day"
        )
        message = f"{tier.title()} includes {current}. Upgrade to {upgrade_tier} for {upgrade}."
    else:
        message = f"Your {current} have been used. It resets at 00:00 UTC."
    return {
        "error": "predict_limit_reached",
        "message": message,
        "tier": tier,
        "used_today": used,
        "daily_limit": limit,
        "remaining": 0,
        "upgrade_url": upgrade_url,
        "upgrade_tier": upgrade_tier,
        "upgrade_limit": upgrade_limit,
        "allowance_scope": allowance_scope,
        "allowance_league": league if allowance_scope == "per_league" else None,
        "upgrade_scope": _predict_scope(upgrade_tier.lower()) if upgrade_tier else None,
    }


def _anon_key(request: Request) -> str:
    """Salted hash of the caller's IP, for counting anonymous predictions.

    Same construction as the Guide's rate limit: raw addresses are never
    stored or logged, and the salt stops the digest being a reversible lookup
    over a small address space. Stored under an `ip:` prefix so an anonymous
    counter can never collide with a real account's email.
    """
    ip = _forwarded_client_ip(request) or request.headers.get("x-real-ip") or "unknown"
    salt = os.getenv("GUIDE_IP_SALT") or os.getenv("CRON_SECRET")
    if not salt:
        # A hard-coded production salt turns the digest into a reversible
        # lookup table over the small IPv4 space. Local SQLite development can
        # use a deterministic throwaway value; a deployed Postgres service
        # must provide an environment-specific secret.
        if os.getenv("DATABASE_URL"):
            raise HTTPException(503, detail="anonymous allowance is temporarily unavailable")
        salt = "bankerai-local-only"
    return "ip:" + hashlib.sha256(f"{salt}:{ip}".encode()).hexdigest()[:32]


@app.post("/predict")
@limiter.limit("30/minute")   # generous — the free-tier daily counter is the real gate
def predict(request: Request, req: PredictRequest,
            background_tasks: BackgroundTasks,
            authorization: str | None = Header(default=None)) -> dict:
    from club.cross_league import UEFA_COMPS
    from club.international import INTL_COMPS, PUBLISHABLE as INTL_PUBLISHABLE
    is_cross_league = req.league in UEFA_COMPS
    # Internationals are listed by /leagues and opened by /fixtures, so they
    # must also be predictable: without this, a user could browse to the
    # Nations League, pick a tie and be told "Unknown league 'NATIONS'".
    # Friendlies are not published anywhere, so they are not predictable here
    # either — the publish rule has to hold on every surface or it is not a
    # rule, it is a filter on one page.
    is_international = req.league in INTL_COMPS and req.league in INTL_PUBLISHABLE
    if (req.league not in LEAGUES and not is_cross_league
            and not is_international):
        raise HTTPException(400, f"Unknown league '{req.league}'")
    if req.home == req.away:
        raise HTTPException(400, "Pick two different teams.")

    # ---- Sign-in required ----
    # Predict was open to anyone. The free-tier daily cap counted events for
    # "anonymous", but the logging below only ran `if req.email`, so nothing
    # was ever recorded under that key and used_today was permanently 0 —
    # unlimited predictions, no account, forever. Verified against production:
    # four identical anonymous calls, four answers.
    #
    # Gated here rather than in the UI because hiding the form changes nothing
    # for anyone willing to POST the endpoint directly.
    # ---- Who is asking ----
    # Anonymous callers are allowed a small daily taste rather than a 401.
    # The point of the product is that you can try it; the point of the cap is
    # that trying it is not the same as having it. Counted server-side against
    # a hashed IP, because an allowance enforced in the browser is not an
    # allowance — the earlier version counted events for "anonymous" but never
    # wrote any, so it was unlimited in practice.
    email, verified = caller_identity(authorization, req.email)
    anon = not verified
    counter_key = email if verified else _anon_key(request)

    # ---- Tier lookup + unique-fixture allowance ----
    tier = "anonymous" if anon else "waitlist"
    user = None
    if not anon:
        user = get_user_by_email(email)
        if user and user.get("tier"):
            tier = str(user["tier"]).lower()
    is_paid = tier in PAID_TIERS
    fixture_key = _fixture_usage_key(req.league, req.home, req.away)
    grandfathered_until = user.get("predict_limit_exempt_until") if user else None
    grandfathered = is_paid and _future_iso(grandfathered_until)
    allowance_scope = "unlimited" if grandfathered else _predict_scope(tier)
    scope_key = req.league if _predict_scope(tier) == "per_league" else None
    daily_limit = None if grandfathered else _predict_limit(tier)
    usage = prediction_usage_status(
        identity=counter_key, fixture_key=fixture_key, scope_key=scope_key,
    )
    used_today = int(usage["used"])
    # Today's open match shows every market to anyone and costs no allowance:
    # it exists so a free reader can see what the paid grid holds, and that
    # must not be the analysis that walls them out of the match they wanted.
    is_open = not is_paid and _is_open_match(req.league, req.home, req.away)
    if (daily_limit is not None and used_today >= daily_limit
            and not usage["already_counted"] and not is_open):
        # The wall is an analytics event once per identity/day, not once per
        # frustrated retry.
        if not count_events_today(email=counter_key, event_type="predict_limit_hit"):
            log_event(email=counter_key, event_type="predict_limit_hit",
                      event_data=json.dumps({"tier": tier, "limit": daily_limit,
                                             "scope": allowance_scope,
                                             "league": scope_key}))
        raise HTTPException(
            status_code=401 if anon else 429,
            detail=_predict_limit_detail(
                tier=tier, used=used_today, limit=daily_limit, anonymous=anon,
                allowance_scope=allowance_scope, league=scope_key,
            ),
        )

    # ---- Run prediction ----
    #
    # A European tie has no per-league model to run: its teams come from
    # twenty-odd domestic leagues, so there is nothing to train a Champions
    # League model ON. predict_cross_league() compares the two sides on
    # league-calibrated Elo instead, which is the same path /picks and the
    # accumulator already use for these fixtures.
    #
    # The trade is real and the caller can see it: Elo gives 1X2 and Double
    # Chance, not the Poisson-derived BTTS / Over-Under / Correct Score, so
    # those come back at 0.0 and the UI's minimum-probability filter drops
    # them rather than showing invented numbers.
    international_status = None
    try:
        if is_international:
            from club.international import (international_model_status,
                                            predict_international)
            international_status = international_model_status()
            neutral_site = bool(req.neutral_site)
            r = predict_international(
                req.home, req.away,
                home_advantage=0.0 if neutral_site else None,
                competition=req.league,
            )
            if r is None:
                raise HTTPException(404, (
                    f"No comparable rating for {req.home} v {req.away}. "
                    "Each side needs at least 8 senior matches behind it."
                ))
            mls = r.get("most_likely_score") or {}
            r = {**r,
                 "home": req.home, "away": req.away,
                 "most_likely_score": (mls.get("h", 1), mls.get("a", 1)),
                 "elo_only": True}
        elif is_cross_league:
            from club.cross_league import predict_cross_league
            r = predict_cross_league(req.home, req.away)
            if r is None:
                # Refusing beats guessing: one of these teams is unrated, or
                # plays in a league with no measured strength offset.
                raise HTTPException(404, (
                    f"No calibrated rating for {req.home} or {req.away}. "
                    "European predictions need both teams in a league we model."
                ))
            # Shape it like predict_match's output so the response builder
            # below stays indifferent to which engine ran. Cross-league
            # returns most_likely_score as {"h","a"}; the builder indexes it
            # positionally.
            mls = r.get("most_likely_score") or {}
            r = {**r,
                 "home": req.home, "away": req.away,
                 "most_likely_score": (mls.get("h", 1), mls.get("a", 1)),
                 "elo_only": True}
        else:
            r = predict_match(req.home, req.away, league=req.league,
                              use_draw_boost=req.use_draw_boost)
    except KeyError as e:
        raise HTTPException(404, str(e))

    # Claim only after a successful model run: an unavailable team, unsupported
    # matchup or server failure never spends the user's allowance. During the
    # grandfather window we still record unique fixtures so the usage history
    # remains truthful, but there is no enforced cap.
    if is_open:
        claimed = {"ok": True, "used": used_today,
                   "already_counted": bool(usage["already_counted"])}
    else:
        claimed = claim_prediction_usage(
            identity=counter_key,
            fixture_key=fixture_key,
            daily_limit=daily_limit if daily_limit is not None else 2_147_483_647,
            scope_key=scope_key,
        )
    if not claimed["ok"]:
        raise HTTPException(
            status_code=401 if anon else 429,
            detail=_predict_limit_detail(
                tier=tier, used=int(claimed["used"]),
                limit=int(daily_limit or 2_147_483_647), anonymous=anon,
                allowance_scope=allowance_scope, league=scope_key,
            ),
        )
    used_today = int(claimed["used"])
    # First look: the first match a new visitor opens shows every market, so
    # they can see what a paid plan holds before they decide. The server
    # decides it from the caller's own history, once per identity, and only
    # on a match that has markets to show (an Elo-priced tie has none, so it
    # does not use the first look up). It is an ordinary check otherwise:
    # it counts against the allowance like any other match.
    first_look = (not is_paid and not is_open and not r.get("elo_only")
                  and _first_look(counter_key, fixture_key))
    if not claimed["already_counted"]:
        log_event(email=counter_key, event_type="predict_call",
                  event_data=json.dumps({"league": req.league, "home": req.home, "away": req.away,
                                         **({"open_match": True} if is_open else {}),
                                         **({"first_look": True} if first_look else {})}))
        if verified:
            # A friend's first signed-in check is what earns their inviter a
            # referral reward (nigeria/referral_rewards.py). After the
            # response: the prediction must not wait on it or fail with it.
            background_tasks.add_task(apply_referral_reward, email)

    tomorrow = (datetime.now(timezone.utc).date() + timedelta(days=1)).isoformat()

    # "Email me the result" (nigeria/result_followups.py). Domestic club
    # leagues only; a member who switched on "every match I check" follows
    # this one now, with the chances they are about to be shown.
    from nigeria import result_followups as followups
    followable = (not is_cross_league and not is_international
                  and followups.followable(req.league))
    followed = False
    if followable and verified:
        try:
            if followups.follows_every_check(email):
                followups.follow_match(email=email, league=req.league, home=r["home"], away=r["away"],
                                       p_home=r["p_home"], p_draw=r["p_draw"], p_away=r["p_away"])
            followed = followups.is_following(email=email, league=req.league,
                                              home=r["home"], away=r["away"])
        except Exception as e:   # never fail a prediction over the follow
            print(f"! [predict] follow state failed: {type(e).__name__}")

    base = {
        "home": r["home"], "away": r["away"], "league": req.league,
        "followable": followable,
        "followed": followed,
        # `elo_only` describes a capability, not the model's identity. It is
        # true for both European club ties and national-team fixtures, which
        # made the client describe Croatia v Spain as two clubs compared on
        # league-adjusted strength. Keep the capability flag for old clients,
        # and send the precise model kind for every rendering surface.
        "model_kind": ("international_elo" if is_international else
                       "cross_league_elo" if is_cross_league else
                       "domestic_model"),
        # International Match Predictor remains available as an explicitly
        # labelled review surface while automated publication is paused. The
        # server supplies the state so every client communicates the same
        # limitation and no browser guesses whether the artefact is safe.
        "model_status": (international_status or {}).get("state"),
        "model_warning": (international_status or {}).get("warning"),
        "model_fresh": (international_status or {}).get("fresh"),
        "neutral_site": neutral_site if is_international else False,
        # Tells the UI this came from the Elo path, so it can explain why
        # BTTS / Over-Under / Correct Score are absent rather than rendering
        # empty cards that look like a loading failure.
        "elo_only": bool(r.get("elo_only")),
        "p_home": r["p_home"], "p_draw": r["p_draw"], "p_away": r["p_away"],
        "odds_home": to_odds(r["p_home"]),
        "odds_draw": to_odds(r["p_draw"]),
        "odds_away": to_odds(r["p_away"]),
        "lambda_home": None if r.get("elo_only") else r["lambda_home"],
        "lambda_away": None if r.get("elo_only") else r["lambda_away"],
        # Scoreline, its probability and expected goals come from the Poisson
        # model. The Elo path has none: predict_cross_league picks a scoreline
        # off an Elo-difference ladder and reports a flat 0.15 with lambdas
        # fixed at 1.4/1.0 — constants, not estimates. Shown as "2-1 · 15%
        # likely · Expected goals 1.40 - 1.00" they read as model output, so
        # they are withheld rather than dressed up.
        "most_likely_score": (None if r.get("elo_only") else
                              {"home": r["most_likely_score"][0],
                               "away": r["most_likely_score"][1]}),
        "top_scores": [] if r.get("elo_only") else r["top_scores"],
        "tier": tier,
        "tier_label": "Free preview" if anon else TIER_LABEL.get(tier, tier.title()),
        # The UI counts down against whichever allowance actually applies, so
        # an anonymous visitor is never told they have 5 when they have 2.
        "used_today": used_today,
        "daily_limit": daily_limit,
        "remaining": None if daily_limit is None else max(0, daily_limit - used_today),
        "allowance_scope": allowance_scope,
        "allowance_league": scope_key if allowance_scope == "per_league" else None,
        "already_counted": bool(claimed["already_counted"]),
        "resets_at": f"{tomorrow}T00:00:00+00:00",
        "grandfathered_until": grandfathered_until if grandfathered else None,
        "anonymous": anon,
        # Non-empty when a side has no matches in this competition and was
        # priced from its record one division down. Must be shown: these
        # numbers are indistinguishable from a grounded prediction and aren't.
        "provisional_teams": r.get("provisional_teams") or [],
        # Today's open match: the full grid below is sent to everyone.
        "open_match": is_open,
        # This caller's first match: the full grid below is sent once.
        "first_look": first_look,
    }

    # ---- Paid users get the full 40+ market grid; free users get 1X2 only ----
    # `and not elo_only` is the whole fix for a 500 that only ever hit paying
    # users. This block reads Poisson outputs with direct key access —
    # r["draw_at_90"], r["home_margin_1"] — and predict_cross_league returns
    # none of them, because Elo prices a result and not a scoreline. Anonymous
    # callers skipped the block, so every anonymous test passed while every
    # signed-in prediction of a European tie raised KeyError: 'draw_at_90' and
    # returned 500. Guarding the assignment further down was not enough: the
    # dict is built here, and it raised before it could be discarded.
    if (is_paid or is_open or first_look) and not r.get("elo_only"):
        markets = {
            "btts_yes": r["btts_yes"], "btts_no": r["btts_no"],
            "over_1_5": r["over_1_5"], "under_1_5": r["under_1_5"],
            "over_2_5": r["over_2_5"], "under_2_5": r["under_2_5"],
            "over_3_5": r["over_3_5"], "under_3_5": r["under_3_5"],
            "draw_at_90": r["draw_at_90"],
            "clean_sheet_home": r["clean_sheet_home"],
            "clean_sheet_away": r["clean_sheet_away"],
            "home_margin_1": r["home_margin_1"],
            "home_margin_2": r["home_margin_2"],
            "home_margin_3plus": r["home_margin_3plus"],
            "away_margin_1": r["away_margin_1"],
            "away_margin_2": r["away_margin_2"],
            "away_margin_3plus": r["away_margin_3plus"],
            "ht_home": r["ht_home"], "ht_draw": r["ht_draw"], "ht_away": r["ht_away"],
            # Draw No Bet (stake refunded on draw)
            "dnb_home": r["dnb_home"], "dnb_away": r["dnb_away"],
            # Asian Handicap ±0.5 (fair-odds equal 1X2 / DC — user value is
            # when book AH lines diverge from our own probabilities)
            "ah_home_minus_0_5": r["ah_home_minus_0_5"],
            "ah_home_plus_0_5":  r["ah_home_plus_0_5"],
            "ah_away_minus_0_5": r["ah_away_minus_0_5"],
            "ah_away_plus_0_5":  r["ah_away_plus_0_5"],
        }
        # Aux Poisson markets — only present for European leagues whose data
        # source carries HT goals / corners / cards. Non-European leagues get
        # the base set above only.
        for k in ("corners_over_8_5", "corners_under_8_5",
                  "corners_over_9_5", "corners_under_9_5",
                  "corners_over_10_5", "corners_under_10_5",
                  "cards_over_3_5", "cards_under_3_5",
                  "cards_over_4_5", "cards_under_4_5",
                  "lambda_corners_total", "lambda_cards_total",
                  "lambda_ht_home", "lambda_ht_away"):
            if k in r:
                markets[k] = r[k]
        # Result-and-goals combinations ("1 & GG", "1X & Over 1.5") and team
        # goal lines, priced from the same scoreline grid as everything above.
        for k in COMBO_MARKET_KEYS:
            if k in r:
                markets[k] = r[k]
        # Elo prices a result, not goals. Sending a markets block full of
        # zeros would render a full grid of 0% BTTS and 0% Over 2.5, which
        # reads as a broken response rather than an honest limit. Omitting it
        # makes MarketGrid render nothing, and the note above the grid explains
        # why in words.
        base["markets"] = markets
        base["calibrated"]  = r.get("calibrated", False)
        base["aux_markets"] = r.get("aux_markets", {})
        # Diamond correct-score breakdown: the full 0-5 grid, top ten scores
        # and exact total goals, all from the same grid as top_scores. Gated
        # here, by the verified tier, never by the client.
        if tier == "diamond" and r.get("score_breakdown"):
            base["score_breakdown"] = r["score_breakdown"]
        else:
            base["score_breakdown_locked"] = bool(r.get("score_breakdown"))
    else:
        # Free tier: no markets, just the core 1X2 already in `base`. UI shows a
        # "Upgrade to Silver to unlock BTTS, O/U, halftime + 40 more markets" nudge.
        # markets_locked means "you could have these" — it drives an upgrade
        # teaser. A European tie has no goals markets to unlock at any price,
        # so a Diamond subscriber was being shown "40+ markets unlocked with
        # Silver" on a plan four times that. Not locked; absent.
        base["markets_locked"] = not r.get("elo_only")
        base["score_breakdown_locked"] = bool(r.get("score_breakdown"))

    return base


# ---------------------------------------------------------------------------
# Slip check — a member's own bookmaker slip, leg by leg, against the model
# ---------------------------------------------------------------------------
class SlipCheckLeg(BaseModel):
    league_code: str | None = Field(default=None, max_length=16)
    home: str = Field(..., min_length=1, max_length=120)
    away: str = Field(..., min_length=1, max_length=120)
    market: str = Field(default="", max_length=120)
    selection: str = Field(..., min_length=1, max_length=180)
    odds: float | None = Field(default=None, ge=1.01, le=10_000)


class SlipCheckRequest(BaseModel):
    legs: list[SlipCheckLeg] = Field(..., min_length=1, max_length=30)
    email: EmailStr | None = None


@app.post("/slip/check")
@limiter.limit("20/minute")
def slip_check(request: Request, req: SlipCheckRequest,
               authorization: str | None = Header(default=None)) -> dict:
    """The model's chance for each leg of a slip the member reviewed.

    The legs are the member's personal data. Nothing here writes to
    picks_history or the Track Record: these are model estimates for a slip
    someone else priced, not picks BankerAI published.

    Each distinct match costs one Match Predictor analysis, from the same
    daily allowance as /predict, so a 20-leg slip cannot be a way round it.
    A match already analysed today costs nothing again.
    """
    from club.cross_league import predict_cross_league
    from nigeria import slip_check as sc

    email, verified = caller_identity(authorization, req.email)
    if not verified or not email:
        raise HTTPException(401, detail={"error": "login_required",
                                         "message": "Sign in to check a slip."})
    user = get_user_by_email(email)
    tier = str((user or {}).get("tier") or "waitlist").lower()
    if tier not in PAID_TIERS:
        raise HTTPException(402, detail={
            "error": "tier_required", "tier": tier,
            "message": "Model checks on your own slips come with Silver, Gold and Diamond.",
        })

    grandfathered = _future_iso((user or {}).get("predict_limit_exempt_until"))
    daily_limit = None if grandfathered else _predict_limit(tier)
    per_league = _predict_scope(tier) == "per_league"

    predictions: dict[str, dict | None] = {}   # fixture_key -> prediction
    blocked: dict[str, str] = {}               # fixture_key -> reason
    legs_out: list[dict] = []
    for index, leg in enumerate(req.legs):
        out: dict = {
            "index": index, "home": leg.home, "away": leg.away,
            "market": leg.market, "selection": leg.selection,
            "book_odds": leg.odds,
            "book_implied": (1 / leg.odds) if leg.odds else None,
            "model_prob": None, "model_fair_odds": None, "edge": None,
        }
        match = sc.find_fixture(leg.league_code, leg.home, leg.away)
        if not match.fixture:
            legs_out.append({**out, "status": match.status, "message": match.message})
            continue
        fx = match.fixture
        out.update({"league": fx.league, "fixture_home": fx.home, "fixture_away": fx.away,
                    "kickoff": fx.kickoff, "fixture_key": f"{fx.league}|{fx.home}|{fx.away}"})
        parsed = sc.parse_selection(leg.market, leg.selection,
                                    [leg.home, fx.home, *fx.names_home],
                                    [leg.away, fx.away, *fx.names_away])
        if not parsed.key:
            legs_out.append({**out, "status": "market_not_modelled", "message": parsed.reason})
            continue
        out["model_market"] = parsed.key
        out["model_selection"] = sc.selection_label(parsed.key, fx.home, fx.away)

        key = out["fixture_key"]
        if key not in predictions and key not in blocked:
            try:
                prediction = (predict_cross_league(fx.home, fx.away) if fx.elo_only
                              else predict_match(fx.home, fx.away, league=fx.league))
            except Exception as exc:
                print(f"! [slip-check] model failed for {key}: {type(exc).__name__}")
                prediction = None
            if prediction is None:
                blocked[key] = "model_unavailable"
            else:
                # Claimed only after the model answered, as /predict does.
                claimed = claim_prediction_usage(
                    identity=email,
                    fixture_key=_fixture_usage_key(fx.league, fx.home, fx.away),
                    daily_limit=daily_limit if daily_limit is not None else 2_147_483_647,
                    scope_key=fx.league if per_league else None,
                )
                if not claimed["ok"]:
                    blocked[key] = "allowance_reached"
                else:
                    predictions[key] = prediction
                    if not claimed["already_counted"]:
                        log_event(email=email, event_type="predict_call", event_data=json.dumps(
                            {"league": fx.league, "home": fx.home, "away": fx.away,
                             "source": "slip_check"}))
        if key in blocked:
            reason = blocked[key]
            legs_out.append({**out, "status": reason, "message": (
                "Today's Match Predictor allowance is used up. It resets at 00:00 UTC."
                if reason == "allowance_reached" else
                "The model couldn't price this match right now.")})
            continue

        prob = sc.model_probability(predictions[key], parsed.key, fx.elo_only)
        if prob is None:
            legs_out.append({**out, "status": "market_not_modelled", "message": (
                "European ties are priced on results only, not goals markets."
                if fx.elo_only else "The model doesn't price this market for this competition.")})
            continue
        legs_out.append({**out, "status": "priced", "model_prob": prob,
                         "model_fair_odds": round(1 / prob, 2),
                         "edge": (prob - 1 / leg.odds) if leg.odds else None})

    return {"legs": legs_out, "summary": sc.summarise(legs_out), "tier": tier,
            "note": ("Model estimates for your own slip. Not BankerAI picks and not part "
                     "of the Track Record.")}


# ---------------------------------------------------------------------------
# Top picks — tier-gated
# ---------------------------------------------------------------------------
# Derived from nigeria/config.py's TIERS, which /tiers already serves, rather
# than retyped here.
#
# This was a hand-written dict, and raising Diamond from 25 to 40 meant editing
# it, the picks_per_day string in web/lib/tiers.ts, a hardcoded ladder in
# PicksClient, AND config.py — four copies of one number. I updated three and
# missed this one, so /tiers kept reporting 25 while the pricing page said 40.
# Deriving it means the next change cannot half-land.
#: How far ahead to look for European fixtures. /leagues, /teams and
#: /fixtures must agree: when they did not, the predictor offered a
#: competition whose team list was empty and whose chip read "no fixtures".
# Imported, not redeclared: this constant and the default on
# fetch_uefa_qualifier_fixtures() drifted apart (90 here, 14 there) and the
# picks pool quietly used the smaller one.
from club.cross_league import UEFA_FIXTURE_HORIZON_DAYS  # noqa: E402

TIER_PICK_LIMIT = {
    name.lower(): cfg["picks_per_day"] for name, cfg in TIERS.items()
}
# Anonymous callers have no row and no tier; they get the free allowance.
TIER_PICK_LIMIT["waitlist"] = TIER_PICK_LIMIT.get("free", 3)

#: Saturday and Sunday allowance, per match day (config.py
#: weekend_picks_per_day; a tier without one keeps its weekday number).
TIER_WEEKEND_PICK_LIMIT = {
    name.lower(): cfg.get("weekend_picks_per_day", cfg["picks_per_day"])
    for name, cfg in TIERS.items()
}
TIER_WEEKEND_PICK_LIMIT["waitlist"] = TIER_PICK_LIMIT["waitlist"]

#: Most rows one /picks response may carry, whatever the caller asks for.
PICKS_RESPONSE_CEILING = 400

#: Committed rows read before any filter or cap. Was 200, soonest first: on
#: a Friday with last weekend's volume (Friday ~50, Saturday 115, Sunday
#: 171) that cut dropped most of Sunday before the per-day cap could serve
#: it. Capping before filtering, again, at the SQL layer.
COMMITTED_SLATE_ROWS = 1000


def _day_allowance(tier: str, day_iso: str) -> int:
    """A tier's allowance for one match day: the weekend number on Saturday
    and Sunday, the weekday number otherwise."""
    try:
        weekend = _date.fromisoformat(day_iso[:10]).weekday() >= 5
    except ValueError:
        weekend = False
    table = TIER_WEEKEND_PICK_LIMIT if weekend else TIER_PICK_LIMIT
    return table.get(tier, TIER_PICK_LIMIT.get(tier, 3))


def _cap_per_match_day(rows: list[dict], tier: str, requested: int) -> list[dict]:
    """Keep at most min(requested, allowance) rows per match day, in order.

    The allowance is per day ("40 picks a day"), but it used to be applied
    once to the whole upcoming slate, which runs several days ahead. A
    Diamond member on a Friday got the 40 soonest picks, which were Friday's
    and Saturday's early kickoffs; Sunday's never arrived. The Today /
    Tomorrow / Weekend chips then filtered that capped list, so \"Weekend\"
    could read 0 while 150+ weekend picks sat on the record. Capping each day
    separately makes filtering by day after the cap equivalent to filtering
    before it.
    """
    used: _Counter[str] = _Counter()
    out: list[dict] = []
    for r in rows:
        day = _day_key(r.get("date"))
        cap = min(requested, _day_allowance(tier, day) if day else TIER_PICK_LIMIT.get(tier, 3))
        if used[day] < cap:
            used[day] += 1
            out.append(r)
    return out


_KICKOFF_CACHE: dict[str, tuple[float, dict[tuple[str, str, str], str]]] = {}


def _league_kickoffs(code: str) -> dict[tuple[str, str, str], str]:
    """(home, away, UTC day) -> kick-off ISO time, from the league's schedule.

    Read once per version of fixtures.csv, so a request for 80 picks does not
    parse the file 80 times.
    """
    from pathlib import Path
    from club.leagues import league_data_dir

    if code not in LEAGUES:
        return {}
    try:
        path = league_data_dir(code, Path(__file__).resolve().parents[1] / "club") / "fixtures.csv"
        mtime = path.stat().st_mtime
        hit = _KICKOFF_CACHE.get(code)
        if hit and hit[0] == mtime:
            return hit[1]
        df = pd.read_csv(path)
        out: dict[tuple[str, str, str], str] = {}
        for date, home, away in zip(
            pd.to_datetime(df["Date"], errors="coerce", utc=True), df["HomeTeam"], df["AwayTeam"],
        ):
            # Exactly midnight is how a feed with no hour is stored.
            if pd.isna(date) or kickoff_precision(date) != "datetime":
                continue
            out[(str(home), str(away), date.date().isoformat())] = date.isoformat()
        _KICKOFF_CACHE[code] = (mtime, out)
        return out
    except Exception as e:
        # The pick still shows its day; only the hour is missing.
        print(f"! [kickoff] {code} schedule read failed: {type(e).__name__}")
        return {}


def _kickoff_at(p: dict) -> str | None:
    """The scheduled kick-off of a pick, or None when no source gives an hour.

    The ledger keeps only the calendar day, so every published pick read
    "time TBC" while /fixtures had the hour. This is served beside `date`,
    never instead of it: fixture and selection IDs, the daily allowance,
    grading and the commitment hashes are all built from the stored day.
    A match moved to another day finds no entry and stays "time TBC".
    """
    d = p.get("date")
    if d is None or pd.isna(d):
        return None
    if kickoff_precision(d, p.get("kickoff_precision")) == "datetime":
        return d.isoformat() if hasattr(d, "isoformat") else str(d)
    return _league_kickoffs(str(p.get("league") or "")).get(
        (str(p.get("home")), str(p.get("away")), _day_key(d)))


def _committed_rows(limit: int = 200) -> list[dict]:
    """The published slate, shaped like ranker output so the response builder
    below doesn't care where a pick came from."""
    from nigeria.db import committed_picks
    out = []
    for r in committed_picks(limit=limit):
        lg = r.get("league") or ""
        meta = LEAGUES.get(lg, {})
        try:
            reasons = _json.loads(r.get("reasons") or "[]")
        except Exception:
            reasons = []
        out.append({
            "league": lg,
            "league_name": meta.get("name", lg),
            "flag": meta.get("flag", ""),
            "date": pd.Timestamp(r["match_date"]),
            "home": r.get("home"), "away": r.get("away"),
            "pick_team": r.get("pick_team"), "pick_label": r.get("pick_label"),
            "market": r.get("market") or _market_from_label(r.get("pick_label") or ""),
            "selection": r.get("selection"),
            "pick_prob": float(r.get("pick_prob") or 0),
            "fair_odds": float(r.get("fair_odds") or 0),
            "book_odds": r.get("book_odds"),
            "edge": r.get("edge_vs_book") or 0,
            "confidence": float(r.get("confidence") or 0),
            "expected_score": (r.get("expected_h"), r.get("expected_a")),
            "actual_score": None,
            "correct": r.get("correct"),
            "voided": r.get("voided", 0),
            "void_reason": r.get("void_reason"),
            # picks_history deliberately preserves only the calendar date.
            # pd.Timestamp below is an internal compatibility shape, not proof
            # that midnight was the real kickoff.
            "kickoff_precision": "date",
            "reasons": reasons,
        })
    return out


def _record_served(rows: list[dict]) -> None:
    """Write picks we are about to show but have not committed.

    The invariant this whole path exists to protect is: nothing is displayed
    that is not on the record. When the committed slate is empty — a fresh
    database, or a refresh that has not run yet — we still serve something,
    so it must be written before it reaches the reader.
    """
    from nigeria.db import record_pick
    failures = 0
    for p in rows:
        try:
            d = p.get("date")
            date_str = (d.isoformat() if hasattr(d, "isoformat") else str(d))[:10]
            if not date_str:
                failures += 1
                continue
            exp = p.get("expected_score") or (None, None)
            record_pick(
                match_date=date_str, league=p["league"], home=p["home"], away=p["away"],
                pick_label=p["pick_label"], pick_team=p.get("pick_team") or p["home"],
                pick_prob=float(p["pick_prob"]),
                confidence=float(p.get("confidence", p["pick_prob"])),
                fair_odds=float(p["fair_odds"]) if p.get("fair_odds") else None,
                edge_vs_book=float(p["edge"]) if p.get("edge") else None,
                expected_h=exp[0] if isinstance(exp, (list, tuple)) else None,
                expected_a=exp[1] if isinstance(exp, (list, tuple)) else None,
                market=p.get("market"), selection=p.get("selection"),
                book_odds=float(p["book_odds"]) if p.get("book_odds") else None,
                reasons=_json.dumps(p.get("reasons") or []),
            )
        except Exception:
            failures += 1
    if failures:
        raise HTTPException(
            status_code=503,
            detail={
                "error": "pick_publication_unavailable",
                "message": "Picks could not be recorded safely. Try again shortly.",
            },
        )


def _drop_kicked_off(rows: list[dict]) -> list[dict]:
    """Remove fixtures that have already started.

    Mirrors dropKickedOff() in web/lib/api.ts, including its midnight rule: a
    feed that gives a date but no kickoff time yields 00:00, and treating that
    as "started at midnight" hides whole leagues (FIN, POL, SWZ, UCLQ, UELQ
    all carry date-only fixtures). Those are kept until the day ends.

    Applied server-side BEFORE the tier cap so the cap is spent on picks the
    caller can actually use. The client filter stays as a backstop for rows
    that expire between the response and the render.
    """
    now = pd.Timestamp.now(tz="UTC")
    keep = []
    for r in rows:
        d = r.get("date")
        if d is None or (isinstance(d, float) and pd.isna(d)):
            keep.append(r)
            continue
        try:
            ts = pd.Timestamp(d)
            ts = ts.tz_localize("UTC") if ts.tzinfo is None else ts.tz_convert("UTC")
        except Exception:
            keep.append(r)
            continue
        date_only = ts.hour == 0 and ts.minute == 0 and ts.second == 0
        if (ts + pd.Timedelta(days=1) if date_only else ts) >= now:
            keep.append(r)
    return keep


def _upcoming_slate_rows(minimum_n: int = 40) -> list[dict]:
    """Return the committed upcoming slate, recording a fallback if empty.

    Both ``/picks`` and ``/picks/commitment`` must start from this exact set.
    Keeping the fallback here prevents the trust proof from hashing a
    different model run than the picks endpoint serves.
    """
    # Serving-time validation is deliberate. A future international pick may
    # already exist in the immutable ledger from before a model was paused.
    # Keep and eventually grade that row, but do not recommend it while the
    # current international model version is unapproved or stale. Filtering
    # here also keeps /picks and its public commitment proof in exact parity.
    rows = filter_automated_picks(_drop_kicked_off(_committed_rows(limit=COMMITTED_SLATE_ROWS)))
    if not rows:
        rows = filter_automated_picks(
            _drop_kicked_off(rank_multi_market(
                n=max(int(minimum_n), 40), mode="upcoming",
            ))
        )
        _record_served(rows)
    return rows


def _one_per_fixture(rows: list[dict]) -> list[dict]:
    """First row per match, in slate order.

    The free allowance is three picks. The slate is ordered by date then
    confidence, so two markets on one heavy favourite sit side by side: on
    2 Nov the free three were Benfica "1X", Benfica "Draw No Bet" and one
    other match. Two picks on one fixture are close to the same bet, so a
    free reader got two matches for three picks. Paid allowances keep every
    market; their cards group by fixture.
    """
    seen: set[tuple] = set()
    out = []
    for r in rows:
        key = (r.get("league"), r.get("home"), r.get("away"), _day_key(r.get("date")))
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out


#: Matches named on a free reader's upgrade card. Enough to be concrete,
#: few enough that the card stays a card.
UPGRADE_PREVIEW_MATCHES = 6


def _upgrade_preview(pool: list[dict], shown: list[dict]) -> dict | None:
    """What Silver gets from this slate that the free reader was not shown.

    Built from the same committed, filtered rows /picks just served, capped
    exactly as a Silver member's would be (_cap_per_match_day). The free card
    used to say only "7 more picks unlocked with Silver", a number with
    nothing behind it. Now it names the matches.

    Matches only: league, teams and kickoff, all of which are already public
    on the fixture pages. Never the selection, market, chance or odds, which
    are what a member pays for.
    """
    silver = _cap_per_match_day(pool, "silver", 10 ** 6)
    if not silver:
        return None
    seen = {(r.get("league"), r.get("home"), r.get("away"), _day_key(r.get("date")))
            for r in shown}
    first_day = _day_key(silver[0].get("date"))
    matches: list[dict] = []
    for r in silver:
        key = (r.get("league"), r.get("home"), r.get("away"), _day_key(r.get("date")))
        if key in seen:
            continue
        seen.add(key)
        d = r.get("date")
        matches.append({
            "league_name": r.get("league_name") or r.get("league"),
            # The searched names, as on the fixture pages ("Manchester City",
            # not the feed's "Man City").
            "home": display_name(str(r.get("home") or "")),
            "away": display_name(str(r.get("away") or "")),
            "date": d.isoformat() if d is not None and pd.notna(d) and hasattr(d, "isoformat") else (str(d) if d else None),
            # The committed slate often holds a date with no kickoff time;
            # without this the card showed "00:00" for every match.
            "kickoff_precision": kickoff_precision(d, r.get("kickoff_precision")),
            "kickoff_at": _kickoff_at(r),
        })
        if len(matches) >= UPGRADE_PREVIEW_MATCHES:
            break
    return {
        "tier": "silver",
        "day": first_day or None,
        # Silver's picks on the first match day of the slate, and over the
        # whole upcoming slate (several days ahead).
        "day_picks": sum(1 for r in silver if _day_key(r.get("date")) == first_day),
        "slate_picks": len(silver),
        "matches": matches,
    }


def _day_key(value) -> str:
    if value is None:
        return ""
    try:
        return pd.Timestamp(value).date().isoformat()
    except Exception:
        return str(value)[:10]


def _commitment_pick(row: dict) -> dict:
    """The minimal public fields covered by the anonymous-slate hash."""
    date = row.get("date")
    return {
        "date": date.isoformat() if date is not None and pd.notna(date) else "",
        "league": row.get("league") or "",
        "home": row.get("home") or "",
        "away": row.get("away") or "",
        "pick_team": row.get("pick_team") or "",
        "pick_prob": float(row.get("pick_prob") or 0),
        "fair_odds": float(row.get("fair_odds") or 0),
    }


def _commitment_row(pick: dict) -> str:
    """Canonical v1 representation shared with the published verifier."""
    return "|".join((
        pick["date"], pick["league"], pick["home"], pick["away"],
        pick["pick_team"], f"{pick['pick_prob']:.4f}",
        f"{pick['fair_odds']:.2f}",
    ))


def _record_pool_served(rows: list[dict]) -> None:
    """Audit what the accumulator pool is about to hand out.

    Deliberately NOT _record_served: that writes picks_history, which is the
    published slate the Track Record counts. The pool emits every viable market
    per match, so committing it there would inflate the denominator of a hit
    rate we publish. served_pool_picks is a separate table nothing aggregates.

    The pool is the deliberate exception to picks_history, not to
    accountability. A row is never returned until its served_pool_picks write
    succeeds; a retryable 503 is safer than an unrecorded recommendation.
    """
    if not rows:
        return

    try:
        from nigeria.db import record_pool_served
        written = record_pool_served(rows)
    except Exception as exc:
        print(f"! [pool-audit] write failed: {type(exc).__name__}")
        raise HTTPException(
            status_code=503,
            detail={
                "error": "pool_audit_unavailable",
                "message": "The accumulator pool could not be recorded safely. Try again shortly.",
            },
        ) from exc
    if written != len(rows):
        raise HTTPException(
            status_code=503,
            detail={
                "error": "pool_audit_incomplete",
                "message": "The accumulator pool could not be recorded safely. Try again shortly.",
            },
        )


def _is_eligible_pick(r: dict) -> bool:
    """Can this row actually be used as an accumulator leg?

    Mirrors the defensive rejects in buildAccumulatorTiers (web/lib/
    accumulator.ts): a sample row, a missing probability or price, or odds
    below 1.05 — a price at which the pick is not worth a slot. The client
    still applies its own copy as a backstop, but a leg the builder will
    throw away must not be allowed to consume a tier slot first, which is the
    same mistake the cap ordering made with kicked-off fixtures.
    """
    if r.get("is_sample"):
        return False
    prob = r.get("pick_prob")
    odds = r.get("fair_odds")
    if prob is None or odds is None:
        return False
    try:
        if not (0.0 < float(prob) < 1.0):
            return False
        if float(odds) < 1.05:
            return False
    except (TypeError, ValueError):
        return False
    return bool(r.get("home") and r.get("away") and r.get("pick_label"))


@app.get("/picks/commitment")
@limiter.limit("60/minute")
def picks_commitment(request: Request) -> JSONResponse:
    """Fingerprint the exact anonymous slate without exposing paid picks.

    The response carries both the structured public rows and their canonical
    strings, so a reader can independently rebuild the SHA-256 digest. The
    endpoint deliberately ignores identity: everyone verifies the same
    waitlist-sized slate and no subscriber entitlement can leak through it.
    """
    public_limit = TIER_PICK_LIMIT["waitlist"]
    rows = _one_per_fixture(_upcoming_slate_rows(minimum_n=public_limit))[:public_limit]
    public_picks = [_commitment_pick(row) for row in rows]
    canonical_rows = [_commitment_row(pick) for pick in public_picks]
    digest = hashlib.sha256("\n".join(canonical_rows).encode()).hexdigest()
    computed_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return JSONResponse(
        {
            "schema_version": "bankerai-public-slate-v1",
            "computed_at": computed_at,
            "slate_for": computed_at[:10],
            "scope": "anonymous_upcoming",
            "hash_algorithm": "SHA-256",
            "commitment": digest,
            "pick_count": len(public_picks),
            "picks": public_picks,
            "canonical_rows": canonical_rows,
        },
        headers={"Cache-Control": "no-store"},
    )


@app.get("/picks")
@limiter.limit("60/minute")
def picks(
    request: Request,
    mode: Literal["backtest", "upcoming"] = "backtest",
    n: int = 10,
    edge: float | None = None,
    min_conf: float = 0.0,
    min_odds: float = 0.0,
    max_odds: float = 0.0,
    email: str | None = None,
    authorization: str | None = Header(default=None),
) -> dict:
    """
    Returns picks tier-gated by the caller's subscription. Payload:
      {
        "tier":       "silver",
        "tier_limit": 10,          — max picks this tier can see
        "asked":      25,          — what the client asked for
        "returned":   10,          — how many we actually gave back
        "picks":      [ … ]
      }
    Backwards-compat: legacy clients that expect a plain list still work if
    the frontend was updated to read `.picks`. If we ever need to keep an
    older client alive, pass `?legacy=1` and we can branch.
    """
    # Tier only ever comes from a VERIFIED caller. An unverified email is
    # ignored for entitlement — the failure mode is the free slate, never
    # someone else's paid one.
    who, verified = caller_identity(authorization, email)
    tier = "waitlist"
    account_preferences = None
    if verified and who:
        u = get_user_by_email(who)
        if u and u.get("tier"):
            tier = u["tier"]
        if u:
            account_preferences = preferences_from_user(u)["preferences"]
    limit = TIER_PICK_LIMIT.get(tier, 3)
    # Backtest is historical marketing content — no competitive reason to
    # cap it at 3 for anonymous visitors. Lift to at least 10 so the landing
    # 'last matchday' section can show a real slate of results.
    if mode == "backtest":
        limit = max(limit, 10)
    actual_n = min(n, limit)

    # Route to the multi-market ranker so users see variety (1X2, BTTS,
    # Over/Under, etc.) — not just "Home to win" for every match. Backtest
    # keeps rank_top_picks for stable historical accuracy tracking.
    if mode == "upcoming":
        # Ask for more than the cap, drop anything already kicked off, THEN
        # cap. The candidate set is cached for 30 minutes, so fixtures that
        # start inside that window stay in it — and the date-proximity boost
        # ranks the most imminent first, which is exactly the ones about to
        # expire. Capping first spent a Waitlist user's whole 3-pick
        # allowance on matches the client then filtered out, leaving the
        # Picks page empty while 40 upcoming picks sat in the pool.
        # Serve the slate we COMMITTED, not a fresh ranking. Re-ranking per
        # request meant the page could show picks the daily snapshot never
        # wrote — ungradable, absent from the hit rate, and impossible to
        # audit afterwards, while the track record claimed every row had been
        # published before kickoff. It also means the commitment hash now
        # covers a set that still exists tomorrow.
        rows = _upcoming_slate_rows(minimum_n=max(actual_n * 4, 40))
    else:
        rows = rank_top_picks(n=max(actual_n * 4, 40), mode=mode, edge_filter=edge)
    # Confidence floor BEFORE the tier cap.
    #
    # committed_picks() orders by (match_date ASC, confidence DESC), so the cap
    # below keeps the SOONEST picks, not the strongest. A free user therefore
    # received the 3 earliest fixtures whatever their probability, and the
    # browser then filtered those 3. On a day when the earliest three sat at
    # 0.71-0.79, choosing "80%+" emptied the page while 63 qualifying picks sat
    # unseen in the pool — the filter looked broken because it was being asked
    # to work on a sample that had already been chosen for a different reason.
    #
    # Filtering first means "80%+" selects from everything published, and the
    # tier cap then limits how many of those qualifying picks are shown, which
    # is what the cap is actually for.
    if min_conf > 0:
        floor = min_conf / 100.0 if min_conf > 1 else min_conf   # accept 80 or 0.8
        rows = [r for r in rows if float(r.get("pick_prob") or 0) >= floor]

    # Risk band, also BEFORE the cap, and for the same reason.
    #
    # committed_picks() orders by (match_date ASC, confidence DESC), so the cap
    # keeps the highest-confidence picks — which are by definition the shortest
    # odds. Measured on production: the full slate held 91 safe, 19 balanced
    # and 20 aggressive selections, while a Diamond caller's 40 contained 37
    # safe and NONE of the other two. Choosing "Balanced" in the browser then
    # filtered a list that could not contain a balanced pick.
    #
    # The band is passed in rather than defined here on purpose. The tiers are
    # declared once, in web/lib/accumulator.ts, and used by both AI Picks and
    # the Accumulator; restating the thresholds server-side would create a
    # second definition free to drift from the first.
    if min_odds > 0 or max_odds > 0:
        lo = min_odds or 0.0
        hi = max_odds or float("inf")
        rows = [r for r in rows
                if lo <= float(r.get("fair_odds") or 0) <= hi]

    # What Silver would be served from this same filtered slate, for the free
    # reader's upgrade card. Taken before the free trim below, so it is the
    # set a member would actually get, not a guess.
    preview_pool = rows if mode == "upcoming" and tier not in PAID_TIERS else None

    # Signed-in personalisation also happens before the cap. Filtering the
    # already-trimmed browser response meant a Silver user with ten picks
    # could select a favourite league and see one match while qualifying rows
    # sat just outside the ten-row response. Predictions remain shared; this
    # only chooses and orders rows from the committed ledger.
    preferences_widened = None
    if account_preferences:
        rows, preferences_widened = widen_pick_preferences(
            rows, account_preferences, limit=actual_n,
        )

    # The free allowance is spent on distinct matches (see _one_per_fixture),
    # so three picks mean three games. After the preferences, not before: this
    # keeps a match's strongest pick, and when that was in a market the reader
    # had turned off, the match was lost with it.
    if mode == "upcoming" and limit <= TIER_PICK_LIMIT["waitlist"]:
        rows = _one_per_fixture(rows)

    # Enforce the tier cap, last. Paid plans on the upcoming slate are capped
    # per match day (weekday or weekend allowance; see _cap_per_match_day).
    # Free and anonymous readers keep one cap over the whole slate: that is
    # the set /picks/commitment hashes, and it must not change shape.
    per_day = mode == "upcoming" and tier in PAID_TIERS
    if per_day:
        rows = _cap_per_match_day(rows, tier, max(1, n))[:PICKS_RESPONSE_CEILING]
    elif len(rows) > actual_n:
        # rank_multi_market's per-tier bucket logic can return up to 3x the
        # requested n; clip so "3 picks/day" actually means 3.
        rows = rows[:actual_n]

    def _norm_expected(v):
        # rank_multi_market returns tuple, rank_top_picks returns dict/tuple
        if isinstance(v, dict): return {"home": v.get("home", 1), "away": v.get("away", 1)}
        if isinstance(v, (list, tuple)) and len(v) >= 2: return {"home": v[0], "away": v[1]}
        return {"home": 1, "away": 1}

    def _norm_actual(v):
        if not v: return None
        if isinstance(v, dict): return {"home": v.get("home"), "away": v.get("away")}
        if isinstance(v, (list, tuple)) and len(v) >= 2: return {"home": v[0], "away": v[1]}
        return None

    calibration = _calibration_table()
    return {
        "tier":       tier,
        "tier_label": TIER_LABEL.get(tier, tier.title()),
        "tier_limit": limit,
        # Saturday/Sunday allowance, and how the cap was applied: "per_day"
        # (paid, upcoming) or "total" (free, anonymous, backtest).
        "tier_limit_weekend": TIER_WEEKEND_PICK_LIMIT.get(tier, limit),
        "limit_scope": "per_day" if per_day else "total",
        "asked":      n,
        "returned":   len(rows),
        # "leagues" or "all" when the reader's saved choices matched nothing.
        "preferences_widened": preferences_widened,
        "upgrade_preview": (
            _upgrade_preview(preview_pool, rows) if preview_pool is not None else None
        ),
        "picks": [
            {
                "fixture_id": public_fixture_id(
                    league=p["league"], match_date=p.get("date"),
                    home=p["home"], away=p["away"],
                ),
                "selection_id": public_selection_id(
                    fixture_id=public_fixture_id(
                        league=p["league"], match_date=p.get("date"),
                        home=p["home"], away=p["away"],
                    ),
                    market=p.get("market", "1X2"),
                    pick_label=p["pick_label"],
                ),
                "league": p["league"], "league_name": p["league_name"], "flag": p["flag"],
                "date": p["date"].isoformat() if p.get("date") is not None and pd.notna(p["date"]) else None,
                "kickoff_precision": kickoff_precision(
                    p.get("date"), p.get("kickoff_precision"),
                ),
                "kickoff_at": _kickoff_at(p),
                "home": p["home"], "away": p["away"],
                "pick_team": p["pick_team"], "pick_label": p["pick_label"],
                "market": p.get("market", "1X2"),
                "selection": p.get("selection"),
                "pick_prob": p["pick_prob"],
                # What picks at this chance have actually landed (settled
                # picks only). For multiplying legs; pick_prob stays the
                # published, graded figure. None when the ledger is unreadable.
                "calibrated_prob": (
                    _calibrated_prob(p["pick_prob"], calibration) if calibration else None
                ),
                "fair_odds": p["fair_odds"], "book_odds": p.get("book_odds"),
                "edge": p["edge"],
                "confidence": p["confidence"],
                "expected_score": _norm_expected(p.get("expected_score")),
                "actual_score":   _norm_actual(p.get("actual_score")),
                "correct": p.get("correct"),
                "status": published_pick_status(
                    correct=p.get("correct"), voided=p.get("voided", False),
                ),
                "void_reason": p.get("void_reason") if p.get("voided") else None,
                "reasons": p.get("reasons", []),
            }
            for p in rows
        ],
    }


# ---------------------------------------------------------------------------
# Caller identity — verified, not claimed
# ---------------------------------------------------------------------------
# Every tier-aware endpoint took the caller's email from the request and looked
# up that account. Nothing proved the caller owned it. Sending a subscriber's
# address returned their tier — unlimited predictions, the full 25-pick slate —
# and GET /accumulator/slips returned their saved bets to anyone who knew it.
#
# Tokens are verified against Supabase's own /auth/v1/user. Both values below
# are PUBLIC: the anon key ships in the browser bundle, and the project URL is
# in every request the site makes. Nothing secret lives here, which is why this
# works without new Railway config.
#
# Verified answers are cached briefly, keyed on the token, so a page issuing
# several calls costs one round trip rather than one per call.
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_ANON_KEY = os.environ.get("SUPABASE_ANON_KEY", "")

_AUTH_CACHE: dict[str, tuple[float, str]] = {}
_AUTH_TTL_SEC = 300


def _invalidate_cached_identity(email: str) -> None:
    """Forget every cached bearer associated with one verified identity."""
    normalized = email.strip().lower()
    for token, (_, cached_email) in list(_AUTH_CACHE.items()):
        if cached_email == normalized:
            _AUTH_CACHE.pop(token, None)


def verified_email(authorization: str | None) -> str | None:
    """Email proven by a Supabase access token, or None."""
    if not SUPABASE_URL or not SUPABASE_ANON_KEY:
        return None
    if not authorization:
        return None
    parts = authorization.split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    if not token:
        return None

    now = time.time()
    hit = _AUTH_CACHE.get(token)
    if hit and hit[0] > now:
        return hit[1]

    try:
        import requests as _rq
        r = _rq.get(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"apikey": SUPABASE_ANON_KEY, "Authorization": f"Bearer {token}"},
            timeout=8,
        )
        if r.status_code != 200:
            return None
        email = ((r.json() or {}).get("email") or "").strip().lower()
    except Exception:
        # Auth service unreachable. Returning None means the caller is treated
        # as signed-out — a downgrade, never an escalation.
        return None

    if not email:
        return None
    _AUTH_CACHE[token] = (now + _AUTH_TTL_SEC, email)
    if len(_AUTH_CACHE) > 5000:
        for k, (exp, _) in list(_AUTH_CACHE.items()):
            if exp <= now:
                _AUTH_CACHE.pop(k, None)
    return email


def caller_identity(authorization: str | None, claimed: str | None) -> tuple[str | None, bool]:
    """(email, verified).

    A claimed email is still returned so anonymous flows keep working, but
    callers must not grant tier or private data on an unverified one.
    """
    v = verified_email(authorization)
    if v:
        return v, True
    c = (claimed or "").strip().lower()
    return (c or None), False


def require_admin_token(x_admin_token: str = Header(default="")) -> None:
    """Authorize one internal admin request with the server-owned secret."""
    expected = os.getenv("ADMIN_TOKEN", "").strip()
    if not expected:
        raise HTTPException(500, detail="ADMIN_TOKEN not configured")
    if not hmac.compare_digest(x_admin_token, expected):
        raise HTTPException(401, detail="invalid admin token")


@app.get("/admin/audit_log")
@limiter.limit("30/minute")
def admin_audit_log(request: Request, limit: int = 100,
                    _: None = Depends(require_admin_token)) -> dict:
    """The newest admin requests, refused ones included (checklist A-7)."""
    from nigeria.db import admin_actions
    return {"actions": admin_actions(limit)}


# ---------------------------------------------------------------------------
# Real published picks, graded after the fact
# ---------------------------------------------------------------------------
def _market_from_label(label: str) -> str:
    """Best-effort market name from a stored pick_label.

    picks_history predates the multi-market ranker, so it only keeps the label
    ('H', 'BTTS_Y', 'O2.5', 'CS_2-1'…) and not the market that produced it.
    """
    l = (label or "").upper()
    if l.startswith("BTTS"):            return "BTTS"
    if l.startswith(("O", "U")) and any(ch.isdigit() for ch in l):
                                        return "Over/Under"
    if l.startswith("CS_"):             return "Correct Score"
    if l in {"1X", "X2", "12"}:         return "Double Chance"
    if l in {"H", "D", "A"}:            return "1X2"
    return "Other"


#: Most rows /picks/history will return. Was 500, which made the Track
#: Record's "All time" and per-competition figures a 500-pick sample (329/500,
#: 65.8%) of a 5,195-pick record (71.1%) while the page labelled them all time.
PICKS_HISTORY_MAX = 50_000
#: Large reads are cached briefly: the whole table on every Track Record view
#: is the same answer for a minute, and this endpoint is unauthenticated.
_HISTORY_CACHE_SECONDS = 60
_HISTORY_CACHE: dict[tuple[int, bool], tuple[float, list[dict]]] = {}


def _history_rows(limit: int, graded_only: bool) -> list[dict]:
    from nigeria.db import recent_picks
    if limit <= 500:
        return recent_picks(limit=limit, graded_only=graded_only)
    key = (limit, graded_only)
    hit = _HISTORY_CACHE.get(key)
    now = time.time()
    if hit and now - hit[0] < _HISTORY_CACHE_SECONDS:
        return hit[1]
    rows = recent_picks(limit=limit, graded_only=graded_only)
    _HISTORY_CACHE.clear()          # one large entry at a time
    _HISTORY_CACHE[key] = (now, rows)
    return rows


@app.get("/picks/history")
# The whole record, up to 4.7 MB. The page renders it on the server (exempt);
# browsers rarely ask for it directly. A scraper took it 22 times on 6 Dec.
@limiter.limit("10/minute")
def picks_history(request: Request, n: int = 100, graded_only: bool = True) -> dict:
    """Picks we actually published, with their real outcome.

    This is the honest record — every row here was shown to users before
    kickoff and graded afterwards by backfill_results(). Distinct from
    /picks?mode=backtest, which *recomputes* the model over historical
    fixtures and so can't tell you how the live product performed.

    The Track Record reads only this ledger. A backtest is never substituted
    for published performance while history is still filling up.

    `n` is capped at PICKS_HISTORY_MAX (50,000) so the page can read the whole
    settled record; reads above 500 rows are cached for 60 seconds.
    """
    # Filtered and capped in SQL. This read the whole table and sliced in
    # Python, so `n` never reached the query and the cost grew with every pick
    # ever published.
    rows = _history_rows(max(1, min(n, PICKS_HISTORY_MAX)), graded_only)

    picks = []
    for r in rows:
        lg = r.get("league") or ""
        meta = LEAGUES.get(lg, {})
        exp_h, exp_a = r.get("expected_h"), r.get("expected_a")
        act_h, act_a = r.get("actual_h"), r.get("actual_a")
        market = str(r.get("market") or "").strip() or _market_from_label(r.get("pick_label", ""))
        selection = str(r.get("selection") or "").strip() or str(r.get("pick_label") or "")
        fixture_id = public_fixture_id(
            league=lg, match_date=r.get("match_date"),
            home=r.get("home") or "", away=r.get("away") or "",
        )
        picks.append({
            "fixture_id": fixture_id,
            "selection_id": public_selection_id(
                fixture_id=fixture_id,
                market=market,
                pick_label=r.get("pick_label", ""),
            ),
            "league": lg,
            "league_name": meta.get("name", lg),
            "flag": meta.get("flag", ""),
            "date": r.get("match_date") or None,
            "home": r.get("home"), "away": r.get("away"),
            "pick_team": r.get("pick_team"), "pick_label": r.get("pick_label"),
            "market": market,
            "selection": selection,
            "pick_prob": r.get("pick_prob"),
            "fair_odds": r.get("fair_odds"),
            "book_odds": r.get("book_odds"),
            "edge": r.get("edge_vs_book"),
            "confidence": r.get("confidence"),
            "expected_score": {"home": exp_h, "away": exp_a} if exp_h is not None else {"home": 1, "away": 1},
            "actual_score": {"home": act_h, "away": act_a} if act_h is not None else None,
            "correct": None if r.get("correct") is None else bool(r["correct"]),
            "reasons": [],
        })

    # Grading state, computed from the whole table rather than the page of rows
    # returned above — the banner has to be right regardless of `n` or
    # `graded_only`, and must never imply we're more current than we are.
    from nigeria.db import pick_health
    try:
        health = pick_health()
    except Exception:
        health = {}

    # The returned rows may be a requested window rather than the whole
    # record. `all_time` is the whole table. None (not a
    # zeroed dict) when the query fails, so the page can say it doesn't know
    # rather than publish 0%.
    from nigeria.db import graded_summary
    try:
        all_time = graded_summary()
    except Exception as e:
        print(f"[picks/history] graded_summary failed: {e}")
        all_time = None

    graded = [p for p in picks if p["correct"] is not None]
    hits = sum(1 for p in graded if p["correct"])
    return {
        "all_time": all_time,
        "latest_graded_date": health.get("latest_graded"),
        "pending_count":      health.get("pending", 0),
        # Pending rows that will never resolve — pushes, and markets whose
        # league feed carries no data to judge them by.
        "unresolvable_count": health.get("unresolvable", 0),
        "stored_total":       health.get("total", 0),
        "returned": len(picks),
        "graded": len(graded),
        "hits": hits,
        "hit_rate": (hits / len(graded)) if graded else 0.0,
        "picks": picks,
    }


# ---------------------------------------------------------------------------
# Diverse pool — for the accumulator builder specifically
# ---------------------------------------------------------------------------
def _lagos_today() -> _date:
    """Today's date where the members are (WAT, UTC+1, no daylight saving)."""
    return (datetime.now(timezone.utc) + timedelta(hours=1)).date()


def _pool_allowance(tier: str) -> int:
    """Today's pool allowance: the weekend number on a Saturday or Sunday in
    Lagos, the weekday one otherwise. Free and anonymous keep 3.

    Free and anonymous pools are capped once at this number. Paid pools are
    capped per match day (_cap_per_match_day), like /picks; for them this
    value is reported as tier_limit and sizes the favourite-team share.
    """
    return _day_allowance(tier, _lagos_today().isoformat())


@app.get("/picks/pool")
@limiter.limit("30/minute")   # compute-heavy: 12 leagues × ~50 preds each
def picks_pool(
    request: Request,
    mode: Literal["backtest", "upcoming"] = "upcoming",
    email: str | None = None,
    authorization: str | None = Header(default=None),
) -> dict:
    """
    Returns a mixed pool of high-confidence AND high-odds picks (up to ~80
    total), specifically for the accumulator builder. The regular /picks
    endpoint sorts by confidence, so its top-25 is banker-only — a "Go big"
    7-leg build has nothing to draw from. This endpoint mixes both flavours.

    Tier-capped, same table as /picks: free and waitlist get 3 in total;
    Silver 10, Gold 25 and Diamond 40 per match day, doubled to 20 / 50 / 80
    on Saturdays and Sundays (see _cap_per_match_day). This is the raw ingredient for the accumulator, so
    the cap has to match — a free user seeing 3 predictions on /picks and 40
    here is the same product leaking through a second door.
    """
    # Same rule as /picks: entitlement only from a verified caller.
    who, verified = caller_identity(authorization, email)
    tier = "waitlist"
    account_preferences = None
    if verified and who:
        u = get_user_by_email(who)
        if u and u.get("tier"):
            tier = u["tier"]
        if u:
            account_preferences = preferences_from_user(u)["preferences"]

    # Apply the SAME per-tier cap as /picks.
    #
    # This served the whole pool to everyone and relied on "downstream tier
    # gating" in the client to limit what a free user could do with it. That is
    # not a gate: `curl /picks/pool` returned 40 full predictions — league,
    # teams, market, probability, fair odds — to a caller with no token at all,
    # while /picks correctly returned 3 to the same caller. The docstring above
    # said Silver+ was required and the code computed `tier` and then ignored
    # it. Same shape as the /predict 401 that fell through to a client-side
    # prediction: a rule that exists in the comment and not in the response.
    #
    # Free and waitlist now get 3 here exactly as they do on /picks, so "3
    # picks a day" means the same thing on every surface. `pool_total` is
    # returned so the UI can say what is being withheld rather than silently
    # showing a short list.
    # Order matters, and getting it wrong cost users picks they had paid for.
    #
    # This used to rank and then cap, with no kickoff filter at all — the only
    # one was dropKickedOff() in the browser, which runs on what the server has
    # ALREADY capped. A free user entitled to 3 whose first pick had kicked off
    # received 3, the browser discarded 1, and the builder was left with 2. The
    # allowance was spent on a fixture nobody could bet on.
    #
    # Filter first, cap last: started fixtures and rows the builder would throw
    # away are removed while there is still a pool to draw from, so the cap is
    # spent entirely on usable picks. rank_diverse_pool has already ranked, and
    # list filtering preserves that order, so no re-sort is needed.
    rows = rank_diverse_pool(mode=mode)
    rows = _drop_kicked_off(rows)
    if mode == "upcoming":
        # Cached pool entries can pre-date an international-model pause.
        # Remove those rows while the full candidate set is still available,
        # before either eligibility checks or the caller's tier cap.
        rows = filter_automated_picks(rows)
    rows = [r for r in rows if _is_eligible_pick(r)]
    limit = _pool_allowance(tier)
    preferences_widened = None
    if account_preferences:
        rows, preferences_widened = widen_pick_preferences(
            rows, account_preferences, limit=limit,
        )
    # Counted after filtering, not before: pool_total is what the UI uses to
    # say how much is being withheld, and a number that counts picks the
    # caller could never have used would overstate it.
    pool_total = len(rows)
    # Paid plans: the allowance is per match day, as on /picks. One cap over
    # the whole pool let Saturday's picks take every slot: on 21 Nov 2026 a
    # Diamond member's 80 were 77 Saturday, 2 Sunday and 1 in January, while
    # 146 qualified, so "Tomorrow" and "Weekend" slips had nothing from
    # Sunday to build with. Free and anonymous keep one cap of 3.
    per_day = mode == "upcoming" and tier in PAID_TIERS
    if per_day:
        rows = _cap_per_match_day(
            rows, tier, TIER_WEEKEND_PICK_LIMIT.get(tier, limit),
        )[:PICKS_RESPONSE_CEILING]
    elif len(rows) > limit:
        rows = rows[:limit]
    _record_pool_served(rows)

    # The accumulator keys one-leg-per-match on fixture_id and swaps legs by
    # selection_id. /picks carried both, this endpoint did not, so every pool
    # pick keyed to `undefined`, the builder read 80 picks as one match, and no
    # slip of two or more legs could be built for anyone. Same derivation as
    # /picks so a pick handed from one page to the other keeps its identity.
    def _pool_identity(p: dict) -> dict:
        fixture_id = public_fixture_id(
            league=p["league"], match_date=p.get("date"),
            home=p["home"], away=p["away"],
        )
        return {
            "fixture_id": fixture_id,
            "selection_id": public_selection_id(
                fixture_id=fixture_id,
                market=p.get("market", "1X2"),
                pick_label=p["pick_label"],
            ),
        }

    calibration = _calibration_table()
    return {
        "tier":       tier,
        "tier_label": TIER_LABEL.get(tier, tier.title()),
        "tier_limit": limit,
        "tier_limit_weekend": TIER_WEEKEND_PICK_LIMIT.get(tier, limit),
        "limit_scope": "per_day" if per_day else "total",
        "pool_total": pool_total,
        "returned":   len(rows),
        "preferences_widened": preferences_widened,
        "picks": [
            {
                **_pool_identity(p),
                "league": p["league"], "league_name": p["league_name"], "flag": p["flag"],
                "date": p["date"].isoformat() if p.get("date") is not None and pd.notna(p["date"]) else None,
                "home": p["home"], "away": p["away"],
                "pick_team": p["pick_team"], "pick_label": p["pick_label"],
                "market": p.get("market", "1X2"),
                "selection": p.get("selection"),
                "pick_prob": p["pick_prob"],
                "calibrated_prob": (
                    _calibrated_prob(p["pick_prob"], calibration) if calibration else None
                ),
                "fair_odds": p["fair_odds"],
                "book_odds": p.get("book_odds"),
                "edge": p["edge"], "confidence": p["confidence"],
                "expected_score": {"home": p["expected_score"]["home"] if isinstance(p["expected_score"], dict) else p["expected_score"][0],
                                   "away": p["expected_score"]["away"] if isinstance(p["expected_score"], dict) else p["expected_score"][1]},
                "actual_score": None,
                "correct": None,
                "reasons": p.get("reasons", []),
            }
            for p in rows
        ],
    }


# ---------------------------------------------------------------------------
# Team form + head-to-head — powers the "Ask the Coach" AI assistant tools
# ---------------------------------------------------------------------------
def _domestic_league_of(team: str) -> str | None:
    """Which league does this club actually play in?

    A European tie has no league history of its own — Dortmund's form lives in
    the Bundesliga, Villarreal's in La Liga. Asked for "UCL form" the honest
    answer is each side's domestic form, which is also what the model reasons
    from.
    """
    from club.cross_league import calibrated_team_elo
    rated = calibrated_team_elo(team)
    return rated[1] if rated else None


@app.get("/team/form")
def team_form_endpoint(team: str, league: str | None = None, last_n: int = 5,
                       before: str | None = None) -> dict:
    """Recent form for a club.

    `league` is optional. A club plays in exactly one league and the rating
    registry already knows which, so requiring the caller to supply it made
    the Coach stop and ask "which league?" about Real Madrid — in the same
    breath as saying Real Madrid play in La Liga. Answering a question the
    answer to which you have just stated is the most annoying kind of
    clarifying question.
    """
    from club.cross_league import UEFA_COMPS
    if not league:
        league = _domestic_league_of(team)
        if not league:
            raise HTTPException(
                404, f"'{team}' is not a club in any league we cover")
    if league not in LEAGUES and league not in UEFA_COMPS:
        raise HTTPException(400, f"Unknown league '{league}'")
    if last_n < 1 or last_n > 20:
        raise HTTPException(400, "last_n must be between 1 and 20")
    try:
        # A UEFA code is not a league anyone plays a season in, so it has no
        # form to report. This used to 400 "Unknown league 'UCL'", which the
        # predictor swallowed and rendered as an empty insight panel — the
        # reasoning simply vanished for European ties with nothing said.
        from club.cross_league import UEFA_COMPS
        if league in UEFA_COMPS:
            domestic = _domestic_league_of(team)
            if not domestic:
                return {"team": team, "league": league, "last_n": last_n,
                        "before": before, "matches": [],
                        "record": {"W": 0, "D": 0, "L": 0},
                        "goals_for": 0, "goals_against": 0, "streak": "",
                        "form_string": "",
                        "reason": "no domestic history for this club"}
            out = team_form(domestic, team, last_n, before=before)
            # Say which competition the form is FROM. "WWDLW" under a
            # Champions League heading would otherwise read as European form.
            out["form_league"] = domestic
            out["form_league_name"] = LEAGUES.get(domestic, {}).get("name", domestic)
            return out
        return team_form(league, team, last_n, before=before)
    except FileNotFoundError:
        raise HTTPException(404, f"No historical data for league '{league}'")


@app.get("/h2h")
def h2h_endpoint(home: str, away: str, league: str | None = None,
                 last_n: int = 10) -> dict:
    """Head-to-head between two clubs.

    `league` is optional for the same reason it is on /team/form: the registry
    knows where each club plays. Resolved from the HOME side, then checked
    against the away side — two clubs from different leagues share no domestic
    history, and saying so is more useful than a confident empty result.
    """
    from club.cross_league import UEFA_COMPS
    if not league:
        league = _domestic_league_of(home)
        if not league:
            raise HTTPException(
                404, f"'{home}' is not a club in any league we cover")
        away_league = _domestic_league_of(away)
        if away_league and away_league != league:
            raise HTTPException(
                404,
                f"{home} play in {league} and {away} in {away_league}, so they "
                f"share no domestic head-to-head record")
    if league not in LEAGUES and league not in UEFA_COMPS:
        raise HTTPException(400, f"Unknown league '{league}'")
    if home == away:
        raise HTTPException(400, "home and away must be different teams")
    if last_n < 1 or last_n > 30:
        raise HTTPException(400, "last_n must be between 1 and 30")
    try:
        # Two clubs from different countries share no domestic history, and
        # our match files are per-league. Where both happen to play in the
        # same league we can answer properly; otherwise say so plainly rather
        # than 400, which the UI showed as a blank panel.
        from club.cross_league import UEFA_COMPS
        if league in UEFA_COMPS:
            lh, la = _domestic_league_of(home), _domestic_league_of(away)
            if lh and lh == la:
                out = head_to_head(lh, home, away, last_n)
                out["h2h_league"] = lh
                return out
            return {"home": home, "away": away, "league": league,
                    "last_n": last_n, "matches": [],
                    "record": {"home_wins": 0, "draws": 0, "away_wins": 0},
                    "reason": "these clubs play in different leagues, so we hold no head-to-head record"}
        return head_to_head(league, home, away, last_n)
    except FileNotFoundError:
        raise HTTPException(404, f"No historical data for league '{league}'")


# ---------------------------------------------------------------------------
# Leaderboard
# ---------------------------------------------------------------------------
#: Fewer settled picks than this and a percentage is noise.
MIN_LEAGUE_SAMPLE = 5


def _competition_info(code: str) -> dict | None:
    """Name and flag for a league, a European cup or a national-team event."""
    from club.cross_league import UEFA_COMPS
    from club.international import INTL_COMPS
    return LEAGUES.get(code) or UEFA_COMPS.get(code) or INTL_COMPS.get(code)


def _league_record_row(code: str, *, n: int, correct: int, avg_conf: float) -> dict:
    info = _competition_info(code) or {}
    return {
        "league": code, "flag": info.get("flag", ""), "name": info.get("name", code),
        "correct": correct, "n": n, "rate": correct / n if n else 0,
        "rated": n >= MIN_LEAGUE_SAMPLE, "min_sample": MIN_LEAGUE_SAMPLE,
        "avg_conf": avg_conf,
    }


@app.get("/leaderboard/{league}")
def league_leaderboard(league: str) -> dict:
    """One competition's row of the leaderboard, for showing beside a match."""
    from nigeria.db import league_record
    code = league.strip().upper()
    if _competition_info(code) is None:
        raise HTTPException(status_code=404, detail="Unknown competition.")
    return _league_record_row(code, **league_record(code))


_LEADERBOARD_CACHE: tuple[float, dict] | None = None
_LEADERBOARD_TTL_SEC = 60


@app.get("/leaderboard")
def leaderboard() -> dict:
    """The leaderboard, computed at most once a minute.

    AI Picks and the Accumulator ask for it on every visit, and building it
    reads every settled pick.
    """
    global _LEADERBOARD_CACHE
    now = time.time()
    if _LEADERBOARD_CACHE and now - _LEADERBOARD_CACHE[0] < _LEADERBOARD_TTL_SEC:
        return _LEADERBOARD_CACHE[1]
    body = _compute_leaderboard()
    _LEADERBOARD_CACHE = (now, body)
    return body


def _compute_leaderboard() -> dict:
    """Per-league hit-rate leaderboard.

    Only settled picks from the immutable published ledger are eligible.
    Backtests are useful model-development evidence, but mixing them into a
    public ranking would make the denominator impossible for a reader to
    reproduce from /track-record.
    """
    # Whole-table by nature — the leaderboard aggregates every settled pick —
    # but the filter belongs in SQL rather than discarding half the rows here.
    live_rows = all_picks(graded_only=True)

    all_rows = list(live_rows)

    if not all_rows:
        return {
            "total": 0, "correct": 0, "rate": 0,
            "per_league": [], "per_bucket": [],
            "source": "empty",
        }

    total = len(all_rows)
    correct = sum(1 for r in all_rows if r.get("correct"))

    per_league_agg: dict[str, dict] = {}
    for row in all_rows:
        lg = row.get("league")
        if not lg:
            continue
        c = per_league_agg.setdefault(lg, {"correct": 0, "n": 0, "conf_sum": 0.0})
        c["correct"] += int(bool(row["correct"]))
        c["n"] += 1
        c["conf_sum"] += float(row.get("pick_prob") or 0)
    # Now that this is live-only, several leagues sit at n=1..3. A hit rate
    # over one settled pick is 0% or 100% and means nothing — publishing it
    # would be a worse claim than the backtest it replaced. `rated` marks the
    # ones with enough picks to state a rate; the rest still appear, with
    # their record, ranked below.
    per_league = sorted(
        [_league_record_row(lg, n=v["n"], correct=v["correct"],
                            avg_conf=v["conf_sum"] / v["n"] if v["n"] else 0)
         for lg, v in per_league_agg.items()],
        key=lambda x: (not x["rated"], -x["rate"], -x["n"]),
    )

    buckets_def = [(0.0, 0.5, "<50%"), (0.5, 0.6, "50–60%"),
                   (0.6, 0.7, "60–70%"), (0.7, 0.8, "70–80%"),
                   (0.8, 1.01, "≥80%")]
    MIN_BUCKET_SAMPLE = 10
    per_bucket = []
    for lo, hi, label in buckets_def:
        sub = [r for r in all_rows if lo <= float(r.get("pick_prob") or 0) < hi]
        if not sub:
            continue
        n = len(sub); c = sum(1 for r in sub if r.get("correct"))
        per_bucket.append({
            "label": label, "n": n, "correct": c, "rate": c / n,
            "rated": n >= MIN_BUCKET_SAMPLE,
            "min_sample": MIN_BUCKET_SAMPLE,
        })

    return {
        "total": total,
        "correct": correct,
        "rate": correct / total,
        "per_league": per_league,
        "per_bucket": per_bucket,
        "source": "live",
    }


# ---------------------------------------------------------------------------
# Signup + feedback + analytics
# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# LLM quota check — used by /api/coach, /api/audit, /api/transcribe on the
# Vercel side to enforce per-tier daily limits without duplicating the DB
# access. Returns whether the user has room + the current count vs cap.
# ---------------------------------------------------------------------------
class QuotaRequest(BaseModel):
    email: EmailStr
    event_type: Literal["coach_call", "audit_call", "transcribe_call"]
    increment: bool = Field(True, description="If true, log the event AFTER the quota check passes")


# Per-tier daily quotas for LLM-backed features. Enforced server-side so
# clients can't bypass by lying about their tier.
LLM_QUOTAS: dict[str, dict[str, int]] = {
    "coach_call":      {"waitlist": 0, "free": 0, "silver": 10, "gold": 30, "diamond": 110},
    "audit_call":      {"waitlist": 0, "free": 0, "silver": 5,  "gold": 20, "diamond": 100},
    "transcribe_call": {"waitlist": 0, "free": 0, "silver": 10, "gold": 30, "diamond": 200},
}


class GuideQuotaRequest(BaseModel):
    """Anonymous rate-limit probe for the BankerAI Guide.

    `key` is a salted hash of the caller's IP computed by the Next.js route —
    never a raw address, so nothing here is a stored identifier. Signed-out
    visitors are the whole point of the Guide, so there is no tier to gate on;
    a flat daily allowance per key is what keeps the token bill bounded.
    """
    key: str = Field(..., min_length=32, max_length=32, pattern=r"^[0-9a-f]{32}$")
    increment: bool = True


# Deliberately generous enough to answer a real onboarding conversation, and
# far too small to be worth farming for free model access.
GUIDE_DAILY_LIMIT = 12


@app.post("/quota/guide")
@limiter.limit("30/minute")
def quota_guide(request: Request, req: GuideQuotaRequest) -> dict:
    """Count today's Guide questions for one anonymous key."""
    key = (req.key or "").strip()[:64]
    if not key:
        return {"ok": False, "used": 0, "limit": GUIDE_DAILY_LIMIT}
    bucket = f"ip:{key}"
    if req.increment:
        return claim_event_quota(
            identity=bucket,
            event_type="guide_call",
            daily_limit=GUIDE_DAILY_LIMIT,
        )
    used = count_events_today(email=bucket, event_type="guide_call")
    return {"ok": used < GUIDE_DAILY_LIMIT, "used": used, "limit": GUIDE_DAILY_LIMIT}


@app.post("/quota/check")
@limiter.limit("60/minute")
def quota_check(
    request: Request,
    req: QuotaRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    """Called by the Next.js LLM endpoints before invoking Claude. Returns
    { ok, used, limit, tier }. If ok=false, the caller returns HTTP 402 to
    the browser instead of calling the AI Gateway (saves tokens on abuse)."""
    claimed = req.email.strip().lower()
    who, verified = caller_identity(authorization, claimed)
    if not verified or not who:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required", "message": "Sign in to check an AI allowance."},
        )
    if who != claimed:
        raise HTTPException(status_code=403, detail="quota email does not match the signed-in account")

    tier = "waitlist"
    u = get_user_by_email(who)
    if u and u.get("tier"):
        tier = u["tier"]
    tier_limits = LLM_QUOTAS.get(req.event_type, {})
    limit = tier_limits.get(tier, 0)
    if req.increment:
        claimed = claim_event_quota(
            identity=who,
            event_type=req.event_type,
            daily_limit=limit,
            event_data=f'{{"tier":"{tier}"}}',
        )
        # Preserve the existing client contract: authenticated AI routes show
        # the count before the accepted call, while the reservation itself is
        # already durable and atomic.
        visible_used = max(0, claimed["used"] - 1) if claimed["ok"] else claimed["used"]
        return {**claimed, "used": visible_used, "tier": tier}
    used = count_events_today(email=who, event_type=req.event_type)
    return {"ok": used < limit, "used": used, "limit": limit, "tier": tier}


def apply_referral_reward(friend_email: str) -> dict | None:
    """Reward the inviter of `friend_email` once, and tell them. Never raises."""
    from nigeria.email import send_referral_reward
    from nigeria.referral_rewards import reward_for_first_check
    try:
        result = reward_for_first_check(friend_email)
    except Exception as e:
        print(f"[referral] reward failed: {type(e).__name__}")
        return None
    if result and result.get("days") and result.get("inviter"):
        try:
            send_referral_reward(to_email=result["inviter"], result=result)
        except Exception as e:
            print(f"[referral] reward email failed: {type(e).__name__}")
    return result


@app.get("/referrals/me")
@limiter.limit("60/minute")
def referrals_me(request: Request, authorization: str | None = Header(default=None)) -> dict:
    """The signed-in member's own invite counts and the reward rule.

    Counts only: no friend is named. The rule's numbers come from
    nigeria.config so the account page never advertises a reward the server
    would not grant.
    """
    email = verified_email(authorization)
    if not email:
        raise HTTPException(401, detail={"error": "login_required"})
    u = get_user_by_email(email)
    if not u or not u.get("referral_code"):
        raise HTTPException(404, detail="no account")
    from nigeria.referral_rewards import referral_summary
    return {"referral_code": u["referral_code"], **referral_summary(u["referral_code"])}


def send_welcome_once(*, email: str, name: str = "", referral_code: str | None = None) -> bool:
    """Send the welcome email to a new account, once, whichever path made it.

    Accounts can be created by the public signup flow or the single verified
    account bootstrap used by every web/mobile sign-in. The delivery log makes
    the send idempotent when an authenticated write races the session hook.
    """
    from nigeria.db import claim_notification_delivery, finish_notification_delivery

    try:
        attempt_id = claim_notification_delivery(email=email, kind="welcome", dedupe_key="account")
        if not attempt_id:
            return False
    except Exception as e:
        print(f"[welcome] could not claim delivery: {type(e).__name__}")
        return False
    sent = False
    try:
        sent = bool(email_welcome(to_email=email, name=name or "", referral_code=referral_code))
    except Exception as e:
        print(f"[welcome] send failed: {type(e).__name__}")   # never break signup
    try:
        finish_notification_delivery(
            email=email, kind="welcome", dedupe_key="account",
            attempt_id=attempt_id, sent=sent,
        )
    except Exception as e:
        print(f"[welcome] could not record delivery: {type(e).__name__}")
    return sent


@app.post("/signup")
@limiter.limit("10/hour")
def signup(request: Request) -> JSONResponse:
    """Retired 24 Nov 2026. Accounts are created by Supabase sign-in, then
    /auth/ensure_user, which works only from a verified token.

    This was the July waitlist form's endpoint. No screen has called it since
    17 Aug 2026, yet it still took no token: anyone could store a name and a
    WhatsApp number against any email address, send that address a welcome
    email, and use up invite codes (docs/security/04-threat-map.md T10).
    410 rather than 404 so an old client gets a clear answer, and nothing is
    read from the body.
    """
    return JSONResponse(
        status_code=410,
        content={"error": "gone", "message": "Create an account at https://bankerai.ng/signup."},
    )


class FeedbackRequest(BaseModel):
    email: EmailStr | None = None
    page: str = Field(..., min_length=1, max_length=200)
    rating: int | None = Field(default=None, ge=1, le=10)
    comment: str = Field("", max_length=8_000)


@app.post("/feedback")
@limiter.limit("10/hour")
def feedback(request: Request, req: FeedbackRequest) -> dict:
    save_feedback(email=req.email or "", page=req.page,
                  rating=req.rating, comment=req.comment)
    return {"ok": True}


class EventRequest(BaseModel):
    email: EmailStr | None = None
    # Browser-originated analytics are intentionally separate from internal
    # billing/quota events. A caller cannot invent names such as
    # "payment_confirmed" and corrupt operational metrics.
    event_type: Literal["page_view", "cta_click"]
    event_data: str = Field("", max_length=2_000)


@app.post("/event")
@limiter.limit("60/minute")
def event(
    request: Request,
    req: EventRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    who, verified = caller_identity(authorization, str(req.email) if req.email else None)
    if req.email and not verified:
        raise HTTPException(401, detail={"error": "login_required"})
    if req.email and who != str(req.email).strip().lower():
        raise HTTPException(403, detail="event email does not match the signed-in account")
    log_event(email=who if verified and who else "", event_type=f"client_{req.event_type}",
              event_data=req.event_data)
    if verified and who:
        touch_user_activity(who)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Admin — weekly picks refresh, triggered by Vercel Cron
# ---------------------------------------------------------------------------
_REFRESH_LOCK = threading.Lock()


def _record_refresh_outcome(event_type: str, result: dict,
                            only: str, n: int) -> None:
    """Persist a privacy-safe completion marker for operational health."""
    try:
        log_event(
            email="",
            event_type=event_type,
            event_data=json.dumps({
                "only": only,
                "n": n,
                "upcoming_written": int(result.get("upcoming_written") or 0),
                "backfilled": int(result.get("backfilled") or 0),
                "error_count": len(result.get("errors") or []),
            }),
        )
    except Exception as exc:  # noqa: BLE001 - refresh must still complete
        print(f"! refresh outcome logging failed: {type(exc).__name__}")


def _perform_admin_refresh(only: str, n: int) -> dict:
    """Run one refresh. Caller owns `_REFRESH_LOCK`."""
    from nigeria.refresh import (refresh_upcoming_picks, backfill_results,
                                 backfill_internationals, backfill_from_odds_api)

    result = {"upcoming_written": 0, "backfilled": 0, "errors": []}
    if only in ("both", "backfill"):
        try:
            try:
                result["graded_internationals"] = backfill_internationals()
            except Exception as e:
                result["graded_internationals_error"] = str(e)
            # Before the CSV pass: football-data runs 3-4 days late. This also
            # refreshes the cached scores that team form reads.
            try:
                result["graded_odds_api"] = backfill_from_odds_api()
            except Exception as e:
                result["graded_odds_api_error"] = str(e)
            result["backfilled"] = backfill_results()
            # Only after BOTH sources have had a chance. Voiding before the
            # CSV pass would settle picks that were about to grade fine.
            from nigeria.refresh import void_unresolvable
            result["voided"] = void_unresolvable()
        except Exception as e:
            result["errors"].append(f"backfill: {e}")
    if only in ("both", "upcoming"):
        # Keep the national-team result ledger and rating artefact current in
        # the same scheduled run that builds picks. A failed international
        # feed is recorded but cannot replace the last good atomic snapshot;
        # domestic refresh continues and the publication gate remains closed.
        try:
            from club.international import refresh_international_data
            result["international"] = refresh_international_data()
        except Exception as e:
            result["errors"].append(f"international: {e}")
        try:
            result["upcoming_written"] = refresh_upcoming_picks(n=n)
        except Exception as e:
            result["errors"].append(f"upcoming: {e}")

    # Bust both caches so the completed refresh is visible on every picks
    # surface. warm_pick_caches itself starts a daemon and returns promptly.
    from club.top_picks import invalidate_picks_cache
    from club.multi_market_picks import invalidate_multi_market_cache
    from nigeria.h2h import invalidate_h2h_cache
    invalidate_picks_cache()
    invalidate_multi_market_cache()
    invalidate_h2h_cache()
    # Fixtures were re-fetched by the refresh, so has_fixtures may have moved.
    refresh_leagues_cache()
    result["cache_cleared"] = True
    warm_pick_caches("admin_refresh")
    result["cache_warming"] = True

    _record_refresh_outcome(
        "refresh_failed" if result["errors"] else "refresh_ok",
        result, only, n,
    )
    return result


def _background_admin_refresh(only: str, n: int) -> None:
    try:
        result = _perform_admin_refresh(only, n)
        if result["errors"]:
            print(f"! background refresh completed with {len(result['errors'])} error(s)")
    except Exception as exc:  # noqa: BLE001 - no request remains to report to
        _record_refresh_outcome("refresh_failed", {"errors": ["unexpected"]}, only, n)
        print(f"! background refresh failed: {type(exc).__name__}")
    finally:
        _REFRESH_LOCK.release()


@app.post("/admin/refresh")
@limiter.limit("5/minute")
def admin_refresh(
    request: Request,
    only: Literal["upcoming", "backfill", "both"] = "both",
    n: int = Query(20, ge=1, le=200),
    wait: bool = Query(True),
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Regenerate upcoming picks + backfill actual scores.

    Gated by the ADMIN_TOKEN env var. Called by the scheduled Next.js API route
    on Vercel Cron every day at 03:00 UTC.
    Safe to trigger manually via curl for ad-hoc refreshes.
    """
    if not _REFRESH_LOCK.acquire(blocking=False):
        body = {"ok": True, "accepted": False, "already_running": True}
        if wait:
            return JSONResponse(status_code=409, content=body)
        return JSONResponse(status_code=202, content=body)

    if not wait:
        try:
            threading.Thread(
                target=_background_admin_refresh,
                args=(only, n),
                daemon=True,
                name="daily-refresh",
            ).start()
        except Exception:
            _REFRESH_LOCK.release()
            raise
        return JSONResponse(
            status_code=202,
            content={"ok": True, "accepted": True, "only": only, "n": n},
        )

    try:
        result = _perform_admin_refresh(only, n)
    finally:
        _REFRESH_LOCK.release()

    # Synchronous/manual callers still receive the completed result and a real
    # failure status. Scheduled callers use wait=false and inspect the durable
    # refresh_ok/refresh_failed marker after the background job finishes.
    if result["errors"]:
        return JSONResponse(status_code=500, content=result)
    return result


# ---------------------------------------------------------------------------
# Current-user lookup (used by /account page)
# ---------------------------------------------------------------------------
@app.get("/me")
def me(email: str, authorization: str | None = Header(default=None)) -> dict:
    """Look up a user by their Supabase-auth email. Returns tier + referral
    info + free-tier daily quota + Coach LLM quota so the client can render
    badges and proactively surface remaining predictions and coach questions
    before the user submits."""
    # /me reports a named person's plan, quota and referral code. Answering it
    # for an unverified caller told anyone who knew an address what that
    # account pays for and how much of its allowance is left.
    who, verified = caller_identity(authorization, email)
    if not verified or not who:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required",
                    "message": "Sign in to read your account."},
        )
    email = who
    u = get_user_by_email(email)
    tier = (u.get("tier") if u else None) or ("free" if not u else "waitlist")
    is_paid = tier in PAID_TIERS
    grandfathered_until = u.get("predict_limit_exempt_until") if u else None
    grandfathered = is_paid and _future_iso(grandfathered_until)
    allowance_scope = "unlimited" if grandfathered else _predict_scope(str(tier).lower())
    # A per-league plan has no honest single "used today" figure. The
    # predictor response reports the selected league's count after each run;
    # /me reports the allowance shape without pretending all leagues share a
    # counter.
    used_today = (
        int(prediction_usage_status(identity=email, fixture_key="")["used"])
        if allowance_scope == "daily" else None
    )
    predict_limit = None if grandfathered else _predict_limit(str(tier).lower())
    coach_limit = LLM_QUOTAS.get("coach_call", {}).get(tier, 0)
    coach_used = count_events_today(email=email, event_type="coach_call")
    subscription_status = str(
        (u or {}).get("paystack_subscription_status") or ""
    ).strip().lower()
    has_recurring_subscription = bool(
        u
        and u.get("paystack_subscription_code")
        and subscription_status not in {
            "non-renewing", "cancelled", "canceled", "complete",
            "completed", "disabled",
        }
    )
    return {
        "exists":            u is not None,
        "tier":              tier,
        "tier_label":        TIER_LABEL.get(tier, "Waitlist"),
        "tier_expires_at":   u.get("tier_expires_at") if u else None,
        # Owner-only account metadata. The client uses this to avoid offering
        # "cancel renewal" to one-off/crypto customers who have no recurring
        # Paystack subscription to cancel.
        "auto_renews":       has_recurring_subscription,
        "billing_status":    (
            "past_due" if subscription_status == "attention"
            else (subscription_status or None)
        ),
        "subscription_tier": u.get("paystack_subscription_tier") if u else None,
        "referral_code":     u.get("referral_code") if u else None,
        # Versioned, numeric entitlement snapshot. Authenticated clients must
        # render and enforce the server-owned values here; parsing marketing
        # strings such as "40 picks/day" made paid access depend on copy.
        "entitlements": {
            "version": 1,
            "picks": {
                "daily_limit": TIER_PICK_LIMIT.get(
                    str(tier).lower(), TIER_PICK_LIMIT["waitlist"]
                ),
                "weekend_daily_limit": TIER_WEEKEND_PICK_LIMIT.get(
                    str(tier).lower(), TIER_PICK_LIMIT["waitlist"]
                ),
            },
            "predictor": {
                "used_today": used_today,
                "daily_limit": predict_limit,
                "scope": allowance_scope,
                "per_league_limit": (
                    predict_limit if allowance_scope == "per_league" else None
                ),
                "exempt_until": grandfathered_until if grandfathered else None,
            },
            "coach": {
                "used_today": coach_used,
                "daily_limit": coach_limit,
            },
        },
    }


@app.get("/billing/history")
def billing_history(
    authorization: str | None = Header(default=None),
    limit: int = Query(default=20, ge=1, le=50),
) -> dict:
    """Private, self-service payment history for the verified account.

    No email query parameter is accepted: the Supabase identity is the owner.
    Provider customer codes, subscription tokens and other management
    credentials never leave the server.
    """
    owner = verified_email(authorization)
    if not owner:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required",
                    "message": "Sign in to view your payment history."},
        )
    rows = payment_history_for_email(owner, limit=limit)
    return {
        "payments": [
            {
                "reference": row["provider_reference"],
                "tier": row["tier"],
                "amount_minor": int(row["amount_minor"]),
                "currency": row["currency"],
                "status": row["status"],
                "paid_at": row["paid_at"],
                "access_until": row.get("entitlement_expires_at"),
                "recurring": bool(row.get("recurring")),
            }
            for row in rows
        ],
    }


class PreferencesRequest(BaseModel):
    risk_tolerance: Literal["safe", "balanced", "aggressive"]
    favourite_leagues: list[str] = Field(default_factory=list, max_length=50)
    favourite_teams: list[str] = Field(default_factory=list, max_length=100)
    preferred_markets: list[
        Literal[
            "1x2", "double_chance", "btts", "over_under", "handicap",
            "correct_score", "accumulators",
        ]
    ] = Field(default_factory=list, max_length=7)


def _preference_owner(authorization: str | None) -> str:
    owner = verified_email(authorization)
    if not owner:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required",
                    "message": "Sign in to sync your preferences."},
        )
    return owner


@app.get("/preferences")
@limiter.limit("30/minute")
def preferences_get(
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict:
    """Return only the verified caller's account preferences."""
    owner = _preference_owner(authorization)
    return preferences_from_user(get_user_by_email(owner))


@app.put("/preferences")
@limiter.limit("20/minute")
def preferences_put(
    request: Request,
    body: PreferencesRequest,
    background_tasks: BackgroundTasks,
    authorization: str | None = Header(default=None),
) -> dict:
    """Persist bounded preferences for the verified caller only."""
    owner = _preference_owner(authorization)
    if not get_user_by_email(owner):
        bootstrap = ensure_account_from_verified_identity(
            email=owner, name=owner.split("@", 1)[0]
        )
        if bootstrap.created:
            background_tasks.add_task(
                send_welcome_once,
                email=owner,
                referral_code=bootstrap.referral_code,
            )
    normalized = normalize_preferences(body.model_dump())
    updated_at = update_user_preferences(email=owner, **normalized)
    return {"preferences": normalized, "updated_at": updated_at}


class NotificationPreferencesRequest(BaseModel):
    weekly_recap_enabled: bool = False
    match_ready_enabled: bool = False
    # None = unchanged, so an older client cannot switch it off by omission.
    picks_alert_enabled: bool | None = None
    weekly_review_enabled: bool | None = None
    result_emails_enabled: bool | None = None


def _picks_alert_available(email: str) -> bool:
    from nigeria.picks_alert import ALERT_TIERS
    user = get_user_by_email(email)
    return bool(user) and str(user.get("tier") or "").lower() in ALERT_TIERS


def _weekly_review_available(email: str) -> bool:
    from nigeria.weekly_review import REVIEW_TIERS
    user = get_user_by_email(email)
    return bool(user) and str(user.get("tier") or "").lower() in REVIEW_TIERS


@app.get("/notification-preferences")
@limiter.limit("30/minute")
def notification_preferences_get(
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict:
    """Return non-transactional email consent for the verified caller."""
    owner = _preference_owner(authorization)
    saved = notification_preferences(owner)
    return {
        **(saved or {
            "weekly_recap_enabled": False,
            "match_ready_enabled": False,
            "picks_alert_enabled": False,
            "weekly_review_enabled": False,
            "result_emails_enabled": False,
            "updated_at": None,
        }),
        # The server says who can have each paid email; the page only renders it.
        "picks_alert_available": _picks_alert_available(owner),
        "weekly_review_available": _weekly_review_available(owner),
    }


@app.put("/notification-preferences")
@limiter.limit("20/minute")
def notification_preferences_put(
    request: Request,
    body: NotificationPreferencesRequest,
    background_tasks: BackgroundTasks,
    authorization: str | None = Header(default=None),
) -> dict:
    """Change only the verified account's explicit email choices."""
    owner = _preference_owner(authorization)
    if not get_user_by_email(owner):
        bootstrap = ensure_account_from_verified_identity(
            email=owner, name=owner.split("@", 1)[0]
        )
        if bootstrap.created:
            background_tasks.add_task(
                send_welcome_once,
                email=owner,
                referral_code=bootstrap.referral_code,
            )
    from nigeria.retention import save_notification_preferences

    available = _picks_alert_available(owner)
    review_available = _weekly_review_available(owner)
    if body.picks_alert_enabled and not available:
        raise HTTPException(
            status_code=402,
            detail={"error": "tier_required",
                    "message": "Early pick alerts come with Gold and Diamond."},
        )
    if body.weekly_review_enabled and not review_available:
        raise HTTPException(
            status_code=402,
            detail={"error": "tier_required",
                    "message": "The weekly review comes with Silver, Gold and Diamond."},
        )
    saved = save_notification_preferences(
        email=owner,
        weekly_recap_enabled=body.weekly_recap_enabled,
        match_ready_enabled=body.match_ready_enabled,
        picks_alert_enabled=body.picks_alert_enabled,
        weekly_review_enabled=body.weekly_review_enabled,
        result_emails_enabled=body.result_emails_enabled,
    )
    return {**saved, "picks_alert_available": available,
            "weekly_review_available": review_available}


class FollowMatchRequest(BaseModel):
    league: str = Field(..., min_length=1, max_length=16)
    home: str = Field(..., min_length=1, max_length=100)
    away: str = Field(..., min_length=1, max_length=100)
    use_draw_boost: bool = False


@app.post("/follow-match")
@limiter.limit("30/minute")
def follow_match_post(
    request: Request,
    body: FollowMatchRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    """"Email me the result" on a prediction: the verified caller follows the
    match. The chances stored are computed here from the same model call the
    Predictor made, never taken from the browser."""
    from nigeria import result_followups as followups
    owner = _preference_owner(authorization)
    if not followups.followable(body.league):
        raise HTTPException(400, detail="Results are emailed for domestic league matches only.")
    try:
        r = predict_match(body.home, body.away, league=body.league,
                          use_draw_boost=body.use_draw_boost)
    except KeyError as e:
        raise HTTPException(404, str(e))
    followups.follow_match(email=owner, league=body.league, home=r["home"], away=r["away"],
                           p_home=r["p_home"], p_draw=r["p_draw"], p_away=r["p_away"])
    log_event(email=owner, event_type="match_followed",
              event_data=json.dumps({"league": body.league, "home": r["home"], "away": r["away"]}))
    return {"ok": True, "followed": True}


# ---------------------------------------------------------------------------
# Product updates — the newsletter surface
# ---------------------------------------------------------------------------
_UPDATES_CACHE: tuple[float, list] | None = None
_UPDATES_TTL_SEC = 300


@app.get("/announcements")
def announcements(limit: int = 30) -> dict:
    """Published product updates, newest first.

    Public and cached for five minutes. Nothing here is per-user: an update is
    the same text for everyone, and making it personal would turn a changelog
    into a profile.
    """
    global _UPDATES_CACHE
    now = time.time()
    bounded_limit = max(1, min(limit, 50))
    if _UPDATES_CACHE and now - _UPDATES_CACHE[0] < _UPDATES_TTL_SEC:
        all_rows = _UPDATES_CACHE[1]
    else:
        from nigeria.db import list_announcements
        # Cache the complete public window, then slice per request. Caching the
        # caller's limit meant the nav's `limit=1` request could shrink the
        # updates page to one item for every reader for five minutes.
        all_rows = list_announcements(limit=50)
        _UPDATES_CACHE = (now, all_rows)
    rows = all_rows[:bounded_limit]
    return {"count": len(rows), "updates": rows}


class AnnouncementRequest(BaseModel):
    slug: str = Field(
        ...,
        min_length=3,
        max_length=80,
        pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$",
    )
    title: str = Field(..., min_length=3, max_length=140)
    summary: str = Field(..., min_length=3, max_length=300)
    body: str = Field(..., min_length=3, max_length=8000)
    category: Literal["update", "feature", "fix", "coverage"] = "update"
    published_at: datetime | None = None


@app.post("/admin/announcements")
@limiter.limit("10/minute")
def admin_publish_announcement(
    request: Request,
    req: AnnouncementRequest,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Publish or revise one update. Admin-gated, keyed on slug.

    Writing goes through the admin token rather than a repo file so telling
    users what changed does not require a deploy — the note would otherwise
    always go out late, or not at all.
    """
    if req.published_at and req.published_at.utcoffset() is None:
        raise HTTPException(422, detail="published_at must include a timezone")
    published_at = (
        req.published_at.astimezone(timezone.utc).isoformat()
        if req.published_at else None
    )

    from nigeria.db import upsert_announcement
    upsert_announcement(
        slug=req.slug.strip(), title=req.title.strip(),
        summary=req.summary.strip(), body=req.body.strip(),
        category=req.category, published_at=published_at,
    )
    global _UPDATES_CACHE
    _UPDATES_CACHE = None
    return {"ok": True, "slug": req.slug.strip()}


# ---------------------------------------------------------------------------
# Pricing — founding-member window
# ---------------------------------------------------------------------------
_PRICING_CACHE: tuple[float, dict] | None = None
_PRICING_TTL_SEC = 60
from nigeria.pricing import FOUNDING_CAP as FOUNDING_CAP_VALUE


@app.get("/pricing")
def pricing() -> dict:
    """The price snapshot the pricing page renders.

    Cached for a minute. The count only ever moves on a successful payment,
    and the webhook busts this cache, so the window is a safety net rather
    than the mechanism — "X of 500 spots left" would look broken if it lagged
    a minute behind the payment the reader just made.

    Checkout does NOT use this. It reads the count live, because a cached
    count either side of the 500th signup would decide a real price.
    """
    global _PRICING_CACHE
    now = time.time()
    if _PRICING_CACHE and now - _PRICING_CACHE[0] < _PRICING_TTL_SEC:
        return _PRICING_CACHE[1]
    from nigeria.db import paid_subscriber_count
    from nigeria.pricing import public_snapshot, resolve_pricing
    # public_snapshot drops paid_subscribers and spots_left. This endpoint is
    # unauthenticated and cached, so anything it returns is published — and
    # "485 of 500 spots left" is one subtraction away from announcing how many
    # paying customers the business has.
    snap = public_snapshot(resolve_pricing(paid_subscriber_count()))
    _PRICING_CACHE = (now, snap)
    return snap


@app.get("/pricing/quote")
@limiter.limit("60/minute")
def pricing_quote(
    request: Request,
    tier: Literal["silver", "gold", "diamond"],
    email: str,
    authorization: str | None = Header(default=None),
) -> dict:
    """What THIS caller will actually be charged for `tier`.

    Separate from /pricing because the public snapshot is cached and shared,
    and a grandfathered member's rate is neither. The subscribe page needs the
    real number: showing a founding member the ₦3,000 list price when checkout
    is about to charge them ₦1,500 is a worse bug than showing nothing.

    Authenticated, and only ever about the caller's own account — the same
    ownership rule the payment endpoints use, because a quote reveals whether
    an address is a paying member and at what rate.
    """
    owner = _require_payment_owner(authorization, email)
    from nigeria.db import locked_price_for, paid_subscriber_count
    from nigeria.pricing import WEEK_PASS_DAYS, plan_def, price_for_user, week_price

    locked = locked_price_for(owner, tier)
    count = paid_subscriber_count()
    amount = price_for_user(tier, count, locked)
    plan = plan_def(tier)
    week_amount = week_price(tier, count)
    return {
        "tier": tier,
        "amount_naira": amount,
        "list_price": plan["list_price"],
        "founding_price": plan["founding_price"],
        "grandfathered": locked is not None and amount == locked and amount < plan["list_price"],
        "founding_open": count < FOUNDING_CAP_VALUE,
        # Null when this plan has no Week Pass on sale. The same function
        # decides the checkout amount, so the quote cannot disagree with it.
        "week_pass": (
            {"amount_naira": week_amount, "days": WEEK_PASS_DAYS}
            if week_amount is not None else None
        ),
    }


def _maybe_alert_founding(count: int) -> None:
    """Tell the owner when the founding window is nearly, or actually, closed.

    Fires from the payment paths, which is the only place the count moves.
    One-shot per threshold: the webhook runs on every payment, so without the
    event-log guard the 500th member would be announced again on the 501st and
    on every payment after that.

    Never fatal, and deliberately silent about failures beyond a log line — an
    alert that cannot send must not turn a customer's successful payment into
    an error.
    """
    try:
        from nigeria.db import event_exists, log_event
        from nigeria.email import send_founding_cap_alert
        from nigeria.pricing import FOUNDING_CAP, FOUNDING_WARN_AT

        if count >= FOUNDING_CAP:
            key, reached = "founding_cap_reached", True
        elif count >= FOUNDING_WARN_AT:
            key, reached = "founding_cap_warning", False
        else:
            return
        if event_exists(key):
            return
        # Log first. If the send throws after delivering, a retry would send a
        # second copy; logging first means the worst case is a missed alert
        # that the count still makes obvious, rather than repeated mail.
        log_event(email="", event_type=key,
                  event_data=f'{{"count":{count},"cap":{FOUNDING_CAP}}}')
        send_founding_cap_alert(count=count, cap=FOUNDING_CAP, reached=reached)
    except Exception as e:                          # noqa: BLE001 - never fatal
        print(f"! [pricing] founding alert failed: {e}")


def _bust_pricing_cache() -> None:
    global _PRICING_CACHE
    _PRICING_CACHE = None


# ---------------------------------------------------------------------------
# Paystack subscriptions
# ---------------------------------------------------------------------------
def _require_payment_owner(authorization: str | None, claimed_email: str) -> str:
    """Return the authenticated account email for payment operations."""
    owner, verified = caller_identity(authorization, claimed_email)
    if not verified or not owner:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required", "message": "Sign in before making or verifying a payment."},
        )
    if owner != claimed_email.strip().lower():
        raise HTTPException(403, detail="payment email does not match the signed-in account")
    return owner


class SubscribeRequest(BaseModel):
    email: EmailStr
    tier: Literal["silver", "gold", "diamond"]
    callback_url: str = Field(
        ..., min_length=10, max_length=500, pattern=r"^https?://",
        description="Full URL to send Paystack's post-payment redirect",
    )
    referred_by: str | None = Field(default=None, max_length=64)
    # True  → Paystack subscription, auto-renews monthly, CARD ONLY.
    # False → one-off charge for the same amount; card, bank transfer and USSD
    #         are all offered. Defaults to the recurring behaviour so any
    #         client that predates this field keeps working unchanged.
    recurring: bool = True
    # "week" buys a 7-day Week Pass: one-off only, Silver or Gold only, priced
    # by nigeria.pricing.week_price(). "month" is every plan as before.
    duration: Literal["month", "week"] = "month"


def _retire_failed_renewal(*, intent: dict | None, email: str) -> None:
    """After a one-off payment that replaced a failed renewal, disable the old
    subscription. Best effort: a provider failure stays pending for the sweep."""
    if not intent or bool(intent.get("recurring")) or not intent.get("replaces_subscription_code"):
        return
    try:
        from nigeria.subscriptions import retire_failed_subscription_after_one_off
        if retire_failed_subscription_after_one_off(intent_reference=str(intent["reference"])):
            log_event(email=email, event_type="failed_renewal_replaced_by_one_off",
                      event_data=f'reference={intent["reference"]}')
    except Exception as e:
        print(f"! [paystack] failed-renewal retirement pending: {type(e).__name__}")
        log_event(email=email, event_type="subscription_replacement_pending",
                  event_data=f'reference={intent.get("reference", "")};error={type(e).__name__}')


def _process_subscription_replacement(*, intent: dict | None,
                                      subscription_code: str,
                                      email: str) -> None:
    """Best-effort retirement of the old plan after the new one exists.

    Payment settlement must still return success if Paystack's cancellation
    endpoint is temporarily unavailable.  The intent retains both codes and
    ``replacement_status=pending`` for the maintenance retry path.
    """
    if not intent or not bool(intent.get("recurring")) or not subscription_code:
        return
    try:
        from nigeria.subscriptions import complete_subscription_replacement
        changed = complete_subscription_replacement(
            intent_reference=str(intent["reference"]),
            new_subscription_code=subscription_code,
        )
        if changed:
            log_event(
                email=email,
                event_type="subscription_replacement_completed",
                event_data=f'reference={intent["reference"]}',
            )
    except Exception as e:
        print(f"! [paystack] subscription replacement pending: {type(e).__name__}")
        log_event(
            email=email,
            event_type="subscription_replacement_pending",
            event_data=f'reference={intent.get("reference", "")};error={type(e).__name__}',
        )


# How long a checkout start can be replayed by its Idempotency-Key. A retry
# after a dropped connection lands within seconds. Fifteen minutes also covers
# a phone that slept on the payment page and resent on wake.
CHECKOUT_IDEMPOTENCY_WINDOW_SECONDS = 15 * 60
# A claim with no stored response after this long belongs to a request that
# died mid-flight. Every provider call on these paths times out at 15s, so a
# live request is never this old.
CHECKOUT_IDEMPOTENCY_LEASE_SECONDS = 120


def _idempotent_checkout(*, route: str, owner: str, key: str | None,
                         req: BaseModel, start) -> dict:
    """Run ``start()`` at most once per (owner, route, Idempotency-Key).

    A double tap, a retry after a dropped connection, or the same request
    landing on two replicas must not open a second Paystack transaction or
    issue a second deposit address. The first successful body is stored and
    handed back to every repeat inside the window. The same key with a
    different body is a client bug and gets 409, never someone else's
    checkout. A failure is never stored: the claim is released so a retry
    with the same key starts a fresh attempt.

    No key means the behaviour every client had before this existed.
    """
    if key is None or not key.strip():
        return start()
    try:
        canonical = str(uuid.UUID(key.strip()))
    except ValueError:
        raise HTTPException(400, detail="Idempotency-Key must be a UUID.")
    key_hash = hashlib.sha256(f"{route}\n{owner}\n{canonical}".encode()).hexdigest()
    fingerprint = hashlib.sha256(
        _json.dumps(req.model_dump(mode="json"), sort_keys=True).encode()
    ).hexdigest()

    claim = claim_checkout_idempotency_key(
        key_hash=key_hash, email=owner, route=route, fingerprint=fingerprint,
        window_seconds=CHECKOUT_IDEMPOTENCY_WINDOW_SECONDS,
        lease_seconds=CHECKOUT_IDEMPOTENCY_LEASE_SECONDS,
    )
    if claim["state"] == "replay":
        return claim["response"]
    if claim["state"] == "conflict":
        raise HTTPException(
            409,
            detail="This payment attempt was already used for a different plan. Start the payment again.",
        )
    if claim["state"] == "in_progress":
        raise HTTPException(
            409,
            detail="This payment is still being set up. Wait a moment and try again.",
        )

    try:
        response = start()
    except BaseException:
        release_checkout_idempotency_key(key_hash)
        raise
    try:
        complete_checkout_idempotency_key(key_hash, response)
    except Exception as e:
        # The checkout exists and the customer needs its URL. Without the
        # stored body a retry waits out the lease and then starts another.
        print(f"! [checkout] idempotency response not stored: {type(e).__name__}")
    return response


@app.post("/subscribe/checkout")
@limiter.limit("10/minute")
def subscribe_checkout(
    request: Request,
    req: SubscribeRequest,
    authorization: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None),
) -> dict:
    """Kick off a Paystack subscription. Returns the hosted checkout URL for
    the client to redirect the user to. Called from web/app/subscribe/[tier]."""
    owner = _require_payment_owner(authorization, str(req.email))
    return _idempotent_checkout(
        route="/subscribe/checkout", owner=owner, key=idempotency_key, req=req,
        start=lambda: _start_paystack_checkout(req, owner),
    )


def _start_paystack_checkout(req: SubscribeRequest, owner: str) -> dict:
    if not paystack_configured():
        raise HTTPException(500, detail="Paystack not configured on server")

    week_pass = req.duration == "week"
    if week_pass:
        from nigeria.pricing import WEEK_PASS
        if req.recurring:
            raise HTTPException(400, detail="A Week Pass is paid once and cannot auto-renew.")
        if req.tier not in WEEK_PASS:
            raise HTTPException(400, detail=f"There is no Week Pass for {req.tier.title()}.")

    # Make sure the user exists in our own DB before the payment lands.
    ensure_account_from_verified_identity(email=owner)

    # A stored subscription is never overwritten blindly.  Confirm its real
    # provider state before opening another recurring checkout; this also
    # catches legacy customers who somehow acquired more than one active
    # subscription and stops the situation getting worse.
    replacement_code: str | None = None
    account = get_user_by_email(owner) or {}

    # A Week Pass adds 7 days to a running pass on the same plan. On a
    # different plan it would replace access the customer has already paid
    # for (Gold until the 30th becoming Silver until the 14th), so it is
    # refused rather than sold.
    current_tier = str(account.get("tier") or "").lower()
    if (week_pass and current_tier in PAID_TIERS and current_tier != req.tier
            and _future_iso(account.get("tier_expires_at"))):
        until = str(account.get("tier_expires_at"))[:10]
        raise HTTPException(
            409,
            detail=(f"You already have {current_tier.title()} until {until}. "
                    f"A {req.tier.title()} Week Pass can start after that."),
        )

    current_code = str(account.get("paystack_subscription_code") or "").strip()
    customer_code = str(account.get("paystack_customer_code") or "").strip()
    if current_code or customer_code:
        try:
            from nigeria.subscriptions import (
                customer_subscriptions, customer_subscriptions_by_customer,
                subscription_code, subscription_status, will_charge_again,
            )
            provider_subscriptions = (
                customer_subscriptions(current_code, expected_email=owner)
                if current_code else
                customer_subscriptions_by_customer(customer_code, expected_email=owner)
            )
            chargeable = [s for s in provider_subscriptions if will_charge_again(s)]
        except Exception as e:
            print(f"! [paystack] active subscription check failed: {type(e).__name__}")
            raise HTTPException(
                502,
                detail="We could not verify your current subscription. No new payment was started.",
            )

        if len(chargeable) > 1:
            raise HTTPException(
                409,
                detail="More than one active renewal was found. Contact support before starting another payment.",
            )
        if chargeable:
            active = chargeable[0]
            active_code = subscription_code(active)
            plan = active.get("plan") or {}
            active_plan_code = str(
                plan.get("plan_code") if isinstance(plan, dict) else plan
            ).strip()
            active_tier = next(
                (name for name in ("silver", "gold", "diamond")
                 if active_plan_code in {
                     TIER_PLAN_CODE.get(name), TIER_PLAN_CODE_LIST.get(name),
                 }),
                str(account.get("tier") or ""),
            )
            # A failed renewal (`attention`) may be replaced by a one-off
            # payment: transfer or USSD is often how a declined card becomes a
            # paying customer again. The old subscription is disabled once the
            # one-off payment settles, so the card is not charged twice.
            if not req.recurring and subscription_status(active) != "attention":
                raise HTTPException(
                    409,
                    detail="Cancel your current renewal before starting a one-off payment.",
                )
            # A healthy same-tier subscription must not be duplicated. An
            # `attention` subscription is different: Paystack will not retry
            # its failed invoice this cycle, so a customer-initiated checkout
            # is the immediate recovery path. The old code is retired only
            # after the replacement payment succeeds.
            if active_tier == req.tier and subscription_status(active) != "attention":
                raise HTTPException(
                    409,
                    detail=f"Your {req.tier.title()} subscription already renews automatically.",
                )
            replacement_code = active_code

    # Price is decided here, from the LIVE spot count and whatever this member
    # is already locked at. The browser sends a plan id and nothing else — an
    # amount from the client is an amount the client can edit.
    from nigeria.db import paid_subscriber_count, locked_price_for
    from nigeria.pricing import ONE_OFF_DAYS, WEEK_PASS_DAYS, price_for_user, week_price
    from nigeria.paystack import PlanNotConfigured

    if week_pass:
        # No founding rate applies to a pass, so a member's locked monthly
        # price is not consulted. None means no pass price is approved for
        # the current window: refuse, never guess.
        week_amount = week_price(req.tier, paid_subscriber_count())
        if week_amount is None:
            raise HTTPException(503, detail="The Week Pass is not available right now.")
        amount_naira = week_amount
        duration_days = WEEK_PASS_DAYS
    else:
        locked = locked_price_for(owner, req.tier)
        amount_naira = price_for_user(req.tier, paid_subscriber_count(), locked)
        duration_days = ONE_OFF_DAYS
    reference = "bai-" + secrets.token_hex(16)

    from nigeria.db import (
        complete_payment_checkout_reservation, create_payment_intent,
        get_payment_intent, mark_payment_intent,
        release_payment_checkout_reservation, reserve_payment_checkout,
    )
    reservation = reserve_payment_checkout(
        reference=reference, email=owner, tier=req.tier, recurring=req.recurring,
    )
    if not reservation["acquired"]:
        # The open checkout's amount was fixed when it was created, so only
        # the same product may resume it. A monthly link handed back to a
        # Week Pass request would charge ₦1,500 for what was shown as ₦500.
        held = get_payment_intent(str(reservation["reference"])) or {}
        same_checkout = (
            reservation["tier"] == req.tier
            and bool(reservation["recurring"]) == bool(req.recurring)
            and int(held.get("duration_days") or ONE_OFF_DAYS) == duration_days
        )
        if same_checkout and reservation.get("authorization_url"):
            return {
                "authorization_url": reservation["authorization_url"],
                "reference": reservation["reference"],
                "access_code": reservation.get("access_code"),
                "resumed": True,
            }
        raise HTTPException(
            409,
            detail="Another payment checkout is already in progress for this account.",
        )

    try:
        create_payment_intent(
            reference=reference,
            email=owner,
            tier=req.tier,
            amount_minor=amount_naira * 100,
            currency="NGN",
            recurring=req.recurring,
            replaces_subscription_code=replacement_code,
            duration_days=duration_days,
        )
    except Exception:
        release_payment_checkout_reservation(reference)
        raise

    try:
        data = initialize_transaction(
            email=owner,
            tier=req.tier,
            callback_url=req.callback_url,
            referred_by=req.referred_by,
            recurring=req.recurring,
            amount_naira=amount_naira,
            reference=reference,
        )
    except PlanNotConfigured as e:
        mark_payment_intent(reference, "failed")
        release_payment_checkout_reservation(reference)
        # Founding pricing closed and nobody created the list-price plan. The
        # alternative to this 503 is billing the founding rate for ever.
        raise HTTPException(503, detail=str(e))
    except Exception as e:
        mark_payment_intent(reference, "failed")
        release_payment_checkout_reservation(reference)
        print(f"! [paystack] checkout initialization failed: {type(e).__name__}")
        raise HTTPException(502, detail="Payment checkout could not be started. Please try again.")

    if str(data.get("reference") or "") != reference:
        mark_payment_intent(reference, "failed")
        release_payment_checkout_reservation(reference)
        raise HTTPException(502, detail="Payment checkout returned an invalid reference.")

    complete_payment_checkout_reservation(
        reference=reference,
        authorization_url=str(data["authorization_url"]),
        access_code=data.get("access_code"),
    )

    log_event(
        email=owner,
        event_type="paystack_checkout_initiated",
        event_data=f'{{"tier":"{req.tier}","reference":"{data.get("reference","")}",'
                   f'"recurring":{str(req.recurring).lower()},"days":{duration_days}}}',
    )

    return {
        "authorization_url": data["authorization_url"],
        "reference":         data["reference"],
        "access_code":       data.get("access_code"),
    }


@app.get("/subscribe/verify")
@limiter.limit("30/minute")
def subscribe_verify(
    request: Request,
    reference: str,
    email: str,
    authorization: str | None = Header(default=None),
) -> dict:
    """Client-side fallback if the webhook is delayed. Idempotent — safe to
    call multiple times; only flips the tier the first time payment is
    genuinely `success`."""
    verified_email_for_payment = _require_payment_owner(authorization, email)
    if not paystack_configured():
        raise HTTPException(500, detail="Paystack not configured on server")
    try:
        data = verify_transaction(reference)
    except Exception as e:
        print(f"! [paystack] verification failed: {type(e).__name__}")
        raise HTTPException(502, detail="Payment verification is temporarily unavailable.")

    status = data.get("status", "").lower()
    if status != "success":
        return {"paid": False, "status": status, "tier": None}

    from nigeria.db import get_payment_intent, fulfill_paystack_payment
    from nigeria.pricing import plan_def, price_paid_at, settled_amount_covers

    intent = get_payment_intent(reference)
    if not intent:
        # A browser-visible reference is not an order. Only a reference we
        # created and bound to an account, tier, currency and amount can grant
        # access. Automatic renewals are handled by the signed webhook path.
        raise HTTPException(409, detail="payment reference was not created by this account")
    if intent["email"] != verified_email_for_payment:
        raise HTTPException(403, detail="payment belongs to a different account")

    customer = data.get("customer") or {}
    paystack_email = str(customer.get("email") or "").strip().lower()
    if paystack_email != verified_email_for_payment:
        raise HTTPException(403, detail="payment belongs to a different account")
    if str(data.get("reference") or "") != reference:
        raise HTTPException(409, detail="provider reference did not match the checkout")

    amount_minor = int(data.get("amount") or 0)
    currency = str(data.get("currency") or "").upper()
    expected_minor = int(intent["amount_minor"])
    if (
        not settled_amount_covers(
            expected_minor=expected_minor,
            settled_minor=amount_minor,
        )
        or currency != intent["currency"]
    ):
        raise HTTPException(402, detail="settled amount or currency did not match the checkout")

    tier = intent["tier"]
    # Lock the product price from the server-owned intent, not Paystack's
    # customer-facing total, which may include its processing fee.
    locked = price_paid_at(tier, expected_minor // 100)
    subscription_code = (
        data.get("subscription_code")
        or (data.get("subscription") or {}).get("subscription_code")
    )
    result = fulfill_paystack_payment(
        reference=reference,
        email=verified_email_for_payment,
        tier=tier,
        amount_minor=amount_minor,
        currency=currency,
        paid_at=str(data.get("paid_at") or data.get("paidAt") or ""),
        customer_code=customer.get("customer_code"),
        subscription_code=subscription_code,
        intent_reference=reference,
        locked_price_naira=locked,
        founding=locked < plan_def(tier)["list_price"],
    )
    if subscription_code:
        _process_subscription_replacement(
            intent=intent,
            subscription_code=str(subscription_code),
            email=verified_email_for_payment,
        )
    else:
        _retire_failed_renewal(intent=intent, email=verified_email_for_payment)
    _bust_pricing_cache()
    from nigeria.db import paid_subscriber_count as _count
    _maybe_alert_founding(_count())
    return {
        "paid": True,
        "status": status,
        "tier": tier,
        "amount": amount_minor,
        "expires_at": result["expires_at"],
        # What the buyer chose at checkout, so the page never tells somebody
        # who paid once that they will be charged again.
        "recurring": bool(intent.get("recurring")),
        "replayed": not result["applied"],
    }


class RenewalLookupUnavailable(Exception):
    """Paystack could not be asked about a subscription; retry later."""


def _paystack_field(obj, key: str) -> str:
    """Paystack sends nested objects in some payloads and bare codes in others."""
    if isinstance(obj, dict):
        return str(obj.get(key) or "").strip()
    return str(obj or "").strip()


def _check_paystack_renewal(
    *, email: str, tier: str, plan_code: str, sub_code: str, amount_minor: int,
    customer_code: str = "",
) -> tuple[str | None, str, int | None]:
    """Decide whether a charge with no checkout intent is this account's renewal.

    Returns (rejection reason or None, subscription code, expected minor amount).

    Paystack's charge.success for an automatic renewal usually carries the plan
    but not the subscription code (that arrives on invoice.* events), so a
    missing code is resolved with Paystack: the subscription stored on the
    account must belong to this customer and be on the charged plan. An
    account whose code was never stored, or was cleared when the customer
    cancelled after being charged, is matched against the customer's own
    Paystack subscriptions on the charged plan, and only while the account is
    not on a different paid plan.
    """
    from nigeria.pricing import plan_def, settled_amount_covers

    no_match = "renewal did not match the active subscription"
    user = get_user_by_email(email)
    if not user:
        return no_match, sub_code, None
    stored = str(user.get("paystack_subscription_code") or "").strip()
    if stored and sub_code and sub_code != stored:
        return no_match, sub_code, None

    current = str(user.get("tier") or "")
    tier_known = (
        current == tier
        or (current in {"free", "waitlist"} and user.get("paystack_subscription_tier") == tier)
    )
    if stored and sub_code and tier_known:
        resolved = stored
    else:
        from nigeria.paystack import fetch_subscription
        from nigeria.subscriptions import customer_subscriptions_by_customer
        try:
            if stored:
                found = [fetch_subscription(stored)]
            elif customer_code and current in {"free", "waitlist", tier}:
                found = customer_subscriptions_by_customer(customer_code, expected_email=email)
            else:
                found = []
        except Exception as exc:
            print(f"! [paystack] renewal subscription lookup failed: {type(exc).__name__}")
            raise RenewalLookupUnavailable() from exc
        resolved = ""
        for item in found:
            code = _paystack_field(item.get("subscription_code"), "subscription_code") or stored
            owner = _paystack_field(item.get("customer"), "email").lower()
            on_plan = _paystack_field(item.get("plan"), "plan_code")
            if (owner == email and plan_code and on_plan == plan_code
                    and (not sub_code or code == sub_code)):
                resolved = code
                break
        if not resolved:
            return no_match, sub_code, None

    plan = plan_def(tier)
    expected_naira = (
        plan["founding_price"]
        if plan_code == TIER_PLAN_CODE.get(tier)
        else plan["list_price"]
    )
    expected_minor = expected_naira * 100
    if not settled_amount_covers(expected_minor=expected_minor, settled_minor=amount_minor):
        return "renewal amount did not match the configured plan", resolved, None
    return None, resolved, expected_minor


@app.post("/subscribe/webhook")
async def subscribe_webhook(request: Request) -> dict:
    """Receives Paystack webhook events. Signature-verified with the account
    secret key. Full subscription lifecycle:

      charge.success           → extend tier + set expiry to now + 32 days
      subscription.create      → log the sub code so we can cancel later
      subscription.not_renew   → user cancelled — access lives until expiry
      subscription.disable     → provider stopped future billing; paid access
                                 lives until expiry then auto-downgrades
      invoice.payment_failed   → mark the renewal as needing action, retain the
                                 recovery code and notify the customer once
      invoice.create           → new renewal invoice — log for observability
    """
    import json

    declared = int(request.headers.get("content-length") or 0)
    if declared > 1_000_000:
        raise HTTPException(413, detail="webhook body too large")
    body = await request.body()
    if len(body) > 1_000_000:
        raise HTTPException(413, detail="webhook body too large")
    signature = request.headers.get("x-paystack-signature", "")
    if not verify_webhook_signature(body, signature):
        raise HTTPException(401, detail="invalid webhook signature")

    try:
        event = json.loads(body.decode("utf-8"))
    except Exception:
        raise HTTPException(400, detail="malformed json")

    event_type = str(event.get("event") or "")
    data = event.get("data") or {}
    customer = data.get("customer") or {}
    email = str(customer.get("email") or "").strip().lower()
    reference = str(data.get("reference") or "").strip()
    sub_code = str(
        data.get("subscription_code")
        or (data.get("subscription") or {}).get("subscription_code")
        or ""
    ).strip()
    plan_object = data.get("plan_object") or data.get("plan") or {}
    plan_code = plan_object.get("plan_code") if isinstance(plan_object, dict) else plan_object
    plan_code = str(plan_code or "").strip()
    tier_from_plan = next(
        (t for t in ("silver", "gold", "diamond")
         if plan_code and plan_code in {TIER_PLAN_CODE.get(t), TIER_PLAN_CODE_LIST.get(t)}),
        None,
    )

    from nigeria.db import record_payment_event, finish_payment_event
    payload_hash = hashlib.sha256(body).hexdigest()
    invoice_object = data.get("invoice") or {}
    invoice_code = str(
        data.get("invoice_code")
        or (invoice_object.get("invoice_code") if isinstance(invoice_object, dict) else "")
        or ""
    ).strip()
    event_identity = (
        reference
        or invoice_code
        or (sub_code if event_type.startswith("subscription.") else "")
        or payload_hash[:32]
    )
    event_key = f"paystack:{event_type}:{event_identity}"
    from nigeria.db import payment_event_processed
    already_processed = payment_event_processed(event_key)
    record_payment_event(
        event_key=event_key,
        provider="paystack",
        event_type=event_type,
        provider_reference=reference or None,
        user_email=email or None,
        payload_hash=payload_hash,
    )

    log_event(
        email=email or "",
        event_type=f"paystack_webhook_{event_type}",
        event_data=json.dumps({
            "reference": reference,
            "plan": plan_code,
            "amount": data.get("amount"),
            "status": data.get("status"),
            "sub_code": sub_code,
        })[:2000],
    )

    if event_type == "charge.success":
        from nigeria.db import get_payment_intent, fulfill_paystack_payment
        from nigeria.pricing import plan_def, price_paid_at, settled_amount_covers

        intent = get_payment_intent(reference) if reference else None
        amount_minor = int(data.get("amount") or 0)
        currency = str(data.get("currency") or "").upper()
        tier = intent["tier"] if intent else tier_from_plan
        expected_minor = int(intent["amount_minor"]) if intent else None

        rejection = None
        if not reference or not email or not tier:
            rejection = "missing authoritative payment identity"
        elif currency != "NGN":
            rejection = "currency did not match NGN"
        elif intent:
            if (
                intent["email"] != email
                or not settled_amount_covers(
                    expected_minor=expected_minor,
                    settled_minor=amount_minor,
                )
                or intent["currency"] != currency
            ):
                rejection = "settled facts did not match checkout intent"
        else:
            # No checkout intent is valid only for a Paystack-generated
            # automatic renewal. Bind it to the subscription already stored
            # on this account and to the configured provider plan.
            try:
                rejection, sub_code, expected_minor = _check_paystack_renewal(
                    email=email, tier=tier, plan_code=plan_code,
                    sub_code=sub_code, amount_minor=amount_minor,
                    customer_code=str(customer.get("customer_code") or ""),
                )
            except RenewalLookupUnavailable:
                # Leave the event unfinished and answer 5xx so Paystack
                # redelivers; a transient lookup failure must not cost a
                # paying customer the month they were charged for.
                raise HTTPException(503, detail="subscription lookup unavailable")

        if rejection:
            log_event(
                email=email,
                event_type="paystack_payment_rejected",
                event_data=json.dumps({"reference": reference, "reason": rejection})[:2000],
            )
            finish_payment_event(event_key)
            return {"ok": True, "ignored": rejection}

        # Bind grandfathering to the configured product price. The settled
        # total may be higher solely because Paystack passed its fee through.
        locked = price_paid_at(tier, int(expected_minor) // 100)
        try:
            result = fulfill_paystack_payment(
                reference=reference,
                email=email,
                tier=tier,
                amount_minor=amount_minor,
                currency=currency,
                paid_at=str(data.get("paid_at") or data.get("paidAt") or ""),
                customer_code=customer.get("customer_code"),
                subscription_code=sub_code or None,
                intent_reference=reference if intent else None,
                locked_price_naira=locked,
                founding=locked < plan_def(tier)["list_price"],
            )
        except ValueError as exc:
            finish_payment_event(event_key, error=str(exc))
            return {"ok": True, "ignored": "payment facts conflicted with the ledger"}

        if sub_code and intent:
            _process_subscription_replacement(
                intent=intent,
                subscription_code=sub_code,
                email=email,
            )
        elif intent:
            _retire_failed_renewal(intent=intent, email=email)

        finish_payment_event(event_key)
        _bust_pricing_cache()
        from nigeria.db import paid_subscriber_count as _count
        _maybe_alert_founding(_count())
        if result["applied"]:
            # Payment-confirmed email — never break the webhook if SMTP is down.
            try:
                amount_display = f"₦{amount_minor // 100:,}" if amount_minor else "₦—"
                email_payment_confirmed(
                    to_email=email, tier=tier, method="paystack",
                    amount_display=amount_display, expires_at=result["expires_at"],
                    auto_renews=bool(sub_code),
                )
            except Exception as e:
                print(f"[webhook] payment-confirmed email failed: {e}")
        return {
            "ok": True,
            "action": "tier_extended" if result["applied"] else "payment_replayed",
            "tier": tier,
            "expires_at": result["expires_at"],
        }

    # Subscription created (fires alongside first charge.success). Just record
    # the subscription code so we can cancel it later — don't touch tier here.
    if event_type == "subscription.create" and email:
        # Provider redeliveries are expected.  This event has no payment facts
        # with which to establish ordering, so replaying its mutation could
        # restore an older subscription after a later plan change.
        if already_processed:
            return {"ok": True, "action": "subscription_replayed", "sub_code": sub_code}
        if sub_code:
            from nigeria.db import (
                latest_recurring_intent_for_subscription,
                record_paystack_subscription_create,
            )
            intent = (
                latest_recurring_intent_for_subscription(
                    email=email,
                    tier=tier_from_plan,
                    subscription_code=sub_code,
                )
                if tier_from_plan else None
            )
            # charge.success is the authoritative event that may replace an
            # existing subscription pointer.  subscription.create can fill a
            # missing pointer or confirm the same one, but has no ordering
            # facts.  The database performs the comparison and mutation in
            # one conditional UPDATE, so a concurrent newer charge cannot be
            # overwritten between a route-level read and write.
            recorded = record_paystack_subscription_create(
                email=email,
                subscription_code=sub_code,
                customer_code=customer.get("customer_code"),
                subscription_tier=tier_from_plan,
            )
            if recorded:
                if intent:
                    _process_subscription_replacement(
                        intent=intent,
                        subscription_code=sub_code,
                        email=email,
                    )
            else:
                log_event(
                    email=email,
                    event_type="paystack_unmatched_subscription_create",
                    event_data=f"event={event_key}",
                )
        finish_payment_event(event_key)
        return {"ok": True, "action": "subscription_recorded", "sub_code": sub_code}

    # Cancellation or completed subscription. Access persists until `tier_expires_at`;
    # the /admin/sweep_expired_subs cron does the actual downgrade later so
    # users keep what they've paid for.
    if event_type in ("subscription.not_renew", "subscription.disable"):
        user = get_user_by_email(email) if email else None
        if user and sub_code and user.get("paystack_subscription_code") == sub_code:
            update_user_tier(
                email=email,
                tier=str(user.get("tier") or "free"),
                clear_subscription_code=True,
                paystack_subscription_status=(
                    "non-renewing" if event_type == "subscription.not_renew" else "disabled"
                ),
                clear_subscription_tier=True,
                clear_paystack_failure=True,
            )
        finish_payment_event(event_key)
        return {"ok": True, "action": "cancellation_noted", "email": email}

    # A failed invoice is not retried in the same billing cycle. Preserve the
    # paid entitlement until its existing expiry, retain the subscription code
    # for secure card management/cancellation, and ask the customer to act.
    if event_type == "invoice.payment_failed":
        user = get_user_by_email(email) if email else None
        matches_current_subscription = bool(
            user
            and sub_code
            and user.get("paystack_subscription_code") == sub_code
        )
        if matches_current_subscription:
            failure_tier = tier_from_plan or str(user.get("tier") or "")
            if failure_tier not in PAID_TIERS:
                failure_tier = str(user.get("paystack_subscription_tier") or "")
            update_user_tier(
                email=email,
                tier=str(user.get("tier") or "free"),
                paystack_subscription_status="attention",
                paystack_subscription_tier=(failure_tier if failure_tier in PAID_TIERS else None),
                paystack_last_failure_at=datetime.now(timezone.utc).isoformat(),
            )
            if not already_processed and failure_tier in PAID_TIERS:
                try:
                    email_subscription_payment_failed(
                        to_email=email,
                        tier=failure_tier,
                        access_until=user.get("tier_expires_at"),
                    )
                except Exception as exc:
                    print(f"[webhook] payment-failed email failed: {type(exc).__name__}")
            finish_payment_event(event_key)
            return {"ok": True, "action": "payment_action_required", "email": email}
        log_event(
            email=email,
            event_type="paystack_payment_failure_ignored",
            event_data=f"event={event_key};reason=subscription_mismatch",
        )
        finish_payment_event(event_key)
        return {"ok": True, "action": "failure_ignored", "email": email}

    finish_payment_event(event_key)
    return {"ok": True, "action": "no_op", "event": event_type}


# ---------------------------------------------------------------------------
# USDT tier (CryptAPI) — Nigerians hedge NGN volatility with stablecoins,
# so we accept USDT-TRC20 as an alternative to Paystack. CryptAPI generates
# a unique deposit address per subscription and forwards funds to our wallet.
# ---------------------------------------------------------------------------
class CryptoCheckoutRequest(BaseModel):
    email: EmailStr
    tier: Literal["silver", "gold", "diamond"]
    # Which network the customer is sending from. Optional so existing
    # clients keep working; omitted means the first enabled chain.
    coin: str | None = None


@app.post("/subscribe/crypto/checkout")
@limiter.limit("10/minute")   # payment creation calls CryptAPI, keep bounded
def crypto_checkout(
    request: Request,
    req: CryptoCheckoutRequest,
    authorization: str | None = Header(default=None),
    idempotency_key: str | None = Header(default=None),
) -> dict:
    """Create a USDT-TRC20 deposit address for a new subscription. Returns
    the address + expected amount + QR code URL. Client displays these and
    polls /subscribe/crypto/status/{id} until confirmed."""
    owner = _require_payment_owner(authorization, str(req.email))
    return _idempotent_checkout(
        route="/subscribe/crypto/checkout", owner=owner, key=idempotency_key,
        req=req, start=lambda: _start_crypto_checkout(req, owner),
    )


def _start_crypto_checkout(req: CryptoCheckoutRequest, owner: str) -> dict:
    if not cryptapi_configured():
        raise HTTPException(500, detail="Crypto payments not configured on server")
    amount = TIER_PRICES_USDT.get(req.tier)
    if amount is None:
        raise HTTPException(400, detail=f"Unknown tier: {req.tier}")

    # Which network the customer is paying on. Validated against the enabled
    # list rather than trusted, because the coin string is put straight into
    # the CryptAPI URL that issues the deposit address.
    from nigeria.cryptapi import resolve_coin, coin_label, unpayable_reason
    try:
        coin = resolve_coin(req.coin)
    except ValueError as e:
        raise HTTPException(400, detail=str(e))

    # Refuse rather than create an address that can never settle.
    #
    # CryptAPI enforces a per-chain minimum transaction. Below it, a deposit
    # address is still issued and the payment page still polls — for ever.
    # Six users spent eight attempts on exactly that before anyone reported
    # it, because nothing anywhere said the amount was impossible. The check
    # is per-chain: the same tier can be payable on one network and not on
    # another, which is the whole reason more than one is offered.
    reason = unpayable_reason(float(amount), coin)
    if reason:
        raise HTTPException(
            503, detail=f"{coin_label(coin)} is unavailable for this tier. {reason}")

    # Ensure the user exists in our DB before their payment lands, so the
    # callback can flip their tier without a race against signup.
    ensure_account_from_verified_identity(email=owner)

    payment_id = uuid.uuid4().hex[:24]
    nonce = crypto_new_nonce()
    try:
        addr = crypto_create_address(payment_id=payment_id, nonce=nonce, coin=coin)
    except Exception as e:
        print(f"! [cryptapi] address creation failed: {type(e).__name__}")
        raise HTTPException(502, detail="Crypto checkout could not be started. Please try again.")

    create_crypto_payment(
        payment_id=payment_id, email=str(req.email), tier=req.tier,
        deposit_address=addr["address_in"], expected_amount=amount,
        nonce=nonce, coin=coin,
    )
    log_event(
        email=str(req.email), event_type="crypto_checkout_initiated",
        event_data=f'{{"tier":"{req.tier}","amount":{amount},"payment_id":"{payment_id}"}}',
    )
    return {
        "payment_id":      payment_id,
        "deposit_address": addr["address_in"],
        "amount_usdt":     amount,
        "coin":            coin,
        # The chain in words. "bep20/usdt" means nothing to someone choosing a
        # network in their wallet, and picking the wrong one is the single
        # most common way a crypto payment is lost.
        "coin_label":      coin_label(coin),
        "qr_code_url":     crypto_qr_url(addr["address_in"], amount, coin=coin),
        "tier":            req.tier,
        "note":            f"Send EXACTLY {amount} USDT on {coin_label(coin)}. "
                           f"Sending on any other network will not reach us and "
                           f"cannot be recovered.",
    }


@app.get("/subscribe/crypto/callback")
@limiter.limit("120/minute")
def crypto_callback(
    payment_id: str,
    nonce: str,
    request: Request,
    x_ca_signature: str = Header(default=""),
) -> dict:
    """Webhook fired by CryptAPI when a payment arrives (pending 0-conf, then
    settled at 1-conf). We verify CryptAPI's signature and the nonce stored at
    checkout, credit the tier once value >= expected, and return its ack.

    CryptAPI expects response body containing '*ok*' to stop retrying."""
    raw_query = request.scope.get("query_string", b"")
    if not crypto_verify_callback_signature(
        path=request.url.path,
        raw_query=raw_query,
        signature_b64=x_ca_signature,
    ):
        raise HTTPException(401, detail="invalid callback signature")

    p = get_crypto_payment(payment_id)
    if not p:
        raise HTTPException(404, detail="unknown payment_id")
    if not hmac.compare_digest(str(p["nonce"]), nonce):
        raise HTTPException(401, detail="nonce mismatch")

    # CryptAPI puts transaction details as query params on the callback URL.
    q = dict(request.query_params)
    try:
        value_received = float(q.get("value_coin") or q.get("value") or 0.0)
    except ValueError:
        value_received = 0.0
    txid = q.get("txid_in") or q.get("txid") or None
    try:
        confirmations = int(q.get("confirmations") or 0)
    except ValueError:
        confirmations = 0

    from nigeria.db import record_payment_event, finish_payment_event
    payload_hash = hashlib.sha256(
        json.dumps(q, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    event_key = f"cryptapi:callback:{payment_id}:{payload_hash}"
    record_payment_event(
        event_key=event_key,
        provider="cryptapi",
        event_type="payment.callback",
        provider_reference=txid,
        user_email=p["email"],
        payload_hash=payload_hash,
    )
    try:
        result = fulfill_crypto_payment(
            payment_id=payment_id,
            value_received=value_received,
            txid=txid,
            confirmations=confirmations,
        )
    except ValueError as exc:
        finish_payment_event(event_key, error=str(exc))
        log_event(
            email=p["email"], event_type="crypto_payment_rejected",
            event_data=json.dumps({"payment_id": payment_id, "reason": str(exc)})[:2000],
        )
        return {"status": "ok"}

    finish_payment_event(event_key)

    # Grant and notify once, only after the atomic ledger transition. An
    # underpayment or zero-confirmation callback remains pending so the user
    # can top up or wait for the next confirmation.
    if result["applied"]:
        expires_at = result["expires_at"]
        log_event(
            email=p["email"], event_type="crypto_payment_confirmed",
            event_data=f'{{"tier":"{p["tier"]}","txid":"{txid}","value":{value_received}}}',
        )
        try:
            from nigeria.cryptapi import coin_label as _coin_label
            _coin = p.get("coin") or ""
            email_payment_confirmed(
                to_email=p["email"], tier=p["tier"], method="crypto",
                amount_display=f"${p['expected_amount']:.2f} USDT",
                expires_at=expires_at,
                # The network they actually paid on, from this payment's own
                # row — the receipt must not name a different one.
                method_label=_coin_label(_coin) if _coin else "Crypto",
            )
        except Exception as e:
            print(f"[crypto_callback] payment-confirmed email failed: {e}")

    return {"status": "ok"}


@app.get("/subscribe/crypto/status/{payment_id}")
@limiter.limit("60/minute")
def crypto_status(
    request: Request,
    payment_id: str,
    authorization: str | None = Header(default=None),
) -> dict:
    """Polled by the client on the payment page. Returns current status
    (pending / paid) + confirmations so the UI can show progress."""
    p = get_crypto_payment(payment_id)
    if not p:
        raise HTTPException(404, detail="unknown payment_id")
    _require_payment_owner(authorization, str(p["email"]))
    # The network is returned because the payment page has to TELL the
    # customer which one to send on, and it was hardcoding "TRON (TRC-20)"
    # while displaying an 0x address. The chain is a property of this
    # payment, not of the deployment: it is whatever was chosen at checkout
    # and stored on the row, so an address issued before a chain change
    # still shows the network it was actually created for.
    from nigeria.cryptapi import coin_label, qr_code_url, transaction_explorer_url
    coin = p.get("coin") or ""
    return {
        "payment_id":      p["id"],
        "status":          p["status"],
        "tier":            p["tier"],
        "deposit_address": p["deposit_address"],
        "expected_amount": p["expected_amount"],
        "value_received":  p["value_received"] or 0,
        "txid":            p["txid"],
        "confirmations":   p["confirmations"] or 0,
        "coin":            coin,
        "coin_label":      coin_label(coin) if coin else "",
        "qr_code_url":     qr_code_url(
            p["deposit_address"], float(p["expected_amount"]), coin=coin,
        ) if coin else None,
        "explorer_url":    transaction_explorer_url(coin, p["txid"]),
    }


@app.get("/subscribe/crypto/limits")
@limiter.limit("60/minute")
def crypto_limits(request: Request) -> dict:
    """Which tiers can actually be paid in USDT, on which networks.

    Exists so the subscribe page can hide a button that cannot work, instead
    of the customer discovering it by waiting on a page that never updates.

    Reported per chain, not once: the minimum transaction differs by network,
    so the same tier is payable on one and impossible on another. Tron's
    minimum is 10 USDT, which is above both Silver (2) and Gold (5) — the
    reason eight payment attempts from six users hung for ever.

    The top-level keys describe the DEFAULT chain and are kept so existing
    clients keep working; `chains` is the full picture.
    """
    from nigeria.cryptapi import (ENABLED_COINS, TIER_PRICES_USDT, coin_label,
                                  minimum_transaction_coin, resolve_coin,
                                  unpayable_reason)

    def _for(coin: str) -> dict:
        return {
            "coin": coin,
            "label": coin_label(coin),
            "minimum_usdt": minimum_transaction_coin(coin),
            "tiers": {
                tier: {
                    "amount_usdt": amount,
                    "payable": unpayable_reason(float(amount), coin) is None,
                }
                for tier, amount in TIER_PRICES_USDT.items()
            },
        }

    default = resolve_coin(None)
    chains = [_for(c) for c in ENABLED_COINS]
    head = next((c for c in chains if c["coin"] == default), chains[0] if chains else None)
    return {
        "coin": default,
        "label": coin_label(default),
        "minimum_usdt": (head or {}).get("minimum_usdt"),
        "tiers": (head or {}).get("tiers", {}),
        "chains": chains,
    }


# ---------------------------------------------------------------------------
# User-initiated cancellation
# ---------------------------------------------------------------------------
CancelReason = Literal["not_winning", "confusing", "too_expensive", "not_using", "other"]


class CancelSubRequest(BaseModel):
    email: EmailStr
    # Optional and never required to cancel. Stored as an analytics event so
    # churn can be counted by cause instead of guessed.
    reason: CancelReason | None = None
    reason_detail: str | None = Field(default=None, max_length=300)


@app.post("/subscribe/manage")
@limiter.limit("10/minute")
def subscribe_manage(
    request: Request,
    req: CancelSubRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    """Create Paystack's short-lived hosted card-management link for its owner."""
    owner = _require_payment_owner(authorization, str(req.email))
    user = get_user_by_email(owner)
    code = str((user or {}).get("paystack_subscription_code") or "").strip()
    if not user or not code:
        raise HTTPException(400, detail="no recurring subscription on file")
    try:
        from nigeria.paystack import fetch_subscription, subscription_manage_link
        subscription = fetch_subscription(code)
        customer = subscription.get("customer") or {}
        provider_email = str(customer.get("email") or "").strip().lower()
        provider_code = str(
            subscription.get("subscription_code") or subscription.get("code") or ""
        ).strip()
        if provider_email != owner or provider_code != code:
            raise HTTPException(403, detail="subscription does not belong to this account")
        url = subscription_manage_link(code)
    except HTTPException:
        raise
    except Exception as exc:
        print(f"[subscribe_manage] Paystack link failed: {type(exc).__name__}")
        raise HTTPException(
            502,
            detail="Paystack could not open payment management right now. Please try again.",
        )
    log_event(email=owner, event_type="subscription_management_opened")
    return {"url": url}


@app.post("/subscribe/cancel")
@limiter.limit("10/minute")
def subscribe_cancel(
    request: Request,
    req: CancelSubRequest,
    authorization: str | None = Header(default=None),
) -> dict:
    """Cancel the user's active Paystack subscription. They keep access
    until `tier_expires_at` — no partial refunds since they've already paid
    for the current period."""
    owner = _require_payment_owner(authorization, str(req.email))
    u = get_user_by_email(owner)
    if not u:
        raise HTTPException(404, detail="user not found")
    sub_code = u.get("paystack_subscription_code")
    customer_code = u.get("paystack_customer_code")
    if not sub_code and not customer_code:
        raise HTTPException(400, detail="no active subscription on file")

    try:
        # Do not trust the single local pointer to be the only provider-side
        # renewal.  Legacy plan changes could leave older subscriptions active.
        from nigeria.subscriptions import (
            cancel_all_customer_subscriptions,
            cancel_all_subscriptions_for_customer,
        )
        cancelled_codes = (
            cancel_all_customer_subscriptions(str(sub_code), expected_email=owner)
            if sub_code else
            cancel_all_subscriptions_for_customer(str(customer_code), expected_email=owner)
        )
    except Exception as e:
        # Provider exceptions can contain request details. Keep those on the
        # server and return a stable, non-sensitive message to the customer.
        print(f"[subscribe_cancel] Paystack cancellation failed: {type(e).__name__}")
        raise HTTPException(502, detail="Paystack could not cancel the renewal right now. Please try again.")

    # The provider accepted the cancellation. Clear the local recurring marker
    # while preserving the paid tier and expiry; otherwise /me would keep
    # presenting this account as auto-renewing after a successful cancellation.
    update_user_tier(
        email=owner,
        tier=str(u.get("tier") or "free"),
        clear_subscription_code=True,
        paystack_subscription_status="cancelled",
        clear_subscription_tier=True,
        clear_paystack_failure=True,
    )
    log_event(email=owner, event_type="subscription_cancelled",
              event_data=f"count={len(cancelled_codes)}")
    if req.reason:
        detail = (req.reason_detail or "").strip() if req.reason == "other" else ""
        log_event(email=owner, event_type="subscription_cancel_reason",
                  event_data=json.dumps({"reason": req.reason, "detail": detail[:300]}))
    return {
        "ok": True,
        "cancelled": len(cancelled_codes),
        "message": "Cancellation submitted. You keep access until your renewal date.",
    }


# ---------------------------------------------------------------------------
# Admin: sweep expired subscriptions (called from Vercel Cron)
# ---------------------------------------------------------------------------
#: Days a renewing card subscriber keeps the plan past the end date while
#: Paystack's charge is still to come. See admin_sweep_expired_subs.
RENEWAL_GRACE_DAYS = 3


@app.post("/admin/sweep_expired_subs")
@limiter.limit("5/minute")
def admin_sweep_expired_subs(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Downgrade any user whose `tier_expires_at` has passed. Idempotent —
    safe to run hourly. Wired into the same Vercel Cron token as /admin/refresh.

    A card subscriber whose renewal has not failed keeps the plan for
    RENEWAL_GRACE_DAYS past the end date: Paystack can charge the card hours
    or days after our date (a declined first attempt it retries later), and
    a paying customer must not drop to Free while that charge is on its way.
    A failed renewal (`attention`), a cancelled one or a one-off payment gets
    no grace."""
    from datetime import datetime, timedelta, timezone
    from nigeria.db import get_conn, IS_POSTGRES

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    grace_cutoff = (now - timedelta(days=RENEWAL_GRACE_DAYS)).isoformat()
    downgraded: list[str] = []
    with get_conn() as c:
        placeholder = "%s" if IS_POSTGRES else "?"
        rows = c.execute(
            f"SELECT email FROM users "
            f"WHERE tier IN ('silver','gold','diamond') "
            f"AND tier_expires_at IS NOT NULL "
            f"AND tier_expires_at < {placeholder} "
            f"AND NOT (paystack_subscription_code IS NOT NULL "
            f"     AND COALESCE(paystack_subscription_tier, tier) = tier "
            f"     AND COALESCE(paystack_subscription_status, 'active') = 'active' "
            f"     AND substr(COALESCE(paystack_last_reference, ''), 1, 7) != 'crypto:' "
            f"     AND tier_expires_at >= {placeholder})",
            (now_iso, grace_cutoff),
        ).fetchall()
        for r in rows:
            email = r["email"] if isinstance(r, dict) or hasattr(r, "keys") else r[0]
            c.execute(
                # 'free', not 'waitlist' — someone whose trial lapsed has not
                # rejoined a queue, they have dropped to the free plan. Sending
                # them back to 'waitlist' would recreate the label this release
                # removes, once per expiring trial.
                # Keep a chargeable subscription reference after entitlement
                # expires. An `attention` subscription can then be updated,
                # cancelled or safely replaced, and a later verified renewal
                # can restore the intended tier. Cancellation webhooks clear
                # the reference separately.
                f"UPDATE users SET tier = 'free' "
                f"WHERE email = {placeholder}",
                (email,),
            )
            c.execute(
                f"UPDATE founding_price_locks SET active = 0, updated_at = {placeholder} "
                f"WHERE email = {placeholder}",
                (now_iso, email),
            )
            downgraded.append(email)

    # SQLite cannot open a second writer while the sweep transaction is still
    # active. Record audit events only after the entitlement updates commit.
    for email in downgraded:
        log_event(email=email, event_type="tier_expired_downgrade",
                  event_data=f"expired_at={now_iso}")

    # A plan replacement is financially complete only after the prior
    # subscription is disabled.  Retry transient Paystack failures here; both
    # subscription codes remain on the intent until this succeeds.
    from nigeria.db import pending_subscription_replacements
    from nigeria.subscriptions import complete_subscription_replacement
    replacements_completed = 0
    replacements_pending = 0
    from nigeria.subscriptions import retire_failed_subscription_after_one_off
    for intent in pending_subscription_replacements():
        try:
            if not intent.get("new_subscription_code"):
                retire_failed_subscription_after_one_off(intent_reference=str(intent["reference"]))
            else:
                complete_subscription_replacement(
                    intent_reference=str(intent["reference"]),
                    new_subscription_code=str(intent["new_subscription_code"]),
                )
            replacements_completed += 1
        except Exception as exc:
            replacements_pending += 1
            print(
                f"! [paystack] replacement retry failed: {type(exc).__name__}",
                file=sys.stderr,
            )
    return {
        "ok": True,
        "downgraded": len(downgraded),
        "emails": downgraded[:20],
        "subscription_replacements_completed": replacements_completed,
        "subscription_replacements_pending": replacements_pending,
    }


@app.get("/admin/stats")
@limiter.limit("30/minute")
def admin_stats(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Who is actually on the list, by tier.

    The waitlist form mirrors each signup to Formspree, but that's a backup
    notification channel — the system of record is the `users` table here.
    Counting inbox emails would double-count resubmissions and miss anyone
    whose Formspree call failed after the DB write succeeded.
    """
    from datetime import datetime, timezone
    from nigeria.db import count_users, get_conn, IS_POSTGRES

    tiers = ["waitlist", "free", "silver", "gold", "diamond"]
    by_tier = {t: count_users(t) for t in tiers}
    now_iso = datetime.now(timezone.utc).isoformat()
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        on_trial = c.execute(
            f"SELECT COUNT(*) AS n FROM users WHERE tier_expires_at IS NOT NULL "
            f"AND tier_expires_at > {ph}", (now_iso,),
        ).fetchone()
        n_trial = on_trial["n"] if hasattr(on_trial, "keys") else on_trial[0]
    # Founding-spot position. It lives HERE, behind the admin token, and not
    # on the public /pricing snapshot — the count is the business's own number.
    from nigeria.db import paid_subscriber_count, partner_campaign_summary
    from nigeria.pricing import FOUNDING_CAP, FOUNDING_WARN_AT
    used = paid_subscriber_count()
    return {
        "total": count_users(),
        "by_tier": by_tier,
        "with_future_expiry": int(n_trial),
        "founding": {
            "spots_used": used,
            "cap": FOUNDING_CAP,
            "spots_left": max(0, FOUNDING_CAP - used),
            "open": used < FOUNDING_CAP,
            "warn_at": FOUNDING_WARN_AT,
        },
        "partner_campaigns": partner_campaign_summary(),
        "as_of": now_iso,
    }


class EnsureUserRequest(BaseModel):
    referred_by: str | None = Field(default=None, max_length=64)
    partner_code: str | None = Field(default=None, max_length=64)


def _delete_auth_identity(email: str, *, supabase_url: str, service_key: str,
                          missing_ok: bool = False) -> None:
    """Delete one Supabase Auth user by email with the service-role key.

    Shared by a reader's own deletion (DELETE /account) and the data-retention
    schedule, so both remove the sign-in identity the same way. missing_ok is
    for the schedule: an account that never signed in (a legacy waitlist row)
    has no auth user, and that is not a failure.
    """
    import urllib.parse
    import urllib.request

    query = urllib.parse.urlencode({"filter": email, "per_page": 1000})
    lookup = urllib.request.Request(
        f"{supabase_url.rstrip('/')}/auth/v1/admin/users?{query}",
        headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
    )
    payload = json.loads(urllib.request.urlopen(lookup, timeout=15).read()) or {}
    users = payload.get("users", [])
    uid = next(
        (u.get("id") for u in users
         if (u.get("email") or "").strip().lower() == email.lower()),
        None,
    )
    if not uid:
        if missing_ok:
            return
        raise RuntimeError("verified auth identity was not found")
    delete_request = urllib.request.Request(
        f"{supabase_url.rstrip('/')}/auth/v1/admin/users/{uid}",
        method="DELETE",
        headers={"apikey": service_key, "Authorization": f"Bearer {service_key}"},
    )
    urllib.request.urlopen(delete_request, timeout=15)


@app.delete("/account")
@limiter.limit("5/hour")
def delete_account(request: Request,
                   authorization: str | None = Header(default=None)) -> dict:
    """Delete the signed-in caller's account.

    Google Play requires an in-app deletion path for any app with accounts,
    and the NDPR requires it regardless of platform. Identity comes from the
    verified token only — never a supplied email — so this cannot be used to
    delete somebody else.

    Complete deletion requires the Supabase service-role key. If that
    configuration is missing, fail before mutating app data: a half-deleted
    account that can still sign in is worse than a clear, retryable error.

    Any active recurring charge is cancelled before app data is removed. App
    data is then removed before the auth identity. If the auth provider call
    fails, the still-valid login can retry and continue the deletion.
    """
    email = verified_email(authorization)
    if not email:
        raise HTTPException(401, detail={"error": "login_required"})

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    supabase_url = os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL")
    if not service_key or not supabase_url:
        raise HTTPException(
            503,
            detail={"error": "account_deletion_unavailable",
                    "message": "Account deletion is temporarily unavailable. Please try again later."},
        )

    # Prevent a bad environment value from turning the service-role request
    # into a file/custom-scheme read. HTTPS is mandatory outside local
    # Supabase development.
    import urllib.parse
    parsed_supabase = urllib.parse.urlparse(supabase_url)
    local_host = parsed_supabase.hostname in {"localhost", "127.0.0.1"}
    if parsed_supabase.scheme != "https" and not (
        parsed_supabase.scheme == "http" and local_host
    ):
        raise HTTPException(
            503,
            detail={"error": "account_deletion_unavailable",
                    "message": "Account deletion is temporarily unavailable. Please try again later."},
        )

    # Never erase the only local subscription identifiers while leaving a
    # provider-side recurring charge alive. A cancellation failure is safe to
    # retry and occurs before any local mutation.
    account = get_user_by_email(email)
    sub_code = (account or {}).get("paystack_subscription_code")
    customer_code = (account or {}).get("paystack_customer_code")
    if sub_code or customer_code:
        try:
            from nigeria.subscriptions import (
                cancel_all_customer_subscriptions,
                cancel_all_subscriptions_for_customer,
            )
            if sub_code:
                cancel_all_customer_subscriptions(str(sub_code), expected_email=email)
            else:
                cancel_all_subscriptions_for_customer(
                    str(customer_code), expected_email=email,
                )
        except Exception as exc:
            print(f"account subscription cancellation failed: {type(exc).__name__}", file=sys.stderr)
            raise HTTPException(
                502,
                detail={"error": "subscription_cancellation_failed",
                        "message": "Your subscription could not be cancelled, so your account was not deleted. Please try again."},
            ) from exc

    from nigeria.db import delete_user_account
    result = delete_user_account(email)

    try:
        _delete_auth_identity(email, supabase_url=supabase_url, service_key=service_key)
    except Exception as exc:
        # Do not expose provider details or credentials. The verified session
        # remains usable, so a caller whose app row was already erased can retry.
        print(f"account auth deletion failed: {type(exc).__name__}", file=sys.stderr)
        raise HTTPException(
            502,
            detail={"error": "account_deletion_incomplete",
                    "message": "Account deletion could not be completed. Please try again."},
        ) from exc

    _invalidate_cached_identity(email)
    tombstone = result.get("tombstone") or (
        "deleted:" + hashlib.sha256(email.lower().encode()).hexdigest()[:16]
    )
    log_event(email=tombstone, event_type="account_deleted",
              event_data=json.dumps({"auth_identity": "deleted"}))
    return {
        **result,
        "deleted": True,
        "users": result.get("users", "already removed"),
        "auth_identity": "deleted",
    }


@app.post("/auth/ensure_user")
@limiter.limit("30/minute")
def auth_ensure_user(request: Request, req: EnsureUserRequest,
                     background_tasks: BackgroundTasks,
                     authorization: str | None = Header(default=None)) -> dict:
    """Create the users row for a signed-in caller, if it does not exist.

    A magic-link sign-in produces a Supabase session and nothing else. The only
    thing that ever created a `users` row was the landing-page signup form, so
    anyone arriving through "Start free" existed to Supabase but not to us:
    no tier, no referral attribution, invisible to grant_trial, and — until
    update_user_tier was made to upsert — able to pay without being upgraded.

    Identity comes from the verified token, never from a supplied email, so
    this cannot be used to create or claim someone else's account.
    """
    email = verified_email(authorization)
    if not email:
        raise HTTPException(401, detail={"error": "login_required"})

    bootstrap = ensure_account_from_verified_identity(
        email=email,
        referred_by=req.referred_by,
        partner_code=req.partner_code,
    )
    if bootstrap.created:
        # Record the network this account came from, so the one conversion that
        # matters can eventually be answered: of the networks shown the signup
        # prompt, how many created an account?
        #
        # It is the same salted hash the wall writes, never a raw address, so
        # the join is possible without storing anyone's IP.
        log_event(email=email, event_type="account_created_on_login",
                  event_data=json.dumps({
                      "referred_by": req.referred_by,
                      "from_network": _anon_key(request),
                  }))
        # After the response: the sign-in screen should not wait on Brevo.
        background_tasks.add_task(
            send_welcome_once,
            email=email,
            referral_code=bootstrap.referral_code,
        )
    elif bootstrap.late_referral_attached:
        log_event(
            email=email,
            event_type="late_referral_attached",
            event_data=json.dumps({"referred_by": req.referred_by}),
        )
    # A sign-in is activity: it cancels any inactivity warning from the
    # data-retention schedule, including from the app, which sends no page
    # views (nigeria/data_retention.py).
    touch_user_activity(email)
    return {
        "ok": True,
        "created": bootstrap.created,
        "tier": bootstrap.tier,
        "referral_code": bootstrap.referral_code,
    }


@app.post("/admin/test_email")
@limiter.limit("5/hour")
def admin_test_email(
    request: Request,
    to: str,
    kind: Literal["payment", "welcome"] = "payment",
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Send one real email to a chosen address, to prove the pipeline works.

    Exists because there was no way to verify email without taking a payment.
    The webhook's send is wrapped in a try/except that only prints, so a
    broken key looks exactly like a working one until a customer is charged
    and hears nothing.

    Unlike send_renewal_reminders, this touches nobody else — one address,
    supplied by you. The real send function is used rather than a stub, so a
    success here means a real customer's receipt would also arrive.
    """
    from nigeria.email import (is_configured as email_configured,
                               send_payment_confirmed, send_welcome)
    if not email_configured():
        raise HTTPException(
            503,
            detail="BREVO_API_KEY is not set — nothing would be sent. "
                   "Note it must be the REST API key (xkeysib-...), not the "
                   "SMTP key (xsmtpsib-...) used for Supabase magic links.",
        )

    addr = (to or "").strip().lower()
    if "@" not in addr:
        raise HTTPException(400, detail="a valid `to` address is required")

    try:
        if kind == "welcome":
            ok = send_welcome(to_email=addr, name="Test", referral_code="TESTCODE")
        else:
            ok = send_payment_confirmed(
                to_email=addr, tier="silver", method="paystack",
                amount_display="₦1,500", expires_at="",
            )
    except Exception as e:
        print(f"! [email] admin test send failed: {type(e).__name__}")
        raise HTTPException(502, detail="email send failed")

    return {
        "ok": bool(ok), "sent_to": addr, "kind": kind,
        "note": "Check spam — a first send from a new API key is often filtered.",
    }


@app.post("/admin/set_tier")
@limiter.limit("10/minute")
def admin_set_tier(
    request: Request,
    email: str,
    tier: Literal["waitlist", "free", "silver", "gold", "diamond"],
    days: int | None = None,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Set ONE account's tier directly. For your own account, testers and
    comped access.

    grant_trial cannot do this: it works in bulk and deliberately refuses to
    touch anyone already on a paid tier, so it skips exactly the account you
    most often need to fix — your own, after a live test charge wrote `silver`
    over `diamond`.

    `days` sets tier_expires_at, so the grant lapses on its own and
    /admin/sweep_expired_subs returns the account to waitlist. Omit it for
    access that does not expire, which is what you want for your own account.

    No subscription is created and no card is charged. The change is logged as
    an analytics event so a tier that was granted rather than paid for is
    distinguishable afterwards — otherwise comped accounts quietly inflate
    whatever you count as paying customers.
    """
    addr = (email or "").strip().lower()
    if not addr:
        raise HTTPException(400, detail="email required")
    u = get_user_by_email(addr)
    if not u:
        raise HTTPException(404, detail=f"no account for {addr}")

    expires = None
    if days:
        if days < 1 or days > 3650:
            raise HTTPException(400, detail="days must be 1..3650")
        from datetime import datetime, timedelta, timezone
        expires = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()

    previous = u.get("tier")
    update_user_tier(email=addr, tier=tier, tier_expires_at=expires)
    log_event(email=addr, event_type="admin_tier_grant",
              event_data=json.dumps({"from": previous, "to": tier, "expires": expires}))
    return {
        "ok": True, "email": addr, "from": previous, "to": tier,
        "expires_at": expires or "never",
    }


@app.post("/admin/reconcile_renewal")
@limiter.limit("10/minute")
def admin_reconcile_renewal(
    request: Request,
    reference: str,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Apply an automatic renewal the webhook refused, after Paystack confirms it.

    For card renewals refused before the webhook could resolve a missing
    subscription code (Oct-Nov 2026). Paystack is asked for the transaction
    itself, and the charge must pass the same renewal checks as the webhook.
    The payment is recorded under its own reference (idempotent: a second call
    changes nothing). Because the customer had no access since the charge,
    access runs 32 days from now rather than from the charge date. A
    subscription the customer has since cancelled stays cancelled.
    """
    from datetime import datetime, timedelta, timezone
    from nigeria.db import get_payment_intent, fulfill_paystack_payment, update_user_tier
    from nigeria.pricing import plan_def, price_paid_at

    ref = (reference or "").strip()
    if not ref:
        raise HTTPException(400, detail="reference required")
    if get_payment_intent(ref):
        raise HTTPException(409, detail="reference has a checkout; use /subscribe/verify")
    try:
        data = verify_transaction(ref)
    except Exception as exc:
        print(f"! [paystack] reconcile verification failed: {type(exc).__name__}")
        raise HTTPException(502, detail="Paystack verification unavailable")

    if str(data.get("status") or "").lower() != "success":
        raise HTTPException(409, detail="transaction did not succeed")
    if str(data.get("reference") or "") != ref:
        raise HTTPException(409, detail="provider reference did not match")
    currency = str(data.get("currency") or "").upper()
    if currency != "NGN":
        raise HTTPException(409, detail="currency did not match NGN")
    customer = data.get("customer") or {}
    email = str(customer.get("email") or "").strip().lower()
    plan_code = _paystack_field(data.get("plan_object") or data.get("plan"), "plan_code")
    tier = next(
        (t for t in ("silver", "gold", "diamond")
         if plan_code and plan_code in {TIER_PLAN_CODE.get(t), TIER_PLAN_CODE_LIST.get(t)}),
        None,
    )
    if not email or not tier:
        raise HTTPException(409, detail="transaction is not a plan renewal")
    amount_minor = int(data.get("amount") or 0)
    try:
        rejection, sub_code, expected_minor = _check_paystack_renewal(
            email=email, tier=tier, plan_code=plan_code, sub_code="", amount_minor=amount_minor,
            customer_code=str(customer.get("customer_code") or ""),
        )
    except RenewalLookupUnavailable:
        raise HTTPException(502, detail="Paystack subscription lookup unavailable")
    if rejection:
        raise HTTPException(409, detail=rejection)

    before = get_user_by_email(email) or {}
    locked = price_paid_at(tier, int(expected_minor) // 100)
    try:
        result = fulfill_paystack_payment(
            reference=ref, email=email, tier=tier, amount_minor=amount_minor,
            currency=currency, paid_at=str(data.get("paid_at") or data.get("paidAt") or ""),
            customer_code=customer.get("customer_code"), subscription_code=sub_code,
            intent_reference=None, locked_price_naira=locked,
            founding=locked < plan_def(tier)["list_price"],
        )
    except ValueError as exc:
        raise HTTPException(409, detail=str(exc))
    if not result["applied"]:
        return {"ok": True, "email": email, "tier": tier, "replayed": True,
                "expires_at": result["expires_at"]}

    restored_until = (datetime.now(timezone.utc) + timedelta(days=32)).isoformat()
    expires = max(str(result["expires_at"]), restored_until)
    previous_status = str(before.get("paystack_subscription_status") or "")
    update_user_tier(
        email=email, tier=tier, tier_expires_at=expires,
        **({"paystack_subscription_status": previous_status}
           if previous_status in {"cancelled", "non-renewing", "disabled"} else {}),
    )
    log_event(email=email, event_type="admin_renewal_reconciled",
              event_data=json.dumps({"reference": ref, "tier": tier,
                                     "amount": amount_minor, "expires": expires}))
    _bust_pricing_cache()
    return {"ok": True, "email": email, "tier": tier, "amount": amount_minor,
            "expires_at": expires, "replayed": False}


@app.post("/admin/grant_trial")
@limiter.limit("5/minute")
def admin_grant_trial(
    request: Request,
    tier: Literal["silver", "gold", "diamond"] = "silver",
    days: int = 30,
    limit: int = 500,
    dry_run: bool = True,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Give waitlist signups a free run of a paid tier.

    Sets `tier` + `tier_expires_at`, which is the same mechanism Paystack uses,
    so /admin/sweep_expired_subs drops them back to waitlist automatically when
    the trial ends. No subscription is created and no card is charged — the
    grant simply lapses.

    Safety rails, because this mutates real accounts in bulk:
      * dry_run defaults to TRUE — you get the preview and the count, and
        nothing is written until you pass dry_run=false explicitly.
      * Only users currently on 'waitlist' or 'free' are touched. A paying
        Silver/Gold/Diamond customer can never be overwritten or downgraded
        by this, which is the failure that would actually cost you money.
      * Anyone who already has a future tier_expires_at is skipped, so running
        it twice doesn't stack or extend an existing trial.
    """
    if days < 1 or days > 365:
        raise HTTPException(400, detail="days must be 1..365")

    from datetime import datetime, timedelta, timezone
    from nigeria.db import update_user_tier, get_conn, IS_POSTGRES

    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    expires_at = (now + timedelta(days=days)).isoformat()

    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        rows = c.execute(
            f"SELECT email, name, tier FROM users "
            f"WHERE tier IN ('waitlist','free') "
            f"AND (tier_expires_at IS NULL OR tier_expires_at < {ph}) "
            f"ORDER BY created_at ASC LIMIT {ph}",
            (now_iso, limit),
        ).fetchall()

    targets = [
        (r["email"] if hasattr(r, "keys") else r[0],
         r["name"] if hasattr(r, "keys") else r[1])
        for r in rows
    ]

    if dry_run:
        return {
            "ok": True,
            "dry_run": True,
            "would_grant": len(targets),
            "tier": tier,
            "days": days,
            "expires_at": expires_at,
            "sample": [e for e, _ in targets[:20]],
            "note": "Nothing was written. Re-run with dry_run=false to apply.",
        }

    granted = []
    for email, _name in targets:
        try:
            update_user_tier(email=email, tier=tier, tier_expires_at=expires_at)
            log_event(email=email, event_type="trial_granted",
                      event_data=f'{{"tier":"{tier}","days":{days},"expires_at":"{expires_at}"}}')
            granted.append(email)
        except Exception as e:
            print(f"! grant failed for {email}: {e}")

    return {
        "ok": True,
        "dry_run": False,
        "granted": len(granted),
        "tier": tier,
        "days": days,
        "expires_at": expires_at,
        "sample": granted[:20],
    }


@app.post("/admin/send_renewal_reminders")
@limiter.limit("5/minute")
def admin_send_renewal_reminders(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Daily (Vercel Cron) pass over customers whose paid period is ending or
    has just ended without automatic renewal. See nigeria/renewals.py.
    Returns counts only."""
    from nigeria.renewals import run_renewal_emails
    counts = run_renewal_emails()
    return {"ok": True, "reminded": counts["renewal_reminder_sent"], **counts}


@app.post("/admin/send_finish_signup_reminders")
@limiter.limit("5/minute")
def admin_send_finish_signup_reminders(
    request: Request,
    dry_run: bool = True,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Day-one "finish signing up" reminder (nigeria/finish_signup.py).

    dry_run defaults to TRUE and writes nothing; the daily cron sends
    dry_run=false. Returns counts only, never addresses. A missing
    service-role key is a 503 and a failing Supabase admin API a 502, so a
    broken source never reads as "nobody to remind today".
    """
    import requests

    from nigeria.finish_signup import FinishSignupUnavailable, run_finish_signup_reminders

    try:
        counts = run_finish_signup_reminders(dry_run=dry_run)
    except FinishSignupUnavailable as exc:
        print(f"finish-signup reminders unavailable: {exc}", file=sys.stderr)
        raise HTTPException(503, detail={"error": "finish_signup_unconfigured"}) from exc
    except (RuntimeError, requests.RequestException) as exc:
        print(f"finish-signup reminders failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise HTTPException(502, detail={"error": "finish_signup_source_failed"}) from exc
    return {"ok": True, **counts}


@app.post("/offers/unsubscribe")
@limiter.limit("30/minute")
def offers_unsubscribe(request: Request, u: int, t: str) -> dict:
    """Stop plan-offer emails (nigeria/offers.py) for one account.

    Called by the /unsubscribe page's button and by mail clients' one-click
    List-Unsubscribe (RFC 8058 POST). The link carries the account id and an
    HMAC, never the address; a wrong token is a 403 and changes nothing.
    Only offers stop: sign-in codes and payment receipts are not offers.
    """
    from nigeria.db import set_offers_opt_out
    from nigeria.offers import token_ok

    if not token_ok(u, t):
        raise HTTPException(403, detail={"error": "invalid_link"})
    email = set_offers_opt_out(u)
    if email:
        log_event(email=email, event_type="offers_unsubscribed", event_data="")
    return {"ok": True}


@app.post("/admin/send_free_to_silver")
@limiter.limit("5/minute")
def admin_send_free_to_silver(
    request: Request,
    dry_run: bool = True,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """The one-off Free-to-Silver offer email (nigeria/offers.py).

    dry_run defaults to TRUE and writes nothing. Sending needs dry_run=false
    and the owner's go-ahead. Sends once per account ever, holds back the
    Brevo sign-in reserve, and returns counts only, never addresses.
    """
    from nigeria.offers import OffersUnavailable, run_free_to_silver_offer

    try:
        counts = run_free_to_silver_offer(dry_run=dry_run)
    except OffersUnavailable as exc:
        raise HTTPException(503, detail={"error": "offers_unconfigured"}) from exc
    return {"ok": True, **counts}


@app.post("/admin/run_data_retention")
@limiter.limit("5/minute")
def admin_run_data_retention(
    request: Request,
    dry_run: bool = True,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Apply the data-retention schedule (nigeria/data_retention.py).

    dry_run defaults to TRUE: a call has to say dry_run=false to change
    anything. Returns counts only, never addresses. The daily cron sends
    dry_run=false. Accounts are deleted through the same path as a reader's
    own deletion, including the Supabase identity; if the service-role key is
    missing, deletions are skipped (counted as failures) rather than leaving
    an account half-deleted.
    """
    from datetime import datetime, timedelta, timezone
    from nigeria import data_retention
    from nigeria.db import delete_user_account
    from nigeria.email import send_inactivity_warning

    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    supabase_url = os.getenv("SUPABASE_URL") or os.getenv("NEXT_PUBLIC_SUPABASE_URL")
    delete_on = (datetime.now(timezone.utc)
                 + timedelta(days=data_retention.WARNING_GRACE_DAYS)).strftime("%d %B %Y")

    def warn(email: str) -> bool:
        return bool(send_inactivity_warning(to_email=email, delete_on=delete_on))

    def delete(email: str) -> None:
        if not service_key or not supabase_url or not supabase_url.startswith("https://"):
            raise RuntimeError("account deletion is not configured")
        # Identity first here: these accounts are inactive, and an auth user
        # left without app data is worse than the reverse for a retry.
        _delete_auth_identity(email, supabase_url=supabase_url,
                              service_key=service_key, missing_ok=True)
        _invalidate_cached_identity(email)
        result = delete_user_account(email)
        log_event(email=result.get("tombstone") or "", event_type="account_deleted_retention",
                  event_data=json.dumps({"reason": "inactive_24_months"}))

    return {"ok": True, **data_retention.run(dry_run=dry_run, send_warning=warn, delete_account=delete)}


@app.post("/admin/send_retention_emails")
@limiter.limit("5/minute")
def admin_send_retention_emails(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Send a bounded opt-in notification batch without exposing recipients."""
    from nigeria.retention import run_retention_email_batch

    return {"ok": True, **run_retention_email_batch(limit=50)}


@app.post("/admin/send_picks_alerts")
@limiter.limit("5/minute")
def admin_send_picks_alerts(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Daily (Vercel Cron, 05:30 UTC) Gold+ early pick alert.

    Committed slate only, with no fallback ranking: _upcoming_slate_rows
    re-ranks when the ledger is empty, and an emailed pick that was never
    committed would never be graded. An empty ledger sends nothing."""
    from nigeria.picks_alert import run_picks_alert_batch

    slate = filter_automated_picks(_drop_kicked_off(_committed_rows(limit=COMMITTED_SLATE_ROWS)))
    return {"ok": True, **run_picks_alert_batch(
        slate=slate, tier_limits=TIER_PICK_LIMIT, tier_labels=TIER_LABEL,
        tier_weekend_limits=TIER_WEEKEND_PICK_LIMIT,
    )}


@app.post("/admin/send_weekly_reviews")
@limiter.limit("5/minute")
def admin_send_weekly_reviews(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Monday (Vercel Cron, 07:00 UTC) Silver+ review of each opted-in
    member's own saved picks and tracker bets for the past Mon–Sun week."""
    from nigeria.weekly_review import run_weekly_review_batch
    return {"ok": True, **run_weekly_review_batch()}


@app.post("/admin/checkout_health")
@limiter.limit("10/minute")
def admin_checkout_health(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Hourly (Vercel Cron) check that a customer can still start a payment;
    emails the owner on failure. See nigeria/checkout_health.py."""
    from nigeria.checkout_health import run_checkout_health
    return run_checkout_health()


@app.post("/admin/send_match_results")
@limiter.limit("5/minute")
def admin_send_match_results(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Daily (Vercel Cron, 07:30 UTC) results of matches members followed.
    See nigeria/result_followups.py."""
    from nigeria.result_followups import run_result_followups
    return {"ok": True, **run_result_followups()}


@app.post("/admin/indexnow_ping")
@limiter.limit("5/minute")
def admin_indexnow_ping(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Daily (Vercel Cron, 04:15 UTC) IndexNow submission of what changed.
    See nigeria/indexnow.py. A sitemap read failure is a 502, never a
    resubmission of the whole site."""
    from nigeria.indexnow import run
    try:
        return {"ok": True, **run()}
    except Exception as e:
        print(f"! [indexnow] run failed: {type(e).__name__}: {e}")
        raise HTTPException(502, detail="indexnow run failed")


@app.post("/admin/whatsapp_drop")
@limiter.limit("5/minute")
def admin_whatsapp_drop(
    request: Request,
    force: bool = False,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Daily (Vercel Cron) WhatsApp Community post, emailed to the owner with
    a one-tap share link. See nigeria/whatsapp_drop.py.

    Built from the same slate /picks/commitment hashes for anonymous readers,
    so the Community only ever gets picks that are already public."""
    from nigeria.whatsapp_drop import run_whatsapp_drop

    public_limit = TIER_PICK_LIMIT["waitlist"]
    slate = _one_per_fixture(_upcoming_slate_rows(minimum_n=public_limit))[:public_limit]
    paid = [TIER_PICK_LIMIT[t] for t in ("silver", "gold", "diamond") if t in TIER_PICK_LIMIT]
    return {"ok": True, **run_whatsapp_drop(
        slate, paid_range=(min(paid), max(paid)), force=force,
    )}


# ---------------------------------------------------------------------------
# Maintenance diagnostics — developer only
# ---------------------------------------------------------------------------
@app.get("/admin/pick-health")
@limiter.limit("10/minute")
def admin_pick_health(
    request: Request,
    _admin: None = Depends(require_admin_token),
) -> dict:
    """Grading and feed health for server-side maintenance.

    Exists because "recent picks are missing" was indistinguishable from
    "recent picks lost" from the outside. Everything here is computed from the
    table and the results files on disk; nothing is a constant.

    Feed freshness is read per league from the results CSV that
    backfill_results() actually grades against, so a league reported as fresh
    here is genuinely gradable rather than merely configured.
    """
    from datetime import datetime, timezone
    from nigeria.db import (pick_health, pick_health_by_league, invalid_picks,
                            get_conn, IS_POSTGRES)
    from club.leagues import league_data_dir

    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    health = pick_health()

    # Payments configuration. Plan codes are per-mode on Paystack, so a live
    # key paired with test plan codes fails at checkout, in front of a paying
    # customer, with nothing wrong upstream to point at. Surface it here.
    from nigeria.paystack import is_live_mode, plan_config_warnings
    from nigeria.email import is_configured as email_configured
    warnings = plan_config_warnings()
    # Transactional email fails silently: the webhook wraps the send in a
    # try/except that only prints. A live payment then succeeds, the tier
    # upgrades, and the customer is charged with no confirmation and no error
    # anywhere they can see. Brevo needs the API key (xkeysib-...), which is a
    # DIFFERENT credential from the SMTP key (xsmtpsib-...) used for Supabase
    # magic links — so having working login emails says nothing about this.
    if not email_configured():
        warnings.append(
            "BREVO_API_KEY is not set — payment confirmation and welcome "
            "emails are silently discarded"
        )
    # Verify the plan codes against Paystack itself, not just against each
    # other. The local checks cannot see that a code points at a real plan
    # belonging to a different tier — which is exactly how Diamond ended up
    # billing at Silver's ₦1,500 while this endpoint reported warnings: [].
    try:
        from nigeria.paystack import plan_price_warnings
        warnings = list(warnings) + plan_price_warnings()
    except Exception as e:
        warnings = list(warnings) + [f"plan price check failed to run: {e}"]

    payments = {
        "mode": "live" if is_live_mode() else "test",
        "email_configured": email_configured(),
        "warnings": warnings,
    }
    per_league = {r["league"]: r for r in pick_health_by_league()}
    bad = invalid_picks()

    # Latest result available per league, from the same result service grading reads.
    leagues = []
    for code, info in LEAGUES.items():
        row = per_league.get(code, {})
        latest_result = latest_result_date(code)

        # Latest fixture we hold for the league, from the schedule feed.
        latest_fixture = None
        try:
            fp = league_data_dir(code, Path(__file__).resolve().parents[1] / "club") / "fixtures.csv"
            if fp.exists():
                fd = pd.to_datetime(pd.read_csv(fp, usecols=["Date"])["Date"],
                                    errors="coerce", utc=True).max()
                if pd.notna(fd):
                    latest_fixture = str(fd)[:10]
        except Exception:
            latest_fixture = None

        days_behind = None
        if latest_result:
            days_behind = int((today - pd.Timestamp(latest_result)).days)

        leagues.append({
            "code": code,
            "name": info["name"],
            "source": "football-data.co.uk single file" if info.get("source") == "new_leagues_single_file"
                      else "football-data.co.uk per season",
            "latest_fixture": latest_fixture,
            "latest_result": latest_result,
            "days_behind": days_behind,
            "picks_total": int(row.get("total") or 0),
            "picks_graded": int(row.get("graded") or 0),
            "picks_pending": int(row.get("pending") or 0),
            "latest_graded": row.get("latest_graded"),
            # 30 days behind is the brief's threshold, but on its own it flags
            # every European league in June-August, which is a closed season
            # rather than a broken feed. Stale means behind AND blocking:
            # there are picks that cannot settle. Dormant is the benign case.
            "stale": bool(days_behind is not None and days_behind > 30
                          and int(row.get("pending") or 0) > 0),
            "dormant": bool(days_behind is not None and days_behind > 30
                            and int(row.get("pending") or 0) == 0),
        })

    # Sync / failure history from the events log, if it is being written.
    def _events(kind: str, limit: int = 1):
        try:
            with get_conn() as c:
                rows = c.execute(
                    "SELECT created_at, event_data FROM analytics_events WHERE event_type = ? "
                    "ORDER BY created_at DESC LIMIT ?", (kind, limit),
                ).fetchall()
                return [(r._d if IS_POSTGRES else dict(r)) for r in rows]
        except Exception:
            return []

    last_ok = _events("refresh_ok")
    last_fail = _events("refresh_failed")
    fail_count = 0
    try:
        with get_conn() as c:
            r = c.execute(
                "SELECT COUNT(*) AS n FROM analytics_events WHERE event_type = ?",
                ("grading_failed",),
            ).fetchone()
            fail_count = list((r._d if IS_POSTGRES else dict(r)).values())[0] if r else 0
    except Exception:
        fail_count = 0

    return {
        "payments":     payments,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "picks": {
            "total": health["total"],
            "graded": health["graded"],
            "pending": health["pending"],
            "invalid_missing_date": health["missing_date"],
            "latest_graded": health["latest_graded"],
            "earliest_pending": health["earliest_pending"],
            "last_write": health["last_write"],
        },
        "invalid_rows": bad[:200],
        "leagues": leagues,
        "stale_leagues": [l["code"] for l in leagues if l["stale"]],
        "dormant_leagues": [l["code"] for l in leagues if l["dormant"]],
        "sync": {
            "last_success": last_ok[0]["created_at"] if last_ok else None,
            "last_failure": last_fail[0]["created_at"] if last_fail else None,
            "grading_failures": fail_count,
        },
    }


# ---------------------------------------------------------------------------
# Accumulator slips — a slip is one bet, recorded and graded as one
# ---------------------------------------------------------------------------
class SlipLeg(BaseModel):
    league: str
    home: str
    away: str
    pick_label: str
    match_date: str
    fair_odds: float | None = None
    pick_prob: float | None = None


class SlipIn(BaseModel):
    email: str
    legs: list[SlipLeg]
    combined_odds: float
    combined_prob: float | None = None
    stake: float | None = None
    tier_label: str | None = None


@app.post("/accumulator/slips")
@limiter.limit("30/minute")
def save_slip(request: Request, body: SlipIn,
              authorization: str | None = Header(default=None)) -> dict:
    """Record a built slip so it can be graded later.

    Accumulators were never persisted: the builder computed slips in the
    browser and nothing reached the database, so a subscriber could build for
    weeks with no record of whether any landed while the Track Record two
    clicks away claimed to show every published pick.

    Stored separately from picks_history on purpose — a slip's legs are
    correlated and it wins or loses whole, so four legs recorded as four picks
    would inflate the pick count and misstate the hit rate.
    """
    # Write under the verified caller, not whatever email was posted —
    # otherwise slips can be planted in another account.
    who, verified = caller_identity(authorization, body.email)
    if not verified or not who:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required",
                    "message": "Sign in to save a slip."},
        )
    from nigeria.db import record_slip, InvalidPick
    try:
        slip_id = record_slip(
            email=who,
            legs=[l.model_dump() for l in body.legs],
            combined_odds=body.combined_odds,
            combined_prob=body.combined_prob,
            stake=body.stake,
            tier_label=body.tier_label,
        )
    except InvalidPick as e:
        raise HTTPException(400, detail=str(e))
    return {"ok": True, "id": slip_id}


@app.get("/accumulator/slips")
@limiter.limit("60/minute")
def list_slips(request: Request, email: str, limit: int = 50,
               authorization: str | None = Header(default=None)) -> dict:
    """A user's slips with their outcome. `won` is null while any leg is open."""
    from nigeria.db import slips_for, match_scores
    from nigeria.grading import GradeResult, grade_pick, stored_correct
    # These are somebody's saved bets. The email came straight off the query
    # string, so anyone who knew an address could read that account's slips,
    # stakes and results. Identity must be proven, and the slips read are the
    # verified caller's own — a supplied email is never honoured.
    who, verified = caller_identity(authorization, email)
    if not verified or not who:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required",
                    "message": "Sign in to see your saved slips."},
        )
    slips = slips_for(who, max(1, min(limit, 200)))

    # Attach each leg's outcome. settle_slips() decides the slip but keeps only
    # the verdict, so a lost slip could not say WHICH leg lost it — with three
    # legs across three countries that is the first thing a reader wants.
    # Resolved on read rather than duplicated into the slip row, so a regrade
    # (as happened with Draw No Bet) is reflected without a migration.
    #
    # Graded from the match score, NOT by joining on pick_label. The label join
    # only resolved when the slip's exact market was also a published daily
    # pick, which it rarely is — slips come from the wider pool. Every leg of
    # all 11 saved slips read as ungraded because of it.
    # One query for every leg on the page. This was a per-leg lookup, each
    # opening its own connection: 11 slips of 3 legs meant 33 round trips to
    # render one list, and any leg missing from picks_history additionally
    # re-parsed an 840KB results CSV.
    scores = match_scores([
        (str(lg.get("match_date"))[:10], lg.get("league"), lg.get("home"), lg.get("away"))
        for sl in slips for lg in sl.get("legs", [])
    ])

    for sl in slips:
        for lg in sl.get("legs", []):
            score = scores.get((str(lg.get("match_date"))[:10], lg.get("league"),
                                lg.get("home"), lg.get("away")))
            if score is None:
                lg["correct"] = lg["actual_h"] = lg["actual_a"] = None
                lg["grading_result"] = None
                continue
            lg["actual_h"], lg["actual_a"] = score
            verdict = grade_pick(str(lg.get("pick_label") or ""), score[0], score[1])
            lg["grading_result"] = verdict.value
            # Keep the legacy field for older clients. Push and undecidable
            # both remain NULL there; grading_result is the precise contract.
            lg["correct"] = stored_correct(verdict)

        # Derive the verdict from the legs we just resolved rather than trusting
        # the stored column. settle_slips() only writes it on the daily refresh,
        # so a slip decided this afternoon would read "Open" until tomorrow;
        # the stored value is a cache, these legs are the evidence. Same rule as
        # settle_slips: one lost leg loses the slip immediately, a win needs
        # every leg in, and a push is neither.
        outcomes = [lg.get("grading_result") for lg in sl.get("legs", [])]
        unresolved = any(o in {None, GradeResult.UNDECIDABLE.value} for o in outcomes)
        if any(o == GradeResult.LOSS.value for o in outcomes):
            sl["won"] = 0
        elif unresolved:
            sl["won"] = None
        else:
            decided = [o for o in outcomes if o == GradeResult.WIN.value]
            sl["won"] = 1 if decided else None

    settled = [s for s in slips if s.get("won") is not None]
    hits = sum(1 for s in settled if s["won"])
    return {
        "slips": slips,
        "returned": len(slips),
        "settled": len(settled),
        "won": hits,
        # Never a rate over an empty sample.
        "hit_rate": (hits / len(settled)) if settled else None,
        # Counted from the same verdicts the rows above show, NOT from
        # slip_health(), which reads the stored `won` column that only the
        # daily refresh writes. Sourcing the tiles and the table differently
        # is how a table of settled slips sat under a "SETTLED 0" headline.
        "totals": {
            "total": len(slips),
            "settled": len(settled),
            "won": hits,
            "open": len(slips) - len(settled),
        },
    }


# ---------------------------------------------------------------------------
# Personal tracker — user-owned prices and stakes, never model performance
# ---------------------------------------------------------------------------
TrackerStatus = Literal["pending", "win", "loss", "push"]
TrackerSource = Literal["bankerai", "custom"]


class TrackedBetIn(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    date_placed: str = Field(min_length=10, max_length=40)
    match_date: str | None = Field(default=None, max_length=40)
    league: str | None = Field(default=None, max_length=32)
    home: str | None = Field(default=None, max_length=120)
    away: str | None = Field(default=None, max_length=120)
    pick_label: str | None = Field(default=None, max_length=80)
    market: str | None = Field(default=None, max_length=100)
    selection: str = Field(min_length=1, max_length=160)
    odds: float = Field(gt=1, le=10_000)
    stake: float = Field(gt=0, le=1_000_000_000_000)
    pick_prob: float | None = Field(default=None, ge=0, le=1)
    fair_odds: float | None = Field(default=None, ge=1, le=10_000)
    source: TrackerSource
    status: TrackerStatus = "pending"
    date_settled: str | None = Field(default=None, max_length=40)
    bookmaker: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=500)


class TrackerImportIn(BaseModel):
    bets: list[TrackedBetIn] = Field(max_length=500)


class TrackerStatusIn(BaseModel):
    status: TrackerStatus


class TrackerBankrollIn(BaseModel):
    bankroll: float = Field(ge=0, le=1_000_000_000_000)


def _tracker_owner(authorization: str | None, *, service: str = "tracker") -> str:
    """Account identity comes only from the verified Supabase bearer token."""
    owner = verified_email(authorization)
    if not owner:
        raise HTTPException(
            status_code=401,
            detail={"error": "login_required", "message": f"Sign in to sync your {service}."},
        )
    return owner


class SavedPickIn(BaseModel):
    match_date: str = Field(min_length=10, max_length=40)
    league: str = Field(min_length=1, max_length=32)
    home: str = Field(min_length=1, max_length=120)
    away: str = Field(min_length=1, max_length=120)
    pick_label: str = Field(min_length=1, max_length=80)


def _saved_pick_payload(row: dict) -> dict:
    """Expose canonical ledger facts, never a browser-supplied snapshot."""
    meta = LEAGUES.get(str(row.get("league") or ""), {})
    try:
        reasons = json.loads(row.get("reasons") or "[]")
    except (TypeError, json.JSONDecodeError):
        reasons = []
    if not isinstance(reasons, list):
        reasons = []
    correct = row.get("correct")
    voided = bool(row.get("voided"))
    fixture_id = public_fixture_id(
        league=row["league"], match_date=row["match_date"],
        home=row["home"], away=row["away"],
    )
    return {
        "saved_id": int(row["saved_id"]),
        "saved_at": row["saved_at"],
        "fixture_id": fixture_id,
        "selection_id": public_selection_id(
            fixture_id=fixture_id,
            market=row.get("market") or "1X2",
            pick_label=row["pick_label"],
        ),
        "league": row["league"],
        "league_name": meta.get("name", row["league"]),
        "flag": meta.get("flag", "⚽"),
        "date": row["match_date"],
        "kickoff_precision": kickoff_precision(row["match_date"]),
        "home": row["home"],
        "away": row["away"],
        "pick_team": row.get("pick_team") or "",
        "pick_label": row["pick_label"],
        "market": row.get("market") or "1X2",
        "selection": row.get("selection"),
        "pick_prob": float(row.get("pick_prob") or 0),
        "fair_odds": float(row.get("fair_odds") or 0),
        "book_odds": row.get("book_odds"),
        "edge": float(row.get("edge_vs_book") or 0),
        "confidence": float(row.get("confidence") or row.get("pick_prob") or 0),
        "expected_score": {
            "home": row.get("expected_h") if row.get("expected_h") is not None else 1,
            "away": row.get("expected_a") if row.get("expected_a") is not None else 1,
        },
        "actual_score": (
            {"home": row.get("actual_h"), "away": row.get("actual_a")}
            if row.get("actual_h") is not None and row.get("actual_a") is not None
            else None
        ),
        "correct": None if correct is None else bool(correct),
        "status": published_pick_status(correct=correct, voided=voided),
        "void_reason": row.get("void_reason") if voided else None,
        "reasons": reasons,
    }


@app.get("/saved-picks")
@limiter.limit("60/minute")
def list_saved_picks(request: Request, limit: int = 20, offset: int = 0,
                     authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import saved_picks_for
    owner = _tracker_owner(authorization, service="saved picks")
    rows, total = saved_picks_for(
        owner, limit=max(1, min(limit, 100)), offset=max(0, offset),
    )
    return {
        "picks": [_saved_pick_payload(row) for row in rows],
        "returned": len(rows),
        "total": total,
        "limit": max(1, min(limit, 100)),
        "offset": max(0, offset),
    }


@app.post("/saved-picks")
@limiter.limit("30/minute")
def create_saved_pick(request: Request, body: SavedPickIn,
                      authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import InvalidPick, save_pick_for, saved_picks_for
    owner = _tracker_owner(authorization, service="saved picks")

    # Reuse the same endpoint logic that produced the card. This proves the
    # selection is both in the published ledger and inside this caller's
    # current tier-capped slate; guessing a paid pick's natural key is not an
    # entitlement bypass.
    visible = picks(request=request, mode="upcoming", n=100,
                    authorization=authorization).get("picks", [])
    wanted = (
        body.match_date[:10], body.league.strip(), body.home.strip(),
        body.away.strip(), body.pick_label.strip(),
    )
    if not any(
        (str(p.get("date") or "")[:10], str(p.get("league") or ""),
         str(p.get("home") or ""), str(p.get("away") or ""),
         str(p.get("pick_label") or "")) == wanted
        for p in visible
    ):
        raise HTTPException(
            403,
            detail={
                "error": "pick_not_available",
                "message": "This pick is not in your current plan's published slate.",
            },
        )
    try:
        saved = save_pick_for(
            email=owner, match_date=wanted[0], league=wanted[1],
            home=wanted[2], away=wanted[3], pick_label=wanted[4],
        )
    except InvalidPick as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    rows, _ = saved_picks_for(owner, limit=1, offset=0)
    row = next((item for item in rows if int(item["saved_id"]) == int(saved["id"])), None)
    if row is None:
        raise HTTPException(500, detail="saved pick could not be read back")
    return {"pick": _saved_pick_payload(row)}


@app.delete("/saved-picks/{saved_id}")
@limiter.limit("60/minute")
def remove_saved_pick(request: Request, saved_id: int,
                      authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import delete_saved_pick_for
    owner = _tracker_owner(authorization, service="saved picks")
    if not delete_saved_pick_for(email=owner, saved_id=saved_id):
        raise HTTPException(404, detail="saved pick not found")
    return {"deleted": True, "id": saved_id}


def _public_tracked_bet(row: dict) -> dict:
    # The owner already knows their email. Excluding it keeps exported client
    # state free of a redundant personal identifier.
    return {key: value for key, value in row.items() if key != "email"}


@app.get("/tracker")
@limiter.limit("60/minute")
def tracker_snapshot(request: Request, limit: int = 500,
                     authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import tracked_bets_for, tracker_bankroll
    from nigeria.tracker import settle_tracked_bets
    owner = _tracker_owner(authorization)
    auto_settled = settle_tracked_bets(owner)
    rows = tracked_bets_for(owner, max(1, min(limit, 1000)))
    return {
        "bets": [_public_tracked_bet(row) for row in rows],
        "bankroll": tracker_bankroll(owner),
        "auto_settled": auto_settled,
        "storage": "account",
    }


@app.post("/tracker/bets")
@limiter.limit("60/minute")
def create_tracker_bet(request: Request, body: TrackedBetIn,
                       authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import InvalidPick
    from nigeria.tracker import save_tracked_bet
    owner = _tracker_owner(authorization)
    if body.status != "pending" or body.date_settled is not None:
        raise HTTPException(
            400,
            detail="New tracker records must start pending. Settle custom records through the update endpoint.",
        )
    try:
        row = save_tracked_bet(email=owner, raw=body.model_dump())
    except InvalidPick as exc:
        raise HTTPException(400, detail=str(exc)) from exc
    return {"bet": _public_tracked_bet(row)}


@app.post("/tracker/import")
@limiter.limit("10/minute")
def import_tracker_bets(request: Request, body: TrackerImportIn,
                        authorization: str | None = Header(default=None)) -> dict:
    from nigeria.tracker import import_tracked_bets
    owner = _tracker_owner(authorization)
    result = import_tracked_bets(
        email=owner,
        rows=[bet.model_dump() for bet in body.bets],
    )
    return result


@app.patch("/tracker/bets/{bet_id}")
@limiter.limit("60/minute")
def update_tracker_bet(request: Request, bet_id: str, body: TrackerStatusIn,
                       authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import tracked_bet_for, set_tracked_bet_status
    owner = _tracker_owner(authorization)
    current = tracked_bet_for(owner, bet_id)
    if current is None:
        raise HTTPException(404, detail="tracker bet not found")
    if current["source"] == "bankerai":
        raise HTTPException(
            409,
            detail="BankerAI-linked bets settle from the official result and cannot be manually changed.",
        )
    updated = set_tracked_bet_status(
        email=owner,
        bet_id=bet_id,
        status=body.status,
        source="manual",
    )
    return {"bet": _public_tracked_bet(updated or current)}


@app.delete("/tracker/bets/{bet_id}")
@limiter.limit("60/minute")
def remove_tracker_bet(request: Request, bet_id: str,
                       authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import delete_tracked_bet
    owner = _tracker_owner(authorization)
    if not delete_tracked_bet(email=owner, bet_id=bet_id):
        raise HTTPException(404, detail="tracker bet not found")
    return {"deleted": True, "id": bet_id}


@app.put("/tracker/bankroll")
@limiter.limit("60/minute")
def update_tracker_bankroll(request: Request, body: TrackerBankrollIn,
                            authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import set_tracker_bankroll
    owner = _tracker_owner(authorization)
    return {"bankroll": set_tracker_bankroll(owner, body.bankroll)}


class CoachConversationIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    context: dict = Field(default_factory=dict)
    messages: list[dict] = Field(min_length=1, max_length=60)


def _conversation_payload(row: dict, *, include_messages: bool) -> dict:
    try:
        context = json.loads(row.get("context_json") or "{}")
    except (TypeError, json.JSONDecodeError):
        context = {}
    payload = {
        "id": row["id"],
        "title": row["title"],
        "context": context if isinstance(context, dict) else {},
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }
    if include_messages:
        try:
            messages = json.loads(row.get("messages_json") or "[]")
        except (TypeError, json.JSONDecodeError):
            messages = []
        payload["messages"] = messages if isinstance(messages, list) else []
    return payload


@app.get("/coach/conversations")
@limiter.limit("60/minute")
def list_coach_conversations(request: Request, limit: int = 30,
                             authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import coach_conversations_for
    owner = _tracker_owner(authorization, service="Coach history")
    rows = coach_conversations_for(owner, max(1, min(limit, 100)))
    return {"conversations": [_conversation_payload(row, include_messages=False) for row in rows]}


@app.get("/coach/conversations/{conversation_id}")
@limiter.limit("60/minute")
def get_coach_conversation(request: Request, conversation_id: str,
                           authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import coach_conversation_for
    owner = _tracker_owner(authorization, service="Coach history")
    row = coach_conversation_for(owner, conversation_id)
    if row is None:
        raise HTTPException(404, detail="conversation not found")
    return {"conversation": _conversation_payload(row, include_messages=True)}


@app.put("/coach/conversations/{conversation_id}")
@limiter.limit("60/minute")
def put_coach_conversation(request: Request, conversation_id: str,
                           body: CoachConversationIn,
                           authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import InvalidPick, save_coach_conversation
    owner = _tracker_owner(authorization, service="Coach history")
    if not conversation_id or len(conversation_id) > 64 or not all(
        ch.isalnum() or ch in "_.:-" for ch in conversation_id
    ):
        raise HTTPException(400, detail="invalid conversation id")
    for message in body.messages:
        message_id = message.get("id")
        parts = message.get("parts")
        if message.get("role") not in {"user", "assistant"}:
            raise HTTPException(400, detail="invalid conversation role")
        if not isinstance(message_id, str) or not message_id or len(message_id) > 128:
            raise HTTPException(400, detail="invalid conversation message id")
        if (not isinstance(parts, list) or len(parts) > 100
                or any(not isinstance(part, dict) for part in parts)):
            raise HTTPException(400, detail="invalid conversation message parts")
    context_json = json.dumps(body.context, separators=(",", ":"))
    messages_json = json.dumps(body.messages, separators=(",", ":"))
    if len(context_json) > 8_000 or len(messages_json) > 200_000:
        raise HTTPException(413, detail="conversation is too large")
    try:
        row = save_coach_conversation(
            email=owner,
            conversation_id=conversation_id,
            title=body.title.strip(),
            context_json=context_json,
            messages_json=messages_json,
        )
    except InvalidPick as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    return {"conversation": _conversation_payload(row, include_messages=True)}


@app.delete("/coach/conversations/{conversation_id}")
@limiter.limit("60/minute")
def remove_coach_conversation(request: Request, conversation_id: str,
                              authorization: str | None = Header(default=None)) -> dict:
    from nigeria.db import delete_coach_conversation
    owner = _tracker_owner(authorization, service="Coach history")
    if not delete_coach_conversation(email=owner, conversation_id=conversation_id):
        raise HTTPException(404, detail="conversation not found")
    return {"deleted": True, "id": conversation_id}
