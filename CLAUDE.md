# BankerAI — CLAUDE.md

> **Working method — use the `fable-playbook` skill on every task.** Load it at the start of
> any task, whatever its size, before the first edit or command
> (`.claude/skills/fable-playbook/SKILL.md`). It covers planning before starting, breaking work
> into checkable steps, verifying before reporting done, and the mistakes to watch for. This
> file decides what is allowed; the playbook decides how to work inside it. Where they
> conflict, this file wins.

## 1. Overview

BankerAI is a football-prediction service for the Nigerian market. A statistical model prices
every market on an upcoming fixture — 1X2, double chance, both teams to score, over/under,
Asian handicap, correct score — **publishes the selection before kickoff**, and grades it
afterwards against the real result. The published record shows wins *and* losses.

Free readers get a daily allowance; paid tiers get more picks, every market, and an
accumulator builder that reports a correlation-adjusted hit chance rather than the flattering
product of the odds.

**BankerAI is not a bookmaker.** It takes no bets, holds no stakes and settles nothing. It
sells information about football, and the only thing that makes that information worth paying
for is that the record behind it is complete and checkable.

### The three rules that are the product

Any change that softens one of these is a rejected change, however good the reason sounds.

1. **Never publish a number that is not computed from settled picks.** No hit rate, ROI,
   streak or "last 30 days" figure may be rendered, tweeted, put in an ad, or written into
   marketing copy unless it comes from rows in `picks_history` with `correct IS NOT NULL`.
   If a figure cannot be reconstructed from settled picks, it does not get published — point
   at the live Track Record page instead. **ROI is currently not computable at all:** only 3
   of ~1,950 settled picks carry a bookmaker price, so accuracy is the only honest claim.
2. **Nothing is shown that is not on the record.** A pick a reader sees was written to
   `picks_history` before kickoff, under a date and a price, and will be graded. The
   accumulator pool is the one deliberate exception and it has its own audit table
   (`served_pool_picks`) — it is never written into `picks_history`, because that table is the
   denominator of a published hit rate.
3. **The server decides money and entitlement.** The browser sends a plan id, never an
   amount; a tier comes from a verified Supabase token, never from a request body. Every
   payment path re-validates the settled amount before granting anything.

**If a feature request implies breaking one of these, push back before writing code.**

### The recurring bug class — read this before touching picks

Four separate production bugs in this repo have been the same mistake:

> **A correct filter applied to a sample that had already been chosen for a different reason.**

The confidence floor, the risk band, the kicked-off filter and the eligibility filter were each
applied *after* the tier cap had already truncated the list. The filter worked perfectly on the
three rows it was handed, the page went empty, and the filter looked broken because it was
being asked to work on a sample selected by something else.

**Filter first, cap last. Always.** The cap exists to limit how many *qualifying* picks a tier
sees, not to choose which picks get considered. `tests/test_picks_pool_ordering.py` and
`tests/test_picks_confidence.py` pin this; do not reorder around them.

### The second recurring bug class — one surface is never the whole change

Prices render in four places. Payments grant access through two paths. Picks are served by two
endpoints. Every time something was fixed in one and not its twin, a user found the other:

- risk band fixed on `/picks`, missing on `/picks/pool`
- amount check added to the webhook, missing on `/subscribe/verify`
- founding prices wired to `/pricing`, left hardcoded on the homepage
- league counts meaning three different things on three pages

**Before finishing any change, ask which other surface renders the same fact.** Use
`graphify affected "<symbol>"` (§2) — that is exactly what it is for.

---

## 2. Graphify first — read the graph before reading code

**Before any code read, search or edit, query the code graph.** It answers structural
questions in hundreds of tokens that would otherwise cost tens of thousands in file reads, and
it is a local tree-sitter AST index with no LLM call and no network.

```bash
graphify update .                      # build / refresh the graph (no LLM, ~30s on this repo)
graphify query "how are picks graded" --budget 2000
graphify explain "rank_diverse_pool"   # a symbol and its neighbours
graphify affected "TIER_PICK_LIMIT"    # reverse traversal: what breaks if I change this
graphify path "subscribe_checkout" "record_pick"
graphify god-nodes --top 10            # architectural hubs
```

