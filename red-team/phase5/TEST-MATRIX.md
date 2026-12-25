# Phase 5 Accommodation: test matrix

All browser journeys ran in headless Chrome against the isolated Red Team stack, from a clean golden environment (Phases 1 to 3 replayed, then these journeys in the order below). Screens are in `shots/`, per-journey results in `journeyN-report.json`, A4 PDFs of four reports in `pdf/`. Replay script: `replay.sh`.

| Journey | What it proves | Checks | Result |
|---|---|---|---|
| 1 Activation | Administrator asks, EO sends on, DC declines with a reason and the administrator can read it, asks again, EO and DC approve; worker sees no accommodation tools | 16 | 16 pass |
| 2 Setup | Two guest houses, four kinds of room (AC, accessible, beds), room numbers, duplicate names refused, bad capacity refused, price asks | 19 | 19 pass |
| 3 Staff, prices, online tick | EO gives front-desk and housekeeper jobs to two existing people; EO approves prices (final at the EO); online tick: administrator asks, EO then DC approve, public page offers only that kind, EO pauses at once, resume needs EO and DC | 20 | 20 pass |
| 4 Counter booking | Book, refund preview, ID saved masked, check-in locked until ID and room, check in, stay longer | 9 | 9 pass |
| 5 Stay and housekeeping | Cleaning and repair sent to a named person, housekeeper's own page, room reassignment, early check-out, rooms to cleaning, cleaned, checked by someone else, put back; cleaner cannot check own work | 17 | 17 pass |
| 6 Devotee on a phone | Public page (AC, price, only approved kind), book, pay in the practice provider, status needs the phone number, wrong phone refused, Kannada, no sideways scroll, full night refused | 9 | 9 pass |
| 7 Cancellation and reports | Refund preview, cancel, new rules (administrator, EO, DC) with versions, old booking keeps its rules, temple cancels, all 15 reports as page, CSV and print, A4 PDFs, worker without access refused | 13 | 13 pass |
| 8 Races and refusals | Six devotees on a full night, four racing for the last room (exactly one wins), same request twice gives one booking, counter refused on a full night, past date, too long, too many guests or rooms, public check page, guessing slowed down | 11 | 11 pass |
| 9 Outage and restart | Stack stopped (site unreachable), started again: bookings, refunds, rules version, online tick unchanged; a repeated request is not booked twice; numbers continue | 7 | 7 pass |
| 10 Temple isolation | Two disposable temples (never opened Accommodation): their officers cannot open, report on, ask about or cancel golden bookings; public pages do not mix | 13 | 13 pass |
| 11 Free and concession stays | Administrator asks, EO alone inside the limits, DC above them, EO's own ask goes to the DC, booking made from the approval once, report shows value given and nothing collected | 12 | 12 pass |

Total: 146 browser checks, all passing on the final clean replay.

Unit tests added: `test/stay-governance.test.ts` (10 tests: names, online tick chain, versioned cancellation and refund preview, temple cancel, complimentary limits, extension, reassignment and interruption, moving between kinds, public booking check, room features and day model, reports). The existing accommodation, stay, housekeeping, public stays and amenity tests pass unchanged except two gate tests and one fixture updated for the per-kind tick and the name rule (defect P5-D17).

Not exercised in a browser (stated plainly): a no-show on a past arrival day (needs a changed clock; covered by the existing accommodation and stay-operations unit tests), caution deposits (off by default, DD-58), emergency closure listing every affected booking (the closed-room and block flows work; a single "affected bookings" list is not built), tills (not used for rooms).
