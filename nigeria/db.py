"""
Dual-backend persistence — SQLite for local dev, Postgres in production.

Which backend is used depends entirely on the DATABASE_URL environment
variable:
  - DATABASE_URL unset OR startswith "sqlite:" → SQLite at ROOT/bankerai.db
  - DATABASE_URL startswith "postgres://" or "postgresql://" → Postgres via psycopg

All callers keep using the same `?` placeholder SQL — we transparently rewrite
to `%s` for Postgres. Schema differences (AUTOINCREMENT vs SERIAL) are handled
by two ensure_schema() branches with equivalent DDL.

Schema:
  users            — waitlist signups + paid subscribers, referral codes
  picks_history    — every published football pick + outcome
  saved_picks      — account-owned bookmarks pointing at published picks
  sport_events     — provider-neutral basketball and tennis events
  sport_predictions — shadow predictions for sports under validation
  referrals        — who invited whom
  invites          — prototype invite codes
  feedback         — in-app feedback submissions
  analytics_events — event log
"""
from __future__ import annotations

import json
import math
import os
import re
import secrets
import hashlib
import hmac
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from nigeria.results import score_from_csv

ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "bankerai.db"

# ---- Backend detection -----------------------------------------------------
_url = (os.getenv("DATABASE_URL") or "").strip()
# Railway ships "postgres://"; psycopg wants "postgresql://".
_url = _url.replace("postgres://", "postgresql://", 1) if _url.startswith("postgres://") else _url
IS_POSTGRES = _url.startswith("postgresql://")

if IS_POSTGRES:
    import psycopg  # type: ignore[import]
    from psycopg.rows import dict_row  # type: ignore[import]


# ---- SQL dialects ----------------------------------------------------------
SCHEMA_SQLITE = """
CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    email           TEXT UNIQUE NOT NULL,
    whatsapp        TEXT NOT NULL,
    country         TEXT DEFAULT 'NG',
    state           TEXT,
    favourite_team  TEXT,
    tier            TEXT DEFAULT 'free',
    tier_interest   TEXT,
    referral_code   TEXT UNIQUE NOT NULL,
    referred_by     TEXT,
    signup_source   TEXT,
    created_at      TEXT NOT NULL,
    active          INTEGER DEFAULT 1,
    risk_tolerance  TEXT DEFAULT 'balanced',
    favourite_leagues TEXT DEFAULT '[]',
    favourite_teams TEXT DEFAULT '[]',
    preferred_markets TEXT DEFAULT '["1x2","double_chance","btts","over_under","handicap"]',
    preferences_updated_at TEXT,
    weekly_recap_enabled INTEGER DEFAULT 0,
    match_ready_enabled INTEGER DEFAULT 0,
    picks_alert_enabled INTEGER DEFAULT 0,
    weekly_review_enabled INTEGER DEFAULT 0,
    result_emails_enabled INTEGER DEFAULT 0,
    notification_preferences_updated_at TEXT,
    last_active_at TEXT,
    last_retention_email_at TEXT,
    retention_warning_sent_at TEXT,
    predict_limit_exempt_until TEXT,
    paystack_subscription_status TEXT,
    paystack_subscription_tier TEXT,
    paystack_last_failure_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users (referral_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users (referred_by);
CREATE INDEX IF NOT EXISTS idx_users_tier ON users (tier);

CREATE TABLE IF NOT EXISTS partner_attributions (
    user_email      TEXT PRIMARY KEY,
    partner_code    TEXT NOT NULL,
    campaign_code   TEXT NOT NULL,
    captured_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partner_attributions_campaign
    ON partner_attributions (campaign_code, partner_code);

CREATE TABLE IF NOT EXISTS partner_conversions (
    provider_reference TEXT PRIMARY KEY,
    user_email          TEXT NOT NULL,
    partner_code        TEXT NOT NULL,
    campaign_code       TEXT NOT NULL,
    tier                TEXT NOT NULL,
    provider            TEXT NOT NULL,
    verified_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partner_conversions_campaign
    ON partner_conversions (campaign_code, partner_code, verified_at);

CREATE TABLE IF NOT EXISTS founding_price_locks (
    email           TEXT NOT NULL,
    tier            TEXT NOT NULL,
    price_naira     INTEGER NOT NULL,
    active          INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (email, tier)
);

CREATE TABLE IF NOT EXISTS picks_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    pick_team       TEXT NOT NULL,
    pick_prob       REAL NOT NULL,
    confidence      REAL NOT NULL,
    fair_odds       REAL,
    edge_vs_book    REAL,
    expected_h      INTEGER,
    expected_a      INTEGER,
    actual_h        INTEGER,
    actual_a        INTEGER,
    -- Outcome data for markets that are not decided by the goals score.
    -- Cards (total yellows, HY+AY) and half-time goals live in the results
    -- CSVs but never reached the database, so "Under 4.5 bookings" had
    -- nothing to be graded against and was silently recorded as a loss.
    actual_cards    INTEGER,
    actual_ht_h     INTEGER,
    actual_ht_a     INTEGER,
    -- What the pick actually said, kept so the stored slate can be SERVED
    -- rather than re-derived. Without these the record holds a label but not
    -- the market it belonged to, the price it was struck at, or the reasoning
    -- shown to the reader.
    market          TEXT,
    selection       TEXT,
    book_odds       REAL,
    reasons         TEXT,
    correct         INTEGER,
    created_at      TEXT NOT NULL,
    UNIQUE(match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_picks_league ON picks_history (league);
CREATE INDEX IF NOT EXISTS idx_picks_correct ON picks_history (correct);
CREATE INDEX IF NOT EXISTS idx_picks_date ON picks_history (match_date);

-- One row per Lagos calendar day: the published pick shown as that day's
-- Banker of the Day, recorded when first chosen so its grade can be shown
-- later. Joined to picks_history for the result, never a copy of it.
CREATE TABLE IF NOT EXISTS banker_of_the_day (
    day             TEXT PRIMARY KEY,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    chosen_at       TEXT NOT NULL
);

-- URLs already sent to IndexNow, so the daily ping sends only what changed.
-- in_sitemap is 1 while the URL is listed in the live sitemap.
CREATE TABLE IF NOT EXISTS indexnow_urls (
    url             TEXT PRIMARY KEY,
    in_sitemap      INTEGER NOT NULL DEFAULT 1,
    last_submitted  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_picks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT NOT NULL,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    saved_at        TEXT NOT NULL,
    UNIQUE(email, match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_saved_picks_owner
    ON saved_picks (email, saved_at);

-- Provider-neutral foundation for future sports. Football stays in
-- picks_history until a deliberate migration, basketball and tennis use these
-- tables for shadow evaluation and are not served by any public endpoint.
CREATE TABLE IF NOT EXISTS sport_events (
    id              TEXT PRIMARY KEY,
    sport           TEXT NOT NULL,
    competition     TEXT NOT NULL,
    starts_at       TEXT NOT NULL,
    participant_a   TEXT NOT NULL,
    participant_b   TEXT NOT NULL,
    source          TEXT NOT NULL,
    source_event_id TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'scheduled',
    result_data     TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    UNIQUE(sport, source, source_event_id)
);
CREATE INDEX IF NOT EXISTS idx_sport_events_start ON sport_events (sport, starts_at);

CREATE TABLE IF NOT EXISTS sport_predictions (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id          TEXT NOT NULL,
    sport             TEXT NOT NULL,
    market_key        TEXT NOT NULL,
    selection_key     TEXT NOT NULL,
    line_value        REAL,
    line_key          TEXT NOT NULL DEFAULT '',
    model_probability REAL NOT NULL,
    fair_odds         REAL NOT NULL,
    book_odds         REAL,
    confidence        REAL NOT NULL,
    reasons           TEXT NOT NULL DEFAULT '[]',
    rules_version     TEXT NOT NULL,
    visibility        TEXT NOT NULL DEFAULT 'shadow',
    outcome           TEXT,
    void_reason       TEXT,
    recorded_at       TEXT NOT NULL,
    published_at      TEXT,
    settled_at        TEXT,
    result_data       TEXT,
    FOREIGN KEY(event_id) REFERENCES sport_events(id),
    UNIQUE(event_id, market_key, selection_key, line_key)
);
CREATE INDEX IF NOT EXISTS idx_sport_predictions_record
    ON sport_predictions (sport, visibility, recorded_at);
CREATE INDEX IF NOT EXISTS idx_sport_predictions_outcome
    ON sport_predictions (sport, outcome);

-- Accumulator slips. A slip is ONE bet, not N picks: the legs are correlated
-- and it either wins whole or loses whole, so recording four legs as four
-- independent picks would inflate the pick count and misstate the hit rate.
-- Kept out of picks_history for exactly that reason.
CREATE TABLE IF NOT EXISTS accumulator_slips (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    email           TEXT NOT NULL,
    legs            TEXT NOT NULL,      -- JSON array of {league,home,away,pick_label,pick_prob,fair_odds,match_date}
    leg_count       INTEGER NOT NULL,
    combined_odds   REAL NOT NULL,
    combined_prob   REAL,
    stake           REAL,
    tier_label      TEXT,               -- Safe / Balanced / Go big / Dream payout
    -- NULL until every leg has settled. A slip is only decided when the last
    -- leg is, so a partially-graded slip must not report a result.
    won             INTEGER,
    settled_at      TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_slips_email ON accumulator_slips (email);
CREATE INDEX IF NOT EXISTS idx_slips_won ON accumulator_slips (won);

-- Personal tracker records. These are the customer's own wagers and prices,
-- not BankerAI's published prediction ledger. Keeping them separate prevents
-- personal P&L from being mistaken for model performance.
CREATE TABLE IF NOT EXISTS tracked_bets (
    id              TEXT NOT NULL,
    email           TEXT NOT NULL,
    date_placed     TEXT NOT NULL,
    match_date      TEXT,
    league          TEXT,
    home            TEXT,
    away            TEXT,
    pick_label      TEXT,
    market          TEXT,
    selection       TEXT NOT NULL,
    odds            REAL NOT NULL,
    stake           REAL NOT NULL,
    pick_prob       REAL,
    fair_odds       REAL,
    source          TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    outcome_source  TEXT,
    date_settled    TEXT,
    bookmaker       TEXT,
    notes           TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY(email, id)
);
CREATE INDEX IF NOT EXISTS idx_tracked_bets_email ON tracked_bets (email, date_placed);
CREATE INDEX IF NOT EXISTS idx_tracked_bets_pending ON tracked_bets (email, status);

CREATE TABLE IF NOT EXISTS tracked_bet_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    bet_id          TEXT NOT NULL,
    email           TEXT NOT NULL,
    old_status      TEXT,
    new_status      TEXT NOT NULL,
    source          TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracked_events_bet ON tracked_bet_events (bet_id, created_at);

CREATE TABLE IF NOT EXISTS match_followups (
    email           TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    checked_day     TEXT NOT NULL,
    p_home          REAL NOT NULL,
    p_draw          REAL NOT NULL,
    p_away          REAL NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    created_at      TEXT NOT NULL,
    resolved_at     TEXT,
    PRIMARY KEY (email, league, home, away, checked_day)
);

CREATE TABLE IF NOT EXISTS tracker_profiles (
    email           TEXT PRIMARY KEY,
    bankroll        REAL NOT NULL DEFAULT 10000,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coach_conversations (
    id              TEXT NOT NULL,
    email           TEXT NOT NULL,
    title           TEXT NOT NULL,
    context_json    TEXT NOT NULL DEFAULT '{}',
    messages_json   TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY(email, id)
);
CREATE INDEX IF NOT EXISTS idx_coach_conversations_email ON coach_conversations (email, updated_at);

-- What /picks/pool actually served. NOT picks_history, deliberately.
--
-- One rule this codebase holds is that nothing is shown which is not on the
-- record. Another is that the published hit rate counts the picks we
-- published, and the pool emits ~45 market selections a day against
-- a published slate of a handful. Writing pool rows into picks_history would
-- satisfy the first rule by breaking the second — multiplying the denominator
-- of a number printed on the Track Record page with candidates nobody ever
-- committed to.
--
-- So the audit trail lives here instead, and nothing aggregates it into a hit
-- rate. Upserted on the same natural key picks_history uses, with counters,
-- because the pool is cached for 30 minutes and served to every caller in
-- that window: one row per distinct pick, not one per request.
CREATE TABLE IF NOT EXISTS served_pool_picks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    market          TEXT,
    selection       TEXT,
    pick_prob       REAL NOT NULL,
    fair_odds       REAL,
    confidence      REAL,
    serve_count     INTEGER NOT NULL DEFAULT 1,
    first_served_at TEXT NOT NULL,
    last_served_at  TEXT NOT NULL,
    UNIQUE(match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_served_pool_date ON served_pool_picks (match_date);

-- Product updates, newsletter style. Server-owned, admin-authored, read by
-- everyone.
--
-- A table rather than a file in the repo, because publishing an update should
-- not require a deploy. The alternative was a committed markdown file, which
-- couples "tell users what changed" to "ship code" and guarantees the note
-- goes out late or not at all.
--
-- `slug` is the natural key so re-running a seed cannot post the same update
-- twice. `published_at` is when it should appear, not when the row was
-- written, so an update can be staged.
CREATE TABLE IF NOT EXISTS announcements (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    summary         TEXT NOT NULL,
    body            TEXT NOT NULL,
    category        TEXT NOT NULL DEFAULT 'update',
    published_at    TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcements_published ON announcements (published_at);



CREATE TABLE IF NOT EXISTS referrals (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    referrer_code       TEXT NOT NULL,
    referred_email      TEXT NOT NULL,
    rewarded            INTEGER DEFAULT 0,
    reward_type         TEXT,
    created_at          TEXT NOT NULL,
    UNIQUE(referrer_code, referred_email)
);

CREATE TABLE IF NOT EXISTS invites (
    code            TEXT PRIMARY KEY,
    label           TEXT,
    max_uses        INTEGER DEFAULT 1,
    used            INTEGER DEFAULT 0,
    granted_tier    TEXT DEFAULT 'gold',
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email      TEXT,
    page            TEXT,
    rating          INTEGER,
    comment         TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_email ON feedback (user_email);
CREATE INDEX IF NOT EXISTS idx_feedback_page ON feedback (page);

CREATE TABLE IF NOT EXISTS analytics_events (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email      TEXT,
    event_type      TEXT NOT NULL,
    event_data      TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_email ON analytics_events (user_email);

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    at              TEXT NOT NULL,
    method          TEXT NOT NULL,
    path            TEXT NOT NULL,
    status          INTEGER,
    target_email    TEXT,
    detail          TEXT,
    client_hash     TEXT,
    user_agent      TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit_log (at);
CREATE INDEX IF NOT EXISTS idx_events_type ON analytics_events (event_type);

CREATE TABLE IF NOT EXISTS event_quota_days (
    identity        TEXT NOT NULL,
    event_type      TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, event_type, usage_date)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
    user_email     TEXT NOT NULL,
    kind           TEXT NOT NULL,
    dedupe_key     TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'pending',
    attempt_id     TEXT,
    attempted_at   TEXT NOT NULL,
    sent_at        TEXT,
    error          TEXT,
    PRIMARY KEY (user_email, kind, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_status
    ON notification_deliveries (status, attempted_at);

CREATE TABLE IF NOT EXISTS prediction_usage_days (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date)
);
CREATE TABLE IF NOT EXISTS prediction_usage_fixtures (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, fixture_key)
);
CREATE TABLE IF NOT EXISTS prediction_usage_scope_days (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    scope_key       TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, scope_key)
);
CREATE TABLE IF NOT EXISTS prediction_usage_scope_fixtures (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    scope_key       TEXT NOT NULL,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, scope_key, fixture_key)
);
-- First look: the one match a new visitor sees with every market showing.
-- One row per identity, written the first time it opens a match that has
-- markets. An empty fixture_key means the identity had checked matches
-- before this existed, so it was never a first visit.
CREATE TABLE IF NOT EXISTS first_look_matches (
    identity        TEXT PRIMARY KEY,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_intents (
    reference       TEXT PRIMARY KEY,
    email           TEXT NOT NULL,
    tier            TEXT NOT NULL,
    amount_minor    INTEGER NOT NULL,
    currency        TEXT NOT NULL,
    recurring       INTEGER NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'pending',
    replaces_subscription_code TEXT,
    new_subscription_code TEXT,
    replacement_status TEXT NOT NULL DEFAULT 'none',
    replacement_error TEXT,
    duration_days   INTEGER NOT NULL DEFAULT 32,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_intents_email ON payment_intents (email);

CREATE TABLE IF NOT EXISTS payment_checkout_reservations (
    email             TEXT PRIMARY KEY,
    reference         TEXT UNIQUE NOT NULL,
    tier              TEXT NOT NULL,
    recurring         INTEGER NOT NULL,
    authorization_url TEXT,
    access_code       TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);

-- Idempotency-Key replay for the checkout-start endpoints. key_hash is a
-- SHA-256 of route, owner email and the client key, so the raw key is never
-- stored. response_json stays NULL while the first request is in flight.
CREATE TABLE IF NOT EXISTS checkout_idempotency_keys (
    key_hash      TEXT PRIMARY KEY,
    email         TEXT NOT NULL,
    route         TEXT NOT NULL,
    fingerprint   TEXT NOT NULL,
    response_json TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_idempotency_created
    ON checkout_idempotency_keys (created_at);

CREATE TABLE IF NOT EXISTS payment_transactions (
    provider_reference     TEXT PRIMARY KEY,
    intent_reference       TEXT,
    email                  TEXT NOT NULL,
    tier                   TEXT NOT NULL,
    amount_minor           INTEGER NOT NULL,
    currency               TEXT NOT NULL,
    status                 TEXT NOT NULL,
    paid_at                TEXT NOT NULL,
    entitlement_expires_at TEXT,
    customer_code          TEXT,
    subscription_code      TEXT,
    fulfilled_at           TEXT,
    created_at             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_email ON payment_transactions (email);

CREATE TABLE IF NOT EXISTS payment_events (
    event_key          TEXT PRIMARY KEY,
    provider           TEXT NOT NULL,
    event_type         TEXT NOT NULL,
    provider_reference TEXT,
    user_email         TEXT,
    payload_hash       TEXT NOT NULL,
    status             TEXT NOT NULL DEFAULT 'received',
    attempts           INTEGER NOT NULL DEFAULT 1,
    first_received_at  TEXT NOT NULL,
    last_received_at   TEXT NOT NULL,
    processed_at       TEXT,
    error              TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_events_reference ON payment_events (provider_reference);

CREATE TABLE IF NOT EXISTS crypto_payments (
    id                  TEXT PRIMARY KEY,
    email               TEXT NOT NULL,
    tier                TEXT NOT NULL,
    coin                TEXT NOT NULL DEFAULT 'trc20/usdt',
    deposit_address     TEXT NOT NULL,
    expected_amount     REAL NOT NULL,
    nonce               TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'pending',
    value_received      REAL,
    txid                TEXT,
    confirmations       INTEGER DEFAULT 0,
    entitlement_expires_at TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE(deposit_address)
);
CREATE INDEX IF NOT EXISTS idx_crypto_email ON crypto_payments (email);
CREATE INDEX IF NOT EXISTS idx_crypto_status ON crypto_payments (status);
"""

