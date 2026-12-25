# Phase 5 Accommodation: defect register

Every item was found by a browser journey, a unit test or the code survey, fixed in this branch and re-checked. "Where found" names the evidence.

| ID | What a person saw or what was wrong | Found by | Fix | Re-checked |
|---|---|---|---|---|
| P5-D01 | When the District Commissioner sent the opening request back, the administrator saw no reason on the page. | Journey 1 (A10) | The reason and the date are shown beside "ask again". | Journey 1, 16 of 16 |
| P5-D02 | A second guest house or kind of room with the same name was accepted, so the front desk saw two identical choices. | Exploration, journey 2 (S3) | Refused with a plain message (409 name_taken). | Journey 2 S3, unit test |
| P5-D03 | The Executive Officer's front desk said "no room numbers yet" when the rooms were numbered (the officer cannot see housekeeping). | Journey 3 (C6) | The note is shown only to someone who can see the rooms. | Journey 3 |
| P5-D04 | The check-out line read "Leaves Sun, 27 Dec, 27 Dec". | Journey 4 | One date. | Journey 5 |
| P5-D05 | The public stays page had no Kannada. | Journey 6 (G7) | Kannada wording, a language switch, fits the phone. | Journey 6 |
| P5-D06 | Online room booking was closed for every temple whatever was approved: no way to tick a kind of room. | Capability assessment | Per kind tick: administrator asks, Executive Officer approves, District Commissioner approves, the Executive Officer can pause at once. | Journeys 3, 6, 8 |
| P5-D07 | No way to make a stay longer. | Assessment | "Stay longer" checks every added night and takes the added amount. | Journeys 4, unit tests |
| P5-D08 | No way to move a guest to another room during the stay. | Assessment | "Give another room", atomic and recorded; the room left goes to cleaning. | Journey 5 |
| P5-D09 | One fixed cancellation rule, not versioned, no preview of the refund. | Assessment | Versioned rules (administrator or Executive Officer asks, District Commissioner approves, from a date); a booking keeps its own version; refund shown before cancelling. | Journey 7 |
| P5-D10 | No temple-side cancellation or ending a stay early. | Assessment | Temple cancel (full refund) and interrupt (unused nights), with a reason. | Journey 7 H9, unit tests |
| P5-D11 | The booking number series had no end guard (it could wrap or repeat after exhaustion). | Code survey | The same guard as the donation receipts: a refusal, never a wrap. | Unit test |
| P5-D12 | No way for a guest or a checker to verify a booking from its receipt. | Assessment | A private reference and a public check page with no guest, phone or amount; slowed down after 20 checks a minute. | Journey 8 K9 to K11 |
| P5-D13 | A kind of room could not say AC or non-AC, accessible, amenities or "sold by the bed"; a dormitory was priced as one room. | Assessment | The four features on the setup form, the booking form and the public page; beds are one guest each. | Journeys 2, 6 |
| P5-D14 | No place to say how a guest house counts a day. | Assessment | Day model per guest house (fixed or rolling, gap in minutes). | Unit test, journey 2 |
| P5-D15 | An approved free stay could not be turned into a booking from the screen. | Journey 11 (Q5) | "Book this stay" under the approved list; the approval is used once. | Journey 11 |
| P5-D16 | No reports for the front office, housekeeping or the district office. | Assessment | Fifteen reports, each a page, a CSV and an A4 print. | Journey 7 |
| P5-D17 | Test fixtures reused one guest-house name, which the new name rule refuses; two fail-closed tests assumed stays were closed for every kind. | Full suite | Fixture names made unique; tests now say stays have their own per-kind tick. | Suite |

| P5-D18 | A person acting for the Executive Officer through a delegation could decide stay requests, because the acting seat copies the officer's job name; the handed-over power, its expiry and its amount limit were not checked. | Delegation journey 17 | `decidesAsEo`: an acting seat decides only when the handed-over decision power passes (expiry, limit, module, independence). | Journey 17 (28/28), unit test |
| P5-D19 | The Executive Officer could not tell guests about a closure, reopen it, or decide a deposit deduction (the officer has no room set-up permission). | Journeys 13 and 16 | The officer's own seat is allowed for those three steps. | Journeys 13, 16 |
| P5-D20 | The housekeeping worker's "Milestones" link led to a page they cannot open. | Journey 18 (first-time user) | The link goes to the worker's own page. | Journey 18 |
| P5-D21 | A viewer without the module home saw no readiness milestones for Accommodation. | Journey 18 | Accommodation is treated like ticketing and governance for the milestones. | Journey 18 |
| P5-D22 | An accounts map saved before deposits existed had no deposit account, so the books refused to open. | Full suite | A missing deposit account defaults to HSP-2200. | Suite |
| P5-D23 | The collections and payment-method reports counted the money asked for from online holds that expired unpaid, left out money taken for a longer stay on the booking's own day, and left extension money out of the payment-method report, so the reports did not equal the receipts. | Journey 19 (C3) | Only bookings that were really paid count; extension money counts on its own day and by its own method. | Journey 19 49/49 |
| P5-D24 | The accommodation reports could not be read for one guest house. | ChatGPT round 1 | Guest-house filter on the page, the CSV and the printed sheet; the guest houses add up to the whole temple; an unknown guest house is refused. | Journey 19, unit test |
| P5-D25 | The most nights and rooms at the front desk (7 and 4) were fixed constants, so the temple could not change them and nobody could say who decides. | ChatGPT round 1 | Per-temple limits asked by the Administrator or Executive Officer and decided by the District Commissioner, with the department's smaller online limits unchanged. | Journey 22, unit test |
| P5-D26 | A failure while building the District Commissioner's stay queue was swallowed silently. | Journey 11 | The failure is logged. | Journey 11 |

Not a defect, recorded: on the arrival day a guest who never came is stored as a "no-show" and refunded by the booking's own arrival-day rule (the golden temple's approved version refunds it in full); only from the day after is the no-show rule (none) used. The golden temple's earlier approved version refunded the arrival day; ChatGPT asked for the approved default, so the defaults were restored through the governed workflow (journey 21) and the words follow the rules; DD-53 asks the department to confirm them.

## Reliability and known limits (not fixed here, recorded)

- Phase 2 replay prints "400 /v1/password/change": these are the deliberate refusals of weak new passwords inside the Phase 2 journey (the journey then sets a strong one); the Phase 2 journey and the final clean check confirm the golden environment is correct.
- A person who holds both the gate and the housekeeper job sees the gate first on the home page; the housekeeping task is under "Also waiting for you".
- Browser isolation with Accommodation open at both temples and one person holding a seat at both is now proven (journey 16).
- The e-ticketing gate-exceptions timing test remains a known reliability item from Phase 4 (kept, not skipped). In the last full run one grievance test (the mart read, "not in evidence or mart") failed under parallel load and passed alone: also recorded as a reliability item, not fixed here.
- Partial dormitory check-out and the reassignment happy path inside an emergency closure are covered by unit tests, not by a browser journey.
- Payment-provider failure, retry, late and repeated confirmations are proven against the local practice provider only; live provider certification is out of scope.
