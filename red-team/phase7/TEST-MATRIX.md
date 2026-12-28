# Phase 7 Procurement and Stores: test matrix

Browser journeys are in `server/dev/red-team/phase7/` (puppeteer, headless Chrome, real MongoDB, signed in as the real golden people). Results are from the final clean replay of 2026-12-28 (final checks added: journeys 19 and 20 and the post-Stores regression block) (`red-team/phase7/replay.sh`: stack rebuilt from empty, Phase 1 to 6 journeys, then these). Raw log: `evidence/replay.log` (the last run, starting 21:00 UTC, is the final one); per-journey reports: `evidence/journeyN-report.json`; screenshots: `shots/`; 40 report PDFs: `pdf/`; first-time-user pages: `firsttime/`.

| Journey | What it proves | Final replay |
|---|---|---|
| 1 | Procurement and Stores opened Administrator, EO, DC; Storekeeper and Procurement Officer added | 17/17 |
| 2 | Phase 6 kitchen stock recognised once: actual remaining, unique migration refs, lot and expiry kept, no purchase created, idempotent, cost "not known" | 13/13 |
| 3 | Production plan to stores request, delivery counted by a second person, material reserved earliest-expiry first, issued, kitchen acknowledges, cooking, return with quality check, waste, close, ledger reconciles | 34/34 |
| 4 | Supplier verified by a different person; budget head, request, three quotations with conflict declaration, justified order, approval by another person, amendment (a reduction is applied on approval; an increase is only a proposal until a different person approves it and the budget allows it), receipt, count, three-way bill match, emergency purchase refused | 32/32 |
| 5 | 21 reports on screen, CSV, Kannada, 42 A4 PDFs (all inspected); EO and DC dashboards; no bank details; role limits | 12/12 |
| 6 | Two disposable temples, one shared employee: separate suppliers, budgets and queues; scoped reports; forged temple ids refused; DC sees both | 15/15 |
| 7 | First-time user pages for five roles; `kill -9` during a receipt: one receipt after retry, lots reconcile, opening balance unchanged | 26/26 |
| 8 | Golden handover: nine people, Procurement open, no disposable data left, every lot reconciled | 6/6 |
| 9 | Valuation in paise, partial deliveries, returns, credits, opening cost; two-step transfers with shortfall, cancel, refuse | 27/27 |
| 10 | Stocktake session (freeze, two counters, recount, approval, history); damaged delivery and replacement; wrong goods return and credit; write-offs with paper | 47/47 |
| 11 | Purchase-unit conversion (exact, never rounded); first-expiring-first-out across three batches; partial reservation | 20/20 |
| 12 | Order increase with approval, budget check, versions kept; rate lock after delivery; quotation paper: photo, PDF, protected links, fake PDF, oversize, unknown, kitchen refused | 26/26 |
| 13 | Emergency purchasing at a disposable temple: policy proposed and approved on pages, routing to EO or DC, split detection, paper, review by the DC, other temple and golden stay off | 36/36 |
| 14 | Supplier payment change (masked, independent approval), delegation refused, own-approval refused, storekeeper suspended while a delivery waits | 22/22 |
| 15 | Seven races in two browsers each: last stock, two receipts, two acknowledgements, transfer vs issue, duplicate invoice, two reservations | 7/7 |
| 16 | Work list of each person with ten real conditions; no dead buttons | 13/13 |
| 17 | 21 reports: screen = CSV = independent figure, Kannada, 42 PDFs, access, no bank detail | 10/10 |
| 18 | Object store down while a paper is attached: refused, plain message, nothing saved, works once after recovery | 11/11 |
| 19 | Overdue emergency review (moved clock, disposable temple): refused while overdue on the page and the service, the District Commissioner's inbox says "Review overdue", reviewed by someone who neither raised nor decided it, then purchasing resumes | 22/22 |
| 20 | Executive Officer replaced with eight decisions pending (purchase request, order, order change, stocktake, write-off, two emergency purchases, supplier payment change): earlier Officer refused at once, new Officer decides all, earlier actors kept; purchase powers cannot be handed over, borrowed by role name or through a second job | 28/28 |
| Regression | After Stores is open: e-ticket whole-order refund (phase 3 journey 4), counter donations (phase 4 journey 3), donation corrections (phase 4 journey 9), paid food order and its financial lineage (phase 6 journey 9), and accommodation at Seven and Eight with Stores open (phase 5 journey 16) | see REGRESSION.md |

Unit and API tests added or extended: `stores-ledger.test.ts` (9), `vendor-payment.test.ts`, `procurement-amend.test.ts`, `procurement.test.ts`. Full suite **1221 of 1221**, `tsc --noEmit` clean.

The "unexpected console/network errors" counts (up to 8) are the deliberate refusals (403, 409, 400) the journeys provoke through `fetch`; each is asserted as a refusal in the journey.
