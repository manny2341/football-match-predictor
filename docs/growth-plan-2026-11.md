# BankerAI growth plan: November 2026

**Goal:** turn more of the ~400 free accounts into paying members and raise monthly revenue from about ₦24,500.
**Written:** 3 November 2026, for the owner (Steady Manny).
**Status:** research and plan only. This document changes no code, prices, Paystack plans or live content, and sends no messages. Every price change, new plan, message, post or payment to a partner below needs the owner's approval first.

**How to read it:** the diagnosis comes first. Each finding is marked **Seen** (in the code, the live site or the public API on 3 Nov 2026) or **Guess** (a hypothesis that the SQL in Appendix A can confirm or kill). Every number that is an assumption is marked *(assumption)*.

---

## 0. The top five, in one paragraph each

1. **Let free users taste Silver for one weekend.** Free accounts never touch the Accumulator builder or the AI Coach, so they are asked to pay for tools they have never seen. The existing `/admin/grant_trial` endpoint can give every free account Silver from Friday to Monday with no new code. Measure who pays within 14 days.
2. **Rewrite the four upgrade prompts.** They say "Auto-renews via Paystack" when checkout actually defaults to a 32-day transfer or USSD payment. They don't show what is locked, and nothing prompts Gold members to move up to Diamond. Gold also carries a "Most popular" badge, but Gold had no subscribers on 1 November.
3. **Add a Week Pass:** ₦500 for 7 days of Silver, ₦1,200 for Gold. Nigerian punters buy data and tips by the week. Competitors' weekly VIP plans cost ₦2,000 to ₦13,500. It reuses the one-off checkout that already exists. **Prices approved by the owner on 3 Nov 2026.** It still needs a small code change.
4. **Onboard new signups instead of telling them they're "on the waitlist".** The welcome email still says "waitlist", and its two versions disagree on the free allowance. After it, a free account gets no further email unless it opts in. Fix the welcome email, add a short activation sequence, invite every signup to the WhatsApp Community and give new accounts 72 hours of Silver.
5. **Make the WhatsApp Community a measured channel.** Tag every link in the daily drop (`?ref=WACOMMUNITY`, which the site already records with no code change). Add two weekly rituals, and grow the Community from 32 members by linking it from the welcome email and the account page.

**Expected effect, honestly:** these moves could plausibly take conversion from about 1.25% (5 of ~400) to 3–5% within 30 days. That would mean roughly 12–20 paying accounts and ₦45,000–₦75,000 a month *(assumption: built from the scenario model in §2.4, not a forecast)*. The SQL in Appendix A sets the real baseline before anything ships.

---

## 1. Diagnosis: where free users stop and why they don't pay

### 1.1 What the free account gets, and what it never sees

| Product | Free | Silver ₦1,500 | Seen where |
|---|---|---|---|
| AI Picks | 3 a day | 10 a day | `nigeria/config.py`, `/tiers` |
| Match Predictor | 5 checks a day, 1X2 market only | 20 a day, 40+ markets | `Predictor.tsx` locked-markets card |
| Accumulator builder | **Locked entirely** | Quick Build + Build Your Own | `accumulator/page.tsx` gate |
| AI Coach | **0 questions** | 10 a day | `LLM_QUOTAS["coach_call"]` in `api/main.py` |

**Seen:** the two most distinctive tools are the accumulator builder, which suits how Nigerians bet, and the AI Coach. A free account can use neither even once. The paywall playbook's first rule is *value before ask*. Here, the ask comes before any value from the paid tools.

**Seen:** the paid tiers mostly sell *more of the same*. Silver is 7 more picks of the same kind. The published picks are mostly short-priced: the median fair odds of the last 500 graded picks (29 Oct–2 Nov) was 1.43, and 63% were at 1.50 or shorter. A casual punter building one slip a day may feel that 3 picks are already enough.

**Guess:** most free accounts are weekend punters with small stakes. They judge value per weekend, not per month, so a monthly plan feels like a commitment even at ₦1,500.

### 1.2 The upgrade moments, as they are today

| Moment | What it says | Problems (Seen) |
|---|---|---|
| AI Picks, after the 3rd pick (`PicksClient.tsx` ~L759) | "4 more picks unlocked with Silver… Upgrade to Silver · ₦1,500/mo. **Cancel anytime. Auto-renews via Paystack.**" | Checkout *defaults* to a one-off 32-day payment by transfer, USSD or card, so the prompt describes the wrong product and puts off prepaid users. It doesn't show *which* picks are locked (league, kickoff). It is the same card every day. |
| Predictor, daily limit (`Predictor.tsx` ~L688) | "You've used all 5 match analyses today… Upgrade to Silver" | Good moment (`predict_limit_hit` is logged). Shows nothing of what Silver would show for *this* match. |
| Predictor, locked markets (`Predictor.tsx` ~L872) | "40+ markets unlocked with Silver", with a list of market names | Shows no preview of even one BTTS or Over/Under number for the match the user just opened. |
| Accumulator gate (`accumulator/page.tsx` ~L391) | "The accumulator builder is a paid feature…" | The user never sees a slip they could have built. The bankers preview above it helps. |
| Gold → Diamond | *None.* `nextTierUp` is `null` for Gold (`PicksClient.tsx` L386–390) | Gold members are never shown Diamond. |

**Seen on the pricing page and home page:**
- Gold has a **"Most popular"** badge (`featured: true` in `web/lib/tiers.ts`). On 1 Nov the paid base was 2 Diamond and 3 Silver, with no Gold. That is an unverified claim on a customer-facing page and should go (see action 8).
- The home page plan cards first render **"Price unavailable"** and only show prices after the browser fetches `/pricing`. I watched it take a few seconds on 3 Nov. On a slow connection, or in a link preview, the visitor sees no price.
- Monthly is the only billing period. Nothing shows the price per week or per day.
- The founding offer is "the first 500 members". With 5 paying accounts this creates no urgency, because the cap is hundreds of payments away. It is honest, but it doesn't help people decide.
- USDT prices are $5 / $10 / $15. At ₦1,346 per $ that is about ₦6,730 / ₦13,460 / ₦20,190, which is 2–4.5× the naira founding price. If that is meant as an international price, fine. A Nigerian who picks USDT pays several times more. **Owner to confirm this is intended.**

### 1.3 Checkout friction

- **Seen:** `/subscribe/[tier]` sends anyone who isn't signed in to `/login` (magic link by email). A visitor who taps "Upgrade" from the WhatsApp drop has to leave the browser, open email and come back before seeing checkout. **Guess:** this step loses a good share of the people who start it. Q6 in Appendix A measures views of `/subscribe` against checkouts started.
- **Seen:** the one-off option (transfer, USSD, card, Google Pay; 32 days) is the default, which is right for Nigeria. The prompts that lead to it don't say so.

### 1.4 Activation and onboarding

- **Seen:** the welcome email (`nigeria/email.py::send_welcome`) has the subject "you're on the list". The body says "You're on the BankerAI waitlist". The HTML version says 5 predictor checks a day and the plain-text version says "1 prediction/day". The product is live, so the first thing a new member reads is out of date and contradicts itself.
- **Seen:** after the welcome email, a free account gets no more email unless it opts into the weekly recap or match-ready alerts (`nigeria/retention.py`, consent-based). There is no activation sequence and no "here's what Silver did this weekend" follow-up.
- **Seen:** the email provider is Brevo's free plan, capped at 300 emails a day *(assumption: from the infrastructure notes of July 2026, so confirm)*. Any new sequence has to fit inside that cap alongside magic-link sign-in emails, which must never be crowded out.
- **Guess:** most signups never come back for a second signed-in day. Q5 measures it.

