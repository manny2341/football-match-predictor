# 4 — Threat map

**Owner:** 999 E.EMPIRE LIMITED (BankerAI) · **Written:** 24 Nov 2026 · **Review:** before every new feature that takes money, files or AI input, and every 6 months.

Where somebody could break in, what they would gain, what stops them today, and what is still open.
BankerAI already has paying readers, so this map was drawn after launch, not before it. A
proper outside penetration test has **not** been done yet; §6 is the brief for one.

---

## 1. What is worth attacking

| Asset | Why someone wants it | Impact if lost |
|---|---|---|
| Paid access (tiers) | Free Diamond | Lost revenue; unfair to paying readers |
| Payments | Fake "paid" status, refund fraud | Money lost; Paystack account at risk |
| Readers' emails and private records (tracker stakes, Coach chats) | Spam lists, embarrassment, targeting gamblers | Breach notices in up to 5 countries; trust |
| The published record (`picks_history`) | Fake a better hit rate, or vandalise it | The product is only worth paying for because the record is honest |
| Admin token, cron secret, provider keys | Full control | Everything above at once |
| Hosting, DNS and provider accounts | Take over the domain or the deploys | Everything above, plus defacement |
| AI spend (Anthropic/OpenAI) | Free AI on our bill | Cost; provider suspension |
| Email sender reputation (Brevo, domain) | Send spam as BankerAI | Emails to real readers land in spam |

## 2. The parts of the system and where they meet

```
 Reader's browser ──HTTPS──► Vercel (bankerai.ng, Next.js)
       │                        │  /api/coach, /api/guide, /api/slip-scan, /api/transcribe,
       │                        │  /api/audit, /api/accumulator/diamond ──► Anthropic / OpenAI
       │                        │  /api/cron/* (CRON_SECRET) ──────────┐
       │                        ▼                                       ▼
 Android app ──HTTPS──► Railway API (FastAPI, api/main.py) ◄── Paystack webhook (HMAC)
       │                        │                          ◄── CryptAPI callback (nonce)
       │                        ▼
       │                 Railway Postgres (all reader data)
       │
       └──────── Supabase Auth (sign-in; tokens) ◄── the API verifies every token here
 Owner ──► Vercel / Railway / Supabase / Paystack / GitHub / DNS dashboards, ADMIN_TOKEN
```

Trust boundaries (where checks must happen): browser/app → Vercel; browser/app → Railway;
providers → Railway; Vercel → AI providers; owner → dashboards.

## 3. Threats, controls and gaps

Likelihood (L) and impact (I) are rated High / Medium / Low.

| # | Entry point | Threat | L | I | What stops it today | Gap / action |
|---|---|---|---|---|---|---|
| T1 | Any paid API route | Claim a higher tier by sending an email or tier in the body | M | H | Tier read only from a verified Supabase token (`caller_identity`); `tests/test_security_hardening.py` | — |
| T2 | Checkout | Pay less than the plan price | M | H | Server price table; settled amount re-checked (`is_acceptable_amount`); `tests/test_subscription_security.py` | — |
| T3 | Paystack webhook | Forge a "charge.success" | M | H | HMAC-SHA512 before parsing; bad signature → 401 (tested 24 Nov) | — |
| T4 | Crypto callback | Forge a confirmation | L | H | Per-payment nonce, constant-time compare; amount re-checked | — |
| T5 | Private records (`/tracker`, `/coach/conversations`, saved picks) | Read or change another reader's data by changing an email or id (IDOR) | M | H | Queries scoped to the verified email; no-token requests → 401 (tested 24 Nov) | Add an automated test that a valid token for A cannot read B's rows (S-9) |
| T6 | Admin endpoints | Guess or steal `ADMIN_TOKEN` | L | H | Constant-time compare; rate limits; token never in client code | No audit log of admin actions (A-7); no rotation record (S-6) |
| T7 | Provider dashboards | Phish or reuse the owner's password | M | H | — | **Confirm 2FA everywhere** (A-1) |
| T8 | Sign-in | Password stuffing / weak passwords | M | M | Supabase rate limits; 8-character minimum in our forms | **Supabase leaked-password protection is OFF** (advisor, 24 Nov) and the server minimum may be 6 (A-2) |
| T9 | Web pages | Cross-site scripting steals a session cookie | L | H | React escaping; no user text rendered as HTML | CSP still report-only with `'unsafe-inline'` (S-3); session cookies readable by scripts |
| T10 | `POST /signup` (legacy) | Create rows for any email without proof; trigger welcome emails to strangers; store an unverified name/WhatsApp; consume invite codes | M | M | **Retired 24 Nov 2026: returns 410 and reads nothing** (S-10) | — |
| T11 | AI routes | Spend our AI budget; prompt injection | M | M | Sign-in + tier quota before the call; body/size caps; Guide answer filter | Prompt injection can only affect the asker's own answer: the Coach's six tools (`get_todays_picks`, `predict_match`, `get_team_form`, `build_slip`, `plan_rollover`, …) read or calculate, none write. Set spend alerts at each AI provider (S-11) |
| T12 | Slip upload | Malicious file | L | L | 4 MB bounded read; type allow-list; not stored or served back | Type is the declared one, not sniffed (S-7) |
| T13 | Everything | Denial of service | M | M | Rate limits; Vercel/Railway edge | Rate-limit memory resets on deploy (S-8). **Each API deploy stalls `/picks/pool` for several minutes** while the start-up refresh runs (seen 24 Nov 06:57–07:03 UTC) (S-12) |
| T14 | CORS | A look-alike Vercel site calls the API with a reader's credentials | L | M | Exact origin list, credentials off; `bankerai-evil.vercel.app` refused (tested 24 Nov) | — |
| T15 | Dependencies | A vulnerable library | M | M | `pip-audit` + `npm audit` block CI; Dependabot | Mobile has 3 moderate advisories (Expo fingerprint) |
| T16 | Source code / git | Leaked key in a commit | L | H | `.gitignore`; history scan 24 Nov: 0 matches; gitleaks on every push and PR (S-5) | — |
| T17 | `picks_history` | Rewrite results to flatter the record | L | H | Only the server writes; no public write route; voiding instead of deleting | DB backups and restore never tested (S-13) |
| T18 | Android app | Token theft from a rooted or stolen phone | L | M | — | Tokens in unencrypted AsyncStorage (A-6) |
| T19 | Email | Spoofed "BankerAI" emails | M | M | SPF (Zoho + Brevo) and DKIM (Brevo, Zoho) published (checked 24 Nov) | DMARC is `p=none`: reports only, spoofed mail still delivered. Move to `quarantine` after a clean fortnight of reports (S-14) |
| T20 | Account deletion | Deleting someone else | L | H | Identity from the verified token only; 5/hour | — |

