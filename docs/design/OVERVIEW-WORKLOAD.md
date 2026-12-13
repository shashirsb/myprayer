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
| Sanitation | Scheduled and overdue rounds, inspections, invoices and supplies | Missed rounds, corrective actions and inspections |
| Governance, staffing and budgets | Findings, cases, resolutions, published shifts and payroll proposals | Overdue reviews, decisions and findings |
| Festival control | Live festivals and pending plans | Critical incidents, reviews and approvals |
| Pilgrim amenities | Service points and desk records | Disputes, lost property and parking overstays |
| Tenders and works | Sanctions, evaluations and publication | Milestones and evaluations |
| Jewellery and heritage | Insurance, custody and returns | Returns, discrepancies and inspections |
| Temple institutions | Hall programmes, publications, courses, animals, scholarships, affiliates and draft cards | Requests, media permissions, courses, confirmations, applications and reviews |
| Government oversight | Flags, corrective steps and visits | Flags, follow-up visits and exports |
| Devotee services | Ticket tokens, waitlist entries and offers, bookings, templates, dispatches, deposits, pledges and revisions | Revisions, re-reviews and district rules |
| Registry and module activation | Requests and pending changes | Registry changes, module requests and reviews |
| Districts | — | Temples with exceptions and inspections due |
| Devices, policies and staff access | Unassigned devices, policy proposals and roster decisions | — |
| Audit | Visible events | Visible events |
| Inspections | — | Scheduled inspections and assigned visits due |
| Finance oversight | — | Variances, outstanding remittances and alerts awaiting acknowledgement |
| Governance cases | — | Cases awaiting routing, review, advice, decision or verification |
| Service performance | — | Escalated flags, open corrective actions and monitored temples. Auditors with evidence-only access see their evidence requests. |

A dash indicates no separate queue in this workspace. Overview reads waitlist entries without advancing the queue or issuing offers. The demo stores roster requests so staff can exercise the handoff between sponsor and approver. When setup blocks work, follow **Check setup** for the next milestone and reporting guidance.

## Verification

From the server directory run `npm run check` and `node --test test/workload.test.ts`. The workload tests check one synthetic assignment per role, reject stale assignments and follow work links to their destinations, including page sections. The workflow tests check changes after case review, inspection, finance acknowledgement, oversight action, roster approval and sanitation work. Repeated Overview reads must leave the waitlist unchanged.

To check the experience manually, open Overview, select a module, follow a pending item and complete the permitted step. Refresh Overview and check the count. For a handoff, switch to the receiving assignment and check the next action there.

## Role coverage in the synthetic test

Each row records what Overview returned for one assignment. A checked module may have zero items. Setup and access depend on the assignment and can change as records are added. These checks do not cover every workflow state, production latency or first-time usability.

The auditor needs case-specific access for some records. The cashier lacks an assigned amenity point and the works contractor lacks active assignments in the restricted areas. Helpdesk and grievance staff use the Devotee services directory and handle cases under Devotee grievances. The photo enrollment operator has no operational page in this build. Overview directs that user to check their assignment.

