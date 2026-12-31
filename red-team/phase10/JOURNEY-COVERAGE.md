# Phase 10: where each J01-J24 requirement is proved

B = browser journey (server/dev/red-team/phase10/journeyN.mjs, 6 files, run on the golden temple); U = unit/integration test only; P = pending.

| ID | Requirement | Proof |
|---|---|---|
| J01 | Activation: administrator, EO, DC | B1 (journey 1). Reject, return, resubmit, duplicate request: U (module enablement test); **P: browser** |
| J02 | Employees, photo, forced password change, role separation | B1 (journey 1), B4 |
| J03 | Areas, categories, duplicate code | B2 (6 of 9 categories, duplicate code). All 9 categories, KN names, room link, version history: U |
| J04 | Checklists: propose, EO approves, self-approval refused | B2. Versions, photo and critical items: U |
| J05 | Schedules | B2 (once, duplicate slot). Daily, weekly, month and year end, closure days: U |
| J06 | A day of rounds | B2 |
| J07 | Fail path, corrective action, reinspection | B2. Reopen and repair through an Assets work order: U |
| J08 | Escalation, supervisor suspended, EO replaced mid-round | B4 (attendant suspended, journey 6). Escalation levels, EO replacement: U; **P: browser** |
| J09 | Devotee complaint on a phone, EN/KN, limits, counts only for Ministry | B3 |
| J10 | Attendance, absence, replacement, handover | B3. Person at two temples: U |
| J11 | Contract crew, invoice, payout | U (`sanitation-crews.test.ts`); **P: browser** |
| J12 | Consumables and PPE through Stores | B4, B6 (concurrent requests) |
| J13 | Waste streams | B4 |
| J14 | Critical failure holds a room | U; **P: browser** |
| J15 | Sensors (optional) | U |
| J16 | Reports EN/KN, PDF inspected, CSV | B5 (12 reports, 24 PDFs, style/logo asserted, two PDFs inspected by eye) |
| J17 | EO and DC dashboards, responsible role named | B3, B5 |
| J18 | Concurrency | B5 (3 submits, 2 inspectors), B6 (last masks) |
| J19 | Two disposable temples, forged id, stale tab | U (`sanitation-scope.test.ts`); **P: browser** |
| J20 | Authority, no self-approval, high-risk non-delegable | B2, B4, B5, B6 (own-round inspection refused) |
| J21 | Outage and restart | B6 (restart between photos and recording). Mid-payout: U |
| J22 | First-time walkthrough on a phone | B3 (public page, tap targets). Staff phone walkthrough: **P** |
| J23 | Regression of Phases 1-9 | P: combined clean replay after Phase 9 merges |
| J24 | One uninterrupted replay | P: same |
