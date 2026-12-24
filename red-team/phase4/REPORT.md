# Red Team Phase 4: Fund Collection (donations and hundi), final acceptance report

Branch `red-team/phase4-fund-collection`, baseline main `bd5fdd88` (PR 100). One PR (101). No deploy. Not merged until the Red Team Lead accepts. This report replaces every earlier version of the report and of the PR description; anything not listed here as open is closed.

## 1. Models used

Fable was planned for research and was not used: the market research and capability assessment (`CAPABILITY-ASSESSMENT.md`, approved by the Red Team Lead on 2026-12-24) were done by Sonnet. Build, browser tests and this report: Sonnet 5.5 (the project default set by Shashi). Recorded substitution.

## 2. The golden temple

Sri Vishnu Saraswathy Temple, five people (Girish Bhat DC, Meera Rao EO, Arjun Hegde administrator, Lakshmi Gowda cashier and hundi counter, Ravi Kumar gate). No tills. E-ticketing and Online booking stay on. Fund Collection was switched on through the real chain (administrator, EO, DC): journey 1. Nothing was written to the database directly. Disposable temples (two for isolation, one for governance) and their logins were removed (`discard-disposable.mjs --phase4`, then `verify-clean.mjs`): the golden temple still has one temple, one District Commissioner, one Executive Officer and five people. All data is synthetic; simulated payments are not live certification.

## 3. What was built in this phase

| Area | Change |
|---|---|
| Online donations | One tick per fund: administrator asks, EO approves, DC approves, off by default; EO can stop one fund at once, starting again goes through the DC. The public giving page is open when the temple's Online booking is on and shows only approved funds; it now also reads in Kannada (`?lang=kn`, draft translation marked as such). |
| Receipt check | Private reference on every receipt; public page and JSON check show temple, number, date and status (valid, voided, superseded, reversed, adjusted) and nothing else; rate limited. |
| Receipt numbers | One atomic series per temple and year, independent of e-ticket numbers. Numbers never wrap or repeat: a series that cannot go on is refused (`receipt_series_exhausted`) and the counter keeps its value. Gap and out-of-order alerts per series. |
| Reprints | Every print after the first is marked DUPLICATE and counted. |
| Hundi | A recount keeps the earlier count; per-box opening schedule (proposed by the administrator, approved by the EO); configurable banking deadline; custody and acknowledged handover; interrupted counts resume. |
| Returned money | One mechanism for a returned cheque, reversed UPI or transfer, or card chargeback, whole or part: request with reference and evidence, EO decides, linked adjustment, reversing entry, public status. |
| Reports | Fourteen reports (page, CSV, A4 print, PDF made from the print page with a Kannada font); returns count in the period they take effect, with the earlier receipt shown. |
| Alerts | Donations and hundi counts not banked for the configured deadline raise an alert. |

## 4. Final results

Clean replay on the final code (`red-team/phase4/replay.sh`, rebuilds the golden temple, replays Phases 1 to 3, then every Phase 4 journey, ends with the clean-state check):

| Journey | Scope | Checks passed |
|---|---|---|
| Phase 1 | Temple onboarding | 26, 38 |
| Phase 3 | E-ticketing | 43, 18, 23 |
| J01 | Activation: Administrator, EO, DC (also send back and decline) | 23 |
| J02 | Funds and categories, versioning, stop and restart | 19 |
| J03 | Counter donations, modes, Kannada, duplicates, receipts, reprint, verification | 31 |
| J04 and J05 | Online giving per fund, phone-sized page, failed payment and retry, duplicate callback, EO stop, DC resume | 34 |
| J06 | Hundi custody: register, seal check, count, witness with face check, reseal, bank | 25 |
| J07 | Hundi exceptions: wrong seal, witness dispute, recount | 20 |
| J08 | Deposits, cheque, settlement, differences, books balance | 16 |
| J09 | Corrections: void and reissue, superseded on public check | 13 |
| J10 | Images: valid, text as JPEG, script SVG, oversize, truncated, wrong role | 15 |
| J11 | Security: bad amounts, forged fields, wrong roles, tampered ids, rate limit, 20 concurrent receipts | 40 |
| J12 | Tie-out: donation page, register, Ministry page and books agree to the rupee | 19 |
| J13 | Isolation with a disposable second temple | 19 |
| J14 | Restart persistence (schedule, deadline, returns, reports, receipts, photo, counts, books) | 1 saved, 11 after restart |
| J15 | One person with seats at two temples (selector, per-temple funds, two tabs, stale tab, queues, DC scope, seat suspension, fails closed), opening schedule, banking deadline | 74 |
| J16 | Hundi custody: interrupted count, valuables, handover, two boxes | 35 |
| J17 | Returned money | 32 |
| J18 | The fourteen reports: periods, empty states, drill-down, CSV, print, PDF, Kannada, phone, roles | 49 |
| J19 | Financial governance and role continuity on a disposable temple (delegation within and above a limit, expiry, revoke, self-approval with several roles, staff suspension during live collection, EO replacement with returns, reconciliation and schedule decisions pending) | 43 |
| J20 | First-time-user walk of every fund role including the online donor, 60 pages, plain-language and dead-end rules | 9 |
| J21 | Outage and recovery: storage down and restored (no duplicate evidence), payment provider unavailable, late and repeated callbacks, network cut after submit, restart during an adjustment | 19 |
| J22 | Report accuracy: every report reconciled on its own, a later return counted in its own period, gross, returned and net apart, 14 PDFs rendered | 27 |

