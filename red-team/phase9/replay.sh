#!/usr/bin/env bash
# Phase 9 clean replay: rebuilds the golden temple from nothing by the Phase 8 replay (Phases 1 to 8, each with its own preflight, version and liveness checks), then runs the Phase 9 (Jewellery and heritage)
# journeys. No business assertion is ever retried. The replay never changes the clock and never bypasses the application's time rules; the service-window guard of Phase 8 applies (the whole run must fit in one IST day).
#   red-team/phase9/replay.sh            everything, the final clean replay (Phases 1-8, then Phase 9)
#   red-team/phase9/replay.sh --only 1 2 5 6 7   named golden journeys of Phase 9 on the running stack (3 and 4 need their own disposable temples: see below)
# Do not edit server/src or server/assets while it runs. Phases 4-6 scripts expect the tree at /home/user/myprayer (recorded in red-team/phase9/RELIABILITY-REGISTER.md, R9-2).
set -u
full=0
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev/logs"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
log "commit under test: $(git rev-parse HEAD) ($(git status --porcelain server/src server/assets | wc -l) uncommitted changes under server/src and server/assets)"
if [ "${1:-}" != "--only" ]; then bash red-team/phase8/replay.sh || { log "PHASE 1-8 REPLAY FAILED (exit $?)"; exit 8; }; list="1 2 5 8 9 6 7"; full=1; else shift; list="$*"; fi
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
run() { n="$1"; f="$2"; alive || { log "LIVENESS FAILED before $n"; exit 6; }; timeout 3000 node "dev/red-team/$f.mjs" > "/tmp/replay-$n.log" 2>&1; rc=$?; cp "/tmp/replay-$n.log" "$ev/logs/$n.log"; line="$(grep -E 'passed' /tmp/replay-$n.log | tail -1)"; log "$n exit $rc: $line"; a="$(echo "$line" | sed -n 's#^\([0-9]*\)/\([0-9]*\) passed.*#\1#p')"; t="$(echo "$line" | sed -n 's#^\([0-9]*\)/\([0-9]*\) passed.*#\2#p')"; [ -n "$a" ] && [ "$a" = "$t" ] || { log "CHECKS FAILED in $n"; return 1; }; return $rc; }
fail=0
for n in $list; do run "phase9-journey$n" "phase9/journey$n" || fail=1; done
# Order matters on the golden: 1 (records), 2 (issues and restorations), 5 (concurrency, object-store outage: stops and restarts the local object store), 8 (ritual cancelled, overdue custody on the guarded clock, suspension, EO replacement; restarts the stack twice), 9 (hundi find, donation receipt, insurance cycle on the guarded clock, restoration with Procurement, disposal refused, revaluation while issued), then 6 (reconciles every report) and 7 (46 PDFs).
if [ "$full" = 1 ]; then
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard9a.log 2>&1
  for s in phase4/setup15 phase9/journey3 phase9/journey4; do run "$(basename "$s")-p9" "$s" || fail=1; done
  node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard9b.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard9b.log | cut -c1-120)"
fi
log "DONE (fail=$fail)"; exit $fail