SCHEMA_POSTGRES = """
CREATE TABLE IF NOT EXISTS users (
    id              SERIAL PRIMARY KEY,
    name            TEXT NOT NULL,
    email           TEXT UNIQUE NOT NULL,
    whatsapp        TEXT NOT NULL,
    country         TEXT DEFAULT 'NG',
    state           TEXT,
    favourite_team  TEXT,
    tier            TEXT DEFAULT 'free',
    tier_interest   TEXT,
    referral_code   TEXT UNIQUE NOT NULL,
    referred_by     TEXT,
    signup_source   TEXT,
    created_at      TEXT NOT NULL,
    active          INTEGER DEFAULT 1,
    risk_tolerance  TEXT DEFAULT 'balanced',
    favourite_leagues TEXT DEFAULT '[]',
    favourite_teams TEXT DEFAULT '[]',
    preferred_markets TEXT DEFAULT '["1x2","double_chance","btts","over_under","handicap"]',
    preferences_updated_at TEXT,
    weekly_recap_enabled INTEGER DEFAULT 0,
    match_ready_enabled INTEGER DEFAULT 0,
    picks_alert_enabled INTEGER DEFAULT 0,
    weekly_review_enabled INTEGER DEFAULT 0,
    result_emails_enabled INTEGER DEFAULT 0,
    notification_preferences_updated_at TEXT,
    last_active_at TEXT,
    last_retention_email_at TEXT,
    retention_warning_sent_at TEXT,
    predict_limit_exempt_until TEXT,
    paystack_subscription_status TEXT,
    paystack_subscription_tier TEXT,
    paystack_last_failure_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_referral_code ON users (referral_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users (referred_by);
CREATE INDEX IF NOT EXISTS idx_users_tier ON users (tier);

CREATE TABLE IF NOT EXISTS partner_attributions (
    user_email      TEXT PRIMARY KEY,
    partner_code    TEXT NOT NULL,
    campaign_code   TEXT NOT NULL,
    captured_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partner_attributions_campaign
    ON partner_attributions (campaign_code, partner_code);

CREATE TABLE IF NOT EXISTS partner_conversions (
    provider_reference TEXT PRIMARY KEY,
    user_email          TEXT NOT NULL,
    partner_code        TEXT NOT NULL,
    campaign_code       TEXT NOT NULL,
    tier                TEXT NOT NULL,
    provider            TEXT NOT NULL,
    verified_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_partner_conversions_campaign
    ON partner_conversions (campaign_code, partner_code, verified_at);

CREATE TABLE IF NOT EXISTS founding_price_locks (
    email           TEXT NOT NULL,
    tier            TEXT NOT NULL,
    price_naira     INTEGER NOT NULL,
    active          INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (email, tier)
);

CREATE TABLE IF NOT EXISTS picks_history (
    id              SERIAL PRIMARY KEY,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    pick_team       TEXT NOT NULL,
    pick_prob       DOUBLE PRECISION NOT NULL,
    confidence      DOUBLE PRECISION NOT NULL,
    fair_odds       DOUBLE PRECISION,
    edge_vs_book    DOUBLE PRECISION,
    expected_h      INTEGER,
    expected_a      INTEGER,
    actual_h        INTEGER,
    actual_a        INTEGER,
    -- Outcome data for markets that are not decided by the goals score.
    -- Cards (total yellows, HY+AY) and half-time goals live in the results
    -- CSVs but never reached the database, so "Under 4.5 bookings" had
    -- nothing to be graded against and was silently recorded as a loss.
    actual_cards    INTEGER,
    actual_ht_h     INTEGER,
    actual_ht_a     INTEGER,
    -- What the pick actually said, kept so the stored slate can be SERVED
    -- rather than re-derived. Without these the record holds a label but not
    -- the market it belonged to, the price it was struck at, or the reasoning
    -- shown to the reader.
    market          TEXT,
    selection       TEXT,
    book_odds       REAL,
    reasons         TEXT,
    correct         INTEGER,
    created_at      TEXT NOT NULL,
    UNIQUE(match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_picks_league ON picks_history (league);
CREATE INDEX IF NOT EXISTS idx_picks_correct ON picks_history (correct);
CREATE INDEX IF NOT EXISTS idx_picks_date ON picks_history (match_date);

-- One row per Lagos calendar day: the published pick shown as that day's
-- Banker of the Day, recorded when first chosen so its grade can be shown
-- later. Joined to picks_history for the result, never a copy of it.
CREATE TABLE IF NOT EXISTS banker_of_the_day (
    day             TEXT PRIMARY KEY,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    chosen_at       TEXT NOT NULL
);

-- URLs already sent to IndexNow, so the daily ping sends only what changed.
-- in_sitemap is 1 while the URL is listed in the live sitemap.
CREATE TABLE IF NOT EXISTS indexnow_urls (
    url             TEXT PRIMARY KEY,
    in_sitemap      INTEGER NOT NULL DEFAULT 1,
    last_submitted  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_picks (
    id              SERIAL PRIMARY KEY,
    email           TEXT NOT NULL,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    saved_at        TEXT NOT NULL,
    UNIQUE(email, match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_saved_picks_owner
    ON saved_picks (email, saved_at);

-- Provider-neutral foundation for future sports. Football stays in
-- picks_history until a deliberate migration, basketball and tennis use these
-- tables for shadow evaluation and are not served by any public endpoint.
CREATE TABLE IF NOT EXISTS sport_events (
    id              TEXT PRIMARY KEY,
    sport           TEXT NOT NULL,
    competition     TEXT NOT NULL,
    starts_at       TEXT NOT NULL,
    participant_a   TEXT NOT NULL,
    participant_b   TEXT NOT NULL,
    source          TEXT NOT NULL,
    source_event_id TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'scheduled',
    result_data     TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    UNIQUE(sport, source, source_event_id)
);
CREATE INDEX IF NOT EXISTS idx_sport_events_start ON sport_events (sport, starts_at);

CREATE TABLE IF NOT EXISTS sport_predictions (
    id                BIGSERIAL PRIMARY KEY,
    event_id          TEXT NOT NULL REFERENCES sport_events(id),
    sport             TEXT NOT NULL,
    market_key        TEXT NOT NULL,
    selection_key     TEXT NOT NULL,
    line_value        DOUBLE PRECISION,
    line_key          TEXT NOT NULL DEFAULT '',
    model_probability DOUBLE PRECISION NOT NULL,
    fair_odds         DOUBLE PRECISION NOT NULL,
    book_odds         DOUBLE PRECISION,
    confidence        DOUBLE PRECISION NOT NULL,
    reasons           TEXT NOT NULL DEFAULT '[]',
    rules_version     TEXT NOT NULL,
    visibility        TEXT NOT NULL DEFAULT 'shadow',
    outcome           TEXT,
    void_reason       TEXT,
    recorded_at       TEXT NOT NULL,
    published_at      TEXT,
    settled_at        TEXT,
    result_data       TEXT,
    UNIQUE(event_id, market_key, selection_key, line_key)
);
CREATE INDEX IF NOT EXISTS idx_sport_predictions_record
    ON sport_predictions (sport, visibility, recorded_at);
CREATE INDEX IF NOT EXISTS idx_sport_predictions_outcome
    ON sport_predictions (sport, outcome);

-- Accumulator slips. A slip is ONE bet, not N picks: the legs are correlated
-- and it either wins whole or loses whole, so recording four legs as four
-- independent picks would inflate the pick count and misstate the hit rate.
-- Kept out of picks_history for exactly that reason.
CREATE TABLE IF NOT EXISTS accumulator_slips (
    id              SERIAL PRIMARY KEY,
    email           TEXT NOT NULL,
    legs            TEXT NOT NULL,      -- JSON array of {league,home,away,pick_label,pick_prob,fair_odds,match_date}
    leg_count       INTEGER NOT NULL,
    combined_odds   REAL NOT NULL,
    combined_prob   REAL,
    stake           REAL,
    tier_label      TEXT,               -- Safe / Balanced / Go big / Dream payout
    -- NULL until every leg has settled. A slip is only decided when the last
    -- leg is, so a partially-graded slip must not report a result.
    won             INTEGER,
    settled_at      TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_slips_email ON accumulator_slips (email);
CREATE INDEX IF NOT EXISTS idx_slips_won ON accumulator_slips (won);

-- Personal tracker records. These are the customer's own wagers and prices,
-- not BankerAI's published prediction ledger. Keeping them separate prevents
-- personal P&L from being mistaken for model performance.
CREATE TABLE IF NOT EXISTS tracked_bets (
    id              TEXT NOT NULL,
    email           TEXT NOT NULL,
    date_placed     TEXT NOT NULL,
    match_date      TEXT,
    league          TEXT,
    home            TEXT,
    away            TEXT,
    pick_label      TEXT,
    market          TEXT,
    selection       TEXT NOT NULL,
    odds            DOUBLE PRECISION NOT NULL,
    stake           DOUBLE PRECISION NOT NULL,
    pick_prob       DOUBLE PRECISION,
    fair_odds       DOUBLE PRECISION,
    source          TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    outcome_source  TEXT,
    date_settled    TEXT,
    bookmaker       TEXT,
    notes           TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY(email, id)
);
CREATE INDEX IF NOT EXISTS idx_tracked_bets_email ON tracked_bets (email, date_placed);
CREATE INDEX IF NOT EXISTS idx_tracked_bets_pending ON tracked_bets (email, status);

CREATE TABLE IF NOT EXISTS tracked_bet_events (
    id              BIGSERIAL PRIMARY KEY,
    bet_id          TEXT NOT NULL,
    email           TEXT NOT NULL,
    old_status      TEXT,
    new_status      TEXT NOT NULL,
    source          TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracked_events_bet ON tracked_bet_events (bet_id, created_at);

CREATE TABLE IF NOT EXISTS match_followups (
    email           TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    checked_day     TEXT NOT NULL,
    p_home          DOUBLE PRECISION NOT NULL,
    p_draw          DOUBLE PRECISION NOT NULL,
    p_away          DOUBLE PRECISION NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending',
    created_at      TEXT NOT NULL,
    resolved_at     TEXT,
    PRIMARY KEY (email, league, home, away, checked_day)
);

CREATE TABLE IF NOT EXISTS tracker_profiles (
    email           TEXT PRIMARY KEY,
    bankroll        DOUBLE PRECISION NOT NULL DEFAULT 10000,
    updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coach_conversations (
    id              TEXT NOT NULL,
    email           TEXT NOT NULL,
    title           TEXT NOT NULL,
    context_json    TEXT NOT NULL DEFAULT '{}',
    messages_json   TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY(email, id)
);
CREATE INDEX IF NOT EXISTS idx_coach_conversations_email ON coach_conversations (email, updated_at);

-- What /picks/pool actually served. NOT picks_history, deliberately.
--
-- One rule this codebase holds is that nothing is shown which is not on the
-- record. Another is that the published hit rate counts the picks we
-- published, and the pool emits ~45 market selections a day against
-- a published slate of a handful. Writing pool rows into picks_history would
-- satisfy the first rule by breaking the second — multiplying the denominator
-- of a number printed on the Track Record page with candidates nobody ever
-- committed to.
--
-- So the audit trail lives here instead, and nothing aggregates it into a hit
-- rate. Upserted on the same natural key picks_history uses, with counters,
-- because the pool is cached for 30 minutes and served to every caller in
-- that window: one row per distinct pick, not one per request.
CREATE TABLE IF NOT EXISTS served_pool_picks (
    id              SERIAL PRIMARY KEY,
    match_date      TEXT NOT NULL,
    league          TEXT NOT NULL,
    home            TEXT NOT NULL,
    away            TEXT NOT NULL,
    pick_label      TEXT NOT NULL,
    market          TEXT,
    selection       TEXT,
    pick_prob       REAL NOT NULL,
    fair_odds       REAL,
    confidence      REAL,
    serve_count     INTEGER NOT NULL DEFAULT 1,
    first_served_at TEXT NOT NULL,
    last_served_at  TEXT NOT NULL,
    UNIQUE(match_date, league, home, away, pick_label)
);
CREATE INDEX IF NOT EXISTS idx_served_pool_date ON served_pool_picks (match_date);

-- Product updates, newsletter style. Server-owned, admin-authored, read by
-- everyone.
--
-- A table rather than a file in the repo, because publishing an update should
-- not require a deploy. The alternative was a committed markdown file, which
-- couples "tell users what changed" to "ship code" and guarantees the note
-- goes out late or not at all.
--
-- `slug` is the natural key so re-running a seed cannot post the same update
-- twice. `published_at` is when it should appear, not when the row was
-- written, so an update can be staged.
CREATE TABLE IF NOT EXISTS announcements (
    id              SERIAL PRIMARY KEY,
    slug            TEXT NOT NULL UNIQUE,
    title           TEXT NOT NULL,
    summary         TEXT NOT NULL,
    body            TEXT NOT NULL,
    category        TEXT NOT NULL DEFAULT 'update',
    published_at    TEXT NOT NULL,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_announcements_published ON announcements (published_at);



CREATE TABLE IF NOT EXISTS referrals (
    id                  SERIAL PRIMARY KEY,
    referrer_code       TEXT NOT NULL,
    referred_email      TEXT NOT NULL,
    rewarded            INTEGER DEFAULT 0,
    reward_type         TEXT,
    created_at          TEXT NOT NULL,
    UNIQUE(referrer_code, referred_email)
);

CREATE TABLE IF NOT EXISTS invites (
    code            TEXT PRIMARY KEY,
    label           TEXT,
    max_uses        INTEGER DEFAULT 1,
    used            INTEGER DEFAULT 0,
    granted_tier    TEXT DEFAULT 'gold',
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
    id              SERIAL PRIMARY KEY,
    user_email      TEXT,
    page            TEXT,
    rating          INTEGER,
    comment         TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_email ON feedback (user_email);
CREATE INDEX IF NOT EXISTS idx_feedback_page ON feedback (page);

CREATE TABLE IF NOT EXISTS analytics_events (
    id              SERIAL PRIMARY KEY,
    user_email      TEXT,
    event_type      TEXT NOT NULL,
    event_data      TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_email ON analytics_events (user_email);

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id              SERIAL PRIMARY KEY,
    at              TEXT NOT NULL,
    method          TEXT NOT NULL,
    path            TEXT NOT NULL,
    status          INTEGER,
    target_email    TEXT,
    detail          TEXT,
    client_hash     TEXT,
    user_agent      TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit_log (at);
CREATE INDEX IF NOT EXISTS idx_events_type ON analytics_events (event_type);

CREATE TABLE IF NOT EXISTS event_quota_days (
    identity        TEXT NOT NULL,
    event_type      TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, event_type, usage_date)
);

CREATE TABLE IF NOT EXISTS notification_deliveries (
    user_email     TEXT NOT NULL,
    kind           TEXT NOT NULL,
    dedupe_key     TEXT NOT NULL,
    status         TEXT NOT NULL DEFAULT 'pending',
    attempt_id     TEXT,
    attempted_at   TEXT NOT NULL,
    sent_at        TEXT,
    error          TEXT,
    PRIMARY KEY (user_email, kind, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notification_deliveries_status
    ON notification_deliveries (status, attempted_at);

CREATE TABLE IF NOT EXISTS prediction_usage_days (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date)
);
CREATE TABLE IF NOT EXISTS prediction_usage_fixtures (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, fixture_key)
);
CREATE TABLE IF NOT EXISTS prediction_usage_scope_days (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    scope_key       TEXT NOT NULL,
    used            INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, scope_key)
);
CREATE TABLE IF NOT EXISTS prediction_usage_scope_fixtures (
    identity        TEXT NOT NULL,
    usage_date      TEXT NOT NULL,
    scope_key       TEXT NOT NULL,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    PRIMARY KEY (identity, usage_date, scope_key, fixture_key)
);
-- First look: the one match a new visitor sees with every market showing.
-- One row per identity, written the first time it opens a match that has
-- markets. An empty fixture_key means the identity had checked matches
-- before this existed, so it was never a first visit.
CREATE TABLE IF NOT EXISTS first_look_matches (
    identity        TEXT PRIMARY KEY,
    fixture_key     TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_intents (
    reference       TEXT PRIMARY KEY,
    email           TEXT NOT NULL,
    tier            TEXT NOT NULL,
    amount_minor    BIGINT NOT NULL,
    currency        TEXT NOT NULL,
    recurring       INTEGER NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'pending',
    replaces_subscription_code TEXT,
    new_subscription_code TEXT,
    replacement_status TEXT NOT NULL DEFAULT 'none',
    replacement_error TEXT,
    duration_days   INTEGER NOT NULL DEFAULT 32,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_intents_email ON payment_intents (email);

CREATE TABLE IF NOT EXISTS payment_checkout_reservations (
    email             TEXT PRIMARY KEY,
    reference         TEXT UNIQUE NOT NULL,
    tier              TEXT NOT NULL,
    recurring         INTEGER NOT NULL,
    authorization_url TEXT,
    access_code       TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);

-- Idempotency-Key replay for the checkout-start endpoints. key_hash is a
-- SHA-256 of route, owner email and the client key, so the raw key is never
-- stored. response_json stays NULL while the first request is in flight.
CREATE TABLE IF NOT EXISTS checkout_idempotency_keys (
    key_hash      TEXT PRIMARY KEY,
    email         TEXT NOT NULL,
    route         TEXT NOT NULL,
    fingerprint   TEXT NOT NULL,
    response_json TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkout_idempotency_created
    ON checkout_idempotency_keys (created_at);

CREATE TABLE IF NOT EXISTS payment_transactions (
    provider_reference     TEXT PRIMARY KEY,
    intent_reference       TEXT,
    email                  TEXT NOT NULL,
    tier                   TEXT NOT NULL,
    amount_minor           BIGINT NOT NULL,
    currency               TEXT NOT NULL,
    status                 TEXT NOT NULL,
    paid_at                TEXT NOT NULL,
    entitlement_expires_at TEXT,
    customer_code          TEXT,
    subscription_code      TEXT,
    fulfilled_at           TEXT,
    created_at             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_email ON payment_transactions (email);

CREATE TABLE IF NOT EXISTS payment_events (
    event_key          TEXT PRIMARY KEY,
    provider           TEXT NOT NULL,
    event_type         TEXT NOT NULL,
    provider_reference TEXT,
    user_email         TEXT,
    payload_hash       TEXT NOT NULL,
    status             TEXT NOT NULL DEFAULT 'received',
    attempts           INTEGER NOT NULL DEFAULT 1,
    first_received_at  TEXT NOT NULL,
    last_received_at   TEXT NOT NULL,
    processed_at       TEXT,
    error              TEXT
);
CREATE INDEX IF NOT EXISTS idx_payment_events_reference ON payment_events (provider_reference);

CREATE TABLE IF NOT EXISTS crypto_payments (
    id                  TEXT PRIMARY KEY,
    email               TEXT NOT NULL,
    tier                TEXT NOT NULL,
    coin                TEXT NOT NULL DEFAULT 'trc20/usdt',
    deposit_address     TEXT NOT NULL,
    expected_amount     DOUBLE PRECISION NOT NULL,
    nonce               TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'pending',
    value_received      DOUBLE PRECISION,
    txid                TEXT,
    confirmations       INTEGER DEFAULT 0,
    entitlement_expires_at TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE(deposit_address)
);
CREATE INDEX IF NOT EXISTS idx_crypto_email ON crypto_payments (email);
CREATE INDEX IF NOT EXISTS idx_crypto_status ON crypto_payments (status);
"""


# ---- Postgres wrapper ------------------------------------------------------
class _PgCursorRow:
    """Wrap a psycopg row (dict) so callers can do row["name"] and row[0]."""
    __slots__ = ("_d", "_vals")

    def __init__(self, d: dict):
        self._d = d
        self._vals = list(d.values())

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._vals[key]
        return self._d[key]

    def __iter__(self):
        return iter(self._vals)

    def keys(self):
        return self._d.keys()


class _PgConn:
    """Wraps a psycopg connection so it quacks like sqlite3.Connection for our uses.

    Rewrites `?` placeholders to `%s` and returns a fetch-cursor for callers
    that chain `.execute(...).fetchone()` or `.fetchall()`.
    """
    def __init__(self, conn):
        self._conn = conn

    def _tr(self, sql: str) -> str:
        # Replace ? with %s ONLY outside of quoted strings — quick and safe
        # enough for our SQL, which never uses ? inside literals.
        return sql.replace("?", "%s")

    def execute(self, sql: str, args=()):
        cur = self._conn.cursor()
        if args:
            # With parameters, psycopg reads every % as a placeholder, so a
            # literal one (LIKE 'deleted:%') must be doubled. Not %s: some
            # callers write their own Postgres placeholders. Without
            # parameters it leaves the SQL alone and doubling would be wrong.
            cur.execute(self._tr(re.sub(r"%(?!s)", "%%", sql)), tuple(args))
        else:
            cur.execute(self._tr(sql), None)
        return _PgFetchCursor(cur)

    def executescript(self, script: str):
        # psycopg can execute multiple statements per execute() when
        # semicolon-separated, but only when the driver is in simple mode.
        # Split and execute one-by-one for safety.
        stmts = _split_sql_statements(script)
        cur = self._conn.cursor()
        for s in stmts:
            cur.execute(s)

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


def _split_sql_statements(script: str) -> "list[str]":
    """Split a schema script into statements, ignoring semicolons in comments.

    This existed inline as `script.split(";")`, which is wrong the moment a
    `--` comment contains one. It did: a comment in served_pool_picks read
    "... not on the record; the rule it ALSO holds ...", the split cut it in
    half, and the back half was handed to Postgres as SQL:

        psycopg.errors.SyntaxError: syntax error at or near "the"

    ensure_schema() runs at startup, so the container died on boot and every
    deploy failed. It never showed up locally because the tests run on SQLite,
    whose native executescript() understands comments — the split is only
    reached on Postgres. A prose comment could therefore take production down
    while the whole suite stayed green.

    Comments are stripped before splitting, quote-aware so a `--` inside a
    string literal survives.
    """
    cleaned: list[str] = []
    for line in script.splitlines():
        quote = None
        for i, ch in enumerate(line):
            if quote:
                if ch == quote:
                    quote = None
            elif ch in ("'", '"'):
                quote = ch
            elif ch == "-" and line[i + 1:i + 2] == "-":
                line = line[:i]
                break
        cleaned.append(line)
    return [s.strip() for s in "\n".join(cleaned).split(";") if s.strip()]


class _PgFetchCursor:
    """A psycopg cursor wrapper that returns _PgCursorRow objects."""
    def __init__(self, cur):
        self._cur = cur

    def fetchone(self):
        row = self._cur.fetchone()
        return _PgCursorRow(row) if row else None

    def fetchall(self):
        return [_PgCursorRow(r) for r in self._cur.fetchall()]

    def __iter__(self):
        for r in self._cur:
            yield _PgCursorRow(r)

    @property
    def rowcount(self):
        return self._cur.rowcount


# ---- Connection factory ----------------------------------------------------
@contextmanager
def get_conn():
    if IS_POSTGRES:
        raw = psycopg.connect(_url, row_factory=dict_row)
        try:
            yield _PgConn(raw)
            raw.commit()
        finally:
            raw.close()
    else:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()


# ---- Schema management -----------------------------------------------------
def _columns(c, table: str) -> set[str]:
    """Column names on `table`, read without locking it.

    Cached per connection-and-table for the life of one migration run, since
    the loops below ask repeatedly and the answer cannot change underneath us
    while we hold the schema lock.
    """
    cache = getattr(c, "_column_cache", None)
    if cache is None:
        cache = {}
        try:
            c._column_cache = cache
        except AttributeError:      # sqlite3.Connection forbids attributes
            pass
    if table not in cache:
        if IS_POSTGRES:
            rows = c.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'public' AND table_name = ?", (table,)
            ).fetchall()
            cache[table] = {r["column_name"] for r in rows}
        else:
            rows = c.execute(f"PRAGMA table_info({table})").fetchall()
            cache[table] = {r["name"] for r in rows}
    return cache[table]


#: Databases whose migrations this process has already run. Keyed by database
#: identity rather than a bare bool so a test that repoints DB_PATH at a fresh
#: file still gets a schema, while production runs the migrations once.
_schema_ready: set[str] = set()
_schema_lock = threading.Lock()


def ensure_schema(force: bool = False) -> None:
    """Idempotent, and cheap after the first call in a process.

    WHY THE GUARD

    This function is called at the top of some thirty database helpers, which
    made it run on essentially every request. That was affordable on SQLite and
    ruinous on Postgres: each run issued sixteen ALTER TABLE statements and two
    UPDATEs, and ALTER TABLE takes an AccessExclusiveLock — the strictest lock
    Postgres has, blocking every other read and write on the table — *even when
    the column already exists and the statement does nothing*. IF NOT EXISTS
    stops the error, not the lock.

    Concurrent requests therefore queued behind each other for a lock none of
    them needed, took them in different orders, and deadlocked. On 2026-08-20
    that returned 500s for 5 of 46 requests in a twelve-minute window, three of
    them on /auth/ensure_user — so a visitor signing up while anyone else was
    using the site could end up with a Supabase session and no account row,
    which is the exact failure that endpoint exists to prevent.

    Migrations belong at startup, not in the request path. Pass force=True to
    re-run them deliberately (a migration script, a test).
    """
    key = _url if IS_POSTGRES else str(DB_PATH)
    if not force and key in _schema_ready:
        return
    with _schema_lock:
        # Re-check inside the lock: sync endpoints run in a threadpool, so
        # several threads can arrive here together on a cold process.
        if not force and key in _schema_ready:
            return
        _run_migrations()
        _schema_ready.add(key)


