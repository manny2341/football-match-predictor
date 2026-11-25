# 5 — Launch checklist (proof that the protections exist)

**Owner:** 999 E.EMPIRE LIMITED (BankerAI) · **Started:** 24 Nov 2026 · **Use:** before any public launch, store release, new country or paid campaign, and every 3 months.

Every line is a protection, the proof that it exists, and its status on the date shown. A line is
only ✅ when the proof can be re-run by someone else: a test, a config file, or a live check with the
command. "Owner" lines need a dashboard or a decision only the owner can make.

**Status key:** ✅ verified · ⚠️ partly done · ❌ not done · 👤 owner action needed

---

## S — Security (see [01-security-rules.md](01-security-rules.md))

| ID | Protection | Proof | Status (24 Nov 2026) |
|---|---|---|---|
| S-1 | Inputs validated before use (Pydantic models, size caps, type allow-lists) | `api/main.py` models; `web/app/api/*/route.ts` caps; `tests/unit/boundedMultipart.test.ts` | ✅ |
| S-2 | SQL uses parameters only | `nigeria/db.py`; review of every f-string query (column names only) | ✅ |
| S-3 | Content Security Policy enforced | `web/csp.config.js`; live header is `content-security-policy-report-only` | ⚠️ report-only since 20 Nov; enforce after a clean week |
| S-4 | HTTPS, HSTS, nosniff, frame-deny on web and API | `curl -sI https://bankerai.ng/` and `…railway.app/pricing` | ✅ |
| S-5 | Secret scanning on every push | `.github/workflows/secret-scan.yml` (gitleaks, new commits on every push and PR) + `.gitleaks.toml`; manual full-history scan 24 Nov: 0 matches | ⚠️ added 24 Nov but **not yet run**: GitHub Actions refused every job on 24 Nov (account billing / spending limit). 👤 fix billing, then confirm the first green run |
| S-6 | Key rotation schedule and record | — | ❌ 👤 list each key, last rotated, next due |
| S-7 | Uploaded file type checked by content, not just the declared type | `web/lib/imageSignature.ts` reads the first bytes (JPEG/PNG/WebP) before any quota is spent; `web/tests/unit/imageSignature.test.ts` | ✅ 24 Nov |
| S-8 | Rate limits survive deploys and replicas | In-memory `slowapi` | ⚠️ acceptable on one replica; move to Redis/Postgres before scaling out |
| S-9 | Automated test: reader A's token cannot read reader B's private rows | `tests/test_cross_account_isolation.py`: tracker bets and bankroll, saved picks, slips, Coach conversations; by id and by spoofed email | ✅ 24 Nov |
| S-10 | No unauthenticated route that stores personal data or sends email to any address | `POST /signup` retired (410, writes nothing); `tests/test_public_write_security.py::test_legacy_signup_is_retired_and_writes_nothing` | ✅ 24 Nov |
| S-11 | AI spend alerts | — | ❌ 👤 set at Anthropic and OpenAI |
| S-12 | API stays responsive during deploys | Pool stalled ~5 min after the 24 Nov 06:57 UTC deploy | ⚠️ |
| S-13 | Database backups exist and a restore has been tested | — | ❌ 👤 confirm Railway backups; do one test restore |
| S-14 | Email spoofing blocked (SPF, DKIM, DMARC enforce) | `dig TXT bankerai.ng`, `_dmarc.bankerai.ng` | ⚠️ SPF+DKIM ✅, DMARC `p=none` |
| S-15 | Dependency audit blocks CI; Dependabot on | `.github/workflows/dependency-audit.yml`, `.github/dependabot.yml` | ✅ |
| S-16 | API docs hidden in production | `curl …/docs` → 404 | ✅ |
| S-17 | CORS exact origins, credentials off | `api/main.py`; evil-origin preflight refused | ✅ |
| S-18 | `security.txt` published and in date | `https://bankerai.ng/.well-known/security.txt`, expires 2027-11-20 | ✅ renew before expiry |

## A — Login and access (see [02-login-and-access.md](02-login-and-access.md))

| ID | Protection | Proof | Status |
|---|---|---|---|
| A-1 | 2FA on Vercel, Railway, Supabase, Paystack, GitHub, Expo, Brevo, Zoho and the domain registrar | — | ❌ 👤 confirm each, tick here |
| A-2 | Password strength enforced by the server | Server minimum set to 8 on 25 Nov (dashboard reads PASSWORD_MIN_LENGTH=8; web, app and reset forms already ask for 8). Leaked-password protection is a Supabase **Pro-plan** feature; the org is on Free | 🟡 min 8 ✅ · leaked-password check waits on Supabase Pro (owner spend decision) |
| A-3 | Session lifetime chosen on purpose | Supabase defaults in use | ❌ 👤 decide (e.g. 30 days inactivity) and record |
| A-4 | Readers can sign out of all devices | "Sign out of all devices" (confirmed) on the website Account page and in the app's Settings; revokes refresh tokens (Supabase scope global) | ✅ 24 Nov |
| A-5 | Tier and private data only from a verified token | `caller_identity`, `tests/test_security_hardening.py`; 24 Nov probes all 401 | ✅ |
| A-6 | App tokens in the phone's secure storage | `mobile/lib/supabase.ts` uses AsyncStorage | ⚠️ move to `expo-secure-store` |
| A-7 | Admin actions logged (who, when, what) | `admin_audit_log` table via `_AdminAuditMiddleware`: every /admin/ request incl. refused ones, target email, redacted detail, salted client hash; read at `GET /admin/audit_log`; `tests/test_admin_audit_log.py` | ✅ 24 Nov |
| A-8 | Admin and cron endpoints refuse without the secret | 24 Nov probes: `set_tier` 401, `stats` 401, cron 401 | ✅ |
| A-9 | Payment webhooks verified | `nigeria/paystack.py verify_webhook_signature`; bad signature → 401 | ✅ |

