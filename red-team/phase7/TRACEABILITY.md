# Phase 7 Procurement and Stores: traceability

ChatGPT's scope (`chatgpt-scope.md`, section 25) lists journeys J01 to J28 and the approved answers to fifteen policy questions (`CHATGPT-DECISIONS.md`). "J" below is a browser journey of this phase (`server/dev/red-team/phase7/journeyN.mjs`), "U" a unit or API test in `server/test/`.

## Journeys

| Scope | What was asked | Where it is proved | Status |
|---|---|---|---|
| J01 | Activation (Administrator, EO, DC) and the two new people | Phase 7 J1 (A1 to A9, B1 to B2 and the Procurement Officer) | Built and run |
| J02 | Stores, locations, catalogue | J1, J2; unit `stores-ledger.test.ts` | One main store only; several locations deferred (DD-100) |
| J03 | Units | `stores-ledger.test.ts` (integer base units, no silent rounding) | Unit tested; no browser journey of its own |
| J04 | Suppliers | J4 A1 to A3 (register, a different person verifies); J6 C (per-temple suppliers) | Built and run |
| J05 | Purchase requests | J4 C1 to C3; J3 A (kitchen request); department field | Housekeeping and accommodation raise through the same form with a department; no separate workflow |
| J06 | Budget and approvals | J4 B1 to B4, C2 | Built and run |
| J07 | Quotations | J4 D1 to D6 (conflict declaration, justification, lowest-quote rule) | Built and run; document upload is a reference only |
| J08 | Orders and changes | J4 D6 to D9, E1 to E4 | Built and run |
| J09 | Receipt | J4 F1 to F3, J3 C | Built and run |
| J10 | Quality and rejected goods | J3 C, `stores-ledger.test.ts` (reject, hold, dispute) | Browser: count and return check; rejected-goods paths in tests |
| J11 | Ledger | J2, J3 D to E, J5 R6 | Built and run |
| J12 | Batch and expiry | J3 (earliest expiry reserved first), J5 expiry report | Single-lot issue in browser; multi-lot FEFO in tests only |
| J13 | Transfers | Not built (one location) | Deferred |
| J14 | Kitchen ingredient requests | J3 D1 to D3 | Built and run |
| J15 | Stores issue and kitchen acknowledgement | J3 D5 to D8 | Built and run |
| J16 | Consumption and returns | J3 E1 to E12 | Built and run |
| J17 | Stocktake | Report `stocktake` lists the existing count movements; delivery counting is J3 C | Count sessions are not built in this phase; deferred |
| J18 | Supplier returns, damage, disposal | `stores-ledger.test.ts` (disposal needs a different approver) | No browser journey |
| J19 | Bill matching and lineage | J4 G1 to G3, H3 | Built and run; payment release not in scope (accounting off) |
| J20 | Emergency purchase | J4 H1 (refused, disabled) | Built and run |
| J21 | Concurrency | `stores-ledger.test.ts` (two simultaneous issues; same key twice; two requests for one plan) | Unit/API level; no two-browser race |
| J22 | Reports, Kannada, PDF, CSV | J5 R1 to R9, 40 PDFs inspected | Built and run |
| J23 | EO and DC dashboards | J5 R10 to R12 | Built and run |
| J24 | Two-temple isolation | J6 | Built and run |
| J25 | Delegation, suspension, EO replacement | Phase 2 and Phase 6 journeys 21 apply (approvals sit with the role); no Procurement-specific journey | Not re-run for Procurement |
| J26 | First-time user | J7 A | Built and run |
| J27 | Outages and restart | J7 B (kill -9 during a receipt, restart) | Built and run |
| J28 | Phase 1 to 6 regression | The replay itself, REGRESSION.md | Built and run |

## Policy answers

| Answer | Where |
|---|---|
| 1 One activation | J1; DD-85 |
| 2 Catalogue and controlled one-off item | `stores-ledger.test.ts`; DD-86 |
| 3 Bands configurable, none shipped | `procurement.test.ts`; DD-87 |
| 4 Quotations: conflict, exception, never a formal tender | J4 D; `procurement.test.ts`; DD-88 |
| 5 Independent verification by person | J3 C, J4 F2/F3; DD-89 |
| 6 Golden grows to nine | J1, J8 H1; DD-90 |
| 7 Emergency disabled | J4 H1; DD-91 |
| 8 Derived ledger | J3 D4, J5; DD-92 |
| 9 Phase 6 opening-balance conversion | J2 (13 checks), J7 B6/B7, J8 H4; DD-93 |
| 10 Weighted average, provisional, integer | Quantities and whole-paise bills only; valuation NOT built (DD-94) |
| 11 Returned material quality check | J3 E4 to E6; DD-95 |
| 12 Supplier payment-detail change | `vendor-payment.test.ts`; DD-96 |
| 13 Integer base units | `stores-ledger.test.ts`; DD-97 |
| 14 Stores off/on | `kitchen.test.ts`, `karnataka.test.ts`; DD-98 |
| 15 Multiple locations, external e-procurement, payments deferred | DD-100 |