def _run_migrations() -> None:
    schema = SCHEMA_POSTGRES if IS_POSTGRES else SCHEMA_SQLITE
    with get_conn() as c:
        c.executescript(schema)
        # Only accounts that existed before this allowance launched receive
        # the transition window. Fresh databases already have the column in
        # their base schema, so they must not manufacture grandfathered users.
        grandfather_existing_paid = "predict_limit_exempt_until" not in _columns(c, "users")
        migrations = [
            ("risk_tolerance",    "TEXT DEFAULT 'balanced'"),
            ("favourite_leagues", "TEXT DEFAULT '[]'"),
            ("favourite_teams",   "TEXT DEFAULT '[]'"),
            ("preferred_markets", "TEXT DEFAULT '[\"1x2\",\"double_chance\",\"btts\",\"over_under\",\"handicap\"]'"),
            ("preferences_updated_at", "TEXT"),
            # Explicitly opted-in retention channels. Existing accounts remain
            # off after migration; transactional payment email is separate.
            ("weekly_recap_enabled", "INTEGER DEFAULT 0"),
            ("match_ready_enabled", "INTEGER DEFAULT 0"),
            # Gold+ early pick alert. Off until the member switches it on.
            ("picks_alert_enabled", "INTEGER DEFAULT 0"),
            # Silver+ Monday review of the member's own saved picks and bets.
            ("weekly_review_enabled", "INTEGER DEFAULT 0"),
            # Email the result of every match checked (match_followups).
            ("result_emails_enabled", "INTEGER DEFAULT 0"),
            # Plan-offer emails (nigeria/offers.py, Dec 2026). Opt-out: the
            # privacy notice says we may send occasional offers about plans,
            # each with a link that sets this and stops them for good.
            ("offers_opt_out", "INTEGER DEFAULT 0"),
            ("offers_opt_out_at", "TEXT"),
            ("notification_preferences_updated_at", "TEXT"),
            ("last_active_at", "TEXT"),
            ("last_retention_email_at", "TEXT"),
            # Data-retention schedule: when the "inactive for 24 months"
            # warning went out (nigeria/data_retention.py, 24 Nov 2026).
            ("retention_warning_sent_at", "TEXT"),
            # Subscription tracking (Paystack)
            ("paystack_customer_code",     "TEXT"),
            ("paystack_subscription_code", "TEXT"),
            ("paystack_last_reference",    "TEXT"),
            ("paystack_subscription_status", "TEXT"),
            ("paystack_subscription_tier", "TEXT"),
            ("paystack_last_failure_at", "TEXT"),
            ("tier_expires_at",            "TEXT"),
            ("predict_limit_exempt_until", "TEXT"),
            # Founding-member pricing.
            #
            # locked_price_naira is written ONCE, at the first successful
            # payment, and never recomputed — that is what makes the founding
            # rate survive the cap closing. It doubles as the "has ever paid"
            # marker the spot counter uses, which is why it is never cleared
            # on cancellation: a cancelled member used a spot, and clearing it
            # would let the same 500 spots be sold twice.
            ("locked_price_naira",         "INTEGER"),
            ("founding_member",            "INTEGER DEFAULT 0"),
        ]
        # Read which columns exist before altering anything. ADD COLUMN IF NOT
        # EXISTS would be correct but still takes an AccessExclusiveLock on
        # every call; asking information_schema first is a plain read, so the
        # steady state — every column already present — touches no lock at all.
        # That also keeps two replicas booting at once from deadlocking.
        for col, ddl in migrations:
            if col not in _columns(c, "users"):
                c.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")

        # Referral rewards (9 Nov 2026). `rewarded` existed but was never set;
        # these record when a reward was applied and how many days it gave, so
        # the monthly cap can be counted from the table itself.
        for col, ddl in (("rewarded_at", "TEXT"), ("reward_days", "INTEGER DEFAULT 0")):
            if col not in _columns(c, "referrals"):
                c.execute(f"ALTER TABLE referrals ADD COLUMN {col} {ddl}")

        # Existing recurring customers predate the explicit billing-state
        # columns. Preserve their current subscription and tier so a verified
        # renewal can still restore access after an expiry sweep.
        c.execute(
            "UPDATE users SET "
            "paystack_subscription_status = COALESCE(paystack_subscription_status, 'active'), "
            "paystack_subscription_tier = COALESCE(paystack_subscription_tier, tier) "
            "WHERE paystack_subscription_code IS NOT NULL "
            "AND tier IN ('silver','gold','diamond')"
        )

        if grandfather_existing_paid:
            now = datetime.now(timezone.utc)
            fallback = (now + timedelta(days=30)).isoformat(timespec="seconds")
            # Honour the current paid period when it extends beyond the
            # 30-day fallback. Accounts with no recorded expiry still receive
            # a full month to adjust to the new allowance.
            c.execute(
                "UPDATE users SET predict_limit_exempt_until = "
                "CASE WHEN tier_expires_at IS NOT NULL AND tier_expires_at > ? "
                "THEN tier_expires_at ELSE ? END "
                "WHERE tier IN ('silver','gold','diamond')",
                (now.isoformat(timespec="seconds"), fallback),
            )

        ts = now_iso()
        c.execute(
            "INSERT INTO founding_price_locks "
            "(email,tier,price_naira,active,created_at,updated_at) "
            "SELECT email,tier,locked_price_naira,1,?,? FROM users "
            "WHERE founding_member = 1 AND locked_price_naira IS NOT NULL "
            "AND tier IN ('silver','gold','diamond') "
            "ON CONFLICT(email,tier) DO NOTHING",
            (ts, ts),
        )

        # picks_history gained outcome columns for non-goals markets.
        pick_migrations = [
            ("actual_cards", "INTEGER"),
            ("actual_ht_h",  "INTEGER"),
            ("actual_ht_a",  "INTEGER"),
            ("market",       "TEXT"),
            ("selection",    "TEXT"),
            ("book_odds",    "REAL"),
            ("reasons",      "TEXT"),
            # A pick can end in three states, not two: won, lost, or never
            # settled. Draw No Bet on a draw returns the stake. A fixture
            # postponed after we published is never played. A cards market has
            # no cards feed for that league. All three used to sit at
            # `correct IS NULL` — indistinguishable from "kicked off an hour
            # ago" — so they accumulated in the pending queue for ever.
            ("voided",       "INTEGER"),
            ("void_reason",  "TEXT"),
        ]
        for col, ddl in pick_migrations:
            if col not in _columns(c, "picks_history"):
                c.execute(f"ALTER TABLE picks_history ADD COLUMN {col} {ddl}")

        if "attempt_id" not in _columns(c, "notification_deliveries"):
            c.execute("ALTER TABLE notification_deliveries ADD COLUMN attempt_id TEXT")

        crypto_migrations = [
            ("entitlement_expires_at", "TEXT"),
        ]
        for col, ddl in crypto_migrations:
            if col not in _columns(c, "crypto_payments"):
                c.execute(f"ALTER TABLE crypto_payments ADD COLUMN {col} {ddl}")

        payment_intent_migrations = [
            ("replaces_subscription_code", "TEXT"),
            ("new_subscription_code", "TEXT"),
            ("replacement_status", "TEXT NOT NULL DEFAULT 'none'"),
            ("replacement_error", "TEXT"),
            # How long the payment buys. 32 for every monthly one-off and
            # every row that predates the Week Pass, 7 for a Week Pass.
            ("duration_days", "INTEGER NOT NULL DEFAULT 32"),
        ]
        for col, ddl in payment_intent_migrations:
            if col not in _columns(c, "payment_intents"):
                c.execute(f"ALTER TABLE payment_intents ADD COLUMN {col} {ddl}")

        # Post-launch, "waitlist" is the wrong word for someone who already has
        # full free-tier access. The two tiers grant identical entitlements —
        # 3 picks/day each — so this only changes the label a user reads, not
        # what they can do. Before launch it was accurate; now it tells a
        # signed-up user they are still queuing for a product that is live.
        c.execute("UPDATE users SET tier = 'free' WHERE tier = 'waitlist'")



# ---- Helpers ---------------------------------------------------------------
def new_referral_code(prefix: str = "BK") -> str:
    """6-char alphanumeric code prefixed with 2 brand letters."""
    alphabet = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
    return prefix + "".join(secrets.choice(alphabet) for _ in range(4))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _integrity_error() -> tuple[type[Exception], ...]:
    """Both SQLite and psycopg raise their own IntegrityError classes."""
    if IS_POSTGRES:
        return (psycopg.errors.UniqueViolation, psycopg.errors.IntegrityError)
    return (sqlite3.IntegrityError,)


def _since_days_sql(days: int, col: str = "created_at") -> str:
    """Portable "created_at within last N days" clause."""
    if IS_POSTGRES:
        return f"{col} > (NOW() - INTERVAL '{int(days)} days')::text"
    return f"{col} > datetime('now', '-{int(days)} days')"


# ---- User ops --------------------------------------------------------------
def create_user(*, name: str, email: str, whatsapp: str,
                country: str = "NG", state: str = "",
                favourite_team: str = "", tier_interest: str = "",
                signup_source: str = "", referred_by: str | None = None,
                tier: str = "free") -> tuple[str, bool]:
    """Returns (referral_code, is_new). Silent dedupe by email."""
    ensure_schema()
    email_norm = email.strip().lower()
    with get_conn() as c:
        row = c.execute(
            "SELECT referral_code FROM users WHERE email = ?", (email_norm,)
        ).fetchone()
        if row:
            return row["referral_code"], False

        # Several React surfaces can discover the same new Supabase session at
        # once. The old SELECT-then-INSERT let both requests see no row, after
        # which one crashed on users.email's unique constraint. Make the
        # database arbitrate that race. SQLite and Postgres both support this
        # form, so the two production/development paths stay aligned.
        for _ in range(20):
            code = new_referral_code()
            inserted = c.execute(
                """INSERT INTO users
                   (name, email, whatsapp, country, state, favourite_team, tier,
                    tier_interest, referral_code, referred_by, signup_source, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT DO NOTHING""",
                (name.strip(), email_norm, whatsapp.strip(), country, state,
                 favourite_team.strip(), tier, tier_interest, code,
                 (referred_by or None), signup_source, now_iso()),
            )

            if inserted.rowcount:
                if referred_by:
                    c.execute(
                        "INSERT INTO referrals "
                        "(referrer_code, referred_email, created_at) "
                        "VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                        (referred_by, email_norm, now_iso()),
                    )
                return code, True

            # Another request inserted this email while this transaction was
            # waiting on the unique index. Return its real code and report that
            # this call did not create the account.
            row = c.execute(
                "SELECT referral_code FROM users WHERE email = ?", (email_norm,)
            ).fetchone()
            if row:
                return row["referral_code"], False
            # No email row means the candidate referral code collided. The
            # conflict was safely ignored, so this transaction can retry.

        raise RuntimeError("could not allocate a unique referral code")


def count_users(tier: str | None = None) -> int:
    ensure_schema()
    with get_conn() as c:
        if tier:
            return c.execute(
                "SELECT COUNT(*) FROM users WHERE tier = ?", (tier,)
            ).fetchone()[0]
        return c.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def attach_late_referral(*, email: str, referral_code: str,
                         max_age_hours: int = 24) -> bool:
    """Record a referral on an account that was created a moment earlier
    without one.

    A first authenticated write can create the account before the browser's
    bootstrap request carries the invite code. Without this bounded repair,
    the inviter would silently lose attribution.

    Only a fresh account with no referrer is touched, only by a real member's
    code, and never by its own: an old account cannot be claimed by whoever
    next sends a code.
    """
    ensure_schema()
    email_norm = email.strip().lower()
    code = (referral_code or "").strip().upper()
    if not code:
        return False
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=max_age_hours)).isoformat()
    with get_conn() as c:
        owner = c.execute(
            "SELECT email FROM users WHERE referral_code = ?", (code,)
        ).fetchone()
        owner_email = (owner["email"] if owner is not None else None)
        if not owner_email or str(owner_email).lower() == email_norm:
            return False
        updated = c.execute(
            "UPDATE users SET referred_by = ? WHERE email = ? AND referred_by IS NULL "
            "AND created_at >= ?",
            (code, email_norm, cutoff),
        )
        if not updated.rowcount:
            return False
        c.execute(
            "INSERT INTO referrals (referrer_code, referred_email, created_at) "
            "VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
            (code, email_norm, now_iso()),
        )
        return True


def user_by_referral_code(code: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM users WHERE referral_code = ?", (code,)
        ).fetchone()
        return dict(row._d) if row and IS_POSTGRES else (dict(row) if row else None)


def get_user_by_email(email: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM users WHERE email = ?", (email.strip().lower(),),
        ).fetchone()
        return (row._d if row and IS_POSTGRES else (dict(row) if row else None))


def record_partner_attribution(*, email: str, partner_code: str | None) -> bool:
    """Bind a newly created account to its first valid partner campaign.

    The caller supplies only the short link code.  The campaign is resolved
    from the server registry, and the primary key makes attribution immutable.
    Returning users can therefore never be reassigned by opening another link.
    """
    from nigeria.partner_attribution import resolve_partner_campaign

    campaign = resolve_partner_campaign(partner_code)
    email_norm = email.strip().lower()
    if not campaign or not email_norm:
        return False
    ensure_schema()
    with get_conn() as c:
        inserted = c.execute(
            "INSERT INTO partner_attributions "
            "(user_email,partner_code,campaign_code,captured_at) "
            "VALUES (?,?,?,?) ON CONFLICT(user_email) DO NOTHING",
            (email_norm, campaign.partner_code, campaign.campaign_code, now_iso()),
        )
    return bool(inserted.rowcount)


def partner_attribution_for_email(email: str) -> dict | None:
    """Return internal first-touch attribution for one account."""
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT user_email,partner_code,campaign_code,captured_at "
            "FROM partner_attributions WHERE user_email = ?",
            (email.strip().lower(),),
        ).fetchone()
    return row._d if row and IS_POSTGRES else (dict(row) if row else None)


def partner_campaign_summary() -> list[dict]:
    """Return aggregate campaign results without exposing account identities."""
    from nigeria.partner_attribution import resolve_partner_campaign

    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT a.campaign_code,a.partner_code,COUNT(*) AS registrations,"
            "COUNT(DISTINCT p.user_email) AS verified_paid_customers,"
            "COUNT(DISTINCT p.provider_reference) AS verified_payments "
            "FROM partner_attributions a LEFT JOIN partner_conversions p "
            "ON p.user_email = a.user_email "
            "AND p.campaign_code = a.campaign_code "
            "AND p.partner_code = a.partner_code "
            "GROUP BY a.campaign_code,a.partner_code "
            "ORDER BY a.campaign_code,a.partner_code"
        ).fetchall()
    result = []
    for row in rows:
        item = row._d if IS_POSTGRES else dict(row)
        definition = resolve_partner_campaign(item["partner_code"])
        result.append({
            **item,
            "partner_name": definition.partner_name if definition else item["partner_code"],
        })
    return result


def _record_partner_conversion(
    c, *, provider_reference: str, email: str, tier: str, provider: str,
) -> None:
    """Write an idempotent conversion beside an already verified payment."""
    c.execute(
        "INSERT INTO partner_conversions "
        "(provider_reference,user_email,partner_code,campaign_code,tier,provider,verified_at) "
        "SELECT ?,user_email,partner_code,campaign_code,?,?,? "
        "FROM partner_attributions WHERE user_email = ? "
        "ON CONFLICT(provider_reference) DO NOTHING",
        (
            provider_reference, tier, provider, now_iso(),
            email.strip().lower(),
        ),
    )


def update_user_preferences(
    *,
    email: str,
    risk_tolerance: str,
    favourite_leagues: list[str],
    favourite_teams: list[str],
    preferred_markets: list[str],
) -> str:
    """Persist an authenticated user's normalized personalization settings.

    The API proves ownership before calling this function. JSON is encoded
    here rather than interpolated into SQL so SQLite and Postgres store the
    exact same shape and no client-controlled value becomes SQL.
    """
    ensure_schema()
    email_norm = email.strip().lower()
    updated_at = now_iso()
    with get_conn() as c:
        result = c.execute(
            """UPDATE users
               SET risk_tolerance = ?, favourite_leagues = ?,
                   favourite_teams = ?, preferred_markets = ?,
                   preferences_updated_at = ?
               WHERE email = ?""",
            (
                risk_tolerance,
                json.dumps(favourite_leagues, separators=(",", ":")),
                json.dumps(favourite_teams, separators=(",", ":")),
                json.dumps(preferred_markets, separators=(",", ":")),
                updated_at,
                email_norm,
            ),
        )
    if not result.rowcount:
        raise LookupError("user account does not exist")
    return updated_at


def notification_preferences(email: str) -> dict[str, object] | None:
    """Return the verified account's opt-in state, never inferred consent."""
    user = get_user_by_email(email)
    if not user:
        return None
    return {
        "weekly_recap_enabled": bool(user.get("weekly_recap_enabled")),
        "match_ready_enabled": bool(user.get("match_ready_enabled")),
        "picks_alert_enabled": bool(user.get("picks_alert_enabled")),
        "weekly_review_enabled": bool(user.get("weekly_review_enabled")),
        "result_emails_enabled": bool(user.get("result_emails_enabled")),
        "updated_at": user.get("notification_preferences_updated_at"),
    }


def update_notification_preferences(
    *, email: str, weekly_recap_enabled: bool, match_ready_enabled: bool,
    picks_alert_enabled: bool | None = None,
    weekly_review_enabled: bool | None = None,
    result_emails_enabled: bool | None = None,
) -> str:
    """Persist consent for non-transactional email on the owned account.

    picks_alert_enabled / weekly_review_enabled = None leave the saved value
    alone, so a client that predates them cannot switch them off by omission.
    """
    ensure_schema()
    updated_at = now_iso()
    sets = "weekly_recap_enabled = ?, match_ready_enabled = ?, "
    params: list[object] = [int(weekly_recap_enabled), int(match_ready_enabled)]
    if picks_alert_enabled is not None:
        sets += "picks_alert_enabled = ?, "
        params.append(int(picks_alert_enabled))
    if weekly_review_enabled is not None:
        sets += "weekly_review_enabled = ?, "
        params.append(int(weekly_review_enabled))
    if result_emails_enabled is not None:
        sets += "result_emails_enabled = ?, "
        params.append(int(result_emails_enabled))
    with get_conn() as c:
        result = c.execute(
            f"UPDATE users SET {sets}"
            "notification_preferences_updated_at = ?, last_active_at = ?, "
            "retention_warning_sent_at = NULL WHERE email = ?",
            (*params, updated_at, updated_at, email.strip().lower()),
        )
    if not result.rowcount:
        raise LookupError("user account does not exist")
    return updated_at


def claim_notification_delivery(
    *, email: str, kind: str, dedupe_key: str, now: datetime | None = None,
) -> str | None:
    """Atomically reserve one logical notification delivery.

    Sent rows are permanent duplicate guards. Failed attempts may be retried,
    while a pending attempt is retried only after two hours so a crashed job
    cannot block the notification forever.
    """
    ensure_schema()
    email_norm = email.strip().lower()
    kind_norm = kind.strip().lower()
    key_norm = dedupe_key.strip()
    if not email_norm or not kind_norm or not key_norm:
        raise ValueError("email, kind and dedupe_key are required")
    current = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    attempted_at = current.isoformat(timespec="seconds")
    attempt_id = secrets.token_urlsafe(18)
    stale_before = (current - timedelta(hours=2)).isoformat(timespec="seconds")

    with get_conn() as c:
        row = c.execute(
            "SELECT status, attempted_at FROM notification_deliveries "
            "WHERE user_email = ? AND kind = ? AND dedupe_key = ?",
            (email_norm, kind_norm, key_norm),
        ).fetchone()
        if row is None:
            # Let the unique key arbitrate two cron workers racing to claim
            # the same message. ON CONFLICT keeps the Postgres transaction
            # usable after the losing insert, unlike catching UniqueViolation.
            inserted = c.execute(
                "INSERT INTO notification_deliveries "
                "(user_email, kind, dedupe_key, status, attempt_id, attempted_at) "
                "VALUES (?, ?, ?, 'pending', ?, ?) ON CONFLICT DO NOTHING",
                (email_norm, kind_norm, key_norm, attempt_id, attempted_at),
            )
            return attempt_id if inserted.rowcount else None

        saved = row._d if IS_POSTGRES else dict(row)
        status = str(saved.get("status") or "")
        previous_attempt = str(saved.get("attempted_at") or "")
        retryable = status == "failed" or (
            status == "pending" and previous_attempt <= stale_before
        )
        if not retryable:
            return None
        result = c.execute(
            "UPDATE notification_deliveries SET status = 'pending', attempt_id = ?, attempted_at = ?, "
            "sent_at = NULL, error = NULL WHERE user_email = ? AND kind = ? "
            "AND dedupe_key = ? AND status = ? AND attempted_at = ?",
            (
                attempt_id, attempted_at, email_norm, kind_norm, key_norm,
                status, previous_attempt,
            ),
        )
        return attempt_id if result.rowcount else None


def finish_notification_delivery(
    *, email: str, kind: str, dedupe_key: str, attempt_id: str, sent: bool,
    error: str = "", now: datetime | None = None,
) -> bool:
    """Finish a reserved delivery without exposing recipient data in logs."""
    ensure_schema()
    completed_at = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).isoformat(
        timespec="seconds"
    )
    with get_conn() as c:
        result = c.execute(
            "UPDATE notification_deliveries SET status = ?, sent_at = ?, error = ? "
            "WHERE user_email = ? AND kind = ? AND dedupe_key = ? "
            "AND status = 'pending' AND attempt_id = ?",
            (
                "sent" if sent else "failed",
                completed_at if sent else None,
                None if sent else (error or "send_failed")[:200],
                email.strip().lower(), kind.strip().lower(), dedupe_key.strip(),
                attempt_id,
            ),
        )
    return bool(result.rowcount)


def touch_user_activity(email: str) -> None:
    """Record signed-in product activity without storing an IP or URL query."""
    ensure_schema()
    with get_conn() as c:
        c.execute(
            # Coming back cancels an inactivity warning (data_retention.py),
            # so a later quiet spell earns a fresh warning, not a deletion.
            "UPDATE users SET last_active_at = ?, retention_warning_sent_at = NULL WHERE email = ?",
            (now_iso(), email.strip().lower()),
        )


