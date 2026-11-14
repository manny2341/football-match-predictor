# BankerAI untangle decision log — 2026-11-11

Scope: structural untangling only. The user chose the recommended option: keep comments and tests intact. Product behavior, prices, tier names/allowances, model/odds logic, payment semantics and ledger rules must not change except where a verified bug is fixed and pinned by tests. Retired internal and public interfaces are replaced at all callers and removed; they are not kept as compatibility fallbacks.

## 1. Separate accountable live data from sample/demo data

- `mobile/lib/api.ts:29-32,128-150,233-240` substitutes bundled upcoming picks when the API fails, while `web/lib/api.ts:1008-1025` explicitly refuses that fallback because finished/sample rows are not accountable live picks.
- `mobile/lib/api.ts:162-173` omits the server-issued `fixture_id` carried by the web contract.
- `web/lib/useTier.ts:74-109` bypasses the common transport and implements its own timeout/retry because the common helper can return a sample `waitlist` account.

Decision: expose separate authoritative and sample-capable transports. Account, entitlement, `/picks`, `/picks/pool` and performance surfaces are authoritative-only and represent unavailability explicitly. Demo data may exist only in a clearly labelled demo path. Centralize cold-start retry behavior in the authoritative transport.

## 2. Make fixture and selection identity one shared contract

- Server identity is defined in `nigeria/pick_identity.py:13-43` and emitted in `api/main.py:1874-1879,5565-5571`.
- `web/lib/groupPicks.ts:21-67`, `web/lib/decision.ts:34-39` and `web/components/picks/ActionRow.tsx:44-56` reconstruct different keys.
- `web/lib/accumulator.ts:267-282,457-467` and `web/app/accumulator/page.tsx:149-156` group by league/team rather than the existing date-aware helper, so rematches can collide despite `web/tests/e2e/accumulator-logic.spec.ts:71-75` covering only the helper.
- Slip/tracker score lookup reconstructs another tuple in `api/main.py:5437-5452` and `nigeria/tracker.py:185-197`.

Decision: carry `fixture_id` and a stable selection identity through every server/client DTO and require grouping, saving, favourites, accumulator and score lookup to consume them. Keep the intentionally date-free predictor quota key as a distinct type. Do not rewrite or merge ledger rows.

## 3. Publish grading as a pure typed domain

- `nigeria/db.py` previously exposed a shallow grading wrapper that lazily
  imported a private refresh helper; both compatibility adapters are now
  removed after all callers moved to the typed grading domain.
- `nigeria/tracker.py:13-20,149-169` depends on that persistence wrapper and reimplements push/gradability because `None` means both push and undecidable.
- `api/main.py:5409-5452` also reaches grading through persistence.

Decision: create `nigeria/grading.py` with the existing rules and an explicit result (`win`, `loss`, `push`, `undecidable`). Refresh, slips and tracker call it directly; repositories only persist results. Preserve the rule that graded rows are never voided and undecidable events are never losses.

## 4. Put payments behind explicit lifecycle services

- Checkout, webhook settlement, replacement, cancellation, failed-renewal state and idempotency are spread across `api/main.py:3213-4455`, `nigeria/subscriptions.py:15-193`, `nigeria/paystack.py:373-444` and `nigeria/db.py:2844-2942`.
- Git history shows `api/main.py` co-changed with `nigeria/paystack.py` in 8 of 9 Paystack commits and with `nigeria/db.py` in 37 of 43 recent DB commits.

Decision: introduce narrow Paystack and crypto lifecycle services with named transitions (`start_checkout`, `settle_charge`, `record_subscription`, `mark_attention`, `cancel`, `retry_replacement`) and repository transactions. Routes authenticate/parse/serialize only. Do not invent a universal provider abstraction. Preserve server-decided prices/tiers, ownership, amount floors, duplicate-callback handling, one active renewal and paid-through access.

## 5. Use one idempotent account bootstrap

- `web/app/auth/callback/route.ts:46-65`, `web/lib/useSession.ts:17-53` and `mobile/lib/session.ts:21-45` trigger different ensure paths and swallow failure.
- `api/main.py:4041-4078` and `api/main.py:4728-4779` repeat user creation, attribution and welcome work.
- `api/main.py:2952-2967` creates an account during preference persistence as a race repair; `api/main.py:4750-4757` attaches referrals late for the same reason.

Decision: one idempotent `ensure_account_from_verified_identity` operation owns account creation and attribution. Every first authenticated write may call it safely. Persist creation/attribution atomically and send welcome/analytics via a durable retryable record rather than an unobserved browser fetch.

## 6. Make refresh/retraining one explicit ordered pipeline

- Startup cache warming and publication are in `api/main.py:152-301`; admin refresh repeats orchestration at `api/main.py:2681-2735`; `nigeria/refresh.py:125-242` independently runs ordered stages and cache invalidation.
- `club/top_picks.py:79-87` catches `NameError` because cache lifecycle depends on import order.
- Results → priors → features is independently restated in runtime, `.github/workflows/model-learning.yml:84-93` and `CLAUDE.md:131-148`.
- Git shows 14 recent co-changes between `api/main.py` and `nigeria/refresh.py`.

Decision: one orchestrator owns named stages and structured stage results, and publishes/invalidate caches once after durable success through an explicit cache registry. A single pipeline entry point encodes results → priors → features; runtime invokes it without training and CI with training/gates. Preserve stale-snapshot fallback and never turn feed failure into an empty schedule.

