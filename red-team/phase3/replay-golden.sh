#!/usr/bin/env bash
# Rebuilds the golden environment from clean: reset, start, Phase 1 + Phase 2 journeys.
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer
red-team/reset.sh > /tmp/reset.log 2>&1
(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)
red-team/wait-ready.sh 240 || exit 1   # real readiness (healthz ok AND the sign-in page served), not just any answer
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
node dev/red-team/verify-clean.mjs --fresh | tail -1
for j in phase1/journey phase1/journey2 phase2/journey; do n=$(echo $j | tr / -); timeout 600 node dev/red-team/$j.mjs > /tmp/replay-$n.log 2>&1; echo "$j: $(tail -1 /tmp/replay-$n.log)"; done
node dev/red-team/verify-clean.mjs --phase2 | tail -1
