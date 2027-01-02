#!/usr/bin/env bash
# Phase 10 combined replay, SEGMENT 2 (ChatGPT approved a two-segment clean regression on 2027-01-02, because the whole run does not fit before the 06:30 IST start of the service window).
# Segment 1 = red-team/phase7/replay.sh (Phases 1-7 from an empty environment), then `node red-team/phase10/checkpoint.mjs save`.
# Segment 2 (this script, start after 06:30 IST, same stack, same commit, no reset or reseed in between): verify the checkpoint, then Phase 8, Phase 9 and Phase 10 journeys and their disposable-temple parts. No assertion is retried.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev/logs"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
ist=$(( (10#$(date -u +%H) * 60 + 10#$(date -u +%M) + 330) % 1440 )); need=${NEED:-480}
if [ "$ist" -lt 390 ] || [ $((ist + need)) -gt 1380 ]; then log "WINDOW REFUSED: it is $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST; segment 2 needs about $need minutes between 06:30 and 23:00 IST. Nothing was changed."; exit 5; fi
alive || { log "STACK NOT RUNNING: segment 2 continues the same stack; nothing was changed."; exit 6; }
log "SEGMENT 2 start $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST"; node red-team/phase10/checkpoint.mjs verify | tee -a "$ev/replay.log"; [ "${PIPESTATUS[0]}" = 0 ] || { log "CHECKPOINT NOT VERIFIED: segment 2 not started"; exit 9; }
fail=0
bash red-team/phase8/replay.sh --only 1 2 3 4 5 6 7 8 9 10 11 12 13 16 || fail=1
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard8a.log 2>&1
for s in phase4/setup15 phase8/setup14 phase8/journey14 phase8/journey15; do n="$(basename "$s")"; alive || { log "LIVENESS FAILED before $s"; exit 6; }; timeout 5400 node dev/red-team/$s.mjs > /tmp/replay-p8-$n.log 2>&1; rc=$?; cp /tmp/replay-p8-$n.log "$ev/logs/p8-$n.log"; log "$s: exit $rc: $(tail -1 /tmp/replay-p8-$n.log | cut -c1-120)"; [ $rc = 0 ] || fail=1; done
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard8b.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard8b.log | cut -c1-120)"
cd "$root"; bash red-team/phase9/replay.sh --only 1 2 5 8 9 6 7 || fail=1
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard9a.log 2>&1
for s in phase4/setup15 phase9/journey3 phase9/journey4; do n="$(basename "$s")"; alive || { log "LIVENESS FAILED before $s"; exit 6; }; timeout 3000 node dev/red-team/$s.mjs > /tmp/replay-p9-$n.log 2>&1; rc=$?; cp /tmp/replay-p9-$n.log "$ev/logs/p9-$n.log"; log "$s: exit $rc: $(tail -1 /tmp/replay-p9-$n.log | cut -c1-120)"; [ $rc = 0 ] || fail=1; done
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard9b.log 2>&1
cd "$root"; bash red-team/phase10/replay.sh --only 1 2 3 4 5 6 7 9 14 15 || fail=1
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard10a.log 2>&1
for s in phase4/setup15 phase10/setup19 phase10/journey8 phase10/setup20 phase10/journey10 phase10/journey11 phase10/journey12 phase10/journey13; do n="$(basename "$s")"; alive || { log "LIVENESS FAILED before $s"; exit 6; }; timeout 7200 node dev/red-team/$s.mjs > /tmp/replay-p10-$n.log 2>&1; rc=$?; cp /tmp/replay-p10-$n.log "$ev/logs/p10-$n.log"; log "$s: exit $rc: $(tail -1 /tmp/replay-p10-$n.log | cut -c1-120)"; [ $rc = 0 ] || fail=1; done
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard10b.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard10b.log | cut -c1-120)"
log "SEGMENT 2 DONE (fail=$fail)"; exit $fail
