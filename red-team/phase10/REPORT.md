# Phase 10 report: Cleanliness and sanitation (module key `sanitation`)

Status: **interim**. Built, unit-tested and browser-tested on the golden temple built by the Phase 1-8 replay. Not yet rebased on Phase 9, no combined clean replay of Phases 1-10 yet (see "What remains").

## What was built (all on branch `red-team/phase10-cleanliness-and-sanitation`, one PR, no deploy)
- **Role split**: `cleaning-attendant` and `sanitation-supervisor` are their own roles; the accommodation housekeeper and supervisor lose sanitation powers. Sanitation administrator (module administrator) holds the supervisor powers plus configuration.
- **Public cleanliness reports** (anonymous, English and Kannada, phone page): one inspection per area however many devotees report, private reference and access code, limits (5 an hour per source, 30-minute duplicate window, 300-character note, 250 KB photo, 10 status checks an hour), no reporter identity stored in staff views.
- **Shifts and attendance**: plan, overlap and cross-temple conflict refusal, check-in window, absence with reason, replacement, handover of unfinished rounds at check-out, supervisor review.
- **Materials and PPE on the Phase 7 Stores ledger** (no second balance): request, reserve, issue to the named attendant, acknowledge, consume, waste, return, quality verification, close, reconciliation. The older sanitation-only consumables ledger refuses new stock once Stores is active; one-time migration of its balance.
- **Registers**: waste streams (collector and manifest for hazardous, biomedical and e-waste), drinking-water tests (a failed test restricts the water point; a different person releases it), pest control (reopen with history), manual-entry hazards (a septic tank, sewer, drain or confined space blocks every round at that area; only the Executive Officer closes it, naming a safe method).
- **Twelve reports** (page, CSV, A4 print in English and Kannada) and EO and DC dashboards that name the responsible role per line (DC sees counts only).
- Decisions DD-300..DD-323 in `red-team/DEPARTMENTAL-DECISIONS.md` (status Pending, as for every phase); legal sources in `LEGAL-SOURCES.md` (**located by search, not read in full**: Manual Scavengers Act 2013, SWM Rules 2016, Bio-Medical Waste Rules 2016, IS 10500, Occupational Safety Code 2020).

## Evidence
| Check | Result |
|---|---|
| Server suite (`MYPRAYER_MINISTRY_APPROVALS=cascade node --test test/*.test.ts`) | 1246 / 1246 |
| `tsc --noEmit` | clean |
| Browser journey 1 (three employees, activation EO then DC, role limits) | 15 / 15 |
| Browser journey 2 (areas, checklist, rounds, photos, inspection, fail path, reinspection) | 35 / 35 |
| Browser journey 3 (phone reports EN/KN, limits, shifts, DC counts only) | 29 / 29 |
| Browser journey 4 (Stores materials, PPE, registers, hazard) | 38 / 38 |
| Browser journey 5 (12 reports CSV reconciled to the store, 24 PDFs, dashboards, concurrency) | 59 / 59 |
| Browser journey 6 (own-round inspection, concurrent Stores requests, suspension, restart mid-completion) | 16 / 16 |

Screenshots in `shots/`, PDFs in `pdf/` (24: 12 reports, English and Kannada), journey reports in `evidence/`.

## Real defects the browser journeys found on the golden (all fixed in this branch)
1. The real Executive Officer holds neither `slot.configure` nor any way to close a hazard or release a restricted water point (the unit-test officer persona did). Added `sanitation.hazard.close` and `sanitation.water.release` to the EO, both non-delegable.
2. The language switch on the public phone page was a 20 px tap target; now 44 px.
3. The dashboard promised "who acts on each line" but named no role; EO and DC dashboards now name the role per line.
4. Inspecting the Kannada PDF showed the print pages were unstyled with a broken logo: the shared file route's CSP blocked the stylesheet, logo and print script. Fixed; journey 5 now asserts style and logo load for every print page.
5. The Kannada PDFs translated only titles and column names; measure labels, roles, leads, notes and empty messages are now translated too (anything without a reviewed translation stays English rather than being guessed; a Kannada reviewer should check the wording).
6. Journey-side: the Phase 10 journeys first assumed the EO could configure areas; the real design has the Sanitation administrator configure and the EO approve.

