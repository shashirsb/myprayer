# Phase 8 Calendar, Rituals and Seva: report to the Red Team Lead

Branch `red-team/phase8-calendar-and-rituals` from main `716311f`. One PR, no deploy, merge only on ChatGPT's acceptance. Model plan: Fable is preferred for research, Sonnet is approved for build and browser testing. **Research substitution recorded: Sonnet did the research too** (Shashi's standing rule is Sonnet for everything).

## What was built (against the 18 approved answers, DD-112 to DD-122)
- **Booking to one occurrence.** A ritual owns one booking slot (`Slot.occurrenceId`); counters and online sales share its places. Each booking has its own outcome (performed, performed on behalf, absent, not performed); completing a ritual marks no booking.
- **Stages.** Preparation needed, ready, in progress, exception. A ritual in preparation or an exception cannot be performed; "in progress" is refused before the start time.
- **Materials** now move through the Phase 7 stock ledger when Stores is active (defect found and fixed: ritual issues were missing from the ledger movement history).
- **Seva prasada** is a structured entitlement per booking: granted, released only after performance (or by the EO with a reason), collected once, never income.
- **Priest leave and substitution.** Leave blocks the priest's days (31 days at most); replacing a priest on a ritual with confirmed bookings needs the EO; the earlier priest stays in the history.
- **Complimentary and sponsored places.** EO only (an EO's own request is approved and marked); they leave the sale capacity; never income; sponsored places link one Fund Collection receipt; beneficiary names are private.
- **Advance-booking cutoff** per ritual (online stops N minutes before; counters continue). **Online deity home booking** needs administrator, EO and DC and can be suspended by the EO at once.
- **Series approval.** A recurring or festival series takes bookings only after the EO approves it.
- **Disruption settlement.** Each booking of a ritual in an exception is settled one by one: full refund through the independent refund approval, or a day the devotee agreed to (how and what was agreed are kept).
- **Ritual day page and drawer** (`/temple/ritual-day`): the priest sees only their own rituals; EO decisions are in one list.
- **22 reports** (`/temple/ritual-reports`) with period filter, CSV, Kannada, A4 print with logo, header, footer and page numbers; EO and DC dashboards. Sankalpa details exist only in the sankalpa report (EO) and the priest's own list; every other report, the Ministry summary and the financial reports are built from data that never contains them (unit test over all 22 kinds).

## Evidence
- Unit and API tests: full suite 1234 tests, 1233 passed on first run; the one failure (a staff-form coverage test that could not see three dynamically named decision forms) was fixed and re-run green. `tsc` clean.
- Browser journeys (`server/dev/red-team/phase8/`): journey 1 people and activation 12/12; journey 2 a day of rituals 33/34 (the miss was a wrong check in the journey, corrected); journey 3 reports 14/15 (a wrong page for the DC dashboard, corrected). The final uninterrupted replay of Phases 1 to 8 (all journeys passed, exit 0) is recorded in `REGRESSION.md` with the earlier attempts and why they were stopped.
- 44 PDFs (22 reports, English and Kannada) in `pdf/`, inspected as images: logo, header, footer, page number, colours black/white/red.
- Second official-source research round: `MARKET-RESEARCH.md`.

## Defects found and fixed
See `DEFECT-REGISTER.md`.

## Added in the final rounds (ChatGPT's list)
- **Public deity home booking page** (EN/KN, phone, tariff and payment at the temple, cutoff, suspension, isolation, no needless identity). **Limitation: payment for a deity visit is taken at the temple; there is no online capture for it.**
- **Complimentary value is derived from the approved tariff** at authorisation (no typed value); the tariff version is kept; concessions are reported apart from revenue. An EO's own request is approved by the governed sole-officer policy, marked as the EO's own (DD-123).
- **Ritual materials page** for the priest, Storekeeper and Chief Priest on the Phase 7 ledger; the kitchen issue path refuses ritual requests so stock cannot move twice.
- **Browser journeys 4 to 13** on the golden temple: 4 deity booking, 5 priest substitution, 6 sponsored seva with a Fund Collection donation, 7 materials, 8 seva-linked prasada, 9 online booking on a phone with payment failure, concurrency and refund, 10 recurrence boundaries, 11 suspension and role-bound decisions, 12 first look per role (phone tap targets), 13 hard server kill during fulfilment and payment.
- **Replay harness**: a planned-service-window guard (refuses to start outside 06:30 to 23:00 IST and needs 185 minutes), no automatic retry, and per-journey logs kept in `evidence/logs/`.

## Deviations and objects left on the golden (disclosed)
- The substitution journey (5) runs on the golden, which already has two qualified priests, not on a disposable temple. Replacement of an EO for ritual decisions is not repeated on a disposable temple: Phase 7 journey 20 and the `eo-replacement` test cover the mechanism, ritual decisions are role-bound, and journey 11 covers suspension and role-bound decisions.
- Test objects left on the golden: deities from journey 4, a synthetic seva-linked prasada item and serving time from journey 8, and online booking enabled for Abhisheka (journey 9). They are synthetic and named as such.
- The Storekeeper's menu has no Calendar & Rituals entry; the ritual materials page is reached from the Stores ledger card and the ritual day page.

## Honest gaps
- **No temple-wide default cutoff**; each ritual sets its own (DD-118).
- Official sources: Kukke, Udupi, Dharmasthala, Guruvayur and the Karnataka portal gave no readable rules; every rule is a configurable temple policy marked provisional.
- **Harness limitation:** Phase 6 journey 15 checks a prasada service window and fails when the container clock is past the kitchen's service hours (it was IST midnight). Later Phase 7 journeys that depend on it then fail too. The final replay must start in IST daytime.
