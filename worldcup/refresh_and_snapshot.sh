#!/bin/bash
# Hourly WC refresh + timestamped snapshot.
# Cron entry (installed by install_snapshot_cron.sh):
#   0 * * * * bash /path/to/worldcup/refresh_and_snapshot.sh
set -e

cd /Users/steadymanny/football-match-predictor
PY=/Library/Frameworks/Python.framework/Versions/3.13/bin/python3
DATA=worldcup/data
SNAP=$DATA/snapshots
mkdir -p "$SNAP"

# 0. Stop once the tournament is over.
#
# All 104 matches finished on 2026-07-19, but this script kept running hourly:
# it re-scraped, failed on network errors 507 times, grew wcupdate.log to 664K,
# and wrote 34 snapshots byte-identical to ones already committed. There is
# nothing left to refresh, so exit before doing any work.
#
# The guard reads local data only — no network — so it stays cheap and can't
# itself fail the way the scrape did.
if [ -f "$DATA/live_matches.csv" ]; then
    REMAINING=$($PY -c "
import pandas as pd
df = pd.read_csv('$DATA/live_matches.csv')
print((~df['status'].eq('FINISHED')).sum())
" 2>/dev/null || echo "unknown")
    if [ "$REMAINING" = "0" ]; then
        echo "→ tournament complete (every match FINISHED); nothing to refresh."
        echo "  Remove the cron entry to stop these hourly wake-ups:  crontab -e"
        exit 0
    fi
fi

# 1. Refresh pipeline
$PY -m worldcup.scrape_data
$PY -m worldcup.seed_live
$PY -m worldcup.simulate live

# 2. Timestamped snapshot (append if same hour re-runs)
STAMP=$(date +%Y-%m-%d_%H)
cp "$DATA/tournament_probs_live.csv" "$SNAP/probs_${STAMP}.csv"
cp "$DATA/live_matches.csv"          "$SNAP/matches_${STAMP}.csv"

# 3. Also cut a "milestone" snapshot when the set of upcoming stages changes
# (so the retrospective post can compare pre-R32/pre-R16/pre-QF/pre-SF/pre-F odds
# without hunting through hourly snapshots).
STAGE=$(python3 -c "
import pandas as pd
df = pd.read_csv('$DATA/live_matches.csv')
upc = df[~df['status'].eq('FINISHED')]
print(sorted(upc['stage'].dropna().unique())[0] if not upc.empty else 'DONE')
")
MILESTONE="$SNAP/probs_pre_${STAGE}.csv"
if [ ! -f "$MILESTONE" ]; then
    cp "$DATA/tournament_probs_live.csv" "$MILESTONE"
    cp "$DATA/live_matches.csv"          "$SNAP/matches_pre_${STAGE}.csv"
    echo "  ★ milestone snapshot: pre-${STAGE}"
fi

echo "→ hourly snapshot saved: $STAMP  ·  stage: $STAGE"
