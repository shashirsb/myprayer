# Phase 6 Food and Prasada: test matrix

Browser journeys are in `server/dev/red-team/phase6/` (puppeteer, headless Chrome, signed in as real golden people, real MongoDB). Results are from the clean replay of 2026-12-27 (`replay.sh` rebuilds the golden environment from empty through Phase 5 activation, then the journeys in this order). Counts are the journey's own checks.

| Journey | What it proves | Clean replay |
|---|---|---|
| J1 Activation and new people | Administrator asks, EO sends, DC approves Food and Prasada; Kitchen In-Charge and Distribution Worker added through Users & Roles | 17/17 |
| J2 Catalogue, shelf life, registration | Items, prices, shelf life per item, serving times, food registration recorded then verified by someone else (re-run clean this round) | 33/33 |
| J3 Kitchen day | Stock receipt with source reference and a second person's count, plan, production, release by someone other than the cook, head count, reconciliation | 28/28 |
| J4 Serving, cancel, close, uncollected | Multi-item counter order, cancellation by cause and refund, closing a serving time, uncollected, one re-issue | 23/23 |
| J5 Online sale | Per-item online tick (administrator, EO, DC), phone order in Kannada, EO pauses at once | 24/24 |
| J6 Reports and dashboards | 19 reports on screen and CSV, PDFs, reconciliation, dashboards name who acts | 23/23 |
| J7 Security | Every role posts to endpoints it must not use; garbage never a server error | 14/14 (the 281 "errors" are the deliberate refusals) |
| J8 Two-temple isolation | Disposable Iso Seven and Iso Eight officers and golden staff cannot see or change each other's food records | 22/22 |
| J9 Restart and lineage | Repeated request gives the same order; full restart; reports identical; numbers continue (re-run clean) | 12/12 |
| J10 Price route | Administrator asks, EO reviews, DC approves with a reference; short route refused while on; back to short route through the same chain | 23/23 |
| J11 Sponsored Annadanam | Fund Collection receipt linked to a meal, review, move, release, masked donor, no sale made | 32/32 |
| J12 Seva-linked and complimentary | Reference used once, EO-only complimentary, value recorded, free orders usable, search and paging beyond 24 items | 20/20 |
| J13 Kitchen delivery acknowledgement | Source reference, second person's count, differing count needs a note, trace of each ingredient lot, waste | 14/14 |
| J14 Races | Two counters, last portion; basket with an unavailable item; double tap; two distribution workers on one coupon; stock stays distinct | 8/8 |
| J15 Quality and hold | Lab-required item gates release, hold part-served batch, stop serving, investigate, dispose, history | 22/22 |
| J16 Reprint, public check, reversal | Reprint adds no revenue, public check shows no personal data, payment reversal after settlement releases unserved quantity and owes the whole amount back | 22/22 |
| J17 Outages | Replayed order, serve and cancel are idempotent; the server killed during a reversal and a serve; state consistent after restart | 10/10 |
| J18 Two temples, one employee (one temple open) | Food opened at one disposable temple only; the other refuses coupons; shared employee selector; item lands at the working temple | 14/14 |
| J19 First-time walkthrough | Kitchen in-charge, distribution worker, cashier, administrator, EO, DC, devotee in English and Kannada on a phone: structural checks and screenshots | 24/24 |
| J20 Reports and PDFs | All 19 reports open, download as CSV, print to A4 PDF in English and Kannada (38 PDFs); each of the 19 reconciled to stored records one by one, CSV equals screen for all 19, role access for all 19, Kannada column heads, hard-case data (long Kannada item name, kitchen entry) | 81/81 |
| J21 Governance | Delegation, cap, taken back, expiry, suspension, replacement; N27 to N30: acting seat refused reprint, reversal and complimentary (403), own seat succeeds | 32/32 |
| J22 Races and payment outage | Counter against online last portion, two online devotees, expired hold with late payment, batch hold during serving; provider pending, failed, retry, late, duplicate, wrong amount, basket | 19/19 |
| J23 Two temples, Food open at both | Shared employee, separate records, reports for 19 kinds at both, forged ids refused | 18/18 |
| J24 Paper behind registration | Upload, invalid file, access, storage outage and recovery, verification | 16/16 |
| J25 Golden handover | Three-step price route with a price, Kitchen In-Charge and Distribution Worker, modules open | 11/11 |
| Exhaustion | Coupon receipt series is a 64-bit counter; at the limit a refusal, no wrap, no duplicate, on real MongoDB | 7/7 |

Total: 25 journeys and the exhaustion test. Round 2 list passed on one clean replay (457 checks for J1 to J20 and exhaustion); round 3 journeys J20 to J25 were run on the fixed code (counts above). J21 is listed here with its round 3 count of 32.

Unit tests added or extended this round: `prasada-tariff-route`, `food-sponsorship`, kitchen acknowledgement and trace, entitlement and complimentary orders, reprint, reversal and public check, plus the existing hospitality, prasada, workflow-coverage and role-contract fixtures (additions only).
