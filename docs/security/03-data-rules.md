# 3 — Data rules

**Owner:** 999 E.EMPIRE LIMITED (RC 7102897), data controller · **Written:** 24 Nov 2026 · **Status:** DRAFT for legal review in each country below · **Review:** every 6 months, and before launching in any new country.

What client information BankerAI keeps, how it is processed, where it goes, and when it is deleted.
The public version is the Privacy Policy at `/privacy` (`web/app/privacy/page.tsx`); this document is
the internal record behind it and must not contradict it.

> **This is not legal advice.** The country sections summarise each law as we understand it and list
> what to confirm with a lawyer licensed in that country before relying on them.

---

## 1. What we keep (data inventory)

Counts are from production on 24 Nov 2026 (read-only, totals only).

| Data | Table(s) | Why | Who it is about |
|---|---|---|---|
| Email address | `users.email`, Supabase `auth.users` | Account, sign-in, receipts | every account (332 rows) |
| Password | Supabase only, one-way hash | Optional sign-in method | readers who chose one |
| Name, WhatsApp number, state | `users.name`, `users.whatsapp`, `users.state` | **Legacy waitlist form (Jul–Aug 2026).** No screen collects them, and the endpoint was retired on 24 Nov 2026. | 12 names, 2 WhatsApp numbers, 2 states |
| Country | `users.country` | Defaults to "NG" for every row; not asked | all rows |
| Plan, renewal, payment references | `users.tier`, `users.paystack_*`, `payment_transactions`, `payment_intents`, `crypto_payments`, `founding_price_locks` | Deliver the paid plan; accounting | paying readers |
| Card / bank details | **Never held.** Paystack only. | — | — |
| Crypto wallet keys | **Never held.** CryptAPI deposit address and transaction id only. | — | — |
| Preferences | `users.favourite_*`, `preferred_markets`, `risk_tolerance` | Personalisation | readers who set them |
| Email choices | `users.*_enabled`, `notification_deliveries` | Consent record, avoid duplicate sends | opted-in readers |
| Unfinished sign-up reminder | Read from Supabase `auth.users` (unconfirmed, code asked for 24–72 hours ago); one `notification_deliveries` row (kind `finish_signup`) per address emailed | One reminder, ever, to finish a sign-up the person started; the row keeps "only reminder" true. `nigeria/finish_signup_suppressed.txt` holds SHA-256 hashes (no addresses) of the 119 people emailed on 23 Nov 2026, who were promised no further mail | people who asked for a code and never entered it (since 27 Nov 2026) |
| Activity | `users.last_active_at`, `analytics_events` (event type, small JSON, time) | Product analytics, avoid emailing active readers | signed-in readers |
| Bet Tracker | `tracked_bets`, `tracked_bet_events`, `tracker_profiles` | The reader's own private record (stakes, prices, notes, bankroll) | readers who use it |
| Coach conversations | `coach_conversations` | Continue a chat on another device | readers who save them |
| Saved picks and slips | `saved_picks`, `accumulator_slips` | The reader's own record | readers who save |
| Referrals and partner links | `referrals`, `partner_attributions`, `partner_conversions` | Referral rewards; paying partners on results | referred / partner-linked readers |
| Feedback | `feedback` (+ Formspree email) | Support | anyone who sends it |
| Usage counters | `prediction_usage_*`, `event_quota_days` | Daily allowances | signed-in email, or a **salted hash** of the IP for signed-out visitors |
| Slip screenshots, voice notes, Coach/Guide questions | Sent to the AI processor for one request; **not stored** by BankerAI (Coach messages only if the reader saves the conversation) | Provide the answer | users of AI features |
| Page analytics | Vercel Web Analytics / Speed Insights | Aggregate traffic and speed; no advertising cookies | all visitors |
| Raw IP addresses | **Not stored** by BankerAI | — | — |

We do not collect ID cards, BVN, bank accounts, precise location, or anything about children. The
service is 18+.

## 2. How it is processed, and by whom

