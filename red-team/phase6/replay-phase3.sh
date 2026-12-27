#!/usr/bin/env bash
# Rebuilds golden (Phase 1, 2) then runs Phase 3 journeys in their own order (1 to 6), for the reports regression.
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer
red-team/reset.sh > /tmp/reset.log 2>&1
(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)
red-team/wait-ready.sh 240 || exit 1
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for j in phase1/journey phase1/journey2 phase2/journey phase3/journey1 phase3/journey2 phase3/journey3 phase3/journey4 phase3/journey5 phase3/journey6; do n=$(echo $j | tr / -); timeout 900 node dev/red-team/$j.mjs > /tmp/rp3-$n.log 2>&1; echo "$j: $(tail -1 /tmp/rp3-$n.log)"; done
