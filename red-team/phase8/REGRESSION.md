# Phase 8: regression (current)

Earlier failures, attempts and first-round numbers are in `HISTORICAL-FAILURES.md`.

## Final clean replay on the final head f4bedfe (2026-12-31, 06:40 to 11:40 IST)
One uninterrupted run from an empty stack (`red-team/phase8/replay.sh`, full mode, log `evidence/replay.log`, no assertion retried by the script): Phases 1 to 7 passed, then Phase 8 journeys 1 to 9, 11 to 13, 16 and the disposable-temple block: set-up 7/7 and 15/15, journey 14 36/36, journey 15 16/16, discard. Results: journey 1 12/12, 2 34/34, 3 15/15, 4 20/20, 5 20/20, 6 19/19, 7 35/35, 8 28/28, 9 19/19, 11 14/14, 12 21/21, 13 11/11, 16 23/23.
**One journey exited 1: journey 10 (recurrence boundaries).** Its first assertion created a series on 31 December at a hard-coded 06:xx IST time; the replay reached it at 11:24 IST on 31 December, so the application correctly refused a start in the past (`start_in_past`). That is a date in the journey that rotted (the same kind of fault as the attempt-3 journey 10 failure in `HISTORICAL-FAILURES.md`), not a product defect, and no production time rule was changed. The journey now uses evening slots (22:10 to 22:50 IST) and was run again on the same stack straight after the replay: **16/16 passed**. The first-run log is kept in `evidence/logs-journey10-first-run-start-in-past.log`. This is the one deviation from "uninterrupted and clean".
The golden holds eleven staff accounts and one temple; earlier modules stay active; the disposable temples are removed (the replay discards them).

## Before that replay
Functional changes after the earlier clean replay (ca39246): Deity Home Booking payment status (DD-127), refusal of ritual and deity requests naming another temple (DD-128), report fixes (DD-129). Rerun on the final code: journeys 3 (15/15), 4 (20/20), 11 (14/14), 16 (23/23), new journeys 14 (36/36) and 15 (16/16). Full server suite 1235/1235, `tsc --noEmit` clean, CI acceptance and browser green on f4bedfe (earlier red runs of a595d08 and 14e23ed happened between 23:52 and 00:00 IST across the date change and are not product defects).