### 1.5 Referrals

- **Seen:** attribution works. `?ref=CODE` is stored in the browser, sent on the first signed-in request (`/auth/ensure_user`) and written to `users.referred_by` and `referrals`.
- **Seen:** **nothing is rewarded.** `referrals.rewarded` is never set anywhere in the code. The comment in `web/lib/referrals.ts` promises "3 friends → 1-week-Silver unlocks", which was never built. The invite link sits only on `/account` and in the welcome email.
- **Seen:** any `?ref=` value is stored, including one that isn't a member's code. That makes channel tags like `?ref=WACOMMUNITY` or `?ref=PARTNER-X` work today with no code change, as long as the visitor signs up after clicking.

### 1.6 The WhatsApp drop

- **Seen:** `nigeria/whatsapp_drop.py` builds a daily post from the free slate, with yesterday's results (losses included), and emails it to the owner to post. The links in it, `/pricing` and `/track-record`, carry no tag, so no signup or payment can be traced to the Community.
- **Seen:** the Community has 32 members. The site links to it from `/account` (`COMMUNITY_LINK`). The welcome email doesn't mention it.

### 1.7 Renewal and win-back

- **Seen (from the brief):** first-month churn was mostly failed card renewals: 10 customers, 0 recovered. Fixes shipped on 1 Nov: a renewal heads-up, access-ended and win-back emails (`nigeria/renewals.py`), and a transfer/USSD fallback.
- **Seen:** the win-back email asks *why* and links to WhatsApp with a reason pre-filled. That is the right first move. There is no downgrade option (for example Diamond → Silver) and no short re-entry offer such as a Week Pass.

### 1.8 What the record does and doesn't support (internal only)

- **Seen:** `/picks/history` reports 3,572 wins from 5,015 settled picks since 24 Jul 2026. The last 500 graded picks (29 Oct–2 Nov) won 66.2%. The model's average stated chance for those picks was 70.2%, and flat-staked at the model's *own* fair odds they lost 26.3 units (−5.3% a pick). That is before any bookmaker margin. No bookmaker prices are stored for these rows, so real ROI can't be computed.
- **What this means for marketing:** BankerAI must not sell "winning". Every message in this plan sells **speed, tools, transparency and discipline** instead: a second opinion before you stake, fair odds to compare with your bookmaker, a public record with losses kept. That is also the honest gap in the market (§2.1). These figures are for the owner only and are not to be quoted publicly. Public copy points to the Track Record page.

### 1.9 Summary: the likely drop-off points

| Stage | Seen | Guess (to confirm with SQL) |
|---|---|---|
| Visit → signup | Anonymous visitors get 2 checks, then a signup prompt | — |
| Signup → second visit | No onboarding after a stale welcome email | Most accounts never return. Q5 |
| Active → sees value of paid | Coach and builder are locked and never tasted | Upgrade prompts are seen but not acted on. Q6 |
| Prompt → checkout | Prompt describes the wrong payment model and forces a magic-link login | Big loss between `/subscribe` views and checkouts started. Q6, Q7 |
| Checkout → paid | One-off default is right | Card checkouts abandon more than transfer. Q7 |
| Paid → renewed | Failed card renewals, now patched | Q11, Q12 |

---

## 2. Pricing recommendation

### 2.1 The market in naira

Checked 3 Nov 2026 unless stated. ₦1,346 per US$ (official NFEM rate, 3 Nov 2026) and ₦1,790 per £ *(assumption: £1 ≈ $1.33)*.

