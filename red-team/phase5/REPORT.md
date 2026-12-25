# Red Team Phase 5: Accommodation management, final report

Branch `red-team/phase5-accommodation` from main `70ed3b6`. One pull request (draft #102). No deploy. Decisions in `red-team/DEPARTMENTAL-DECISIONS.md` (DD-52 to DD-64) are provisional and synthetic, awaiting the department. This replaces the earlier report.

## Result in numbers
- Browser: 396 checks in 23 journeys plus the receipt exhaustion script, all passing in one clean replay on the final code; Phases 1 to 4 replayed first and pass (including Phase 4 Fund Collection). `TEST-MATRIX.md`.
- Full server suite 1182 of 1182; type check clean. `REGRESSION.md`.
- 26 defects found and fixed, none open. `DEFECT-REGISTER.md`.
- Every scope section and every item of ChatGPT's round-1 list is mapped to evidence in `TRACEABILITY.md`.

## What was added in the final round (all mandatory items from ChatGPT's verdict)
1. Emergency closure: affected stays listed with alternatives and the money involved; nothing cancelled automatically; move to another room at the same total or cancel with full refund; guests notified; unresolved list until none remain (J13).
2. Real rolling 24-hour day applied to availability, turnaround, extension and late check-in; existing bookings keep their model (J12).
3. Executive Officer and District Commissioner dashboards where each exception names the responsible job and the next action (J11, J18).
4. Kannada on staff screens and on all 16 report PDFs, with logo, header, footer, page numbers, long names, empty states, date and guest-house filters, and CSV equal to the page (J18, J19).
5. Authenticated two-temple isolation with one person holding seats at both disposable temples, stale tabs, conflicting temple ids, scoped notices and approvals, District Commissioner jurisdiction (J16).
6. No-show with a controlled clock (J21); guest deposits on a disposable temple (J16).
7. Receipt series ACR-year of at least 10 billion, no wrap on real MongoDB, reprints add no money, payment failure, retry, late and repeated confirmations, refund settlement, reconciliation with the books (J15, exhaustion script).
8. True simultaneous races (J14), delegation, suspension and Executive Officer replacement (J17), guest privacy, first-time-user walkthrough per role, housekeeper tasks first (J18).
9. Targeted outages: object store down during an ID upload, dropped network after submit, restart during check-out, cleaning, cancellation and payment confirmation (J20).
10. Front desk limits (nights and rooms in one booking) are now per temple and governed: the officer or administrator asks, the District Commissioner approves (J22). Online limits (3 nights, 2 rooms) stay in the department's devotee services settings and are shown on the booking page; the page explains the difference.

## Real defects the final round found
Delegated acting seats could decide stay requests by copying the officer's job name (fixed: the handed-over power, expiry and limit are checked); the officer could not notify or reopen a closure or decide a deposit deduction; a dead milestones link for the housekeeping worker; reports counted unpaid online holds as collected and missed extension money; no guest-house filter; fixed front desk limits.

## Models
Research by Fable (subagent); build and test by Sonnet 5.5. The original plan asked for Opus on the build; ChatGPT agreed Opus is not required. Recorded substitution.

## Golden environment
Five people only (Girish DC, Meera EO, Arjun administrator, Lakshmi front desk, Ravi housekeeper and gate). Accommodation opened through Administrator, EO, DC. Disposable temples removed.

## ChatGPT's final conditions (all met)
- No-show policy: the approved defaults (arrival day: no refund; no-show: no refund; before arrival and temple-side: full; interruption: unused nights) are restored at the golden temple through the governed workflow (the Executive Officer asks, the District Commissioner approves); an earlier booking keeps the version it was made under. Arrival-day and no-show treatment are separate settings (journey 21, 8/8).
- Partial dormitory check-out, closure reassignment to a same-price room without a second booking or extra charge, reschedule to free dates and refusal onto taken dates are now browser-proven (journey 23, 16/16). Payment reversal after settlement needs the Accounting module, which stays off at the golden temple on purpose: it is covered by `bank-settlement.test.ts`, `fund-returns.test.ts` and the Phase 4 browser journey 17.
- Phase 4 handover confirmed on the final golden: Fund Collection active, counter donations and receipt verification 31/31, online giving per fund with the approved tick 34/34, image evidence storage 15/15, shared payment services unaffected.
- Both timing items stay in the reliability register; their tests are neither removed nor weakened.

## Remaining limits, said plainly
- Payment cases run against the local practice provider; live provider certification, printers, real face check and real SMS are out of scope.
- A payment reversal after bank settlement is evidenced by unit tests and Phase 4 journey 17, not by an Accommodation browser journey (Accounting stays off at the golden temple).
- A grievance test (data-mart read) and the Phase 4 e-ticketing gate-exceptions test are known timing items under parallel load; both pass alone and in the final run.
- On the arrival day a guest who never came is labelled no-show and refunded by the booking's arrival-day rule, which is no refund under the approved defaults (DD-53 asks the department to confirm).
- All departmental values (refund rules, limits, deposit amount, retention days) are provisional.
