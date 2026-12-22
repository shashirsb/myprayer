#!/usr/bin/env bash
# Rebuilds the golden environment from clean: reset, start, Phase 1 + Phase 2 journeys.
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer
red-team/reset.sh > /tmp/reset.log 2>&1
(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)
for i in $(seq 1 120); do curl -sk -m 2 https://localhost:8232/healthz 2>/dev/null | grep -q . && break; sleep 2; done
sleep 5; (cd /home/user/myprayer/server && node dev/red-team/phase3/warmup.mjs >/dev/null 2>&1)
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
node dev/red-team/verify-clean.mjs --fresh | tail -1
for j in phase1/journey phase1/journey2 phase2/journey; do n=$(echo $j | tr / -); for try in 1 2 3; do timeout 600 node dev/red-team/$j.mjs > /tmp/replay-$n.log 2>&1; grep -q "FAIL J01" /tmp/replay-$n.log || break; sleep 20; done; echo "$j: $(tail -1 /tmp/replay-$n.log)"; done
node dev/red-team/verify-clean.mjs --phase2 | tail -1
