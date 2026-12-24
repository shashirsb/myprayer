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
| FC-09 | J06 | The gate verifier opening hundi or donation pages gets a bare "Not found" with no next step | Open, user experience only, no data exposed |
| FC-10 | J06 | At a temple with no accountant, the count says "Accountant" is next without naming anyone, although the administrator can bank | Open, wording |
| FC-11 | J06 | The first witness attempt can be refused for a missing fresh face check while the page shows no camera box until reload | Open, to confirm in a manual pass |
| FC-12 | J12 | EO home shows "Jurisdiction (?)" | Open, wording, not a Phase 4 area |
| FC-13 | J12 | Register counts a voided receipt in transactions but not in money | Documented as DD-47 |

## Evidence

Reports: `red-team/phase4/journey*-report.json`. Screenshots: `red-team/phase4/shots/`. Replay: `red-team/phase4/replay.sh`. Decisions: `red-team/DEPARTMENTAL-DECISIONS.md` (DD-40 to DD-47).

## Not covered, stated plainly

- Seats at several temples for the same person inside Fund Collection were not exercised in a browser; the two-temple unit tests cover it.
- The isolation journey ran as an outsider with a password and no completed sign-in, because the disposable officer has no enrolled photo. Real two-seat isolation is covered by `funds`, `fund-heads`, `fund-online` and `funds-extended` tests.
- Kannada PDF output was checked for the register print page only; the CSV and print page for the other reports were not individually opened.
- Hundi bank slips and settlements are typed by the administrator; no bank feed is built. The UPI merchant setup was tested for who may propose and decide, not with a real gateway.
- No CCTV or police integration (not requested).

## Test suite

Server suite on the final code: 1151 tests, 1150 pass. One test (`gate-exceptions` eligibility) failed once under the parallel load and passes on its own (6 of 6); it is a timing flake in an e-ticketing test, not a Phase 4 area. Two real regressions found by the first full runs were fixed: the new receipt check shared a path with the e-ticket QR check, and the new online giving forms were not in the staff workflow and guide registers.
