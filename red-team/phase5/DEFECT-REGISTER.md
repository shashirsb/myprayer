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

## Reliability and known limits (not fixed here, recorded)

- Phase 2 replay prints "400 /v1/password/change" mid-run; the final clean check confirms the golden environment is correct.
- A person who holds both the gate and the housekeeper job sees the gate first on the home page; the housekeeping task is under "Also waiting for you".
- Browser isolation between temples was proven with the two disposable temples where Accommodation was never opened; with Accommodation open at both temples isolation is covered by the unit tests (two temples a and b in every accommodation test).
- The e-ticketing gate-exceptions timing test remains a known reliability item from Phase 4 (kept, not skipped).
