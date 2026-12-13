# Overview work list

Classic and Role views use the same assignment-scoped list. It loads after the Overview and refreshes when the main content is replaced, when a cached page is restored, or when the user chooses Refresh. The time is the last successful fetch on that device. There is no background polling.

The first four rows appear in priority order. Urgent work comes before pending work, followed by status information. The module filter applies to rows with counts. Modules checked lists the sources that responded, including those with no rows. A module can have a successful read and a separate failure in a different queue. Setup links open the existing milestones and reporting guidance. An individual assignment can have no personal steps and still have shared work.

The top action keeps a specific recommendation, such as resuming a sale, accepting opening cash or resolving a setup dependency. When it has a generic starting point, the first urgent or pending row can replace it. Opening a row never submits a decision.

## Coverage by service

Counts follow the date windows, limits, permissions and scope of each source page. A person may see a subset of the examples below. Rows can overlap, so the Overview does not add them together into a single total.

| Area | Temple examples | Ministry examples |
| --- | --- | --- |
| E-ticketing and catalogue | Catalogue items, independent tariff review | Offering reviews and definitions |
| Counter, tills and reprints | Unexpired personal holds, slots today, opening cash, stale tills, reprints | — |
| Gate | Recent scans and unexpired exceptions | — |
| Refunds and settlement | Refund decisions and settlement exceptions | — |
| Fund collection | Receipts, remittance, corrections, hundi stages and valuables | Hundi exceptions, witnesses and remittance reviews |
| Accommodation and housekeeping | Arrivals, departures, blocks, stays, availability, inspections and tasks | In-house stays and blocked rooms |
| Prasada, kitchen and hospitality accounts | Coupons, meal slots, production plans, batches, unsettled entries and exports | Outstanding meal allocations |
| Procurement and stores | Requests, receipts, blocked lots, issue acknowledgements, invoices and payouts | Pending requests and partial receipts |
| Assets and maintenance | Open and overdue work orders | Overdue orders and sign-off |
| Property and leases | Unpaid and overdue demands | Demands and proposed leases |
| Grievances | New, open and overdue cases | Open and overdue cases |
| Ritual calendar | Overdue rituals, notices and calendar items | Unassigned rituals, overdue rituals and calendar sources |
| Sanitation | Scheduled and overdue rounds, inspections | Missed rounds, corrective actions and inspections |
| Governance, staffing and budgets | Findings, cases, resolutions, published shifts and payroll proposals | Overdue reviews, decisions and findings |
| Festival control | Live festivals and pending plans | Critical incidents, reviews and approvals |
| Pilgrim amenities | Service points and desk records | Disputes, lost property and parking overstays |
| Tenders and works | Sanctions, evaluations and publication | Milestones and evaluations |
| Jewellery and heritage | Insurance, custody and returns | Returns, discrepancies and inspections |
| Temple institutions | Hall programmes, publications, courses, animals, scholarships, affiliates and draft cards | Requests, media permissions, courses, confirmations, applications and reviews |
| Government oversight | Flags, corrective steps and visits | Flags, follow-up visits and exports |
| Devotee services | Ticket tokens, bookings, templates, dispatches, deposits, pledges and revisions | Revisions, re-reviews and district rules |
| Registry and module activation | Requests and pending changes | Registry changes, module requests and reviews |
| Districts | — | Temples with exceptions and inspections due |
| Devices, policies and staff access | Unassigned devices, policy proposals and roster decisions | — |
| Audit | Visible events | Visible events |

A dash indicates no separate queue for that workspace in this list. The four older Ministry reference pages for inspections, finance, governance and performance have no records feed. They appear under **No live feed** when assigned. The separate operational pages above retain their own permission checks. The synthetic demo lacks the staff lifecycle store, so roster reads there show as unavailable. The ticket waitlist is excluded because its board read can advance the queue.

## Verification

From the server directory run `node --test test/workload.test.ts` and `npm run check`. The tests exercise every role template at a synthetic assignment, check stale assignment rejection, open returned row destinations in that fixture, and exercise booking, sale expiry and independent tariff decisions. This does not seed every possible business state or test production query latency.
