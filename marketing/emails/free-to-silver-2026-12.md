# Email draft: Free → Silver (December 2026)

**Status:** draft for the owner's approval. Nothing has been sent.

## Who gets it

- Free accounts that have been active in the last 90 days: **134 people** (out of 369 free).
- Leave out anyone who was paying at any point in the last 30 days. They already get the win-back email.
- Brevo's free plan sends 300 emails a day, so 134 fits in one day.

## When

**Friday 12 December, about 09:00 Lagos time.** The email opens on the weekend allowance, which is the most concrete difference between the plans: 20 picks a day against 3.

## Subject line (pick one, or split the list 50/50 to test them)

- A: `This weekend: 20 picks a day on Silver, or 3 on Free`
- B: `Try Silver for 7 days for ₦500`

**Preview text:** `One payment, no renewal. Or ₦1,500 a month at the founding price, half the usual ₦3,000.`

---

## Body

**Hi {first_name},** *(if we don't have a name: "Hi there,")*

You've been using BankerAI on the Free plan. Free shows you 3 picks a day.

This weekend Silver members get **20 picks a day on Saturday and Sunday**, and 10 a day midweek. The model publishes far more picks than Free shows you, and Silver is how you see them.

**What Silver adds**

- 10 picks a day, and 20 on Saturdays and Sundays (Free: 3)
- 20 Match Predictor analyses a day (Free: 5)
- Every market, including the combos: 1 & GG, double chance & goals, team goals
- Quick Build and Build Your Own accumulators, up to 10 legs
- AI Coach, 10 questions a day, typed or spoken
- Match audit, 5 a day
- A weekly review email with your saved picks and logged bets, graded
- No ads

**Two ways in**

**[Try Silver for 7 days · ₦500]** → `https://bankerai.ng/subscribe/silver?plan=week`
One payment by transfer, USSD or card. It doesn't renew, so nothing is charged afterwards.

**[Silver monthly · ₦1,500/mo]** → `https://bankerai.ng/subscribe/silver`
This is the founding price, half the ₦3,000 list price. You keep it for as long as you stay subscribed.

Every pick we publish is recorded before kickoff and graded afterwards, wins and losses alike, on the public Track Record: https://bankerai.ng/track-record

— BankerAI

*BankerAI gives predictions and analysis. It is not a bookmaker and does not take bets. 18+. Please play responsibly: https://bankerai.ng/responsible-use*

*You're getting this because you have a BankerAI account. [Don't send me offers like this](UNSUBSCRIBE_LINK) · [Email settings](https://bankerai.ng/notifications)*

---

## Plain-text version

```
Hi {first_name},

You've been using BankerAI on the Free plan. Free shows you 3 picks a day.

This weekend Silver members get 20 picks a day on Saturday and Sunday, and 10 a day midweek.

What Silver adds:
- 10 picks a day, and 20 on Saturdays and Sundays (Free: 3)
- 20 Match Predictor analyses a day (Free: 5)
- Every market, including the combos: 1 & GG, double chance & goals, team goals
- Quick Build and Build Your Own accumulators, up to 10 legs
- AI Coach, 10 questions a day
- Match audit, 5 a day
- A weekly review email of your saved picks and logged bets, graded
- No ads

Try Silver for 7 days for ₦500, paid once, no renewal:
https://bankerai.ng/subscribe/silver?plan=week

Or Silver monthly at ₦1,500/mo, the founding price, half the ₦3,000 list price. You keep it while you stay subscribed:
https://bankerai.ng/subscribe/silver

Every pick is recorded before kickoff and graded afterwards, wins and losses alike:
https://bankerai.ng/track-record

BankerAI is not a bookmaker and does not take bets. 18+. Play responsibly.

Don't send me offers like this: UNSUBSCRIBE_LINK

- BankerAI
```

---

## Checked against our rules

- **No result claims.** There is no hit rate, win count or "sure banker". The only mention of performance is a link to the Track Record.
- **Prices match live `/pricing` on 8 Dec:** Silver ₦1,500 founding, ₦3,000 list, Week Pass ₦500 for 7 days.
- **Features match** `web/lib/tiers.ts`.
- **Founding wording follows `nigeria/pricing.py`:** the price is kept "as long as they stay continuously subscribed". The email doesn't mention a spots-left count, which stays private.
- **The Week Pass** is described as one payment with no renewal, which is what it is.

## Consent and sending (owner chose option 1, 8 Dec 2026)

- **Privacy notice updated:** a new "Plan offers" paragraph under *What we collect*, the *How we use your data* line now covers it, and the notice is dated 8 Dec 2026. It says offers are rare, go only to recently active accounts, are never sent twice for the same offer, and each has a link that stops them for good. Sign-in codes, receipts and account notices continue either way.
- **Opt-out:** `users.offers_opt_out` plus `offers_opt_out_at`.
- **Unsubscribe:** the link in each email opens `/unsubscribe?u=<id>&t=<hmac>`, which asks for one tap before acting (mail scanners open every link). The email also carries a one-click `List-Unsubscribe` header that POSTs to `/offers/unsubscribe`. Neither link contains the email address.
- **Sender:** `POST /admin/send_free_to_silver`. It dry-runs unless `dry_run=false`, sends once per account ever (`notification_deliveries` kind `offer_free_to_silver`, key `dec-2026`), and holds back the Brevo sign-in reserve. Prices are read from `nigeria/pricing.py` at send time and features from `nigeria/config.py`. Each send is logged as `offer_email_sent`.
- **Code:** `nigeria/offers.py`, `send_free_to_silver_offer` in `nigeria/email.py`, tests in `tests/test_offers.py`.

**What the sender actually sends:** the subject is fixed to option A ("This weekend: 20 picks a day on Silver, or 3 on Free"), with no 50/50 test. The body follows the draft above, except that the "What Silver includes" list is taken word for word from `nigeria/config.py`. One small difference from the draft: the sender includes free accounts whose paid access ended more than 30 days ago.
