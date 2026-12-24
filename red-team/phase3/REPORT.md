# Red Team Phase 3: E-ticketing

Branch `red-team/phase3-e-ticketing`, built on main 70d3dba. One PR. Not deployed, not merged. Everything below used synthetic data only, in the isolated Red Team stack
(MongoDB 27117, ClickHouse 8223, SeaweedFS 8333, server 8231, TLS 8232). Journeys are in `server/dev/red-team/phase3/`; every report, screenshot, generated ticket and PDF is in this folder.

Model log: Sonnet 5.5 did the research, build and browser testing (the plan said Fable for research and Opus for the build; the substitution of Sonnet is recorded here and ChatGPT accepted it; Shashi's standing rule of 2026-12-20 makes Sonnet the default). ChatGPT (Red Team Lead) approved the plan, each new piece of work before it started, and the order of the final plan.

## What E-ticketing can do now (all through the real approval workflow)

Only E-ticketing was opened, by the real chain: the administrator asks, the Executive Officer asks the District Commissioner, the District Commissioner approves, the administrator sets up counters, printers and offerings, the Ministry approves the offerings, the Executive Officer approves the prices. Nothing else was activated at the golden temple.

| Area | Result |
|---|---|
| Counter sale | Cash, UPI (simulated) and card, single tickets and a group of ten; quick-print tiles and number pad; "Received" for cash; print after the face check; receipt and ticket documents saved and their QR codes read back |
| Gate | First scan lets in, second scan refused as already used, made-up code refused, two gates at the same instant admit one person, recent scans list |
| Reprints | Cashier asks, the Executive Officer alone decides (ED-1), the old QR stops at once, the new copy is marked duplicate, no new revenue |
| Refunds | Whole order only (owner decision), finance check then Executive Officer; delegated approval, take-back, expiry; role ownership when the officer is replaced |
| Online booking | Temple switch (EO asks, DC approves) plus a tick on each offering (administrator proposes, EO approves, DC approves; EO may pause at once, resuming needs the DC). Counter sales are not affected. Existing tickets and payments in progress keep working when the switch is off |
| Other paid public pages | Donations, deity booking, paid prasada, stays and amenity booking FAIL CLOSED: every new paid reservation is refused until each gets its own tick (DD-31) |
| Reports | Collection register (summary, transactions, CSV, A4 print sheet, downloadable PDF with Kannada banner and signature labels), Ministry roll-up, and a new E-ticket operations page (below) |
| Two temples | One person (Ravi Kumar) works at both; Temple Six has no counter or gate, its pages say "not open yet", its public pages refuse, a golden sale page is unreachable from Six's EO |
| Concurrency | Two cashiers race for the last place (5 rounds, one winner each time), double tap, four simultaneous "Received", three simultaneous UPI confirmations, payment after the hold ended, price change mid-booking, restart with a UPI payment outstanding, slot that has ended, serials gapless and unique |

## New in this phase (product code)

* Online booking module and per-offering tick (`ticketing.ts`, `devotee-http.ts`, `public-tickets.ts`, `module-catalogue.ts`), fail-closed public pages for the modules without a tick yet.
* **E-ticket operations report** at `/temple/ticket-reports` (`eticket-ops-page.ts`, three read-only service methods, a link on Reports today). Sections: admission and footfall by day (refused scans with the reason, offline admissions, by gate), days and places (limit, taken, held, left, used), counters and payment methods (both splits add up to the collection register, stated on the page), gate exceptions, reprints with what happened to the old copy. Checked on real sales: 4 receipts, ₹5,600, cash 2 / card 1 / UPI 1, matching the register. Screenshot: `shots/eticket-operations-report.png`.
* **Register PDF in Kannada** (`reports-pdf.ts`, pdfkit with embedded Noto Sans Kannada): banner, signature labels, header on every page, page x of y. Looked at as an image: `reports/eticket-register-page1.png`. Journey 6 check B4b now asserts it (the earlier finding ET-R2 is closed).
* Registry fix found by journey 8: an expired hand-over seat counted as the Executive Officer and blocked replacing the officer; hand-over seats no longer count as incumbent, and the outgoing officer's hand-overs end when the officer is replaced.
* Ticket serial exhaustion: MongoDB refuses a counter increment past the end of the range and leaves the counter unchanged (proved on the real database, `serial-overflow-probe.mjs`); the service now reports it as `ticket_serial_exhausted`. No wrap, no repeat.
* Smaller fixes: invisible tick on the Today header (white on black now), the Ministry "Offering revisions" page crashed on the Red Team stack (`catalogueWrite` was not wired in `dev/local-stack.ts`; main.ts and demo.ts were fine), guides and workflow entries for the online-booking forms and the new report.

## Results (final clean rebuilds)

| Journey | What | Result |
|---|---|---|
| Phase 1 journeys A, B and Phase 2 journey 1 | rebuild of the golden temple | 26/26, 38/38, 30/30 |
| Phase 3 journey 1 | activation, counter, cashier, three tickets | 43/43 |
| journey 2 | cash, UPI, card, group of ten | 18/18 |
| journey 3 | gate and reprint | 19/19 |
| journey 4 | refunds, finance page, DC page | 14/14 |
| journey 5 and 5b | online booking switch and public booking | 23/23, 11/11 |
| journey 6 | reports and PDFs | 18/18 |
| journey 10 | first-time-user walkthrough, five roles | 35/35 |
| journey 11 | devotee on a phone, English and Kannada | 18/18 |
| journey 12 | race, closure, paused offering, offline gate | 27/27 |
| journey 12b | closure refunds through verifier, EO, payout, settlement; SMS retry, failure and receipt | 16/16 |
| journey 13 | every report number checked against the database | 26/26 |
| journey 14 | sankalpa details | 49/49 |
| restart check | golden temple unchanged across a restart, evidence chain only grew | pass (5 accounts, 1 temple) |
| setup6, setup6-tills | Temple Six, with an Accountant and an appointed administrator | 9/9, 3/3 |
| journey 7 | two-temple isolation | 22/22 |
| Temple Six journeys 1, 2 | second temple | 43/43, 18/18 |
| Temple Six journeys 8, 9 | delegated refund approval and officer replacement; concurrency and lifecycle | 21/21, 17/17 |
| Temple Six journey 15 | cash tills lifecycle | 62/62 |
| Phase 2 journeys 2, 7, 8, 11 (fresh golden) | identity and access obligations | 24/24, 24/24, 22/22, 18/18 |
| Disposable data | Temple Six, its people and records removed (`discard-disposable.mjs --phase3`); the golden temple verified again: 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers | clean |
| Server suite | `MYPRAYER_MINISTRY_APPROVALS=cascade node --test test/*.test.ts` | 1147 tests, 1147 passed, 0 failed (full run on the final code, including the new grant-plan test); `tsc` clean |

Two things the rebuild caught in my own work and fixed: the first run of the Phase 1 replay failed one check because I had reworded the Today heading "Services not open yet" (reverted, 26/26); and journeys 8 and 9 cannot run after journey 15 on the same temple, because a till policy makes cash sales need an open till (journey 15 now runs last; this is the product working as designed). The intermittent cold-start failure of the Phase 1 journey (4 of 26) was a readiness bug in the replay script, now fixed (see Final checks).

New unit tests: `eticket-ops-page`, `online-booking-gate`, `online-item-flow` (real rules, harness shortcut off), `reports` (PDF fonts and Kannada). Thirteen existing tests were broken by the new rules and were repaired, none skipped: the e-ticket role contract was re-recorded (only additions: the Online booking card and the item tick), the module count is 21, the dev fixtures leave Online booking off, workflow guides know the new forms, and older public-booking tests use the test harness shortcut (`MYPRAYER_TEST_ONLINE_BOOKING=open`, set only by `test/demo-harness.ts`).

## First-time-user walkthrough (journey 10)

Five people (administrator, cashier, gate worker, Executive Officer, District Commissioner) each signed in on a clean browser profile and opened every link of their own menu, one click each, no typed addresses. Measured per page: it opens, has something to do, no colour outside black, white, red and yellow (0 found), readable contrast (0 faint after the tick fix), one type family (Plus Jakarta Sans). Findings, with where they are:

1. **Hard words** on pages a first-time person meets: "Workflow Verifier" (Refunds), "instrument" and "provisional" (Policies, Devotee), "jurisdiction" (Today for cashier, gate worker, EO; Ministry registry pages), "reconcile" (Today), "ledger" (Finance). These are the department's vocabulary, so they are listed, not renamed (DD-19 covers the officer title).
2. The cashier lands straight on a sell screen with no explanation text. Fast for the practised cashier; a first-day cashier has only the words "Ready to sell".
3. Hidden prerequisite: a cashier cannot sell until an administrator has registered and assigned a printer to the counter. The page says "Check counter setup" but not who does it.
4. Support dependency: sign-in needs a photo enrolled by the Executive Officer first, and the temporary password needs an administrator.
5. The Executive Officer's Today board still nags "Ask to open Donations and hundi" at a temple that only opened E-tickets.
6. The Ministry "Offering revisions" page crashed on the Red Team stack (fixed, see above).

## Round 2: what ChatGPT asked for and what was done

| Round-2 item | Result |
|---|---|
| Race, online against counter, for the last place | journey 12 A: five rounds, exactly one winner, double tap and triple payment press answered once |
| Emergency closure through the browser | journey 12 B: administrator proposes, EO confirms, slots close, holds released, unpaid cancelled, refunds requested; journey 12b: refunds then go through the Workflow Verifier, the EO, the simulated payout and the settlement page, which reconciles to the collections |
| Closure refunds could not be decided (found in round 2) | The refunds were requested in the name of the confirming EO, who cannot approve their own request, and an EO-only temple has no other approver. They are now requested in the name of the closure (DD-35). |
| Devotee notices, delivery and failure | Closure notices by SMS (DD-34). Journey 12b: provider outage is retried and delivered, a rejected number is marked failed without blocking the refund, a delivery receipt is recorded |
| Offline gate | journey 12 D |
| Suspended offering still honours paid tickets | journey 12 C |
| Tills as an option | Journey 15 on disposable Temple Six (below); the golden temple has no tills and none is created |
| Why the old till browser test "kills Chrome" | It does not crash. The till page's drawer asks "leave this page?" (a beforeunload dialog) and the old harness never answered it, so every navigation waited the full 30 seconds. The harness now answers the dialog (`dev/browser/tills-ui.mjs`). Its selectors predate the till page redesign, so journey 15 carries the browser coverage of the till lifecycle. |
| Ticket numbering | Independent serial per offering, 64-bit, printed with at least 11 digits (DD-39); exhaustion refuses and never wraps (real database probe); journey 9 audits the serials |
| Test shortcuts | `src/test-switches.ts`, test-only, off in the product |
| First-time-user experience | Fixes from journey 10 (counter first-sale tip, printer prerequisite named, refund note names the Workflow Verifier, no activation nagging once a module runs, closed services collapsed, rupee sign in reports); journey 10 re-run |
| Online booking deferred items | Donations, deity booking and paid prasada fail closed until each has its tick (DD-31) |
| Reports validation | journey 13: every number on the register, operations page, CSV and PDFs reconciled to the database |
| Market research | `red-team/phase3/MARKET-RESEARCH.md`, every finding classed implemented / not applicable / deferred |
| Devotee on a phone | journey 11, English and Kannada |
| Sankalpa details per offering (ChatGPT part A) | Built (DD-36), journey 14, 49 checks: three fictional offerings (darshan without, Archana optional, special seva mandatory with on-behalf), validation, counter and online booking, group booking, Kannada names, ticket and priest's list, reprint, recovery, RBAC (gate worker and Ministry see none) |

### Till journey (journey 15, Temple Six)

Temple Six got an Accountant and an appointed administrator through the Executive Officer's user form (the appointed administrator needs a desk reference). The Accountant proposed the counter till policy, the EO approved it, and the golden temple stayed without tills. Finding recorded as DD-37: at a one-approval-line temple the **EO approves** the policy and the appointed administrator cannot (ChatGPT's brief said the appointed administrator); the Policies page said the opposite and was corrected. Then: float over the limit refused; self-issue refused; wrong roles refused; a duplicate issue request makes one till; the cashier counts blind, a wrong count disputes the float, the administrator cancels and re-issues; cash, UPI and card sales (simulated) through the open till; the cashier's session ends and the till is still open after sign-in; "My sales" and drawer total; close by denomination; the cashier cannot receive their own cash; the administrator receives and counts; shortage inside tolerance, shortage beyond it, an excess and a count that differs all go to an independent finance approver (the EO), never to the person who received the cash or the cashier; reports and the audit history hold every step, including the refused attempts.

