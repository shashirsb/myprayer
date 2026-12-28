# Phase 7 capability assessment, policy questions and browser plan

Baseline main fdbe645. Existing code surveyed (not run): two parallel families. (A) Stores: `stores.ts`, `stores-ops.ts` (purchase request -> goods receipt -> stores lot -> issue to kitchen or hand-out -> kitchen acknowledgement; QC, return to supplier, location transfer, stock count with independent approval; reconcileLot). (B) Procurement: `procurement.ts` (budget heads with commitment, multi-line indent, quotations from verified vendors, purchase order with approval limits, consumables receipt, supplier invoice three-way match with exceptions, simulated payment, contractor onboarding), `tenders-*.ts` (tender vendor register with verification and debarment, rate contracts). An approved PO line already opens a stores purchase request (`order` field on PurchaseRequest). Key finding to confirm by browser: the two families were built for different journeys; whether a kitchen ingredient bought on a PO reaches the stores ledger and then the kitchen lot with one receipt is untested end to end.

Classes: E essential, R recommended, O optional, D department-dependent, NA not applicable.

## 1. Capability table
| # | Capability | Market practice | Exists | Gap | Rec. | Class |
|---|---|---|---|---|---|---|
| 1 | Activation admin->EO->DC | S2 segregation | Module activation exists (Phase 6 pattern) | Procurement and Stores as ONE activation; verify journey | Reuse, test | E |
| 2 | Item catalogue (en/kn name, category, base/purchase unit, conversions, batch/expiry flag, reorder, location) | S2 item-wise digital inventory | Free-text goods key (kind + name + unit); no catalogue, no Kannada name, units g/ml/piece only | Catalogue with proposal/approval, conversion table with history, flags | Build | E |
| 3 | Vendor register | S3 r.150, S4 | TenderVendor: verification, debarment; stores receipts use free-text supplier | One vendor master used by quotation, PO, receipt, invoice; payment-detail change needs independent approval; document store | Build on TenderVendor | E |
| 4 | Requisition (single/multi item, from kitchen plan, housekeeping) | Practice | Indent (multi-line) and stores purchase request (single line); no link to kitchen production plan | Kitchen plan -> requisition; consolidation; withdraw/modify; partial approval; stock check on entry | Build | E |
| 5 | Budget and commitment | S1/S3 | Budget head, hard stop, committed vs spent, independent approval | Emergency exception, release on cancel (verify), ministry approval above limit (verify) | Verify, extend | E |
| 6 | Quotation comparison | S1 s.13 comparative analysis, S3 | Quotes from verified vendors, minimum three, lowest unless justified | Attachment, conflict-of-interest declaration, single-source exception | Extend | E |
| 7 | PO lifecycle (draft, awaiting approval, approved, issued, partial, full, closed, cancelled) and amendment | Practice | pending/approved/rejected/closed; no issue state, no amendment/versions, no PDF | Amendment with re-approval, cancel, PDF, delivery date, payment terms | Build | E |
| 8 | Goods receipt and inspection (partial, multiple deliveries, damaged, wrong item, expired, conditional) | S4 test before payment | Receipt with accepted/rejected, expiry, lot, QC hold/pass/fail, over-receipt refused | Independent verifier at receipt, wrong-item/short/excess reason codes, conditional acceptance, PO closure with outstanding qty | Extend | E |
| 9 | Central stock ledger | S2 | Per-lot counters (acceptedQty, issuedQty, onHand, locations); movement records for qc/return/transfer/count | No single running-balance ledger view, no reservation, no disposal/damage/waste movement, valuation absent | Build ledger VIEW over movements (no second store of truth) | E |
| 10 | Multiple stores | Practice | Locations within a lot (main + names), two-step transfer | Single-store temples must not be forced to configure; location master | Extend | R |
| 11 | Batch/expiry/FIFO | S2 batch numbers | Supplier lot, expiry, expired not issued, kitchen consumes first-expiring | Stores issue picks one lot manually; suggest FEFO and allow multi-lot issue | Extend | E |
| 12 | Kitchen integration (Phase 6) | S2 | Issue creates/adds kitchen lot; kitchen acknowledgement; reconcileLot | Request from production plan, availability check, reservation, consumption link per batch, return with quality check, waste, formula issued = consumed + returned + waste + remaining, opening-balance conversion of Phase 6 kitchen stock | Build (MOST IMPORTANT) | E |
| 13 | Stocktake | S2 surprise inspection | Count with independent approval | Count session with reference point, recount, movement during count, history | Extend | E |
| 14 | Returns, damage, disposal | S4 | Return to supplier | Damage, expiry write-off, loss, authorised disposal, replacement, supplier credit | Build | E |
| 15 | Invoice reconciliation | S2 three-way match | matchLine with tolerances, exceptions, duplicate invoice, release (simulated) | Verify duplicate invoice, wrong vendor, credit, rejected goods in billed qty; no real payment | Verify, extend | E |
| 16 | Reports (20) with Kannada, PDF, CSV | S2 monthly audit reports | Reports engine (reports-pdf, food-reports pattern); no stores/procurement reports | 20 reports | Build | E |
| 17 | Role workspaces and dashboards | Practice | Stores/procurement pages, Today's work pattern | Storekeeper workspace, EO and DC dashboards | Build | E |
| 18 | Emergency purchase | S1 s.4 (Government-declared only) | None | Authorised exception with after-the-fact review | Build, threshold D | R |
| 19 | External e-procurement/GeM | S1 s.18A, S3 | None | Record as obligation; no integration | Document | D |
| 20 | Live vendor payment | - | Simulated release | Excluded by brief | Keep simulated | NA |

