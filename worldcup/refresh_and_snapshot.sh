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