## D — Data (see [03-data-rules.md](03-data-rules.md))

| ID | Protection | Proof | Status |
|---|---|---|---|
| D-1 | Privacy policy matches what is collected | `/privacy` updated 24 Nov: passwords, partner links (`e21a9f0`) and the retention schedule; legacy name/WhatsApp fields cleared by the schedule | ✅ 24 Nov |
| D-2 | Retention schedule exists and runs | Approved by the owner 24 Nov. `nigeria/data_retention.py`, run daily 04:45 UTC by `/api/cron/data-retention` → `POST /admin/run_data_retention` (dry run unless told otherwise); `tests/test_data_retention.py` (10 tests). First run: clears the 12 legacy contact rows; every other rule matches 0 rows until accounts age | ✅ 24 Nov |
| D-3 | Deleted accounts cannot be re-identified | `_deletion_tombstone()` in `nigeria/db.py`: HMAC keyed with `ACCOUNT_TOMBSTONE_SECRET` (falls back to `ADMIN_TOKEN`); random when no key. `tests/test_account_deletion.py`. No account had been deleted before the change, so no old tombstones exist. | ✅ 24 Nov; 👤 optionally set a dedicated `ACCOUNT_TOMBSTONE_SECRET` in Railway |
| D-4 | Signed DPA and transfer basis for each processor | — | ❌ 👤 Supabase, Railway, Vercel, Paystack, CryptAPI, Brevo, Formspree, Anthropic, OpenAI |
| D-5 | Readers can download their data | Manual SQL only | ⚠️ |
| D-6 | Data-request log with response dates | — | ❌ 👤 a simple sheet |
| D-7 | Account deletion inside the Android app | Settings → "Delete my account" (type DELETE), calls `DELETE /account`, clears local data, signs out | ✅ 24 Nov (OTA); not yet run end to end on a real account |
| D-8 | Database region known and recorded | Supabase `eu-central-1` (Frankfurt), Vercel `fra1` (Frankfurt), **Railway API + Postgres `us-east4` (Virginia, USA)** from `railway status`, 24 Nov | ✅ 24 Nov |
| D-9 | Registration with each regulator in the markets served | **NDPC (Nigeria): applied and paid 24 Nov 2026** on services.ndpc.gov.ng: NDPC Form 2, Data Controller, Ordinary High Level (201–999 data subjects, sector Technology), DPO = owner; fee ₦10,000 + 50% late penalty = ₦15,000 (+ ₦161.25 Remita), RRR 131543146099, Remita receipt balance ₦0.00. Portal status "Pending" NDPC verification. DPC (GH), ODPC (KE), PDPO (UG), Information Regulator (ZA): not started | ⚠️ NG awaiting verification; 👤 renew yearly and file the compliance audit return; other four countries before marketing there |
| D-10 | Breach plan with deadlines | data rules §5 (72 h strictest) | ✅ written; ❌ never rehearsed |

## T — Testing (see [04-threat-map.md](04-threat-map.md))

| ID | Protection | Proof | Status |
|---|---|---|---|
| T-1 | Threat map written | `docs/security/04-threat-map.md` | ✅ 24 Nov 2026 |
| T-2 | Outside-in self-test of production | threat map §4, 18 probes, all as expected except the two ⚠️ | ✅ 24 Nov 2026 |
| T-3 | Separate test environment (API + DB + Paystack test keys) | Only production exists | ❌ 👤 needed before T-4 |
| T-4 | Independent penetration test, findings fixed and re-tested | Brief in threat map §6 | ❌ |
| T-5 | Security test suites green in CI | `tests/test_security_hardening.py`, `test_subscription_security.py`, `test_public_write_security.py`, `test_quota_security.py`; 835 pytest passing locally 24 Nov | ⚠️ CI paused: GitHub Actions billing (see S-5) |

---

## Before the next launch moment, at minimum

1. **A-2** minimum 8 done 25 Nov; leaked-password protection needs Supabase Pro (~$25/month), owner's call.
2. **A-1** confirm 2FA on every provider account.
3. **S-5** restore GitHub Actions billing so CI, the secret scan and the nightly e2e run again.
4. **S-13** confirm backups and do one restore.
5. **D-9** start the Nigeria (NDPC) review; the other four countries before marketing there.

## Sign-off

| Date | Who | Lines re-checked | Notes |
|---|---|---|---|
| 24 Nov 2026 | Claude (for the owner) | all | first version; self-test and secret scan run |
| 24 Nov 2026 | Claude (for the owner) | S-5, S-10, D-3, D-7, A-4 | scanner, /signup retired, keyed tombstone, in-app deletion, app sign-out is this-phone-only |