The graph lives in `graphify-out/graph.json` and is **gitignored** — it is generated, not
source. Current size: ~2,850 nodes, ~6,000 edges across `api/`, `club/`, `nigeria/`, `web/`,
`mobile/` and `tests/`.

**The working order:**

1. `graphify query` or `explain` to find the symbols and files that matter
2. `graphify affected` on anything you intend to change, to find the other surface
3. **Then** open only the files the graph named, and read only the relevant ranges
4. `graphify update .` after a refactor that adds or deletes symbols

**What the graph is not.** It is a map, not the territory. It tells you where a symbol lives
and what touches it; it does not tell you what the code does, and it is stale the moment you
edit. Never quote it as evidence that code behaves a certain way — open the file and read the
lines before making a claim about behaviour, and never edit a file you have only seen through
the graph.

**Setup.** `pip install graphifyy` (or `uv tool install graphifyy`), then `graphify install`
to register the skill with the assistant. The binary lands in
`~/Library/Python/3.13/bin` on this machine, which may not be on `PATH`.

---

## 3. Build & Development Commands

```bash
# Backend (FastAPI)
uvicorn api.main:app --reload            # local API on :8000
python3 -m pytest -q                     # the whole suite (12 files)
python3 -m pytest tests/test_x.py -q     # one file

# Frontend (Next.js) — from web/
npm run dev
npm run build
npx tsc --noEmit                         # typecheck
npx next build                           # the real gate

# Model + data
python3 -m club.scrape_data              # refresh league CSVs
python3 -m club.build_features           # rebuild feature tables
python3 -m nigeria.refresh               # daily: fixtures, picks, grading, void sweep
python3 -m nigeria.fpl_fetch             # injury/availability snapshot
```

**`| head` lies about exit status.** `npx tsc --noEmit | head -5; echo $?` reports *head's*
status, not the compiler's. Redirect to a file and check `$?`, or the gate is theatre.

### Retraining — the order is not optional

```bash
python3 -m club.scrape_data        # 1. results   (current season is re-downloaded)
python3 -m club.cross_league_priors  # 2. priors  -> club/data/global_team_elos.json
python3 -m club.build_features     # 3. features  (READS the priors from step 2)
python3 -m club.train              # 4. models
```

**Step 3 reads step 2's output.** Roughly 30–36 teams per league are cold-start
and inherit their rating from `global_team_elos.json` rather than from their own
match history — about 1,300 inheritances across the 35 leagues. Build features
before rebuilding the priors and every one of those teams is trained on a
stale rating, silently: nothing errors, the artefacts all look fresh, and the
predictions are simply wrong. This was done in the wrong order on 2026-09-22
and the whole pass had to be discarded and redone.

Before retraining, confirm the six pinned ML versions still match
(`numpy`, `pandas`, `scipy`, `scikit-learn`, `xgboost`, `joblib`) — artefacts
must deserialise identically. Snapshot a handful of predictions first and diff
them after, so the change is observed rather than assumed.

---

## 4. Tech Stack

Prefer boring. No ORM, no state library, no queue until something measured demands one.

| Area | Choice | Notes |
|---|---|---|
| API | **FastAPI** + Uvicorn, Pydantic v2 | `uvicorn api.main:app`, 43 routes, OpenAPI 3.1 |
| API hosting | **Railway** | **auto-deploys on push to `main`** |
| Web | **Next.js ^15** App Router, **React ^18.3**, TypeScript ^5.6 strict | Server Components by default |
| Web hosting | **Vercel** | **does NOT auto-deploy — run `vercel deploy --prod --yes` from `web/`** |
| Database | **Postgres** (Railway) via `psycopg` 3; SQLite locally and in tests | one `nigeria/db.py` speaks both dialects |
| Auth | **Supabase** email OTP | token verified server-side against `/auth/v1/user`; never hand-roll sessions |
| Payments | **Paystack** (Naira) + **CryptAPI** (USDT-TRC20) | see §5 |
| Styling | Tailwind ^3.4 | design tokens in `web/app/globals.css` |
| Model | scikit-learn **1.8.0**, XGBoost **3.2.0**, LightGBM, scipy, pandas, numpy | **pinned exactly, never floored** |
| Tests | pytest + FastAPI `TestClient` on SQLite | 169 passing |
| E2E / visual | Playwright (dev dependency) | used for layout verification |
| Analytics | Vercel Analytics + Speed Insights | no Google tag installed |

