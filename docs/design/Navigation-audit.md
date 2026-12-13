# MyPrayer | Navigation and task guidance audit

13 December 2026 · Local Karnataka development fixture · Application revision fd5ed06

## Decision

Fix destinations and ownership first. A new menu will still lead people into the same dead ends if the links are built from different eligibility checks than the destination. Preserve all server authorisation and separate proposal from approval.

## What we observed

The scan signed in as each of the 26 synthetic accounts, selected each assignment independently, opened its default home and followed each distinct internal sidebar path once per assignment, including My assignment and audit pages. It skipped sign-out, fragment-only controls and the home link. It used a fresh in-memory application with the two Karnataka temples. The observations below concern rendered server navigation. The link counts include repeated paths across assignments.

| Coverage | Result |
|---|---:|
| Named roles / assignments | 57 / 106 |
| Menu group identifiers / distinct sidebar destinations | 33 / 82 |
| Successful page responses | 936 of 986 |
| Access denied / missing | 49 / 1 |
| Role names / destinations with a failure | 15 / 15 |

These results measure navigation reachability. A successful response alone cannot establish whether the user knows what to do or can finish a transaction. This was a simulated review without first-time participants. It excludes public pilgrim pages, hidden routes, record-specific drawers, every form state, alternate-language layouts and an accessibility certification. A refusal can be correct permission enforcement. The defect to investigate is offering that link in that context.

## Where the experience breaks

| Priority | Evidence | Design change | Acceptance check |
|---|---|---|---|
| First | Registry operator sees five refused destinations. The temple auditor sees seven in Nanjungudu. | Build the sidebar, search and task cards from the same role, scope and prerequisite checks. Hide forbidden actions. Explain recoverable setup blocks. | Each advertised link opens an authorised page or an explicit recovery step. Direct forbidden URLs stay denied. |
| First | Kabballamma Executive Officer can follow New offering into a 404. | Put the missing setup step and responsible officer in the offering card. Verify the actual cause before selecting the recovery step. | A new temple can follow setup from its blank state without guessing a URL. |
| First | Nanjungudu cashier sees Sell tickets and a note to ask for opening cash. Counter pages offer a generic missing-contact message. | Separate slot availability from cash eligibility. Show who issues the float, who counts it, and when payment is safe. Preserve any eligible non-cash path. | Test no float, issued, disputed, open, payment pending, paid, printed, closed and supervisor receipt. Never retry a payment to recover printing. |
| First | The first 480 characters of 688 page responses include “No reporting contact”. These are repeated assignment/page pairs. | Resolve a current authorised owner for the active temple, duty and shift. Distinguish a role holder from a verified reporting manager. Fall back to a named team or queue when appropriate. | No guessed manager. Show request status and escalation if nobody is assigned. |
| Next | Executive Officer has 22 groups and 33 destinations including assignment management. The home recommendation lists several possible prerequisites. | Put the specific next decision, its reason and due work first. Keep the full service directory searchable. | The first action leads to the correct record. On return, preserve selection and remaining work. |
| Next | Ministry selector shows synthetic districts and registry references. A module page repeats the temple name and Requests heading. | Keep one visible scope switcher, a single page title and distinct names for temple requests and Ministry proposals. Use verified names and identifiers only. | Open both temples in different tabs. Refresh, switch scope and return to All temples without carrying an old selection into a submission. |
| Next | Accommodation opens a general front desk. A worker must infer which step follows departure. | Separate arrivals, in-house guests, departures and rooms waiting for cleaning. Show the next owner after checkout. | A checked-out room stays unavailable until the authorised cleaner confirms readiness. |
| Next | The app already has My work, command search, workflow guides and role selection. Multiple starting points compete for attention. | Put one primary next action on Today. Search verbs and familiar terms such as change, float, checkout and issue ticket. A task in another role should ask for an explicit assignment switch. | The same task can be found from Today, Services, search and the guide. Never expose records from an inactive assignment. |

## Exceptions by destination

