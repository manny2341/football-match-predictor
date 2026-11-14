-- Void pending picks_history rows that can never be graded.
--
-- These rows have an empty match_date. backfill_results() selects on
--   correct IS NULL AND match_date < today AND match_date != ''
-- so they are skipped forever, and match_date is part of the UNIQUE key,
-- so an undated fixture can overwrite another one.
--
-- record_pick() now rejects these at the write path (nigeria/db.py,
-- validate_pick), so this is a one-off classification of pre-validation rows.
-- Ledger rows are never deleted.
--
-- REVIEW BEFORE RUNNING. Nothing here executes automatically.
-- Generated from live data: 0 row(s).

BEGIN;

-- 1. Confirm the pending-only scope before voiding.
SELECT id, match_date, league, home, away, pick_label, created_at
  FROM picks_history
 WHERE (match_date IS NULL OR TRIM(match_date) = '')
   AND correct IS NULL AND COALESCE(voided, 0) = 0;

-- 2. Expected row count.
SELECT COUNT(*) AS rows_to_void
  FROM picks_history
 WHERE (match_date IS NULL OR TRIM(match_date) = '')
   AND correct IS NULL AND COALESCE(voided, 0) = 0;

-- 3. Keep the row and mark only an ungraded entry void.
UPDATE picks_history
   SET voided = 1,
       void_reason = 'missing kickoff date; cannot grade'
 WHERE (match_date IS NULL OR TRIM(match_date) = '')
   AND correct IS NULL AND COALESCE(voided, 0) = 0;

-- 4. Verify, then COMMIT. ROLLBACK if the count looks wrong.
SELECT COUNT(*) AS remaining_invalid
  FROM picks_history
 WHERE (match_date IS NULL OR TRIM(match_date) = '')
   AND correct IS NULL AND COALESCE(voided, 0) = 0;

-- Change the final ROLLBACK to COMMIT only after reviewing the counts
ROLLBACK;  -- default to safe, change to COMMIT deliberately
