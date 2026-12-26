# Phase 6 Food and Prasada: test matrix

Browser journeys are in `server/dev/red-team/phase6/` (puppeteer, headless Chrome, signed in as real golden people). Results below are from the clean replay of 2026-12-26 (`replay.sh`, then journeys in this order).

| Journey | What it proves | Result |
|---|---|---|
| J1 Activation and new people | Administrator asks, EO sends, DC approves Food and Prasada; Kitchen In-Charge and Distribution Worker are added through Users & Roles | 17/17 |
| J2 Catalogue, shelf life, registration | Items (free Annadanam, free prasada, paid laddu), prices through the existing rate approval, shelf life approved per item, serving times, food registration recorded then verified by someone else | 31/33 (the 2 misses were my script reading the wrong part of the page; fixed, screenshot `shots/j2-E1-compliance-empty.png` shows the page is right; not re-run on a clean stack) |
| J3 Kitchen day | Stock lot, plan, production, release by someone other than the cook, head count, reconciliation, dashboard | 26/26 |
| J4 Serving, cancel, close, uncollected | Multi-item counter order, cancellation by cause and refund, closing a serving time, uncollected, one re-issue by the EO | 23/23 |
| J5 Online sale | Paid item not offered online until administrator asks, EO approves, DC approves; phone order in Kannada with several items and one payment; EO pauses at once; resume through the same chain | 24/24 |
| J6 Reports and dashboards | 19 reports on screen and as CSV, A4 PDFs in English and Kannada, reconciliation to the unit, dashboards name who acts, cashier refused | 23/23 |
| J7 Security | Every role posts directly to endpoints it must not use; anonymous refused; garbage never a server error; public order endpoint | 14/14 (the 281 "errors" are the deliberate refusals) |
| J8 Two-temple isolation | Disposable Iso Seven and Iso Eight officers and the golden staff cannot see or change each other's coupons, batches, reports, registration, items | 22/22 |
| J9 Restart and lineage | Same request repeated gives the same order, no second revenue; full stop and start; reports identical; numbers continue | 12/12 (first run 9/12, the failure was a script sending a payment with a free item, which the server rightly refused) |

Unit tests added or extended: `prasada-orders` (4), `kitchen-quality` (8), `public-stays`, plus existing hospitality, prasada, stay and report suites.
