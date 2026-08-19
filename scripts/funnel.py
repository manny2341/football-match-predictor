#!/usr/bin/env python3
"""BankerAI prediction funnel.

    landing_view  (Vercel Analytics — not measurable here)
        |
    ran a prediction      \\
    ran a second           |  server-measured, distinct hashed networks
    hit the free limit    /
        |
    created an account    \\  server-measured, distinct accounts
    paid                  /

WHY THE SERVER, NOT THE DASHBOARD
These are the events the API wrote. Ad blockers, dropped beacons and bot
filters all silently shrink client-side analytics; none of them touch a row in
Postgres. The one number that cannot come from here is the top of the funnel:
nothing server-side is written when someone merely loads the page.

WHY TWO WINDOWS
The anonymous prediction flow launched on 2026-08-18 and the wall event on
2026-08-19. Accounts and payments predate both by weeks. Dividing all-time
accounts by post-launch wall hits produced "1100% conversion" — arithmetic,
not a result. So every rate below is computed only between steps that share a
cohort, and the rest are printed as counts with no percentage attached.

Usage:  PGURL=... python3 scripts/funnel.py [days]
"""
import os
import sys
import psycopg

DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 30

#: When the anonymous prediction funnel went live. Anything before this is a
#: different product and must not be presented as a conversion through it.
FUNNEL_LAUNCH = "2026-08-18"
#: When predict_limit_hit started being written. The wall existed before this;
#: it simply was not recorded, so earlier absence is not evidence of absence.
WALL_EVENT_LAUNCH = "2026-08-19"

ANON = "user_email LIKE 'ip:%%'"


def bar(n: int, top: int, width: int = 30) -> str:
    return "█" * max(1, round(width * n / top)) if n and top else ""


