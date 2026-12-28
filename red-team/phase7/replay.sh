#!/usr/bin/env bash
# Phase 7 clean replay: rebuilds the golden temple from nothing (Phase 1 to 6 journeys, in order), then runs the Phase 7 journeys. No business assertion is ever retried.
# Harness checks added in Phase 7 (ChatGPT asked after the Phase 6 stale-server incident):
#   1. PREFLIGHT   the three tool binaries exist and run before anything is deleted (a wrong path once killed a replay half way, after a server restart);
#   2. CLEANUP     no Red Team process may be left over from an earlier run (red-team/stop.sh, then the ports must be free) before data is reset;
#   3. READINESS   wait-ready.sh (health answers AND the staff sign-in form is served);
#   4. VERSION     the running application started AFTER the newest source file was written, so it is the checked-out code, and the commit is recorded in evidence;
#   5. LIVENESS    the stack must still answer between journeys (a journey that restarts the server must restore it); a dead stack stops the replay instead of running journeys into it.
# Usage: red-team/phase7/replay.sh [--golden-only | phase7/journey3 ...]  (no argument: everything, the final clean replay). Do not edit server/src or server/assets while it runs: the version check exists because that invalidates a run.  (default: every Phase 7 journey listed in JOURNEYS7 below)
set -u
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"; cd "$root"
export MONGOD="${MONGOD:-/home/user/tools/mongo/bin/mongod}" CLICKHOUSE="${CLICKHOUSE:-/home/user/tools/ch}" WEED="${WEED:-/home/user/tools/swfs/weed}"
ev="$here/evidence"; mkdir -p "$ev"; log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a "$ev/replay.log"; }
# 1. preflight
for b in "$MONGOD" "$CLICKHOUSE" "$WEED"; do [ -x "$b" ] || { log "PREFLIGHT FAILED: $b is not an executable file. Nothing was changed."; exit 2; }; done
"$MONGOD" --version >/dev/null 2>&1 || { log "PREFLIGHT FAILED: mongod does not run"; exit 2; }
command -v node >/dev/null && command -v curl >/dev/null || { log "PREFLIGHT FAILED: node and curl are needed"; exit 2; }
[ -x /usr/bin/google-chrome ] || { log "PREFLIGHT FAILED: /usr/bin/google-chrome is missing"; exit 2; }
# 2. cleanup of leftovers
red-team/stop.sh >/dev/null 2>&1 || true
for p in 27117 8223 8231 8232 8333; do (exec 3<>/dev/tcp/127.0.0.1/$p) 2>/dev/null && { log "CLEANUP FAILED: port $p is still in use by a process that is not this tool's. Nothing was deleted."; exit 3; }; done
log "commit under test: $(git rev-parse HEAD) ($(git status --porcelain server | wc -l) uncommitted changes under server/)"
red-team/reset.sh > /tmp/reset.log 2>&1 || { log "RESET FAILED"; exit 3; }
(nohup red-team/start.sh > red-team/.local/stack.log 2>&1 &)
# 3. readiness
red-team/wait-ready.sh 240 || { log "NOT READY"; exit 4; }
# 4. version: the server process must be newer than every source file it runs
srv="$(cat red-team/.local/pids/server.pid 2>/dev/null | head -1)"
if [ -n "$srv" ] && [ -d /proc/$srv ]; then
  newer="$(find server/src server/assets -type f -newer /proc/$srv 2>/dev/null | head -3)"
  [ -z "$newer" ] || { log "VERSION CHECK FAILED: source files are newer than the running server ($newer). Restart the stack."; exit 5; }
  log "version check passed: the server (pid $srv) started after the newest source file"
else log "VERSION CHECK FAILED: no server process"; exit 5; fi
alive() { curl -sk -m 5 https://localhost:8232/healthz | grep -q '"ok":true'; }
cd server; export MYPRAYER_MINISTRY_APPROVALS=cascade
P16="phase1/journey phase1/journey2 phase2/journey phase3/journey1 phase3/journey2 phase3/journey5 phase4/journey1 phase4/journey2 phase5/journey1 phase6/journey1 phase6/journey2 phase6/journey3"
REGR7="phase3/journey4 phase4/journey3 phase4/journey9 phase6/journey9"
JOURNEYS7="phase7/journey1 phase7/journey2 phase7/journey3 phase7/journey4 phase7/journey5 phase7/journey9 phase7/journey10 phase7/journey11 phase7/journey12 phase7/journey15 phase7/journey16 phase7/journey17 phase7/journey18"
run() { n=$(echo "$1" | tr / -); alive || { log "LIVENESS FAILED before $1: the stack is not answering. Stopping."; exit 6; }; timeout 1500 node dev/red-team/$1.mjs > /tmp/replay-$n.log 2>&1; log "$1: $(tail -1 /tmp/replay-$n.log | cut -c1-120)"; }
if [ "${1:-}" = "--golden-only" ]; then for j in $P16; do run "$j"; done; bash "$root/red-team/phase6/replay-rest.sh" | tee -a "$ev/replay.log"; log "golden rebuilt (Phase 1 to 6); stack left running"; exit 0; fi
if [ $# -gt 0 ]; then for j in "$@"; do run "$j"; done; exit 0; fi
for j in $P16; do run "$j"; done
bash "$root/red-team/phase6/replay-rest.sh" | tee -a "$ev/replay.log"
for j in $JOURNEYS7; do run "$j"; done
# earlier modules, operated again now that Procurement and Stores is open at the golden temple (e-ticket refund, counter donations, donation corrections, paid food order with its financial lineage)
for j in $REGR7; do run "$j"; done
# two-temple isolation on disposable temples (removed straight after), then the outage journey (it restarts the server), then the golden handover
run phase4/setup15; run phase6/journey18; run phase7/journey6; run phase7/journey13; run phase7/journey14
# accommodation operated at Seven and Eight (Procurement and Stores open there), then the overdue-review clock journey and the Officer replacement (they must come last: they change who the Officer is)
run phase5/journey16; run phase7/journey19; run phase7/journey20
node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4 > /tmp/replay-discard7.log 2>&1; log "discard: $(tail -1 /tmp/replay-discard7.log | cut -c1-120)"
run phase7/journey7; run phase7/journey8
log "DONE"
