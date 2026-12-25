# Phase 5 regression

- Full server suite on the final code: 1182 of 1182 pass (`npm test` with cascade approvals, about 8 minutes). An earlier run during the round had one failure, a grievance test that reads the data mart under parallel load ("not in evidence or mart"); it passed alone and in this final run. It is recorded as a reliability item, not fixed here. The Phase 4 e-ticketing gate-exceptions timing item is also kept, not skipped.
- Type check (`tsc --noEmit`): clean.
- Clean replay from an empty environment (`replay.sh`), all passing: Phase 1 26/26 and 38/38; Phase 2 journey 30/30; Phase 3 activation 43/43, 18/18 and 23/23; **Phase 4 Fund Collection activation and funds 23/23 and 19/19 (restored and tested; the golden keeps Identity, E-ticketing, Online Booking, Fund Collection and Accommodation)**; then Phase 5 journeys 1 to 23 and the exhaustion script (`TEST-MATRIX.md`).
- Phase 2 "400 /v1/password/change" lines in the replay output are the deliberate refusals of weak new passwords inside the Phase 2 journey (a short or blocked password must be refused with 400); the journey then sets a strong one and finishes 30/30.
- Journey 9 and the outage journeys restart the server, always without the test-only cascade switch; a restart that inherited it once made the District Commissioner unable to decide, which is why the journeys now remove it.
- Disposable temples (two for journey 16, one for journey 17) were removed with `discard-disposable.mjs --confirm-red-team-local --phase4`; the golden environment ends with the same five people.
- Phase 4 handover re-confirmed on the final golden: counter donations and receipt verification 31/31, online giving per fund 34/34, image evidence 15/15.
