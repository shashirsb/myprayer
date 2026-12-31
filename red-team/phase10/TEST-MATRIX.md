# Phase 10 test matrix (plan; nothing run yet)
Browser journeys: headless Chrome via puppeteer on the Phase 10 isolated stack, real MongoDB, signed in as real golden people. Dynamic IST dates, guarded test clock, no automatic retry of business assertions. Evidence: red-team/phase10/evidence, shots, pdf.
People: golden (11 accounts from Phase 8) plus two new employees added through the governed workflow: **Sanitation Supervisor** (Mahesh Naik, `syn-san-supervisor`) and **Cleaning Attendant** (Savitha Devi, `syn-san-attendant`).

| Journey | Proves |
|---|---|
| J01 | Activation: administrator request, EO review, DC approve; reject, return, resubmit, duplicate request |
| J02 | Add the two employees through the governed workflow (photo, forced password change); role separation from accommodation housekeeping |
| J03 | Areas: all 9 categories, EN/KN, location references, room link, duplicate code, version history |
| J04 | Checklists: propose, EO approves, versions, photo items, self-approval refused |
| J05 | Schedules: once/daily/weekly, IST month and year end, duplicate prevention, closure days |
| J06 | A day of rounds: assign, attendant works, photos, submit, late flag, inspection pass |
| J07 | Fail path: failure with evidence, corrective action, severity deadlines, reinspection, reopen, repair via Assets work order |
| J08 | Escalation: overdue to supervisor then EO; supervisor suspended; EO replaced mid-round |
| J09 | Devotee complaint: public page on a phone (EN/KN), rate limit, spam, reference, inspection request, Ministry sees counts only |
| J10 | Attendance: open shift, check-in/out, absence, replacement, handover note, a person at two temples |
| J11 | Contract crew: engagement, round assignment, invoice, finance approval, simulated payout, duplicate invoice, failed payout |
| J12 | Consumables through Phase 7 Stores: reserve, issue, acknowledge, consume, return, low stock, PPE to a named worker |
| J13 | Waste streams: daily record, collector acknowledgement, correction keeps history |
| J14 | Critical failure holds a room; release; accommodation authority intact |
| J15 | Sensors (optional): breach, stale, replay, device key revoke |
| J16 | Reports: all listed reports EN/KN, PDF visually inspected, CSV, access rules |
| J17 | EO and DC dashboards with responsible role named |
| J18 | Concurrency: double submit, two inspectors, two assignees, duplicate payout, concurrent complaint |
| J19 | Two disposable temples: forged temple id, stale tab, scoped reports, person at two temples |
| J20 | Authority: no self-approval, sanitation worker has no heritage or accommodation authority, non-delegable high-risk actions |
| J21 | Outage and restart mid-submit and mid-payout; repeats move nothing twice |
| J22 | First-time walkthrough per role on a phone (390 px tap targets) |
| J23 | Regression of Phases 1 to 9 on the stack (after Phase 9 merges: combined clean replay Phases 1-10) |
| J24 | One uninterrupted replay on a clean stack |

Reports planned (names to agree): daily round status, missed and late rounds, first-time pass rate by area/location, failures by severity, open and overdue corrective actions, repeat failures, rooms held, devotee complaints and response time, attendance and absence, contractor engagement and invoices, invoice vs rounds reconciliation, consumables and PPE, waste by stream, EO exception list, Ministry summary.
