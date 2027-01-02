# Phase 9 report: Jewellery and heritage management

Branch `red-team/phase9-jewellery-and-heritage` from main 81c4afe8. One PR, no deploy. Module key `heritage`.

> **Final acceptance summary (authoritative): see "Round 3" at the end of this file.** Everything above it is the historical record of the first and second submissions. Statements there about failures, gaps or scenarios "not exercised" (for example the four disclosed browser gaps, the date-dependent reports test and the partly viewed PDFs) are superseded: all were resolved in Round 3 and the original failure evidence is kept unchanged in `evidence/`, `DEFECT-REGISTER.md` and `RELIABILITY-REGISTER.md`.

## Models
Research and policy: Fable was preferred for research; this thread ran on Sonnet 5.5 throughout (recorded substitution). Build and browser testing: Sonnet.

## What was built
Asset master (Kannada name, dimensions, acquisition date, weight only where meaningful, unknown stays unknown); precious gift lots (one asset per line, transfer twice creates nothing); required ritual link or stated non-ritual reason on issue; suspension and independent reinstatement; restoration lifecycle with three independent people; temporary custody (at most 90 days); custodian replacement; photography restriction; disposal switched off until a departmental order (JH-14); 23 reports (page, CSV, A4 print, English and Kannada), EO dashboard, DC counts-only dashboard; guide, workflow and task-guidance entries. Decisions DD-130..DD-149 in `red-team/DEPARTMENTAL-DECISIONS.md` (all Pending for the department).

## Evidence
See TEST-MATRIX.md (journeys 1-7 and scenario map), TRACEABILITY.md, DEFECT-REGISTER.md, RELIABILITY-REGISTER.md, HRCE-PRIMARY-SOURCES.md, MARKET-RESEARCH.md, CAPABILITY-ASSESSMENT.md, FILES-AND-STACK.md. Raw evidence: `evidence/` (journey reports, replay log and logs, reconciliation JSON), `pdf/` (46 A4 PDFs), `shots/`.

| Check | Result |
|---|---|
| tsc | clean |
| Full suite, final code (1244 tests) | 1240 pass; 4 failed: 3 fixed (new workflow paths had no guide actions; rerun 23/23 on guide-roles, how-it-works, workflow-coverage), 1 is `reports-ui-contract`, which fails on the 1st of any month and also fails on main 81c4afe8 on 2027-01-01 (D9-8). Not caused by this phase; rerun after 1 Jan |
| Journeys on golden and disposable temples | 1: 26/26, 2: 32/32, 3: 22/22, 4: 13/13, 5: 12/12, 6: 26/26, 7: 1/1 |
| All 23 reports reconciled one by one to database records | 26/26 (journey 6, `evidence/journey6-reconciliation.json`) |
| 46 PDFs | written; pages inspected: register (Kannada), pending (English and Kannada). Kannada shapes render correctly; Kannada labels for item kinds and pending-row types were missing and were added (DD-149) |
| Clean replay of Phases 1-8 on final server code | one uninterrupted pass (started 15:44 IST after an earlier attempt was killed by a session restart at 14:03 IST) |

## Honest limits (historical, as of the second submission; resolved items are marked superseded in Round 3)
- The clean replay ran on eca95349. Phase 9 journeys 1, 2, 6, 7 passed in it. Journey 5 (hard-coded path to my working tree) and journeys 3 and 4 (opened modules from the wrong page) failed in that replay for journey-script reasons, not product reasons; fixed in 567930cb (journey files and replay.sh only; `server/src` and `server/assets` unchanged since eca95349) and rerun on it: 3 = 22/22, 4 = 13/13, 5 = 12/12, 6 = 26/26, 7 = 1/1. So the Phase 9 part is not one single uninterrupted pass. The replay script now also counts failed checks (it first reported "fail=0" despite them).
- Not exercised in the browser: a ritual cancelled while an item is issued through a real Phase 8 occurrence, account-level suspension of a custodian holding items, temporary-custody overdue, custodian replacement by the EO page. Integration tests and the overdue report cover them (TEST-MATRIX.md, D9-5).
- HRCE primary sources: the Act was read through India Code (s.31, s.38-41, s.49); the Rules and any departmental SOP were not found online. Wording of the decisions must be confirmed by the department.
- Defaults-ports: this thread ran in its own container with the default ports; accepted by ChatGPT, recorded in FILES-AND-STACK.md. Phase 10 was told the shared-file list.
- CI: the existing reports-ui-contract test will be red on 1 Jan for the reason above; rerun after midnight IST on 2 Jan.

## Round 3 (2027-01-01 to 2027-01-02): what ChatGPT asked for after the second review

| Requirement | Result | Evidence |
|---|---|---|
| Ritual cancelled while issued, custodian suspended, temporary custody overdue (guarded clock), EO replacement with acknowledged handover | Journey 8, 32/32 | evidence/journey8-report.json |
| Real Phase 4 hundi find enters the register (count, custody, valuation, acquisition report) | Journey 9 part A | journey9-report.json |
| Real Fund Collection donation receipt on a gift lot, assets linked, no second revenue line (donations count and total unchanged) | Journey 9 part B | same |
| Insurance: propose, approve, bind, claim, expiry on the guarded clock, renewal, all through the pages | Journey 9 part C | same |
| Restoration linked to an approved Procurement purchase request (made-up request refused) | Journey 9 part D, DD-151 | same |
| Unauthorised disposal and write-off refused | Journey 9 part E | same |
| Revaluation while issued leaves holder and issue unchanged | Journey 9 part F | same |
| All 46 PDFs inspected | Done, four defects fixed (D9-9..D9-12), DD-152/153 | evidence/pdf-visual-review.md, pdf/, shots/ |
| Date-dependent reports test fixed at the root | Clock pinned in the test world; proved on 1 Jan, a normal day, month end | evidence/reports-contract-date-fix.md |
| Full server suite | 1244/1244 on cb197b71 | CI acceptance and browser green on cb197b71 |
| One uninterrupted replay with the new journeys | Second full replay on deb9971f from a clean start: Phases 1-8 and Phase 9 journeys 1, 2, 5, 8, 9, 6, 7 then disposable journeys 3 and 4, fail=0 | evidence/replay.log, replay-stdout.log |

The first replay (on cb197b71) passed the same way except that journey 9 crashed on a script defect (it assumed a hundi count already existed on the golden). That is kept in evidence/first-replay-journey9-script-defect and is why a second full replay was run.

Application code changed since the accepted Phases 1-8 replays only in heritage files (heritage-reports.ts, heritage-phase9.ts, guide-actions.ts, guides.js) and the heritage-scoped rule in report-print.css; the Phases 1-8 replay was nevertheless repeated in full in this run.
