# Phase 5 Accommodation: test matrix

All journeys ran in headless Chrome against the isolated Red Team stack on the final code, in one clean replay from an empty environment (`replay.sh` runs Phases 1 to 4 first, then the journeys in this order; journeys 16 and 17 and the exhaustion script use disposable temples that are removed afterwards). Screens are in `shots/`, per-journey results in `journeyN-report.json`, PDFs in `pdf/`.

| Journey | What it proves | Checks | Result |
|---|---|---|---|
| 1 Activation | Administrator asks, EO sends on, DC declines with a reason, asks again, approved | 16 | pass |
| 2 Setup | Guest houses, kinds of room, duplicates and bad capacity refused, price asks | 19 | pass |
| 3 Staff, prices, online tick | Jobs through Users & Roles, EO approves prices, online tick chain, pause and resume | 20 | pass |
| 4 Counter booking | Refund preview, masked ID, check-in locked until ID and room, stay longer | 9 | pass |
| 5 Stay and housekeeping | Cleaning and repair jobs, reassignment, early check-out, cleaned, checked by another, put back | 17 | pass |
| 6 Devotee on a phone | Public page, book, pay, Kannada, phone number check, no sideways scroll | 9 | pass |
| 7 Cancellation and reports | Versioned rules, temple cancel, all reports as page, CSV and print | 13 | pass |
| 8 Races and refusals | Full night, last room, repeated request, public check slowed down | 11 | pass |
| 9 Outage and restart | Stack stopped and started, nothing lost or repeated | 7 | pass |
| 10 Temple isolation | Another temple's officers cannot open, report on or cancel | 13 | pass |
| 11 Free and concession stays | Limits, EO alone inside, DC above, own ask to DC, used once | 12 | pass |
| 12 Rolling 24-hour day | Allotment time, turnaround, late check-in, extension, existing bookings unchanged | 15 | pass |
| 13 Emergency closure | Affected stays listed with alternatives and money, nothing cancelled automatically, move or cancel with refund, notices, unresolved list, reopen | 17 | pass |
| 14 Simultaneous races | Two front desks, desk against online, last bed, expired hold and late payment, extension against new booking, check-out then check-in before cleaning, partial dormitory check-out | 12 | pass |
| 15 Payments and receipts | Failure then retry, repeated provider message, wrong amount, late capture, refund settlement, one receipt series, reprints add nothing | 11 | pass |
| 16 Two temples and deposits | One person with seats at both disposable temples: selector, stale tabs, conflicting temple ids, notices and approvals scoped, DC jurisdiction; deposits on, taken, kept in part, returned once | 47 | pass |
| 17 Delegation and people | Delegation within and above the limit, expiry, revocation, staff suspension during a stay, EO replacement with pending items | 28 | pass |
| 18 First-time user and dashboards | Walkthrough per role, EO and DC dashboards, Kannada staff screens, housekeeper tasks first | 14 | pass |
| 19 Reports and PDFs | 16 reports in English and Kannada as real PDFs, guest-house and date filters, CSV against records, empty states, long names, refused periods | 49 | pass |
| 20 Outages and restarts | Object store down during an ID upload, dropped network after submit, restart during check-out, cleaning, cancellation, payment confirmation after restart | 16 | pass |
| 21 No-show and approved defaults | The approved defaults (arrival day none, no-show none) restored through the governed workflow (EO asks, DC approves); an earlier booking keeps its version; controlled clock: cancelled before arrival, no-show on and after the arrival day, report lists them, rooms back on sale | 8 | pass |
| 22 Front desk limits | Officer asks, District Commissioner approves, new limit applies, online limits unchanged, put back | 10 | pass |
| 23 Final corrections | Partial dormitory check-out (the staying group's beds stay taken), reschedule to free nights and refusal onto taken nights, closure move to a same-price kind of room with no extra charge and no second booking, price difference named for others, last stay cancelled with refund, guest house reopened | 16 | pass |
| Exhaustion script | Receipt series end on real MongoDB: no wrap, no duplicate | 7 | pass |

Browser checks in the final clean replay: 396 (journeys 1 to 23 and the exhaustion script), plus Phases 1 to 4 (26, 38, 30, 43, 18, 23, 23, 19).

Unit tests added or extended: `stay-governance` (11), `stay-closure`, `stay-concurrency`, `stay-noshow`, `stay-operations`, `stay-receipts`, `stay-report-filter`. Full suite result is in `REGRESSION.md`.

Said plainly: payment-provider cases use the local practice provider; a payment reversal after bank settlement needs the Accounting module, which stays off at the golden temple on purpose, so it is evidenced by unit tests (`bank-settlement.test.ts` for settlement and journal reversal, `fund-returns.test.ts` for the same mechanism) and by the Phase 4 browser journey 17 (cheque returned, UPI reversal, card chargeback); live face check, printers and real SMS are out of scope.
