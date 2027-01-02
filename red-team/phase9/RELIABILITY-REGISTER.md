# Phase 9: reliability register

Limits of the test method, not product defects. Nothing is closed by bypassing time or security rules in production code.

| # | Limit | Effect | Control |
|---|---|---|---|
| R9-1 | Inherited from Phase 8 (R1-R9): time-dependent journeys, IST-midnight false reds in CI, state-dependent journeys. | A replay or CI run can fail on the clock. | Phase 8 service-window guard in `replay.sh`; CI rerun after 00:15 IST. |
| R9-2 | Phase 4-6 replay scripts and `phase4/txt.mjs` hard-code `cd /home/user/myprayer`. | A replay from another path crashed in Phase 6. | The final replay tree lives at that path; the working tree was moved aside. |
| R9-3 | Phase 6 journey 9 restarts the stack with the default `/home/user/tools/mongo/bin/mongod`. | Stack died mid-replay in a fresh container. | Symlink to the installed mongod before replay. |
| R9-4 | `start.sh` refuses to start while the server runs, so restarting only the object store needs `stop.sh` then `start.sh` (data kept). | journey 5 first failed recovery for a harness reason. | journey 5 does stop + start. |
| R9-5 | Report period is capped at 92 days (shared report router). | A journey asking for a long period gets `invalid_period`. | journey 6 and 7 use the last 90 days; all golden data falls inside it. |
| R9-6 | Two parallel module threads share default ports. | Only safe in separate containers. | ChatGPT accepted default ports with fully independent containers; recorded in FILES-AND-STACK.md. |
