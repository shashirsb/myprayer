# Phase 3 E-ticketing: first deliverable (before implementation)

Baseline main 70d3dba. Status: analysis from a code survey and desk research only; **nothing has been run or enabled yet**. Every "gap" below is a hypothesis to be confirmed in the browser.
Model substitution (Shashi's standing rule, 2026-12-20): Sonnet 5.5 does the research, analysis, implementation and browser testing (ChatGPT's plan said Fable for research). Recorded in the final report.

## 1. Market research findings (desk research, pointers only; to be deepened per capability)
Sources found (titles and links only read so far, details not verified): TTD online seva/darshan portal and its move of the offline Srivani darshan ticket to online ([Deccan Chronicle](https://www.deccanchronicle.com/amp/southern-states/andhra-pradesh/ttd-shifts-offline-srivani-darshan-ticketing-to-online-mode-1928782), [India services portal](https://services.india.gov.in/service/detail/online-seva-portal-by-tirumala-tirupathi-devasthanam-1)); Sabarimala Pilgrim Management System virtual queue ([Kerala Police](https://keralapolice.gov.in/page/sabarimala-pilgrim-management-system)); Guruvayur virtual queue trial ([Telangana Today](https://telanganatoday.com/virtual-queue-system-introduced-at-guruvayur-temple-on-trial-basis)); Karnataka Muzrai e-seva rollout ([Deccan Herald](https://www.deccanherald.com/india/karnataka/karnataka-launches-new-software-for-muzrai-temples-1084451.html), [app-based online seva](https://www.deccanherald.com/india/karnataka/app-based-online-seva-booking-launched-at-select-temples-842158.html)).
Patterns these systems share (to confirm when each page is read in full): slot-based darshan with quota per day; online + counter sharing one inventory; per-person ID capture for special darshan; QR on every ticket, scanned at the gate; fixed seva list with dated tariffs and festival-day special rates; refunds only on temple-side cancellation; daily sales/collection register per counter and per seva with first and last ticket number (the Karnataka register format, already in Reports).

## 2. Existing capability inventory (from code and docs; not yet exercised)
| Submodule | What exists (file) |
| --- | --- |
| Activation | EO request, forwarded to DC, DC approval, then setup, submit, switch on (`registry.ts`, `eticket-path.ts`, `module-catalogue.ts`); Modules page for EO |
| Catalogue | Offerings darshan/seva only, draft -> review -> Ministry approval, statewide definitions, revisions (`ticketing.ts`, `catalogue*.ts`, `offering-revisions`) |
| Tariffs | Propose + independent approve (tariff.approve), effective date, price copied into hold, never repriced (`ticketing.ts`, `slots.ts`) |
| Scheduling | Whole-day slots by default (optional times), capacity optional (no limit), holds with expiry, online share of capacity, public booking closes at start, counter sells until end (`slots.ts`, `slots-drawer.ts`) |
| Counters | Create counter, assign workers, devices/printers/gates tabs (`counters-page.ts`, `device-admin.ts`, `devices-mongo.ts`) |
| Tills | Opening float, blind count, close, handover, variance approval; policy-gated, off by default (`counter-tills.ts`) |
| Sales | Hold then order then receipt, tender cash/upi/card, individual and group (online), free entitlement places, quick print, waitlist (`bookings.ts`, `ticketing-drawer.ts`, `ticket-waitlist.ts`) |
| Lifecycle | Numbered receipt with signed QR, per-ticket MPT1 QR, reprint request + approval, copy number supersedes earlier QR (`bookings.ts`, `ticketing.ts`, printing docs) |
| Admission | Gate scan: once per ticket, booked window only, offline replay, supervised exception, gate devices enrol/revoke/quarantine (`admission.ts`, `gate-devices.ts`, `gate.js`) |
| Refunds | Request, independent approver (+EO second level), provider processing, settlement ledger, no refund after admission (`refunds.ts`, `refund-approvals.ts`) |
| Closures | EO proposes emergency closure, second person confirms, auto-refunds (`ticket-closures.ts`) |
| Online | Public page, booking number + mobile recovery, group limit, payment callback (synthetic) (`public-tickets.ts`) |
| Reporting | Reports module: E-ticket transactions and Karnataka collection summary, refunds paid (`reports.ts`); counter day view; Today board |
| Oversight | Ministry oversight module (module 18) and Modules page; whether it shows ticketing performance per temple: unconfirmed |
Tests exist for all of the above (`slots, public-tickets, admission, gate-*, refunds, refund-two-level, counter-tills, ticket-closures, eticket-pages, eticket-path, eticket-ui-contract`), but none through the Red Team golden stack.

## 3. Business capability gap matrix (hypotheses, H = to confirm in browser; priority P1 blocks acceptance)
| ID | Submodule | Hypothesis | Pri |
| --- | --- | --- | --- |
| ET-G1 | Activation | Enable E-ticketing at golden temple end to end through the real EO request -> DC approval, with the one-DC-no-self-approval fix already in Phase 1 | P1 |
| ET-G2 | Catalogue | Only darshan and seva types; "applicable ticket types" (e.g. special/VIP darshan, abhisheka, prasada add-on, free/concession) need confirming against the catalogue UI | P2 |
| ET-G3 | Tariffs | Festival-day / date-range tariff and concession categories: confirm via effective-date model; senior-citizen/child pricing absent? | P2 |
| ET-G4 | Scheduling | Per-ticket-type serials independent per type (rule); confirm the serial range is per item not per temple | P1 |
| ET-G5 | Counters | Counter opens/closes: is "opening a counter" an explicit action with worker allocation per day, or only assignment? | P2 |
| ET-G6 | Tills | Off by default (Shashi 2026-12-18: no tills): confirm the cash handover alternative reconciles to the day | P2 |
| ET-G7 | Sales | Counter group sale in one transaction (quantity N, batch issuance limited to paid quantity, N distinct QRs, no duplicate under concurrent counters) | P1 |
| ET-G8 | Lifecycle | Reprint invalidates earlier QR; suspension still permits authorised reprint of paid tickets; cancel before admission | P1 |
| ET-G9 | Admission | Duplicate-entry, early/late, offline replay, exception approval by different person | P1 |
| ET-G10 | Refunds | Authorisation (two levels), processing, reconciliation to ledger and report; partial refund absent (full only: confirm with department) | P1 |
| ET-G11 | Online | Devotee flow on the public page (validate the full devotee experience, not only admin and counter), payment simulator, recovery, cancellation by devotee absent? | P1 |
| ET-G12 | Reporting | Footfall (admitted vs sold per slot per day), exceptions list, collection reconciliation to bank/handover; footfall report not found in the survey | P2 |
| ET-G13 | Oversight | DC view of temple ticketing performance and pending approvals | P2 |
| ET-G14 | Phase 2 | Delegated decision, two-temple isolation, scoped notifications, ownership on EO/admin change (section 5) | P1 |
| ET-G15 | Slot closure | Automatic closure at the specified time (public at start, counter at end) tested with the clock | P1 |

## 4. Proposed enhancements (only after the browser confirms each gap; no new complexity without evidence)
Candidates: footfall/exceptions report (ET-G12), DC ticketing tile in oversight (ET-G13), devotee self-cancel online (ET-G11, needs a department decision), clearer "open the counter" step (ET-G5). Anything else found in testing goes through the same confirm-then-fix loop.

## 5. Browser test plan (all business actions through the UI, headless Chrome, golden stack; evidence in red-team/phase3/)
Stack: red-team/start.sh (Mongo 27117, ClickHouse 8223, S3, TLS 8232); replay Phase 1+2 journeys to restore golden (1 temple, 1 DC, 1 EO, 1 admin, 2 workers). Disposable temples for destructive/multi-tenant tests (discard script), golden stays at 5 people.
- J1 Activation: EO opens the E-ticketing path -> requests -> DC approves -> setup -> catalogue -> tariff (admin proposes, EO approves) -> slots -> counter + worker -> submit -> DC switches on. Negatives: worker cannot request; EO cannot self-approve own tariff proposed by them; DC refusal path; double submit.
- J2 Counter sales: individual, group, per-type serials, concurrent two-tab sale, batch = paid quantity, cash/UPI/card, receipt + ticket PDF/QR layout.
- J3 Lifecycle + admission: reprint invalidates old QR; suspended slot allows paid reprint; gate scan once/duplicate/early/late/offline replay/exception.
- J4 Refund + closure: request, independent approval, EO second level, ledger and reports reconcile; emergency closure.
- J5 Slot time rules with clock control: public closes at start, counter until end, auto-close.
- J6 Devotee online: public page, booking, payment, recovery, wrong-number lockout, waitlist, group, free entitlement.
- J7 Reports/oversight: every report and print/PDF (incl. Kannada), DC view.
- J8 Phase 2 obligations: delegated EO decision inside/above limit, own request, take-back and expiry in open session; second disposable temple with module off; one person two temples (menus, approvals, dashboards, reports, bell and counts follow the selected temple); role ownership when admin/EO is replaced.
- J9 Visual: colour palette (black/white/red/yellow only), typography, navigation, illustrations on every page; contract tests eticket-ui-contract.
- Regression: Phase 2 journeys 1, 2, 7, 8, 11, full server suite (MYPRAYER_MINISTRY_APPROVALS=cascade), CI.
Deferred as instructed: physical printer, real 2FA with face.

## 6. Governance decisions needing clarification (provisional defaults used until answered; recorded in DEPARTMENTAL-DECISIONS.md)
1. Refund policy: full refunds only, none after admission, no window (current default). Confirm, and whether devotee self-cancellation is allowed.
2. Tills: stay off (Shashi 2026-12-18) with cash handover only? Confirm the day-end cash reconciliation the department requires.
3. Concession/free categories (children, senior citizens, free entitlement) and who may approve them.
4. Seva/darshan special-rate festival days: Ministry approval needed for tariff changes or EO final?
5. Admission exception approver: supervisor of the same gate (current) acceptable?
6. Online share of slot capacity (DS-1) and hold expiry minutes as pilot defaults.