**The ML pins are a correctness boundary, not tidiness.** They were floors until production
drifted to scikit-learn 1.9.0 while the `.joblib` artefacts had been pickled under 1.8.0, and
the API logged `InconsistentVersionWarning` on every boot. Nothing downstream verifies that a
model deserialised under a different library still produces the numbers it was validated on,
and the Track Record publishes whatever comes out. **Upgrading is deliberate: bump the pin,
retrain, re-export, diff the predictions.**

---

## 5. File Structure & Core Files

```
api/main.py            the entire FastAPI surface — routes, tier gating, payments, webhooks
api/requirements.txt   what Railway installs; the ML pins live here

club/                  the model and its data
  predict.py           predict_match() — the single prediction entry point
  top_picks.py         rank_top_picks / rank_multi_market / rank_diverse_pool
  multi_market_picks.py _extract_markets() — every viable selection per fixture
  cross_league.py      Elo across leagues, UEFA competitions, European fixtures
  build_features.py    feature tables from league CSVs
  scrape_data.py       football-data.co.uk ingest
  leagues.py           LEAGUES registry
  data/<CODE>/         per-league CSVs + fixtures.csv

nigeria/               product logic
  db.py                schema (both dialects), migrations, every query
  pricing.py           THE source of truth for what anything costs
  paystack.py          plan codes, amounts, transaction init
  cryptapi.py          USDT chain config, minimums
  refresh.py           daily job: fixtures, picks, grading, void sweep
  email.py             Brevo transactional mail
  config.py            TIERS — picks_per_day per tier, the allowance authority

web/                   Next.js app
  app/                 routes; HomeClient.tsx, picks/, accumulator/, pricing/, subscribe/
  lib/pricing.ts       types + formatters + snapshot fetch (NOT a price table)
  lib/tiers.ts         labels, allowances, feature copy — prices here are fallbacks only
  lib/api.ts           client API surface
  lib/serverApi.ts     server-side reads for first paint

mobile/                React Native app (separate surface, same API)
tests/                 pytest suites
```

### Data model — the tables that matter

```
users              email, tier, tier_expires_at, paystack_*, locked_price_naira,
                   founding_member, referral_code, risk_tolerance,
                   favourite_leagues, favourite_teams, preferred_markets,
                   preferences_updated_at
picks_history      match_date, league, home, away, pick_label, pick_team, pick_prob,
                   confidence, fair_odds, book_odds, market, selection, reasons,
                   actual_h, actual_a, actual_cards, actual_ht_*, correct, voided,
                   void_reason, created_at
                   UNIQUE(match_date, league, home, away, pick_label)
served_pool_picks  what /picks/pool served — audit only, never a hit-rate denominator
accumulator_slips  legs JSON, combined odds, won  — a slip is ONE bet, not N picks
tracked_bets       private account-owned prices, stakes and outcomes — never model performance
tracked_bet_events audit trail for tracker settlement changes
tracker_profiles   private account-owned bankroll setting
coach_conversations private account-owned saved Coach messages and match context
sport_events       provider-neutral basketball and tennis event identities + final results
sport_predictions  immutable pre-event shadow predictions for sports under validation
crypto_payments    id, email, tier, coin, deposit_address, expected_amount, nonce, status
analytics_events   user_email, event_type, event_data
```

**`picks_history` is the ledger.** The uniqueness key includes `match_date`, which is why a
rescheduled fixture republishes as a *new row* and orphans the original — handled by
`void_unresolvable()` case 3, not by deletion.

**Voiding, not deleting.** A pick that can never be graded is marked `voided=1` with a reason.
Voided picks leave the pending queue and the track record counting as **neither win nor loss**.
Recording a postponement as a loss understates the model; recording it as a win flatters it.
It did not happen.

**New sports start in shadow mode.** Football continues to publish only through
`picks_history`. Basketball and tennis use `sport_events` and `sport_predictions` while they
are under validation, and their rows are not served by a public endpoint. A sport is not made
live until it has a licensed real feed, sport-specific grading rules, an immutable settled
sample and an explicit launch review. Never combine accuracy or other performance statistics
across sports.

**A graded pick is never voided.** `void_unresolvable()` clears a stale flag rather than
discarding a grade — 102 cards picks were voided as "no data to settle" before the bookings
columns existed, then graded properly once the feed arrived.