## 2. Policy questions for ChatGPT (each has a proposed answer)
1. One activation switch "Procurement and Stores", with an Administrator -> EO -> DC route, replacing today's separate gates (prasada gate for kitchen items, procurement for goods)? Proposed: yes; existing temples keep working.
2. Catalogue required for every purchasable item, or free-text allowed? Proposed: catalogue required for kitchen/prasada items (unit conversion needs it); free-text "other goods" item allowed once, then proposed to the catalogue.
3. Approval bands: keep the existing configurable limits (EO within delegated limit, Ministry/DC above) and ship NO statutory default. Confirm.
4. Quotations: keep minQuotes=3 and single-quote-below as configurable pilot values, flagged awaiting confirmation. Confirm.
5. Independent verifier at goods receipt: required above a configurable value or for kitchen items; otherwise the storekeeper alone. Proposed: required for kitchen/prasada items and above a value; small temples can combine verifier with the Kitchen In-Charge or Administrator.
6. Role set: add Storekeeper and Procurement Officer to the golden temple; Accountant only if independent invoice verification needs one (proposed: EO verifies at this temple, so no Accountant). Confirm.
7. Emergency purchase: authorised by EO alone up to a configurable cap, DC review within a configurable number of days; above cap needs DC first. Confirm shape; cap and days awaiting department.
8. Ledger: a derived view over existing lot and movement records, not a new store; new movement kinds for damage, disposal, waste, reservation. Confirm.
9. Phase 6 opening balance: on activation, existing kitchen stock lots are recognised once through an idempotent "opening balance" movement per kitchen lot (keyed by lot id, audited), never re-counted. Confirm.
10. Valuation method: weighted average per item, shown in rupees; no accounting postings (Accounting stays off). Confirm.
11. Returned kitchen material: back to usable stock only after a quality check by the Kitchen In-Charge; otherwise it goes to damage/disposal. Confirm.
12. Disposal: needs EO approval; above a configurable value DC. Confirm.
13. Vendor payment-detail change: needs independent approval by a different person and is audited; masked everywhere except to the approver. Confirm.
14. Rounding: quantities stored as integers of the base unit (g, ml, piece) as today; purchase unit conversions must be exact integers or refused. Confirm (avoids float drift).
15. Reconciling Phase 6 free-form kitchen receiving with Stores: after activation, new kitchen receipts come only through Stores; the Phase 6 direct kitchen receipt stays available when Stores is NOT activated. Confirm.

## 3. Departmental decisions to add (red-team/DEPARTMENTAL-DECISIONS.md)
Statutory quotation/tender thresholds for temples; applicability of KTPP exemptions and e-procurement; emergency purchase authority and cap; vendor licence requirements (FSSAI etc.); valuation method; disposal approval limits; the High Court order text (S2). Each stays "awaiting departmental confirmation".

## 4. Browser plan (headless Chrome, real forms, governed workflow only)
Environment: isolated Red Team stack (README), golden temple continued from Phase 6 (seven accounts). New accounts Storekeeper and Procurement Officer added through the browser people workflow. Journeys follow the brief J01-J28; each journey is a script under server/dev/red-team/phase7/ writing a JSON report and screenshots. Order:
- Wave 1 (baseline and survey): verify golden; browser walk of the EXISTING stores and procurement pages as each role to record the real gaps (defects go to DEFECT-REGISTER before any fix).
- Wave 2 (build then test): catalogue and units (J02, J03), vendors (J04), requisition and budget (J05, J06), quotations and PO amendment (J07, J08).
- Wave 3: receipt, quality, ledger, batch, transfer (J09-J13).
- Wave 4 (most important): kitchen request from a Phase 6 production plan, issue, acknowledgement with discrepancy, consumption, return, waste, reconciliation, opening-balance conversion (J14-J16).
- Wave 5: stocktake, returns/disposal, invoice, emergency (J17-J20).
- Wave 6: concurrency and race matrix, reports/PDF inspection, dashboards, two-temple isolation, delegation/suspension/EO replacement, first-time user, outage and restart (J21-J27).
- Wave 7: J28 full regression of Phases 1-6 and ONE final clean replay.
Reliability: the replay harness gets a readiness check, process cleanup and a "no leftover server" assertion before each journey; failed business assertions are never retried.

## 5. Estimated shape of build
Mostly extension of existing services (stores.ts, stores-ops.ts, procurement.ts); new: item catalogue, ledger view, requisition-from-plan, disposal/damage/waste, reservation, PO amendment/PDF, 20 reports, two dashboards. No new database engine; no second inventory ledger.

Asked of ChatGPT: approve (a) the capability classes, (b) the 15 answers or correct them, (c) the wave order, then GO to build.
