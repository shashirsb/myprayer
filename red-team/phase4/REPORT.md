# Red Team Phase 4: Fund Collection (donations and hundi)

Branch `red-team/phase4-fund-collection`, baseline main `bd5fdd88` (PR 100). One PR. No deploy. Not merged until the Red Team Lead accepts.

## Models used

Fable was planned for research and was not used: the market research and capability assessment were done by Sonnet (`CAPABILITY-ASSESSMENT.md`, approved by the Red Team Lead on 2026-12-24). Build, browser tests and this report: Sonnet 5.5 (the project default set by Shashi).

## The golden temple

Sri Vishnu Saraswathy Temple, five people (Girish Bhat DC, Meera Rao EO, Arjun Hegde administrator, Lakshmi Gowda cashier and hundi counter, Ravi Kumar gate). No tills. E-ticketing and Online booking stay on. Fund Collection was switched on through the real chain (administrator, EO, DC): journey 1. Nothing was written to the database directly. The second temple used for isolation was disposable and was removed (`discard-disposable.mjs`, then `verify-clean.mjs`).

## What was built in this phase

| Area | Change |
|---|---|
| Online donations | One tick per fund: administrator asks, EO approves, DC approves, off by default; EO can stop one fund at once, starting again goes through the DC. The public giving page is now open when the temple's Online booking is on, and shows only approved funds. |
| Receipt check | Private reference on every receipt, public page and JSON check showing temple, number, date, status (valid, voided, superseded) and nothing else; rate limited. |
| Receipt numbers | Gap and out-of-order alerts per series. |
| Reprints | Every print after the first is marked DUPLICATE and counted. |
| Receipts | Counter shown by name, not by an internal id. |
| Hundi | A recount keeps the earlier count, who counted it and why it was set aside. |
| Alerts | Donations and hundi counts not banked for 72 hours raise an alert. |
| Donation form | No console error when UPI collect is not set up on the stack. |

## Journeys (clean replay with `red-team/phase4/replay.sh`)

| Journey | Scope | Result in the clean replay |
|---|---|---|
| J01 | Activation: Administrator, EO, DC (also send back and decline) | 23 pass |
| J02 | Funds and categories, versioning, stop and restart | 19 pass |
| J03 | Counter donations, modes, Kannada, duplicates, receipts, reprint, verification | 31 pass |
| J04 and J05 | Online giving per fund, phone-sized page, failed payment and retry, duplicate callback, EO stop, DC resume | 34 pass |
| J06 | Hundi custody: register, seal check, count, witness with face check, reseal, bank | 25 pass |
| J07 | Hundi exceptions: wrong seal, witness dispute, recount | 20 pass |
| J08 | Deposits: cash, cheque, settlement, deposit difference decided by the EO, hundi slip difference, books balance | 16 pass |
| J09 | Corrections: void and reissue, superseded on the public check, counted once | 13 pass |
| J10 | Images: valid photo, text as JPEG, script SVG, oversize, truncated, wrong role, signed out | 15 pass |
| J11 | Security: bad amounts, forged fields, wrong roles, payment that never happened, tampered ids, rate limit, 20 concurrent receipts | 40 pass |
| J12 | Reports and tie-out: donation page, register, Ministry page and books agree to the rupee; downloads; EO and DC lists | 19 pass (re-run on the final state after the replay) |
| J13 | Isolation with a disposable second temple (removed afterwards) | 19 pass |
| J14 | Restart persistence: receipts, totals, photo, public check, counts, books | 9 pass after restart |

Phases 1 to 3 were replayed in the same run: Phase 1 journeys 26/26 and 38/38, Phase 3 journeys 43, 18 and 23 checks, all pass. Unit tests added: `fund-online`, `fund-verify`, `fund-overdue`; the online booking gate tests were updated because giving is no longer closed outright.

## Defect register

