# Phase 5 Accommodation: capability assessment, suspected gaps and browser plan (first deliverable)

Model log: market research by a Fable subagent (preferred model, used); code survey, assessment and all build/test by Sonnet 5.5. Nothing has been run yet: every "today" cell below is from reading code (server/src/accommodation*.ts, stay-operations.ts, hospitality-*.ts, devotee-http.ts, guest-id.ts) and is a hypothesis until a browser journey proves it. Research: MARKET-RESEARCH.md (official sources marked CONFIRMED; Dharmasthala and Guruvayur are secondary only).

Class: E essential, R recommended, O optional, D departmental decision, N not applicable.

| # | Capability | Market practice (research) | My Temple today (code) | Gap hypothesis | Class |
|---|---|---|---|---|---|
| 1 | Properties, categories, rooms | Property, then bed count, AC/Non-AC, tariff band | Rooms and room types ("charge" per room or bed), bulk room add, retire, block | Multiple guest houses per temple, dormitory per-bed sale and room retirement keeping history need proof | E |
| 2 | Activation | Not documented | Module activation exists; Phase 3 chain admin, EO, DC | Confirm accommodation follows admin, EO, DC with rejection and resubmission | E |
| 3 | Tariffs | Approver unknown; tariffs versioned | tariff.propose / tariff.approve, effective date, nightly rates kept on booking | Prove history, pending and rejected versions, confirmed booking keeps price | E |
| 4 | Counter booking | Allotment from live availability | Booking with limits (7 nights, 90 days, 4 rooms), idempotent, inventory counters per night | Prove whole-stay availability, concurrency (last room), adjacent dates | E |
| 5 | Online booking | Quotas per channel; own gateway | Public stays page exists but FAILS CLOSED (devotee-http.ts onlineItemAreas: only tickets and giving are armed) | Needs per-category "enable for online booking" tick (admin proposes, EO approves, DC approves, default off, EO may suspend) and the shared Online Booking switch. Mobile English and Kannada journey | E |
| 6 | Guest registration and ID | Photo ID, last 4 digits only, companions listed | guest-id.ts: name + phone always, ID optional, masked, reveal needs permission and is logged, synthetic fixture only | Companion details, optional attachment storage in local S3, retention (HX-3 pending), cross-temple and log leakage | E |
| 7 | Check-in / check-out | Clock either 24 h from arrival or fixed times; key return | Check-in needs room ready; check-out sends room to housekeeping | Configurable day model per property, late arrival grace, overstay, no double check-in | E/R |
| 8 | Extension, reassignment, early departure | Extension at counter only if free | Early departure releases nights; extension and reassignment not seen in survey | Likely missing: extension that cannot displace a later booking, room reassignment | E |
| 9 | Housekeeping readiness | Not documented in sources | Tasks after checkout, inspection, release, front desk dispatch | Prove task assignment, duplicate completion, reassignment, restart; decide whether a dedicated housekeeping worker is needed | E |
| 10 | Maintenance closures | Closure with reason and expected return | Room blocks need independent room.block.approve | Existing-reservation conflict when a closure lands on booked nights, alternative room allocation | E |
| 11 | Cancellation, no-show | Published practice varies; many publish none; ladders exist elsewhere | HX-2: full refund before arrival date, none on or after; early departure no refund | Policy must be configurable and decided (D); no staff silent delete; partial stay; temple-side cancellation and emergency closure refunds | D |
| 12 | Payments, deposits | Deposit separate from rent; refunded in separate line | Cash/UPI/card, provider orders, deposits collect/checkout/decide-deduction exist | Failed, duplicate, late payment cannot oversell; refund periods; deposit not earned income | E |
| 13 | Receipts | Receipt per payment | Slips with reprint approval; numbering not seen as independent 10-billion series | Independent series, no reuse, gap detection, public verification, reprints create no revenue | E |
| 14 | Concessions, complimentary | Recorded with approver and reason | Not seen | Complimentary stay with approver, limit and separate reporting | D |
| 15 | Reports | Occupancy, collections, register | Reports pages and accounts include accommodation | Audit the 16 reports in the scope, missing ones likely: arrivals, departures, outstanding, deposits, exceptions, Ministry summary; PDF Kannada, CSV, drill-down | E |
| 16 | EO and DC dashboards | n/a | Front desk board, Ministry oversight page | Accommodation overview for EO and jurisdiction summary for DC | R |
| 17 | Quotas and holds | Online / counter / held pools | Not seen | Optional per-category online allocation; do not build unless the scope asks | O |
| 18 | Dynamic pricing, loyalty, channel managers | Not practised | Not built | Do not build | N |

