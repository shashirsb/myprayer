# Phase 6 regression

- **Full server suite and `tsc --noEmit`** on the final code: **1195 of 1195 pass** (`npm test` with cascade approvals, about 9 minutes); `tsc --noEmit` clean.
- **Clean replay from empty** (`replay.sh`): Phase 1 26/26 and 38/38; Phase 2 journey (ends on the deliberate weak-password 400 lines); Phase 3 43/43, 18/18, 23/23; Phase 4 23/23 and 19/19; Phase 5 16/16; Phase 6 journeys 1 to 20 and the exhaustion test all pass (TEST-MATRIX.md). Journey 21 passes 28/28 on a freshly set-up disposable temple.
- **Operational regression of earlier phases** (not only activation), run on a fresh golden after the Phase 6 changes: Phase 3 journey 3 (gate) 19/19, journey 4 (refund) 14/14, journey 5 (online) 23/23; Phase 4 journey 3 31/31, journey 4 34/34, journey 6 25/25, journey 7 20/20; Phase 5 journey 2 19/19, journey 3 20/20, journey 4 9/9, journey 5 17/17.
- **One real regression found and fixed:** the District Commissioner's waiting-changes heading was renamed for food and broke the Phase 5 journey 3 check; the heading now depends on what is waiting.
- **Phase 3 journey 6 (reports)** failed 11/18 on main and before; investigated in round 3: the report was right (4 sales, 14 tickets, ₹5,600 collected, ₹250 refunded, net ₹5,350) and the test had stale totals. The test now derives its expected values from the recorded sales and passes 18/18 (`j6-original-failure/` keeps the failed log, the fixed log and the explanation).
- **Not re-run:** the remaining Phase 3 journeys 7 to 15, Phase 4 journeys 8 to 22 and Phase 5 journeys 6 to 23 beyond those listed above, and Phase 1 and 2 beyond their golden journeys.
- Other modules' forms are unchanged: shared form changes were made opt-in and role-contract fixtures changed by additions only.


## Round 3 (27 December, final code)
- Full server suite: 1198 tests, 1198 pass, 0 fail (`MYPRAYER_MINISTRY_APPROVALS=cascade npm test`); `tsc --noEmit` clean.
- Operational regression on a fresh golden rebuilt after the last source change (Phase 1 26/26 and 38/38, Phase 2, Phase 3 43/43 style activation, Phase 4 activation 19/19, Phase 5 activation 16/16, Phase 6 journey 1 17/17): Phase 3 journey 3 19/19, journey 4 14/14, journey 6 18/18; Phase 4 journey 3 31/31, journey 4 34/34, journey 6 25/25, journey 7 20/20; Phase 5 journey 2 19/19, journey 3 20/20, journey 4 9/9, journey 5 17/17. The "unexpected console/network errors" counts in the logs are the deliberate refusals those journeys provoke.
- The delivered golden (Phase 6 end state) was set by J25 in the final clean replay (12/12): three-step price route, Kitchen In-Charge and Distribution Worker, earlier modules open, disposable temples discarded. The regression stack above is a separate rebuild and was not turned into the handover golden.