| Processor | What it receives | Where it runs | Purpose |
|---|---|---|---|
| Supabase (auth) | email, password hash, sign-in events | EU — `eu-central-1` (Frankfurt) | Authentication |
| Railway (API + Postgres) | everything in §1 | **United States — `us-east4` (Virginia)**, confirmed 24 Nov 2026 | Application and database |
| Vercel (website) | requests, page analytics | EU — `fra1` (Frankfurt) for functions; global CDN | Hosting |
| Paystack | email, plan, amount; card data entered on Paystack's page | Nigeria | Naira payments |
| CryptAPI | deposit address, amount | outside Nigeria | USDT payments |
| Brevo | email address, email content | EU (France) | Transactional and opted-in email |
| Formspree | feedback text, optional email | US | Feedback delivery |
| Anthropic, OpenAI | the question, audio or image submitted; **no account identity** | US | AI features on request |

**Cross-border transfer.** Almost all personal data is stored or processed outside Nigeria (EU and
US). Every law below restricts sending personal data abroad unless the destination is adequate or
there are safeguards (contract clauses, consent, necessity for the contract). **Action:** keep a signed
data processing agreement (DPA) for each processor above, and record the transfer basis in this
table (Checklist D-4).

**Lawful basis (Nigeria NDPA s.25 and equivalents):**
- Contract: account, picks, payments, tracker, Coach history.
- Legal obligation: payment records kept for accounting.
- Consent: weekly and favourite-match emails (off by default, switchable in Notifications).
- Legitimate interest: security, rate limiting, abuse prevention, aggregate analytics.
- Steps the person asked for before a contract: the single "finish signing up" reminder
  (`nigeria/finish_signup.py`). It is about the sign-up they started, carries no offer, and is sent
  once per address.

## 3. When it is deleted

### What happens today

| Trigger | What happens | Evidence |
|---|---|---|
| Reader deletes the account (Settings page or `DELETE /account`) | Recurring charge cancelled first. Saved picks, slips, tracker, Coach conversations, usage counters and email delivery records **deleted**. Analytics, feedback, referrals and partner rows **kept with the email replaced** by `deleted:<keyed hash>`. Payment rows kept with the same replacement for accounting. Supabase identity deleted last. | `delete_user_account()` in `nigeria/db.py`; `api/main.py` `/account` |
| Reader deletes one tracker bet, saved pick or Coach conversation | That row is deleted | `DELETE /tracker/bets/{id}`, `/saved-picks/{id}`, `/coach/conversations/{id}` |
| Slip image / voice note | Not stored after the request | `web/app/api/slip-scan`, `transcribe` |
| Checkout idempotency keys | Expire automatically | `nigeria/db.py` |
| Unpaid account unused for 24 months | Warning email, then deleted 30 days later the same way as a reader's own deletion (incl. the sign-in identity); any sign-in cancels it. Paid accounts are never auto-deleted | `nigeria/data_retention.py` (daily, since 24 Nov 2026) |
| Analytics events | Email removed after 13 months; the row stays for totals | same |
| Feedback | Deleted after 24 months | same |
| Payment records | Deleted 7 years after the transaction | same |
| Legacy name / WhatsApp / state | Cleared | same |

### Gaps

1. ~~**No time limit on inactive accounts or analytics.**~~ Fixed 24 Nov 2026: the owner approved the
   schedule above and `nigeria/data_retention.py` applies it daily (Checklist D-2).
2. ~~**The deletion tombstone was pseudonymous.**~~ Fixed 24 Nov 2026: it was an **unsalted** SHA-256 of
   the email, which anyone who knew the address could recompute. It is now an HMAC keyed with a
   server secret, so only BankerAI can link it (Checklist D-3). No account had been deleted before
   the change, so there were no old tombstones to convert.
3. **The privacy policy said "there is no password"** until 24 Nov 2026 (fixed in `e21a9f0`). It still
   does not mention the legacy name/WhatsApp fields; clearing them (gap 1) removes the need.

## 4. Readers' rights and how we answer

Readers can ask for access, correction, deletion, restriction, objection, portability, and withdrawal
of consent by emailing the support address with the subject "Data protection request" (policy §4).