| ID | Found in | Defect | Status |
|---|---|---|---|
| FC-01 | J03 | A second print of a receipt was not marked as a copy | Fixed, DUPLICATE banner and count |
| FC-02 | J03 | Receipts showed an internal counter id | Fixed, counters shown by name |
| FC-03 | J04 | Public giving page closed even with online booking on | Fixed, per-fund tick is the gate (DD-40) |
| FC-04 | J04 | Red Team stack had no online giving link | Fixed (dev stack only) |
| FC-05 | J03 | Donation form hit a 404 on every load when UPI collect is not set up | Fixed, plain "not available" answer |
| FC-06 | scope | No public receipt check, no number-series alerts | Built (DD-41, DD-42) |
| FC-07 | J07 | A recount replaced the first count, which was kept only in the audit trail | Fixed, history shown on the count (DD-45) |
| FC-08 | J12 | Nothing flagged money left unbanked | Fixed, 72-hour alerts (DD-44, provisional) |
| FC-09 | J06 | The gate verifier opening hundi or donation pages gets a bare "Not found" with no next step | Fixed: a plain page naming the job it needs and what to do next |
| FC-10 | J06 | At a temple with no accountant, the count says "Accountant" is next without naming anyone, although the administrator can bank | Fixed: names the administrator who can bank, or says to ask the Executive Officer |
| FC-11 | J06 | The first witness attempt can be refused for a missing fresh face check while the page shows no camera box until reload | Fixed: the face-check panel shows without a reload |
| FC-12 | J12 | EO home shows "Jurisdiction (?)" | Fixed: wording removed |
| FC-13 | J12 | Register counts a voided receipt in transactions but not in money | Fixed: the reports now label receipts as valid, cancelled, reissued or returned with their own counts and totals; DD-47 kept |
| FC-14 | round 2 | A cheque returned after banking, a reversed UPI or transfer, or a card chargeback could not be recorded: a banked receipt could not be cancelled and there was no other path | Built: one mechanism, request with bank reference and evidence, Executive Officer decides, linked adjustment, new reversing entry, public status, partial amounts (DD-50, journey 17) |
| FC-15 | round 2 | A money request that named another temple was silently recorded at the working temple | Fixed: refused with a clear message (DD-51) |
| FC-16 | round 2 | The Executive Officer's own schedule change was approved without a recorded confirmation | Fixed: explicit tick, recorded as their own approval |
| FC-17 | round 2 | The first version of the opening schedule was hidden inside a collapsed section; a custodian who may open the hundi page but not read schedules got a 403 on the page | Fixed in the same round (found by the browser journey and the unit suite) |
| FC-18 | round 2 | No report set for the fund module beyond the register | Built: fourteen reports (page, CSV, A4 print), journey 18 |

## Round 2 (Red Team Lead's second review)

| Item | What was done | Evidence |
|---|---|---|
| FC-09 to FC-13 | Fixed (see the register) | Replay |
| Several temples, one person | Disposable employee with seats at two temples (selector, fund on at one temple only, different funds, two tabs, stale tab, images, reports and downloads, queues, DC scope, seat suspension, server fails closed). A request that names another temple is now refused, not recorded at the working temple (DD-51) | J15: 74 of 74 |
| Opening schedule | Per box: interval, first date, responsible job, status on schedule, due, overdue, opening in progress; administrator proposes, Executive Officer approves (own change needs a recorded tick); pending never changes the schedule in force; overdue survives a schedule change; one alert per due date; early opening needs a recorded reason; never opens a box (DD-48) | J15 and unit test `hundi-schedule` |
| Banking deadline | Configurable per temple (same day or 24 to 720 hours; 72 until set), same approval (DD-49) | J15, unit test |
| Hundi custody | Interrupted count saved and resumed after signing in again; gold, silver, foreign currency and cheques as separate items; witness with face check; refusal to close without a witness; reseal; custody and an acknowledged handover between two custodians; self handover and wrong person refused; two boxes with their own histories | J16: 35 of 35 |
| Money that came back | Returned cheque, UPI or transfer reversal, card chargeback, whole or part: request with reference, date and evidence, Executive Officer decides, linked adjustment on the receipt and its deposit, reversing journal entry, public status "not valid: payment reversed" or "adjusted", no void or reissue of a returned receipt, no duplicate, no excess, replacement payment linked (DD-50) | J17: 32 of 32, unit test `fund-returns` |
| Reports | Fourteen reports (daily, by fund, counter and payment method, receipts valid/cancelled/reissued/returned, hundi boxes, counts, differences, valuables, custody, bank deposits, settlements, reconciliation, Ministry summary): period filter, empty-period message, drill-down to the record, CSV with UTF-8 mark, A4 print with logo, Kannada heading, temple code, header row, footer and page numbers, PDF made from the print page with a Kannada-capable font, phone width, role refusal | J18: 49 of 49 |
| Restart | Schedule, banking deadline, returns and the fund reports are the same after a restart | J14 check: 11 of 11 |

