# Phase 8 Calendar, Rituals and Seva: test matrix (current)

Browser journeys: puppeteer, headless Chrome, real MongoDB, signed in as the real golden people (`server/dev/red-team/phase8/`). Evidence: `evidence/journeyN-report.json`, `shots/`, 44 PDFs in `pdf/`. First-run misses and earlier attempts: `HISTORICAL-FAILURES.md`.

| Journey | Where | What it proves | Result |
|---|---|---|---|
| 1 | golden | Chief Priest and Archaka added with photo and forced password change; Calendar & Rituals opened administrator, EO, DC | 12/12 |
| 2 | golden | A day of rituals: plan, assign, open bookings, counter sales into the ritual's slot, stages, per-booking outcomes, complimentary places, leave, series, exception settled by refund | 34/34 |
| 3 | golden | All 22 reports open, CSV, Kannada, access rules, 44 PDFs | 15/15 |
| 4 | golden | Public deity home booking on a phone (EN/KN), online offer approved by administrator, EO, DC | 20/20 |
| 5 | golden | Priest leave and substitution with confirmed bookings, EO decides, history kept | 20/20 |
| 6 | golden | Sponsored seva with a Fund Collection donation, reschedule, no duplicate revenue | 19/19 |
| 7 | golden | Ritual materials: plan, reserve, issue, acknowledge, consume, waste, return, verify, close | 35/35 |
| 8 | golden | Seva-linked prasada: offering, proxy collection, release, refund, stock | 28/28 |
| 9 | golden | Online ritual booking on a phone: payment failure, last-place race, cancellation and refund | 19/19 |
| 10 | golden | Recurrence boundaries and series rejection | 16/16 |
| 11 | golden | Suspension and role-bound decisions | 14/14 |
| 12 | golden | First look per role, 390 px phone tap targets | 21/21 |
| 13 | golden | Server killed during fulfilment and payment; repeats move nothing twice | 11/11 |
| 14 | two disposable temples | One employee at two temples: separate data, forged temple ids, stale tab, shared priest across temples, sankalpa and beneficiary isolation, scoped approvals, reports and dashboard | 36/36 |
| 15 | disposable temple | Executive Officer replaced while a series, a priest replacement, a complimentary place and a refund wait; new Officer decides all; earlier Officer refused at once; earlier actor kept | 16/16 |
| 16 | golden | Each of the 22 reports reconciled to the stored records | 23/23 |

Unit and API tests added in Phase 8: `ritual-lifecycle`, `ritual-materials`, `ritual-prasada`, `ritual-leave`, `ritual-concessions`, `ritual-cutoff`, `deity-online`, `public-deity`, `deity-visits`, `ritual-series`, `ritual-exception`, `ritual-day-page`, `ritual-reports`, `rituals-bookings`.
