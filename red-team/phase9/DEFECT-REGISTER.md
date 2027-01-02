# Phase 9: defect register

Defects found by the red team while testing Phase 9, and what was done. "Fixed" means fixed on this branch and re-tested.

| # | Found | Defect | Status |
|---|---|---|---|
| D9-1 | suite | Disposal gate (JH-14) applied to temples whose heritage module was not open, failing three Fund Collection tests. | Fixed: gate applies only when the heritage module is active. |
| D9-2 | suite | New heritage flows had no entry in the workflow coverage list. | Fixed: four workflow paths added. |
| D9-3 | design | An item marked photography restricted accepted photographs. | Fixed (DD-147): intake and item drawer refuse images, PDFs accepted. |
| D9-4 | journey 6 | Kannada reports left item kinds and the "what waits" row types in English. | Fixed (DD-149): Kannada labels added; re-inspected. |
| D9-7 | full suite | New heritage workflow paths had no guide actions or stage notes (guide-roles, how-it-works tests). | Fixed: `guide-actions.ts` and `guides.js`. |
| D9-8 | full suite | `reports-ui-contract` fails on the 1st of any month (today and month start are the same day, so `{today}` and `{month}` collapse). Also failed on main (81c4afe8) on 2027-01-01. Not caused by Phase 9. | Fixed: test world clock pinned to a mid-month day (override `REPORTS_CONTRACT_DATE`); passes on the real 1st (2027-01-01, a month/year boundary) and with overrides 2026-12-31, 2027-06-17, 2027-02-28. Original failure kept in `evidence/reports-contract-date-fix.md`. |
| D9-5 | coverage | (now exercised by journey 8, 32/32) Not exercised in the browser: a ritual cancelled while an item is issued (real Phase 8 occurrence), account suspension of a custodian holding items, temporary-custody overdue, custodian replacement by the EO page. | Open, covered by integration tests only (see TEST-MATRIX); carried to the report as a known limit. |
| D9-6 | research | Karnataka HRCE Rules / departmental SOP for jewellery not found online. | Open, DD-130..148 stay "Pending" for the department. |
| D9-9 | PDF review | Narrow columns split words in the printed reports ("Recorde d on", "receiv ed") because the shared print rule breaks anywhere. | Fixed: heritage-scoped rule in report-print.css (long register numbers still wrap at hyphens). |
| D9-10 | PDF review | Hundi finds showed raw codes ("gold", "foreign currency") in the category report; Kannada showed English status words. | Fixed (DD-152, DD-153). |
| D9-11 | PDF review | A renewed cover still read "Renewal due". | Fixed: reads "Renewed" once its renewal is approved or bound. |
| D9-12 | journey 9 | Restoration accepted a Procurement reference that was a request in any state. | Fixed (DD-151): must be an approved or received purchase request of this temple. |

Method findings that were not product defects are in RELIABILITY-REGISTER.md.