## 4. Self-test, 24 Nov 2026 (outside-in, production)

**Scope:** signed-out, read-only probes of `bankerai.ng` and the Railway API. No accounts were used, no
data was written, and fewer than 25 requests were sent. This is a smoke test of the outer shell. It is
**not** a penetration test.

| Probe | Expected | Result |
|---|---|---|
| `GET /docs`, `GET /openapi.json` | 404 | 404, 404 ✅ |
| `POST /admin/set_tier`, no token / wrong token | 401 | 401, 401 ✅ |
| `GET /admin/stats`, no token | 401 | 401 ✅ |
| `DELETE /account`, no token | 401 | 401 ✅ |
| `GET /tracker?email=someone@…`, no token | 401 | 401 ✅ |
| `GET /coach/conversations?email=…`, no token | 401 | 401 ✅ |
| `POST /subscribe/checkout` for someone else's email, no token | 401 | 401 ✅ |
| `POST /subscribe/webhook` with a bad signature | 401 | 401 ✅ |
| `GET /api/cron/refresh` without the secret | 401 | 401 ✅ |
| `POST /api/accumulator/diamond` without a session | 401 | 401 ✅ |
| `POST /api/coach` (valid shape) without a session | 401 | 401 ✅ |
| `POST /api/slip-scan` without a session | 401 | 401 ✅ |
| CORS preflight from `https://bankerai-evil.vercel.app` | no Allow-Origin | none ✅ |
| API security headers | HSTS, nosniff, DENY, strict CSP | all present ✅ |
| Web security headers | HSTS, nosniff, DENY, referrer, permissions | present ✅; CSP report-only ⚠️ |
| Supabase security advisor | no warnings | **leaked-password protection disabled** ⚠️ |
| Supabase public tables (RLS exposure) | none | none (reader data lives in Railway) ✅ |
| `POST /signup` after its retirement (07:30 UTC) | 410 | 410 ✅ |

## 5. Secret scan, 24 Nov 2026

Every commit on every branch (`git log -p --all`, 263,291 lines, excluding data CSV/JSON/lock files)
was searched for Paystack live/test secret keys, Supabase service-role tokens, Resend and Brevo
API keys. **0 matches.** Since 24 Nov, `.github/workflows/secret-scan.yml` scans new commits on every push and pull request (S-5).

## 6. Brief for a penetration test

**Goal:** prove that no reader can reach another reader's data or a paid tier without paying, and
that no outsider can reach admin, payments or the database.

**In scope:** `bankerai.ng` (all routes and `/api/*`), the Railway API, the Android app (latest
preview APK), sign-in flows (magic link, code, password, reset).

**Out of scope:** Paystack, Supabase, Vercel and Railway infrastructure (third-party), denial-of-service,
social engineering of the owner, and real payment cards.

**Before it starts (owner):**
1. **A test environment.** Today there is only production. Create a second Railway environment with
   its own Postgres and a Vercel preview pointed at it, so the tester never touches real readers' data.
   Add its origin to that environment's `ALLOWED_ORIGINS` only.
2. Paystack **test** keys in that environment.
3. Four test accounts (Free, Silver, Gold, Diamond) using the "Steady Manny" alias.
4. Written permission, dates, and a contact for the tester.

**Must-try cases:** T1, T2, T3, T5 (with two real tokens), T6, T8, T9, T10, T11, T20, plus everything in
the OWASP API Security Top 10.

**Output:** a report with severity, reproduction steps and fixes; each finding added to
[05-launch-checklist.md](05-launch-checklist.md) and re-tested after the fix.
