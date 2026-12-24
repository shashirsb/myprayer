#!/usr/bin/env bash
# Rebuilds the golden environment from clean and replays phases 1-3 and the Phase 4 journeys given as arguments (default 1 2 3 4).
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer; red-team/phase3/replay-golden.sh
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for j in phase3/journey1 phase3/journey2 phase3/journey5 $(for n in ${@:-1 2 3 4}; do echo phase4/journey$n; done); do n=$(echo $j | tr / -); timeout 900 node dev/red-team/$j.mjs > /tmp/replay-$n.log 2>&1; echo "$j: $(grep -c '^PASS' /tmp/replay-$n.log) pass, $(grep -c '^FAIL' /tmp/replay-$n.log) fail"; done
