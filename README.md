# BankerAI

BankerAI is an informational football-prediction platform. It publishes model
probabilities and picks, lets a user explore fixtures and build an accumulator,
and keeps a public record of picks that were published before kickoff and later
settled. It is not a bookmaker and does not accept wagers or hold betting funds.

The supported application is the multi-league stack in `api/`, `club/`, `web/`,
`mobile/`, and `nigeria/`. The root `app.py`, `api.py`, `src/`, `data/`, and
`models/` preserve the original EPL research demo; they are not the production
application.

## Architecture

```text
football-data / The Odds API / international_results / FPL -> club ingest, features, models and Elo
                                      |
                                      v
                            FastAPI (`api.main:app`)
                              /                 \
                     Next.js web             Expo mobile
```

Postgres is used in deployed environments. Local development and tests use
SQLite. Supabase proves user identity; FastAPI owns tiers, quotas, payments,
subscription state, and private account data.

Public performance pages use only settled rows from the published-picks ledger
(`correct IS NOT NULL`). Backtests are model-development evidence and are not
merged into public results. ROI and profit are not published because complete,
historical bookmaker-price coverage is not available.

## Local setup

Prerequisites: Python 3.11+, Node 20+, and npm.

```bash
git clone https://github.com/manny2341/football-match-predictor.git
cd football-match-predictor

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

# API: http://localhost:8080 (OpenAPI: /docs)
uvicorn api.main:app --reload --host 0.0.0.0 --port 8080
```

In a second terminal:

```bash
cd web
npm install
cp .env.example .env.local
npm run dev
# http://localhost:3000
```

For Expo:

```bash
cd mobile
npm install
cp .env.example .env
npm start
```

On a physical phone, `localhost` is the phone itself. Set
`EXPO_PUBLIC_API_URL` to an HTTPS deployment or to the development computer's
LAN address.

## API example

`/predict` accepts canonical league and team names. Anonymous calls receive a
small server-counted trial allowance; signed-in allowances are tied to verified
Supabase identity.

```bash
curl -X POST http://localhost:8080/predict \
  -H 'Content-Type: application/json' \
  -d '{"league":"E0","home":"Arsenal","away":"Tottenham"}'
```

Browse the current schema and response contracts at
`http://localhost:8080/docs`; do not rely on legacy examples from the EPL demo.

## Verification

```bash
# Backend
python3 -m pytest -q

# Web
cd web
npx tsc --noEmit
npm run build
npm audit

# Mobile
cd ../mobile
npx tsc --noEmit
npm audit
```

The page-specific Playwright stress scripts are in `web/scripts/audit-*.mjs`.
They expect a running web app and, for some failure-state tests, the local mock
API in `web/scripts/mock-updates-api.mjs`.

## Configuration

- Root [`.env.example`](.env.example) documents FastAPI, database, identity,
  payment, crypto, and email settings.
- [`web/.env.example`](web/.env.example) documents browser-safe and server-only
  Next.js settings.
- [`mobile/.env.example`](mobile/.env.example) documents the Expo API URL.

Never commit real credentials. `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` values are
embedded into client bundles and therefore cannot contain secrets.

## Important operating rules

- Payment and entitlement decisions are made on the server from verified
  provider data; client-supplied prices and tiers are not trusted.
- Published-pick and payment ledgers are append-only audit evidence. Correct
  records; do not delete history to improve metrics.
- Fixture, injury, and payment-provider outages are shown as unavailable or
  stale, never replaced with invented live data.
- Changes to prices, tier allowances, or plan mappings require explicit product
  approval and a full payment-path verification.

## License

MIT