def update_user_tier(
    *,
    email: str,
    tier: str,
    tier_expires_at: str | None = None,
    paystack_customer_code: str | None = None,
    paystack_subscription_code: str | None = None,
    paystack_last_reference: str | None = None,
    paystack_subscription_status: str | None = None,
    paystack_subscription_tier: str | None = None,
    paystack_last_failure_at: str | None = None,
    clear_subscription_code: bool = False,
    clear_subscription_tier: bool = False,
    clear_paystack_failure: bool = False,
) -> bool:
    """Flip a user's tier after a successful Paystack payment or webhook.
    Only writes the columns that were provided so partial updates are safe.

    `clear_subscription_code` exists because "provided" cannot express "set
    this back to NULL". A customer who cancels a card subscription and then
    pays one-off would otherwise keep the dead subscription code on file, and
    the renewal-reminder cron — which skips anyone holding one, on the grounds
    that Paystack will charge them automatically — would never remind them.
    They would simply lapse."""
    ensure_schema()
    email_norm = email.strip().lower()
    sets: list[str] = ["tier = ?"]
    args: list = [tier]
    if tier_expires_at is not None:
        sets.append("tier_expires_at = ?"); args.append(tier_expires_at)
    if paystack_customer_code is not None:
        sets.append("paystack_customer_code = ?"); args.append(paystack_customer_code)
    if paystack_subscription_code is not None:
        sets.append("paystack_subscription_code = ?"); args.append(paystack_subscription_code)
    elif clear_subscription_code:
        sets.append("paystack_subscription_code = NULL")
    if paystack_last_reference is not None:
        sets.append("paystack_last_reference = ?"); args.append(paystack_last_reference)
    if paystack_subscription_status is not None:
        sets.append("paystack_subscription_status = ?"); args.append(paystack_subscription_status)
    if paystack_subscription_tier is not None:
        sets.append("paystack_subscription_tier = ?"); args.append(paystack_subscription_tier)
    elif clear_subscription_tier:
        sets.append("paystack_subscription_tier = NULL")
    if paystack_last_failure_at is not None:
        sets.append("paystack_last_failure_at = ?"); args.append(paystack_last_failure_at)
    elif clear_paystack_failure:
        sets.append("paystack_last_failure_at = NULL")
    args.append(email_norm)

    with get_conn() as c:
        cur = c.execute(
            f"UPDATE users SET {', '.join(sets)} WHERE email = ?",
            tuple(args),
        )
        changed = getattr(cur, "rowcount", 0)
    if not changed:
        raise LookupError(f"no account exists for {email_norm}")
    return bool(changed)


def record_paystack_subscription_create(
    *,
    email: str,
    subscription_code: str,
    customer_code: str | None,
    subscription_tier: str | None,
) -> bool:
    """Attach a ``subscription.create`` event without moving the pointer back.

    Paystack does not include an ordering fact on this event.  A single
    conditional UPDATE therefore owns both the comparison and mutation: the
    event may fill an empty pointer or confirm the same code, but it cannot
    overwrite a different code installed by an authoritative ``charge.success``.
    """
    ensure_schema()
    email_norm = email.strip().lower()
    sub_code = subscription_code.strip()
    if not email_norm or not sub_code:
        return False
    with get_conn() as c:
        cur = c.execute(
            "UPDATE users SET "
            "paystack_customer_code = COALESCE(?, paystack_customer_code), "
            "paystack_subscription_code = ?, "
            "paystack_subscription_status = 'active', "
            "paystack_subscription_tier = COALESCE(?, paystack_subscription_tier), "
            "paystack_last_failure_at = NULL "
            "WHERE email = ? AND (paystack_subscription_code IS NULL "
            "OR TRIM(paystack_subscription_code) = '' "
            "OR paystack_subscription_code = ?)",
            (customer_code or None, sub_code, subscription_tier or None, email_norm, sub_code),
        )
        changed = getattr(cur, "rowcount", 0)
    return bool(changed)


def referral_stats(code: str) -> dict:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT COUNT(*) as n FROM users WHERE referred_by = ?", (code,)
        ).fetchone()
        return {"referrals": (row["n"] if row else 0)}


# ---- Picks ops -------------------------------------------------------------
class InvalidPick(ValueError):
    """A pick that could never be graded, rejected before it reaches the table."""


#: Columns without which a row is permanently unusable. `match_date` is the
#: important one: backfill_results selects on `match_date < today AND
#: match_date != ''`, so a blank date is skipped forever, and the UNIQUE key
#: includes it, so one undated fixture silently overwrites another.
_REQUIRED_PICK_FIELDS = ("match_date", "league", "home", "away", "pick_label", "pick_team")


def validate_pick(fields: dict) -> None:
    """Raise InvalidPick unless the row can be graded later.

    The schema says `match_date TEXT NOT NULL`, which lets '' through — that is
    exactly how 34 ungradable rows reached production. NOT NULL is not the same
    constraint as "present", so the check has to be explicit.

    `fixture_id` is not part of this table; there is no column for it, so it is
    deliberately not required here. If one is added later it belongs in
    _REQUIRED_PICK_FIELDS.
    """
    missing = [
        k for k in _REQUIRED_PICK_FIELDS
        if fields.get(k) is None or str(fields.get(k)).strip() == ""
    ]
    if missing:
        raise InvalidPick(
            "refusing to store a pick missing " + ", ".join(missing)
            + f" (league={fields.get('league')!r} {fields.get('home')!r} v {fields.get('away')!r})"
        )
    # A date we can't parse is as useless as a blank one.
    d = str(fields["match_date"]).strip()
    if len(d) < 10 or d[4] != "-" or d[7] != "-":
        raise InvalidPick(f"match_date {d!r} is not an ISO date (expected YYYY-MM-DD)")


def record_pick(*, match_date: str, league: str, home: str, away: str,
                pick_label: str, pick_team: str, pick_prob: float,
                confidence: float, fair_odds: float | None = None,
                edge_vs_book: float | None = None,
                expected_h: int | None = None, expected_a: int | None = None,
                actual_h: int | None = None, actual_a: int | None = None,
                market: str | None = None, selection: str | None = None,
                book_odds: float | None = None, reasons: str | None = None,
                correct: int | None = None) -> None:
    validate_pick({
        "match_date": match_date, "league": league, "home": home,
        "away": away, "pick_label": pick_label, "pick_team": pick_team,
    })
    ensure_schema()
    with get_conn() as c:
        if IS_POSTGRES:
            c.execute(
                """INSERT INTO picks_history
                   (match_date, league, home, away, pick_label, pick_team, pick_prob,
                    confidence, fair_odds, edge_vs_book, expected_h, expected_a,
                    actual_h, actual_a, market, selection, book_odds, reasons,
                    correct, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (match_date, league, home, away, pick_label) DO UPDATE SET
                     pick_label = EXCLUDED.pick_label,
                     pick_team  = EXCLUDED.pick_team,
                     pick_prob  = EXCLUDED.pick_prob,
                     confidence = EXCLUDED.confidence,
                     fair_odds  = EXCLUDED.fair_odds,
                     edge_vs_book = COALESCE(EXCLUDED.edge_vs_book,
                                             picks_history.edge_vs_book),
                     expected_h = EXCLUDED.expected_h,
                     expected_a = EXCLUDED.expected_a,
                     -- Publication may refresh probabilities, but it must
                     -- never erase an outcome already in the public ledger.
                     actual_h   = COALESCE(picks_history.actual_h, EXCLUDED.actual_h),
                     actual_a   = COALESCE(picks_history.actual_a, EXCLUDED.actual_a),
                     market     = EXCLUDED.market,
                     selection  = EXCLUDED.selection,
                     -- A captured price survives a refresh that has none.
                     -- football-data posts prices a few days before kickoff
                     -- and drops the row once played, so a later unpriced
                     -- re-publish must not erase the one we already have:
                     -- without it, ROI is unmeasurable, which is how every
                     -- pick in the record came to have book_odds = NULL.
                     book_odds  = COALESCE(EXCLUDED.book_odds,
                                           picks_history.book_odds),
                     reasons    = EXCLUDED.reasons,
                     correct    = COALESCE(picks_history.correct, EXCLUDED.correct),
                     voided     = CASE
                       WHEN COALESCE(picks_history.correct, EXCLUDED.correct) IS NOT NULL
                       THEN 0 ELSE picks_history.voided END,
                     void_reason = CASE
                       WHEN COALESCE(picks_history.correct, EXCLUDED.correct) IS NOT NULL
                       THEN NULL ELSE picks_history.void_reason END""",
                (match_date, league, home, away, pick_label, pick_team, pick_prob,
                 confidence, fair_odds, edge_vs_book, expected_h, expected_a,
                 actual_h, actual_a, market, selection, book_odds, reasons,
                 correct, now_iso()),
            )
        else:
            c.execute(
                """INSERT INTO picks_history
                   (match_date, league, home, away, pick_label, pick_team, pick_prob,
                    confidence, fair_odds, edge_vs_book, expected_h, expected_a,
                    actual_h, actual_a, market, selection, book_odds, reasons,
                    correct, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (match_date, league, home, away, pick_label) DO UPDATE SET
                     pick_label = EXCLUDED.pick_label,
                     pick_team  = EXCLUDED.pick_team,
                     pick_prob  = EXCLUDED.pick_prob,
                     confidence = EXCLUDED.confidence,
                     fair_odds  = EXCLUDED.fair_odds,
                     edge_vs_book = COALESCE(EXCLUDED.edge_vs_book,
                                             picks_history.edge_vs_book),
                     expected_h = EXCLUDED.expected_h,
                     expected_a = EXCLUDED.expected_a,
                     actual_h   = COALESCE(picks_history.actual_h, EXCLUDED.actual_h),
                     actual_a   = COALESCE(picks_history.actual_a, EXCLUDED.actual_a),
                     market     = EXCLUDED.market,
                     selection  = EXCLUDED.selection,
                     -- A captured price survives a refresh that has none.
                     -- football-data posts prices a few days before kickoff
                     -- and drops the row once played, so a later unpriced
                     -- re-publish must not erase the one we already have:
                     -- without it, ROI is unmeasurable, which is how every
                     -- pick in the record came to have book_odds = NULL.
                     book_odds  = COALESCE(EXCLUDED.book_odds,
                                           picks_history.book_odds),
                     reasons    = EXCLUDED.reasons,
                     correct    = COALESCE(picks_history.correct, EXCLUDED.correct),
                     voided     = CASE
                       WHEN COALESCE(picks_history.correct, EXCLUDED.correct) IS NOT NULL
                       THEN 0 ELSE picks_history.voided END,
                     void_reason = CASE
                       WHEN COALESCE(picks_history.correct, EXCLUDED.correct) IS NOT NULL
                       THEN NULL ELSE picks_history.void_reason END""",
                (match_date, league, home, away, pick_label, pick_team, pick_prob,
                 confidence, fair_odds, edge_vs_book, expected_h, expected_a,
                 actual_h, actual_a, market, selection, book_odds, reasons,
                 correct, now_iso()),
            )


class InvalidSportRecord(ValueError):
    """An event or prediction that would make the multi-sport ledger unsafe."""


_SPORT_EVENT_STATUSES = {"scheduled", "live", "final", "postponed", "cancelled"}
_SPORT_VISIBILITIES = {"shadow", "published"}
_SPORT_OUTCOMES = {"win", "loss", "push", "void"}


def _sport_timestamp(value: str, field: str) -> tuple[str, datetime]:
    """Normalize an offset-aware ISO timestamp to UTC."""
    raw = (value or "").strip()
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError as exc:
        raise InvalidSportRecord(f"{field} must be an ISO timestamp") from exc
    if parsed.tzinfo is None:
        raise InvalidSportRecord(f"{field} must include a timezone")
    utc = parsed.astimezone(timezone.utc)
    return utc.isoformat(timespec="seconds"), utc


def _required_sport_text(value: str, field: str) -> str:
    normalized = (value or "").strip()
    if not normalized:
        raise InvalidSportRecord(f"{field} is required")
    return normalized


def _sport_row(row) -> dict:
    return row._d if IS_POSTGRES else dict(row)


def record_sport_event(
    *,
    sport: str,
    competition: str,
    starts_at: str,
    participant_a: str,
    participant_b: str,
    source: str,
    source_event_id: str,
    status: str = "scheduled",
    result_data: dict | None = None,
) -> str:
    """Upsert a provider event while keeping final results immutable."""
    from nigeria.sports import sport_definition

    sport_key = sport_definition(sport).key
    competition_name = _required_sport_text(competition, "competition")
    participant_a_name = _required_sport_text(participant_a, "participant_a")
    participant_b_name = _required_sport_text(participant_b, "participant_b")
    if participant_a_name.casefold() == participant_b_name.casefold():
        raise InvalidSportRecord("event participants must be different")
    source_key = _required_sport_text(source, "source").lower()
    provider_id = _required_sport_text(source_event_id, "source_event_id")
    status_key = (status or "").strip().lower()
    if status_key not in _SPORT_EVENT_STATUSES:
        raise InvalidSportRecord(f"unsupported event status: {status!r}")
    starts_at_iso, _ = _sport_timestamp(starts_at, "starts_at")
    if result_data is not None and not isinstance(result_data, dict):
        raise InvalidSportRecord("result_data must be an object")
    if status_key == "final" and not result_data:
        raise InvalidSportRecord("a final event requires result_data")

    event_id = f"{sport_key}:{source_key}:{provider_id}"
    result_json = json.dumps(result_data, separators=(",", ":"), sort_keys=True) if result_data else None
    ensure_schema()
    with get_conn() as c:
        current = c.execute(
            "SELECT * FROM sport_events WHERE id = ?", (event_id,)
        ).fetchone()
        if current:
            existing = _sport_row(current)
            if existing["status"] == "final":
                unchanged = (
                    existing["competition"] == competition_name
                    and existing["starts_at"] == starts_at_iso
                    and existing["participant_a"] == participant_a_name
                    and existing["participant_b"] == participant_b_name
                    and existing["result_data"] == result_json
                )
                if not unchanged:
                    raise InvalidSportRecord("a final event is immutable")
                return event_id

        timestamp = now_iso()
        c.execute(
            """INSERT INTO sport_events
               (id, sport, competition, starts_at, participant_a, participant_b,
                source, source_event_id, status, result_data, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 competition = excluded.competition,
                 starts_at = excluded.starts_at,
                 participant_a = excluded.participant_a,
                 participant_b = excluded.participant_b,
                 status = excluded.status,
                 result_data = excluded.result_data,
                 updated_at = excluded.updated_at""",
            (event_id, sport_key, competition_name, starts_at_iso,
             participant_a_name, participant_b_name, source_key, provider_id,
             status_key, result_json, timestamp, timestamp),
        )
    return event_id


def record_sport_prediction(
    *,
    event_id: str,
    market_key: str,
    selection_key: str,
    model_probability: float,
    confidence: float,
    line_value: float | None = None,
    book_odds: float | None = None,
    reasons: list[str] | None = None,
    rules_version: str,
    visibility: str = "shadow",
    recorded_at: str | None = None,
) -> int:
    """Record one pre-event prediction without ever rewriting an existing row.

    The default query path only returns ``published`` rows, while basketball
    and tennis are registered as development sports and therefore cannot be
    published accidentally.
    """
    from nigeria.sports import sport_definition, validate_sport_market

    event_key = _required_sport_text(event_id, "event_id")
    selection = _required_sport_text(selection_key, "selection_key").lower()
    rules = _required_sport_text(rules_version, "rules_version")
    visibility_key = (visibility or "").strip().lower()
    if visibility_key not in _SPORT_VISIBILITIES:
        raise InvalidSportRecord(f"unsupported visibility: {visibility!r}")

    try:
        probability = float(model_probability)
        confidence_value = float(confidence)
    except (TypeError, ValueError) as exc:
        raise InvalidSportRecord("probability and confidence must be numbers") from exc
    if not math.isfinite(probability) or not 0.0 < probability < 1.0:
        raise InvalidSportRecord("model_probability must be between 0 and 1")
    if not math.isfinite(confidence_value) or not 0.0 <= confidence_value <= 1.0:
        raise InvalidSportRecord("confidence must be between 0 and 1")

    normalized_line = None
    line_key = ""
    if line_value is not None:
        try:
            normalized_line = float(line_value)
        except (TypeError, ValueError) as exc:
            raise InvalidSportRecord("line_value must be numeric") from exc
        if not math.isfinite(normalized_line):
            raise InvalidSportRecord("line_value must be finite")
        line_key = format(normalized_line, ".12g")

    normalized_book_odds = None
    if book_odds is not None:
        try:
            normalized_book_odds = float(book_odds)
        except (TypeError, ValueError) as exc:
            raise InvalidSportRecord("book_odds must be numeric") from exc
        if not math.isfinite(normalized_book_odds) or normalized_book_odds <= 1.0:
            raise InvalidSportRecord("book_odds must be greater than 1")

    reason_list = reasons or []
    if not isinstance(reason_list, list) or any(not isinstance(item, str) for item in reason_list):
        raise InvalidSportRecord("reasons must be a list of strings")

    ensure_schema()
    with get_conn() as c:
        event_row = c.execute(
            "SELECT sport, starts_at FROM sport_events WHERE id = ?", (event_key,)
        ).fetchone()
        if not event_row:
            raise InvalidSportRecord("event does not exist")
        event = _sport_row(event_row)
        sport_key, market = validate_sport_market(event["sport"], market_key)
        definition = sport_definition(sport_key)
        if definition.prediction_ledger != "sport_predictions":
            raise InvalidSportRecord(
                f"{sport_key} predictions must use {definition.prediction_ledger}"
            )
        if visibility_key == "published" and definition.status != "live":
            raise InvalidSportRecord(f"{sport_key} predictions are shadow-only")

        _, starts_at_dt = _sport_timestamp(event["starts_at"], "starts_at")
        record_iso, record_dt = _sport_timestamp(recorded_at or now_iso(), "recorded_at")
        if record_dt >= starts_at_dt:
            raise InvalidSportRecord("prediction must be recorded before the event starts")

        insert = c.execute(
            """INSERT INTO sport_predictions
               (event_id, sport, market_key, selection_key, line_value, line_key,
                model_probability, fair_odds, book_odds, confidence, reasons,
                rules_version, visibility, recorded_at, published_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(event_id, market_key, selection_key, line_key) DO NOTHING""",
            (event_key, sport_key, market, selection, normalized_line, line_key,
             probability, 1.0 / probability, normalized_book_odds,
             confidence_value, json.dumps(reason_list, separators=(",", ":")),
             rules, visibility_key, record_iso,
             record_iso if visibility_key == "published" else None),
        )
        stored = c.execute(
            "SELECT * FROM sport_predictions WHERE event_id = ? AND market_key = ? "
            "AND selection_key = ? AND line_key = ?",
            (event_key, market, selection, line_key),
        ).fetchone()
        if not stored:
            raise RuntimeError("prediction insert did not produce a ledger row")
        if insert.rowcount == 0:
            existing = _sport_row(stored)
            unchanged = (
                existing["line_value"] == normalized_line
                and existing["model_probability"] == probability
                and existing["book_odds"] == normalized_book_odds
                and existing["confidence"] == confidence_value
                and existing["reasons"] == json.dumps(reason_list, separators=(",", ":"))
                and existing["rules_version"] == rules
                and existing["visibility"] == visibility_key
            )
            if not unchanged:
                raise InvalidSportRecord("an existing prediction is immutable")
        return int(stored["id"])


def settle_sport_prediction(
    prediction_id: int,
    *,
    outcome: str,
    result_data: dict | None = None,
    void_reason: str | None = None,
    settled_at: str | None = None,
) -> bool:
    """Settle once. Repeating the same result is idempotent; changes fail."""
    outcome_key = (outcome or "").strip().lower()
    if outcome_key not in _SPORT_OUTCOMES:
        raise InvalidSportRecord(f"unsupported outcome: {outcome!r}")
    reason = (void_reason or "").strip() or None
    if outcome_key == "void" and not reason:
        raise InvalidSportRecord("void predictions require a reason")
    if outcome_key != "void" and not result_data:
        raise InvalidSportRecord("settled predictions require result_data")
    if result_data is not None and not isinstance(result_data, dict):
        raise InvalidSportRecord("result_data must be an object")
    settled_iso, _ = _sport_timestamp(settled_at or now_iso(), "settled_at")
    result_json = json.dumps(result_data, separators=(",", ":"), sort_keys=True) if result_data else None

    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT p.outcome, p.void_reason, p.result_data, e.status AS event_status, "
            "e.starts_at FROM sport_predictions p "
            "JOIN sport_events e ON e.id = p.event_id WHERE p.id = ?",
            (int(prediction_id),),
        ).fetchone()
        if not row:
            raise InvalidSportRecord("prediction does not exist")
        existing = _sport_row(row)
        if existing["outcome"] is not None:
            unchanged = (
                existing["outcome"] == outcome_key
                and existing["void_reason"] == reason
                and existing["result_data"] == result_json
            )
            if not unchanged:
                raise InvalidSportRecord("a settled prediction is immutable")
            return False
        if existing["event_status"] != "final":
            raise InvalidSportRecord("prediction cannot settle before the event is final")
        _, starts_at_dt = _sport_timestamp(existing["starts_at"], "starts_at")
        _, settled_at_dt = _sport_timestamp(settled_iso, "settled_at")
        if settled_at_dt < starts_at_dt:
            raise InvalidSportRecord("settled_at cannot be before the event starts")
        update = c.execute(
            "UPDATE sport_predictions SET outcome = ?, void_reason = ?, "
            "settled_at = ?, result_data = ? WHERE id = ? AND outcome IS NULL",
            (outcome_key, reason, settled_iso, result_json, int(prediction_id)),
        )
        if update.rowcount == 0:
            concurrent = c.execute(
                "SELECT outcome, void_reason, result_data FROM sport_predictions WHERE id = ?",
                (int(prediction_id),),
            ).fetchone()
            settled = _sport_row(concurrent)
            if (
                settled["outcome"] == outcome_key
                and settled["void_reason"] == reason
                and settled["result_data"] == result_json
            ):
                return False
            raise InvalidSportRecord("a settled prediction is immutable")
    return True


def list_sport_predictions(
    *,
    sport: str | None = None,
    visibility: str = "published",
    settled_only: bool = False,
    limit: int = 100,
) -> list[dict]:
    """Read the multi-sport ledger; shadow data is never the default."""
    from nigeria.sports import sport_definition

    visibility_key = (visibility or "").strip().lower()
    if visibility_key not in _SPORT_VISIBILITIES:
        raise InvalidSportRecord(f"unsupported visibility: {visibility!r}")
    bounded_limit = max(1, min(int(limit), 500))
    clauses = ["p.visibility = ?"]
    args: list[object] = [visibility_key]
    if sport is not None:
        clauses.append("p.sport = ?")
        args.append(sport_definition(sport).key)
    if settled_only:
        clauses.append("p.outcome IS NOT NULL")
    args.append(bounded_limit)

    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT p.*, e.competition, e.starts_at, e.participant_a, "
            "e.participant_b, e.status AS event_status "
            "FROM sport_predictions p JOIN sport_events e ON e.id = p.event_id "
            f"WHERE {' AND '.join(clauses)} "
            "ORDER BY p.recorded_at DESC, p.id DESC LIMIT ?",
            tuple(args),
        ).fetchall()
    result = []
    for row in rows:
        item = _sport_row(row)
        item["reasons"] = json.loads(item["reasons"] or "[]")
        item["result_data"] = json.loads(item["result_data"]) if item["result_data"] else None
        result.append(item)
    return result


