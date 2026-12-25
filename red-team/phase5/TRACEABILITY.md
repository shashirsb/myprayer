# Phase 5 Accommodation: traceability matrix

ChatGPT's scope lists 23 journeys under 25 numbered sections. This matrix maps every section to the evidence. "J" is a browser journey in `server/dev/red-team/phase5/`, "U" a unit test in `server/test/`, "S" the stack script `exhaustion.mjs`. Results are in `TEST-MATRIX.md`.

| Scope section | What was asked | Evidence |
|---|---|---|
| 1-3 Setup, models, golden environment | Five people, activation through the real workflow, no database seeding | J1 activation; J3 jobs given through Users & Roles; replay.sh |
| 4 Market research and capability assessment | Sent to ChatGPT before building | MARKET-RESEARCH.md, CAPABILITY-ASSESSMENT.md |
| 5 No hotel complexity | No dynamic pricing, loyalty, channel manager, overbooking | Not built; stated in CAPABILITY-ASSESSMENT.md |
| 6 Activation | Administrator asks, EO sends, DC approves or declines with a reason | J1 |
| 7 Properties, kinds, rooms, dormitory | Two guest houses, AC and accessible, dormitory by capacity, duplicate names refused | J2, U stay-governance, J12 (day models), J14 (last bed) |
| 8 Tariff governance | Versioned prices, EO final, a booking keeps its price | J3, J4, U |
| 9 Lifecycle and date rules | IST, whole-stay availability, extension, reassignment, early check-out, rolling 24 hours | J4, J5, J12 |
| 10 Concurrency | Last room, online against counter, holds, repeated confirmation, extension against a new booking, check-out then check-in before cleaning, dormitory partial check-out | J8 (races), J14 (simultaneous races), U stay-concurrency, J15 (repeated confirmation) |
| 11 Online booking | Module, temple switch and per-kind tick; phone, English and Kannada | J3, J6, J22 (limits) |
| 12 Guest registration and privacy | No mandatory identity, masked, never public or in logs | J4 (E5, E6), J8, J16, J18, J20 (picture outage) |
| 13 Reception check-in | Needs ID saved and a ready room | J4 |
| 14 Check-out to housekeeping | Room not on sale until cleaned, checked and put back; cleaner cannot check own work | J5; J20 (restart during check-out and cleaning) |
| 15 Maintenance and closures | Repairs, rooms out of service, emergency closure with every affected booking, alternatives, notice, unresolved list | J5, J13, U stay-closure |
| 16 Cancel, reschedule, no-show | Configurable versioned rules, refund preview, no-show with a controlled clock, temple-side cancellation | J7, J21, J20 (restart during cancellation) |
| 17 Financial | Receipt series of at least 10 billion without wrap on real MongoDB, reprints add no money, payment failure, retry, late and repeated confirmations, refund settlement, deposits apart from income, reconciliation against the books | J15, S exhaustion (7/7), U stay-receipts, J16 (deposits) |
| 18 Reports | 16 reports with logo, header, footer, page numbers, Kannada, CSV, PDF, long names, empty states, date and guest-house filters, reconciliation | J7, J19 (49/49), U stay-report-filter |
| 19 EO and DC dashboards | Each exception names the responsible job and next action | J11, J18 |
| 20 UX, colours, first-time user | Black, white, red, yellow; walkthrough per role; housekeeper sees own tasks first | J18 (14/14) |
| 21 Security | Authenticated two-temple isolation with one person holding seats at both, stale tabs, DC jurisdiction, delegation, suspension, replacement | J10, J16, J17 |
| 22 Journeys J01-J23 | All covered as above plus outages | J12-J22 |
| 24 Regression Phases 1-4 | Replay of Phases 1-4 including Fund Collection (Phase 4 journeys 1 and 2) | replay.sh, REGRESSION.md |
| 25 Acceptance checklist | See REPORT.md | REPORT.md |

## ChatGPT round-1 mandatory items

| Item | Evidence |
|---|---|
| Emergency closure workflow | J13 (17/17), U stay-closure |
| Real rolling 24-hour day | J12 (15/15), U stay-operations, stay-concurrency |
| EO and DC dashboards | J11, J18 |
| Kannada on staff screens and report PDFs, all reports, filters | J18, J19 |
| Two-temple isolation with one person at both | J16 |
| No-show with a controlled clock | J21 |
| Deposits on a disposable temple | J16 |
| Receipt series, exhaustion, duplicates, verification, reprints | J15, S, U |
| True simultaneous races | J14 |
| Delegation, suspension, EO replacement | J17 |
| Guest privacy | J4, J16, J18, J19 (CSV masked) |
| Reports reconcile with each other and the books | J19 (C1-C5), J15 |
| First-time-user walkthrough per role | J18 |
| Housekeeper tasks discoverable with a gate role | J18 |
| Targeted outages | J20 (storage down during ID upload, dropped network after submit, restart during check-out, cleaning, cancellation, payment confirmation after restart); J9; J15 (provider outcomes) |
| Partial dormitory check-out, closure reassignment, reschedule and refusal | J23 (16/16), U stay-concurrency |
| Approved no-show and arrival-day defaults restored | J21 (8/8) |
| Public limits against front desk limits, configurable and governed | J22, U stay-governance, DD-57 |
| Phase 4 Fund Collection restored and tested; Phase 2 password-change 400 explained | replay.sh runs Phase 4 journeys 1 and 2; REGRESSION.md |
