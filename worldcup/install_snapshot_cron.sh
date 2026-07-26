#!/bin/bash
# Replace the existing wcupdate cron entry with the snapshot-taking version.
# Run once:  bash ~/football-match-predictor/worldcup/install_snapshot_cron.sh

set -e

DIR=/Users/steadymanny/football-match-predictor
SCRIPT=$DIR/worldcup/refresh_and_snapshot.sh
LOG=/Users/steadymanny/wcupdate.log

# Preserve non-worldcup cron entries; replace/add the WC one.
crontab -l 2>/dev/null | grep -v -E "worldcup|wcupdate|refresh_and_snapshot" > /tmp/current.cron.$$
cat >> /tmp/current.cron.$$ <<EOF
# World Cup 2026 predictor — hourly refresh + timestamped snapshots
0 * * * * bash $SCRIPT >> $LOG 2>&1
EOF

crontab /tmp/current.cron.$$
rm /tmp/current.cron.$$

chmod +x $SCRIPT

echo "=== installed ==="
crontab -l
echo ""
echo "Snapshots will land in $DIR/worldcup/data/snapshots/"
echo "Watch:  tail -f $LOG"
