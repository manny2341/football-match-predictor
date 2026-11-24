# 1 — Security rules

**Owner:** 999 E.EMPIRE LIMITED (BankerAI) · **Written:** 24 Nov 2026 · **Review:** every 3 months, and after any change to auth, payments or file upload.

These are the rules the code follows. Each rule names the file or test that enforces it.
"Open" items are rules we hold ourselves to but do not fully meet yet; they are tracked in
[05-launch-checklist.md](05-launch-checklist.md).

---

## 1. How BankerAI handles what people type or upload

Everything that arrives from a browser or the app is treated as untrusted until checked.

| Input | Where it arrives | What is checked | Evidence |
|---|---|---|---|
| Every API request body | `api/main.py` (FastAPI) | Parsed into a Pydantic model; wrong types, unknown plans or bad emails are rejected with 422 before any code runs. Example: `SubscribeRequest` accepts only `silver`, `gold`, `diamond` and a `callback_url` starting with `http(s)://`. | `api/main.py` `SubscribeRequest`, `CryptoCheckoutRequest` |
| Database values | `nigeria/db.py` | Values always go in as query parameters (`?` / `%s`), never pasted into SQL. Where a query is built with an f-string, only fixed column names from the code are inserted, never user text. | `nigeria/db.py` (e.g. `update_notification_preferences`, `update_user_paystack`) |
| Money and plan | checkout and webhooks | The browser sends a plan name, never an amount. The server looks up the price and re-checks the amount the payment provider settled before granting anything. | `nigeria/pricing.py`, `is_acceptable_amount()`; `tests/test_subscription_security.py` |
| Tier (what someone has paid for) | every paid feature | Taken only from a verified Supabase token, never from the request body. An unverified email gets the free experience. | `caller_identity()` in `api/main.py`; `tests/test_security_hardening.py` |
| Coach chat | `web/app/api/coach/route.ts` | Body capped at 64,000 characters and 30 messages; message roles limited to `user`/`assistant`; sign-in and tier quota checked server-side before the AI is called. | same file, `MAX_BODY_CHARS`, `MAX_MESSAGES` |
| Guide questions (signed-out) | `web/app/api/guide/route.ts` | 400-character question, 4-turn history, 320-token answer; a daily limit keyed on a salted one-way hash of the IP address. Answers that quote a hit rate or percentage are blocked. | same file |
| Bet-slip screenshots | `web/app/api/slip-scan/route.ts` | 4 MB image limit, body read with a hard byte cap (`parseBoundedMultipart`), JPG/PNG/WebP only, sign-in and audit quota required. Image is not stored after the scan. | same file; `tests/unit/boundedMultipart.test.ts` |
| Voice notes | `web/app/api/transcribe/route.ts` | 15 MB audio cap with the same bounded reader; sign-in required. | same file |
| Match audits | `web/app/api/audit/route.ts` | 128,000-character body, at most 30 legs, daily quota. | same file |
| Feedback | `POST /feedback` | Rate limited; forwarded to Formspree. | `api/main.py` |
| Page content | Next.js / React | React escapes all text. The only raw HTML is structured data (`JSON.stringify` with `<` escaped) and the fixed theme script in `app/layout.tsx`. No user text is rendered as HTML. | `grep dangerouslySetInnerHTML web/` (6 uses, all fixed content or escaped JSON) |

**Rate limits.** Every API route has a per-client limit (`slowapi`, default 300/minute; sensitive
routes 5–60/minute; account deletion 5/hour). The client key is the leftmost
`X-Forwarded-For` address, which Railway's edge rewrites and a client cannot forge (see the note in
`_forwarded_client_ip`, `api/main.py`).

**Open:**
- Slip scan trusts the file type the upload declares; it does not check the file's first bytes.
  Low impact (the image only goes to the AI processor and is never stored or served back), but
  a magic-byte check is cheap. (Checklist S-7.)
- Rate-limit counters live in each server process's memory, so they reset on every deploy and
  are not shared between replicas. (Checklist S-8.)

## 2. How passwords and keys stay out of the code