## 7. Make entitlement numeric and server-owned

- `web/lib/useTier.ts:43-58` parses marketing strings such as “10 picks/day” into access limits and duplicates tier normalization.
- `web/app/picks/PicksClient.tsx:56-65,375-397` carries another mapping and may prefer local catalog limits over server `tier_limit`.
- `web/lib/tiers.ts:23-132` mixes marketing copy, fallback pricing and entitlement values, while `api/main.py:2855-2878` returns only a partial entitlement snapshot.

Decision: return a versioned numeric entitlement DTO derived from `nigeria/config.py` and pricing. Authenticated UI renders it; `web/lib/tiers.ts` remains pre-auth presentation only. Keep a generated fail-closed build snapshot for first render/offline copy, checked against server source in CI.

## 8. Consolidate market vocabulary below web and mobile

- `web/lib/marketTerms.ts:1-53` and `mobile/lib/marketTerms.ts:1-58` copy aliases with different coverage.
- `marketFamily` is repeated in `web/lib/slipAudit.ts:41-52`, `web/lib/accumulator.ts:156-165` and `mobile/lib/accumulator.ts:24-32`; mobile omits handicap.
- Preference market labels are copied in `web/lib/preferences.ts:84-106` and `mobile/lib/preferences.ts:56-63`.

Decision: a framework-neutral package owns canonical market IDs, aliases, family classification and bookmaker-facing labels. Rendering stays platform-local; unknowns remain unknown.

## 9. Centralize admin and cron authentication

- Thirteen FastAPI admin routes repeat missing-config handling and constant-time token comparison (`api/main.py:2766-2770,3110-3114,4471-4475,4560-4564,4808-4812,4872-4876,4928-4932,5001-5005,5018-5022,5039-5043,5061-5065,5082-5086,5113-5117`).
- Seven Next cron routes repeat cron-secret verification, API URL handling, admin-token forwarding and response mapping under `web/app/api/cron/`.

Decision: use one FastAPI `require_admin_token` dependency and one fixed-action Next `cronProxy` helper. Endpoint-specific bounds and business behavior remain local.

## 10. Split persistence infrastructure from domain repositories

- `nigeria/db.py` is 4,701 lines and combines connection/dialect/migration infrastructure with users, referrals, picks, sports, billing, notifications, tracker, Coach and crypto.
- Graphify reports `get_conn()` as a 179-edge god node.
- The persistence module imports volatile domain rules for partner campaigns, sport validation, pricing and private refresh grading (`nigeria/db.py:1673-1733,2197-2292,2461-2479,2670-2690,3994-3999`).

Decision: retain a stable SQLite/Postgres core and move operations into domain repositories. Domain services validate and coordinate; repositories persist normalized values. Migrate every caller in a bounded domain before deleting its old surface; do not leave compatibility re-exports behind.

## 11. Remove dormant production-adjacent Streamlit code

- Production starts `api.main:app` (`railway.json:17`, `Procfile:1`), but root `app.py`, `nigeria/landing.py`, `nigeria/prototype.py` and `nigeria/legal_page.py` retain old Streamlit flows.
- `nigeria/landing.py:138-146` includes an unverified “60/10” claim and `count_signups() + 47`, which violates current performance/subscriber-count rules if served.
- Railway watches `nigeria/**`, and root requirements retain Streamlit/matplotlib for these dormant surfaces.

Decision: after confirming no separate deployment consumes them, move them to an explicitly non-production archive or remove them, and separate optional research/demo dependencies from production/application requirements.

## 12. Remove verified surplus without broad cleanup

- Removed the unused `live` parameter from `paid_subscriber_count()`.
- `mobile/lib/api.ts:124-126` exports unused `sampleDataEndpoints()`.
- Removed the unused `partner_campaign_codes()` export.
- `nigeria/signups.py:59-60` is a pass-through used only by the dormant landing page.

Decision: remove these only as their owning structural changes land. Do not perform unrelated comment/test/dead-code cleanup.

## Implementation order

1. Accountable authoritative transport and mobile live-pick behavior.
2. Typed grading domain.
3. Shared fixture/selection identity.
4. Admin/cron authentication helpers.
5. Numeric server-owned entitlement snapshot.
6. Account bootstrap.
7. Refresh/retraining orchestration.
8. Payment lifecycle services.
9. Domain repositories and shared market vocabulary.
10. Dormant Streamlit/surplus removal after deployment ownership is confirmed.

This order starts with the product invariant and small deep modules, then uses them as seams for larger extractions. Each step must preserve SQLite/Postgres parity and pass the targeted tests before the full project gates.

## Verified security fixes discovered during the redesign

- Preserve existing settled scores and grades when an accountable pick is republished. A publication upsert may add missing facts but cannot reopen a settled ledger row.
- Fail closed when a visible ordinary pick cannot be written to `picks_history`, and when an accumulator-pool pick cannot be written to `served_pool_picks`.
- Reserve AI and Guide quota atomically in a per-identity, per-event, per-day counter before paid provider work begins.
- Reserve renewal and WhatsApp-drop deliveries in `notification_deliveries` before the external provider call. The analytics event is reporting only, not the duplicate guard.
- Keep historical analytics-event checks only to seed the new delivery ledger's first deployment without resending already delivered messages; all new concurrency control comes from the atomic ledger.
