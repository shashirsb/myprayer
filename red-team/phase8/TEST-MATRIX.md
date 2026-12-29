# Phase 8 Calendar, Rituals and Seva: test matrix

Browser journeys: puppeteer, headless Chrome, real MongoDB, signed in as the real golden people (`server/dev/red-team/phase8/`). Evidence: `evidence/journeyN-report.json`, `shots/`, 44 PDFs in `pdf/`.

| Journey | What it proves | Result |
|---|---|---|
| 1 | Chief Priest (Rituals administrator) and Archaka added with photo and forced password change; Calendar & Rituals opened administrator, EO, DC; Archaka cannot open Users & Roles | 12/12 |
| 2 | A day of rituals: plan, assign, open bookings, counter sales into the ritual's slot, stage rules, per-booking outcomes, complimentary places (EO decides, capacity falls), priest leave blocks assignment, series waits for the EO, exception settled by refund then resolved, priest sees only own work, dashboards | 33/34 on the first run (the miss was a wrong check, corrected) |
| 3 | All 22 reports open, CSV, Kannada, reconciliation to stored records, access (DC, worker), 44 PDFs | 14/15 on the first run (wrong page for the DC dashboard, corrected) |

Unit and API tests added: `ritual-lifecycle`, `ritual-materials`, `ritual-prasada`, `ritual-leave`, `ritual-concessions`, `ritual-cutoff`, `deity-online`, `ritual-series`, `ritual-exception`, `ritual-day-page`, `ritual-reports`.
| 4 | Public deity home booking on a phone (EN/KN), staff offer a deity online, EO and DC approvals | see `evidence/journey4-report.json` |
| 5 | Priest leave and substitution with confirmed bookings, EO decides, history kept | see `evidence/journey5-report.json` |
| 6 | Sponsored seva with a Fund Collection donation, named and anonymous, reschedule, no duplicate revenue | 19/19 |
| 7 | Ritual materials: plan, reserve, issue, acknowledge, consume, waste, return, verify, close; kitchen path refused | 35/35 |
| 8 | Seva-linked prasada: offering, proxy collection, release, refund, stock | see `evidence/journey8-report.json` |
| 9 | Online ritual booking on a phone: payment failure, last-place race, cancellation and refund | 19/19 |
| 10 | Recurrence boundaries and series rejection | 16/16 |
| 11 | Suspension and role-bound decisions | 14/14 |
| 12 | First look per role, 390 px phone tap targets | 21/21 |
| 13 | Server killed during fulfilment and payment; repeats move nothing twice | 11/11 |
