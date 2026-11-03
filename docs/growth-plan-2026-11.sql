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
