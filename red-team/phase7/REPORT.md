# Phase 7 Procurement and Stores: report to the Red Team Lead

Branch `red-team/phase7-procurement-and-stores` from main `fdbe645`. One pull request, no deploy, nothing merged until the Red Team Lead accepts.

## What was built (against the 15 approved answers)
One activation (Administrator, EO, DC); mandatory item catalogue with a controlled one-off item; approval bands with none shipped; quotations with a conflict-of-interest declaration, recorded exceptions and a tender reference; independent delivery count by a different person; a derived stock ledger (physical, reserved, held back, available); the Phase 6 kitchen stock recognised once through an auditable, repeatable conversion; kitchen requests from production plans, reservation, issue, kitchen acknowledgement, consumption, returns with a quality check, waste and closure; stock write-off with a different approver; supplier payment-detail versions with independent approval; reduce-only order amendments; emergency purchase refused until a policy exists; 20 reports (English, Kannada, CSV, A4) and EO and DC dashboards; the kitchen cannot receive directly while Stores is on.

## Evidence
`TEST-MATRIX.md`, `TRACEABILITY.md`, `DEFECT-REGISTER.md`, `REGRESSION.md`, `MARKET-RESEARCH.md` (includes the High Court order, WP 6653/2025, and the Karnataka Transparency in Public Procurements Act as sources), `CAPABILITY-ASSESSMENT.md`, `replay.sh`, `evidence/`, `shots/`, `pdf/` (42 PDFs, all inspected on contact sheets for logo, headings, Kannada glyphs, columns and page fit), decisions DD-85 to DD-101 in `red-team/DEPARTMENTAL-DECISIONS.md`.

## Defects found and fixed
Real: the count and quality forms sent `reason` while the server read `note` (nobody could count a delivery from the page); a request naming another temple was silently done at the working temple on supplier, procurement and stores routes; the report "raised by" column showed a login. Also found by the suite: guide entries and workflow paths for the new forms, kitchen fixtures needing stores. See DEFECT-REGISTER.md.

## Round 2 (after the Red Team Lead's first verdict)
Built, unit-tested and exercised in browsers: weighted-average **valuation** in integer paise with unknown cost shown "Incomplete" (journey 9); **transfers** with in-transit, independent acknowledgement, shortfall settlement, cancel and refuse (journey 9); **stocktake sessions** with scope, frozen batches, two counters, recount, independent approval and history (journey 10); damaged delivery, **replacement**, wrong goods return and **supplier credit note**, write-offs with paper and independent approval (journey 10); **unit conversion** and first-expiring-first-out across batches (journey 11); **order increases** with re-approval, budget check and the original version kept, **quotation paper** upload with invalid, oversized, unknown and unauthorised cases (journey 12); **emergency purchasing** under a provisional policy at a disposable temple only, golden stays off (journey 13); supplier payment change, delegation refusal, own-approval refusal and a storekeeper suspended mid-delivery (journey 14); **simultaneous browser sessions** (journey 15); each person's **work list** (journey 16); all **21 reports** reconciled one by one with 42 PDFs (journey 17); **storage outage** while paper is attached (journey 18). Seven further defects found and fixed are in DEFECT-REGISTER.md (P7-D12 to D18); decisions DD-102 to DD-109.

## Honest gaps (not built or not exercised)
- **Delegation of purchase approval** is proved only as a refusal (the Executive Officer's order does not allow handing powers over, journey 14); delegation within and above a limit, expiry and revocation for Procurement were not exercised because that needs the department's order to allow it (Phase 2 journey 9 covers those mechanics for refunds).
- **EO replacement with decisions pending** was not re-run for Procurement; approvals belong to the role (Phase 2 and Phase 6 journey 21).
- **An overdue emergency review blocking the next purchase** is proved by a unit test with the clock advanced, not in a browser (the live stack's clock cannot be moved).
- **Procurement rules** (approval bands, the quotation threshold, emergency limits, valuation method) need department confirmation; none was invented. The High Court order WP 6653/2025 was found in LiveLaw news coverage; **its text was not read**. No Muzrai or food-storage circular text was found.
- **Phase 6 journey 24** was a test-harness race, fixed in the test (REGRESSION.md).
- Several store locations beyond named places, external e-procurement platforms, supplier payment release, Accounting and printing are deferred (DD-100).
- Models: research was done with Sonnet 5.5 instead of Fable (recorded and accepted earlier).