| Role | Modules checked | Setup needed | Restricted or directory only |
| --- | --- | --- | --- |
| ministry-finance-reviewer | Accommodation and prasada, Districts, Finance oversight, Fund collection, Procurement and stores, Temple jewellery and heritage, Temple property and leases | — | — |
| ministry-auditor | Audit, Districts, Governance and cases, Government oversight, Service performance | — | — |
| state-oversight-reader | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Government oversight, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| department-secretariat | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Governance cases, Government oversight, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| hrice-commissioner | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Governance cases, Government oversight, Inspections, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| state-parishat-member | Districts, Governance and cases, Governance cases | — | — |
| deputy-commissioner | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Governance cases, Government oversight, Inspections, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple registry, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| assistant-commissioner | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Governance cases, Government oversight, Inspections, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple registry, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| district-parishat-member | Districts, Governance and cases, Governance cases | — | — |
| jurisdiction-reviewer | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Governance cases, Government oversight, Inspections, Pilgrim amenities, Procurement and stores, Service performance, Temple assets and maintenance, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple property and leases, Temple registry, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| sanctioner | Districts, Governance and cases, Governance cases, Inspections | — | — |
| registry-operator | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Government oversight, Module activation, Pilgrim amenities, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple registry, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| registry-approver | Accommodation and prasada, Devotee grievances, Devotee services, Districts, Fund collection, Governance and cases, Government oversight, Module activation, Pilgrim amenities, Temple festivals, Temple institutions, Temple jewellery and heritage, Temple registry, Temple ritual calendars, Temple sanitation, Temple tenders | — | — |
| catalogue-publisher | Catalogue, Districts | — | — |
| catalogue-reviewer | Catalogue, Devotee services, Districts, Temple ritual calendars | — | — |
| inspector | Districts, Governance and cases, Government oversight, Inspections | — | — |
| committee-member | Governance | — | — |
| committee-chair | Governance | — | — |
| appointed-administrator | Accommodation, Assets and maintenance, Cleanliness and sanitation, Devotee services, E-ticketing, Festival control, Governance, Government oversight, Jewellery and heritage, Module activation, Pilgrim amenities, Policies, Prasada and meals, Procurement and stores, Property and leases, Ritual calendar, Staff and budgets, Temple institutions, Tenders and works | Devotee grievances, Procurement, Donations and hundi | — |
| executive-officer | Accommodation, Assets and maintenance, Cleanliness and sanitation, Devotee services, E-ticketing, Festival control, Governance, Government oversight, Jewellery and heritage, Module activation, Pilgrim amenities, Policies, Prasada and meals, Procurement and stores, Property and leases, Ritual calendar, Staff and budgets, Temple institutions, Tenders and works | Devotee grievances, Procurement, Donations and hundi | — |
| trustee | Governance | — | — |
| auditor | Assets and maintenance, Audit, Cleanliness and sanitation, Governance, Procurement and stores | Devotee grievances, Procurement, Donations and hundi | Hospitality accounts, Jewellery and heritage, Property and leases, Ritual calendar, Temple institutions |
| access-administrator | Staff access, Staff and budgets | Counter | — |
| grant-approver | Staff access, Staff and budgets | — | — |
| photo-enrollment-operator | — | — | — |
| vendor-roster-sponsor | Staff access | — | — |
| temple-sponsor | Staff access | — | — |
| module-supervisor | Cleanliness and sanitation, Festival control, Pilgrim amenities, Staff and budgets, Temple institutions | — | — |
| ritual-lead | Jewellery and heritage, Pilgrim amenities, Ritual calendar, Temple institutions | — | — |
| ritual-worker | Jewellery and heritage, Pilgrim amenities, Ritual calendar, Temple institutions | — | — |
| ticketing-supervisor | Counter, Devices, Devotee services, Policies, Refunds and settlement, Staff access | Counter, Gate | — |
| cashier | Devotee services, Policies, Prasada and meals, Refunds and settlement | Counter | Pilgrim amenities |
| print-operator | Devotee services | Counter | — |
| gate-verifier | — | Gate | — |
| crowd-worker | Festival control | — | — |
| accountant | Cleanliness and sanitation, Devotee services, Hospitality accounts, Jewellery and heritage, Policies, Property and leases, Refunds and settlement, Staff and budgets, Temple institutions, Tenders and works | Procurement, Counter, Donations and hundi | — |
| finance-approver | Cleanliness and sanitation, Hospitality accounts, Jewellery and heritage, Policies, Refunds and settlement, Tenders and works | Procurement, Counter, Donations and hundi | — |
| donation-counter-worker | Devotee services | Donations and hundi | — |
| hundi-counter | — | Donations and hundi | — |
| accommodation-worker | Accommodation, Devotee services | — | — |
| accommodation-supervisor | Accommodation, Assets and maintenance, Cleanliness and sanitation, Devotee services | — | — |
| housekeeper | Accommodation, Cleanliness and sanitation | — | — |
| kitchen-lead | Assets and maintenance, Devotee services, Prasada and meals, Procurement and stores | Procurement | — |
| meal-worker | Devotee services, Prasada and meals | — | — |
| maintenance-supervisor | Assets and maintenance, Cleanliness and sanitation, Tenders and works | — | — |
| maintenance-worker | Assets and maintenance | — | — |
| works-contractor | Assets and maintenance | — | Cleanliness and sanitation, Tenders and works |
| works-certifier | Assets and maintenance, Tenders and works | — | — |
| asset-custodian | Assets and maintenance, Cleanliness and sanitation, Jewellery and heritage, Procurement and stores, Property and leases | Procurement, Donations and hundi | — |
| asset-valuer | Assets and maintenance, Jewellery and heritage | Donations and hundi | — |
| procurement-officer | Tenders and works | Procurement | — |
| evaluation-panel-member | Tenders and works | — | — |
| procurement-sanctioner | Tenders and works | — | — |
| helpdesk-operator | Temple institutions | Devotee grievances | Devotee services |
| grievance-officer | — | Devotee grievances | Devotee services |
| volunteer | Festival control | — | — |
| device-support | Devices | — | — |
