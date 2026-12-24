#!/usr/bin/env bash
# Rebuilds the golden environment from clean, replays phases 1-3, then every Phase 4 journey in order (J01-J04 online giving, J06-J07 hundi, J08 deposits, J09 corrections,
# J10 images, J11 security, J12 reports, J13 isolation with a disposable second temple, J14 restart, J19 governance (disposable), J20 first-time user, J21 outage, J22 report accuracy and PDFs). Prints one line per journey.
set -u
export MONGOD=/home/user/tools/mongo/bin/mongod CLICKHOUSE=/home/user/tools/ch WEED=/home/user/tools/swfs/weed
cd /home/user/myprayer; red-team/phase3/replay-golden.sh
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
run() { n=$(echo $1 | tr / -); timeout 900 node dev/red-team/$1.mjs ${2:-} > /tmp/replay-$n${3:-}.log 2>&1; echo "$1 ${2:-}: $(grep -c '^PASS' /tmp/replay-$n${3:-}.log) pass, $(grep -c "^FAIL" /tmp/replay-$n${3:-}.log) fail"; }
for j in phase3/journey1 phase3/journey2 phase3/journey5 phase4/journey1 phase4/journey2 phase4/journey3 phase4/journey4 phase4/journey6 phase4/journey7 phase4/journey8 phase4/journey9 phase4/journey10 phase4/journey11 phase4/journey12 phase4/journey16 phase4/journey17 phase4/journey18; do run $j; done
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 | tail -1 | cut -c1-200; node dev/red-team/phase4/setup15.mjs | tail -1 | cut -c1-200; run phase4/journey15
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 | tail -1 | cut -c1-200
node dev/red-team/phase4/setup19.mjs | tail -1 | cut -c1-200; run phase4/journey19
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 | tail -1 | cut -c1-200
run phase1/journey3; run phase4/journey13; node dev/red-team/discard-disposable.mjs --confirm-red-team-local | tail -1 | cut -c1-200
run phase4/journey14 save _save
cd /home/user/myprayer; red-team/stop.sh >/dev/null 2>&1; sleep 3; (nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &); red-team/wait-ready.sh 240 | tail -1
cd server; run phase4/journey14 check _check
node dev/red-team/verify-clean.mjs --phase2 | tail -1 | cut -c1-300
run phase4/journey20; SFX=Q$(date +%H%M) run phase4/journey21; SFX=R$(date +%H%M) run phase4/journey22
