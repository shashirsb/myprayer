# Phase 10: where each J01-J24 requirement is proved

B = browser journey (server/dev/red-team/phase10/journeyN.mjs, journeys 1-7, 9 and 14 on the golden temple, journeys 8, 10-13 on the disposable temples); U = unit/integration test only; P = pending.

| ID | Requirement | Proof |
|---|---|---|
| J01 | Activation: administrator, EO, DC | B1 (journey 1). Send back by the EO with a reason, decline by the DC with a reason, approve, close and re-open, with the history: B (journey 11, disposable Iso Eight, 22 checks) |
| J02 | Employees, photo, forced password change, role separation | B1 (journey 1), B4 |
| J03 | Areas, categories, duplicate code | B2 (6 of 9 categories, duplicate code). All 9 categories, KN names, room link, version history: U |
| J04 | Checklists: propose, EO approves, self-approval refused | B2. Versions, photo and critical items: U |
| J05 | Schedules | B2 (once, duplicate slot). Daily, weekly, month and year end, closure days: U |
| J06 | A day of rounds | B2 |
| J07 | Fail path, corrective action, reinspection | B2. Reopen and repair through an Assets work order: U |
| J08 | Escalation, supervisor suspended, EO replaced mid-round | B4 (attendant suspended, journey 6). EO replaced by the DC with a checklist and an engagement waiting, new Officer decides both, earlier Officer refused at once and history keeps the actor: B (journey 12, disposable Iso Seven, 14 checks). An unrecorded round escalates to the supervisors by itself and the new Officer sees it: B (journey 12b / journey 12 E checks, 3). Level 2 (to the EO after 240 min) is U |
| J09 | Devotee complaint on a phone, EN/KN, limits, counts only for Ministry | B3 |
| J10 | Attendance, absence, replacement, handover | B3. Person at two temples: U |
| J11 | Contract crew, invoice, payout | B (journey 10, disposable Iso Seven, 31 checks): sponsor proposes crew, confirmer confirms, EO approves, engagement, round, independent inspection, invoice (wrong total, duplicate and unverified refused), approval (accountant and an order-less finance approver cannot; EO does), release to the simulated provider, no double pay. Two seats are seeded by an approved exception and three onboarding gaps are in `red-team/CAPABILITY-GAPS.md` (CG-1) |
| J12 | Consumables and PPE through Stores | B4, B6 (concurrent requests) |
| J13 | Waste streams | B4 |
| J14 | Critical failure holds a room | B (journey 13, disposable Iso Seven, 24 checks): guest house, kind of room, room number and price made on the Phase 5 screens; a same-day booking is refused while held and accepted after the verified corrective action and independent reinspection. Journey 7 proves the hold on the golden. A later reservation of the room type is still taken (DD-326) |
| J15 | Sensors (optional) | U |
| J16 | Reports EN/KN, PDF inspected, CSV | B5 (12 reports, 24 PDFs, style/logo asserted, two PDFs inspected by eye) |
| J17 | EO and DC dashboards, responsible role named | B3, B5 |
| J18 | Concurrency | B5 (3 submits, 2 inspectors), B6 (last masks) |
| J19 | Two disposable temples, forged id, stale tab | B (journey 8, 19 checks) plus U (`sanitation-scope.test.ts`) |
| J20 | Authority, no self-approval, high-risk non-delegable | B2, B4, B5, B6 (own-round inspection refused) |
| J21 | Outage and restart | B6 (restart between photos and recording). Mid-payout: U |
| J22 | First-time walkthrough on a phone | B3 (public page, tap targets). Staff phone at 390 px: B (journey 9; 40 px tap rule) |
| J23 | Regression of Phases 1-9 | P: combined clean replay after Phase 9 merges |
| J24 | One uninterrupted replay | P: same |

## Extra scenarios from ChatGPT's interim review

| Scenario | Proof |
|---|---|
| Simultaneous shifts at two temples | B (journey 8): overlapping shift for the same employee refused without naming the other temple |
| Drinking-water failure stays restricted until an authorised person releases it | B (journey 4, C5-C7): the tester cannot release their own restriction; a different authorised person does |
| Manual cleaning refused even when the Executive Officer tries | B (journey 4 C13-C17 for the Supervisor; journey 14 B1-B4 for the EO with an "override" and a reason: refused, nothing scheduled; only the EO closes the hazard with a safe method) |
| Repeated pest problem with history preserved | B (journey 4, C9-C12): reopened with the count and all history entries kept. Repeat failures of inspected rounds escalate to supervisors and officers: U (`sanitation-insights.test.ts`) |
| Public complaint with a photo: private storage, authorised access | B (journey 14 A1-A10): photo stored with the report only, never echoed, not on the public page or status check, counts only for staff, Attendant and signed-out callers refused, wrong type and oversize refused |
| Object storage unavailable: recovery without duplicates | B (journey 6): stack restarted between a photo and the recording. A separate stop of the object store is not run (it is shared by the later journeys) |
| Cleaning versus an active ritual | **Not built and not claimed.** Sanitation has no link to ritual occurrences; the Phase 8 ritual module does not read cleaning state. Left as a departmental decision to confirm |
| Stores disabled versus enabled | B (journey 4, 6): with Stores active the older consumables ledger refuses new stock and issues; U (`sanitation-materials.test.ts`) for the migration |
| A heritage item in a cleaning area (no implicit authority) | B (journey 7, B1-B2): the Cleaning Attendant is refused the heritage overview and accommodation; areas hold no heritage links, so a cleaner gains no authority over jewellery. Together with Phase 9 in the combined replay |
| An unknown inspection result is never treated as passed | U (`sanitation-insights.test.ts`): only inspected rounds count as passes; overdue unrecorded rounds count as missed. B (journey 12 E): an unrecorded round escalates instead of passing |
