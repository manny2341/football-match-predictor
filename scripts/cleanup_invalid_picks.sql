-- Cleanup: picks_history rows that can never be graded.
--
-- These rows have an empty match_date. backfill_results() selects on
--   correct IS NULL AND match_date < today AND match_date != ''
-- so they are skipped forever, and match_date is part of the UNIQUE key,
-- so an undated fixture can overwrite another one.
--
-- record_pick() now rejects these at the write path (nigeria/db.py,
-- validate_pick), so this is a one-off cleanup of pre-validation rows.
--
-- REVIEW BEFORE RUNNING. Nothing here executes automatically.
-- Generated from live data: 9 row(s).

BEGIN;

-- 1. Confirm the scope before deleting.
SELECT id, match_date, league, home, away, pick_label, created_at
  FROM picks_history
 WHERE match_date IS NULL OR TRIM(match_date) = '';

-- 2. Expected row count.
SELECT COUNT(*) AS rows_to_delete
  FROM picks_history
 WHERE match_date IS NULL OR TRIM(match_date) = '';

-- 3. The delete. Predicate-based, so it stays correct even if ids shift.
DELETE FROM picks_history
 WHERE match_date IS NULL OR TRIM(match_date) = '';

-- Equivalent explicit form, for the ids present when this was generated:
-- DELETE FROM picks_history WHERE id IN (33, 32, 31, 30, 29, 28, 27, 26, 25);

-- 4. Verify, then COMMIT. ROLLBACK if the count looks wrong.
SELECT COUNT(*) AS remaining_invalid
  FROM picks_history
 WHERE match_date IS NULL OR TRIM(match_date) = '';

-- COMMIT;
ROLLBACK;  -- default to safe; change to COMMIT deliberately