Clean replay on the final code (`replay.sh`): Phase 1 26 and 38, Phase 3 43, 18 and 23, Phase 4 J01 23, J02 19, J03 31, J04 and J05 34, J06 25, J07 20, J08 16, J09 13, J10 15, J11 40, J12 19, J16 35, J17 32, J18 49, J13 19, J15 74 (after two expectations were corrected to the new refusal), J14 save 1 and check 11. Disposable data was removed and the golden temple still has one temple, one District Commissioner, one Executive Officer and five people.

Server suite: 1155 tests. The second full run had three failures, all in the guide catalogue and caused by my new form names; they were fixed and the three test files pass. The `gate-exceptions` eligibility timing failure seen once earlier could not be reproduced in three parallel runs of the file or in two full runs; the test reads only the test clock, so I could not find the cause by inspection and I am not claiming it is fixed. It is e-ticketing code, not Phase 4.

### Traceability (scope journeys to evidence)

| Scope area | Evidence |
|---|---|
| Activation and online switch chain | J01, J04, J05 |
| Funds, categories, versions | J02 |
| Counter donations, modes, Kannada, duplicates, receipts | J03, J11 |
| Hundi custody, exceptions, valuables | J06, J07, J16 |
| Deposits, settlements, variance, returned money | J08, J17 |
| Corrections | J09, J17 |
| Images | J10 |
| Security and tampering | J11, J15 (temple named in a request) |
| Reports | J12, J18 |
| Isolation, several temples | J13, J15 |
| Restart | J14 |

### Not covered in this round, stated plainly

- Delegation of a financial decision (within and above a limit, expiry, revoke), staff suspension during a live collection, and Executive Officer replacement with decisions pending were not run as Fund Collection browser journeys. They are Phase 2 mechanisms, tested there; the new decisions (returns, schedules) use the same role checks, so I expect them to hold, but I have not shown it.
- No first-time-user pass over every role was done for the new pages beyond the guide and workflow coverage tests.
- Storage outage and payment-provider outage were not simulated. A failed online payment, a duplicate callback and a payment that never happened were (J04, J11).
- The donor is not told automatically when a payment comes back (DD-50, provisional).
- The Kannada PDF check for the new reports is a PDF made from the print page in the browser with a Kannada-capable font; the server-side PDF writer was not used for them.

## Evidence

Reports: `red-team/phase4/journey*-report.json`. Screenshots: `red-team/phase4/shots/`. Replay: `red-team/phase4/replay.sh`. Decisions: `red-team/DEPARTMENTAL-DECISIONS.md` (DD-40 to DD-51).

## Not covered, stated plainly

- Seats at several temples for the same person inside Fund Collection were not exercised in a browser; the two-temple unit tests cover it.
- The isolation journey ran as an outsider with a password and no completed sign-in, because the disposable officer has no enrolled photo. Real two-seat isolation is covered by `funds`, `fund-heads`, `fund-online` and `funds-extended` tests.
- Kannada PDF output was checked for the register print page only; the CSV and print page for the other reports were not individually opened.
- Hundi bank slips and settlements are typed by the administrator; no bank feed is built. The UPI merchant setup was tested for who may propose and decide, not with a real gateway.
- No CCTV or police integration (not requested).

## Test suite

Server suite on the final code: 1151 tests, 1150 pass. One test (`gate-exceptions` eligibility) failed once under the parallel load and passes on its own (6 of 6); it is a timing flake in an e-ticketing test, not a Phase 4 area. Two real regressions found by the first full runs were fixed: the new receipt check shared a path with the e-ticket QR check, and the new online giving forms were not in the staff workflow and guide registers.
