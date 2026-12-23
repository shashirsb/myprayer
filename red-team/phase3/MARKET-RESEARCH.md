# E-ticketing market research and gap analysis (Phase 3, round 2)

Model log: Sonnet 5.5 did this research. The plan said Fable should do business capability research and gap analysis; Fable was not used in this thread, so this is a recorded substitution (Shashi's standing rule makes Sonnet the default). The pages below were opened and read in full by the research step, not only listed by title. Where a page was an independent guide and not the temple's own site, it says so. Nothing here is a departmental rule; it is input to decisions the owner and the department take.

## Sources actually read

| # | Source (opened 2026-12-23) | What it is | What was taken from it |
|---|---|---|---|
| S1 | [Hindutone, Tirumala darshan tickets and quota releases 2026](https://hindutone.com/tirumala/tirumala-darshan-tickets-quota-release-guide-2026/) | Independent guide to TTD's online booking | Ticket categories, monthly quota release dates, ID tied to travellers, payment-failure advice, anti-touting |
| S2 | [Deccan Chronicle, TTD says booking failure does not mean system glitch](https://www.deccanchronicle.com/southern-states/andhra-pradesh/tirumala-ttd-says-booking-failure-does-not-mean-system-glitch-1990938) | News report of TTD's own statement | Demand versus quota (about 6 lakh people, up to 4 family members each, against about 2.69 lakh tickets), virtual queue, "slot unavailable" is not a fault, several payment gateways |
| S3 | [Onmanorama, Sabarimala crowd management and High Court order](https://www.onmanorama.com/news/kerala/2025/11/20/sabarimala-temple-crowd-management-high-court-order.html) | News report | Virtual queue of 70,000 passes a day, spot booking capped at 5,000 on court direction, spot booking only at two centres, what went wrong (passes gone in minutes, alleged back-door entry, language barrier, counters shut for seven hours) |
| S4 | [Deccan Herald, app-based online seva booking launched at select temples](https://www.deccanherald.com/india/karnataka/app-based-online-seva-booking-launched-at-select-temples-842158.html) | News report | Karnataka Muzrai online seva booking at 52 temples; volumes (Kukke: 32,000 Sarpa Samskaras booked online in a year); some large temples reluctant to broadcast darshan |
| S5 | [Kukke Subrahmanya pujas and sevas guide](https://kukkedevasthanam.org.in/pujas-and-sevas) | Page says it is an independent guide, not the official site | Only a few sevas sold online (the rest at the counter), advance windows (online closes 9 AM on the day), details collected (names, gothra, nakshatra, rashi), proxy seva, reschedule and refund practice, price ranges |

Limits of this research: no permission was available to read the temples' private systems; S1 and S5 are independent guides, so rules there are what the guides report. TTD's own site, Vaishno Devi, Shirdi and Siddhivinayak were not read in full; they are not claimed here.

## What the market does that matters for a temple

1. **Several kinds of entry in one system.** TTD sells free queue entry, free slotted tokens, a paid special-entry slot (Rs 300), seva tickets by lucky draw, and free special tokens for senior citizens, the differently abled and the chronically ill (S1).
2. **Demand control.** TTD runs a virtual queue and publishes monthly release dates and times; each account can book for up to four family members (S1, S2). Sabarimala caps counter ("spot") booking separately from the online queue (S3).
3. **Payment honesty.** TTD tells devotees that a failed attempt is not always a system fault and that payments may fail at gateway, bank or UPI, so a second method helps (S1, S2).
4. **Identity against touts.** Tickets are tied to the identity of those travelling; a broker was caught with forged IDs (S1). Sabarimala reported alleged back-door entry and language problems at counters (S3).
5. **Sankalpa details for sevas.** Kukke collects names, gothra, nakshatra and rashi of every participant, and also takes a proxy seva for someone who cannot attend (S5).
6. **Advance windows and cut-offs.** Sevas are booked days ahead; Ashlesha Bali online closes at 9 AM on the day (S5). TTD opens each month's quota at a fixed time (S1).
7. **Some things stay at the counter.** Kukke sells only two sevas online and the rest at the counter (S5), which is the same split My Temple makes with its per-offering "enable for online booking" switch.
8. **Reschedule rather than refund.** Kukke's guide describes free rescheduling when told in time and a refund minus a fee for early cancellation (S5). The owner has ruled that My Temple e-tickets have no cancellation policy, so only the staff whole-order refund exists.

## Where My Temple stands against that list

| Capability | My Temple after this phase | Verdict |
|---|---|---|
| Free and paid places, free entitlements (child, senior, disabled, escort) with proof at the gate | Built (devotee services rules DS-2) | Covered |
| Slots by day, one shared inventory for counters and online, share for online | Built; race for the last place now proven in the browser (journey 12 A) | Covered |
| Waitlist when a day is full | Built | Covered |
| Counter cap separate from online | The online share is set per slot; counters sell the remainder | Covered |
| Payment failure, retry, hold expiry, recovery by booking number and mobile | Built; phone journey 11 proves it, in English and Kannada | Covered |
| Emergency closure with refunds and a public notice | Built; journey 12 B proves it, and devotees who agreed to SMS are now told (new in this round) | Covered |
| Offline gate with later reconciliation | Built; journey 12 D proves it in the browser | Covered |
| Virtual queue for release-time surges | Not built | Not needed at a single temple's scale; revisit for a Ministry-wide festival release (recorded, not essential) |
| Scheduled release time ("bookings open on the 1st at 10 AM") | The EO adds the days when ready; no timer | Optional; low effort; ask the owner |
| Sankalpa details on a seva ticket (names, gothra, nakshatra, rashi) and proxy seva | **Not built.** Seva tickets carry the offering and quantity only | **Essential gap for Karnataka sevas.** Proposed: optional sankalpa fields on seva-type offerings, printed on the ticket and shown at the counter and gate. Awaiting ChatGPT's and the owner's go-ahead |
| Reschedule instead of refund | Not built; the owner ruled no cancel policy | Owner decision stands; mention only |
| Identity of travellers per ticket | Mobile number plus booking number online; optional image attachment per offering; proof at the gate for free places | Adequate for now; Aadhaar-style identity is a department decision and is not assumed |
| Several payment gateways | One gateway per temple (UPI on the temple's own merchant account); simulator tested only | Live provider certification stays out of scope (agreed) |

Unnecessary commercial complexity avoided: dynamic pricing, lucky-draw lotteries, brokers or agents, loyalty points, and a Ministry-wide virtual queue are not recommended for this phase.

## Recommendation to ChatGPT

One build item is worth putting in this PR if ChatGPT and the owner agree: optional sankalpa details for seva-type offerings. Everything else above is covered or deliberately left out.
