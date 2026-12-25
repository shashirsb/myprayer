# Phase 5 regression

- Full server suite on the final code: 1166 of 1166 pass (`npm test`, cascade approvals, about 12 minutes). Earlier in the phase 1163 passed and three failed; the three were a name-rule fixture clash and two gate tests that assumed stays were closed for every kind (P5-D17), fixed in the tests, not skipped.
- Type check (`tsc --noEmit`): clean.
- Phases 1 to 3 replayed from a clean environment before the Phase 5 journeys: Phase 1 26/26 and 38/38, Phase 2 journey (the known mid-run "400 password/change" retry line, final clean check shows 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, 5 people), Phase 3 activation 43/43, 18/18, 23/23.
- Golden after Phase 5: the same five people; E-ticketing, Online Booking and Accommodation open through the real approval workflow. The disposable temples were removed with `discard-disposable.mjs --phase4`.
- Known reliability item kept, not skipped: the e-ticketing gate-exceptions timing test under parallel load (Phase 4 register).
