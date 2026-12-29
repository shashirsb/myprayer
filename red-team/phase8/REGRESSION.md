# Phase 8: regression

- Full suite 2026-12-29: 1234 tests, 1233 passed, 1 failure (`workflow-coverage`, fixed and re-run green); `tsc` clean.
- A Phase 1 to 7 replay was started on 2026-12-28 and stopped after Phase 7 journey 2: Phase 6 journey 15 failed on the kitchen service window because the clock was past IST midnight, which made Phase 7 journey 3 fail by cascade. These are harness time-of-day effects, not product regressions (see P8-H01).
- Phase 1 to 6 journeys passed in that replay: Phase 1 (26/26, 38/38), Phase 2, Phase 3 (43/43, 18/18, 23/23), Phase 4 journey 1 (23/23), Phase 6 journeys (17/17, 33/33, 28/28, 12/12, 14/14, 22/22 and others), Phase 7 journeys 1 and 2 (17/17, 13/13).
- **The final uninterrupted replay (Phase 1 to 8) is still to be run in IST daytime.** Its result will be recorded here.

## Clean replay 2026-12-29 (commit 85bd0e7, IST daytime)
One uninterrupted run from an empty stack: Phase 1 to 7 journeys all passed (including Phase 6 journey 15 22/22 and Phase 7 journeys 1-17), then Phase 8 journey 1 12/12, journey 2 34/34, journey 3 15/15. No assertion was retried. The earlier failure of Phase 6 journey 15 was the container clock being past IST midnight (P8-H01), not a product defect. Not yet covered by journeys: public deity page in the browser, priest substitution on a disposable temple, sponsored seva, Stores materials, seva-linked prasada (listed in REPORT.md as open).