def record_pool_served(rows: "list[dict]") -> int:
    """Record what /picks/pool served, for audit only.

    Kept out of picks_history on purpose — see the served_pool_picks comment in
    the schema. Nothing reads this into a hit rate; it exists so "what did the
    builder offer on day X" has an answer.

    Upserts on the natural key and bumps a counter, because the pool is cached
    for 30 minutes and handed to every caller in that window. Returns the
    number of rows written so callers can log it.
    """
    if not rows:
        return 0
    ensure_schema()
    ts = now_iso()
    written = 0
    with get_conn() as c:
        for r in rows:
            d = r.get("date")
            match_date = (d.isoformat() if hasattr(d, "isoformat") else str(d or ""))[:10]
            if not (match_date and r.get("league") and r.get("home")
                    and r.get("away") and r.get("pick_label")):
                continue
            args = (match_date, r["league"], r["home"], r["away"], r["pick_label"],
                    r.get("market"), r.get("selection"),
                    float(r.get("pick_prob") or 0),
                    float(r["fair_odds"]) if r.get("fair_odds") else None,
                    float(r["confidence"]) if r.get("confidence") else None,
                    ts, ts)
            if IS_POSTGRES:
                c.execute(
                    """INSERT INTO served_pool_picks
                       (match_date, league, home, away, pick_label, market, selection,
                        pick_prob, fair_odds, confidence, first_served_at, last_served_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT (match_date, league, home, away, pick_label)
                       DO UPDATE SET
                         serve_count    = served_pool_picks.serve_count + 1,
                         last_served_at = EXCLUDED.last_served_at,
                         pick_prob      = EXCLUDED.pick_prob,
                         fair_odds      = EXCLUDED.fair_odds,
                         confidence     = EXCLUDED.confidence""",
                    args,
                )
            else:
                c.execute(
                    """INSERT INTO served_pool_picks
                       (match_date, league, home, away, pick_label, market, selection,
                        pick_prob, fair_odds, confidence, first_served_at, last_served_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT (match_date, league, home, away, pick_label)
                       DO UPDATE SET
                         serve_count    = serve_count + 1,
                         last_served_at = excluded.last_served_at,
                         pick_prob      = excluded.pick_prob,
                         fair_odds      = excluded.fair_odds,
                         confidence     = excluded.confidence""",
                    args,
                )
            written += 1
    return written


def event_exists(event_type: str) -> bool:
    """Has an event of this type ever been logged?

    Used to make one-shot owner alerts idempotent. The webhook fires on every
    payment, so without this the 500th member would be announced again on the
    501st, and every one after that.
    """
    ensure_schema()
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        row = c.execute(
            f"SELECT 1 AS hit FROM analytics_events WHERE event_type = {ph} LIMIT 1",
            (event_type,),
        ).fetchone()
    return row is not None


def paid_subscriber_count() -> int:
    """How many paid subscriptions have ever existed.

    Counts rows that have ever completed a payment, which is exactly what
    locked_price_naira records. Counting CURRENT paid tiers would be wrong in
    both directions: sweep_expired_subs() drops a lapsed member back to free,
    so cancellations would free up a spot that was genuinely used, and a
    manually granted trial tier would consume one that was never bought.

    """
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT COUNT(*) AS n FROM users WHERE locked_price_naira IS NOT NULL"
        ).fetchone()
    return int((row["n"] if hasattr(row, "keys") else row[0]) or 0)


def lock_founding_price(email: str, tier: str, price_naira: int, founding: bool) -> bool:
    """Record what a member first paid, bound to the purchased tier.

    Guarded by `locked_price_naira IS NULL` in SQL rather than read-then-write
    so two webhooks racing on the same payment cannot both claim to be the
    first. A renewal must never move this value. Non-founding payments still
    consume one of the finite launch spots, but they do not create a discount.
    """
    if tier not in {"silver", "gold", "diamond"}:
        raise ValueError("founding price can only be locked to a paid tier")
    ensure_schema()
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        c.execute(
            f"UPDATE users SET locked_price_naira = {ph}, founding_member = {ph} "
            f"WHERE email = {ph} AND locked_price_naira IS NULL",
            (int(price_naira), 1 if founding else 0, email.strip().lower()),
        )
        if founding:
            ts = now_iso()
            c.execute(
                "INSERT INTO founding_price_locks "
                "(email,tier,price_naira,active,created_at,updated_at) "
                "VALUES (?,?,?,1,?,?) ON CONFLICT(email,tier) DO NOTHING",
                (email.strip().lower(), tier, int(price_naira), ts, ts),
            )
        row = c.execute(
            f"SELECT locked_price_naira FROM users WHERE email = {ph}",
            (email.strip().lower(),),
        ).fetchone()
    if not row:
        return False
    val = row["locked_price_naira"] if hasattr(row, "keys") else row[0]
    return val is not None


def locked_price_for(email: str, tier: str) -> int | None:
    """The active founder price for this exact tier, if continuity remains."""
    if tier not in {"silver", "gold", "diamond"}:
        return None
    ensure_schema()
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        row = c.execute(
            f"SELECT price_naira FROM founding_price_locks WHERE email = {ph} "
            f"AND tier = {ph} AND active = 1",
            (email.strip().lower(), tier),
        ).fetchone()
    if not row:
        return None
    val = row["price_naira"] if hasattr(row, "keys") else row[0]
    return int(val) if val is not None else None


def deactivate_founding_price(email: str) -> None:
    """End continuity pricing after paid access has actually lapsed.

    The historical locked amount remains as the immutable used-spot marker.
    """
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "UPDATE founding_price_locks SET active = 0, updated_at = ? WHERE email = ?",
            (now_iso(), email.strip().lower()),
        )


def backfill_founding_members() -> int:
    """Give existing paid members the rate they are already paying.

    Everyone who paid before this feature shipped bought at a founding price
    by definition, so they are locked there. Idempotent — only fills rows that
    have no locked price yet.
    """
    from nigeria.pricing import plan_def
    ensure_schema()
    filled = 0
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        rows = c.execute(
            "SELECT email, tier FROM users "
            "WHERE locked_price_naira IS NULL AND tier IN ('silver','gold','diamond')"
        ).fetchall()
        rows = [(r._d if IS_POSTGRES else dict(r)) for r in rows]
        for r in rows:
            try:
                price = plan_def(r["tier"])["founding_price"]
            except ValueError:
                continue
            c.execute(
                f"UPDATE users SET locked_price_naira = {ph}, founding_member = 1 "
                f"WHERE email = {ph} AND locked_price_naira IS NULL",
                (price, r["email"]),
            )
            ts = now_iso()
            c.execute(
                "INSERT INTO founding_price_locks "
                "(email,tier,price_naira,active,created_at,updated_at) "
                "VALUES (?,?,?,1,?,?) ON CONFLICT(email,tier) DO NOTHING",
                (r["email"], r["tier"], price, ts, ts),
            )
            filled += 1
    return filled


# ---- Authoritative payment ledger -----------------------------------------
#: How long an unpaid checkout holds the account's checkout slot.
CHECKOUT_RESERVATION_MINUTES = 30


def reserve_payment_checkout(*, reference: str, email: str, tier: str,
                             recurring: bool) -> dict:
    """Claim the account's single Paystack checkout slot atomically.

    The reservation is intentionally provider-agnostic state in our database:
    two app replicas, two browser tabs, or a double click all contend on the
    email primary key, so only one of them can initialize a charge.  A caller
    reopening the same plan receives the existing hosted URL instead of a
    second transaction.

    An abandoned checkout lapses after CHECKOUT_RESERVATION_MINUTES. It used
    to hold the slot for ever: a reader who opened Paystack and closed it was
    told "Another payment checkout is already in progress" on every later
    attempt at a different plan or payment type (five free accounts on
    30 Nov 2026, the oldest from 1 Oct). A reservation whose payment has
    moved past pending/failed is never lapsed, so a paid checkout whose
    webhook is late cannot be paid twice.
    """
    ensure_schema()
    addr = email.strip().lower()
    ref = reference.strip()
    if not addr or not ref or tier not in {"silver", "gold", "diamond"}:
        raise ValueError("invalid checkout reservation")
    ts = now_iso()
    stale_before = (datetime.now(timezone.utc)
                    - timedelta(minutes=CHECKOUT_RESERVATION_MINUTES)).isoformat(timespec="seconds")
    with get_conn() as c:
        c.execute(
            "DELETE FROM payment_checkout_reservations WHERE email = ? AND updated_at < ? "
            "AND NOT EXISTS (SELECT 1 FROM payment_intents p "
            "WHERE p.reference = payment_checkout_reservations.reference "
            "AND p.status NOT IN ('pending', 'failed'))",
            (addr, stale_before),
        )
        inserted = c.execute(
            "INSERT INTO payment_checkout_reservations "
            "(email,reference,tier,recurring,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
            (addr, ref, tier, 1 if recurring else 0, ts, ts),
        ).rowcount
        row = c.execute(
            "SELECT * FROM payment_checkout_reservations WHERE email = ?",
            (addr,),
        ).fetchone()
    data = (row._d if IS_POSTGRES else dict(row)) if row else None
    if not data:
        raise RuntimeError("checkout reservation could not be read")
    data["acquired"] = bool(inserted and data["reference"] == ref)
    return data


def complete_payment_checkout_reservation(*, reference: str,
                                          authorization_url: str,
                                          access_code: str | None) -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "UPDATE payment_checkout_reservations SET authorization_url = ?, "
            "access_code = ?, updated_at = ? WHERE reference = ?",
            (authorization_url, access_code, now_iso(), reference.strip()),
        )


def release_payment_checkout_reservation(reference: str) -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "DELETE FROM payment_checkout_reservations WHERE reference = ?",
            (reference.strip(),),
        )


def claim_checkout_idempotency_key(*, key_hash: str, email: str, route: str,
                                   fingerprint: str, window_seconds: int,
                                   lease_seconds: int) -> dict:
    """Claim an Idempotency-Key for one checkout start, or report its state.

    Returns ``{"state": ...}`` with one of:

      * ``acquired``    this request owns the key and must start the checkout
      * ``replay``      the key already succeeded; ``response`` is the body
      * ``conflict``    the key was used with a different request body
      * ``in_progress`` the first request with this key has not finished

    The claim lives in the database, not in process memory, because Railway
    may run more than one replica and a retry can land on either. The primary
    key is the contention point, the same way the checkout reservation is.

    Rows older than the window are pruned on every claim. A claim that never
    stored a response (the process died mid-request) is abandoned after
    ``lease_seconds``, so a retry is not locked out for the whole window.
    """
    ensure_schema()
    now = datetime.now(timezone.utc)
    ts = now.isoformat(timespec="seconds")
    expired = (now - timedelta(seconds=window_seconds)).isoformat(timespec="seconds")
    abandoned = (now - timedelta(seconds=lease_seconds)).isoformat(timespec="seconds")
    with get_conn() as c:
        c.execute(
            "DELETE FROM checkout_idempotency_keys WHERE created_at < ?",
            (expired,),
        )
        c.execute(
            "DELETE FROM checkout_idempotency_keys "
            "WHERE key_hash = ? AND response_json IS NULL AND updated_at < ?",
            (key_hash, abandoned),
        )
        inserted = c.execute(
            "INSERT INTO checkout_idempotency_keys "
            "(key_hash,email,route,fingerprint,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
            (key_hash, email.strip().lower(), route, fingerprint, ts, ts),
        ).rowcount
        row = c.execute(
            "SELECT fingerprint, response_json FROM checkout_idempotency_keys "
            "WHERE key_hash = ?",
            (key_hash,),
        ).fetchone()
    if inserted:
        return {"state": "acquired"}
    data = (row._d if IS_POSTGRES else dict(row)) if row else None
    if not data:
        # Released between our insert and our read: the first attempt failed.
        # Asking the client to retry is safe, and the retry will acquire it.
        return {"state": "in_progress"}
    if data["fingerprint"] != fingerprint:
        return {"state": "conflict"}
    if data["response_json"] is None:
        return {"state": "in_progress"}
    return {"state": "replay", "response": json.loads(data["response_json"])}


def complete_checkout_idempotency_key(key_hash: str, response: dict) -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "UPDATE checkout_idempotency_keys SET response_json = ?, updated_at = ? "
            "WHERE key_hash = ?",
            (json.dumps(response, sort_keys=True), now_iso(), key_hash),
        )


def release_checkout_idempotency_key(key_hash: str) -> None:
    """Forget a claim whose checkout failed. Errors are never replayed."""
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "DELETE FROM checkout_idempotency_keys WHERE key_hash = ?",
            (key_hash,),
        )


def create_payment_intent(*, reference: str, email: str, tier: str,
                          amount_minor: int, currency: str,
                          recurring: bool,
                          replaces_subscription_code: str | None = None,
                          duration_days: int = 32) -> dict:
    """Bind a provider reference to server-decided checkout facts.

    `duration_days` is what the payment buys, decided here and never read
    from the provider: 32 for a monthly payment, 7 for a Week Pass. A
    recurring checkout is always monthly.
    """
    ensure_schema()
    ref = reference.strip()
    addr = email.strip().lower()
    currency_norm = currency.strip().upper()
    if not ref or not addr or tier not in {"silver", "gold", "diamond"}:
        raise ValueError("invalid payment intent")
    if amount_minor <= 0 or currency_norm != "NGN":
        raise ValueError("invalid payment amount or currency")
    if duration_days not in (7, 32) or (recurring and duration_days != 32):
        raise ValueError("invalid payment duration")
    ts = now_iso()
    with get_conn() as c:
        c.execute(
            "INSERT INTO payment_intents "
            "(reference,email,tier,amount_minor,currency,recurring,status,"
            "replaces_subscription_code,replacement_status,duration_days,"
            "created_at,updated_at) "
            "VALUES (?,?,?,?,?,?, 'pending',?,?,?,?,?)",
            (ref, addr, tier, int(amount_minor), currency_norm,
             1 if recurring else 0, replaces_subscription_code,
             "pending" if replaces_subscription_code else "none",
             int(duration_days), ts, ts),
        )
    return get_payment_intent(ref) or {}


def get_payment_intent(reference: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM payment_intents WHERE reference = ?",
            (reference.strip(),),
        ).fetchone()
    return (row._d if IS_POSTGRES else dict(row)) if row else None


def mark_payment_intent(reference: str, status: str) -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "UPDATE payment_intents SET status = ?, updated_at = ? WHERE reference = ?",
            (status, now_iso(), reference.strip()),
        )


def bind_payment_intent_subscription(*, reference: str,
                                     subscription_code: str) -> dict | None:
    """Attach the provider subscription without discarding its predecessor."""
    ensure_schema()
    ref = reference.strip()
    code = subscription_code.strip()
    if not ref or not code:
        return None
    with get_conn() as c:
        c.execute(
            "UPDATE payment_intents SET new_subscription_code = ?, updated_at = ? "
            "WHERE reference = ?",
            (code, now_iso(), ref),
        )
    return get_payment_intent(ref)


def latest_recurring_intent_for_subscription(*, email: str, tier: str,
                                             subscription_code: str) -> dict | None:
    """Resolve a subscription.create event to the checkout that created it."""
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM payment_intents WHERE email = ? AND tier = ? "
            "AND recurring = 1 AND status IN ('pending','fulfilled') "
            "AND (new_subscription_code IS NULL OR new_subscription_code = ?) "
            "ORDER BY created_at DESC LIMIT 1",
            (email.strip().lower(), tier, subscription_code.strip()),
        ).fetchone()
    return (row._d if IS_POSTGRES else dict(row)) if row else None


def mark_subscription_replacement(*, reference: str, status: str,
                                  error: str | None = None) -> None:
    ensure_schema()
    if status not in {"pending", "complete", "none"}:
        raise ValueError("invalid subscription replacement status")
    with get_conn() as c:
        c.execute(
            "UPDATE payment_intents SET replacement_status = ?, "
            "replacement_error = ?, updated_at = ? WHERE reference = ?",
            (status, (error or "")[:500] or None, now_iso(), reference.strip()),
        )


def pending_subscription_replacements(limit: int = 50) -> list[dict]:
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM payment_intents WHERE replacement_status = 'pending' "
            "AND replaces_subscription_code IS NOT NULL "
            # A one-off payment that replaced a failed renewal has no new code,
            # and is only due once it has been paid: an abandoned checkout
            # must never cancel the customer's existing subscription.
            "AND (new_subscription_code IS NOT NULL "
            "     OR (recurring = 0 AND status = 'fulfilled')) "
            "ORDER BY updated_at ASC LIMIT ?",
            (max(1, min(int(limit), 200)),),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def record_payment_event(*, event_key: str, provider: str, event_type: str,
                         provider_reference: str | None, user_email: str | None,
                         payload_hash: str) -> None:
    """Record every signed provider delivery and count redeliveries."""
    ensure_schema()
    ts = now_iso()
    with get_conn() as c:
        c.execute(
            "INSERT INTO payment_events "
            "(event_key,provider,event_type,provider_reference,user_email,payload_hash,status,"
            "attempts,first_received_at,last_received_at) "
            "VALUES (?,?,?,?,?,?, 'received',1,?,?) "
            "ON CONFLICT(event_key) DO UPDATE SET "
            "attempts = payment_events.attempts + 1, "
            "last_received_at = excluded.last_received_at",
            (event_key, provider, event_type, provider_reference,
             user_email, payload_hash, ts, ts),
        )


def payment_event_processed(event_key: str) -> bool:
    """Whether this exact signed provider event already completed handling."""
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT status FROM payment_events WHERE event_key = ?",
            (event_key,),
        ).fetchone()
    if not row:
        return False
    value = row["status"] if isinstance(row, dict) or hasattr(row, "keys") else row[0]
    return value == "processed"


def finish_payment_event(event_key: str, *, error: str | None = None) -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "UPDATE payment_events SET status = ?, processed_at = ?, error = ? "
            "WHERE event_key = ?",
            ("failed" if error else "processed", now_iso(),
             (error or "")[:500] or None, event_key),
        )


def _payment_expiry(paid_at: str, days: int = 32,
                    extend_from: str | None = None) -> tuple[str, str]:
    """Return normalized paid time and its deterministic entitlement end.

    `extend_from` is an entitlement still running on the same tier. A Week
    Pass bought before the last one ends adds its days to that end rather
    than restarting the clock, which would throw the unused days away.
    """
    raw = (paid_at or "").strip()
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        parsed = parsed.astimezone(timezone.utc)
    except (TypeError, ValueError):
        parsed = datetime.now(timezone.utc)
    start = parsed
    if extend_from:
        try:
            running = datetime.fromisoformat(str(extend_from).replace("Z", "+00:00"))
            if running.tzinfo is None:
                running = running.replace(tzinfo=timezone.utc)
            start = max(parsed, running.astimezone(timezone.utc))
        except (TypeError, ValueError):
            pass
    return parsed.isoformat(), (start + timedelta(days=days)).isoformat()


def _running_same_tier(account: dict, tier: str) -> str | None:
    """The end of paid access a new one-off payment should extend, if any.

    Paying again before access ends used to restart the clock at the payment
    time, so the days left were thrown away. The renewal reminder goes out 6-8
    days early, which made early renewal the normal case: a customer who
    renewed on the reminder lost up to 8 of the days they had paid for.

    Extends only the same plan. Paying for a different plan is a change of
    plan, and carrying Silver days over as Gold days would give away the
    difference. An active card subscription is left alone too: Paystack
    resets the end date on every renewal, which would cut extended days off
    again.
    """
    if str(account.get("tier") or "").lower() != tier:
        return None
    if (account.get("paystack_subscription_code")
            and str(account.get("paystack_subscription_status") or "active") == "active"):
        return None
    return account.get("tier_expires_at") or None


