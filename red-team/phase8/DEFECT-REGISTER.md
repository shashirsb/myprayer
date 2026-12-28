# Phase 8 Calendar, Rituals and Seva: defect register

| ID | Severity | Page / role | What was wrong | Found by | Root cause and fix | Regression evidence |
|---|---|---|---|---|---|---|
| P8-D01 | High | Stores ledger, ritual materials | Materials issued to a ritual were missing from the Phase 7 ledger movement history | Code survey, Build 2 | Batch 8 counter bypassed the ledger; ritual issues now move through the ledger when Stores is active | `ritual-materials.test.ts` |
| P8-D02 | High | Prasada, cashier | The single-coupon path ignored a seva-linked entitlement, so prasada could be given before the ritual | Test | Single path refuses seva-linked and complimentary items; orders claim the entitlement | `ritual-prasada.test.ts` |
| P8-D03 | Medium | EO refusals | A refusal "executive officer only" showed as a generic permission message | Test | Code added to the explicit set in `fund-core.ts` | `ritual-leave.test.ts` |
| P8-D04 | Medium | Online deity | Proposing an online-deity change checked the Accommodation module | Test | Module chosen by kind (Rituals) | `deity-online.test.ts` |
| P8-D05 | High | Ritual day drawer | Concession and prasada forms never showed for the lead (the page read a permission flag that does not exist) | Page test | Uses the occurrence's real `can.cancel` flag | `ritual-day-page.test.ts` |
| P8-D06 | Medium | Staff form coverage | Three decision forms built with a variable name were invisible to the workflow coverage test | Full suite | Forms written with literal names | `workflow-coverage.test.ts` |
| P8-D07 | Medium | Reports, cancelled rituals | Bookings with a refund already asked still counted as paid in the calendar, revenue and Ministry summary | PDF inspection | Refund-requested bookings leave "paid" and show under refunded | `ritual-reports.test.ts`, PDFs |
| P8-H01 | Low | Harness | Phase 6 journey 15 fails after IST midnight (kitchen service window); its failure cascades into Phase 7 journey 3 | Replay | Not a product defect; replay must start in IST daytime | `REGRESSION.md` |
