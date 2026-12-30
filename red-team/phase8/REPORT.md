# Phase 8 Calendar, Rituals and Seva: report to the Red Team Lead (current version)

Branch `red-team/phase8-calendar-and-rituals` from main `716311f`; one PR (#105), no deploy. Model plan: Fable is preferred for research, Sonnet is approved for build and browser testing. **Research substitution recorded: Sonnet did the research too** (Shashi's standing rule is Sonnet for everything). Earlier failures and attempts are kept apart in `HISTORICAL-FAILURES.md`; limits of the test method are in `RELIABILITY-REGISTER.md`.

## What was built (against the approved answers, DD-112 to DD-129)
- **Booking to one occurrence.** A ritual owns one booking slot (`Slot.occurrenceId`); counters and online sales share its places. Each booking has its own outcome (performed, on behalf, absent, not performed).
- **Stages.** Preparation needed, ready, in progress, exception. A ritual in preparation or an exception cannot be performed; "in progress" is refused before the start time.
- **Materials** move through the Phase 7 stock ledger when Stores is active; the kitchen's general issue refuses a ritual's request (DD-126).
- **Seva prasada** is a structured entitlement per booking: granted, released only after performance (or by the EO with a reason), collected once, never income; an absent devotee or a cancelled ritual cancels the pending packets at once.
- **Priest leave and substitution.** Leave blocks the priest's days; replacing a priest on a ritual with confirmed bookings needs the EO; the earlier priest stays in the history; a suspended employee is never offered as a priest (DD-125). A priest cannot be used at two temples at the same hour, and the refusal does not name the other temple.
- **Complimentary and sponsored places.** EO only; value derived from the approved tariff (DD-123); never income; sponsored places link one Fund Collection receipt; beneficiary names are private.
- **Advance-booking cutoff** per ritual; **online deity home booking** (administrator, EO, DC; the EO can suspend at once); **series approval** before a recurring series takes bookings; **disruption settlement** one booking at a time (full refund through the independent refund approval, or an agreed day).
- **Deity Home Booking payment status (DD-124, DD-127).** A held, unpaid visit is shown as a reservation with its outstanding amount ("Payment due at the temple") on the staff page, on the devotee's status and receipt, never as paid or settled. Counter payment links the receipt (number, time, who received it). Cancelled before payment: no refund exists and the page says so. A paid visit cancelled by the temple goes to the existing refund approval (never decided by the person who cancelled).
- **Ritual day page and drawer; 22 reports** with period, CSV, Kannada, A4 print, EO and DC dashboards. Sankalpa details exist only in the sankalpa report and the priest's list.
- **Multi-temple safety.** A ritual or deity request that names another temple than the one the person works in is refused outright (DD-128).
- **Public deity home booking page** (EN/KN, phone, payment at the temple, cutoff, suspension, isolation, no needless identity).

## Evidence (current)
- Full server suite and `tsc`: see `REGRESSION.md` (final commit).
- Browser journeys on the golden temple (`server/dev/red-team/phase8/`): journeys 1 to 13 and 16, all passed in the final clean replay (journeys 1 to 13) and rerun after the last code changes where they were affected (3, 4, 11, 16).
- **Two disposable temples (journeys 14 and 15, set-up script `setup14.mjs`):** journey 14 (multi-temple Rituals, 36/36) and journey 15 (Executive Officer replaced while ritual decisions wait, 16/16). Details in `TRACEABILITY.md`.
- **Every one of the 22 reports reconciled on its own against the stored records** (journey 16, 23/23; table in `TRACEABILITY.md`, raw result `evidence/journey16-reconciliation.json`). 44 PDFs (22 reports, English and Kannada) in `pdf/`.
- Research: `MARKET-RESEARCH.md`; decisions: `CHATGPT-DECISIONS.md`, `red-team/DEPARTMENTAL-DECISIONS.md` (DD-112 to DD-129).

## Defects found and fixed
`DEFECT-REGISTER.md` (P8-D01 to P8-D22). The last four came from ChatGPT's final list: a request naming another temple was not refused on ritual and deity routes (D19), the materials reconciliation report missed Stores-ledger issues (D20), a booking with an asked refund was still counted as paid (D21), and the deity visit payment status (D22).

## Deviations and objects left on the golden (disclosed)
- Journey 5 (priest substitution) runs on the golden, which already has two qualified priests; journey 15 repeats the substitution decision across an Executive Officer replacement on a disposable temple.
- Disposable temples have Fund Collection, Stores and Food closed, so journeys 14 and 15 prove material and prasada isolation by refusal and do not exercise the sponsored-seva decision, the material variance review or the exceptional prasada release during a replacement (reliability register R6). The same role check decides them and they are covered on the golden (journeys 6, 7, 8).
- Test objects left on the golden (synthetic, named as such): deities from journey 4, a seva-linked prasada item and serving time from journey 8, online booking enabled for Abhisheka (journey 9), one qualification (journey 16). The disposable temples and their people are removed by `discard-disposable.mjs --phase4` (the replay runs it before and after).

## Remaining obligations and honest gaps
- **Online payment capture for Deity Home Booking is a remaining integration obligation** (R7): the visit is held and paid at the temple. Existing online seva payments work and are tested (journey 9).
- No temple-wide default cutoff; each ritual sets its own (DD-118).
- Official sources: Kukke, Udupi, Dharmasthala, Guruvayur and the Karnataka portal gave no readable rules; every rule is a configurable temple policy marked provisional.
- **Time-dependent replay (R1):** the full replay needs about 225 minutes inside the IST daytime window; a future controlled test schedule or isolated test clock is recorded, no production time bypass exists.
- The Storekeeper's menu has no Calendar & Rituals entry; the ritual materials page is reached from the Stores ledger card and the ritual day page.
