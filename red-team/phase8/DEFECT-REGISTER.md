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
| P8-D08 | High | Public booking | No public page to book a deity's home visit | Journey 4 plan | Public page built on the devotee booking framework (EN/KN, phone, tariff, cutoff, suspension) | J4, `deity-visits` tests |
| P8-D09 | Medium | Staff screens | No staff screen to offer a deity online; the DC queue lacked the deity name; the Chief Priest was shown as a login id; the beneficiary was hidden from staff | Journeys 4, 6 | Screens, names and beneficiary view added | J4, J6 |
| P8-D10 | High | Stores, rituals | No staff screen for ritual materials (plan, reserve, issue, acknowledge, consume, waste, return, verify, close) | Journey 7 plan | `/temple/ritual-materials/<id>` page and routes | J7 35/35, `ritual-materials` |
| P8-D11 | High | Stores, kitchen | The kitchen's generic issue path could draw a ritual's material request, moving stock twice | Journey 7 | Refused with `ritual_material_uses_ritual_page`; kitchen card links to the ritual page | J7, `ritual-materials` |
| P8-D12 | High | Devotee page | A devotee was not told when the temple cancelled the ritual they had paid for | Journey 9 | Plain message with refund promise, EN/KN | J9 19/19 |
| P8-D13 | Medium | Seva prasada | No EO form to release a seva's prasada early (exception with reason) | Journey 8 plan | Form on the ritual day page, EO only | J8 |
| P8-D14 | High | Series | Rejecting a recurring series left its rituals scheduled | Journey 10 | Rejection cancels each scheduled ritual without a slot | J10 16/16, `ritual-series` |
| P8-D15 | High | Priests | A suspended priest was still offered and assignable (workforce projection lacked `suspended`) | Journey 11 | Projection includes `suspended`; priest lists and refund approvers skip them | J11 14/14 |
| P8-D16 | Medium | Phone use | On a 390 px phone several links (Focused view, back link, Milestones, Check your assignment, skip link) were under 40 px tall | Journey 12 | Minimum 40 px tap rule on phones | J12 21/21 |
| P8-D17 | High | Stores, rituals | Repeating an already-recorded ritual material issue request (a browser retry after a crash) failed with a server error instead of a repeat answer | Journey 13 | Replay answer now carries the request | J13 11/11, `ritual-materials` |
| P8-D18 | High | Seva prasada | A devotee recorded as absent, or a ritual cancelled, left its seva prasada pending for ever (packets stayed claimed) | Journey 8 | The outcome and the ritual cancellation now cancel the pending packets at once; released ones are never taken back | J8, `ritual-prasada` |
| P8-H01 | Low | Harness | Phase 6 journey 15 fails after IST midnight (kitchen service window); its failure cascades into Phase 7 journey 3 | Replay | Not a product defect; replay must start in IST daytime | `REGRESSION.md` |
