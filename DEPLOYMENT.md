# BankerAI deployment runbook

This runbook covers the supported stack: FastAPI on Railway (or an equivalent
container host), Next.js on Vercel, Expo/EAS for mobile, Postgres for durable
state, and Supabase for identity.

Do not deploy from an unreviewed dirty tree. Record the commit SHA, environment,
operator, migration/schema action, and rollback target for every production
release.

## 0. GitHub CI gate

`.github/workflows/ci.yml` runs on every pull request, every push to `main`, and
manual dispatch. It is validation-only and has read-only repository permission;
it does not receive production secrets or deploy either application.

Configure the GitHub `main` branch to require these checks before merge:

- `Backend tests`
- `Web type-check and build`
- `Mobile type-check`

Block direct and force pushes to `main`. Railway may continue deploying the
tested merge commit from `main`; Vercel remains a deliberate manual production
step until a separate, environment-protected deployment workflow is approved.

## 1. Pre-deploy gates

```bash
python3 -m pytest -q

cd web
npm ci
npx tsc --noEmit
npm run build
npm audit

cd ../mobile
npm ci
npx tsc --noEmit
npm audit
```

Also run the relevant `web/scripts/audit-*.mjs` flows against the candidate
build. A production deployment is not evidence that payment callbacks, email,
scheduled jobs, or account deletion work; verify each configured integration in
its own sandbox or approved test account.

## 2. FastAPI and Postgres

Deploy the repository root using `railway.json` and `Procfile`. The process must
bind to the platform-provided `PORT`. Start with the values documented in the
root [`.env.example`](.env.example), then supply real secrets through the host's
secret manager.

Required for the core deployed service:

- `DATABASE_URL`
- `ALLOWED_ORIGINS`
- `ADMIN_TOKEN`
- `GUIDE_IP_SALT`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`

Required only when the corresponding integration is enabled:

- Paystack: `PAYSTACK_SECRET_KEY` and all active plan IDs
- CryptAPI: enabled coin(s), a chain-matched wallet, and callback base
- Brevo: API key, verified sender, support address, and owner-alert address

The app currently performs idempotent schema checks at startup rather than using
a versioned migration system. Back up Postgres before a schema-affecting release
and verify the schema on a staging database first.

A deploy takes visitors only once it has loaded its data. Railway's healthcheck
is `/ready`, which answers 503 until then (`api/readiness.py`), and the previous
deploy keeps serving meanwhile. Expect several minutes, 10 at most, between the
build finishing and the switch: "deploying" for that long is normal, not stuck.
If no other server is answering, as after a crash, it opens within a minute.

Two versions therefore run side by side on one database for those minutes. A
schema change must keep the previous version working: add first, remove in a
later release.

After deploy, check `/` and `/docs`, then test one read-only endpoint. Do not use
production customer identities or real payments as casual smoke-test data.

## 3. Next.js on Vercel

Set the project root to `web/` and use `npm run build`. Configure the variables
listed in [`web/.env.example`](web/.env.example). In particular:

- `NEXT_PUBLIC_API_URL` must be the HTTPS FastAPI origin.
- `NEXT_PUBLIC_SITE_URL` must be the canonical public web origin.
- Supabase URL and anon key must belong to the intended environment.
- `CRON_SECRET`, `ADMIN_TOKEN`, and `BANKERAI_SHARE_SECRET` are server-only and
  must be long, independent values.
- The Guide needs `GUIDE_IP_SALT`; Coach/Guide/transcription need their
  documented provider credentials.

Register the Vercel cron routes from `web/vercel.json`. Confirm that cron
requests authenticate and that the API rejects missing or incorrect tokens.

## 4. Payment callbacks

Configure provider callbacks to the deployed API. Before enabling checkout:

1. Confirm every plan ID maps to the intended tier and server-owned amount.
2. Confirm callback signatures/nonces reject tampering.
3. Confirm duplicate callbacks are idempotent.
4. Confirm a successful test payment grants only the purchased tier.
5. Confirm cancellation and expiry downgrade the correct account.
6. For crypto, confirm the receiving wallet shape matches the selected chain.

Never change price, tier, or allowance constants merely to make a test pass.

## 5. Expo/EAS

Set `EXPO_PUBLIC_API_URL` from [`mobile/.env.example`](mobile/.env.example).
Build with the repository's Expo SDK version; do not apply `npm audit --force`
across Expo/React Native major versions without a dedicated SDK migration.

```bash
cd mobile
npx expo start
# or, after EAS is configured:
eas build --profile preview --platform android
eas build --profile preview --platform ios
```

Verify on at least one physical Android and iOS device. Check offline/sample-data
labelling, signup failure handling, deep links, safe areas, keyboard navigation,
and authentication return paths.

## 6. Release verification and rollback

- Confirm headers, robots, sitemap, canonical URLs, and noindex internal pages.
- Confirm public Track Record totals match settled published-ledger rows.
- Exercise signed-out, free, each paid tier, expired, and cancelled states.
- Verify one failure path for every external provider.
- Watch API error rate, latency, provider callbacks, cron results, and database
  growth after release.

If a regression affects identity, payment, entitlement, ledger integrity, or
public performance claims, stop the rollout and restore the last known-good
deployment. Preserve the affected rows and logs for diagnosis; do not delete
ledger evidence during rollback.

## 7. Guarded model-learning loop

`.github/workflows/model-learning.yml` runs weekly and can also be started
manually. It does not train from successful picks alone. The candidate consumes
all completed match outcomes, in the required results → cross-league priors →
features → training order.

The current model and candidate are evaluated on identical pre-match rows from
the final two held-out seasons. Promotion requires sufficient fixture and
league coverage, a material improvement in at least one of log loss, Brier
score, accuracy or calibration error, and no aggregate or per-league guardrail
regression. Rejected candidates are retained only as workflow evidence.

Passing candidates open a pull request containing the refreshed data, model
artifacts and `reports/model-learning/latest.json`. They never push directly to
`main` and never auto-deploy. Review the report and CI checks before merging;
the last production commit remains the rollback target.
