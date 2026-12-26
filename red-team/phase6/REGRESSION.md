# Phase 6 regression

- Full server suite on the final code: **1194 of 1194 pass** (`npm test` with cascade approvals, about 12 minutes). An earlier run had 6 failures and a second had 3; all were caused by this phase (role-contract fixtures, task words, workflow and guide entries, the development seed) and were fixed in this branch, not skipped.
- `tsc --noEmit`: clean.
- Clean replay from an empty environment (`replay.sh`): Phase 1 26/26 and 38/38; Phase 2 journey (ends on the deliberate weak-password 400 lines); Phase 3 43/43, 18/18, 23/23; Phase 4 23/23 and 19/19; Phase 5 16/16; then Phase 6 journeys 1 to 9 as in TEST-MATRIX.md.
- Other modules' forms are unchanged: an early change that made every select with an empty choice optional broke three older role-contract tests (assets, governance, oversight); it was replaced by an opt-in used only by two food forms, and those three fixtures are back to their original content.
- Not re-run in this phase: the later journeys of Phases 3 to 5 beyond their activation journeys.
