#!/usr/bin/env bash
# Phase 10 clean replay: rebuilds the golden temple from nothing by the Phase 8 replay (Phases 1 to 8, with their own preflight, version and liveness checks), then runs the Phase 10 journeys on the golden.
# After Phase 9 merges this chains the Phase 9 replay instead (Phases 1 to 9). No business assertion is ever retried.
#   red-team/phase10/replay.sh             (everything, the final clean replay)
#   red-team/phase10/replay.sh --only 2 3  (named Phase 10 journeys on the running stack)
# Do not edit server/src or server/assets while it runs: the version check exists because that invalidates a run.
set -u
full=0
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
# Planned service window: Phase 10 journeys 2 and 5 schedule rounds at the next quarter hour and wait for them to start, so the whole run must fit inside one IST day. Full replay about 410 minutes.
ist=$(( (10#$(date -u +%H) * 60 + 10#$(date -u +%M) + 330) % 1440 )); need=475; [ "${1:-}" = "--only" ] && need=45
if [ "$ist" -lt 390 ] || [ $((ist + need)) -gt 1380 ]; then log "WINDOW REFUSED: it is $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST. The run needs about $need minutes and must start after 06:30 and finish before 23:00. Nothing was changed."; exit 5; fi
log "service window ok: $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST, about $need minutes needed"
log "commit under test: $(git rev-parse HEAD) ($(git status --porcelain server/src server/assets | wc -l) uncommitted changes under server/src and server/assets)"
if [ "${1:-}" != "--only" ]; then bash red-team/phase8/replay.sh || { log "PHASE 1-8 REPLAY FAILED (exit $?)"; exit 7; }; list="1 2 3 4 5 6 7 9 14"; full=1; else shift; list="$*"; fi
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for n in $list; do alive || { log "LIVENESS FAILED before phase10/journey$n"; exit 6; }; timeout 5400 node dev/red-team/phase10/journey$n.mjs > /tmp/replay-phase10-journey$n.log 2>&1; rc=$?; mkdir -p "$ev/logs"; cp /tmp/replay-phase10-journey$n.log "$ev/logs/journey$n.log"; log "phase10/journey$n: exit $rc: $(tail -1 /tmp/replay-phase10-journey$n.log | cut -c1-120)"; done
if [ "$full" = 1 ]; then
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard10a.log 2>&1
  for s in phase4/setup15 phase10/setup19 phase10/journey8 phase10/setup20 phase10/journey10 phase10/journey11 phase10/journey12 phase10/journey13; do n="$(basename "$s")"; alive || { log "LIVENESS FAILED before $s"; exit 6; }; timeout 5400 node dev/red-team/$s.mjs > /tmp/replay-phase10-$n.log 2>&1; rc=$?; mkdir -p "$ev/logs"; cp /tmp/replay-phase10-$n.log "$ev/logs/$n.log"; log "$s: exit $rc: $(tail -1 /tmp/replay-phase10-$n.log | cut -c1-120)"; done
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard10b.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard10b.log | cut -c1-120)"
fi
log "DONE"
