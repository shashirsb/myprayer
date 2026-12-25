#!/usr/bin/env bash
# Rebuilds the golden environment for Phase 5: Phase 1 and 2 journeys (golden people), Phase 3 activation (E-ticketing + Online Booking), Phase 4 activation (Fund Collection + funds), then Phase 5 activation and setup.
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer
red-team/reset.sh > /tmp/reset.log 2>&1
(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)
red-team/wait-ready.sh 240 || exit 1
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for j in phase1/journey phase1/journey2 phase2/journey phase3/journey1 phase3/journey2 phase3/journey5 phase4/journey1 phase4/journey2 "$@"; do n=$(echo $j | tr / -); timeout 900 node dev/red-team/$j.mjs > /tmp/replay-$n.log 2>&1; echo "$j: $(tail -1 /tmp/replay-$n.log)"; done