## Final checks before merge (ChatGPT's list)

1. **Permission upgrade for existing seats (sankalpa.read).** A seat granted earlier keeps its stored permission list, so new seats get the permission from the role template and existing seats get it from `dev/grant-sankalpa-read.ts` (laptop stack only, dry run by default, `--apply` writes, JSON backup of every account it changes, accounts re-sign in). The decision logic is now a pure function, `dev/grant-plan.ts`, tested in `test/grant-plan.test.ts`: it touches only live seats of the four named roles (E-ticket administrator, Executive Officer, ritual lead, ritual worker) whose own role template allows the permission, keeps every existing permission, never touches cashier, gate worker, revoked or expired seats, and a second run plans nothing (idempotent). Procedure: run the dry run and read the list of people; run with `--apply`; ask the listed people to sign in again; to undo, put the backup rows back by `_id`.
2. **Till browser tests.** `server/dev/red-team/phase3/journey15.mjs` is the authoritative browser test of the till lifecycle. `server/dev/browser/tills-ui.mjs` is kept only as an older script: its freeze is fixed (it now answers the leave-page dialog) but its selectors predate the till page redesign, it is not run by CI or the Red Team replay, and its header says so.
3. **Cold-start failures.** Cause found: the replay script treated any answer on port 8232 as "ready", but while the application is still starting the TLS front answers `502 Bad Gateway`, so the first browser sign-in found no form. The earlier fix (a warm-up sign-in and repeating the journey when check J01 failed) hid the cause. `red-team/wait-ready.sh` now waits for `/healthz` to say ok and for the sign-in page to be served with its form; the replay script uses it and no longer warms up or repeats. A cold rebuild then passes 26/26, 38/38 and the Phase 2 journey on the first attempt.
4. **Documentation.** This report and the PR description carry the final results.