| Seller | What they sell | Price in naira | Claims on the page | Source |
|---|---|---|---|---|
| **Forebet** | Free predictions, ad-funded | **₦0**. Its FAQ says there are no paid plans or VIP groups | — | [forebet.com/en/faq](https://www.forebet.com/en/faq) (read 3 Nov) |
| **Statarea** | Free predictions and stats, ads, donations, shop | **₦0**. No subscription visible on the home page | — | [statarea.com](https://www.statarea.com/) (read 3 Nov) |
| **AccuratePredict** | Tips and booking-code tools | Basic ₦6,000/week, ₦10,500/month. Premium ₦13,500/week, ₦22,500/month. Also quarterly and annual | "VIP 2-odds daily", "1.3+ odds rollover" | [accuratepredict.com/pricing](https://accuratepredict.com/pricing) |
| **SureToBet** | VIP tips | ₦5,000/week, ₦15,000/month | "100% correct soccer predictions", "sure odds" | [suretobet.com/docs/vip](https://suretobet.com/docs/vip) (page dated Nov 2024) |
| **9jaBetKing** | VIP tips, booking codes, WhatsApp broadcast | ₦10,000 per 15-day "rollover". ₦20,000/month. $20/week ≈ ₦26,900 and $50/month ≈ ₦67,300 via PayPal | "99%" win rate, "minimum ₦25,000 profit per day", "money-back guarantee". Paid by bank transfer to a personal account | [9jabetking.com](https://www.9jabetking.com/) |
| **Bet Genuine** | VIP tips | VIP Monthly ₦7,000, described as saving ₦1,000 against weekly renewal, so about ₦2,000/week *(assumption: inferred)* | "85% Win Rate" in its page title | Search snippet only: the site is behind a bot check, **unverified** ([bet-genuine.ng](https://bet-genuine.ng/)) |
| **Selar seller "VIP 1 Football Predictions"** | Weekly tips subscription | £5.40/week ≈ **₦9,700/week** *(assumption: FX)* | "carefully selected daily tips" | [selar.com/n2r87359i0](https://selar.com/n2r87359i0) |
| Paid Telegram/WhatsApp tipsters (general) | VIP groups | No reliable naira price list found. Prices seen in search were dollar-denominated ($7–$20/week) | Typically "sure odds" | Search, 3 Nov. **Not verified** |
| **BankerAI** | Picks, Predictor, accumulator tools, AI Coach, public record | Silver ₦1,500, Gold ₦3,500, Diamond ₦10,000 a month (founding prices). List prices ₦3,000 / ₦7,000 / ₦15,000 | No win-rate claim. Links to the public record | `GET /pricing` (live) |

Reference points for what a punter spends *(assumptions, from third-party guides)*: MTN 1 GB weekly bundle ≈ ₦800 ([androidpols.com.ng](https://www.androidpols.com.ng/2026/01/mtn-nigeria-weekly-data-plan-prices.html)). National minimum wage ₦70,000/month ([tradingeconomics.com](https://tradingeconomics.com/nigeria/minimum-wages)). Paystack local card fee 1.5% + ₦100, with the ₦100 waived under ₦2,500 and capped at ₦2,000 ([kolonell.com](https://kolonell.com/en/blog/paystack-transaction-fees-breakdown-nigeria-2026); confirm on paystack.com/pricing).

**What the table says:**
1. The **free** competitors (Forebet, Statarea) set the floor for "predictions": ₦0. BankerAI can't charge for predictions alone, so it has to charge for **tools and convenience**: building slips, the Coach, more markets.
2. The **paid** Nigerian tipsters sell **by the week**, at ₦2,000–₦13,500. They sell on certainty claims BankerAI rightly won't make, and some take payment to personal bank accounts.
3. BankerAI is already **3–10× cheaper** than paid tipsters and the **only one** with a graded public record that keeps the losses. The price isn't the barrier. The barriers are the billing *unit* (monthly) and the fact that free users never feel the paid value. Cutting prices further would hit the "$9 trap" (pricing playbook): it attracts the people least likely to stay and makes a later rise harder.

### 2.2 Recommendation

| Decision | Recommendation | Because |
|---|---|---|
| Tiers | **Keep Free / Silver / Gold / Diamond and the allowances.** | 5 payers is far too few data to restructure. Diamond is the tier that actually sells (2 of 5). |
| Monthly prices | **Keep the founding prices** (₦1,500 / ₦3,500 / ₦10,000). Don't discount further. Revisit at 50 paying accounts. | Already the cheapest paid option in the market. The lever is the unit, not the level. |
| **Week Pass (new)** | **Silver Week ₦500, Gold Week ₦1,200, 7 days, one-off (transfer, USSD or card), no auto-renewal.** No Diamond week. After the founding window: Silver Week ₦1,000, Gold Week ₦2,400, about a third of the monthly list price. | Matches prepaid habits and the weekly norm of paid tipsters, at a quarter of their price or less. Priced so that monthly is clearly better value (₦1,500 ≈ 3 weeks for the price of 4.3). Uses the existing one-off checkout, which already grants time-boxed access (32 days), so the code change is a duration and an amount. **₦500 and ₦1,200 approved by the owner, 3 Nov 2026. The after-window prices (₦1,000 / ₦2,400) are not yet approved.** |
| Weekend or day pass | **Not yet.** Test the Week Pass first. If Q7 shows many small one-off payments, try a Weekend Pass (Fri 12:00 → Mon 12:00 Lagos, Silver) at ₦300. | One new product at a time, so the result can be read. Tiny payments add support load. |
| Free trial for new signups | **72 hours of Silver for every new account** (a "reverse trial"), then back to Free. No card asked. | Endowment effect: people value what they've used. The trial and expiry machinery already exists (`tier_expires_at`, daily `sweep-subs` cron). |
| One-off Silver weekend for the existing base | **Yes, once**, using `/admin/grant_trial` (dry run first). | Fastest test of the core diagnosis, with no new code. |
| Founding window | **Add a date to the cap.** Founding rates for anyone who subscribes **by 31 January 2027 or before 500 members, whichever comes first.** Keep the rate locked while subscribed, as today. | "First 500" alone creates no urgency at 5 payers. A real date is honest urgency. Fake countdowns are off the table. **Owner's decision.** |
| Annual or quarterly | **No.** | Prepaid market. Revisit only if Q12 shows monthly renewals working. |
| Price display | Show "**about ₦50 a day**" under Silver, and "₦500 a week" once the Week Pass exists. | Mental accounting: ₦50/day sits beside a bet slip, ₦1,500/month sits beside rent. |
| "Most popular" on Gold | **Replace with "Recommended"** until the badge is true. | It is a claim, and at present a false one. |

### 2.3 Unit economics (naira, per month, founding prices)

All costs are estimates *(assumption)* except the prices.

**Fixed running costs** *(assumption, confirm against the bills)*:

| Item | Estimate |
|---|---|
| Railway (API + Postgres): Hobby $5 + usage, say $10–20 | ₦13,500–₦27,000 |
| Vercel: Pro is $20 if on Pro. Hobby terms don't allow commercial use, so confirm the plan | ₦0–₦27,000 |
| Supabase auth, Brevo email (free tiers) | ₦0 |
| Domain, misc | ~₦2,000 |
| **Total fixed** | **~₦15,000–₦56,000, call it ₦40,000** |

**Variable cost: the AI Coach.** It runs on Claude Haiku 4.5 via the Vercel AI Gateway with up to 5 tool steps per question. At roughly 8–15k input tokens and 0.5–0.8k output tokens per question, that is about **$0.011–$0.019, or ₦15–₦25 per question**. Use **₦20** *(assumption; Q9 measures real usage)*.

| Plan | Price | Paystack fee | Coach at a typical use *(assumption)* | Contribution | Coach at maximum allowance |
|---|---|---|---|---|---|
| Silver | ₦1,500 | Passed to customer (₦0 to us) | 1 q/day × 30 × ₦20 = ₦600 | **₦900 (60%)** | 10/day → ₦6,000 (4× the price) |
| Gold | ₦3,500 | passed | 2/day → ₦1,200 | **₦2,300 (66%)** | 30/day → ₦18,000 |
| Diamond | ₦10,000 | passed | 4/day → ₦2,400 | **₦7,600 (76%)** | 110/day → ₦66,000 |
| Silver Week | ₦500 | passed (under ₦2,500, so the ₦100 is waived) | 1/day × 7 → ₦140 | **₦360** | 10/day → ₦1,400 |
| 72-hour Silver trial (cost only) | ₦0 | — | 1/day × 3 → ₦60 | **−₦60** | 10/day → −₦600 |

**What this means:**
- **Break-even on fixed costs:** at a blended contribution of about ₦2,500 per paying account *(assumption: 60% Silver, 20% Gold, 20% Diamond)*, BankerAI needs **about 16 paying accounts** to cover ~₦40,000 a month.
- **The Coach allowance is the margin risk.** A Diamond member who used all 110 questions every day would cost several times what they pay. Run Q9 before giving the Coach away more widely. If heavy users exist, consider a fair-use line ("up to 110; most members use under 10"). That is an allowance change, so it's the owner's decision.
- **Trials are cheap:** 400 accounts × ₦60 typical ≈ ₦24,000 if *all* of them used the Coach daily, which won't happen. Budget ₦5,000–₦10,000 for the weekend trial.

### 2.4 Scenarios for 30 days (illustrative, not a forecast)

| | Paying accounts | Of which Week Pass buyers | Revenue in the month |
|---|---|---|---|
| Today (1 Nov) | 5 | 0 | ≈ ₦24,500 (2 × ₦10,000 + 3 × ₦1,500) |
| Conservative: 2.5% of 400 | 10 monthly + 10 week passes | 10 | ≈ ₦41,000 |
| Base: 4% | 16 monthly + 20 week passes | 20 | ≈ ₦68,000 |
| Stretch: 6% | 24 monthly + 30 week passes | 30 | ≈ ₦101,000 |

*(assumption: monthly mix 60/20/20 Silver/Gold/Diamond = ₦3,600 blended. Week Passes at ₦500, each counted once. No growth in total signups.)*

---

## 3. Ranked growth actions

Ranked by expected revenue in the next 30 days against effort. Effort: **S** < 1 day, **M** 1–3 days, **L** > 3 days. "Code?" says whether anything in the repo must change. The code work is for a later, separate task; nothing is built here.

| # | Action | Expected effect | Effort | How to measure | Code? |
|---|---|---|---|---|---|
| 1 | **Silver weekend for the whole free base** | Free users feel the builder and the Coach. If 25% use it and 5–8% of *those* pay within 14 days: **5–8 new payers** *(assumption)* | S | Q10: trialists who paid within 14 days of the grant. Q6 during the weekend | **No** for the grant (`/admin/grant_trial`, dry run first). An end-of-trial email is S code. Without it, the owner posts the end notice in the Community |
| 2 | **Rewrite the four upgrade moments** (copy in §6.2) | Lifts prompt → checkout. A 20–40% relative lift on a small base is +1–3 payers a month *(assumption, offer playbook range)* | M | Q6 steps b→c→d by week, before and after | **Yes**: copy in `PicksClient.tsx`, `Predictor.tsx`, `accumulator/page.tsx`. Show locked items (league + kickoff of the hidden picks). Add a Gold → Diamond prompt. Replace "Auto-renews via Paystack" with the real options |
| 3 | **Week Pass ₦500 / ₦1,200** | Gives the weekend punter an entry point under ₦1,000. Base case 20 passes a month ≈ ₦10,000, and some convert to monthly | M | New `payment_intents` rows by duration (extend Q7). Repeat Week Pass buyers. Week → monthly upgrades | **Yes**: a new one-off duration and amount in `nigeria/pricing.py` and the checkout. **Price approved 3 Nov 2026** |
| 4 | **Onboard new signups**: fix the welcome email, 72-hour Silver on signup, emails on day 1 and day 3, Community invite | Raises 7-day activation (Q4) and gives every new account a trial end with a decision point | M | Q4 activation by signup week. Q5 return days. Q10 for the automatic trials | **Yes**: `send_welcome`, a trial grant in `/auth/ensure_user`, 2 short emails within Brevo's 300/day cap |
| 5 | **WhatsApp Community: tag, ritualise, grow** | Turns 32 members into a traceable source. Aim for 100 members in 30 days *(assumption)* | S | Q8 channel tags (`WACOMMUNITY`). Member count each Monday | **No** to start: the owner adds `?ref=WACOMMUNITY` to links when posting. S code to add the tag to `compose()` in `whatsapp_drop.py` |
| 6 | **Referral reward**: a friend who creates an account and runs one Predictor check gives the referrer 3 days of Silver (capped at 30 days a month). The friend gets 72 hours of Silver | Gives existing users a reason to share. Referred users tend to stay longer (referrals playbook) | M | Q8: member-referred signups and how many paid | **Yes**: set `referrals.rewarded` and extend `tier_expires_at` |
| 7 | **Renewal and win-back** | Recovers some of the 10 failed renewals and stops the next ones | S (owner outreach) / M (downgrade offer) | Q11 email counts and reasons. Q12 paying base | **No** for outreach (the owner messages lapsed customers personally with the transfer option). **Yes** for a Diamond → Silver downgrade offer in the cancel flow |
| 8 | **Pricing and home page fixes**: render prices on the server, "Most popular" → "Recommended", "about ₦50 a day", a payment-methods line, a decision on USDT pricing | Removes doubt at the comparison step. Small but permanent | S | Q6 step b → c | **Yes**: `HomeClient.tsx` plans section, `tiers.ts` badge, pricing copy |
| 9 | **Content and SEO**: improve the ~1,030 `/predictions/<home>-vs-<away>` pages for "X vs Y prediction" searches. Publish a weekly "results, wins and losses" post on `/updates` | Long-term free acquisition. Little effect inside 30 days | M–L | Google Search Console impressions and clicks for `/predictions/*`. Signups tagged `?ref=SEO` from page CTAs | **Yes**: titles and descriptions, model chances above the fold, a Predictor CTA. Owner sets up Search Console |
| 10 | **Partnerships (commission only, no ad spend)**: 3–5 Nigerian football creators on X/TikTok/Telegram and 2–3 campus ambassadors, each with their own `?ref=` tag, paid 30% of the first payment of the people they bring | New audiences without ad spend | M | Q8 per tag. Paid conversions per partner | **No** to start: tags work today and the owner pays commissions by transfer from Q8 counts. Needs **owner approval** for any payout. Check Nigerian rules on advertising betting-related services before any partner posts *(assumption: not checked here)* |
| — | **Coach cost guardrail** (protects margin rather than growing it) | Prevents a heavy Diamond user costing more than they pay | S | Q9 | No, until Q9 says otherwise |

**Not recommended:** paid ads (no budget approved; fix conversion first), discount codes for new customers (the pricing playbook warns that discount-led customers churn faster), any countdown or "only N spots left" message, any hit-rate or ROI in marketing copy, and posting on behalf of the business automatically (WhatsApp's terms and the number's safety, as `whatsapp_drop.py` already explains).

### 3.1 Detail on each action

**1. Silver weekend for the free base**
- Pick a weekend with a full club programme. *(assumption: 9–17 Nov 2026 is a FIFA international window, so 14–15 Nov is thin. Check the fixture list.)* Recommended: **Fri 20 Nov 12:00 → Mon 23 Nov 12:00 Lagos**.
- Run `/admin/grant_trial` with `dry_run=true` and check `would_grant` is about the free base. Then grant `tier=silver, days=3`. The endpoint never touches paying accounts and skips anyone with a running trial. The daily `sweep-subs` cron returns them to Free.
- Announce it on Thursday in the Community (copy in §6.1), and email it if the owner approves an announcement email.
- On Monday, post "your Silver weekend has ended, keep it from ₦500 a week" (needs the Week Pass) or "from ₦1,500 a month".
- Kill criterion: if fewer than 2 trialists pay within 14 days, the "never felt the value" diagnosis is wrong. Look next at checkout friction (Q6, Q7).

**2. Upgrade moments**: copy and spec in §6.2. Principles: say what is locked using *this* user's data, name the real payment options, have one clear button and a clear "not now", and show each prompt at most once per day.

**3. Week Pass**
- Product: 7 days of Silver (₦500) or Gold (₦1,200), paid once by transfer, USSD or card. Same entitlement path as the 32-day one-off.
- Where it shows: as the *first* option on the AI Picks and Predictor limit cards ("Unlock this week · ₦500"), with monthly beside it marked "best value".
- Watch: if many Week Pass buyers would otherwise have bought monthly (cannibalisation), Q7's monthly share will fall. Kill or reprice if monthly purchases drop by more than a third while total revenue doesn't rise.

**4. Onboarding**
- Welcome email: remove "waitlist", state the real free allowances from config (not literals), give one action ("Check a match you're thinking of betting on"), and invite them to the Community.
- Day 1 email (only if not active since signup): "Try this: check tonight's match in the Predictor."
- Day 3 email (trial ending): what they used in Silver, and the Week Pass or monthly.
- Email volume: about 10–15 signups a day *(assumption)* × 3 emails is well under Brevo's 300/day, but leave room for magic links.
- Activation event to watch: a signed-in Predictor check within 7 days (Q4). Confirm it predicts paying before treating it as the "aha" moment.

**5. WhatsApp Community**
- Tag every link: `https://bankerai.ng/pricing?ref=WACOMMUNITY`, `https://bankerai.ng/predict?ref=WACOMMUNITY`.
- Rituals: **Monday results** (the drop already includes results; add a one-line weekly tally computed from the posted picks, wins and losses). **Friday "weekend fixtures"** with the 3 free picks and a "what are you backing?" question. **Silver preview**: on one day a week, name the leagues of the extra Silver picks without giving them away.
- Growth: link the Community in the welcome email, after the first Predictor check and on the pricing page. Pin a welcome post with 18+ and responsible-gambling rules.
- Health check each Monday: members, posts by members (not the owner), questions answered within 24 hours (community playbook).

**6. Referral reward**: give the reward at the *aha* moment (the friend's first Predictor check), not at signup, to limit fake accounts. One reward per new email. A monthly cap. The friend gets a 72-hour Silver trial so the invite carries a benefit. Put the invite on the Predictor result screen and after a paid user's first week, not only on `/account`.

**7. Renewal and win-back**
- The owner personally WhatsApps the 10 failed-renewal customers. This is owner-sent and needs the owner's own judgment. Offer the transfer/USSD route and, if Diamond felt expensive, Silver.
- Add a downgrade offer to the cancel flow (Diamond → Silver, Gold → Silver), matched to the "too expensive" reason (churn playbook: match the offer to the reason).
- Measure the shipped emails: Q11 shows how many were sent. Compare renewals for the cohorts before and after 1 Nov.

**8. Pricing and home page**: as in §2.2. Also add to the pricing page FAQ: "Can I pay by transfer or USSD? Yes, choose 'Pay once'. 32 days, no auto-renewal."

**9. Content and SEO**: the fixture pages are in the sitemap (about 1,050 URLs) with titles like "Arsenal vs Hull Prediction · BankerAI". Lead each page with the model's 1X2 chances and fair odds, already public on the Predictor. Add "18+, not a guarantee" and a "Check this match yourself" CTA tagged `?ref=SEO`. The weekly results post makes the Track Record linkable and shareable without quoting a hit rate in the copy.

**10. Partnerships**: pick partners whose audience already bets small and talks football: student football pages, viewing-centre owners and Nigerian football X accounts. Give them the honest pitch: free to try, a public record, no "sure odds". The commission is paid from Q8 counts. A written one-paragraph agreement from the owner covers no guarantees, 18+ only and no claims beyond the Track Record link.

---

## 4. 30-day calendar (Tue 3 Nov – Wed 2 Dec 2026)

| Week | Owner (no code) | Build work for a coding session (needs the owner's go-ahead) | Check at the end of the week |
|---|---|---|---|
| **1: 3–9 Nov. Baseline and quick fixes** | Run `docs/growth-plan-2026-11.sql` and share the output. Start tagging Community links `?ref=WACOMMUNITY`. Personally message the 10 failed-renewal customers. Decide on: the founding date, USDT pricing. (Week Pass prices: approved 3 Nov.) | Action 8 (pricing and home fixes, "Most popular"). Action 2 copy changes. Fix the welcome email. | Baseline: conversion, activation, the Q6 funnel. Community member count. |
| **2: 10–16 Nov. Build the offers** *(assumption: international break, quieter football)* | Write the pinned Community welcome post. Shortlist 5 creators and 3 campus ambassadors (no payments yet). Set up Google Search Console. | Action 3 (Week Pass). Action 4 (72-hour trial on signup, day 1 and day 3 emails). Tag the WhatsApp drop's links in code. A trial-ending email for admin grants. | Week Pass works end to end in Paystack test mode. Email volume is under the cap. |
| **3: 17–23 Nov. Silver weekend** | Thu 19: announce. Fri 20 12:00: run `grant_trial` (dry run first). Mon 23: post the trial-ended message with the Week Pass. | Monitor only. No new releases during the trial. | Q6 and Q10 daily from Fri. Coach use (Q9) during the trial. |
| **4: 24–30 Nov. Referrals and partners** | Launch the first 2–3 partner tags. Run the Community rituals. | Action 6 (referral reward). Action 9 (fixture page titles and CTA). | Q10 at 7 days after the trial. Q8 per tag. |
| **1–2 Dec. Review** | Re-run the SQL. Decide: keep or kill the Week Pass, repeat the trial for new signups only, a Coach fair-use line. | — | Compare with week 1: conversion, paying accounts, revenue. |

---

## 5. Measurement

- **North star:** paying accounts with an active paid entitlement (Q12), weekly.
- **Leading indicators:** 7-day activation (Q4), the upgrade-moment funnel (Q6), checkout completion by payment type (Q7), Community members and `WACOMMUNITY` signups (Q8).
- **Guardrails:** Coach questions per paid account (Q9), refunds or chargebacks (Paystack dashboard), unsubscribes or spam complaints (Brevo dashboard).
- **Rule for reading results:** a signup cohort still inside its window is "pending", not "failed" (marketing-plan playbook). With numbers this small, a single extra payer moves rates a lot, so read counts as well as percentages.
- **Event gaps (Seen):** front-end `track()` calls go to Vercel Analytics, not the database. Only signed-in page views reach `analytics_events` (`client_page_view`). Anonymous funnels can't be measured in SQL. That is acceptable for now because every upgrade needs an account.

---

## 6. Draft copy for the top three actions

> **DRAFT. For the owner to approve. Not sent, not posted, not deployed.**
> No hit rate, ROI or "sure" language. Every customer-facing piece carries 18+ and responsible-gambling framing. Prices are written as placeholders where they depend on the owner's decisions.

### 6.1 Action 1: Silver weekend

**WhatsApp Community post (Thursday before):**

> ⚽ *Silver is free this weekend*
>
> From Friday 12:00 to Monday 12:00, every free BankerAI account gets Silver:
> • 10 AI picks a day instead of 3
> • every market in the Match Predictor: BTTS, Over/Under, handicaps, correct score
> • the accumulator builder: build a slip from the picks, or choose every leg yourself
> • the AI Coach: ask why the model rates a match the way it does
>
> Nothing to pay, no card. Just sign in: https://bankerai.ng/picks?ref=WACOMMUNITY
>
> Every pick is saved before kickoff and graded on the public Track Record, wins and losses: https://bankerai.ng/track-record
>
> 18+ · Predictions are estimates, not guarantees. Only stake what you can afford to lose.

**WhatsApp Community post (Monday, when it ends):**

> Silver weekend is over. Thanks to everyone who tried it.
>
> If the builder or the Coach helped you this weekend, you can keep Silver:
> • *[₦500 for 7 days]*, paid once by transfer or USSD, no auto-renewal *(only if the Week Pass is live)*
> • ₦1,500 a month at the early member rate
> https://bankerai.ng/pricing?ref=WACOMMUNITY
>
> Free stays free: 3 picks and 5 Match Predictor checks a day.
> 18+ · Bet only what you can afford to lose.

**Trial-ended email (if built):**

- Subject: `Your Silver weekend has ended`
- Body:

> Your free Silver access ended today, and your account is back on the Free plan: 3 picks and 5 Match Predictor checks a day, as before.
>
> If you want Silver back, you can pay once by bank transfer, USSD or card. Nothing renews unless you choose a card subscription.
>
> [Keep Silver → /pricing]
>
> Every pick we publish is saved before kickoff and stays on the Track Record, win or lose.
> BankerAI gives estimates, not guarantees. 18+. If betting stops being fun, take a break: /responsible-use

### 6.2 Action 2: Upgrade moments

**AI Picks, after the last free pick** (replaces "N more picks unlocked with Silver"):

> **7 more picks today on Silver**
> Including matches in *{Premier League, Serie A}* kicking off from *{17:30}*.
> Silver also unlocks every market and the accumulator builder.
>
> [Unlock Silver · *{₦1,500/month}*]  *(and, when live: [₦500 for this week])*
> Pay by transfer, USSD or card. One-off payments don't renew.
> Not now
>
> 18+ · Estimates, not guarantees.

*(League names and the earliest kickoff come from the server's count of hidden picks, never the picks themselves. If the server can't supply them, the line is dropped rather than guessed.)*

**Predictor, daily limit reached:**

> **That's your 5 free checks for today**
> They reset at 01:00 Lagos time. On Silver you get 20 a day, and every market for each match: BTTS, goals, handicaps, correct score.
>
> [Get 20 a day · Silver]  [Compare plans]
> Pay once by transfer or USSD, or subscribe by card.

*(The existing card says "resets at 00:00 UTC". Lagos is UTC+1, so Lagos time is clearer.)*

**Predictor, locked markets, on a match the user just checked:**

> **See BTTS and goals for {Home} vs {Away}**
> Free shows the match result. Silver shows the full grid for this match: both teams to score, Over/Under 0.5–5.5, handicaps, half-time and correct score.
>
> [Unlock this match's markets · Silver]

**Accumulator gate:**

> **Build today's slip from the AI picks**
> Pick a target (safer, balanced or bigger odds) and Silver builds the slip from today's published picks. Or choose every leg yourself.
> You stay in control: we show the model's chance and fair odds for each leg, and you decide.
>
> [Build with Silver · *{price}*]
> 18+ · Accumulators multiply risk: one wrong leg loses the slip.

**Gold → Diamond (new, Gold members on AI Picks):**

> **Diamond adds the Accumulator Lab and the daily Top 5 report**
> Compare and adjust advanced slips, unlimited Match Predictor checks and 110 Coach questions a day.
> [See Diamond]

### 6.3 Action 3: Week Pass

**Pricing card line (under Silver, and under Gold with ₦1,200):**

> Or **₦500 for 7 days**, paid once by transfer, USSD or card. No auto-renewal.

**WhatsApp Community post (launch):**

> 🗓️ *New: Silver by the week*
>
> Don't want a monthly plan? Get Silver for 7 days for ₦500, paid once by bank transfer, USSD or card. It doesn't renew. When the week ends you go back to Free, unless you choose to continue.
>
> Silver: 10 picks a day, every market, the accumulator builder and the AI Coach.
> https://bankerai.ng/pricing?ref=WACOMMUNITY
>
> The full record, wins and losses: https://bankerai.ng/track-record
> 18+ · Estimates, not guarantees. Only stake what you can afford to lose.

---

## 7. Open decisions for the owner

1. ~~Approve or change the Week Pass prices.~~ **Approved 3 Nov 2026: ₦500 Silver Week, ₦1,200 Gold Week.** Still open: the Week Pass prices after the founding window closes (suggested ₦1,000 / ₦2,400).
2. Add a closing date to the founding offer (suggested 31 Jan 2027 or 500 members, whichever comes first)?
3. Are the USDT prices ($5 / $10 / $15) meant to be 2–4.5× the naira prices?
4. The Silver weekend dates, and whether to send an announcement email as well as the Community post.
5. Partner commission (suggested 30% of the first payment) and the regulatory check on betting-related promotion.
6. After Q9: is a fair-use line on Coach questions needed?
7. The current Vercel plan (it affects the fixed-cost estimate).

---

## 8. Sources and method

- **Playbooks used** (from `~/.codex/skill-library`, snapshot 2026-11-03): pricing-strategy (emotixco), and pricing, paywalls, cro, onboarding, churn-prevention, referrals, community-marketing, offers, marketing-plan, marketing-psychology (coreyhaines31). Parts used: value before ask; the "$9 trap"; matching save offers to reasons; rewarding referrals at the aha moment; community rituals and health metrics; mental accounting ("₦50 a day"); no fake scarcity; and pending cohorts are not failures. Not used: annual plans, enterprise tiers, the full 13-section fCMO template, and paid-acquisition budgeting, which don't fit a 5-customer business with no ad budget.
- **Product evidence:** this branch at `32d9921` (same as `origin/main`): `web/lib/tiers.ts`, `web/app/pricing/page.tsx`, `nigeria/config.py`, `nigeria/pricing.py`, `web/app/picks/PicksClient.tsx`, `web/components/predict/Predictor.tsx`, `web/app/accumulator/page.tsx`, `nigeria/renewals.py`, `nigeria/email.py`, `nigeria/retention.py`, `nigeria/whatsapp_drop.py`, `web/lib/referrals.ts`, `api/main.py` (`/auth/ensure_user`, `/admin/grant_trial`, `LLM_QUOTAS`), `nigeria/db.py` (Postgres schema), `web/app/api/coach/route.ts`.
- **Live checks, 3 Nov 2026:** `GET /pricing`, `GET /tiers`, `GET /picks/history?n=500` on the Railway API. The home page, `/pricing`, `/sitemap.xml` and one fixture page on bankerai.ng, checked in a browser and with curl.
- **Market sources:** linked in §2.1. Exchange rate from [WithinNigeria, 3 Nov 2026](https://www.withinnigeria.com/2026/11/03/dollar-to-naira-today-november-3-2026-nfem-rate-holds-at-%E2%82%A61346-as-black-market-dealers-quote-up-to-%E2%82%A61390/) and [Vanguard, 2 Nov 2026](https://www.vanguardngr.com/2026/11/dollar-to-naira-exchange-rate-today-november-2-2026/).
- **SQL:** tested for syntax and logic against an empty local Postgres built from the `SCHEMA_POSTGRES` block in `nigeria/db.py`, with a few synthetic rows. All 12 queries ran with no errors. It has **not** been run against production.

---

## Appendix A: read-only SQL for the owner

The same SQL is in [`docs/growth-plan-2026-11.sql`](growth-plan-2026-11.sql). Run it with:

```bash
railway connect Postgres
```

then, at the `psql` prompt:

```
\i docs/growth-plan-2026-11.sql
```

It opens a `READ ONLY` transaction and ends with `ROLLBACK`. It returns totals, rates and buckets only, with no names, emails or members' referral codes. `ON_ERROR_ROLLBACK` is on, so one failing query doesn't stop the rest.

| Query | Answers |
|---|---|
| Q1 | Accounts by tier; signups by month |
| Q2 | Free-to-paid conversion, overall and by signup month |
| Q3 | Time from signup to first payment (buckets and median) |
| Q4 | 7-day activation by signup week, and paying among activated vs not |
| Q5 | Signed-in active days in the first 14 days |
| Q6 | Upgrade funnel, last 30 days: limit hit → /pricing → /subscribe → checkout → paid |
| Q7 | Checkouts started vs completed, by plan and payment type |
| Q8 | Referral and channel-tag signups and payers |
| Q9 | AI Coach questions per paying tier (cost guardrail) |
| Q10 | Trials and payment within 14 days |
| Q11 | Cancel reasons; renewal and win-back emails sent |
| Q12 | Paying base today, by plan and payment method |

```sql
-- BankerAI growth plan, November 2026: baseline funnel numbers
--
-- Read-only. Every result is a total, a rate or a bucket. No names, emails
-- or referral codes that belong to a person are returned.
--
-- How to run (owner only):
--   railway connect Postgres
--   \i docs/growth-plan-2026-11.sql
--
-- Paste the output back into the session. Nothing here writes, and the
-- transaction is rolled back at the end either way.
--
-- Definitions used throughout:
--   payer      an account with at least one confirmed payment: a successful
--              row in payment_transactions, a Paystack charge.success event
--              (covers payments from before the ledger began on 10 Oct 2026)
--              or a USDT payment marked paid. Trial grants and invite codes
--              are NOT payments, so tier alone is never used to mean paid.
--   activated  a signed-in Match Predictor analysis within 7 days of signup.
--   cohorts    by signup week. A cohort younger than the window being
--              measured is shown as pending, not as zero.

-- Keep going past a failed query instead of aborting the rest of the file.
\set ON_ERROR_ROLLBACK on

BEGIN TRANSACTION READ ONLY;

\echo '== Q1  Accounts by current tier, and signups by month'
SELECT COALESCE(NULLIF(tier, ''), 'unknown') AS tier, COUNT(*) AS accounts
FROM users
WHERE COALESCE(active, 1) = 1
GROUP BY 1
ORDER BY 2 DESC;

SELECT to_char(date_trunc('month', created_at::timestamptz), 'YYYY-MM') AS signup_month,
       COUNT(*) AS signups
FROM users
WHERE NULLIF(created_at, '') IS NOT NULL
GROUP BY 1
ORDER BY 1;

\echo '== Q2  Free-to-paid conversion, overall and by signup month'
WITH first_payment AS (
    SELECT lower(email) AS email, MIN(paid_at::timestamptz) AS paid_at
    FROM payment_transactions
    WHERE status = 'success'
    GROUP BY 1
    UNION ALL
    SELECT lower(user_email), MIN(first_received_at::timestamptz)
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    GROUP BY 1
    UNION ALL
    SELECT lower(email), MIN(updated_at::timestamptz)
    FROM crypto_payments
    WHERE status = 'paid'
    GROUP BY 1
), payers AS (
    SELECT email, MIN(paid_at) AS first_paid_at FROM first_payment GROUP BY 1
)
SELECT to_char(date_trunc('month', u.created_at::timestamptz), 'YYYY-MM') AS signup_month,
       COUNT(*) AS signups,
       COUNT(p.email) AS ever_paid,
       ROUND(100.0 * COUNT(p.email) / NULLIF(COUNT(*), 0), 1) AS pct_paid
FROM users u
LEFT JOIN payers p ON p.email = lower(u.email)
WHERE NULLIF(u.created_at, '') IS NOT NULL
GROUP BY ROLLUP (to_char(date_trunc('month', u.created_at::timestamptz), 'YYYY-MM'))
ORDER BY 1 NULLS LAST;

\echo '== Q3  Time from signup to first payment (payers only)'
WITH first_payment AS (
    SELECT lower(email) AS email, MIN(paid_at::timestamptz) AS paid_at
    FROM payment_transactions WHERE status = 'success' GROUP BY 1
    UNION ALL
    SELECT lower(user_email), MIN(first_received_at::timestamptz)
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> '' GROUP BY 1
    UNION ALL
    SELECT lower(email), MIN(updated_at::timestamptz)
    FROM crypto_payments WHERE status = 'paid' GROUP BY 1
), payers AS (
    SELECT email, MIN(paid_at) AS first_paid_at FROM first_payment GROUP BY 1
), gaps AS (
    SELECT EXTRACT(EPOCH FROM (p.first_paid_at - u.created_at::timestamptz)) / 86400.0 AS days
    FROM payers p
    JOIN users u ON lower(u.email) = p.email
    WHERE NULLIF(u.created_at, '') IS NOT NULL
)
SELECT CASE
         WHEN days < 1 THEN '1  same day'
         WHEN days < 4 THEN '2  1-3 days'
         WHEN days < 8 THEN '3  4-7 days'
         WHEN days < 31 THEN '4  8-30 days'
         ELSE '5  over 30 days'
       END AS time_to_first_payment,
       COUNT(*) AS payers
FROM gaps
GROUP BY 1
ORDER BY 1;

WITH first_payment AS (
    SELECT lower(email) AS email, MIN(paid_at::timestamptz) AS paid_at
    FROM payment_transactions WHERE status = 'success' GROUP BY 1
    UNION ALL
    SELECT lower(user_email), MIN(first_received_at::timestamptz)
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> '' GROUP BY 1
    UNION ALL
    SELECT lower(email), MIN(updated_at::timestamptz)
    FROM crypto_payments WHERE status = 'paid' GROUP BY 1
), payers AS (
    SELECT email, MIN(paid_at) AS first_paid_at FROM first_payment GROUP BY 1
)
SELECT COUNT(*) AS payers_with_account,
       ROUND((percentile_cont(0.5) WITHIN GROUP (ORDER BY
             EXTRACT(EPOCH FROM (p.first_paid_at - u.created_at::timestamptz)) / 86400.0))::numeric, 1)
         AS median_days_to_pay
FROM payers p
JOIN users u ON lower(u.email) = p.email
WHERE NULLIF(u.created_at, '') IS NOT NULL;

\echo '== Q4  Activation (signed-in Predictor use within 7 days) and its link to paying'
WITH first_payment AS (
    SELECT lower(email) AS email FROM payment_transactions WHERE status = 'success'
    UNION
    SELECT lower(user_email) FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    UNION
    SELECT lower(email) FROM crypto_payments WHERE status = 'paid'
), cohort AS (
    SELECT lower(u.email) AS email,
           u.created_at::timestamptz AS created_at,
           date_trunc('week', u.created_at::timestamptz) AS signup_week
    FROM users u
    WHERE NULLIF(u.created_at, '') IS NOT NULL
), activated AS (
    SELECT DISTINCT c.email
    FROM cohort c
    JOIN prediction_usage_days d ON lower(d.identity) = c.email
    WHERE d.usage_date::date BETWEEN c.created_at::date AND c.created_at::date + 7
      AND d.used > 0
)
SELECT to_char(c.signup_week, 'YYYY-MM-DD') AS signup_week,
       CASE WHEN c.signup_week + interval '14 days' > now() THEN 'pending' ELSE 'closed' END AS cohort_window,
       COUNT(*) AS signups,
       COUNT(a.email) AS activated_7d,
       ROUND(100.0 * COUNT(a.email) / NULLIF(COUNT(*), 0), 1) AS pct_activated,
       COUNT(*) FILTER (WHERE a.email IS NOT NULL AND f.email IS NOT NULL) AS activated_and_paid,
       COUNT(*) FILTER (WHERE a.email IS NULL AND f.email IS NOT NULL) AS not_activated_but_paid
FROM cohort c
LEFT JOIN activated a ON a.email = c.email
LEFT JOIN first_payment f ON f.email = c.email
GROUP BY 1, 2
ORDER BY 1;

\echo '== Q5  Return visits: distinct signed-in active days in the first 14 days'
WITH cohort AS (
    SELECT lower(email) AS email, created_at::timestamptz AS created_at
    FROM users
    WHERE NULLIF(created_at, '') IS NOT NULL
      AND created_at::timestamptz < now() - interval '14 days'
), days AS (
    SELECT c.email,
           COUNT(DISTINCT e.created_at::timestamptz::date) AS active_days
    FROM cohort c
    LEFT JOIN analytics_events e
           ON lower(e.user_email) = c.email
          AND e.event_type IN ('client_page_view', 'predict_call', 'coach_call')
          AND e.created_at::timestamptz BETWEEN c.created_at AND c.created_at + interval '14 days'
    GROUP BY c.email
)
SELECT CASE
         WHEN active_days = 0 THEN '0 days (never came back signed in)'
         WHEN active_days = 1 THEN '1 day'
         WHEN active_days <= 3 THEN '2-3 days'
         WHEN active_days <= 7 THEN '4-7 days'
         ELSE '8+ days'
       END AS active_days_in_first_14,
       COUNT(*) AS accounts
FROM days
GROUP BY 1
ORDER BY MIN(active_days);

\echo '== Q6  Upgrade-moment funnel, last 30 days (distinct signed-in accounts)'
WITH w AS (SELECT now() - interval '30 days' AS since),
first_payment AS (
    SELECT lower(email) AS email, paid_at::timestamptz AS at
    FROM payment_transactions WHERE status = 'success'
    UNION ALL
    SELECT lower(user_email), first_received_at::timestamptz
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    UNION ALL
    SELECT lower(email), updated_at::timestamptz FROM crypto_payments WHERE status = 'paid'
)
SELECT 'a  hit the free Predictor limit' AS step,
       COUNT(DISTINCT lower(user_email)) AS accounts
FROM analytics_events, w
WHERE event_type = 'predict_limit_hit' AND user_email LIKE '%@%'
  AND created_at::timestamptz >= w.since
UNION ALL
SELECT 'b  viewed /pricing', COUNT(DISTINCT lower(user_email))
FROM analytics_events, w
WHERE event_type = 'client_page_view' AND event_data LIKE '%"/pricing"%'
  AND created_at::timestamptz >= w.since
UNION ALL
SELECT 'c  opened a /subscribe page', COUNT(DISTINCT lower(user_email))
FROM analytics_events, w
WHERE event_type = 'client_page_view' AND event_data LIKE '%"/subscribe/%'
  AND created_at::timestamptz >= w.since
UNION ALL
SELECT 'd  started a checkout', COUNT(DISTINCT lower(user_email))
FROM analytics_events, w
WHERE event_type IN ('paystack_checkout_initiated', 'crypto_checkout_initiated')
  AND created_at::timestamptz >= w.since
UNION ALL
SELECT 'e  paid', COUNT(DISTINCT email)
FROM first_payment, w
WHERE at >= w.since
ORDER BY 1;

\echo '== Q7  Checkouts started vs completed, by plan and payment type, last 60 days'
SELECT tier,
       CASE WHEN recurring = 1 THEN 'card subscription' ELSE 'one-off 32 days' END AS payment_type,
       COUNT(*) AS checkouts_started,
       COUNT(*) FILTER (WHERE status = 'fulfilled') AS completed,
       ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'fulfilled') / NULLIF(COUNT(*), 0), 1) AS pct_completed
FROM payment_intents
WHERE created_at::timestamptz >= now() - interval '60 days'
GROUP BY 1, 2
ORDER BY 1, 2;

\echo '== Q8  Referrals: attributed signups, and how many of them paid'
WITH payers AS (
    SELECT lower(email) AS email FROM payment_transactions WHERE status = 'success'
    UNION
    SELECT lower(user_email) FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    UNION
    SELECT lower(email) FROM crypto_payments WHERE status = 'paid'
), referred AS (
    SELECT lower(u.email) AS email, upper(u.referred_by) AS code,
           EXISTS (SELECT 1 FROM users r WHERE upper(r.referral_code) = upper(u.referred_by)) AS by_member
    FROM users u
    WHERE COALESCE(u.referred_by, '') <> ''
)
SELECT CASE WHEN by_member THEN 'invited by a member' ELSE 'channel tag or unknown code' END AS source,
       COUNT(*) AS signups,
       COUNT(DISTINCT code) AS distinct_codes,
       COUNT(p.email) AS paid
FROM referred r
LEFT JOIN payers p ON p.email = r.email
GROUP BY 1;

-- Channel tags such as WACOMMUNITY are not people, so they are listed by name.
-- Member referral codes are never listed.
SELECT upper(u.referred_by) AS channel_tag, COUNT(*) AS signups
FROM users u
WHERE COALESCE(u.referred_by, '') <> ''
  AND NOT EXISTS (SELECT 1 FROM users r WHERE upper(r.referral_code) = upper(u.referred_by))
GROUP BY 1
HAVING COUNT(*) >= 3
ORDER BY 2 DESC;

\echo '== Q9  AI Coach use per paying tier, last 30 days (cost guardrail)'
WITH coach AS (
    SELECT lower(user_email) AS email, created_at::timestamptz::date AS day, COUNT(*) AS questions
    FROM analytics_events
    WHERE event_type = 'coach_call' AND created_at::timestamptz >= now() - interval '30 days'
    GROUP BY 1, 2
), per_user AS (
    SELECT u.tier, c.email, SUM(c.questions) AS questions_30d, MAX(c.questions) AS busiest_day
    FROM coach c JOIN users u ON lower(u.email) = c.email
    GROUP BY 1, 2
)
SELECT tier,
       COUNT(*) AS accounts_using_coach,
       SUM(questions_30d) AS questions_30d,
       ROUND(AVG(questions_30d), 1) AS avg_per_account,
       MAX(busiest_day) AS max_in_one_day
FROM per_user
GROUP BY 1
ORDER BY 1;

\echo '== Q10  Trials: accounts granted a trial, and how many paid within 14 days of it'
WITH trials AS (
    SELECT lower(user_email) AS email, MIN(created_at::timestamptz) AS granted_at
    FROM analytics_events
    WHERE event_type = 'trial_granted'
    GROUP BY 1
), payments AS (
    SELECT lower(email) AS email, paid_at::timestamptz AS at
    FROM payment_transactions WHERE status = 'success'
    UNION ALL
    SELECT lower(user_email), first_received_at::timestamptz
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    UNION ALL
    SELECT lower(email), updated_at::timestamptz FROM crypto_payments WHERE status = 'paid'
)
SELECT to_char(date_trunc('week', t.granted_at), 'YYYY-MM-DD') AS trial_week,
       COUNT(*) AS trials,
       COUNT(DISTINCT p.email) AS paid_within_14d
FROM trials t
LEFT JOIN payments p ON p.email = t.email
                    AND p.at BETWEEN t.granted_at AND t.granted_at + interval '14 days'
GROUP BY 1
ORDER BY 1;

\echo '== Q11  Why paying customers left: cancel reasons and renewal emails sent'
SELECT COALESCE(event_data::json ->> 'reason', 'none given') AS cancel_reason,
       COUNT(*) AS cancellations
FROM analytics_events
WHERE event_type = 'subscription_cancel_reason'
GROUP BY 1
ORDER BY 2 DESC;

SELECT event_type, COUNT(*) AS sent, MIN(created_at) AS first_sent, MAX(created_at) AS last_sent
FROM analytics_events
WHERE event_type IN ('renewal_reminder_sent', 'renewal_heads_up_sent', 'access_ended_sent',
                     'winback_sent', 'failed_renewal_replaced_by_one_off', 'tier_expired_downgrade')
GROUP BY 1
ORDER BY 1;

\echo '== Q12  Paying base today: active paid entitlements by plan and how they pay'
SELECT u.tier,
       COUNT(*) AS accounts,
       COUNT(*) FILTER (WHERE u.paystack_subscription_status = 'active') AS card_subscription_active,
       COUNT(*) FILTER (WHERE COALESCE(u.paystack_subscription_status, '') <> 'active') AS one_off_or_usdt_or_grant,
       COUNT(*) FILTER (WHERE COALESCE(u.founding_member, 0) = 1) AS founding_rate_locked
FROM users u
WHERE u.tier IN ('silver', 'gold', 'diamond')
  AND (NULLIF(u.tier_expires_at, '') IS NULL OR u.tier_expires_at::timestamptz > now())
GROUP BY 1
ORDER BY 1;

ROLLBACK;
```
