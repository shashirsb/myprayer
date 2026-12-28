# Phase 8 Calendar, Rituals and Seva: test matrix

Browser journeys: puppeteer, headless Chrome, real MongoDB, signed in as the real golden people (`server/dev/red-team/phase8/`). Evidence: `evidence/journeyN-report.json`, `shots/`, 44 PDFs in `pdf/`.

| Journey | What it proves | Result |
|---|---|---|
| 1 | Chief Priest (Rituals administrator) and Archaka added with photo and forced password change; Calendar & Rituals opened administrator, EO, DC; Archaka cannot open Users & Roles | 12/12 |
| 2 | A day of rituals: plan, assign, open bookings, counter sales into the ritual's slot, stage rules, per-booking outcomes, complimentary places (EO decides, capacity falls), priest leave blocks assignment, series waits for the EO, exception settled by refund then resolved, priest sees only own work, dashboards | 33/34 on the first run (the miss was a wrong check, corrected) |
| 3 | All 22 reports open, CSV, Kannada, reconciliation to stored records, access (DC, worker), 44 PDFs | 14/15 on the first run (wrong page for the DC dashboard, corrected) |

Unit and API tests added: `ritual-lifecycle`, `ritual-materials`, `ritual-prasada`, `ritual-leave`, `ritual-concessions`, `ritual-cutoff`, `deity-online`, `ritual-series`, `ritual-exception`, `ritual-day-page`, `ritual-reports`.
