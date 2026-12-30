# Phase 8: regression

- Full suite 2026-12-29: 1234 tests, 1233 passed, 1 failure (`workflow-coverage`, fixed and re-run green); `tsc` clean.
- A Phase 1 to 7 replay was started on 2026-12-28 and stopped after Phase 7 journey 2: Phase 6 journey 15 failed on the kitchen service window because the clock was past IST midnight, which made Phase 7 journey 3 fail by cascade. These are harness time-of-day effects, not product regressions (see P8-H01).
- Phase 1 to 6 journeys passed in that replay: Phase 1 (26/26, 38/38), Phase 2, Phase 3 (43/43, 18/18, 23/23), Phase 4 journey 1 (23/23), Phase 6 journeys (17/17, 33/33, 28/28, 12/12, 14/14, 22/22 and others), Phase 7 journeys 1 and 2 (17/17, 13/13).
- **The final uninterrupted replay (Phase 1 to 8) is still to be run in IST daytime.** Its result will be recorded here.

## Clean replay 2026-12-29 (commit 85bd0e7, IST daytime)
One uninterrupted run from an empty stack: Phase 1 to 7 journeys all passed (including Phase 6 journey 15 22/22 and Phase 7 journeys 1-17), then Phase 8 journey 1 12/12, journey 2 34/34, journey 3 15/15. No assertion was retried. The earlier failure of Phase 6 journey 15 was the container clock being past IST midnight (P8-H01), not a product defect. Not yet covered by journeys: public deity page in the browser, priest substitution on a disposable temple, sponsored seva, Stores materials, seva-linked prasada (listed in REPORT.md as open).

## Final replay 2026-12-30 (commit ca39246, IST daytime and evening, 17:35 to 22:25 IST)
One uninterrupted run from an empty stack (`red-team/phase8/replay.sh`, no assertion retried): Phase 1 to 7 journeys all passed, then Phase 8 journeys 1 to 13: 12/12, 34/34, 15/15, 20/20, 20/20, 19/19, 35/35, 28/28, 19/19, 16/16, 14/14, 21/21, 11/11; every journey exited 0. The "unexpected console/network errors" counts are the expected refusals the journeys provoke (409 and 403 answers), listed in each `evidence/journeyN-report.json`.
- The golden after the replay holds eleven staff accounts (one Ministry officer, one Executive Officer, nine others) and one temple; earlier modules stay active. Earlier-phase evidence files that the replay rewrites were restored from the branch, not committed.
- Test objects left on the golden (synthetic): deities from journey 4, seva-linked prasada items and serving times from journey 8, online booking enabled for Abhisheka (journey 9), orders and rituals from the journeys.

### Earlier replay attempts (kept, not hidden)
- Attempt 1 (2026-12-29 night, IST after midnight): stopped; Phase 6 journey 15 and Phase 7 journey 3 fail after IST midnight. The replay now refuses to start outside 06:30 to 23:00 IST.
- Attempt 2 (2026-12-30 morning): Phases 1 to 7 and journeys 1 to 4 passed; stopped because journey 5 would have waited past its 30 minute limit for a free priest slot (a journey 2 ritual occupies the priests near the clock time). Limit raised to 90 minutes, window guard to 185 minutes.
- Attempt 3 (log `evidence/replay-attempt3-journey10-date-and-tap-target.log`): journey 10 failed on a hard-coded date (30 Dec was by then in the past; dates now start 31 Dec) and journey 12 failed on a real phone tap target (the ritual number link, 17 px; fixed by a 40 px rule). Both then passed on their own (16/16, 21/21). Journeys 5 and 6 also sat idle after finishing because their database connection stayed open; the shared helper now ends the process after the report.
- Attempt 4 was killed by a session restart after Phase 1; attempt 5 above is the clean pass.

### Final suite
Full server suite on the final commit: 1235 tests, 1235 passed, 0 failed; `tsc --noEmit` clean; CI (acceptance and browser) green on the pushed head.
