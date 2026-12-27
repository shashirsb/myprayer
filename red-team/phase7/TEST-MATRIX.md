# Phase 7 Procurement and Stores: test matrix

Browser journeys are in `server/dev/red-team/phase7/` (puppeteer, headless Chrome, real MongoDB, signed in as the real golden people). Results are from the final clean replay of 2026-12-27 (`red-team/phase7/replay.sh`: stack rebuilt from empty, Phase 1 to 6 journeys, then these). Raw log: `evidence/replay.log` (the last run, starting 21:00 UTC, is the final one); per-journey reports: `evidence/journeyN-report.json`; screenshots: `shots/`; 40 report PDFs: `pdf/`; first-time-user pages: `firsttime/`.

| Journey | What it proves | Final replay |
|---|---|---|
| 1 | Procurement and Stores opened Administrator, EO, DC; Storekeeper and Procurement Officer added | 17/17 |
| 2 | Phase 6 kitchen stock recognised once: actual remaining, unique migration refs, lot and expiry kept, no purchase created, idempotent, cost "not known" | 13/13 |
| 3 | Production plan to stores request, delivery counted by a second person, material reserved earliest-expiry first, issued, kitchen acknowledges, cooking, return with quality check, waste, close, ledger reconciles | 34/34 |
| 4 | Supplier verified by a different person; budget head, request, three quotations with conflict declaration, justified order, approval by another person, reduce-only amendment, receipt, count, three-way bill match, emergency purchase refused | 32/32 |
| 5 | 20 reports on screen, CSV, Kannada, 40 A4 PDFs (all inspected); EO and DC dashboards; no bank details; role limits | 12/12 |
| 6 | Two disposable temples, one shared employee: separate suppliers, budgets and queues; scoped reports; forged temple ids refused; DC sees both | 15/15 |
| 7 | First-time user pages for five roles; `kill -9` during a receipt: one receipt after retry, lots reconcile, opening balance unchanged | 26/26 |
| 8 | Golden handover: nine people, Procurement open, no disposable data left, every lot reconciled | 6/6 |

Unit and API tests added or extended: `stores-ledger.test.ts` (9), `vendor-payment.test.ts`, `procurement-amend.test.ts`, `procurement.test.ts`. Full suite **1209 of 1209**, `tsc --noEmit` clean.

The "unexpected console/network errors" counts (up to 8) are the deliberate refusals (403, 409, 400) the journeys provoke through `fetch`; each is asserted as a refusal in the journey.
