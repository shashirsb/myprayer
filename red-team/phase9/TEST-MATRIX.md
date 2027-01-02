# Phase 9: test matrix (Jewellery and heritage)

All journeys run in headless Chrome on the isolated Red Team stack (own Mongo, ClickHouse, SeaweedFS object store and ports). "Golden" = Sri Vishnu Saraswathy Temple. Disposable temples = Iso Seven and Iso Eight (removed by `discard-disposable.mjs`).

| Journey | Where | What it proves | Checks |
|---|---|---|---|
| journey1 | golden | two people added with photos; module opened by EO ask + DC approval; intake (Kannada name, dimensions, no-weight manuscript, photography restricted, gold without weight refused); custody by a different custodian; independent valuation; gift lot of three lines moved once; reports, CSV, EO and DC dashboards | 26 |
| journey2 | golden | ritual issue needs a ritual or a stated reason; EO authorises; hand-over and acknowledge; double issue refused; inspection records "out on issue"; suspension and reinstatement by different people; restoration lifecycle with independent verifier; loss and governed recovery; DC and priest refusals | 32 |
| journey3 | 2 disposable temples | two temples, one shared employee; separate registers and number series; forged ids refused both ways; scoped reports; DC district page; two simultaneous gift transfers create one asset | 22 |
| journey4 | disposable Iso Eight | Executive Officer replaced by the DC while a restoration and a suspended item wait: earlier Officer refused at once, new Officer decides, history keeps the original actor | 13 |
| journey5 | golden | two simultaneous issue requests for one ornament: one stands; two simultaneous hand-overs: moves once; object store stopped: upload refused `image_storage_unavailable` (503), nothing half-recorded; store restarted: upload works once, resend recognised | 12 |
| journey6 | golden + database | all 23 reports reconciled one by one to the source records read straight from the database; print pages (EN and KN) open for all 23 | 26 |
| journey7 | golden | 46 A4 PDFs (23 reports x EN/KN) written; page-one screenshots inspected | 1 |

Integration tests (node --test): `heritage-reports` (2), `heritage-phase9` (7: asset master, gift lots, suspension, restoration, temporary custody and custodian replacement, photography restriction, revaluation while issued), plus the existing Module 15 suites (heritage, ops, records, evidence, pages, scope, seed, UI contract).

## ChatGPT mandatory scenarios

| Scenario | Evidence |
|---|---|
| ritual cancelled while issued | report `overdue` keeps the issue with "(ritual cancelled)" (heritage-reports test); cancelled-ritual checks in `heritage.ts`. Not run through a real Phase 8 occurrence in the browser: see DEFECT-REGISTER D9-5 |
| custodian suspended while holding an asset | custodian replacement moves every held item by governed transfer (heritage-phase9 test; custody stays until accepted). Account-level suspension in the browser: not run (D9-5) |
| revalued while issued | heritage-phase9 test 7 |
| restoration item refused for ritual | journey2 S20 |
| hundi transfer twice = one asset | journey1 D3/D4 and journey3 C1 (concurrent) |
| multiple ornaments each traceable | journey1 D1-D4 (gift lot of three lines, one asset each, reports) |
| unknown valuation excluded from totals and reported apart | journey1 C9/E2/E3, journey6 register and valuation totals ("9 not valued") |
| inspection during issue = issued not missing | journey2 S9/S10 |
| sanitation-type employee refused heritage access | journey2 S31 (priest), heritage-reports dashboard test (outsider) |
| recovered after missing, history kept | journey2 S25-S27 |
| EO replacement with pending decisions | journey4 |
| concurrent issue / transfer | journey5 A2/A4, journey3 C1 |
| object-storage failure and recovery | journey5 B1-B5 |
