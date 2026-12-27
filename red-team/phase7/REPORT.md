# Phase 7 Procurement and Stores: report to the Red Team Lead

Branch `red-team/phase7-procurement-and-stores` from main `fdbe645`. One pull request, no deploy, nothing merged until the Red Team Lead accepts.

## What was built (against the 15 approved answers)
One activation (Administrator, EO, DC); mandatory item catalogue with a controlled one-off item; approval bands with none shipped; quotations with a conflict-of-interest declaration, recorded exceptions and a tender reference; independent delivery count by a different person; a derived stock ledger (physical, reserved, held back, available); the Phase 6 kitchen stock recognised once through an auditable, repeatable conversion; kitchen requests from production plans, reservation, issue, kitchen acknowledgement, consumption, returns with a quality check, waste and closure; stock write-off with a different approver; supplier payment-detail versions with independent approval; reduce-only order amendments; emergency purchase refused until a policy exists; 20 reports (English, Kannada, CSV, A4) and EO and DC dashboards; the kitchen cannot receive directly while Stores is on.

## Evidence
`TEST-MATRIX.md`, `TRACEABILITY.md`, `DEFECT-REGISTER.md`, `REGRESSION.md`, `MARKET-RESEARCH.md` (includes the High Court order, WP 6653/2025, and the Karnataka Transparency in Public Procurements Act as sources), `CAPABILITY-ASSESSMENT.md`, `replay.sh`, `evidence/`, `shots/`, `pdf/` (40 PDFs, all inspected on contact sheets for logo, headings, Kannada glyphs, columns and page fit), decisions DD-85 to DD-101 in `red-team/DEPARTMENTAL-DECISIONS.md`.

## Defects found and fixed
Real: the count and quality forms sent `reason` while the server read `note` (nobody could count a delivery from the page); a request naming another temple was silently done at the working temple on supplier, procurement and stores routes; the report "raised by" column showed a login. Also found by the suite: guide entries and workflow paths for the new forms, kitchen fixtures needing stores. See DEFECT-REGISTER.md.

## Honest gaps (not built or not exercised)
- **Stock valuation (weighted average) is not built**: quantities only; opening stock cost is "not known" (DD-94).
- **Several store locations, transfers, stocktake sessions, supplier returns, quotation document upload, multi-lot FEFO in the browser, reorder alerts polish**: deferred or covered only by unit tests (TRACEABILITY.md).
- **Concurrency** is proved at API/unit level (two simultaneous issues, same key twice, two requests for one plan), not with two live browsers.
- **Delegation, suspension and EO replacement** were not re-run for Procurement; Phase 2 and Phase 6 journey 21 cover the role-based approval design.
- **Role workspaces** ("today's work") for the Storekeeper are not built; first-time-user pages are checked for headings and dead ends only.
- **Procurement rules** (approval bands, the quotation threshold, emergency policy, valuation) need department confirmation; none was invented. The High Court order was found in news reports, not the order text; no Muzrai or food-storage circular text was found.
- **Phase 6 journey 24**: a test-harness race, fixed in the test and re-run alone (REGRESSION.md); the full replay was not repeated for it.
- Models: research was done with Sonnet 5.5 instead of Fable (recorded and accepted earlier).