def fulfill_paystack_payment(*, reference: str, email: str, tier: str,
                             amount_minor: int, currency: str, paid_at: str,
                             customer_code: str | None,
                             subscription_code: str | None,
                             intent_reference: str | None,
                             locked_price_naira: int,
                             founding: bool) -> dict:
    """Apply one settled Paystack reference exactly once, atomically.

    Both browser verification and webhooks call this function. The unique
    provider reference is the idempotency key, so whichever path wins grants
    one fixed period and every replay returns that same period without moving
    the expiry.

    The period comes from the checkout intent: 32 days, or 7 for a Week Pass.
    A payment with no intent (a Paystack auto-renewal) is always 32 days.
    A one-off payment, monthly or Week Pass, extends same-plan access that
    is still running instead of restarting it (see _running_same_tier). A
    Week Pass never locks a founding rate, so it does not use a founding spot.
    """
    ensure_schema()
    ref = reference.strip()
    addr = email.strip().lower()
    currency_norm = currency.strip().upper()
    if not ref or not addr or tier not in {"silver", "gold", "diamond"}:
        raise ValueError("invalid settled payment")
    paid_iso, _ = _payment_expiry(paid_at)
    created = now_iso()
    with get_conn() as c:
        existing = c.execute(
            "SELECT * FROM payment_transactions WHERE provider_reference = ?",
            (ref,),
        ).fetchone()
        if existing:
            old = existing._d if IS_POSTGRES else dict(existing)
            immutable = (old["email"], old["tier"], int(old["amount_minor"]), old["currency"])
            supplied = (addr, tier, int(amount_minor), currency_norm)
            if immutable != supplied:
                raise ValueError("payment reference conflicts with recorded facts")
            if old.get("fulfilled_at"):
                return {
                    "applied": False,
                    "tier": old["tier"],
                    "expires_at": old["entitlement_expires_at"],
                }

        c.execute(
            "INSERT INTO payment_transactions "
            "(provider_reference,intent_reference,email,tier,amount_minor,currency,status,"
            "paid_at,customer_code,subscription_code,created_at) "
            "VALUES (?,?,?,?,?,?, 'success',?,?,?,?) "
            "ON CONFLICT(provider_reference) DO NOTHING",
            (ref, intent_reference, addr, tier, int(amount_minor), currency_norm,
             paid_iso, customer_code, subscription_code, created),
        )
        row = c.execute(
            "SELECT * FROM payment_transactions WHERE provider_reference = ?",
            (ref,),
        ).fetchone()
        facts = row._d if IS_POSTGRES else dict(row)
        if facts.get("fulfilled_at"):
            return {
                "applied": False,
                "tier": facts["tier"],
                "expires_at": facts["entitlement_expires_at"],
            }
        immutable = (facts["email"], facts["tier"], int(facts["amount_minor"]), facts["currency"])
        if immutable != (addr, tier, int(amount_minor), currency_norm):
            raise ValueError("payment reference conflicts with recorded facts")

        user = c.execute(
            "SELECT email, tier, tier_expires_at, paystack_subscription_code, "
            "paystack_subscription_status FROM users WHERE email = ?", (addr,),
        ).fetchone()
        if not user:
            raise ValueError("payment account does not exist")
        account = user._d if IS_POSTGRES else dict(user)
        duration_days = 32
        one_off = False
        if intent_reference:
            intent_row = c.execute(
                "SELECT duration_days, recurring FROM payment_intents WHERE reference = ?",
                (intent_reference,),
            ).fetchone()
            if intent_row:
                intent_facts = intent_row._d if IS_POSTGRES else dict(intent_row)
                duration_days = int(intent_facts.get("duration_days") or 32)
                one_off = not intent_facts.get("recurring")
        week_pass = duration_days < 32
        # Only a one-off payment extends. A subscription charge (the first one
        # or a renewal) is on Paystack's monthly schedule from paid_at.
        running = (_running_same_tier(account, tier)
                   if one_off and not subscription_code else None)
        _, expires_at = _payment_expiry(paid_at, duration_days, extend_from=running)
        if subscription_code:
            c.execute(
                "UPDATE users SET tier = ?, tier_expires_at = ?, "
                "paystack_customer_code = COALESCE(?, paystack_customer_code), "
                "paystack_subscription_code = ?, paystack_last_reference = ?, "
                "paystack_subscription_status = 'active', "
                "paystack_subscription_tier = ?, paystack_last_failure_at = NULL "
                "WHERE email = ?",
                (tier, expires_at, customer_code, subscription_code, ref, tier, addr),
            )
        else:
            c.execute(
                "UPDATE users SET tier = ?, tier_expires_at = ?, "
                "paystack_customer_code = COALESCE(?, paystack_customer_code), "
                "paystack_last_reference = ? "
                "WHERE email = ?",
                (tier, expires_at, customer_code, ref, addr),
            )
        if not week_pass:
            c.execute(
                "UPDATE users SET locked_price_naira = ?, founding_member = ? "
                "WHERE email = ? AND locked_price_naira IS NULL",
                (int(locked_price_naira), 1 if founding else 0, addr),
            )
        if founding and not week_pass:
            lock_ts = now_iso()
            c.execute(
                "INSERT INTO founding_price_locks "
                "(email,tier,price_naira,active,created_at,updated_at) "
                "VALUES (?,?,?,1,?,?) ON CONFLICT(email,tier) DO NOTHING",
                (addr, tier, int(locked_price_naira), lock_ts, lock_ts),
            )
        fulfilled = now_iso()
        c.execute(
            "UPDATE payment_transactions SET entitlement_expires_at = ?, "
            "fulfilled_at = ? WHERE provider_reference = ?",
            (expires_at, fulfilled, ref),
        )
        if intent_reference:
            c.execute(
                "UPDATE payment_intents SET status = 'fulfilled', updated_at = ? "
                "WHERE reference = ?",
                (fulfilled, intent_reference),
            )
            intent_row = c.execute(
                "SELECT recurring FROM payment_intents WHERE reference = ?",
                (intent_reference,),
            ).fetchone()
            intent_recurring = bool(intent_row["recurring"]) if intent_row else False
            # A recurring checkout remains reserved until Paystack gives us
            # its subscription code.  Releasing on charge success alone leaves
            # a brief window where the callback has settled but
            # subscription.create has not arrived, allowing a second plan
            # checkout to be initialized.
            if subscription_code or not intent_recurring:
                c.execute(
                    "DELETE FROM payment_checkout_reservations WHERE reference = ?",
                    (intent_reference,),
                )
        _record_partner_conversion(
            c,
            provider_reference=ref,
            email=addr,
            tier=tier,
            provider="paystack",
        )
    return {"applied": True, "tier": tier, "expires_at": expires_at}


def payment_history_for_email(email: str, limit: int = 20) -> list[dict]:
    """Return the verified account's settled payment ledger, newest first.

    Provider customer and subscription credentials deliberately stay server-side.
    The public API only needs the receipt facts a customer can use to recognise a
    charge or give support its reference.
    """
    ensure_schema()
    owner = email.strip().lower()
    if not owner:
        return []
    safe_limit = max(1, min(int(limit), 50))
    with get_conn() as c:
        rows = c.execute(
            "SELECT provider_reference,tier,amount_minor,currency,status,paid_at,"
            "entitlement_expires_at,subscription_code "
            "FROM payment_transactions WHERE email = ? "
            "ORDER BY paid_at DESC, created_at DESC LIMIT ?",
            (owner, safe_limit),
        ).fetchall()
    return [
        {
            **(row._d if IS_POSTGRES else dict(row)),
            "recurring": bool(row["subscription_code"]),
        }
        for row in rows
    ]


def list_announcements(limit: int = 30) -> list[dict]:
    """Published updates, newest first. Public — no user scoping."""
    ensure_schema()
    now = now_iso()
    with get_conn() as c:
        ph = "%s" if IS_POSTGRES else "?"
        rows = c.execute(
            f"SELECT slug, title, summary, body, category, published_at "
            f"FROM announcements WHERE published_at <= {ph} "
            f"ORDER BY published_at DESC LIMIT {ph}",
            (now, max(1, int(limit))),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def upsert_announcement(*, slug: str, title: str, summary: str, body: str,
                        category: str = "update",
                        published_at: str | None = None) -> bool:
    """Publish or revise one update. Keyed on slug, so a re-run revises rather
    than duplicating — seeds and retries are safe."""
    ensure_schema()
    ts = published_at or now_iso()
    with get_conn() as c:
        if IS_POSTGRES:
            c.execute(
                """INSERT INTO announcements
                   (slug, title, summary, body, category, published_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (slug) DO UPDATE SET
                     title = EXCLUDED.title,
                     summary = EXCLUDED.summary,
                     body = EXCLUDED.body,
                     category = EXCLUDED.category,
                     published_at = EXCLUDED.published_at""",
                (slug, title, summary, body, category, ts, now_iso()),
            )
        else:
            c.execute(
                """INSERT INTO announcements
                   (slug, title, summary, body, category, published_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT (slug) DO UPDATE SET
                     title = excluded.title,
                     summary = excluded.summary,
                     body = excluded.body,
                     category = excluded.category,
                     published_at = excluded.published_at""",
                (slug, title, summary, body, category, ts, now_iso()),
            )
    return True


def committed_picks(limit: int = 200) -> list[dict]:
    """The picks we published, still ahead of kickoff.

    This is the slate the daily refresh committed and hashed. Serving it —
    rather than re-ranking on every request — is what makes "every pick was
    published before kickoff" true rather than aspirational: previously the
    page re-ranked live and could show picks the 03:00 snapshot never wrote,
    so they could never be graded, never reach the hit rate, and never be
    audited. They simply stopped existing after the day ended.

    Date-only fixtures (feeds that give a date but no kickoff time) are kept
    until the day ends, matching the API and client filters.
    """
    ensure_schema()
    today = datetime.now(timezone.utc).date().isoformat()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM picks_history WHERE match_date >= ? AND correct IS NULL "
            "ORDER BY match_date ASC, confidence DESC LIMIT ?",
            (today, max(1, int(limit))),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def all_picks(graded_only: bool = False) -> list[dict]:
    """Every stored pick, newest first.

    Genuinely whole-table: the leaderboard aggregates across all settled picks,
    so it cannot be paged. `graded_only` pushes that filter into SQL rather
    than fetching everything and discarding half in Python.

    For anything that shows a *page* of picks, use recent_picks() — this
    function's cost grows with the table forever.
    """
    ensure_schema()
    where = "WHERE correct IS NOT NULL " if graded_only else ""
    with get_conn() as c:
        rows = c.execute(
            f"SELECT * FROM picks_history {where}ORDER BY match_date DESC, id DESC"
        ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def league_record(league: str) -> dict:
    """Settled published picks in one league, counted in SQL.

    The Match Predictor asks for this on every match, so it must not load the
    whole ledger the way the leaderboard does.
    """
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT COUNT(*) AS n, "
            "       COALESCE(SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END), 0) AS correct, "
            "       COALESCE(AVG(COALESCE(pick_prob, 0)), 0) AS avg_conf "
            "FROM picks_history WHERE league = ? AND correct IS NOT NULL",
            (league,),
        ).fetchone()
    return {"n": int(row["n"]), "correct": int(row["correct"]), "avg_conf": float(row["avg_conf"])}


def recent_picks(limit: int = 100, graded_only: bool = True) -> list[dict]:
    """The most recent `limit` picks, filtered and capped in SQL.

    /picks/history?n=10 used to call all_picks(), load the entire table, filter
    it in Python and then slice to ten. At 124 rows that is invisible; at
    100,000 it reads 100,000 rows to return ten, and the cost grows with every
    pick ever published. The `n` the caller asked for never reached the query.

    Ordered by (match_date, id) so the ordering is total — match_date alone
    ties freely, which makes any LIMIT non-deterministic.
    """
    ensure_schema()
    where = "WHERE correct IS NOT NULL " if graded_only else ""
    with get_conn() as c:
        rows = c.execute(
            f"SELECT * FROM picks_history {where}"
            "ORDER BY match_date DESC, id DESC LIMIT ?",
            (max(1, int(limit)),),
        ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def settled_pick_outcomes() -> list[tuple[float, int]]:
    """(pick_prob, correct) for every graded, unvoided pick.

    The raw material for nigeria.calibration: how often picks published at a
    given estimated chance actually landed. Graded rows only, so the figure is
    built from settled picks and nothing else. Binned in Python, not SQL,
    because CAST(x AS INTEGER) truncates in SQLite and rounds in Postgres.
    """
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT pick_prob, correct FROM picks_history "
            "WHERE correct IS NOT NULL AND COALESCE(voided, 0) = 0 "
            "AND pick_prob IS NOT NULL"
        ).fetchall()
    out: list[tuple[float, int]] = []
    for r in rows:
        d = r._d if IS_POSTGRES else dict(r)
        try:
            out.append((float(d["pick_prob"]), 1 if int(d["correct"]) else 0))
        except (TypeError, ValueError):
            continue
    return out


# ---- Saved picks ----------------------------------------------------------
def save_pick_for(*, email: str, match_date: str, league: str, home: str,
                  away: str, pick_label: str) -> dict:
    """Bookmark one canonical published pick for an account.

    The API validates entitlement before calling this helper. This layer still
    insists that the natural key exists in ``picks_history`` so a browser can
    never turn arbitrary match text into an account record.
    """
    owner = (email or "").strip().lower()
    key = {
        "match_date": str(match_date or "")[:10],
        "league": str(league or "").strip(),
        "home": str(home or "").strip(),
        "away": str(away or "").strip(),
        "pick_label": str(pick_label or "").strip(),
    }
    if not owner or any(not value for value in key.values()):
        raise InvalidPick("saved pick is missing its owner or ledger identity")

    ensure_schema()
    with get_conn() as c:
        canonical = c.execute(
            "SELECT 1 FROM picks_history WHERE match_date = ? AND league = ? "
            "AND home = ? AND away = ? AND pick_label = ? LIMIT 1",
            tuple(key.values()),
        ).fetchone()
        if canonical is None:
            raise InvalidPick("pick is not in the published ledger")

        existing = c.execute(
            "SELECT id FROM saved_picks WHERE email = ? AND match_date = ? "
            "AND league = ? AND home = ? AND away = ? AND pick_label = ?",
            (owner, *key.values()),
        ).fetchone()
        if existing is None:
            count_row = c.execute(
                "SELECT COUNT(*) AS n FROM saved_picks WHERE email = ?", (owner,),
            ).fetchone()
            count = count_row._d if IS_POSTGRES else dict(count_row)
            if int(count["n"]) >= 100:
                raise InvalidPick("saved pick limit reached; remove one before saving another")

        # A bookmark is idempotent. Updating saved_at brings a deliberately
        # re-saved item back to the top without creating a second record.
        c.execute(
            "INSERT INTO saved_picks "
            "(email, match_date, league, home, away, pick_label, saved_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?) "
            "ON CONFLICT (email, match_date, league, home, away, pick_label) "
            "DO UPDATE SET saved_at = excluded.saved_at",
            (owner, *key.values(), now_iso()),
        )
        row = c.execute(
            "SELECT id, saved_at FROM saved_picks WHERE email = ? "
            "AND match_date = ? AND league = ? AND home = ? AND away = ? "
            "AND pick_label = ?",
            (owner, *key.values()),
        ).fetchone()
    return row._d if IS_POSTGRES else dict(row)


def saved_picks_for(email: str, *, limit: int = 20, offset: int = 0) -> tuple[list[dict], int]:
    """Return one account's bookmarks joined to canonical ledger rows."""
    owner = (email or "").strip().lower()
    capped = max(1, min(int(limit), 100))
    skipped = max(0, int(offset))
    ensure_schema()
    with get_conn() as c:
        total_row = c.execute(
            "SELECT COUNT(*) AS n FROM saved_picks WHERE email = ?", (owner,),
        ).fetchone()
        rows = c.execute(
            "SELECT s.id AS saved_id, s.saved_at, p.* "
            "FROM saved_picks s JOIN picks_history p "
            "ON p.match_date = s.match_date AND p.league = s.league "
            "AND p.home = s.home AND p.away = s.away "
            "AND p.pick_label = s.pick_label "
            "WHERE s.email = ? ORDER BY s.saved_at DESC, s.id DESC "
            "LIMIT ? OFFSET ?",
            (owner, capped, skipped),
        ).fetchall()
    total_dict = total_row._d if IS_POSTGRES else dict(total_row)
    return ([(r._d if IS_POSTGRES else dict(r)) for r in rows], int(total_dict["n"]))


def saved_picks_settled_between(email: str, start: str, end: str) -> list[dict]:
    """One account's saved picks whose ledger row was graded for a match in
    [start, end). Voided rows are left out: they count neither way."""
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT p.* FROM saved_picks s JOIN picks_history p "
            "ON p.match_date = s.match_date AND p.league = s.league "
            "AND p.home = s.home AND p.away = s.away "
            "AND p.pick_label = s.pick_label "
            "WHERE s.email = ? AND p.correct IS NOT NULL "
            "AND COALESCE(p.voided, 0) = 0 "
            "AND p.match_date >= ? AND p.match_date < ? "
            "ORDER BY p.match_date ASC LIMIT 200",
            ((email or "").strip().lower(), start, end),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def delete_saved_pick_for(*, email: str, saved_id: int) -> bool:
    """Remove a bookmark owned by ``email`` without touching the ledger row."""
    ensure_schema()
    with get_conn() as c:
        cur = c.execute(
            "DELETE FROM saved_picks WHERE email = ? AND id = ?",
            ((email or "").strip().lower(), int(saved_id)),
        )
        return bool(cur.rowcount)


def invalid_picks() -> list[dict]:
    """Rows that can never be graded, for the audit report.

    Read-only by design. These are pre-validation leftovers. They remain in the
    ledger and may only be voided while ungraded.
    """
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id, match_date, league, home, away, pick_label, created_at "
            "FROM picks_history "
            "WHERE (match_date IS NULL OR TRIM(match_date) = '') "
            "AND correct IS NULL AND COALESCE(voided, 0) = 0 "
            "ORDER BY created_at DESC, id DESC"
        ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def void_invalid_picks(*, reason: str = "missing kickoff date; cannot grade") -> int:
    """Void ungraded, undated legacy rows without deleting ledger evidence."""
    ensure_schema()
    note = reason.strip()
    if not note:
        raise ValueError("void reason is required")
    with get_conn() as c:
        result = c.execute(
            "UPDATE picks_history SET voided = 1, void_reason = ? "
            "WHERE (match_date IS NULL OR TRIM(match_date) = '') "
            "AND correct IS NULL AND COALESCE(voided, 0) = 0",
            (note[:200],),
        )
    return int(result.rowcount or 0)


def pick_health() -> dict:
    """Counts behind the maintenance dashboard. All computed, none assumed."""
    ensure_schema()
    with get_conn() as c:
        def one(sql: str, params: tuple = ()):
            r = c.execute(sql, params).fetchone()
            if r is None:
                return None
            d = (r._d if IS_POSTGRES else dict(r))
            return list(d.values())[0]

        valid = "match_date IS NOT NULL AND TRIM(match_date) != ''"
        return {
            "total":            one("SELECT COUNT(*) AS n FROM picks_history") or 0,
            "graded":           one("SELECT COUNT(*) AS n FROM picks_history WHERE correct IS NOT NULL") or 0,
            "pending":          one(f"SELECT COUNT(*) AS n FROM picks_history WHERE correct IS NULL AND COALESCE(voided,0)=0 AND {valid}") or 0,
            "voided":           one("SELECT COUNT(*) AS n FROM picks_history WHERE COALESCE(voided,0)=1") or 0,
            # Of the pending rows, how many can never resolve. A Draw No Bet
            # on a draw is a push — stake returned, no outcome to record — and
            # a cards or half-time pick in a league whose feed carries neither
            # has nothing to be judged against. Counting these as "awaiting
            # results" promises a result that is not coming.
            "unresolvable":     one(
                f"SELECT COUNT(*) AS n FROM picks_history WHERE correct IS NULL AND {valid} "
                "AND actual_h IS NOT NULL "
                "AND (pick_label LIKE 'DNB%' OR pick_label LIKE 'YU%' "
                "     OR pick_label LIKE 'YO%' OR pick_label LIKE 'HT!_%' ESCAPE '!')"
            ) or 0,
            "missing_date":     one("SELECT COUNT(*) AS n FROM picks_history WHERE match_date IS NULL OR TRIM(match_date) = ''") or 0,
            "latest_graded":    one("SELECT MAX(match_date) AS d FROM picks_history WHERE correct IS NOT NULL"),
            "earliest_pending": one(f"SELECT MIN(match_date) AS d FROM picks_history WHERE correct IS NULL AND {valid}"),
            "last_write":       one("SELECT MAX(created_at) AS d FROM picks_history"),
        }


def graded_summary() -> dict:
    """The whole settled record: what an "overall" win rate is computed over.

    /picks/history returns at most 500 rows, and the Track Record headline was
    computing its "Overall record, not filtered" win rate from those rows,
    i.e. from the latest 500 of ~4,800 settled picks, with a "live record
    since" date six days old. Same definition of graded as everywhere else:
    correct IS NOT NULL.
    """
    ensure_schema()
    with get_conn() as c:
        r = c.execute(
            "SELECT COUNT(*) AS graded, "
            "       COALESCE(SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END), 0) AS hits, "
            "       MIN(NULLIF(TRIM(match_date), '')) AS first_graded "
            "FROM picks_history WHERE correct IS NOT NULL"
        ).fetchone()
        d = (r._d if IS_POSTGRES else dict(r)) if r is not None else {}
        return {
            "graded": int(d.get("graded") or 0),
            "hits": int(d.get("hits") or 0),
            "first_graded": d.get("first_graded"),
        }


def pick_health_by_league() -> list[dict]:
    """Per-league grading state — which leagues are settling and which are stuck."""
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT league, "
            "       COUNT(*) AS total, "
            "       SUM(CASE WHEN correct IS NOT NULL THEN 1 ELSE 0 END) AS graded, "
            "       SUM(CASE WHEN correct IS NULL AND match_date IS NOT NULL "
            "                 AND TRIM(match_date) != '' THEN 1 ELSE 0 END) AS pending, "
            "       MAX(CASE WHEN correct IS NOT NULL THEN match_date END) AS latest_graded, "
            "       MAX(match_date) AS latest_pick "
            "FROM picks_history GROUP BY league ORDER BY league"
        ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]



# ---- Accumulator slips -----------------------------------------------------
def record_slip(*, email: str, legs: list[dict], combined_odds: float,
                combined_prob: float | None = None, stake: float | None = None,
                tier_label: str | None = None) -> int:
    """Store a built slip as a single bet. Returns its id.

    A slip is one wager over correlated legs, so it is deliberately NOT written
    to picks_history: four legs recorded as four picks would inflate the pick
    count and misstate the hit rate. It wins or loses whole, and that is the
    only outcome recorded.
    """
    import json as _json
    if not email or not str(email).strip():
        raise InvalidPick("a slip needs an owner")
    if len(legs) < 2:
        raise InvalidPick(f"a slip needs at least 2 legs, got {len(legs)}")
    for lg in legs:
        for k in ("league", "home", "away", "pick_label", "match_date"):
            if not str(lg.get(k) or "").strip():
                raise InvalidPick(f"slip leg missing {k}: {lg!r}")

    ensure_schema()
    with get_conn() as c:
        cur = c.execute(
            "INSERT INTO accumulator_slips "
            "(email, legs, leg_count, combined_odds, combined_prob, stake, "
            " tier_label, won, settled_at, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)"
            + (" RETURNING id" if IS_POSTGRES else ""),
            (email.strip().lower(), _json.dumps(legs), len(legs), float(combined_odds),
             combined_prob, stake, tier_label, now_iso()),
        )
        if IS_POSTGRES:
            row = cur.fetchone()
            return int(list((row._d if hasattr(row, "_d") else dict(row)).values())[0])
        return int(cur.lastrowid)


def slips_for(email: str, limit: int = 50) -> list[dict]:
    import json as _json
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM accumulator_slips WHERE email = ? "
            "ORDER BY created_at DESC LIMIT ?", (email.strip().lower(), limit),
        ).fetchall()
    out = []
    for r in rows:
        d = (r._d if IS_POSTGRES else dict(r))
        try:
            d["legs"] = _json.loads(d["legs"])
        except Exception:
            d["legs"] = []
        out.append(d)
    return out