### Tier allowances

`nigeria/config.py::TIERS` is the authority: Free 3, Silver 10, Gold 25, Diamond 40 picks/day.
`api/main.py::TIER_PICK_LIMIT` derives from it. `web/lib/tiers.ts` mirrors it for copy.
**A card must never advertise an allowance the server refuses** — `tests/test_founding_pricing.py`
pins the two together.

---

## 6. Pricing, payments and entitlement

### Prices live in Python

`nigeria/pricing.py` is the source of truth because it is the module that decides what Paystack
is told to charge. `web/lib/pricing.ts` holds **types, formatters and a snapshot fetch — no
price table.** A second table in the browser is free to drift, and then the page advertises one
number while checkout bills another.

- List: Silver ₦3,000 · Gold ₦7,000 · Diamond ₦15,000
- Founding: Silver ₦1,500 · Gold ₦3,500 · Diamond ₦10,000, while fewer than 500 paid
  subscriptions have ever existed
- Surfaces render `GET /pricing`; the caller's real price comes from authenticated
  `GET /pricing/quote`

**Grandfathering is storage, not arithmetic.** `locked_price_naira` is written once, at first
payment, guarded by `WHERE locked_price_naira IS NULL` in SQL so two racing webhooks cannot both
claim to be first. Recompute it and every founding member is silently re-priced the moment the
500th signup lands.

**The spot count is "rows that have ever paid"** — `locked_price_naira IS NOT NULL`. Counting
current paid tiers is wrong twice over: the expiry sweep drops a lapsed member to free (handing
back a spot that was used), and an admin-granted trial consumes one that was never bought.

**The count is never published.** `/pricing` returns `cap`, `founding_open` and `plans` only.
"485 of 500 spots left" is one subtraction from announcing how many customers the business has.
It lives behind `/admin/stats`.

### Amount validation is a floor, not an equality

Paystack's "pass transaction fee to customer" is on, so the settled amount is the plan price
**plus** the fee — ₦10,253 for a ₦10,000 Diamond. An exact-match check rejected every real
payment for a day and left customers charged and on the free tier. `is_acceptable_amount()`
requires *at least* the lower of the plan's two prices; `price_paid_at()` maps the charge back
to a real price so the locked rate is never the fee-inclusive figure.

### Paystack plan codes carry their own amount

A transaction carrying a `plan` bills that plan's price and **ignores `amount`**. This is why:

- the recurring path cannot be re-priced without a *second* plan per tier
  (`PAYSTACK_PLAN_*_LIST`, currently unset — checkout returns 503 rather than under-charging)
- the one-off path (`recurring=False`) is the only way to offer bank transfer and USSD, since
  Paystack allows only card for subscriptions
- founding members are grandfathered by Paystack itself: an existing subscription keeps
  billing against the plan it was created on

### USDT has a per-chain minimum

CryptAPI enforces a minimum transaction. On `trc20/usdt` it is **10 USDT** with a ~12.90
network fee, so Silver ($2) and Gold ($5) could never settle — eight payment attempts by six
users sat pending forever. `unpayable_reason()` refuses at checkout rather than issuing a dead
address, and **fails open** if CryptAPI is unreachable.

---

## 7. Coding Conventions

### Python

- Business logic in `nigeria/` and `club/`, not in route handlers.
- `nigeria/db.py` speaks SQLite **and** Postgres. Every query needs both dialects; `?` vs `%s`
  is handled by the placeholder variable, not by string luck.
- **Never put a semicolon in a SQL comment.** `_PgConn.executescript` splits on `;`; a prose
  comment containing one was handed to Postgres as a statement and killed the container at
  boot. `_split_sql_statements()` is now comment- and quote-aware, and there is a test.
- Schema changes go in the `migrations` list in `_run_migrations()` — column existence is read
  first, because `ADD COLUMN IF NOT EXISTS` still takes an `AccessExclusiveLock` and two
  replicas booting at once will deadlock.
- Fail loudly on the server, plainly on the client. **Never swallow an upstream error into an
  empty list** — `except Exception: return []` turned a feed's 400 into "there is no European
  football on" for a fortnight.

### TypeScript / React

