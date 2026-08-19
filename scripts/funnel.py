#!/usr/bin/env python3
"""Anonymous acquisition funnel, measured from analytics_events.

    visitor -> prediction 1 -> prediction 2 -> free limit -> signup prompt -> account

Read from Postgres rather than the analytics dashboard on purpose: these are
the events the SERVER wrote, so they count what actually happened rather than
what a browser managed to report. Ad blockers, dropped beacons and bot filters
all silently shrink client-side analytics; none of them touch this.

One honest gap, stated rather than hidden: "visitor" is not measurable here.
Nothing server-side is written when someone merely loads the page — the first
event a visitor generates is their first prediction. landing_view exists in
Vercel Analytics and is the number to pair with this.

Usage:  PGURL=... python3 scripts/funnel.py [days]
"""
import os, sys, psycopg
from collections import Counter

DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 30

def bar(n, top, width=34):
    return "█" * max(1, round(width * n / top)) if n and top else ""

with psycopg.connect(os.environ["PGURL"], autocommit=True) as c:
    since = c.execute(
        "SELECT to_char(now() - (%s || ' days')::interval, 'YYYY-MM-DD')", (DAYS,)
    ).fetchone()[0]

    # Predictions per anonymous key. The key is a salted IP hash, so this is
    # "distinct networks", not "distinct people" — carrier NAT means several
    # users can share one.
    rows = c.execute(
        "SELECT user_email, count(*) FROM analytics_events "
        "WHERE event_type='predict_call' AND user_email LIKE 'ip:%%' "
        "AND created_at >= %s GROUP BY 1", (since,)).fetchall()
    per_key = Counter({r[0]: r[1] for r in rows})

    tried_1 = sum(1 for n in per_key.values() if n >= 1)
    tried_2 = sum(1 for n in per_key.values() if n >= 2)

    hit_wall = c.execute(
        "SELECT count(DISTINCT user_email) FROM analytics_events "
        "WHERE event_type='predict_limit_hit' AND user_email LIKE 'ip:%%' "
        "AND created_at >= %s", (since,)).fetchone()[0]

    accounts = c.execute(
        "SELECT count(DISTINCT user_email) FROM analytics_events "
        "WHERE event_type IN ('account_created_on_login','signup_api') "
        "AND created_at >= %s", (since,)).fetchone()[0]

    paid = c.execute(
        "SELECT count(DISTINCT user_email) FROM analytics_events "
        "WHERE event_type='paystack_webhook_charge.success' AND created_at >= %s",
        (since,)).fetchone()[0]

steps = [
    ("visitor",            None,     "not server-measurable — see landing_view"),
    ("ran a prediction",   tried_1,  "distinct networks"),
    ("ran a second",       tried_2,  "used the full free allowance"),
    ("hit the free limit", hit_wall, "was shown the signup prompt"),
    ("created an account", accounts, ""),
    ("paid",               paid,     ""),
]
top = max([n for _, n, _ in steps if n] or [1])

print(f"\n  BankerAI acquisition funnel · last {DAYS} days\n")
prev = None
for label, n, note in steps:
    if n is None:
        print(f"    {label:<20}      —   {note}")
        continue
    conv = f"{n/prev:5.0%} of previous" if prev else ""
    print(f"    {label:<20} {n:>5}   {bar(n, top):<34} {conv}  {note}")
    prev = n or prev
print()