## Deviations and honesty notes
- **Ports**: this thread has its own container, so the stack uses the default Phase 0 ports (27117, 8223, 8231, 8232, 8333), not the proposed 27417/8523/8531/8532/8733. No shared script was edited.
- **Models**: Fable research, Sonnet build and browser tests (no Opus substitution needed; the original plan's Opus build was replaced by Sonnet as Shashi instructed for earlier phases).
- **Phase 8 journey 5** hung once during the golden replay after its ritual wait (a Phase 8 browser sign-in; no Phase 10 code was involved). I stopped that one process and the replay continued. It must pass in the combined clean replay.
- **Seeded stock**: journeys 4 and 6 seed ingredients and Stores lots by script (the receiving workflow was proved in Phase 7).
- **Debug stack patch**: while diagnosing defect 1, the golden EO's stored permissions were patched in Mongo for the debug stack only. The clean replay builds the EO from the new code, so no patch will be needed; the combined replay is the proof.
- The Phase 10 journeys were developed against the golden and re-run on it several times; the **combined clean replay of Phases 1-10 from nothing has not been run**.

## Covered by unit/integration tests, not by a browser journey (be explicit)
Contract crew engagement, invoice, finance approval and simulated payout (SN-13, `sanitation-crews.test.ts`); critical failure holds a room (`sanitation.test.ts`); sensors (optional, `sanitation-sensors.test.ts`); two-temple isolation, forged temple, stale tab, person at two temples (`sanitation-scope.test.ts`, `sanitation-shifts.test.ts`); escalation to supervisor then EO (`sanitation.test.ts`); EO replacement and delegation mid-round; payout outage and restart. ChatGPT may require browser journeys for some of these.

## What remains
1. Phase 9 (Jewellery and Heritage) merges first; then rebase (expected append-only conflicts in `DEPARTMENTAL-DECISIONS.md`, `http.ts`, `task-guidance.ts`, `journeys.js`, `workflows.js`, `hospitality-services.ts`, `hospitality-http.ts`).
2. Combined clean replay of Phases 1-10 (needs about 285 minutes inside one IST day, 06:30-23:00).
3. Final acceptance by ChatGPT, CI green, merge (no deploy).

## Update 2027-01-01: journeys 8 and 9, legal sources

- Journey 7: 17/18 earlier; the one failing check was a wrong area code in the script (fixed, to be re-run in the combined replay).
- Journey 8 (J19, two disposable temples, one shared employee): 19/19. It found a real defect: sanitation requests that named another temple (`institution` or `temple` field) were silently recorded at the session's temple. They are now refused with 409 `temple_mismatch`, as for Rituals (one regex in `http.ts`). Also proved: separate checklists and areas per temple, forged ids record nothing, a tab that showed Seven cannot act at Eight after the employee switched, an overlapping shift for the same employee at the other temple is refused without naming that temple.
- Journey 9 (J22, Cleaning Attendant on a 390 px phone): rounds seen and recorded through the phone form, failed item, corrective action completed on the phone, reinspection. Functional checks 21/23 on the first run; the two failures were folded "Need help?/More details" rows under 40 px. Fixed with a phone CSS rule (project rule is 40 px, Phase 8); verified on the round page, full journey re-run is part of the combined replay.
- `LEGAL-SOURCES.md` rewritten from primary sources: Manual Scavengers Act 2013 and Rules, SWM Rules 2026 (four streams), Bio-Medical Waste Rules 2016, IS 10500:2012, OSH Code 2020 (commenced 21 Nov 2025), Karnataka HRCE Act 1997. Unconfirmed items stay departmental decisions, not compliance claims.

### Update 2027-01-01 (later): journeys 10-14, defects, gaps

Browser journeys added since: journey 10 (J11 contractor crew to simulated payout, 31/31, Iso Seven), journey 11 (J01 send back, decline, approve, close and re-open with history, 22/22, Iso Eight), journey 12 (J08 EO replaced by the District Commissioner with decisions waiting, 14/14) and 12b (unrecorded round escalates, 3/3), journey 13 (J14 guest room made through the Phase 5 screens, held by a critical failure, same-day booking refused, then accepted after a verified fix and independent reinspection, 24/24), journey 14 (photo on a public report stays private, the Executive Officer cannot override the manual-cleaning refusal, 16/16). The two Cleanliness journeys 10 to 13 run on the disposable temples and never add people to the golden.

Defects found by these journeys and fixed in this branch:
- A vendor sponsor could nominate crew past its own contract end date or outside its duties (`outside_sponsor_contract`, with a unit test); works-contractor was missing from the sponsor's role list; the status text said "Waiting for the EO" while the temple sponsor still had to confirm (DD-324, DD-325).
- Sanitation requests naming another temple were recorded instead of refused (journey 8): now 409 `temple_mismatch`.
- Folded "Need help?" and "More details" rows were under the 40 px tap size on a phone (journey 9).
- The Kannada toggle script on the accommodation booking page threw a JavaScript error on `aria-label` (journey 13; a Phase 5 file, fixed by storing the English text in an attribute).

Capability gaps (not fixed by seeding; `red-team/CAPABILITY-GAPS.md`, CG-1a to CG-1c, one ESSENTIAL gap, remediation in the Tenders, Contracts and Works phase): no screen creates the first contract-backed vendor sponsor seat; none creates the temple-sponsor confirmer; a finance approver granted directly by the EO cannot receive a department order. Two seats were written through the seat builder and account store under ChatGPT's approval (2027-01-01). Contractor onboarding is NOT claimed as proven end to end.

Things stated plainly: cleaning versus an active ritual is not built (no link exists); a later reservation of a held room type is still taken, the hold bites at same-day sales and allocation (DD-326). Stack note: the Red Team stack must run without `MYPRAYER_MINISTRY_APPROVALS` (only the node test suite needs `cascade`).

### All 24 PDFs inspected by eye (2027-01-01)
All 12 reports in English and Kannada (attendance, contractors, dashboard, handover, hazard, materials, pest, PPE, public reports, rounds, waste, water) were rendered to images and looked at on contact sheets: logo, Karnataka header line, temple name and registry code, period and print time, footer and "page 1 of 1" are present on every one; Kannada titles, column heads and notes render with correct glyphs (no boxes); tables fit the A4 width; the empty contractor report says so. Observed limits, not defects of layout: in the Kannada versions the title and column heads are Kannada, but the row labels of the dashboard and free-text values stay English (DD-320 already says the Kannada wording is a draft until the department confirms it), and the page-number footer is English.

### Still open
The Phase 9 rebase, full suite and `tsc`, the combined clean replay of Phases 1-10 (about 475 minutes, after 06:30 IST), ChatGPT's acceptance and the single PR.