| Request | How it is done today |
|---|---|
| Deletion | Self-serve in website Settings and, since 24 Nov 2026, in the Android app's Settings (both complete), or by email. |
| Withdraw email consent | Self-serve on the Notifications page |
| Access / portability | **Manual:** owner runs read-only SQL for that email. No export button yet (Checklist D-5). |
| Correction | Email change is not self-serve; owner edits |

Record each request (date received, type, date answered) in a simple log. Most of the laws below set a
deadline of about **one month** to respond (Checklist D-6).

## 5. Personal data breaches

If personal data is exposed, lost or changed without permission:
1. Contain it (rotate keys, revoke sessions, take the route offline).
2. Record what, when, how many people and which countries.
3. Notify the regulator(s) within the deadline for each affected country (table below). The strictest
   is **72 hours** (Nigeria, Kenya).
4. Tell affected readers when there is a real risk to them.
5. Write up the cause and fix in `docs/audits/`.

## 6. Country by country

BankerAI is operated from Nigeria and markets to Ghana, Kenya, Uganda and South Africa through
`/gh`, `/ke`, `/ug` and `/za`. A law applies when we process data of people in that country, wherever
our servers are.

| | Nigeria | Ghana | Kenya | Uganda | South Africa |
|---|---|---|---|---|---|
| **Law** | Nigeria Data Protection Act 2023 (NDPA), with the NDPC General Application and Implementation Directive 2025 | Data Protection Act 2012 (Act 843) | Data Protection Act 2019, with the 2021 Regulations | Data Protection and Privacy Act 2019, with the 2021 Regulations | Protection of Personal Information Act 2013 (POPIA) |
| **Regulator** | Nigeria Data Protection Commission (NDPC) | Data Protection Commission (DPC) | Office of the Data Protection Commissioner (ODPC) | Personal Data Protection Office (PDPO, under NITA-U) | Information Regulator |
| **Register with them?** | Yes if BankerAI is a "data controller of major importance" (thresholds set by the NDPC); file annual compliance returns | Yes, data controllers must register (renewable) | Yes, data controllers and processors above the thresholds in the 2021 Registration Regulations | Yes, anyone collecting or processing personal data must register | Register an Information Officer (the owner by default) |
| **Breach notice** | NDPC within 72 hours; readers if high risk | Commission and readers as soon as reasonably practicable | ODPC within 72 hours; readers if high risk | PDPO immediately | Regulator and readers as soon as reasonably possible |
| **Sending data abroad** | Only to adequate countries or with safeguards / consent | Restricted; follow DPC guidance | Only with proof of safeguards, or consent | Only where the destination gives equivalent protection, or consent | Only with adequate protection, consent, or contract necessity |
| **Marketing email** | Consent; easy opt-out | Consent; opt-out | Consent; opt-out | Consent; opt-out | Opt-in consent for electronic marketing (POPIA s.69) |
| **Data protection officer** | Required for a controller of major importance | Not required by default | Required in some cases (large-scale or sensitive processing) | Required for many registrants | Information Officer (owner) |
| **Ask a lawyer to confirm** | Whether BankerAI meets the "major importance" threshold; the audit-return tier; EU/US transfer basis | Registration fee and timing | Whether BankerAI is above the registration threshold; DPIA need for profiling | Registration category and fee | Prior authorisation need for profiling, if any |

**Also consider:** the UK and EU GDPR would apply if BankerAI starts marketing to people in the UK or
EU. Not in scope today.

**Betting-related content.** BankerAI publishes predictions and takes no bets. Each country also
regulates gambling advertising separately from data protection. That is out of scope here but should
be part of the same legal review.

## 7. Owner actions this document depends on

See [05-launch-checklist.md](05-launch-checklist.md), section D. In short:
1. ~~Confirm the Railway database region.~~ Done 24 Nov: `us-east4` (USA).
2. ~~Decide and approve the retention schedule in §3.~~ Approved and built 24 Nov 2026.
3. Get a country review from a lawyer in each market (NDPC registration status first).
4. Collect signed DPAs from Supabase, Railway, Vercel, Paystack, Brevo, Formspree, Anthropic and OpenAI.