# ---- Personal bet tracker -------------------------------------------------
def create_tracked_bet(*, email: str, bet: dict,
                       event_source: str = "user") -> dict:
    """Insert one user-owned tracker row idempotently.

    The browser-generated UUID is retained during local-storage migration, so
    retrying an interrupted import cannot duplicate a bet. A UUID already
    used by another account remains available because ownership is part of the
    primary key.
    """
    ensure_schema()
    owner = email.strip().lower()
    ts = now_iso()
    values = (
        str(bet["id"]), owner, str(bet["date_placed"]), bet.get("match_date"),
        bet.get("league"), bet.get("home"), bet.get("away"), bet.get("pick_label"),
        bet.get("market"), str(bet["selection"]), float(bet["odds"]),
        float(bet["stake"]), bet.get("pick_prob"), bet.get("fair_odds"),
        str(bet["source"]), str(bet.get("status") or "pending"),
        bet.get("outcome_source"), bet.get("date_settled"), bet.get("bookmaker"),
        bet.get("notes"), ts, ts,
    )
    with get_conn() as c:
        inserted = c.execute(
            "INSERT INTO tracked_bets "
            "(id,email,date_placed,match_date,league,home,away,pick_label,market,"
            "selection,odds,stake,pick_prob,fair_odds,source,status,outcome_source,"
            "date_settled,bookmaker,notes,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) "
            "ON CONFLICT DO NOTHING",
            values,
        ).rowcount
        row = c.execute(
            "SELECT * FROM tracked_bets WHERE id = ? AND email = ?",
            (str(bet["id"]), owner),
        ).fetchone()
        if inserted:
            c.execute(
                "INSERT INTO tracked_bet_events "
                "(bet_id,email,old_status,new_status,source,created_at) "
                "VALUES (?,?,NULL,?,?,?)",
                (str(bet["id"]), owner, str(bet.get("status") or "pending"),
                 event_source, ts),
            )
    if row is None:
        raise InvalidPick("tracker id is unavailable")
    return row._d if IS_POSTGRES else dict(row)


def tracked_bets_for(email: str, limit: int = 500) -> list[dict]:
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM tracked_bets WHERE email = ? "
            "ORDER BY date_placed DESC LIMIT ?",
            (email.strip().lower(), max(1, min(int(limit), 1000))),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def tracked_bets_settled_between(email: str, start: str, end: str) -> list[dict]:
    """One account's settled tracker bets (win, loss or push) whose match was
    in [start, end), or, for a bet logged without a match date, that was
    settled in it. Dated by the match so a Sunday game graded on Monday
    morning lands in the week it was played, once."""
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM tracked_bets WHERE email = ? "
            "AND status IN ('win', 'loss', 'push') "
            "AND COALESCE(NULLIF(match_date, ''), date_settled) >= ? "
            "AND COALESCE(NULLIF(match_date, ''), date_settled) < ? "
            "ORDER BY COALESCE(NULLIF(match_date, ''), date_settled) ASC LIMIT 500",
            (email.strip().lower(), start, end),
        ).fetchall()
    return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def tracked_bet_for(email: str, bet_id: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM tracked_bets WHERE email = ? AND id = ?",
            (email.strip().lower(), bet_id),
        ).fetchone()
    return (row._d if IS_POSTGRES else dict(row)) if row else None


def set_tracked_bet_status(*, email: str, bet_id: str, status: str,
                           source: str) -> dict | None:
    """Set a tracker outcome and append its audit event in one transaction."""
    ensure_schema()
    owner = email.strip().lower()
    ts = now_iso()
    settled_at = ts if status != "pending" else None
    with get_conn() as c:
        row = c.execute(
            "SELECT status FROM tracked_bets WHERE email = ? AND id = ?",
            (owner, bet_id),
        ).fetchone()
        if row is None:
            return None
        old_status = row["status"]
        if old_status != status:
            c.execute(
                "UPDATE tracked_bets SET status = ?, outcome_source = ?, "
                "date_settled = ?, updated_at = ? WHERE email = ? AND id = ?",
                (status, source, settled_at, ts, owner, bet_id),
            )
            c.execute(
                "INSERT INTO tracked_bet_events "
                "(bet_id,email,old_status,new_status,source,created_at) "
                "VALUES (?,?,?,?,?,?)",
                (bet_id, owner, old_status, status, source, ts),
            )
        updated = c.execute(
            "SELECT * FROM tracked_bets WHERE email = ? AND id = ?",
            (owner, bet_id),
        ).fetchone()
    return (updated._d if IS_POSTGRES else dict(updated)) if updated else None


def delete_tracked_bet(*, email: str, bet_id: str) -> bool:
    ensure_schema()
    with get_conn() as c:
        deleted = c.execute(
            "DELETE FROM tracked_bets WHERE email = ? AND id = ?",
            (email.strip().lower(), bet_id),
        ).rowcount
        c.execute(
            "DELETE FROM tracked_bet_events WHERE email = ? AND bet_id = ?",
            (email.strip().lower(), bet_id),
        )
    return bool(deleted)


def tracker_bankroll(email: str) -> float:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT bankroll FROM tracker_profiles WHERE email = ?",
            (email.strip().lower(),),
        ).fetchone()
    return float(row["bankroll"]) if row else 10000.0


def set_tracker_bankroll(email: str, bankroll: float) -> float:
    ensure_schema()
    owner = email.strip().lower()
    value = float(bankroll)
    with get_conn() as c:
        c.execute(
            "INSERT INTO tracker_profiles (email,bankroll,updated_at) VALUES (?,?,?) "
            "ON CONFLICT(email) DO UPDATE SET bankroll = excluded.bankroll, "
            "updated_at = excluded.updated_at",
            (owner, value, now_iso()),
        )
    return value


# ---- Coach conversation history ------------------------------------------
def save_coach_conversation(*, email: str, conversation_id: str, title: str,
                            context_json: str, messages_json: str) -> dict:
    ensure_schema()
    owner = email.strip().lower()
    ts = now_iso()
    with get_conn() as c:
        c.execute(
            "INSERT INTO coach_conversations "
            "(id,email,title,context_json,messages_json,created_at,updated_at) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(email,id) DO UPDATE SET "
            "title = excluded.title, context_json = excluded.context_json, "
            "messages_json = excluded.messages_json, updated_at = excluded.updated_at",
            (conversation_id, owner, title, context_json, messages_json, ts, ts),
        )
        row = c.execute(
            "SELECT * FROM coach_conversations WHERE id = ? AND email = ?",
            (conversation_id, owner),
        ).fetchone()
    if row is None:
        raise InvalidPick("conversation id is unavailable")
    return row._d if IS_POSTGRES else dict(row)


def coach_conversations_for(email: str, limit: int = 50) -> list[dict]:
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id,title,context_json,created_at,updated_at "
            "FROM coach_conversations WHERE email = ? "
            "ORDER BY updated_at DESC LIMIT ?",
            (email.strip().lower(), max(1, min(int(limit), 100))),
        ).fetchall()
    return [(row._d if IS_POSTGRES else dict(row)) for row in rows]


def coach_conversation_for(email: str, conversation_id: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM coach_conversations WHERE email = ? AND id = ?",
            (email.strip().lower(), conversation_id),
        ).fetchone()
    return (row._d if IS_POSTGRES else dict(row)) if row else None


def delete_coach_conversation(*, email: str, conversation_id: str) -> bool:
    ensure_schema()
    with get_conn() as c:
        count = c.execute(
            "DELETE FROM coach_conversations WHERE email = ? AND id = ?",
            (email.strip().lower(), conversation_id),
        ).rowcount
    return bool(count)


def match_scores(
    keys: "list[tuple[str, str, str, str]]",
) -> "dict[tuple[str, str, str, str], tuple[int, int]]":
    """Final scores for many matches in ONE query.

    match_score() opens its own connection per call, which is fine for a single
    lookup and wrong inside a loop: rendering 11 saved slips of 3 legs issued 33
    connections and 33 queries for a page, and every leg that missed the table
    then re-parsed an 840KB results CSV. This resolves the whole page in one
    round trip.

    Over-fetches slightly — it filters on the distinct dates and leagues rather
    than exact tuples, so it stays on the (match_date, ...) index prefix and
    portable across SQLite and Postgres — then matches exactly in memory.

    Returns only the matches it could resolve; callers treat a missing key as
    "no result yet", exactly as they treat None from match_score().
    """
    norm = [(str(d)[:10], lg, h, a) for d, lg, h, a in keys]
    uniq = list(dict.fromkeys(norm))
    if not uniq:
        return {}

    dates = list(dict.fromkeys(k[0] for k in uniq))
    leagues = list(dict.fromkeys(k[1] for k in uniq))
    ph_d = ",".join(["?"] * len(dates))
    ph_l = ",".join(["?"] * len(leagues))

    with get_conn() as c:
        rows = c.execute(
            "SELECT match_date, league, home, away, actual_h, actual_a "
            f"FROM picks_history WHERE match_date IN ({ph_d}) AND league IN ({ph_l}) "
            "AND actual_h IS NOT NULL AND actual_a IS NOT NULL",
            tuple(dates) + tuple(leagues),
        ).fetchall()
    rows = [(r._d if IS_POSTGRES else dict(r)) for r in rows]

    out: dict = {}
    for r in rows:
        k = (str(r["match_date"])[:10], r["league"], r["home"], r["away"])
        if k not in out:
            out[k] = (int(r["actual_h"]), int(r["actual_a"]))

    # Anything the table doesn't know about falls back to the league results
    # Anything not in the ledger is resolved through the shared cached result feed.
    for k in uniq:
        if k not in out:
            hit = score_from_csv(*k)
            if hit is not None:
                out[k] = hit
    return out


def match_score(match_date: str, league: str, home: str, away: str) -> tuple[int, int] | None:
    """Final score for a match, independent of which market was picked.

    Slip legs used to be graded by joining picks_history on pick_label, which
    only works if the exact market in the slip was ALSO published as a daily
    pick. It usually isn't: slips are built from /picks/pool (every viable
    market per match) while picks_history stores the narrower published slate.
    So a slip could hold "Halmstad v Sirius BTTS_Y" while the table held the
    same match under "12" and "O1.5", already graded 0-2 — and the leg stayed
    ungraded forever. 11 saved slips, every leg unresolved, none settled.

    A score is a property of the match, not of the market, so it is looked up
    per match here and each leg's own label is evaluated against it.
    """
    with get_conn() as c:
        row = c.execute(
            "SELECT actual_h, actual_a FROM picks_history "
            "WHERE match_date = ? AND league = ? AND home = ? AND away = ? "
            "AND actual_h IS NOT NULL AND actual_a IS NOT NULL LIMIT 1",
            (str(match_date)[:10], league, home, away),
        ).fetchone()
    d = (row._d if (row is not None and IS_POSTGRES) else (dict(row) if row else None))
    if d and d.get("actual_h") is not None and d.get("actual_a") is not None:
        return int(d["actual_h"]), int(d["actual_a"])
    # Not in picks_history at all. Slips are built from the pool, so a leg can
    # be a match we never published a pick on — Lanus v Instituto had no row of
    # any kind. Fall back to the league results CSV, the same source the daily
    # backfill grades from, so those legs can still settle.
    return score_from_csv(str(match_date)[:10], league, home, away)


def settle_slips() -> dict:
    """Resolve slips whose every leg has a graded result.

    A slip is decided only when the LAST leg settles: any ungraded leg means
    the slip is still open, and one lost leg is enough to lose it. Reporting a
    partially-graded slip would be inventing an outcome.
    """
    import json as _json
    from nigeria.grading import GradeResult, grade_pick
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id, legs FROM accumulator_slips WHERE won IS NULL"
        ).fetchall()
    rows = [(r._d if IS_POSTGRES else dict(r)) for r in rows]
    if not rows:
        return {"settled": 0, "open": 0, "won": 0}

    # Resolve every leg of every open slip in one query rather than one per
    # leg. Parsing the legs twice is far cheaper than the round trips it saves.
    all_keys: list[tuple[str, str, str, str]] = []
    for r in rows:
        try:
            for lg in _json.loads(r["legs"]):
                all_keys.append((str(lg.get("match_date"))[:10], lg.get("league"),
                                 lg.get("home"), lg.get("away")))
        except Exception:
            continue
    scores = match_scores(all_keys)

    settled = won_n = still_open = 0
    for r in rows:
        try:
            legs = _json.loads(r["legs"])
        except Exception:
            continue
        results = []
        for lg in legs:
            score = scores.get((str(lg.get("match_date"))[:10], lg.get("league"),
                                lg.get("home"), lg.get("away")))
            if score is None:
                results.append("unknown")
                continue
            results.append(grade_pick(str(lg.get("pick_label") or ""), score[0], score[1]))

        # A confirmed losing leg settles the slip immediately — an accumulator
        # is dead the moment any leg misses, whatever the others do. The old
        # rule waited for EVERY leg to grade before deciding anything, so a
        # slip already lost on Sunday sat "Open" until its last leg happened to
        # be published and graded, which for pool-built legs might be never.
        if any(x is GradeResult.LOSS for x in results):
            outcome = 0
        elif any(
            x == "unknown" or x is GradeResult.UNDECIDABLE
            for x in results
        ):
            still_open += 1        # still winning so far, but not home yet
            continue
        else:
            decided = [x for x in results if x is GradeResult.WIN]
            # Every leg pushed: nothing was risked, so there is no outcome to
            # report. Leave it open rather than invent a win.
            if not decided:
                still_open += 1
                continue
            outcome = 1
        with get_conn() as c:
            c.execute(
                "UPDATE accumulator_slips SET won = ?, settled_at = ? WHERE id = ?",
                (outcome, now_iso(), r["id"]),
            )
        settled += 1
        won_n += outcome

    return {"settled": settled, "open": still_open, "won": won_n}


def slip_health() -> dict:
    """Slip record, for the Track Record and the ops dashboard."""
    ensure_schema()
    with get_conn() as c:
        def one(sql):
            r = c.execute(sql).fetchone()
            if r is None:
                return 0
            return list((r._d if IS_POSTGRES else dict(r)).values())[0] or 0
        return {
            "total":   one("SELECT COUNT(*) AS n FROM accumulator_slips"),
            "settled": one("SELECT COUNT(*) AS n FROM accumulator_slips WHERE won IS NOT NULL"),
            "won":     one("SELECT COUNT(*) AS n FROM accumulator_slips WHERE won = 1"),
            "open":    one("SELECT COUNT(*) AS n FROM accumulator_slips WHERE won IS NULL"),
        }

# ---- Invites ---------------------------------------------------------------
def create_invite(*, code: str, label: str = "", max_uses: int = 1,
                  granted_tier: str = "gold") -> None:
    ensure_schema()
    with get_conn() as c:
        try:
            c.execute(
                "INSERT INTO invites (code, label, max_uses, granted_tier, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (code.upper(), label, max_uses, granted_tier, now_iso()),
            )
        except _integrity_error():
            pass


def redeem_invite(code: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM invites WHERE code = ? AND used < max_uses",
            (code.upper(),),
        ).fetchone()
        if not row:
            return None
        c.execute("UPDATE invites SET used = used + 1 WHERE code = ?", (code.upper(),))
        return (row._d if IS_POSTGRES else dict(row))


def all_invites() -> list[dict]:
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT * FROM invites ORDER BY created_at DESC"
        ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


# ---- Feedback & Analytics --------------------------------------------------
def save_feedback(*, email: str, page: str, rating: int | None = None,
                  comment: str = "") -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "INSERT INTO feedback (user_email, page, rating, comment, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (email or "", page, rating, comment, now_iso()),
        )


def all_feedback(page: str | None = None) -> list[dict]:
    ensure_schema()
    with get_conn() as c:
        if page:
            rows = c.execute(
                "SELECT * FROM feedback WHERE page = ? ORDER BY created_at DESC",
                (page,),
            ).fetchall()
        else:
            rows = c.execute(
                "SELECT * FROM feedback ORDER BY created_at DESC"
            ).fetchall()
        return [(r._d if IS_POSTGRES else dict(r)) for r in rows]


def log_event(*, email: str, event_type: str, event_data: str = "") -> None:
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "INSERT INTO analytics_events (user_email, event_type, event_data, created_at) "
            "VALUES (?, ?, ?, ?)",
            (email or "", event_type, event_data, now_iso()),
        )


def count_events_today(*, email: str, event_type: str) -> int:
    """Count how many events of a given type this email has fired today (UTC).
    Used for tier-based rate limiting on /predict for free users."""
    ensure_schema()
    email_norm = email.strip().lower()
    if not email_norm:
        return 0
    if IS_POSTGRES:
        clause = "created_at::date = CURRENT_DATE"
    else:
        clause = "date(created_at) = date('now')"
    with get_conn() as c:
        row = c.execute(
            f"SELECT COUNT(*) as n FROM analytics_events "
            f"WHERE user_email = ? AND event_type = ? AND {clause}",
            (email_norm, event_type),
        ).fetchone()
    return int(row["n"]) if row else 0


def claim_event_quota(*, identity: str, event_type: str, daily_limit: int,
                      event_data: str = "") -> dict:
    """Atomically reserve one daily event allowance and record its event.

    The quota decision and analytics insert share one transaction. The day
    row is locked before the limit check, so concurrent final-slot requests
    cannot both proceed to a paid provider call.
    """
    ensure_schema()
    who = identity.strip().lower()
    kind = event_type.strip()
    day = datetime.now(timezone.utc).date().isoformat()
    ts = now_iso()
    limit = max(0, int(daily_limit))
    if not who or not kind:
        return {"ok": False, "used": 0, "limit": limit, "usage_date": day}

    with get_conn() as c:
        if not IS_POSTGRES:
            c.execute("BEGIN IMMEDIATE")
        c.execute(
            "INSERT INTO event_quota_days "
            "(identity,event_type,usage_date,used,updated_at) "
            "VALUES (?,?,?,0,?) "
            "ON CONFLICT(identity,event_type,usage_date) DO NOTHING",
            (who, kind, day, ts),
        )
        lock = " FOR UPDATE" if IS_POSTGRES else ""
        row = c.execute(
            "SELECT used FROM event_quota_days "
            "WHERE identity=? AND event_type=? AND usage_date=?" + lock,
            (who, kind, day),
        ).fetchone()
        used = int(row["used"]) if row else 0

        # Seed the new counter from today's existing event ledger so a deploy
        # cannot hand back allowance already consumed earlier the same day.
        clause = "created_at::date = CURRENT_DATE" if IS_POSTGRES else "date(created_at) = date('now')"
        historical = c.execute(
            "SELECT COUNT(*) AS n FROM analytics_events "
            f"WHERE user_email=? AND event_type=? AND {clause}",
            (who, kind),
        ).fetchone()
        used = max(used, int(historical["n"]) if historical else 0)
        if used >= limit:
            c.execute(
                "UPDATE event_quota_days SET used=?,updated_at=? "
                "WHERE identity=? AND event_type=? AND usage_date=?",
                (used, ts, who, kind, day),
            )
            return {"ok": False, "used": used, "limit": limit, "usage_date": day}

        used += 1
        c.execute(
            "UPDATE event_quota_days SET used=?,updated_at=? "
            "WHERE identity=? AND event_type=? AND usage_date=?",
            (used, ts, who, kind, day),
        )
        c.execute(
            "INSERT INTO analytics_events "
            "(user_email,event_type,event_data,created_at) VALUES (?,?,?,?)",
            (who, kind, event_data, ts),
        )
    return {"ok": True, "used": used, "limit": limit, "usage_date": day}


def prediction_usage_status(*, identity: str, fixture_key: str,
                            scope_key: str | None = None) -> dict:
    """Return today's unique-fixture usage without changing it.

    ``scope_key`` is used by plans whose allowance resets independently for
    each league. Leaving it unset preserves the original global daily counter
    used by anonymous and Free accounts.
    """
    ensure_schema()
    who = identity.strip().lower()
    day = datetime.now(timezone.utc).date().isoformat()
    scope = (scope_key or "").strip().upper()
    if not who:
        return {"used": 0, "already_counted": False, "usage_date": day}
    with get_conn() as c:
        if scope:
            row = c.execute(
                "SELECT used FROM prediction_usage_scope_days "
                "WHERE identity = ? AND usage_date = ? AND scope_key = ?",
                (who, day, scope),
            ).fetchone()
            prior = c.execute(
                "SELECT 1 FROM prediction_usage_scope_fixtures "
                "WHERE identity = ? AND usage_date = ? AND scope_key = ? "
                "AND fixture_key = ?", (who, day, scope, fixture_key),
            ).fetchone()
        else:
            row = c.execute(
                "SELECT used FROM prediction_usage_days "
                "WHERE identity = ? AND usage_date = ?", (who, day),
            ).fetchone()
            prior = c.execute(
                "SELECT 1 FROM prediction_usage_fixtures "
                "WHERE identity = ? AND usage_date = ? AND fixture_key = ?",
                (who, day, fixture_key),
            ).fetchone()
    return {
        "used": int(row["used"]) if row else 0,
        "already_counted": bool(prior),
        "usage_date": day,
        "scope_key": scope or None,
    }


def claim_prediction_usage(*, identity: str, fixture_key: str, daily_limit: int,
                           scope_key: str | None = None) -> dict:
    """Atomically claim one unique fixture from today's predictor allowance.

    Reopening a fixture is idempotent. The day row is locked before checking
    the limit, preventing two simultaneous first-time fixtures from both
    taking the final slot.
    """
    ensure_schema()
    who = identity.strip().lower()
    day = datetime.now(timezone.utc).date().isoformat()
    ts = now_iso()
    scope = (scope_key or "").strip().upper()
    with get_conn() as c:
        if not IS_POSTGRES:
            c.execute("BEGIN IMMEDIATE")
        if scope:
            c.execute(
                "INSERT INTO prediction_usage_scope_days "
                "(identity,usage_date,scope_key,used,updated_at) "
                "VALUES (?,?,?,0,?) "
                "ON CONFLICT(identity,usage_date,scope_key) DO NOTHING",
                (who, day, scope, ts),
            )
            lock = " FOR UPDATE" if IS_POSTGRES else ""
            row = c.execute(
                "SELECT used FROM prediction_usage_scope_days "
                "WHERE identity = ? AND usage_date = ? AND scope_key = ?" + lock,
                (who, day, scope),
            ).fetchone()
            used = int(row["used"]) if row else 0
            prior = c.execute(
                "SELECT 1 FROM prediction_usage_scope_fixtures "
                "WHERE identity = ? AND usage_date = ? AND scope_key = ? "
                "AND fixture_key = ?", (who, day, scope, fixture_key),
            ).fetchone()
            if prior:
                return {"ok": True, "used": used, "already_counted": True,
                        "usage_date": day, "scope_key": scope}
            if used >= daily_limit:
                return {"ok": False, "used": used, "already_counted": False,
                        "usage_date": day, "scope_key": scope}
            c.execute(
                "INSERT INTO prediction_usage_scope_fixtures "
                "(identity,usage_date,scope_key,fixture_key,created_at) "
                "VALUES (?,?,?,?,?)", (who, day, scope, fixture_key, ts),
            )
            used += 1
            c.execute(
                "UPDATE prediction_usage_scope_days SET used = ?, updated_at = ? "
                "WHERE identity = ? AND usage_date = ? AND scope_key = ?",
                (used, ts, who, day, scope),
            )
            return {"ok": True, "used": used, "already_counted": False,
                    "usage_date": day, "scope_key": scope}
        c.execute(
            "INSERT INTO prediction_usage_days (identity,usage_date,used,updated_at) "
            "VALUES (?,?,0,?) ON CONFLICT(identity,usage_date) DO NOTHING",
            (who, day, ts),
        )
        lock = " FOR UPDATE" if IS_POSTGRES else ""
        row = c.execute(
            "SELECT used FROM prediction_usage_days "
            "WHERE identity = ? AND usage_date = ?" + lock, (who, day),
        ).fetchone()
        used = int(row["used"]) if row else 0
        prior = c.execute(
            "SELECT 1 FROM prediction_usage_fixtures "
            "WHERE identity = ? AND usage_date = ? AND fixture_key = ?",
            (who, day, fixture_key),
        ).fetchone()
        if prior:
            return {"ok": True, "used": used, "already_counted": True, "usage_date": day}
        if used >= daily_limit:
            return {"ok": False, "used": used, "already_counted": False, "usage_date": day}
        c.execute(
            "INSERT INTO prediction_usage_fixtures "
            "(identity,usage_date,fixture_key,created_at) VALUES (?,?,?,?)",
            (who, day, fixture_key, ts),
        )
        used += 1
        c.execute(
            "UPDATE prediction_usage_days SET used = ?, updated_at = ? "
            "WHERE identity = ? AND usage_date = ?", (used, ts, who, day),
        )
    return {"ok": True, "used": used, "already_counted": False,
            "usage_date": day, "scope_key": None}


