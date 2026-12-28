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
- Browser journeys (`server/dev/red-team/phase8/`): journey 1 people and activation 12/12; journey 2 a day of rituals 33/34 (the miss was a wrong check in the journey, corrected); journey 3 reports 14/15 (a wrong page for the DC dashboard, corrected). The final uninterrupted replay is recorded in `REGRESSION.md`.
- 44 PDFs (22 reports, English and Kannada) in `pdf/`, inspected as images: logo, header, footer, page number, colours black/white/red.
- Second official-source research round: `MARKET-RESEARCH.md`.

## Defects found and fixed
See `DEFECT-REGISTER.md`.

## Honest gaps
- **No public deity booking page.** Online eligibility exists and is governed; booking is at the desk until the department wants the page (DD-119).
- **Ticket value of free places is typed by the proposer**, not read from the tariff, for reporting only.
- **No temple-wide default cutoff**; each ritual sets its own (DD-118).
- Priest **substitution and the leave-affected view are covered by unit tests and the page, not by a browser journey** (the golden has one priest, the Archaka; a second would change the approved people count).
- Seva-linked prasada is covered by unit tests; no browser journey of it (it needs a Phase 6 seva-linked offering).
- Official sources: Kukke, Udupi, Dharmasthala, Guruvayur and the Karnataka portal gave no readable rules; every rule is a configurable temple policy marked provisional.
- **Harness limitation:** Phase 6 journey 15 checks a prasada service window and fails when the container clock is past the kitchen's service hours (it was IST midnight). Later Phase 7 journeys that depend on it then fail too. The final replay must start in IST daytime.
