# Phase 8 Calendar, Rituals and Seva: traceability (current version)

"J" is a browser journey (`server/dev/red-team/phase8/journeyN.mjs`), "U" a unit or API test in `server/test/`, "S" the set-up script of the two disposable temples. Historical failures are kept apart in `HISTORICAL-FAILURES.md`.

| Scope | Where it is proved | Status |
|---|---|---|
| Activation (administrator, EO, DC), golden grows to eleven | J1 | Passed |
| Deities, catalogue, tariff, qualification, availability | Earlier Phase 3 journeys; U `rituals*.test.ts`, `ritual-ops.test.ts` | Covered earlier |
| Counter booking tied to one ritual, cutoff | J2; U `ritual-lifecycle`, `ritual-cutoff` | Passed |
| Stages, per-booking outcomes | J2; U `ritual-lifecycle` | Passed |
| Complimentary places (value from the approved tariff) | J2; U `ritual-concessions` | Passed |
| Sponsored seva with a Fund Collection donation, reschedule, no duplicate revenue | J6 | Passed |
| Priest leave and substitution (EO decides when bookings exist) | J5; U `ritual-leave` | Passed |
| Recurring series approval; boundaries (midnight, horizon, buffer) | J2, J10; U `ritual-series` | Passed |
| Exception and per-booking settlement | J2; U `ritual-exception` | Passed |
| Seva-linked prasada | J8; U `ritual-prasada` | Passed |
| Materials from Stores | J7, J13; U `ritual-materials` | Passed |
| Online deity booking (public page, EN/KN, phone) | J4, J9; U `deity-online`, `public-deity` | Passed |
| Deity home booking payment status (due at temple, paid, released unpaid, refund states) | U `public-deity`, `deity-visits`; J4 | Passed |
| Online seva booking, payment failure, last-place race, cancellation refund | J9 | Passed |
| Suspension, role-bound decisions, governance | J11 | Passed |
| First-time users per role, phone tap targets | J12 | Passed |
| Outage and restart during fulfilment and payment | J13 | Passed |
| Two temples at once: one employee with ritual jobs at both, separate deities, priests, rituals, bookings, sankalpa, approvals; forged temple ids; stale tab; shared priest across temples; reports scoped | S, J14 (disposable temples) | Passed 36/36 |
| Executive Officer replaced while ritual decisions wait (series, priest replacement, complimentary place, refund after a disrupted ritual); earlier actor kept; earlier Officer refused at once | S, J15 (disposable temple) | Passed 16/16 |
| Every one of the 22 reports reconciled against the stored records | J16 (table below) | Passed 23/23 |
| 22 reports, CSV, EN/KN, 44 PDFs, access rules | J3; U `ritual-reports` | Passed |
| Dashboards (EO, DC) | J2, J3 | Passed |
| Earlier phases (1 to 7) regression | `REGRESSION.md` | See there |

## Per-report reconciliation (journey 16, golden temple, period today to +120 days)
Each report's CSV was downloaded in the browser as the Executive Officer and compared with counts, references and sums computed in the journey straight from the database collections (never from the report code). Raw result: `evidence/journey16-reconciliation.json`.

| # | Report | Result | What was compared |
|---|---|---|---|
| 1 | calendar | reconciled | 29 rows = 29 stored rituals; paid bookings per row equal the stored paid orders |
| 2 | series | reconciled | 19 rows = 19 stored series, ritual counts equal |
| 3 | deities | reconciled | 1 rows = 1 stored deities, rates equal |
| 4 | visits | reconciled | 1 rows = 1 stored visits; total days 2 and amount ₹3,000.00 equal |
| 5 | assignment | reconciled | 29 rows = 29 rituals; "not assigned" exactly where no priest is stored |
| 6 | qualification | reconciled | 0 rows = 0 stored qualifications |
| 7 | leave | reconciled | 4 rows = 2 leaves + 2 replacements |
| 8 | reservation | reconciled | 9 rows = 9 rituals with bookings; sold and limit equal the stored orders and capacity |
| 9 | completion | reconciled | 9 rows; performed, on behalf, absent and not performed equal the 7 stored outcomes |
| 10 | unfulfilled | reconciled | 3 rows = 3 stored absent or not-performed outcomes, places equal |
| 11 | sponsored | reconciled | 2 rows = 2 stored; approved places 3 and ticket value ₹1,500.00 equal; income ₹0.00 |
| 12 | complimentary | reconciled | 1 rows = 1 stored; approved places 2 and ticket value ₹1,000.00 equal; income ₹0.00 |
| 13 | sankalpa | reconciled | 1 rows = 1 stored paid bookings that carry sankalpa details |
| 14 | requirements | reconciled | 1 rows = 1 stored seva profiles (one row per material, or one empty row) |
| 15 | reconciliation | reconciled | 2 rows = 2 ledger issues + 0 earlier issues, quantities equal |
| 16 | prasada | reconciled | 5 rows = 5 stored entitlements; granted and collected equal |
| 17 | exceptions | reconciled | 1 rows = 1 stored rituals that were stopped; settled bookings equal |
| 18 | revenue | reconciled | total 6 paid bookings = 6; ₹3,000.00 and refunded ₹23,500.00 equal the stored orders |
| 19 | refunds | reconciled | 8 rows = 8 stored refunds; total ₹8,500.00 equal |
| 20 | cancellations | reconciled | 22 rows = 22 stored cancelled rituals |
| 21 | waiting | reconciled | 0 rows = 0 series + 0 replacements + 0 places waiting |
| 22 | ministry | reconciled | all 12 measures equal the stored records |

Two defects were found by this reconciliation and fixed (P8-D20 materials reconciliation missed Stores-ledger issues; P8-D21 asked refunds still counted as paid); see `DEFECT-REGISTER.md`.

Not exercised on a disposable temple (stated in `REPORT.md`): the sponsored-seva decision, the material variance review and the exceptional prasada release during an Executive Officer replacement, and positive (not only refused) material and prasada data at the second temple, because Fund Collection, Stores and Food are not opened at the disposable temples. They use the same role check as the exercised decisions and are covered on the golden temple by J6, J7 and J8.
