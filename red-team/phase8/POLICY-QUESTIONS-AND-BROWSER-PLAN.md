# Phase 8 policy questions (proposed pilot answers) and browser plan

All answers are **provisional pilot decisions** (synthetic), recorded in red-team/DEPARTMENTAL-DECISIONS.md as DD-112 onward. None is confirmed department policy.

| # | Question | Proposed pilot answer |
|---|---|---|
| 1 | Same approval chain for series and special rituals? | Ordinary series: ritual administrator schedules, no approval. Special/festival rituals and any change that affects booked devotees: EO approves. |
| 2 | Which priest appointments/qualifications need EO or DC approval? | Appointment of the person follows Phase 2 (EO). A qualification is recorded by the ritual lead and verified by a different person (existing rule); DC is not involved. |
| 3 | Can priests substitute, who approves? | Yes, within the same qualification; ritual lead proposes, EO approves when devotee bookings exist, otherwise ritual lead decides; history keeps the original priest. |
| 4 | Which schedules need Ministry approval? | None in pilot; Ministry sees and is notified of schedule changes affecting paid sevas. Department to confirm. |
| 5 | Paid seva inventory entirely within e-ticketing? | Yes. Bookings, tariffs, payment and receipts stay in e-ticketing; rituals only schedule and fulfil. |
| 6 | Which deity services need a distinct booking capability? | Deity Home Booking stays distinct (per-day deity visits, own fence); ordinary sevas use e-ticketing. |
| 7 | Online eligibility workflow | Reuse Phase 3: Administrator ticks, EO approves, DC approves; temple-wide switch EO then DC; EO can suspend new online bookings at once. |
| 8 | Proxy and sponsored fulfilment record | Booking carries "performed on behalf of", absent person's particulars and sponsor; fulfilment records who attended (devotee present, proxy). Same fulfilment record either way. |
| 9 | Which Sankalpa fields are necessary? | None universal; per-seva configuration (existing). Priest list shows only the fields that seva enabled. |
| 10 | Material estimates vs consumption | Per-seva standard per performance (existing); estimate on the occurrence; actual consumption and return/waste recorded; variance beyond a tolerance shown to EO. |
| 11 | Prasada linked to fulfilment | Entitlement is created with the booking, released only after the occurrence is performed (or by EO exception), once per booking. |
| 12 | Devotee does not attend | Seva is performed as proxy if the booking allows; otherwise recorded "devotee absent, performed", no refund (consistent with e-ticket no-cancel). |
| 13 | Temple cannot perform a confirmed ritual | Authorised officer sees every affected booking; devotee offered a new date by explicit choice, or a full refund through the existing independent-approver refund workflow; nothing moves silently. |
| 14 | Completion evidence | Priest (or ritual lead on their behalf) marks performed with time; optional note. No photo required. |
| 15 | Festival schedules vs future Festival module | Keep a reference field on the occurrence; festival-specific staffing and crowd control stay out. |
| 16 | Which calendar data needs verified sources | Tithi, festival and Panchang dates come only from an approved source or authorised manual entry; never computed. |
| 17 | Remuneration/staffing integration deferred | Existing batch-8 statements stay as is and are not extended; payroll deferred to Staff and Governance. |
| 18 | Ministry visibility | Counts, status, revenue totals, exceptions; never Sankalpa, devotee names or phone numbers. |

## Browser plan (consolidated; maps to ChatGPT J01-J29)
Stack: isolated Red Team stack, headless Chrome in the container, golden temple + disposable temples. All appointments through governed workflows.
1. J01/J02 Activation (Admin request, EO review, DC approve; reject, return, resubmit, duplicate) and shrine locations from the Phase 1 identity.
2. J03/J04 Catalogue and tariff (EN/KN names, shrine, classification, duration, capacity, materials, prasada, online tick) with approval and versioning.
3. J05/J06 Recurring and special-date schedules, IST month/year end, duplicate prevention, blackouts.
4. J07/J08 Priest qualification, assignment, leave, conflicts, substitution; add Chief Priest and Archaka through governed workflow.
5. J09/J10/J11/J12 Counter booking, online eligibility and booking (mobile EN/KN, payment failure/retry, duplicate callback), Sankalpa/proxy, sponsored and complimentary.
6. J13/J14/J16 Materials plan, Stores request/reserve/issue/acknowledge/consume/return through the Phase 7 ledger.
7. J15/J17 Full lifecycle and seva-linked prasada fulfilment with reconciliation to the batch.
8. J18/J19/J20 Exceptions, rescheduling, cancellation, unfulfilled sevas, refunds and reconciliation.
9. J21 Concurrency (last place, online vs counter, duplicate payment/fulfilment, concurrent issues).
10. J22/J23 Reports (EN/KN, PDF, CSV) and EO/DC dashboards.
11. J24/J25 Two disposable temples, multi-temple person; delegation, suspension, EO replacement.
12. J26 First-time-user walkthrough per role. J27 outage/restart. J28 regression Phases 1-7. J29 one uninterrupted replay.

## What I will build (needs ChatGPT approval before starting)
Occurrence status extension and readiness gate; explicit booking-to-occurrence link and per-booking fulfilment; shared capacity; ritual material requests through the Phase 7 ledger; structured prasada link; priest workspace; leave and substitution; schedule-exception pathway with affected bookings; reports and dashboards listed above. Deferred: multi-day multi-location sevas, lucky dip, payroll, Festival Control.
