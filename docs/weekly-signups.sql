-- BankerAI weekly scorecard: signups, sources, activation, referrals, payers
--
-- The Monday read for the 10,000 users plan (Claude Doc "BankerAI: 10,000
-- Users Plan", 9 Nov 2026). Read-only. Every result is a count, a rate or a
-- bucket: no emails, no names, and no member's personal referral code
-- (member referrals are grouped as one source; channel tags such as
-- WACOMMUNITY and partner codes, which belong to businesses, are shown).
--
-- How to run (owner only):
--   railway connect Postgres
--   \i docs/weekly-signups.sql
-- Paste the output back into the session. Nothing here writes, and the
-- transaction is rolled back at the end either way.
--
-- Definitions:
--   week       Monday to Sunday, Lagos time. The current week is partial
--              and is marked so.
--   source     where an account came from, first match wins:
--                partner: <code>   a partner link (?partner=...), first touch
--                member referral   a member's invite link (?ref=<member code>)
--                tag: <TAG>        a channel tag in ?ref= that is not a member
--                                  (e.g. WACOMMUNITY)
--                paid at checkout  created by paying before signing up
--                untagged          everything else: search, direct, word of
--                                  mouth, links shared without a tag
--   activated  a signed-in Match Predictor check within 7 days of signup.
--              A week younger than 7 days is shown as pending, not as zero.
--   payer      first confirmed payment (Paystack ledger, Paystack
--              charge.success events, or a USDT payment marked paid), the
--              same definition as docs/growth-plan-2026-11.sql. Trial and
--              referral grants are never payments.

\set ON_ERROR_ROLLBACK on

-- The one statement outside the read-only transaction: a TEMPORARY view,
-- which lives only in this psql session and writes to no table. Postgres
-- refuses to create even a temporary view inside a READ ONLY transaction.
CREATE OR REPLACE TEMP VIEW scorecard_accounts AS
SELECT
    lower(u.email) AS email,
    date_trunc('week', (u.created_at::timestamptz) AT TIME ZONE 'Africa/Lagos')::date AS signup_week,
    (u.created_at::timestamptz) AS created_at,
    CASE
        WHEN pa.user_email IS NOT NULL THEN 'partner: ' || pa.partner_code
        WHEN NULLIF(u.referred_by, '') IS NOT NULL
             AND EXISTS (SELECT 1 FROM users m WHERE m.referral_code = u.referred_by)
            THEN 'member referral'
        WHEN NULLIF(u.referred_by, '') IS NOT NULL THEN 'tag: ' || upper(u.referred_by)
        WHEN u.signup_source = 'paystack_checkout' THEN 'paid at checkout'
        ELSE 'untagged (search, direct, word of mouth)'
    END AS source
FROM users u
LEFT JOIN partner_attributions pa ON lower(pa.user_email) = lower(u.email)
WHERE NULLIF(u.created_at, '') IS NOT NULL;

BEGIN TRANSACTION READ ONLY;

\echo '== S1  Accounts against the plan''s month-end targets'
WITH targets(month, target) AS (
    -- Reset 9 Nov 2026 from the first scorecard (309 accounts, 1.4 a day):
    -- the owner kept 10,000 by June 2027 and the climb starts from today.
    VALUES ('2026-11', 340), ('2026-12', 600), ('2027-01', 1100), ('2027-02', 1900),
           ('2027-03', 3100), ('2027-04', 4800), ('2027-05', 7100), ('2027-06', 10000)
)
SELECT t.month,
       t.target,
       (SELECT COUNT(*) FROM scorecard_accounts a
        WHERE a.created_at < (to_date(t.month, 'YYYY-MM') + INTERVAL '1 month')
                             AT TIME ZONE 'Africa/Lagos') AS accounts_so_far,
       CASE WHEN to_date(t.month, 'YYYY-MM') > (now() AT TIME ZONE 'Africa/Lagos')::date
            THEN 'not started'
            WHEN (to_date(t.month, 'YYYY-MM') + INTERVAL '1 month')::date
                 > (now() AT TIME ZONE 'Africa/Lagos')::date
            THEN 'in progress' ELSE 'closed' END AS month_status
FROM targets t
ORDER BY t.month;

\echo '== S2  New accounts per week, last 12 weeks'
SELECT signup_week,
       COUNT(*) AS new_accounts,
       -- A partial week divides by the days it has had, not by 7.
       ROUND(COUNT(*)::numeric / LEAST(7, (now() AT TIME ZONE 'Africa/Lagos')::date - signup_week + 1), 1) AS per_day,
       CASE WHEN signup_week = date_trunc('week', now() AT TIME ZONE 'Africa/Lagos')::date
            THEN 'partial week' ELSE '' END AS note
FROM scorecard_accounts
WHERE signup_week >= date_trunc('week', now() AT TIME ZONE 'Africa/Lagos')::date - 77
GROUP BY 1
ORDER BY 1 DESC;

\echo '== S3  New accounts by source, last 8 weeks'
SELECT signup_week, source, COUNT(*) AS new_accounts,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (PARTITION BY signup_week), 1) AS pct_of_week
FROM scorecard_accounts
WHERE signup_week >= date_trunc('week', now() AT TIME ZONE 'Africa/Lagos')::date - 49
GROUP BY 1, 2
ORDER BY 1 DESC, 3 DESC;