| Response | Destination | Affected assignments |
|---|---|---|
| 403 | `/ministry/devotee/rules` | Registry operator (Ministry), State oversight reader (Ministry), Catalogue reviewer (Ministry syn-dist-1), Catalogue reviewer (Ministry syn-dist-2), Department secretariat (Ministry), Hrice commissioner (Ministry) |
| 403 | `/ministry/governance` | Registry operator (Ministry), Registry approver (Ministry syn-dist-1), Registry approver (Ministry syn-dist-2) |
| 403 | `/ministry/hospitality/rules` | Ministry finance reviewer (Ministry), Registry operator (Ministry), State oversight reader (Ministry), Department secretariat (Ministry), Hrice commissioner (Ministry) |
| 403 | `/ministry/oversight/flags` | Registry operator (Ministry), Ministry auditor (Ministry), Registry approver (Ministry syn-dist-1), Registry approver (Ministry syn-dist-2), Inspector (Ministry syn-dist-1), Inspector (Ministry syn-dist-2) |
| 403 | `/ministry/oversight/rules` | Registry operator (Ministry), Ministry auditor (Ministry), State oversight reader (Ministry), Department secretariat (Ministry), Inspector (Ministry syn-dist-1), Inspector (Ministry syn-dist-2), Hrice commissioner (Ministry) |
| 404 | `/temple/catalogue/new` | Executive officer (Kabballamma) |
| 403 | `/temple/donations/ledger` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/estate` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/heritage` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/hospitality-accounts` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/hundi/valuables` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/institutions` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/rituals` | Auditor (Nanjungudu), Auditor (Kabballamma) |
| 403 | `/temple/sanitation` | Accountant (Nanjungudu), Asset custodian (Nanjungudu), Finance approver (Nanjungudu), Accountant (Kabballamma), Asset custodian (Kabballamma), Finance approver (Kabballamma) |
| 403 | `/temple/tenders` | Works contractor (Nanjungudu), Works contractor (Kabballamma) |

## Applying the design across services

Use the same questions on every screen. Where am I? What can I do? What comes next? What must happen first? Who can help? What confirms completion?

| Service area | Start with | End with |
|---|---|---|
| Tickets, tills, gate, refunds and devices | Sale or admission eligibility, cash readiness and equipment | Issued ticket, admission result, refund decision or handover receipt |
| Accommodation, prasada and hospitality accounts | Arrival, departure, meal demand or reconciliation due | Room ready, meal issued or balance reconciled |
| Donations, hundi and finance | Fund, collection method and required witnesses | Receipt, dual count and posting status |
| Procurement, stores, tenders and works | Request, budget and decision owner | Delivery, stock posting or certified completion |
| Assets, estate, heritage and institutions | Custody, validity, inspection or maintenance due | Verified return, renewal or signed completion |
| Rituals, festivals, amenities and sanitation | Calendar, assigned duty and readiness | Attendance, service completion or exception owner |
| Governance, grievances, oversight and audit | Due case, complaint, finding or evidence | Decision, response, independently verified closure or export |
| Staff, roles, policies and access | Current assignment, scope and authority | Effective assignment or independently approved change |
| Ministry registry, catalogue, districts and modules | Global queue then explicit temple selection for local work | Submitted, independently reviewed and effective states shown separately |

## Review the prototype

Open Workspace-preview.html. The four demos have independent sample states. No requests, cash movements or notifications are sent. Proposed contacts and district descriptions are illustrative. The count examples model a matching handover only. Real cash differences must continue to use the existing dispute and variance process.

1. As Deepa, try selling for cash before the till is ready. Find the supervisor, follow the sample handover, count the cash, print once and close the shift.
2. As Raghavendra, identify the responsible officer and follow up without performing the supervisor’s duty.
3. As Kavitha, check a guest in and out, then confirm what must happen before another guest arrives.
4. As Chandrashekar, compare the temples, open Kabballamma and simulate an incoming request. Verify that you cannot approve your own proposal.
5. Open UX audit to inspect any of the 106 assignments. Reset demo restores the initial sample.

Before rollout, rerun the full link matrix, verify negative permission tests, check keyboard and narrow screens, and observe first-time task completion when participants are available. Track first correct action, backtracking, requests for help and whether the person can explain the final status.