- Server Components by default; `'use client'` only where there is interaction.
- **Every hook above every early return.** The subscribe page returned early in three places
  and had hooks below them; when `useInstalledApp()` resolved, the hook count changed between
  renders and React threw. Every upgrade attempt from the Android app hit the error boundary
  for four days. `npm run lint` is **not configured** — `react-hooks/rules-of-hooks` would
  have caught it, and installing ESLint is an open task.
- A module imported by a Server Component must not contain `useEffect`. Client hooks live in
  their own file (`lib/usePricing.ts`), not beside the server fetch.
- Flex scroll containers need `min-h-0`. A flex child defaults to `min-height:auto` and refuses
  to shrink below its content, which is why a scroll area overflows instead of scrolling.
- No `any`, no `@ts-ignore`, no `!` on network data.

### Controls — every filter, picker and pager comes from one place

**`web/components/ui/` is the only source of interactive controls.** Before
building any filter, dropdown, calendar, date field, time field, segmented
control or pager, import the template. Do not hand-roll one, and do not style
a native element to look like one.

```ts
import { Select, FilterChips, DatePicker, TimePicker, Calendar, Pagination } from "@/components/ui";
```

| Need | Use | Not |
|---|---|---|
| Choose one of many | `Select` | `<select>` |
| Choose one of ≤5, all visible | `FilterChips` | a row of hand-styled buttons |
| A date | `DatePicker` | `<input type="date">` |
| A time | `TimePicker` | `<input type="time">` |
| A month grid | `Calendar` | a date library |
| A long list | `Pagination` | "show all", infinite scroll |

**Never a native `<select>`, `<input type="date">` or `<input type="time">`.**
Mobile browsers draw their own control for all three and ignore the stylesheet,
so on the device most of this audience uses, a system-grey sheet opens in the
middle of a dark ledger. A native select also cannot show a check against the
current value or a hint beside an option, which is what makes a filter readable
at a glance.

**If a control needs a value the tokens do not have, add it to
`components/ui/tokens.ts`** rather than inlining it. Every spacing, radius,
height, focus ring and hover state resolves to a token there, so one edit moves
the whole system. An inline one-off is how a design system stops being one.

**A new control must be keyboard-operable before it ships.** The templates
implement the listbox pattern properly — roving focus, type-to-jump, Home/End,
Escape, focus returned to the trigger. A custom control that cannot be driven
from a keyboard is worse than the native one it replaced, because it looks
finished.

**Pagination, not "show all", on any list that can exceed about 50 rows.** A
reader auditing a record needs to return to the same place; "show all" both
lays out thousands of unread rows and loses their position. Reset to page 1
whenever the filtered set changes, or someone on page 40 who narrows a filter
lands on a page that no longer exists and reads the empty table as "no picks".

### Counting competitions

`/leagues` returns 38 rows: **35 domestic leagues and 3 UEFA competitions**, with
the international codes joining as they grade. "League" is not a safe noun for
that total.

- A **league** figure uses `domesticLeagueCount()` from `lib/api.ts`, which
  excludes the UEFA codes. This is the number in marketing copy and metadata: 35.
- A **total over everything in the record** — a filter list, a coverage count —
  is called **competitions**, never leagues.
- `SUPPORTED_LEAGUES` (35) is the static marketing constant and must agree with
  `domesticLeagueCount()`.

This shipped three times: the homepage said 38, the picks page 33 and the track
record 38, each correct about something and none agreeing.
`tests/test_league_counting.py` fails the build if a raw count is labelled
"leagues" again, and the guard was verified by re-introducing the bug.

### Security invariants

- **Entitlement comes from a verified token.** `caller_identity()` returns a tier only for a
  verified Supabase email. An unverified email is ignored — the failure mode is the free slate,
  never someone else's paid one.
- **Payment endpoints prove ownership.** `_require_payment_owner()` on checkout, verify and
  crypto checkout; Paystack's own customer email is checked against the authenticated account.
- **Never store or log a raw IP.** Rate limiting uses a salted one-way hash.
- Webhooks are HMAC-verified before anything is read from them. Metadata echoed back by a
  provider is *data*, validated against our own enum — never trusted.
- Admin endpoints check `ADMIN_TOKEN` and return 401; a missing token is a 500, not a bypass.
- Secrets in Railway/Vercel env vars. Only `NEXT_PUBLIC_*` values are public — the Supabase
  publishable key, never the service role key.

### Copy and claims

