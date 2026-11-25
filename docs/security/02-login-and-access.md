# 2 — Login and access rules

**Owner:** 999 E.EMPIRE LIMITED (BankerAI) · **Written:** 24 Nov 2026 · **Review:** every 3 months, and after any change to sign-in, tiers or admin tools.

Who can sign in, how long they stay in, and what each person can see once they are in.

---

## 1. Who signs in, and how

| Who | How they prove who they are | Where it is checked |
|---|---|---|
| **Readers** (web and Android app) | Email, then one of: a magic link, a 6-digit email code, or a password they chose. Supabase Auth handles all three. Since 23 Nov the web and app show these as two tabs. Since 25 Nov the web also offers **Continue with Google** (Supabase Google provider, client in Google Cloud project `bankerai-515814`); the button is drawn by Google Identity Services on bankerai.ng and the signed ID token is exchanged with `signInWithIdToken` (SHA-256 nonce), so Google's chooser names bankerai.ng, not supabase.co; if Google's script cannot load, the Supabase redirect through `/auth/callback` is the fallback. Supabase links it to an existing account with the same verified email. Not yet in the Android app (needs `expo-web-browser` and a new APK). Google refuses sign-in inside Instagram/Facebook/TikTok in-app browsers, so the card says so there instead of showing the button. | `web/components/auth/AuthPanel.tsx`, `web/components/auth/GoogleSignInButton.tsx`, `mobile/app/login.tsx` |
| **Signed-out visitors** | Nobody. They get the public pages and the free daily allowance, counted per hashed IP. | `api/main.py` quotas |
| **The owner (admin)** | A server secret, `ADMIN_TOKEN`, sent as `X-Admin-Token`. There is no admin sign-in page and no admin role on a reader account. | `require_admin_token()` |
| **Scheduled jobs** | `CRON_SECRET` bearer on Vercel cron routes, which then call the API with `ADMIN_TOKEN`. | `web/lib/cronProxy.ts` |
| **Payment providers** | Paystack: HMAC-SHA512 signature on every webhook. CryptAPI: a per-payment secret nonce. | `nigeria/paystack.py verify_webhook_signature`, crypto callback |

**Password rules.** The web and app forms require at least 8 characters before sending
(`MIN_PASSWORD = 8`). The **server-side** minimum is whatever the Supabase project is set to.
Someone calling Supabase directly can bypass the form, so the dashboard setting is the real rule.

**How a reader's identity reaches the API.** The browser or app sends the Supabase access token
as `Authorization: Bearer …`. The API checks it against Supabase (`GET /auth/v1/user`) and uses only
the email Supabase returns (`verified_email()`). An email typed into a request body is never trusted
for anything private or paid. If Supabase cannot be reached, the caller is treated as signed out: a
downgrade, never an upgrade.

## 2. How long people stay in

| Item | Value | Where |
|---|---|---|
| Access token lifetime | Supabase project setting (default 1 hour); refreshed automatically while the site or app is open | Supabase dashboard → Auth → Sessions |
| Refresh token | Supabase project setting; by default a session lasts until sign-out | Supabase dashboard |
| Web session storage | Supabase SSR cookies (`createBrowserClient`), readable by page scripts | `web/lib/supabase.ts` |
| App session storage | `AsyncStorage` on the phone (not encrypted) | `mobile/lib/supabase.ts` |
| API identity cache | A verified token is remembered for **5 minutes** per server process | `_AUTH_TTL_SEC = 300` in `api/main.py` |
| Sign out | This device only (`scope: "local"`): web since 23 Nov, app since 24 Nov | `web/app/account/page.tsx`, `web/components/MobileTabBar.tsx`, `mobile/lib/session.ts` |
| Account deletion | Cancels any recurring charge, removes app data, then deletes the Supabase identity | `DELETE /account` |

**What the 5-minute cache means.** After a sign-out or a password change, a token that was already
issued can still be accepted by the API for up to 5 minutes. Tier changes are not affected: the tier
is read from the database on every request; only the email is cached.

**Open:**
- ~~No "sign out of all devices" button (A-4).~~ Added 24 Nov 2026 on the Account page and in the app's
  Settings, behind a confirmation. Plain "Sign out" stays this-device-only.
- Session lifetime has not been chosen on purpose. It is still Supabase's default. Decide one, for
  example 30 days of inactivity, and record it here (Checklist A-3).
- App tokens sit in unencrypted `AsyncStorage`; `expo-secure-store` would hold them in the phone's
  keychain (Checklist A-6).
- Web tokens are in script-readable cookies, so a cross-site-scripting bug would expose them. React
  escaping is the main defence today; enforcing the CSP is the second (Checklist S-3).

## 3. What each person can see once they are in

The tier is decided on the server from the verified email (`users.tier` with `tier_expires_at`).
Allowances come from `nigeria/config.py::TIERS`; the web copy in `web/lib/tiers.ts` mirrors it and
`tests/test_founding_pricing.py` keeps the two in step.

| Can see / do | Signed out | Free | Silver | Gold | Diamond | Admin token |
|---|---|---|---|---|---|---|
| Public pages, Track Record, match pages | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Published picks per match day | 3 | 3 | 10 (20 Sat/Sun) | 25 (50) | 40 (80) | — |
| Accumulator builder | preview only | preview only | ✓ up to 10 legs | ✓ | ✓ + Lab | — |
| AI Coach | — | — | 10/day | 30/day | 110/day | — |
| Match audit / slip scan | — | — | 5/day | 20/day | 100/day | — |
| Own Bet Tracker, saved picks, Coach history | — | own only | own only | own only | own only | — |
| Anyone else's private data | — | **never** | **never** | **never** | **never** | via admin endpoints only |
| Change tiers, grant trials, send campaigns | — | — | — | — | — | ✓ |
| Business totals (`/admin/stats`) | — | — | — | — | — | ✓ |

**Private records are scoped to the verified email.** Tracker bets, saved picks, slips and Coach
conversations are read and written `WHERE email = <verified email>`. Tested 24 Nov 2026 from outside:
`/tracker?email=someone@…` and `/coach/conversations?email=…` without a token both return **401**.

**Paid AI features are checked twice.** The Next.js route checks the session, then the API checks
the tier and quota (`/quota/check`) before the AI provider is called.

## 4. Admin access

- One shared secret (`ADMIN_TOKEN`), held in Railway and Vercel. Whoever holds it can change any
  reader's tier.
- Admin endpoints: `/admin/set_tier`, `/admin/grant_trial`, `/admin/reconcile_renewal`,
  `/admin/stats`, `/admin/announcements`, campaign senders, refresh and sweeps. All return 401
  without the token (tested 24 Nov: `set_tier` with a wrong token → 401, `stats` → 401).
- Production read-only SQL for the owner goes through `~/.claude/bin/bankerai-ro-sql` (SELECT only).

**Open:**
- ~~No admin audit log (A-7).~~ Since 24 Nov 2026 every /admin/ request is recorded in `admin_audit_log`
  (refused ones too), readable at `GET /admin/audit_log` with the admin token.
- The admin token has no rotation record (Checklist S-6).
- 2-factor sign-in on the Vercel, Railway, Supabase, Paystack, GitHub and domain accounts has not
  been confirmed. These accounts can change everything above (Checklist A-1).
