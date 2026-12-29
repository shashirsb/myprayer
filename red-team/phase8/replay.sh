#!/usr/bin/env bash
# Phase 8 clean replay: rebuilds the golden temple from nothing by the Phase 7 replay (Phase 1 to 7, with its own preflight, version and liveness checks), then runs the Phase 8 journeys on the golden.
# No business assertion is ever retried. Usage: red-team/phase8/replay.sh            (everything, the final clean replay)
#                                              red-team/phase8/replay.sh --only 1 3   (named Phase 8 journeys on the running stack)
# Do not edit server/src or server/assets while it runs: the Phase 7 version check exists because that invalidates a run.
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
log "commit under test: $(git rev-parse HEAD) ($(git status --porcelain server/src server/assets | wc -l) uncommitted changes under server/src and server/assets)"
if [ "${1:-}" != "--only" ]; then bash red-team/phase7/replay.sh || { log "PHASE 1-7 REPLAY FAILED (exit $?)"; exit 7; }; list="1 2 3 4"; else shift; list="$*"; fi
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
for n in $list; do alive || { log "LIVENESS FAILED before phase8/journey$n"; exit 6; }; timeout 1800 node dev/red-team/phase8/journey$n.mjs > /tmp/replay-phase8-journey$n.log 2>&1; log "phase8/journey$n: $(tail -1 /tmp/replay-phase8-journey$n.log | cut -c1-120)"; done
log "DONE"
