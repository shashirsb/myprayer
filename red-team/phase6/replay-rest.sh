#!/usr/bin/env bash
# Continues the Phase 6 replay after `replay.sh phase6/journey1 phase6/journey2 phase6/journey3` on the same stack: journeys 4 to 17, the two-temple scenarios on disposable temples,
# the governance temple, then journeys 19, 22, 24, 20, the exhaustion test and last the golden handover (journey 25). Logs: /tmp/replay-<name>.log
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer/server; export MYPRAYER_MINISTRY_APPROVALS=cascade
run() { n=$(echo $1 | tr / -); timeout 1500 node dev/red-team/$1.mjs > /tmp/replay-$n.log 2>&1; echo "$1: $(tail -1 /tmp/replay-$n.log | cut -c1-120)"; }
for j in phase6/journey4 phase6/journey5 phase6/journey6 phase6/journey7 phase6/journey8 phase6/journey9 phase6/journey10 phase6/journey11 phase6/journey12 phase6/journey13 phase6/journey14 phase6/journey15 phase6/journey16 phase6/journey17; do run $j; done
run phase4/setup15; run phase6/journey18; run phase6/journey23
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard1.log 2>&1; echo "discard: $(tail -1 /tmp/replay-discard1.log | cut -c1-120)"
run phase4/setup19; run phase6/journey21
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard2.log 2>&1; echo "discard: $(tail -1 /tmp/replay-discard2.log | cut -c1-120)"
for j in phase6/journey19 phase6/journey22 phase6/journey24 phase6/journey20 phase6/exhaustion phase6/journey25; do run $j; done
echo "DONE"