| Rule | How it is enforced | Evidence |
|---|---|---|
| No secret is ever committed | `.env`, `.env.local`, `**/.env` and `*.keystore` are git-ignored. Real keys live only in Railway and Vercel environment variables. | `.gitignore` |
| The history is clean | A full scan of every commit on every branch (24 Nov 2026) for Paystack live/test secret keys, Supabase service-role keys, Resend and Brevo keys found **0 matches**. | command recorded in [04-threat-map.md](04-threat-map.md) §5 |
| Only public keys reach the browser | Only `NEXT_PUBLIC_*` variables are bundled: the Supabase **publishable** (anon) key and the API URL. The Supabase service-role key, Paystack secret, CryptAPI, AI provider and email keys are server-only. | `web/lib/supabase.ts`, `nigeria/paystack.py` |
| User passwords never touch BankerAI servers | Sign-in and sign-up call Supabase directly from the browser/app; Supabase stores a one-way hash. `api/main.py` has no password handling at all. | `web/components/auth/AuthPanel.tsx`, `web/app/reset-password/page.tsx` |
| Admin actions need a separate secret | `ADMIN_TOKEN`, compared in constant time; a missing token is a 500, never an open door. | `require_admin_token()` in `api/main.py` |
| Scheduled jobs need their own secret | Vercel cron routes require `Authorization: Bearer <CRON_SECRET>`. | `web/lib/cronProxy.ts`; `tests/unit/cronProxy.test.ts` |
| Payment callbacks are signed | Paystack webhooks are HMAC-SHA512 verified before the body is read; CryptAPI callbacks carry a per-payment nonce compared in constant time. | `api/main.py` `/subscribe/webhook`, crypto callback |
| Logs never hold raw IPs or secrets | Rate limiting and quotas use a salted one-way hash of the IP. | `api/main.py` line ~1315, `web/app/api/guide/route.ts` |

**Secret scanning:** gitleaks runs on every push and pull request (`.github/workflows/secret-scan.yml`).

**Open:**
- Key rotation has no schedule or record. (Checklist S-6.)

## 3. Transport and browser protections

| Protection | Status | Evidence |
|---|---|---|
| HTTPS only, HSTS | On: web `max-age=31536000`; API `max-age=31536000; includeSubDomains` | live headers, 24 Nov 2026 |
| Clickjacking | `X-Frame-Options: DENY` on web and API | live headers |
| MIME sniffing | `X-Content-Type-Options: nosniff` on both | live headers |
| CORS | Exact origins only, no wildcard, credentials off. A look-alike `bankerai-evil.vercel.app` origin gets no `Allow-Origin` (tested 24 Nov). | `api/main.py` `ALLOWED_ORIGINS` |
| API docs hidden in production | `/docs` and `/openapi.json` return 404 | live check 24 Nov |
| Content Security Policy | **Report-only** on the web since 20 Nov; allows `'unsafe-inline'` scripts. The API sends a strict CSP. | `web/csp.config.js`, `tests/unit/csp.test.ts` |
| Dependency advisories | `pip-audit` and `npm audit` block CI; Dependabot opens update PRs (ML pins excluded on purpose). | `.github/workflows/dependency-audit.yml`, `.github/dependabot.yml` |
| Vulnerability reports | `/.well-known/security.txt`, expires 2027-11-20 | `web/public/.well-known/security.txt` |

**Open:** enforce the CSP (switch from report-only) once a week of reports is clean (Checklist S-3).

## 4. Rules for anyone changing the code

1. Never accept an amount, tier or another person's email from the browser as the truth.
2. Never build SQL from user text. Parameters only.
3. Never add a secret to the repository, a `NEXT_PUBLIC_` variable, a log line or an error message.
4. New upload or AI endpoint: byte cap, type allow-list, sign-in and quota before the expensive call.
5. Never render user text as HTML.
6. A security fix on one surface is checked on its twin (web and app, `/picks` and `/picks/pool`,
   webhook and verify): see CLAUDE.md "one surface is never the whole change".
7. Every security fix gets a test in `tests/test_*security*.py` or `web/tests/`.
