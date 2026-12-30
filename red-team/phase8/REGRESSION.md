# Phase 8: regression (current)

Earlier failures, attempts and first-round numbers are in `HISTORICAL-FAILURES.md`.

## Final clean replay (commit ca39246, 2026-12-30, 17:35 to 22:25 IST)
One uninterrupted run from an empty stack (`red-team/phase8/replay.sh`, no assertion retried): Phase 1 to 7 journeys all passed, then Phase 8 journeys 1 to 13: 12/12, 34/34, 15/15, 20/20, 20/20, 19/19, 35/35, 28/28, 19/19, 16/16, 14/14, 21/21, 11/11; every journey exited 0. The golden holds eleven staff accounts and one temple; earlier modules stay active.

## After that replay (functional changes and what was rerun)
Changes: Deity Home Booking payment status (DD-127), refusal of ritual and deity requests naming another temple (DD-128), report fixes for Stores-ledger material issues and asked refunds (DD-129).
- Journeys rerun on the final code: 3 (15/15), 4 (20/20), 11 (14/14), 16 (23/23), and the new journeys 14 (36/36) and 15 (16/16) on rebuilt disposable temples.
- Full server suite on the final code: 1235 tests, 1235 passed, 0 failed; `tsc --noEmit` clean.
- `replay.sh` now also runs journey 16 and the disposable-temple journeys (set-up, 14, 15, discard). **A repeat of the full replay on the final head was not run**: it needs 225 minutes inside the IST daytime window (reliability register R1) and the clock was past IST midnight when the last change was made.
- CI (acceptance and browser): see the PR for the final head.
