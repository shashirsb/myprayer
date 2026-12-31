#!/usr/bin/env bash
# Phase 8 clean replay: rebuilds the golden temple from nothing by the Phase 7 replay (Phase 1 to 7, with its own preflight, version and liveness checks), then runs the Phase 8 journeys on the golden.
# No business assertion is ever retried. Usage: red-team/phase8/replay.sh            (everything, the final clean replay)
#                                              red-team/phase8/replay.sh --only 1 3   (named Phase 8 journeys on the running stack)
# Do not edit server/src or server/assets while it runs: the Phase 7 version check exists because that invalidates a run.
set -u
full=0
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
# PLANNED SERVICE WINDOW (ChatGPT, Phase 8): several journeys (kitchen service windows in Phase 6, rituals that start "in a few minutes" in Phase 8) depend on the temple day. The replay never changes the clock
# and never bypasses the application's time rules; instead it refuses to start unless the whole run fits inside one IST day with a margin. Full replay: about 115 minutes. A refusal changes nothing.
ist=$(( (10#$(date -u +%H) * 60 + 10#$(date -u +%M) + 330) % 1440 )); need=225; [ "${1:-}" = "--only" ] && need=25
if [ "$ist" -lt 390 ] || [ $((ist + need)) -gt 1380 ]; then log "WINDOW REFUSED: it is $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST. The run needs about $need minutes and must start after 06:30 and finish before 23:00 IST (the temple day, kitchen service windows). Nothing was changed. Start it inside the window."; exit 8; fi
log "service window ok: $(printf '%02d:%02d' $((ist/60)) $((ist%60))) IST, about $need minutes needed"
log "commit under test: $(git rev-parse HEAD) ($(git status --porcelain server/src server/assets | wc -l) uncommitted changes under server/src and server/assets)"
if [ "${1:-}" != "--only" ]; then bash red-team/phase7/replay.sh || { log "PHASE 1-7 REPLAY FAILED (exit $?)"; exit 7; }; list="1 2 3 4 5 6 7 8 9 10 11 12 13 16"; full=1; else shift; list="$*"; fi
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for n in $list; do alive || { log "LIVENESS FAILED before phase8/journey$n"; exit 6; }; timeout 5400 node dev/red-team/phase8/journey$n.mjs > /tmp/replay-phase8-journey$n.log 2>&1; rc=$?; mkdir -p "$ev/logs"; cp /tmp/replay-phase8-journey$n.log "$ev/logs/journey$n.log"; log "phase8/journey$n: exit $rc: $(tail -1 /tmp/replay-phase8-journey$n.log | cut -c1-120)"; done
# Two disposable temples (Iso Seven and Iso Eight): multi-temple Rituals (14) and the Executive Officer's replacement (15), then removed straight away (the golden is untouched by them).
if [ "$full" = 1 ]; then
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard8a.log 2>&1
  for s in phase4/setup15 phase8/setup14 phase8/journey14 phase8/journey15; do n="$(basename "$s")"; alive || { log "LIVENESS FAILED before $s"; exit 6; }; timeout 5400 node dev/red-team/$s.mjs > /tmp/replay-phase8-$n.log 2>&1; rc=$?; mkdir -p "$ev/logs"; cp /tmp/replay-phase8-$n.log "$ev/logs/$n.log"; log "$s: exit $rc: $(tail -1 /tmp/replay-phase8-$n.log | cut -c1-120)"; done
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard8b.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard8b.log | cut -c1-120)"
fi
log "DONE"
