# Phase 6 Food and Prasada: traceability

ChatGPT's scope lists journeys J01 to J26 (round 1) and twelve mandatory items (round 2). "J" below is a browser journey of this phase (`server/dev/red-team/phase6/`), "U" a unit test.

## Round 1 scope

| Scope item | Evidence | Status |
|---|---|---|
| J01 Activation | J1 | Done |
| J02 Catalogue, Kannada names, tariffs | J2, J10, U | Done; prices now on the governed route (J10) |
| J03 Free Annadanam, head count, tokens | J3, U | Done |
| J04 Sponsored Annadanam through Fund Collection | J11, U food-sponsorship | Done (was an obligation in round 1) |
| J05 Paid prasada at the counter | J4, U | Done |
| J06 Online paid prasada | J5 | Done |
| J07 to J09 Kitchen plan, production, release, shelf life | J3, J13, J15, U | Done |
| J10, J11 Food registration, kitchen entry register | J2, U | Done (recorded, never certified) |
| J12 to J15 Cancellation, closure, uncollected, suspect batch | J4, J15, J16, U | Done |
| J16 Reconciliation | J3, J6, J20 | Done |
| J17, J18 Reports, dashboards | J6, J20 | Done: all 19 reports reconciled to source records one by one, CSV equals the screen for all 19, access checked for all 19, all 38 PDFs looked at (see REPORT.md for what was and was not viewed) |
| J19 Financial lineage | J4, J9, J11, J12, J16, U | Done: paid, free, sponsored, seva-linked, complimentary, refund, reprint, reversal |
| J20 to J22 Security, two temples, restart | J7, J8, J9, J17, J18, J23 | Done; Food open at both disposable temples in J23 (J18 opens it at one) |
| J23 Simultaneous requests | J14, J22 | Done in a browser: two counters, counter against online, two online devotees, expired hold with late payment, batch put on hold while serving |
| J24 Payment and storage outage | J17, J22 (payment provider: pending, failed, retry, duplicate message, wrong amount, late payment, multi-item order), J24 (object store down during paper upload) | Done (round 3); live provider certification excluded |
| J25 First-time user | J19 | Done as structural checks and screenshots; not a human usability study |
| J26 Phases 1 to 5 regression | REGRESSION.md | See REGRESSION.md |

## Round 2 mandatory items (ChatGPT, 2026-12-26)

| # | Item | Evidence |
|---|---|---|
| 1 | Tariff administrator, EO, DC with reference, both routes | J10, U prasada-tariff-route |
| 2 | Sponsored Annadanam through Fund Collection; seva-linked and complimentary evidence | J11, J12 |
| 3 | Kitchen receipt with receiving employee's acknowledgement, source reference, traceability, consumption, waste | J13 |
| 4 | J2 and J9 pass on a clean replay | J2 33/33, J9 12/12 in the clean replay |
| 5 | Browser races | J14 |
| 6 | Quality, lab and hold | J15 |
| 7 | Financial evidence: series of at least 10 billion, exhaustion without wrap on MongoDB, duplicate prevention, reprint with no extra revenue, public verification, reversal after settlement, reconciliation, partial refund, sponsorship and complimentary treatment | Exhaustion 7/7, J4, J9, J11, J12, J16, J20 |
| 8 | Outage and restart | J9, J17 |
| 9 | Governance: one employee at two temples, temple switching, conflicting temple ids; delegation within and above limit, expired or revoked, staff suspension during food work, EO replacement with pending food decisions | J18, J23 (two temples); J21 (delegation, cap, taken back, expiry, suspension, replacement, plus acts that are never handed over) |
| 10 | First-time walkthrough for all roles, English and Kannada; catalogue beyond 24 items | J19, J12 |
| 11 | All 19 reports reconcile and all 19 PDFs rendered and inspected, including Kannada | J20 (round 3: all 19 individually reconciled; CSV for all 19; 38 PDFs looked at) |
| 12 | Operational regression of Phases 1 to 5 and the full suite | REGRESSION.md |

## Round 3 mandatory items (ChatGPT, 2026-12-27)

| Item | Evidence |
|---|---|
| A. Races on shared stock: online against counter for the last portion, two online devotees, expired hold then late payment, batch held during serving | J22 A1 to A4 (19/19) |
| B. Payment provider through the real checkout: pending, failed, retry, late confirmation, repeated messages, wrong amount, multi-item order, no duplicate revenue or stock | J22 B1 to B6 |
| C. Both disposable temples with Food open, one employee with food jobs at both, separate items, stock and orders, switching, scoped reports, queues, forged temple ids refused | J23 (18/18), J18 (one open, one closed) |
| D. Reprint, reversal and complimentary: delegation refused | J21 N28 to N30, DD-82, `prasada.ts` |
| E. Paper behind the food registration: upload, invalid file, other temple, storage outage, recovery, no false verification | J24 (16/16), U food-evidence, DD-81 |
| Reports: 19 reconciled, CSV for 19, role access for 19, 38 PDFs viewed | J20 (81/81), REPORT.md |
| Phase 3 J6 (₹5,500 against ₹5,350) | `j6-original-failure/README.md`: the report was right; the test numbers were stale; test now derives totals from the recorded sales; 18/18 |
| Documentation and golden: consistent; golden ends on Administrator, EO, DC route with Kitchen In-Charge and Distribution Worker; earlier modules open | J25 (11/11), this file, REPORT.md |
