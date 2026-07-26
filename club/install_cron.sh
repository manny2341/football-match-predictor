#!/bin/bash
# Install the club-league auto-refresh cron entries.
# Run once:  bash ~/football-match-predictor/club/install_cron.sh

set -e

PY=/Library/Frameworks/Python.framework/Versions/3.13/bin/python3
DIR=/Users/steadymanny/football-match-predictor
LOG=/Users/steadymanny/clubupdate.log

# Preserve existing crontab (e.g. wcupdate) and append.
crontab -l 2>/dev/null > /tmp/current.cron.$$
cat >> /tmp/current.cron.$$ <<EOF

# Top-8 club leagues predictor — refresh Sun 23:00 + Wed 23:00
0 23 * * 0 cd $DIR && $PY -m club.scrape_data && $PY -m club.build_features && $PY -m club.fetch_fixtures && $PY -m club.simulate_season --sims 3000 >> $LOG 2>&1
0 23 * * 3 cd $DIR && $PY -m club.scrape_data && $PY -m club.build_features && $PY -m club.fetch_fixtures && $PY -m club.simulate_season --sims 3000 >> $LOG 2>&1
EOF

crontab /tmp/current.cron.$$
rm /tmp/current.cron.$$

echo "=== installed ==="
crontab -l
