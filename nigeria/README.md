# BankerAI — Nigeria application modules

Server-owned configuration, persistence and domain services for the live
FastAPI + Next.js product. The retired Streamlit landing/prototype is not a
supported application surface.

## Files

```
nigeria/
├── config.py           # Brand, tier allowances and channel URLs
├── db.py               # SQLite schema (users, picks_history, referrals)
├── grading.py          # Pure typed pick grading rules
├── signups.py          # Signup capture (database + CSV backup)
├── legal/
│   ├── terms_of_service.md
│   └── privacy_policy.md
├── telegram_bot.py     # Auto-post top picks to Telegram channel
├── LAUNCH_PLAN.md      # 5-week solo-founder playbook
└── README.md           # (this file)
```

## Local dev

```bash
# Ensure DB schema exists
python3 -m nigeria.db

# Run the API
uvicorn api.main:app --reload --port 8080

# Run the web app in another shell
cd web && npm run dev
```

## Test the referral flow

1. Sign up as user A (any email). Note the referral code shown.
2. Visit the web signup flow with `?ref=BKXXXX` (paste the code)
3. Sign up as user B with a different email.
4. Check the DB:

```bash
python3 -c "
from nigeria.db import get_conn
with get_conn() as c:
    for row in c.execute('SELECT name, email, referral_code, referred_by FROM users'):
        print(dict(row))
"
```

You should see user B's `referred_by` = user A's `referral_code`.

## Test the Telegram bot

1. Create a bot via [@BotFather](https://t.me/BotFather); copy the token.
2. Create a channel; add the bot as an admin.
3. Get the channel ID (send a message to the channel, then hit
   `https://api.telegram.org/bot<TOKEN>/getUpdates`).
4. Set env vars:
   ```bash
   export TELEGRAM_BOT_TOKEN="1234567890:AAA..."
   export TELEGRAM_CHANNEL_ID="-1001234567890"
   ```
5. Run:
   ```bash
   python3 -m nigeria.telegram_bot --n 5 --mode backtest
   ```
   The channel should receive a formatted post with the top 5 backtest picks.

## Data model — quick reference

**users** — everyone who ever signed up
```
id, name, email (unique), whatsapp, country, state, favourite_team,
tier (waitlist/free/silver/gold/diamond), tier_interest, referral_code (unique),
referred_by, signup_source, created_at, active
```

**picks_history** — every pick the model has emitted
```
id, match_date, league, home, away, pick_label (H/D/A), pick_team,
pick_prob, confidence, fair_odds, edge_vs_book,
expected_h, expected_a, actual_h, actual_a, correct, created_at
```

**referrals** — attribution log
```
id, referrer_code, referred_email (unique per pair), rewarded, reward_type, created_at
```

## The Launch Plan

See [`LAUNCH_PLAN.md`](LAUNCH_PLAN.md) for the full 5-week playbook,
budget, KPIs and risk register.

## Legal

Both [`legal/terms_of_service.md`](legal/terms_of_service.md) and
[`legal/privacy_policy.md`](legal/privacy_policy.md) are drafts, not legal
advice. Have a Nigerian lawyer glance over before launch (~₦50-100k for a
1-hour review). They are already reasonable and NDPR-shaped.