- Report; never console or congratulate. "Lost", not "unlucky".
- **Use the alias "Steady Manny" in demo, seed and mock data.** Never the real name.
- Marketing copy quotes settled-pick counts, not percentages that will drift between the day it
  was written and the day it is read.
- Tier copy must not advertise features that do not exist. Telegram VIP, WhatsApp VIP group and
  the Diamond refund guarantee are **known-false** copy awaiting removal or implementation.

---

## 8. Workflow

### Before you finish

```bash
python3 -m pytest -q                         # must be green
cd web && npx tsc --noEmit                   # check the real exit code
cd web && npx next build                     # the gate
```

### Deploying

- **Railway auto-deploys on push to `main`.** Watch it: `railway deployment list`.
- **Vercel does not.** Run `vercel deploy --prod --yes` from the repository
  root every time. The root deployment context is required because the web and
  mobile clients share contracts from `shared/`.
- A failed Railway deploy leaves the **previous** build serving, so the site looks fine while
  your change is not live. Verify the change itself against production, not just the status.
- **Deploy the web before the API when the API adds a requirement the client must satisfy**
  (a new header, a new field). The old backend ignores an extra header; a new backend rejects
  a client that does not send one.

### Verifying

**A passing test is not a deployed behaviour.** Check the live thing:

```bash
curl -s https://bankerai-production.up.railway.app/pricing | python3 -m json.tool
curl -s https://bankerai.ng/pricing | grep -o "Founding −[0-9]*%"
```

And check your own verification command before believing a null result — a zero-row answer has
been a broken shell loop (zsh does not word-split unquoted expansions) more than once.

### Git

- Commit task-scoped files; push to `origin/main`. No branch or PR unless asked.
- **Never append `Co-Authored-By` trailers to commits or PR bodies.**
- Commit messages explain *why the old behaviour was wrong*, with the measurement that proved
  it. The bodies in this repo's history are the incident record.

---

## 9. Approved scope — international fixtures

Decided, not yet built. During international breaks, 10 of 21 days carry ≤1 domestic fixture,
and 222 international fixtures cover 8 of those days.

**Option A — build a national-team Elo.** The stored ledger holds completed
internationals and is topped up from the public-domain martj42/international_results list. Ratings live in their **own pool,
never mixed with club Elo** — Elo is zero-sum within a closed pool, which is exactly why
cross-league comparison needed calibrated offsets in `cross_league.py`.

**Option B — rate on friendlies, do not publish picks on them.** 1,187 of those 2,189 are
friendlies. They are real results and useful for rating, but rotation and dead rubbers make
them genuinely unpredictable, and publishing picks on them drags the hit rate for the least
meaningful football on the calendar.

Open decisions: whether international picks enter the published hit rate or are tagged and
sliced; how minnows with thin histories are handled (expect the UEFA behaviour — surface what
can be priced, drop the rest).

---

## 10. Anti-patterns

**Product:**

- **No hit rate, ROI or streak that is not computed from settled picks.** No exceptions for
  marketing.
- **No pick displayed that was not published before kickoff and is not gradable.**
- **No amount or tier accepted from the browser.**
- **No publishing the paid-subscriber count** on any unauthenticated surface.
- **No changing model logic, odds logic, tier names, allowances or prices as a side effect** of
  unrelated work.

**Engineering:**

- **Never cap before filtering.** Filter, then cap.
- **Never fix one surface and stop.** Ask `graphify affected` which other one renders the fact.
- **Never swallow an upstream failure into an empty result.** A dead feed and a quiet weekend
  must not look identical.
- **Never put a `;` in a SQL comment**, and never add a schema statement without checking both
  dialects.
- **Never declare a hook below an early return.**
- **Never trust `| head; echo $?`** as a gate.
- **Never write a price, league count or allowance as a literal** in a component. Read the
  snapshot or the config.
- **Never add a native `<select>`, `<input type="date">` or `<input type="time">`,** and never
  hand-roll a dropdown, calendar or pager. Import from `@/components/ui`.
- **Never inline a control style.** Add the value to `components/ui/tokens.ts` instead.
- **Never delete a row from `picks_history`.** Void it, with a reason.
- **Never edit a file you have only seen through the graph.** Graphify locates; reading decides.
- **Never assume Vercel deployed.** It does not, on its own.