def claim_first_look(*, identity: str, fixture_key: str) -> bool:
    """Whether this identity sees every market on this fixture as its first look.

    The first match a new visitor opens (one with markets to show) is theirs
    to see in full, so they know what a paid plan holds before paying. The
    claim is written once per identity and never moves: reopening that match
    shows it in full again, and no other match ever does. An identity that
    had already checked a different match before its first claim was not a
    first visit, and is recorded with an empty fixture so the question is
    answered once.
    """
    ensure_schema()
    who = identity.strip().lower()
    if not who or not fixture_key:
        return False
    ts = now_iso()
    with get_conn() as c:
        row = c.execute(
            "SELECT fixture_key FROM first_look_matches WHERE identity = ?", (who,),
        ).fetchone()
        if row is None:
            earlier = c.execute(
                "SELECT 1 FROM prediction_usage_fixtures "
                "WHERE identity = ? AND fixture_key <> ? LIMIT 1", (who, fixture_key),
            ).fetchone() or c.execute(
                "SELECT 1 FROM prediction_usage_scope_fixtures "
                "WHERE identity = ? AND fixture_key <> ? LIMIT 1", (who, fixture_key),
            ).fetchone()
            # Two first requests at once: ON CONFLICT keeps whichever landed
            # first, and both read that row back below.
            c.execute(
                "INSERT INTO first_look_matches (identity, fixture_key, created_at) "
                "VALUES (?,?,?) ON CONFLICT(identity) DO NOTHING",
                (who, "" if earlier else fixture_key, ts),
            )
            row = c.execute(
                "SELECT fixture_key FROM first_look_matches WHERE identity = ?", (who,),
            ).fetchone()
    return bool(row) and str(row["fixture_key"]) == fixture_key


def event_counts(days: int = 14) -> dict[str, int]:
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            f"SELECT event_type, COUNT(*) n FROM analytics_events "
            f"WHERE {_since_days_sql(days)} "
            f"GROUP BY event_type ORDER BY n DESC"
        ).fetchall()
        return {r["event_type"]: r["n"] for r in rows}


def hit_rate(league: str | None = None,
             min_confidence: float | None = None) -> tuple[int, int, float]:
    """Return (correct, total_scored, rate)."""
    ensure_schema()
    where = ["correct IS NOT NULL"]
    args: list = []
    if league:
        where.append("league = ?")
        args.append(league)
    if min_confidence is not None:
        where.append("pick_prob >= ?")
        args.append(min_confidence)
    where_clause = " AND ".join(where)

    with get_conn() as c:
        row = c.execute(
            f"SELECT COALESCE(SUM(correct),0) as ok, COUNT(*) as n "
            f"FROM picks_history WHERE {where_clause}", tuple(args),
        ).fetchone()
    ok, n = int(row["ok"]), int(row["n"])
    rate = ok / n if n else 0.0
    return ok, n, rate


# ---- CSV migration helper --------------------------------------------------
# ---- Crypto payments (CryptAPI USDT tier) ---------------------------------
def create_crypto_payment(*, payment_id: str, email: str, tier: str,
                          deposit_address: str, expected_amount: float,
                          nonce: str, coin: str = "trc20/usdt") -> None:
    ensure_schema()
    ts = now_iso()
    with get_conn() as c:
        c.execute(
            "INSERT INTO crypto_payments "
            "(id, email, tier, coin, deposit_address, expected_amount, nonce, "
            " status, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
            (payment_id, email.strip().lower(), tier, coin, deposit_address,
             float(expected_amount), nonce, ts, ts),
        )


def get_crypto_payment(payment_id: str) -> dict | None:
    ensure_schema()
    with get_conn() as c:
        row = c.execute(
            "SELECT id, email, tier, coin, deposit_address, expected_amount, "
            "       nonce, status, value_received, txid, confirmations, "
            "       entitlement_expires_at, created_at, updated_at "
            "FROM crypto_payments WHERE id = ?",
            (payment_id,),
        ).fetchone()
    if not row:
        return None
    return {k: row[k] for k in ("id", "email", "tier", "coin", "deposit_address",
                                "expected_amount", "nonce", "status",
                                "value_received", "txid", "confirmations",
                                "entitlement_expires_at", "created_at", "updated_at")}


def update_crypto_payment(*, payment_id: str, status: str | None = None,
                          value_received: float | None = None,
                          txid: str | None = None,
                          confirmations: int | None = None) -> None:
    """Idempotent partial-update — only fills columns whose args are non-None."""
    ensure_schema()
    fields: list[str] = []
    values: list = []
    if status is not None:
        fields.append("status = ?"); values.append(status)
    if value_received is not None:
        fields.append("value_received = ?"); values.append(float(value_received))
    if txid is not None:
        fields.append("txid = ?"); values.append(txid)
    if confirmations is not None:
        fields.append("confirmations = ?"); values.append(int(confirmations))
    if not fields:
        return
    fields.append("updated_at = ?"); values.append(now_iso())
    values.append(payment_id)
    with get_conn() as c:
        c.execute(f"UPDATE crypto_payments SET {', '.join(fields)} WHERE id = ?", values)


def fulfill_crypto_payment(*, payment_id: str, value_received: float,
                           txid: str | None, confirmations: int) -> dict:
    """Record a CryptAPI callback and grant at most one entitlement.

    The database transaction closes the read-then-write race that let two
    simultaneous confirmed callbacks both see `pending` and both extend the
    account. A blockchain transaction id can also settle only one checkout.
    """
    ensure_schema()
    tx = (txid or "").strip()
    received = float(value_received)
    confs = max(0, int(confirmations))
    ts = now_iso()
    with get_conn() as c:
        row = c.execute(
            "SELECT * FROM crypto_payments WHERE id = ?", (payment_id,)
        ).fetchone()
        if not row:
            raise ValueError("unknown crypto payment")
        payment = row._d if IS_POSTGRES else dict(row)

        c.execute(
            "UPDATE crypto_payments SET "
            "value_received = CASE WHEN COALESCE(value_received, 0) > ? "
            "THEN value_received ELSE ? END, "
            "confirmations = CASE WHEN COALESCE(confirmations, 0) > ? "
            "THEN confirmations ELSE ? END, "
            "txid = COALESCE(txid, ?), updated_at = ? WHERE id = ?",
            (received, received, confs, confs, tx or None, ts, payment_id),
        )

        if payment.get("status") == "paid":
            return {
                "applied": False,
                "status": "paid",
                "tier": payment["tier"],
                "expires_at": payment.get("entitlement_expires_at"),
            }
        if received < float(payment["expected_amount"]) or confs < 1 or not tx:
            return {"applied": False, "status": "pending", "tier": payment["tier"]}

        provider_reference = f"crypto:{tx}"
        existing = c.execute(
            "SELECT intent_reference, entitlement_expires_at FROM payment_transactions "
            "WHERE provider_reference = ?",
            (provider_reference,),
        ).fetchone()
        if existing:
            prior = existing._d if IS_POSTGRES else dict(existing)
            if prior["intent_reference"] != payment_id:
                raise ValueError("crypto transaction already settled another checkout")
            return {
                "applied": False,
                "status": "paid",
                "tier": payment["tier"],
                "expires_at": prior["entitlement_expires_at"],
            }

        account_row = c.execute(
            "SELECT tier, tier_expires_at, paystack_subscription_code, "
            "paystack_subscription_status FROM users WHERE email = ?",
            (payment["email"],),
        ).fetchone()
        account = (account_row._d if IS_POSTGRES else dict(account_row)) if account_row else {}
        _, expires_at = _payment_expiry(
            ts, 32, extend_from=_running_same_tier(account, payment["tier"]),
        )
        amount_minor = int(round(received * 1_000_000))
        currency = f"USDT:{payment['coin']}".upper()
        c.execute(
            "INSERT INTO payment_transactions "
            "(provider_reference,intent_reference,email,tier,amount_minor,currency,status,"
            "paid_at,entitlement_expires_at,fulfilled_at,created_at) "
            "VALUES (?,?,?,?,?,?, 'success',?,?,?,?)",
            (provider_reference, payment_id, payment["email"], payment["tier"],
             amount_minor, currency, ts, expires_at, ts, ts),
        )
        c.execute(
            "UPDATE users SET tier = ?, tier_expires_at = ?, "
            "paystack_last_reference = ? WHERE email = ?",
            (payment["tier"], expires_at, provider_reference, payment["email"]),
        )

        # Crypto subscribers consume the same finite founding pool. If a spot
        # remains when the payment settles, bind the Naira continuity price to
        # this tier so changing payment rail later cannot change the promise.
        count_row = c.execute(
            "SELECT COUNT(*) AS n FROM users WHERE locked_price_naira IS NOT NULL"
        ).fetchone()
        count = int(count_row["n"] if hasattr(count_row, "keys") else count_row[0])
        from nigeria.pricing import FOUNDING_CAP, plan_def
        plan = plan_def(payment["tier"])
        founding = count < FOUNDING_CAP
        locked = plan["founding_price"] if founding else plan["list_price"]
        c.execute(
            "UPDATE users SET locked_price_naira = ?, founding_member = ? "
            "WHERE email = ? AND locked_price_naira IS NULL",
            (locked, 1 if founding else 0, payment["email"]),
        )
        if founding:
            c.execute(
                "INSERT INTO founding_price_locks "
                "(email,tier,price_naira,active,created_at,updated_at) "
                "VALUES (?,?,?,1,?,?) ON CONFLICT(email,tier) DO NOTHING",
                (payment["email"], payment["tier"], locked, ts, ts),
            )
        c.execute(
            "UPDATE crypto_payments SET status = 'paid', value_received = ?, "
            "txid = ?, confirmations = ?, entitlement_expires_at = ?, updated_at = ? "
            "WHERE id = ?",
            (received, tx, confs, expires_at, ts, payment_id),
        )
        _record_partner_conversion(
            c,
            provider_reference=provider_reference,
            email=payment["email"],
            tier=payment["tier"],
            provider="cryptapi",
        )
    return {
        "applied": True,
        "status": "paid",
        "tier": payment["tier"],
        "expires_at": expires_at,
    }


def migrate_csv_signups() -> int:
    """Import legacy nigeria/signups.csv into users table. Idempotent."""
    import csv
    ensure_schema()
    csv_path = ROOT / "signups.csv"
    if not csv_path.exists():
        return 0

    added = 0
    with csv_path.open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            _, is_new = create_user(
                name=row.get("name", ""),
                email=row.get("email", ""),
                whatsapp=row.get("whatsapp", ""),
                country=row.get("country", "NG"),
                state=row.get("state", ""),
                favourite_team=row.get("favourite_team", ""),
                tier_interest=row.get("tier_interest", ""),
                signup_source=row.get("referral_source", ""),
            )
            if is_new:
                added += 1
    return added


if __name__ == "__main__":
    ensure_schema()
    n_users = count_users()
    from_csv = migrate_csv_signups()
    backend = "Postgres" if IS_POSTGRES else f"SQLite ({DB_PATH})"
    print(f"✓ Schema ensured on {backend}")
    print(f"  Users total: {n_users}  (of which {from_csv} freshly imported from CSV)")


def _deletion_tombstone(addr: str) -> str:
    """The stand-in written over a deleted reader's email.

    It was "deleted:" + the first 16 hex of an UNSALTED SHA-256 of the
    address, so anyone who already knew an email could recompute it and find
    that person's leftover analytics and payment rows: pseudonymous, which the
    NDPA, GDPR and POPIA still treat as personal data
    (docs/security/03-data-rules.md, gap 2; 24 Nov 2026).

    Now an HMAC keyed with a server secret. The owner, who holds the key, can
    still reconcile a named receipt in an audit; nobody outside can. With no
    secret configured (local runs, tests) it is random, which is unlinkable
    outright. One deletion computes it once, so its rows still agree.
    """
    key = (os.getenv("ACCOUNT_TOMBSTONE_SECRET") or os.getenv("ADMIN_TOKEN") or "").strip()
    if not key:
        return "deleted:" + secrets.token_hex(16)
    return "deleted:" + hmac.new(key.encode(), addr.encode(), hashlib.sha256).hexdigest()[:32]


def delete_user_account(email: str) -> dict:
    """Erase a user, keeping only what the law requires.

    Two published promises have to hold at once. The privacy policy grants
    deletion rights, and it also states that de-identified paid subscriber
    records follow a seven-year accounting retention schedule. Hard-deleting a paying
    customer would break the second; keeping their row would break the first.

    So: personal data goes, financial records stay but stop being personal.
    Every identifier is replaced with one tombstone (_deletion_tombstone: a
    keyed hash only the server can compute), so the rows left behind still
    count one person as one person and the owner can reconcile a receipt in
    an audit, while nobody outside can link them back to an address.

    Returns a per-table summary so the caller can tell the user precisely what
    happened rather than "done".
    """
    addr = (email or "").strip().lower()
    if not addr:
        raise ValueError("email required")
    ensure_schema()
    tomb = _deletion_tombstone(addr)

    out: dict[str, str | int] = {"tombstone": tomb}
    with get_conn() as c:
        row = c.execute("SELECT paystack_customer_code, tier FROM users WHERE email = ?",
                        (addr,)).fetchone()
        if row is None:
            return {"deleted": False, "reason": "no such account"}
        r = row._d if IS_POSTGRES else dict(row)

        paid_history = bool(r.get("paystack_customer_code")) or bool(
            c.execute("SELECT 1 FROM crypto_payments WHERE email = ? LIMIT 1", (addr,)).fetchone()
        ) or bool(
            c.execute(
                "SELECT 1 FROM payment_transactions WHERE email = ? LIMIT 1", (addr,)
            ).fetchone()
        )

        # User-generated content nobody has a reason to keep.
        c.execute("DELETE FROM saved_picks WHERE email = ?", (addr,))
        c.execute("DELETE FROM accumulator_slips WHERE email = ?", (addr,))
        c.execute("DELETE FROM tracked_bet_events WHERE email = ?", (addr,))
        c.execute("DELETE FROM tracked_bets WHERE email = ?", (addr,))
        c.execute("DELETE FROM tracker_profiles WHERE email = ?", (addr,))
        c.execute("DELETE FROM coach_conversations WHERE email = ?", (addr,))
        c.execute("DELETE FROM payment_checkout_reservations WHERE email = ?", (addr,))
        c.execute("DELETE FROM prediction_usage_fixtures WHERE identity = ?", (addr,))
        c.execute("DELETE FROM prediction_usage_days WHERE identity = ?", (addr,))
        c.execute("DELETE FROM prediction_usage_scope_fixtures WHERE identity = ?", (addr,))
        c.execute("DELETE FROM prediction_usage_scope_days WHERE identity = ?", (addr,))
        c.execute("DELETE FROM first_look_matches WHERE identity = ?", (addr,))
        c.execute("DELETE FROM event_quota_days WHERE identity = ?", (addr,))
        c.execute("DELETE FROM notification_deliveries WHERE user_email = ?", (addr,))
        c.execute("DELETE FROM match_followups WHERE email = ?", (addr,))
        out["saved_picks"] = "deleted"
        out["accumulator_slips"] = "deleted"
        out["tracker_data"] = "deleted"
        out["coach_conversations"] = "deleted"
        out["prediction_usage"] = "deleted"
        out["notification_deliveries"] = "deleted"

        # Kept as rows, stripped of identity: removing them would silently
        # rewrite the conversion funnel and the feedback record.
        c.execute("UPDATE analytics_events SET user_email = ? WHERE user_email = ?", (tomb, addr))
        c.execute("UPDATE feedback SET user_email = ? WHERE user_email = ?", (tomb, addr))
        c.execute("UPDATE referrals SET referred_email = ? WHERE referred_email = ?", (tomb, addr))
        c.execute("UPDATE payment_events SET user_email = ? WHERE user_email = ?", (tomb, addr))
        attribution = c.execute(
            "SELECT partner_code,campaign_code,captured_at "
            "FROM partner_attributions WHERE user_email = ?",
            (addr,),
        ).fetchone()
        c.execute("DELETE FROM partner_attributions WHERE user_email = ?", (addr,))
        if attribution:
            item = attribution._d if IS_POSTGRES else dict(attribution)
            c.execute(
                "INSERT INTO partner_attributions "
                "(user_email,partner_code,campaign_code,captured_at) "
                "VALUES (?,?,?,?) ON CONFLICT(user_email) DO NOTHING",
                (tomb, item["partner_code"], item["campaign_code"], item["captured_at"]),
            )
        c.execute("UPDATE partner_conversions SET user_email = ? WHERE user_email = ?", (tomb, addr))
        out["analytics_events"] = out["feedback"] = out["referrals"] = "anonymised"
        out["partner_attribution"] = "anonymised"

        if paid_history:
            # Financial record: retained under the accounting schedule, no longer personal.
            c.execute("UPDATE crypto_payments SET email = ? WHERE email = ?", (tomb, addr))
            c.execute("UPDATE payment_transactions SET email = ? WHERE email = ?", (tomb, addr))
            c.execute(
                "UPDATE payment_intents SET email = ? WHERE email = ? AND status = 'fulfilled'",
                (tomb, addr),
            )
            c.execute(
                "DELETE FROM payment_intents WHERE email = ? AND status != 'fulfilled'",
                (addr,),
            )
            c.execute(
                "UPDATE founding_price_locks SET email = ?, active = 0, updated_at = ? "
                "WHERE email = ?",
                (tomb, now_iso(), addr),
            )
            c.execute(
                "UPDATE users SET email = ?, name = '', whatsapp = '', state = '', "
                "favourite_team = '', favourite_leagues = '[]', favourite_teams = '[]', "
                "preferred_markets = '[]', risk_tolerance = 'balanced', "
                "preferences_updated_at = NULL, "
                "weekly_recap_enabled = 0, match_ready_enabled = 0, "
                "picks_alert_enabled = 0, weekly_review_enabled = 0, result_emails_enabled = 0, "
                "notification_preferences_updated_at = NULL, "
                "last_active_at = NULL, last_retention_email_at = NULL, "
                # referral_code is NOT NULL and unique, so it cannot simply be
                # cleared. Derived from the same one-way hash: still unique,
                # no longer traceable to a person, and any invite already
                # shared stops resolving to a live account.
                "referral_code = ?, active = 0, "
                "paystack_subscription_code = NULL WHERE email = ?",
                (tomb, "X" + tomb[-7:].upper(), addr),
            )
            out["users"] = "anonymised (accounting retention schedule)"
            out["crypto_payments"] = "anonymised"
        else:
            c.execute("DELETE FROM payment_intents WHERE email = ?", (addr,))
            c.execute("DELETE FROM founding_price_locks WHERE email = ?", (addr,))
            c.execute("DELETE FROM users WHERE email = ?", (addr,))
            out["users"] = "deleted"

    out["deleted"] = True
    return out


# ---------------------------------------------------------------------------
# Admin audit log
# ---------------------------------------------------------------------------
def record_admin_action(*, method: str, path: str, status: int | None,
                        target_email: str | None = None, detail: str | None = None,
                        client_hash: str | None = None, user_agent: str | None = None) -> None:
    """One row per request to an /admin/ route, refused ones included.

    Every admin action runs on one shared ADMIN_TOKEN, and nothing recorded
    which plan change, trial or campaign happened when, or that someone was
    guessing the token (docs/security/05-launch-checklist.md A-7, 24 Nov 2026).
    The caller is never a person's name: a salted hash of the network address
    and the user agent are what distinguish the owner's tools from cron.
    """
    ensure_schema()
    with get_conn() as c:
        c.execute(
            "INSERT INTO admin_audit_log "
            "(at, method, path, status, target_email, detail, client_hash, user_agent) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (now_iso(), method[:10], path[:200], status,
             (target_email or None) and str(target_email)[:254],
             (detail or None) and str(detail)[:2000],
             (client_hash or None) and str(client_hash)[:64],
             (user_agent or None) and str(user_agent)[:200]),
        )


def admin_actions(limit: int = 100) -> list[dict]:
    """Newest first."""
    ensure_schema()
    with get_conn() as c:
        rows = c.execute(
            "SELECT id, at, method, path, status, target_email, detail, client_hash, user_agent "
            "FROM admin_audit_log ORDER BY id DESC LIMIT ?",
            (max(1, min(int(limit), 1000)),),
        ).fetchall()
    return [r._d if IS_POSTGRES else dict(r) for r in rows]


def set_offers_opt_out(user_id: int, now: str | None = None) -> str | None:
    """Stop plan-offer emails for one account. Returns its email, or None
    when there is no such account. Idempotent."""
    from datetime import datetime, timezone
    ensure_schema()
    stamp = now or datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_conn() as c:
        row = c.execute("SELECT email FROM users WHERE id = ?", (int(user_id),)).fetchone()
        if not row:
            return None
        data = row._d if IS_POSTGRES and hasattr(row, "_d") else dict(row)
        c.execute(
            "UPDATE users SET offers_opt_out = 1, "
            "offers_opt_out_at = COALESCE(offers_opt_out_at, ?) WHERE id = ?",
            (stamp, int(user_id)),
        )
    return str(data["email"])