\echo '== S4  Activation: signed-in Predictor check within 7 days, by signup week'
SELECT a.signup_week,
       COUNT(*) AS new_accounts,
       CASE WHEN a.signup_week + 7 + 7 > (now() AT TIME ZONE 'Africa/Lagos')::date
            THEN NULL
            ELSE COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM analytics_events e
                WHERE e.event_type = 'predict_call'
                  AND lower(e.user_email) = a.email
                  AND e.created_at::timestamptz >= a.created_at
                  AND e.created_at::timestamptz < a.created_at + INTERVAL '7 days'))
       END AS activated,
       CASE WHEN a.signup_week + 7 + 7 > (now() AT TIME ZONE 'Africa/Lagos')::date
            THEN 'pending' ELSE '' END AS note
FROM scorecard_accounts a
WHERE a.signup_week >= date_trunc('week', now() AT TIME ZONE 'Africa/Lagos')::date - 56
GROUP BY a.signup_week
ORDER BY a.signup_week DESC;

\echo '== S5  Referral rewards given per week (live from 9 Nov 2026)'
SELECT date_trunc('week', (e.created_at::timestamptz) AT TIME ZONE 'Africa/Lagos')::date AS week,
       COALESCE(e.event_data::json->>'kind', 'unknown') AS kind,
       COUNT(*) AS rewards,
       COALESCE(SUM((e.event_data::json->>'days')::int), 0) AS days_granted
FROM analytics_events e
WHERE e.event_type = 'referral_reward'
GROUP BY 1, 2
ORDER BY 1 DESC, 3 DESC;

\echo '== S6  New payers per week, by the source of their account'
WITH first_payment AS (
    SELECT lower(email) AS email, MIN(paid_at::timestamptz) AS paid_at
    FROM payment_transactions WHERE status = 'success' GROUP BY 1
    UNION ALL
    SELECT lower(user_email), MIN(first_received_at::timestamptz)
    FROM payment_events
    WHERE event_type = 'charge.success' AND COALESCE(user_email, '') <> ''
    GROUP BY 1
    UNION ALL
    SELECT lower(email), MIN(updated_at::timestamptz)
    FROM crypto_payments WHERE status = 'paid' GROUP BY 1
), payers AS (
    SELECT email, MIN(paid_at) AS first_paid_at FROM first_payment GROUP BY 1
)
SELECT date_trunc('week', p.first_paid_at AT TIME ZONE 'Africa/Lagos')::date AS week,
       COALESCE(a.source, 'no account row') AS source,
       COUNT(*) AS new_payers
FROM payers p
LEFT JOIN scorecard_accounts a ON a.email = p.email
WHERE p.first_paid_at >= now() - INTERVAL '8 weeks'
GROUP BY 1, 2
ORDER BY 1 DESC, 3 DESC;

ROLLBACK;