## What was not done, and why

* Refund is whole order only (owner decision: no cancel policy).
* Per-item online ticks for donations, deity booking and paid prasada are deferred; those pages fail closed (DD-31).
* Physical thermal printer and real face recognition are excluded by agreement. Payments and SMS are local simulators, not live provider certification.
* Retention of sankalpa details on receipts and tickets is not decided (DD-36).
* A new permission reaches existing seats only through a grant script (`dev/grant-sankalpa-read.ts`, same pattern as `dev/grant-ticket-admin-prices.ts`); a clean rebuild gives new seats the permission automatically.
* The old `dev/browser/tills-ui.mjs` still has stale selectors (see above); not used as a gate.

## Decisions recorded

DD-26 to DD-39 in `red-team/DEPARTMENTAL-DECISIONS.md`: no tills by default, no cancel policy, Executive Officer alone decides reprints and gate exceptions, the online booking switch and the per-offering tick, other paid public pages closed, the operations report, the Kannada PDF, closure notices, closure refunds, sankalpa details, till approval and the per-temple till option, ticket numbering. ChatGPT's provisional policies that the owner declined (devotee self-cancel before cutoff, per-ticket cancel, tills enabled by default) were not built.

## How to run

```
red-team/start.sh                       # stack (MONGOD, CLICKHOUSE, WEED env as in red-team/README)
node server/dev/red-team/phase3/warmup.mjs
MYPRAYER_MINISTRY_APPROVALS=cascade node server/dev/red-team/phase3/journey1.mjs ... journey6.mjs
node server/dev/red-team/phase3/setup6.mjs
node server/dev/red-team/phase3/journey7.mjs          # right after setup6, BEFORE Temple Six journey 1 opens E-tickets there
TEMPLE=six node server/dev/red-team/phase3/journey1.mjs ... journey2.mjs, journey8.mjs, journey9.mjs
node server/dev/red-team/phase3/journey10.mjs
```
Re-running the Phase 1 and 2 journeys rewrites their evidence: `git checkout -- red-team/phase1 red-team/phase2` before committing.