def main() -> None:
    with psycopg.connect(os.environ["PGURL"], autocommit=True) as c:
        since = c.execute(
            "SELECT to_char(now() - (%s || ' days')::interval, 'YYYY-MM-DD')", (DAYS,)
        ).fetchone()[0]
        # Never reach back past launch: a window wider than the feature's life
        # would quietly mix cohorts again.
        anon_since = max(since, FUNNEL_LAUNCH)
        wall_since = max(since, WALL_EVENT_LAUNCH)

        # --- anonymous steps, counted per network ---------------------------
        counts = dict(
            c.execute(
                f"SELECT user_email, count(*) FROM analytics_events "
                f"WHERE event_type='predict_call' AND {ANON} AND created_at >= %s "
                f"GROUP BY 1",
                (anon_since,),
            ).fetchall()
        )
        first = sum(1 for n in counts.values() if n >= 1)
        second = sum(1 for n in counts.values() if n >= 2)

        wall = c.execute(
            f"SELECT count(DISTINCT user_email) FROM analytics_events "
            f"WHERE event_type='predict_limit_hit' AND {ANON} AND created_at >= %s",
            (wall_since,),
        ).fetchone()[0]

        # --- accounts and payments ------------------------------------------
        # account_created_on_login only fires when the row did not exist, so
        # this is genuinely new accounts, not sign-ins.
        accounts_all = c.execute(
            "SELECT count(DISTINCT user_email) FROM analytics_events "
            "WHERE event_type IN ('account_created_on_login','signup_api') "
            "AND created_at >= %s",
            (since,),
        ).fetchone()[0]
        accounts_since = c.execute(
            "SELECT count(DISTINCT user_email) FROM analytics_events "
            "WHERE event_type IN ('account_created_on_login','signup_api') "
            "AND created_at >= %s",
            (anon_since,),
        ).fetchone()[0]

        # Networks that saw the prompt AND later produced an account. Both
        # sides are the same salted hash, so this joins without either table
        # ever holding an address.
        matched = c.execute(
            f"SELECT count(DISTINCT w.user_email) FROM analytics_events w "
            f"JOIN analytics_events a "
            f"  ON a.event_type='account_created_on_login' "
            f" AND a.event_data LIKE '%%' || w.user_email || '%%' "
            f" AND a.created_at >= w.created_at "
            f"WHERE w.event_type='predict_limit_hit' AND w.{ANON} "
            f"  AND w.created_at >= %s",
            (wall_since,),
        ).fetchone()[0]
        # Only meaningful once signups started recording their network.
        linked_signups = c.execute(
            "SELECT count(*) FROM analytics_events "
            "WHERE event_type='account_created_on_login' AND event_data LIKE '%%from_network%%'"
        ).fetchone()[0]
        if not linked_signups:
            matched = None

        # One row per PAYING ACCOUNT, so a renewal or a duplicated webhook for
        # someone already counted does not read as a new customer.
        paid_all = c.execute(
            "SELECT count(DISTINCT user_email) FROM analytics_events "
            "WHERE event_type='paystack_webhook_charge.success' AND created_at >= %s",
            (since,),
        ).fetchone()[0]
        paid_since = c.execute(
            "SELECT count(DISTINCT user_email) FROM analytics_events "
            "WHERE event_type='paystack_webhook_charge.success' AND created_at >= %s",
            (anon_since,),
        ).fetchone()[0]

    top = max(first, second, wall, accounts_all, paid_all, 1)
    w = 22

    print(f"\n  BankerAI prediction funnel · last {DAYS} days\n")

    print("  LANDING")
    print(f"    {'landing views':<{w}} {'—':>5}   Vercel Analytics · not written server-side\n")

    print(f"  ANONYMOUS  ·  distinct networks  ·  since {anon_since}")
    print(f"    {'ran a prediction':<{w}} {first:>5}   {bar(first, top)}")
    pct = f"{second / first:.0%} of first-prediction networks" if first else "—"
    print(f"    {'ran a second':<{w}} {second:>5}   {bar(second, top):<30} {pct}")
    if wall_since > anon_since:
        note = f"recorded only since {wall_since}"
    else:
        note = f"{wall / second:.0%} of second-prediction networks" if second else "—"
    print(f"    {'hit the free limit':<{w}} {wall:>5}   {bar(wall, top):<30} {note}\n")

    print(f"  ACCOUNTS & REVENUE  ·  distinct accounts")
    print(f"    {'accounts created':<{w}} {accounts_all:>5}   {bar(accounts_all, top):<30} in the last {DAYS}d")
    print(f"    {'  of those, since':<{w}} {accounts_since:>5}   {'':<30} {anon_since} (funnel launch)")
    print(f"    {'paid':<{w}} {paid_all:>5}   {bar(paid_all, top):<30} in the last {DAYS}d")
    print(f"    {'  of those, since':<{w}} {paid_since:>5}   {'':<30} {anon_since} (funnel launch)\n")

    print("  READ THIS BEFORE QUOTING ANY NUMBER")
    print("    · Anonymous counts are distinct hashed networks, not people. Shared")
    print("      wifi and carrier NAT put several visitors behind one network.")
    if matched is None:
        print("    · No rate between the wall and account creation yet: signups only")
        print("      began recording their originating network on 2026-08-19, so")
        print("      earlier accounts carry no link.")
    print("    · Landing views come from Vercel Analytics and count a different")
    print("      population from the server rows above. Treat the pairing as")
    print("      directional, not as a single funnel.\n")

    if wall:
        print("  WALL  ->  ACCOUNT")
        if matched is None:
            print("    Not yet measurable. Accounts created before the signup event")
            print("    began recording its originating network carry no link.\n")
        else:
            rate = f"{matched / wall:.0%}" if wall else "—"
            print(f"    {matched} of {wall} networks that saw the prompt went on to create")
            print(f"    an account — {rate}.")
            print("    A floor, not a ceiling: someone who hits the wall on mobile data")
            print("    and registers on home wifi is two networks and will not match.\n")


if __name__ == "__main__":
    main()