## Suspected gaps to prove first (priority)
1. Online stays fail closed: no per-category online tick (item 5).
2. Extension and room reassignment absent or unsafe (item 8).
3. Cancellation / no-show / temple-side cancellation need configurable approved policy versions (item 11).
4. Receipt numbering, verification and reconciliation for accommodation (items 12, 13).
5. Complimentary / concession control, arrivals, departures, outstanding, deposits and exception reports, EO and DC dashboards (items 14-16).
6. Authenticated multi-temple isolation, delegation, outage and restart journeys for stays (never run for accommodation).

## Browser test plan
Golden temple stays at 5 people. Lakshmi = reception (cashier seat), Arjun = accommodation administrator, Ravi = housekeeping and room operations unless proven impossible (reception cannot clean while at the desk, so a sixth person, one housekeeping worker, is requested only if J12 shows a conflict). J01 activation (Arjun requests, Meera submits, Girish approves; rejection and resubmission) and setup; J02 guest houses and rooms (Saraswathy Guest House: Standard x4, Family x2; Vishnu Pilgrim Lodge: Basic x3, Dormitory x1); J03 categories and tariffs; J04 online eligibility governance; J05 counter bookings; J06 devotee mobile English and Kannada; J07 availability and date boundaries (IST, month and year end); J08 concurrency (two reception sessions, online versus counter); J09 guest registration and privacy; J10 check-in; J11 extension, reassignment, early departure; J12 checkout and housekeeping; J13 maintenance closure with existing bookings; J14 cancellation, no-show, rescheduling; J15 payments, deposits, receipts; J16 refunds, reversals, reconciliation; J17 reports, PDF, CSV; J18 Ministry dashboards; J19 authenticated multi-temple isolation (disposable second temple); J20 delegation, suspension, EO replacement; J21 first-time-user walkthrough for each role; J22 payment, storage and network outage; J23 restart persistence and full regression. Evidence layout and defect register as in the scope. Rooms, guests and bookings are created only through the browser.

## Questions for the Red Team Lead
1. Confirm gaps 1 to 3 as essential build items (online tick, extension and reassignment, configurable cancellation policy versions).
2. Cancellation: may I propose pilot defaults (configurable, versioned, EO proposes and DC approves): free cancellation until the day before arrival, none from arrival day, temple-side cancellation always full refund, no invented percentages? Or do you want a refund ladder in the policy shape (empty by default)?
3. Day model: support both "24 hours from check-in" and "fixed check-in/check-out times" per property, default fixed times 12:00 to 12:00?
4. Dormitory: sell per bed using the existing capacity count, without assigning individual bed numbers. Agree?
5. Complimentary stays: EO proposes within a configured nights limit, DC approves above it; reported separately. Agree?
6. Deposits: keep the existing deposit feature, disabled by default per temple, never counted as accommodation income until deducted.
7. Housekeeping: may I add one dedicated housekeeping worker to the golden temple only if J12 proves Ravi cannot cover it?

---

## Result after the build (2026-12-25)

All hypotheses in the table above were confirmed and closed in this branch, except the items listed at the end. Evidence: `TEST-MATRIX.md`, `DEFECT-REGISTER.md`, `journeyN-report.json`.

| Item | Result |
|---|---|
| Online tick per kind of room (administrator, EO, DC; EO may pause) | Built and proven (journeys 3, 6, 8, 11) |
| Extension of a stay | Built (journey 4) |
| Room reassignment during a stay | Built, atomic and recorded (journey 5) |
| Versioned cancellation rules with refund preview | Built (journey 7) |
| Temple-side cancel and interruption | Built (journey 7, unit tests) |
| Free and concession stays (limits, EO, DC, one use) | Built (journey 11) |
| Booking number series end guard | Built (unit test) |
| Public booking check | Built (journey 8) |
| AC, accessible, amenities, sold by the bed, day model | Built (journeys 2, 4, 6) |
| Reports (15), CSV, A4 print, PDFs | Built (journey 7) |
| Outage and restart | Proven (journey 9) |
| Temple isolation | Proven in the browser with disposable temples where Accommodation is closed, and in unit tests with two open temples |
| Deposits | Optional and off, not built further (DD-58) |

Still open and told to ChatGPT: a single "affected bookings" list when a guest house closes in an emergency (closed rooms and the temple cancel work one booking at a time); Executive Officer and District Commissioner dashboards beyond the waiting cards and the Ministry summary report; Kannada for the staff screens and report PDFs; a rolling day does not yet change the selling rule (whole nights); limits (3 nights, 2 rooms public) are provisional decisions DD-57.
