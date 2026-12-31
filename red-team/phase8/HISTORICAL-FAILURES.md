# Phase 8: historical failures and earlier attempts (kept, not hidden)

These are results that were true at the time and were later fixed or explained. The current results are in `REGRESSION.md`, `TEST-MATRIX.md` and `TRACEABILITY.md`; nothing here describes the present state.

## First-round results (2026-12-29)
- Full suite: 1234 tests, 1233 passed; the one failure (`workflow-coverage`, a staff-form coverage test that could not see three dynamically named decision forms) was fixed and re-run green.
- Journey 2 passed 33/34 and journey 3 14/15 on their first runs: in both, the miss was a wrong check in the journey (a wrong page for the DC dashboard), corrected.
- A Phase 1 to 7 replay started on 2026-12-28 stopped after Phase 7 journey 2: Phase 6 journey 15 failed on the kitchen service window because the container clock was past IST midnight; Phase 7 journey 3 failed by cascade (P8-H01, reliability register R1).
- "Final replay not yet performed": at that time the uninterrupted replay had not been run; it was later run in IST daytime (below).

## Replay attempts (2026-12-29 and 2026-12-30)
- Attempt 1 (night, after IST midnight): stopped; Phase 6 journey 15 and Phase 7 journey 3 fail after IST midnight. The replay now refuses to start outside 06:30 to 23:00 IST.
- Attempt 2 (morning): Phases 1 to 7 and journeys 1 to 4 passed; stopped because journey 5 would have waited past its 30 minute limit for a free priest slot (a journey 2 ritual occupies the priests near the clock time). Limit raised to 90 minutes.
- Attempt 3 (`evidence/replay-attempt3-journey10-date-and-tap-target.log`): journey 10 failed on a hard-coded date (30 Dec was by then in the past) and journey 12 failed on a real phone tap target (the ritual number link, 17 px; fixed by a 40 px rule). Both then passed on their own (16/16, 21/21). Journeys 5 and 6 also sat idle after finishing because their database connection stayed open; the shared helper now ends the process after the report.
- Attempt 4 was killed by a session restart after Phase 1; attempt 5 (commit ca39246) is the clean pass recorded in `REGRESSION.md`.

## Journey set-up failures while building journeys 14 to 16 (2026-12-30)
- Journey 14 first run 32/36: wrong sankalpa mode word (`required`; the system word is `mandatory`), series dates beyond the 90 day horizon, a booking list read that hides sankalpa from the administrator by design (check changed to the Executive Officer's sankalpa list), and a check that searched the page for a series number the page does not print (changed to the decision form's series id).
- Journey 15 first run 13/16: the booking id field was read from the wrong key; the check for "the earlier Officer is not named" matched the new login (`syn-iso-eo7r` starts with `syn-iso-eo7`). Both were journey errors and were corrected; the product behaved correctly.
- Journey 16 first run 16/23: three journey mistakes (the link between a ritual and its bookings includes whole-day slots made before the link existed; the qualification could not be recorded by the Chief Priest) and two product defects, P8-D20 and P8-D21, fixed.

## Final replay on f4bedfe (2026-12-31)
- Journey 10 exited 1 on its first assertion: a series created for 31 December at a hard-coded 06:xx IST time was refused as `start_in_past` because the journey ran at 11:24 IST on that day. Cause: hard-coded date and time in the journey. Fixed first with evening slots, then permanently with dates built from today (R8); rerun 16/16 twice. Evidence: `evidence/logs-journey10-first-run-start-in-past.log`.
- CI runs of heads 14e23ed and a595d08 failed between 23:52 and 00:00 IST (browser journeys refuse "too close to IST midnight"; the day-in-numbers report tests compare a UTC day with an IST day). The same head f4bedfe passed after midnight.
