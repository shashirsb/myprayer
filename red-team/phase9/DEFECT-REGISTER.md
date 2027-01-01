# Phase 9: defect register

Defects found by the red team while testing Phase 9, and what was done. "Fixed" means fixed on this branch and re-tested.

| # | Found | Defect | Status |
|---|---|---|---|
| D9-1 | suite | Disposal gate (JH-14) applied to temples whose heritage module was not open, failing three Fund Collection tests. | Fixed: gate applies only when the heritage module is active. |
| D9-2 | suite | New heritage flows had no entry in the workflow coverage list. | Fixed: four workflow paths added. |
| D9-3 | design | An item marked photography restricted accepted photographs. | Fixed (DD-147): intake and item drawer refuse images, PDFs accepted. |
| D9-4 | journey 6 | Kannada reports left item kinds and the "what waits" row types in English. | Fixed (DD-149): Kannada labels added; re-inspected. |
| D9-5 | coverage | Not exercised in the browser: a ritual cancelled while an item is issued (real Phase 8 occurrence), account suspension of a custodian holding items, temporary-custody overdue, custodian replacement by the EO page. | Open, covered by integration tests only (see TEST-MATRIX); carried to the report as a known limit. |
| D9-6 | research | Karnataka HRCE Rules / departmental SOP for jewellery not found online. | Open, DD-130..148 stay "Pending" for the department. |

Method findings that were not product defects are in RELIABILITY-REGISTER.md.