Receipt numbering evidence (`dev/mongo-funds-check.ts` against the Red Team MongoDB, log in `red-team/phase4/evidence/mongo-funds-check.log`): numbers beyond 10,000,000,000; independent series per temple; end of the safe integer range and of the 64-bit range refused without wrapping; a damaged (negative) counter refused; a duplicate number refused by the unique index and retried; independence from e-ticket counters; legitimate gaps (voided and reissued, reprint) distinguishable from unexplained gaps; reprints never add revenue. Result: 16 ok, 1 skipped (object storage not configured for that check, covered by J10 and J21).

Rendered report pages: `red-team/phase4/pdf/` (14 PDFs made in the browser from the print pages with a Kannada-capable font, one per report).

Server suite on the final commit: 1156 tests, 1156 pass, 0 fail (`MYPRAYER_MINISTRY_APPROVALS=cascade node --test --test-concurrency=2 test/*.test.ts`). Type check clean. CI on the final head: acceptance and browser jobs green on the final commit (the code is identical to 23140c9; only this line changed).

## 5. Defect register (all closed unless marked)

| ID | Found in | Defect | Status |
|---|---|---|---|
| FC-01 | J03 | A second print of a receipt was not marked as a copy | Fixed |
| FC-02 | J03 | Receipts showed an internal counter id | Fixed |
| FC-03 | J04 | Public giving page closed even with online booking on | Fixed (DD-40) |
| FC-04 | J04 | Red Team stack had no online giving link | Fixed (dev stack only) |
| FC-05 | J03 | Donation form hit a 404 on every load when UPI collect is not set up | Fixed |
| FC-06 | scope | No public receipt check, no number-series alerts | Built (DD-41, DD-42) |
| FC-07 | J07 | A recount replaced the first count | Fixed (DD-45) |
| FC-08 | J12 | Nothing flagged money left unbanked | Fixed (DD-44, DD-49) |
| FC-09 | J06 | Gate verifier got a bare "Not found" on hundi pages | Fixed: plain page with the next step |
| FC-10 | J06 | Count named "Accountant" next although none exists | Fixed: names the administrator who can bank or says to ask the EO |
| FC-11 | J06 | Face-check panel for the witness needed a reload | Fixed |
| FC-12 | J12 | EO home showed "Jurisdiction (?)" | Fixed |
| FC-13 | J12 | Register counted a voided receipt in transactions but not money | Fixed: labelled counts and totals (DD-47) |
| FC-14 | round 2 | A returned cheque, reversed payment or chargeback could not be recorded | Built (DD-50) |
| FC-15 | round 2 | A money request naming another temple was recorded at the working temple | Fixed: refused (DD-51) |
| FC-16 | round 2 | EO's own schedule change had no recorded confirmation | Fixed |
| FC-17 | round 2 | Opening schedule hidden in a collapsed section; custodian got 403 | Fixed |
| FC-18 | round 2 | No report set beyond the register | Built: fourteen reports |
| FC-19 | J22 | A return was counted against the period of the original receipt, so a closed period changed | Fixed: events model, a return counts on its effective day and shows the earlier receipt |
| FC-20 | J22 | Receipt business day ignored the test clock in the dev store | Fixed (dev stack only; now a switch only J22 uses) |
| FC-21 | J22 | Amounts wrapped over two lines in printed reports | Fixed: print rule keeps amounts on one line |
| FC-22 | J20 | Hundi valuables custody list showed a raw code ("cheque or_instrument") | Fixed |
| FC-23 | J20 | No Kannada version of the public giving page | Built (needs department language review) |
| FC-24 | J19 | "Authority limit exceeded" message talked about rent | Fixed: plain wording for any decision |
| FC-25 | numbering | A receipt series at its limit could wrap or fail with an unexplained error | Fixed: refused with a clear message, counter keeps its value |
| FC-26 | J15 | Test moved the clock 1.2 days, so after 19:00 IST it showed "2 days overdue" | Test fixed (whole day), not a product defect |
| REL-1 | suite | `gate-exceptions` eligibility test failed once under parallel load; not reproduced in several runs and runs of the file | Open reliability issue in e-ticketing code, test kept, not claimed fixed |

## 6. Capability assessment (final)

| Capability | Status |
|---|---|
| Activation (administrator, EO, DC) | Built and shown (J01) |
| Counter donations, all modes, Kannada | Built and shown (J03) |
| Funds and categories, versioned | Built (J02) |
| Online giving per fund, EO stop, DC resume | Built (J04, J05); simulated payments only |
| Public receipt check, numbering, alerts | Built (J03, J11, numbering evidence) |
| Hundi custody, witness, valuables, handover, schedule, banking deadline | Built (J06, J07, J15, J16) |
| Deposits, settlements, differences, returned money | Built (J08, J17) |
| Corrections | Built (J09) |
| Evidence images | Built (J10); outage handling shown (J21) |
| Reports (14), Kannada print and PDF | Built (J12, J18, J22) |
| Governance and role continuity | Shown (J19) |
| Several temples, one person | Shown (J15) |
| First-time use by every role | Walked (J20) |
| Tax eligibility certificates | Sample only, no claim |
| Bank feed, live payment gateway, CCTV, police | Not built: integration obligations below |

## 7. Traceability (scope to evidence)

| Scope area | Evidence |
|---|---|
| Activation and online switch chain | J01, J04, J05 |
| Funds, categories, versions | J02 |
| Counter donations, modes, Kannada, duplicates, receipts | J03, J11 |
| Receipt numbering and verification | J03, J11, mongo-funds-check |
| Hundi custody, exceptions, valuables, schedule | J06, J07, J15, J16 |
| Deposits, settlements, variance, returned money | J08, J17 |
| Corrections | J09, J17 |
| Images and storage outage | J10, J21 |
| Payment provider outage, repeated callbacks | J04, J11, J21 |
| Security and tampering | J11, J15 |
| Reports and period accuracy | J12, J18, J22 |
| Delegation, suspension, EO replacement | J19 |
| First-time user, all roles, online donor, Kannada | J20 |
| Isolation, several temples | J13, J15 |
| Restart and recovery | J14, J21 |

## 8. Decisions still waiting for the department

DD-40 to DD-51 in `red-team/DEPARTMENTAL-DECISIONS.md` are provisional synthetic policies, not real regulations. Most in need of a department answer: banking deadline default of 72 hours (DD-44, DD-49); opening schedule interval limits (DD-48); returned money rules and whether the donor must be told (DD-50, provisional); who may decide a reversal above the EO's limit; Kannada wording of the giving page and receipts (language review).

## 9. Integration obligations (not built, not claimed)

- Live payment gateway and UPI merchant certification: payments here are simulated.
- Bank statement feed: bank slips, settlements and returns are typed by the administrator.
- Automatic notice to the donor when a payment comes back.
- Server-side PDF writer for the new reports (PDFs here come from the browser print pages).
- No CCTV or police integration (not requested).

## 10. Open reliability issue

`gate-exceptions` eligibility test (e-ticketing, Phase 3 code) failed once in a parallel full run. It reads only the test clock; it was not reproduced in repeated runs, so no cause was found and no fix is claimed. The test stays in the suite.

## 11. Evidence

Reports: `red-team/phase4/journey*-report.json`. Screenshots: `red-team/phase4/shots/`. PDFs: `red-team/phase4/pdf/`. Replay: `red-team/phase4/replay.sh`. Decisions: `red-team/DEPARTMENTAL-DECISIONS.md`. Market research: `CAPABILITY-ASSESSMENT.md`.
