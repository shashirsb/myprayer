# Temple approvals and Ministry submissions

The table below is a baseline from PR #47. It covers 109 review stages with temple roles in the workflow guide. The roles in the inventory reflect the previous permission templates. Each record can impose further restrictions. This document does not grant access.

## Staffing and rollout

The EO-final template applies to the Karnataka fixtures and assignments marked `eoFinal`. Existing grants remain unchanged until explicitly migrated. A template alone cannot grant decision authority. Each approval also requires a valid instrument, appropriate scope and an independent person.

The guide labels each action as Maker, Verifier, Approver, Executor or Reconciler. One person can hold several assignments. A person working at another temple cannot use those duties to skip local checks.

- For internal staff invitations, a maker with an active local temple sponsor assignment skips confirmation. The request records the skipped step without inventing a verifier. Vendor requests still need local confirmation.
- For scholarships, a combined assignment skips verification only if the applicable policy permits it. Required documents, award limits and the budget check still apply.
- Multiple temple sponsors see the same request. Only one confirmation can move it forward. The EO decides independently. A missing eligible approver puts the request into an exception state.
- The approval template covers tariff, policy, purchase, lease, refund, adjustment, contract payment and staff assignment permissions. A workflow with its own votes, evidence checks or Ministry reviews retains those checks.
- Since the roles and approvals simplification (owner's decision 2026-12-14, below), room block, reprint and admission exception decisions stay with the accommodation or ticketing supervisor, and the procurement sanctioner signs tender awards.

## Roles and approvals simplification (2026-12-14)

Pilot mapping, not confirmed by the department and not production policy. Proposal: <https://claude.ai/artifact/VaXLFhgkCb9TQZHKXGvHtS>.

| Id | Change | Holder now | Why |
| --- | --- | --- | --- |
| RS-1 | Device support retired | Ticketing supervisor registers counters, printers and gate devices | The counter staff and their supervisor look after their own devices. |
| RS-2 | Print operator retired | Cashier | The cashier already prints and requests reprints. |
| RS-3 | Donation counter worker retired | Cashier, at their own counter | One counter clerk takes tickets and donations. |
| RS-4 | Photo enrolment operator retired | Access administrator (staff.account.create already records the reference) | One small task. |
| RS-5 | Temple sponsor retired | Access administrator confirms; an internal hire needs the access administrator and the EO | The sponsor's check repeated the EO's. |
| RS-6 | Jurisdiction reviewer retired (Ministry) | Assistant commissioner | Its powers were a subset of the assistant commissioner's. |
| RS-7 | Ticket reprint and gate admission exception | Ticketing supervisor, not the EO | A devotee waits at the counter or gate. |
| RS-8 | Room block | Accommodation supervisor, not the EO | Day-to-day room operation. |
| RS-9 | Tender award signature | Procurement sanctioner, not the EO | The EO sanctions the estimate and a preparer may never sign the award, so an EO-only award could never be made. |

Retired roles are hidden from new grants and refused (`role_retired`); grants already issued keep working until they end. A grant never widens by itself, so people who gain a power get a fresh grant through propose and approve. The requester never decides, and every decision still needs a current authority instrument.

## Standing rule: the same person never approves their own work; it goes up to the EO (Shashi, 2026-12-14)

Applies to every module, now and in future. When the person who raises a request also holds the role that would check or approve it (a small temple where the counter clerk is also the ticketing supervisor, or the EO also holds the appointed-administrator role), the request skips their level and goes straight to the Executive Officer. Nothing is approved on their behalf: the record and the evidence log say it was passed up and why. Shashi accepted either an automatic approval at that level or direct routing; direct routing was chosen because it keeps the trail honest (no approval that nobody gave).

| Where | How it is applied | Record |
| --- | --- | --- |
| Supervisor decisions on staff work: ticket reprint, gate admission exception, room block (`src/escalation.ts`, `supervisorDecisions`) | The requester's own seats are checked when the request is made (`selfApprovals`). If they hold the decision, the request is stamped `escalation` and only the EO may decide it; otherwise only the supervisor may (the EO gets `supervisor_decides`, the supervisor gets `escalated_to_eo`). Pages tell the requester and the EO that it was passed up. | `escalation: {to: 'executive-officer', reason: 'requester_holds_approval'}`; the request event carries `escalatedTo`. |
| Workflow checks before an EO decision (`src/workflow-verification.ts`): every `verify.*` check, refunds included | A check whose only possible givers are the requester or the EO is not waited for: it is recorded as passed up and the EO decides. | `workflowCheck.state: 'combined'` with `reason: 'checker_is_eo'` or `'no_independent_checker'`; evidence `workflow.verification.combined`. |
| Online and counter refunds outside ticketing (`src/hospitality-payments.ts`, `src/refund-approvals.ts`) | Same as workflow checks. | The approval's `check.by` is `escalation:no_independent_checker`. |
| Roster confirmation (`src/access.ts`) | An access administrator who also confirms skips the confirmation for internal hires. | `verificationSkipped`, evidence reason `verification_skipped_combined_roles`. |

Separation of duties is never relaxed: the requester never decides, and every decision still needs a current authority instrument. Development testers (one login holding every role) are excluded so that tests exercise the normal path.

## Refunds: two levels where there are enough people (Shashi, 2026-12-14)

Every refund ends with the Executive Officer, because it pays money out. This holds at every temple that has an EO (`refundsEndWithEo`), whichever approval template its grants use: older-style temples, where an appointed administrator decides other matters, are included. Before the EO decides, a first-level check (`verify.refunds`) is given by a finance approver or an appointed administrator, never the requester. With nobody else able to check (a small temple, or the EO also holds the checking role), the refund passes straight to the EO under the rule above. `refund.approve` sits only with the EO: the finance approver's base template carries `verify.refunds` instead.

This covers ticket refunds (`src/refunds.ts`), held online room and meal refunds (`src/hospitality-payments.ts`), and counter, amenity, deposit and hall refunds (`src/refund-approvals.ts`). The checker sees the refund in the refunds queue and the verification queue, and the ritual cancellation notice (`refund_review`) goes to both levels. Existing grants keep their stored permission lists; a finance approver's old `refund.approve` grant no longer decides, because grants never widen past the role template. Reissue temple grants to give finance approvers `verify.refunds` and EOs `refund.approve`.


### Existing local Karnataka data

Run `node dev/migrate-karnataka-responsibilities.ts` inside the dedicated development staff container with the updated source available. The default run checks the existing synthetic accounts without writing. Add `--apply` to update the expected fixture assignments in a transaction and expire their sessions. Custom temple grants stop the migration for review. Credentials and transaction history stay unchanged. Production onboarding and legacy authority instruments require a separate cutover.

## Decision rules

1. The responsible team prepares the request. Keep the initiator’s identity across role switches.
2. Keep independent counts, inspection results, signatures, votes and certifications with the people who performed them. These checks do not transfer final approval authority.
3. The Executive Officer (EO) approves, returns or rejects a temple request. Return corrections to the preparer. Never send an approved request to another temple role for a second approval.
4. Only the EO sends temple proposals, formal responses and evidence to the Ministry. Preserve Ministry decisions, jurisdiction checks and authority limits. Ministry-originated orders remain Ministry records.
5. If the EO prepared a request that needs independent approval, prevent self-approval. Route to the authorised Ministry decision-maker where provided. Otherwise hold for an authorised resolution. Never fall back to a subordinate.
6. Return approved work to staff for execution, payment, printing or closeout. Do not treat execution as another approval.

## New local seva or darshan

The Ticketing Supervisor prepares the item and price. The EO reviews both and submits the approved version for Ministry catalogue review. The Ministry decision returns to the EO. Once approved, staff set slots and assign counters. A rate approval alone does not make the offering available for sale.

## Current review inventory and proposed routing

The last column is a design proposal. Validate mixed-purpose steps against their individual actions before changing permissions, especially where one role can witness a count or decide a discrepancy.

| Guide group | Workflow | Step | Current temple roles | Proposed handling |
| --- | --- | --- | --- | --- |
| accommodation | Housekeeping | Inspect | accommodation supervisor | Keep independent check. EO owns any final temple approval. |
| accommodation | Room block | Decision | accommodation supervisor | EO decides. Retain required specialist checks. |
| accommodation | Room deposit | Review deductions | accommodation supervisor | EO decides. Retain required specialist checks. |
| accommodation, prasada | Printed slip | Approve a reprint | ticketing supervisor, accommodation supervisor | EO decides. Retain required specialist checks. |
| accommodation, prasada, hospitality | Rate | Review | appointed administrator | EO decides. Retain required specialist checks. |
| amenities | Custody handover | Resolve disputes | module supervisor | EO decides. Retain required specialist checks. |
| amenities | Lost claim token | Verify claim | module supervisor | Keep independent check. EO owns any final temple approval. |
| amenities | Pilgrim service setup | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| amenities | Pilgrim visit | Review claim | module supervisor | EO decides. Retain required specialist checks. |
| amenities | Service fees | Review | appointed administrator | EO decides. Retain required specialist checks. |
| amenities | Unclaimed item | Review disposal | appointed administrator | EO decides. Retain required specialist checks. |
| assets | Asset disposal | Review | finance approver | EO decides. Retain required specialist checks. |
| assets | Asset evidence | Review retention | appointed administrator | Keep independent check. EO owns any final temple approval. |
| assets | Asset transfer | Review | finance approver | EO decides. Retain required specialist checks. |
| assets | Asset value | Review value | finance approver | EO decides. Retain required specialist checks. |
| assets | Asset | Verify | asset custodian, asset valuer | Keep independent check. EO owns any final temple approval. |
| assets | Repair | Sign off | works certifier | EO decides. Retain required specialist checks. |
| counter | Cash handover | Variance review if needed | finance approver | EO decides. Retain required specialist checks. |
| counter | Reprint | Decision | ticketing supervisor | EO decides. Retain required specialist checks. |
| devotee | Receipt template | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Encroachment | Resolve | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Lease closure | Review | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Lease renewal | Review | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Property auction | Award or cancel | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Property | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| estate | Rent revision | Review | appointed administrator | EO decides. Retain required specialist checks. |
| eticketing | Offering settings | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| eticketing, catalogue | Offering | Rate review | appointed administrator | EO decides. Retain required specialist checks. |
| festivals | Festival announcements | Review | executive officer, module supervisor | EO decides. Retain required specialist checks. |
| festivals | Festival calendar | Confirm | appointed administrator | EO decides. Retain required specialist checks. |
| festivals | Festival counter | Review | appointed administrator | EO decides. Retain required specialist checks. |
| festivals | Festival counter | Void decision | module supervisor | EO decides. Retain required specialist checks. |
| festivals | Festival review | Review | appointed administrator | EO decides. Retain required specialist checks. |
| festivals | Festival | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| funds | Count discrepancy | Review or recount | appointed administrator, executive officer, accountant, finance approver | EO decides. Retain required specialist checks. |
| funds | Donation certificate | Issue or decline | finance approver | EO decides. Retain required specialist checks. |
| funds | Donation | Review | finance approver | EO decides. Retain required specialist checks. |
| funds | Endowment | Decide | appointed administrator | EO decides. Retain required specialist checks. |
| funds | Hundi | Witness | appointed administrator, executive officer, accountant, finance approver | Keep independent check. EO owns any final temple approval. |
| funds | Receipt correction | Decision | finance approver | EO decides. Retain required specialist checks. |
| funds | Valuable disposal | Review | finance approver | EO decides. Retain required specialist checks. |
| funds | Valuables | Verification | auditor, asset custodian, asset valuer | Keep independent check. EO owns any final temple approval. |
| gate | Admission exception | Resolve held scan if needed | ticketing supervisor | EO decides. Retain required specialist checks. |
| gate | Admission exception | Review scan | ticketing supervisor | Keep independent check. EO owns any final temple approval. |
| governance | Committee meeting | Sign | committee chair, appointed administrator, trustee | Keep independent check. EO owns any final temple approval. |
| governance | Decision | Sign | committee chair, appointed administrator, trustee | Keep independent check. EO owns any final temple approval. |
| governance | Decision | Vote | committee member, committee chair, trustee | Keep independent check. EO owns any final temple approval. |
| governance | Inspection findings | Review closure | auditor | Keep independent check. EO owns any final temple approval. |
| grievances | Lost property | Review claim | helpdesk operator | EO decides. Retain required specialist checks. |
| grievances | Service recovery | Verify remedy | helpdesk operator | Keep independent check. EO owns any final temple approval. |
| grievances | Support restriction | Review | helpdesk operator | EO decides. Retain required specialist checks. |
| heritage | Heritage custody | Authorise | appointed administrator | EO decides. Retain required specialist checks. |
| heritage | Heritage discrepancy | Decision | finance approver | EO decides. Retain required specialist checks. |
| heritage | Heritage import | Review | asset custodian, asset valuer | EO decides. Retain required specialist checks. |
| heritage | Heritage incident | Close | finance approver | EO decides. Retain required specialist checks. |
| heritage | Heritage inspection | Countersign | appointed administrator | Keep independent check. EO owns any final temple approval. |
| heritage | Heritage insurance | Decision | finance approver | EO decides. Retain required specialist checks. |
| hospitality-accounts | Account mapping | Review | finance approver | EO decides. Retain required specialist checks. |
| hospitality-accounts, hospitality | Hospitality accounts | Resolve exceptions | finance approver | EO decides. Retain required specialist checks. |
| identity | Access review | Review | auditor, grant approver | EO decides. Retain required specialist checks. |
| identity | Delegation | Review | grant approver | EO decides. Retain required specialist checks. |
| identity | Officer succession | Review | grant approver | EO decides. Retain required specialist checks. |
| institutions | Affiliate listing | Review | appointed administrator | EO decides. Retain required specialist checks. |
| institutions | Animal register | Verify | appointed administrator | Keep independent check. EO owns any final temple approval. |
| institutions | Course certificate | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| institutions | Hall setup | Review | appointed administrator | EO decides. Retain required specialist checks. |
| institutions | Public card | Publish | appointed administrator, executive officer | EO decides. Retain required specialist checks. |
| institutions | Publication media | Review rights | appointed administrator | Keep independent check. EO owns any final temple approval. |
| institutions | Publication | Review | appointed administrator | EO decides. Retain required specialist checks. |
| institutions | Scholarship scheme | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| institutions | Scholarship | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| policies | Temple policy | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| refunds | Bank settlement | Confirm | accountant, finance approver | EO decides. Retain required specialist checks. |
| refunds | Refund | Decision | finance approver (checks) | EO decides at every temple. Retain required specialist checks. |
| rituals | Priest qualification | Verify | grant approver | Keep independent check. EO owns any final temple approval. |
| rituals | Ritual statement | Decision | finance approver | EO decides. Retain required specialist checks. |
| rituals | Service closure | Confirm | appointed administrator | EO decides. Retain required specialist checks. |
| sanitation | Cleaning contract | Review | appointed administrator | EO decides. Retain required specialist checks. |
| sanitation | Cleaning invoice | Decision | finance approver | EO decides. Retain required specialist checks. |
| sanitation | Cleaning round | Inspect | module supervisor, accommodation supervisor | Keep independent check. EO owns any final temple approval. |
| sanitation | Cleaning setup | Review | appointed administrator | EO decides. Retain required specialist checks. |
| staffing | Budget | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| staffing | Payroll exception | Resolve exception | appointed administrator | EO decides. Retain required specialist checks. |
| staffing | Payroll | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| stores | Invoice | Review | finance approver | EO decides. Retain required specialist checks. |
| stores | Purchase | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| stores | Purchase | Review | appointed administrator | EO decides. Retain required specialist checks. |
| stores | Stock count | Review | appointed administrator | EO decides. Retain required specialist checks. |
| stores | Stock quality | Quality check | kitchen lead | Keep independent check. EO owns any final temple approval. |
| stores | Supplies | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| stores | Vendor register | Verify | appointed administrator | Keep independent check. EO owns any final temple approval. |
| tenders | Bid evaluation | Finalise | evaluation panel member | Keep independent check. EO owns any final temple approval. |
| tenders | Concession | Award | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Contract | Close | works certifier | EO decides. Retain required specialist checks. |
| tenders | Contract | Execute | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Defect repair | Verify | works certifier | Keep independent check. EO owns any final temple approval. |
| tenders | Maintenance bill | Decision | finance approver | EO decides. Retain required specialist checks. |
| tenders | Maintenance bill | Verify | works certifier | Keep independent check. EO owns any final temple approval. |
| tenders | Maintenance rework | Accept | works certifier | EO decides. Retain required specialist checks. |
| tenders | Rate contract | Execute | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Tender challenge | Decision | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Tender | Award | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Tender | Sanction | appointed administrator | EO decides. Retain required specialist checks. |
| tenders | Vendor onboarding | Decision | appointed administrator | EO decides. Retain required specialist checks. |
| tenders | Works amendment | Review | procurement sanctioner | EO decides. Retain required specialist checks. |
| tenders | Works bill | Decision | finance approver | EO decides. Retain required specialist checks. |
| tenders | Works measurement | Check | works certifier | Keep independent check. EO owns any final temple approval. |
| tenders | Works milestone | Certify | works certifier | Keep independent check. EO owns any final temple approval. |
| users, identity | Staff access | Decision | grant approver | EO decides. Retain required specialist checks. |

## ML-1 One Ministry officer (Shashi, 2026-12-15)

While only a few temples use MyPrayer, the Ministry has one officer: the
District Commissioner (the `deputy-commissioner` seat, shown as "District
Commissioner"). There is no cascading Ministry approval. This is the
default behaviour: no script, setting or data change is needed.

- The DC's seat holds every Ministry permission except committee case votes
  and signatures (`src/ministry-line.ts`, `roles.ts` template).
- Every other Ministry seat holds nothing while DC-only applies. Its account
  and stored grant are kept untouched.
- Everything that needed a Ministry proposer, reviewer or approver goes to the
  DC, who approves alone. The "a different officer must approve" and case
  binding checks are waived for the sole officer only. He still decides only
  under a current authority instrument of his own.
- The DC has one page, "Waiting for my approval" (`/ministry/approvals`):
  module requests and changes, e-ticketing requests and registry changes,
  donations switch-on, first hires and offering reviews.
- Cascading approval comes back only when someone switches it on:
  `MYPRAYER_MINISTRY_APPROVALS=cascade`. Every stored grant then works as
  before. The test suite and CI journeys run in cascade mode, since they
  exercise the multi-officer flows; `test/ministry-line.test.ts` covers the
  default.

## CM-1 Closed modules show no sub-menus

A temple module that is not open shows one sidebar line with a "Not open" tag
and no sub-menus (`temple.ts` closeModules). The line opens the module's own
page, which says how to open it. E-ticketing keeps its setup pages while it is
being set up; Counter and Gate show "Not open" until ticketing is live.

## MA-1 One administrator per module (Shashi, 2026-12-18)

**Roles.** Each module has one administrator role (e-ticket administrator, hundi administrator, accommodation administrator, and so on; the list is `moduleAdministrators` in `server/src/module-administrators.ts`). The administrator creates, changes, deletes and sets up everything in that module and puts workers on the work. Workers only do the work. The supervisor-type roles an administrator replaces (ticketing supervisor, accommodation supervisor, module supervisor, maintenance supervisor, ritual lead, grievance officer, procurement officer, evaluation panel member, finance approver, asset valuer, works certifier, access administrator) are retired: no new grants, and grants that already exist keep working until they are reissued. At a small temple one person can hold several administrator roles.

**Opening or closing a module.** Three steps, nothing else:

1. The module's administrator asks (Modules page). An administrator can ask only for their own module. The EO may also ask.
2. The Executive Officer approves or sends it back. When the EO asked, this step is skipped (same-person rule).
3. The District Commissioner approves (ML-1; under `MYPRAYER_MINISTRY_APPROVALS=cascade` the Ministry operator forwards and an approver decides). The approval opens or closes the module. There is no separate switch-on.

This applies to the registry modules, e-tickets and donations/hundi alike. The Ministry's own "propose a module change" forms are hidden unless cascade is on. Workflows inside a module (hundi counting and corrections, refunds, prices, purchases...) keep their own approvals.

**E-tickets.** The e-ticket administrator creates a counter and puts a worker on it on one page (`/temple/counters`). No opening cash (till), no device set-up: outside production a new counter gets the built-in test printer. A cash sale no longer needs an open till (`counter_till.requireOpenTillForCash` defaults to false). When the worker closes the counter they enter the cash they counted; the administrator counts it again and confirms. A difference goes to the EO.

## UR-1 Users & Roles: own roles, EO edits, removals (Shashi, 2026-12-18)

- **UR-1 Own roles.** Anyone who can propose roles (staff administrator / access administrator) may change their own roles. Adding a role to oneself is a normal request that the Executive Officer approves; it is marked "Changing their own roles" on the EO's card. Nobody can change their own Executive Officer seat, and a person cannot remove the role they are signed in with (`own_active_role`).
- **UR-2 EO edits.** The temple Executive Officer can add people, add roles and remove roles directly. Because the EO is the final approver, an EO's change is granted at once (recorded with reason `eo_direct`). The EO's own EO role stays with the Ministry.
- **UR-3 Removals are immediate.** Removing a role or a person needs no approval; it ends the assignment and signs the person out (reason `role_change` / `offboarding`). History is kept.
- **UR-4 One page.** Users & Roles (/temple/users) is the single place to find, add, change and remove people; Add a person creates the account and sends the first roles in one step. Staff & Budgets (/temple/staffing) shows the contract-labour budget first, then tabs for contract workers, temple staff, pay and attendance, and history. Daily rates are entered as rows.

## PH-1 Staff photo upload (Shashi, 2026-12-19, decision card "Add photo upload")

- The cashier face check before printing needs a reference photo. Until now the app only recorded a reference number from an outside photo desk, once.
- Now the Staff administrator (anyone with `staff.account.create`, the EO included) uploads a person's photo on Add a person or on the person's page in Users & Roles. Never their own photo.
- Replacing a photo needs a reason (3 to 250 characters). The old photo stops working at once (sessions tied to it must sign in again); both photos stay stored, and the change is audited (`photo_enrollment_uploaded`, `photo_enrollment_replaced`).
- JPEG only, up to 2 MB after the page shrinks it to 720 pixels; on the local camera stack the same face model checks there is exactly one face before saving.
- Photos are kept in `staff_photo_references` (database), used only for the face check. Only the local camera stack (`PHOTO_MODE=opencv`) offers upload; where an outside photo service keeps photos, upload is refused (`photo_upload_unavailable`) and that service's own enrolment step must be added before release.
- The retired Photo Enrollment Operator role stays retired; messages that named it now name the Staff administrator.

## CR-1 Counters: pause and remove (Shashi, 2026-12-19)

Mockup approved 2026-12-19 ("go ahead", covering the backend changes): https://claude.ai/artifact/GnXqWXRhuQEgMtBTKPiJJn

- One Counters page (`/temple/counters`) with a panel per counter: worker, what it sells, printer, pause or remove. Printers and gate phones stay on `/temple/devices` (tabs). `/temple/counter/tickets` keeps working.
- Pause (`/v1/devices/status`, counter → disabled) is refused with `sale_waiting` while a sale started by someone stationed at the counter is active and unexpired.
- Remove (`/v1/devices/counters/remove`, `device.manage`, reason 5–300): refused with `sale_waiting`, `cash_not_handed_over` (a till of the counter is still open: issued, open or closing) or `worker_on_counter` (an active assignment is stationed there). The record stays (status disabled, `removedAt/By/Reason`), so printing and selling keep refusing it; it leaves every list, cannot be re-enabled, given tickets or registered again (`counter_removed`, `device_exists`). Evidence: `ticketing.device.counter.remove`.
- Cash handover (`/temple/counter/tills`): one card per till with its steps; same forms and rules.

## CR-2 — Cashier's own sales and drawer amount (Shashi, 2026-12-19)

- The cashier sees their own sales at their own counter since they opened their till (or, with no till, since their last close): per ticket (sales, people, amount), refunds, by payment (cash, UPI, card) and the total.
- The cash that should be in the drawer is shown to the cashier before counting: starting cash + cash sales − cash refunds, the same ledger entries the close uses (Shashi chose "Show amounts and drawer total").
- The receiving administrator still counts blind; variance rules, tolerance and finance approval are unchanged.
- Shown on the sell screen ("My sales" button) and beside the close count (/temple/counter/work?close=1), with a live "You counted ₹X / it should be ₹Y" line. Read-only; audit event `ticketing.sales.summary`.

## CR-3 — Cash taken before the till opened (Shashi, 2026-12-19, "Include it, on its own line")

- Cash a cashier takes at their counter without a till (before their till is opened) goes into the same drawer. My sales shows it on its own line ("Cash taken before the till opened"), and "Should be in the drawer" includes it.
- The till close expects it too: expected = starting cash + cash taken into the till − cash refunds + cash taken without a till at this counter since the cashier's last close. The close records it (cashBeforeTillMinor, cashBeforeTill) and the Cash handover card shows it. The close moves "last close" forward, so it is never counted twice.

## CR-1b — Remove takes the counter's workers off (Shashi, 2026-12-19)

- Remove counter no longer refuses because a worker is stationed there. Once nothing else blocks it (no sale waiting for payment, the day's cash handed over), each cashier or gate worker at that counter keeps their role but is taken off the counter (their counter assignment ends, an identical one with no counter starts) and is signed out. Same permission as Remove (device.manage); evidenced per worker.

## EP-1 — Error pop-up instead of raw error text (Shashi, 2026-12-19)

- When the browser itself opens an address that answers with an error (a link, a form sent without the page script, a typed address), the staff site answers with a small page: a pop-up in plain words, a "Go back" button (to the page the person came from) or "Sign in" when the sign-in ended, and the error reference in small print. Scripts (fetch) still receive the same JSON; status codes, refusals and audit are unchanged.

## PR-1 — Printers and Gate phones tabs; Remove printer (Shashi, 2026-12-19; mockup https://claude.ai/artifact/B1NqgeovM5Nke4dsL38Pas approved "go ahead and implement")

- The Devices page is replaced by two tabs of Counters: Printers (/temple/counters?tab=printers, ?printer=<id> opens a panel) and Gate phones (?tab=gates, &add=1 to add, &phone=<id> to open). /temple/devices redirects there; /temple/devices?classic=1 keeps the old list. Same endpoints and rules for every existing form.
- New: POST /v1/devices/printers/remove (device.manage, reason 5–300). Refused while tickets wait to print on it (print agent queue: queued, leased or dispatching) with print_jobs_waiting, and for a removed printer (printer_removed). A printer at a counter is taken off it. The record stays (disabled + removedAt): it cannot be re-enabled, moved or registered again; tickets already printed keep its name. Evidence: ticketing.device.printer.remove.
- Gate phones: Remove phone = the existing revoke; Cancel code = the existing code cancel; the phone changes its own key (no admin button).

## OM-1 · One menu for all jobs, no role switching (Shashi, 2026-12-19)

- A person no longer switches between their jobs. All their open assignments at one place (same temple or Ministry office, same district) are
  joined: sign-in starts work at once, and the menu, search and pages show what all those jobs allow.
- Authorization (Shashi's decision card, 2026-12-19: "any job may act"): each action is still decided as exactly one assignment, the first of
  the person's joined assignments that may do it (`access.authorize`, and `roleDecision` on the working seat from `access.activeActor`, which
  carries the others). Station, case, work-order and authority-instrument bindings stay per assignment. The audit for `authorize` names the
  assignment that acted.
- Unchanged person checks: nobody decides their own request (initiator), the same-person rule escalates to the EO, a hundi witness is never the
  counter, refunds keep two levels.
- Kept apart: two counters or gates (the person picks one at sign-in) and two places (a temple and the Ministry: a place picker in the jobs card).
- Off for development testers and the demo's persona fixtures (`joinSeats: false`, `MYPRAYER_JOIN_SEATS=1` turns it on in the demo).

## ED-1 · Only the EO approves reprints, gate exceptions and room blocks (Shashi, 2026-12-19)

Shashi, 2026-12-19 19:30 IST: "only EO can do this work". At an EO-final temple, `ticket.reprint.approve`, `admission.exception.approve`
and `room.block.approve` are the Executive Officer's alone, for every request, escalated or not. This replaces the 2026-12-14 rule
(RS-7..RS-9) under which the supervisor or module administrator on the spot decided them and the EO decided only same-person escalations.

- `src/roles.ts` template: at an EO-final temple no role but the EO holds the three decisions (the ticketing and accommodation
  supervisors and administrators lose them, so they see no approve buttons, no Reprints page and no Gate exceptions page).
- `src/escalation.ts` `escalationRefusal`: the EO decides ordinary requests too; anyone else at an EO-final temple is refused
  (`escalated_to_eo`). `selfApprovals` finds nothing below the EO, so no new request carries an escalation stamp; older stamped records still go to the EO.
- Unchanged: the requester never decides their own request; the EO still needs a current authority instrument for each decision.
  A temple that is not EO-final keeps its supervisor deciding.


## RS-1 · The person who gave a repair out does not sign it off (Shashi, 20 Dec 2026)

Decided on the decision card "Who signs off a repair that Lakshmi gave to a worker?" in the thread "Redesign Assets and maintenance": **send sign-off to the EO**.

- A maintenance repair (work order) is signed off by someone who neither did the repair nor gave it to the worker (`src/assets.ts` signOff refuses `assigner_sign_off_goes_to_eo`, 403, before and inside the transaction).
- The Executive Officer is exempt from that refusal and, at EO-final temples, holds `work.order.certify` (`src/roles.ts`, EO template), so a small temple where the maintenance administrator is also the works certifier still closes its repairs: the EO signs off.
- The repair page names who signs off: a works certifier who is neither the worker nor the giver, else the Executive Officer (`src/assets-path.ts` repairStops).
- Seats granted before this change keep their stored permission list. `dev/grant-eo-repair-signoff.ts` (laptop only, dry run by default) adds the permission and an authority instrument copied from the department order already recorded on the EO seat; it never invents an order.
- Tests: `test/assets-eo-signoff.test.ts`; the assets role contract was re-recorded for this change (EO-final gains the sign-off form on a repaired work order).


## PB-1 · The EO approves budgets, contract-labour budgets and payroll, at every temple (Shashi, 20 Dec 2026)

Asked: "Should budget and payroll be approved by the EO, like assets?" Answer: **yes, everything** (10:33 and 10:56, the second time "Fix everything").

- Two staffing-only permissions replace `policy.propose` / `policy.approve` for this module (`src/staffing.ts` `staffingPermissions`), so policies, ticket rules and receipt templates keep their approvers:
  - `staff.budget.approve` (an authority action with an authority instrument): the EO approves the annual staff budget, the contract-labour budget and every payroll period, at EO-final temples and at the older two-level temples. The appointed administrator no longer approves them.
  - `staff.budget.propose`: the appointed administrator proposes the annual and the contract-labour budget (at both kinds of temple, so the EO never approves their own proposal). The accountant still proposes payroll (`finance.reconcile`). The EO no longer proposes budgets.
- Same-person rule unchanged: a proposer never approves their own proposal; the EO needs a current authority instrument for `staff.budget.approve`.
- Pages: the EO gets "Needs your decision" cards (budget, contract-labour budget, payroll) and the decide forms; preparers see "Waiting for approval" naming the EO; the set-up path's last step names the administrator as proposer and the EO as approver.
- Contract check (`test/fixtures/governance-ui-contract.json`, re-recorded once for this change): the EO gains the budget, payroll and payroll-file decisions and loses the "propose a budget" cards; the administrator loses those decisions and gains the proposal; no other role changes; no page changes status except the payroll item pages (the EO now opens them, the administrator no longer does).
- Laptop: `dev/grant-eo-budget-approval.ts` (dry run by default) adds `staff.budget.approve` and its authority instrument (copied from the EO seat's `policy.approve` order) to live EO seats, and `staff.budget.propose` to live appointed-administrator seats of synthetic people. Seats granted before this change keep their stored permission list.
- Tests: `test/staffing-eo-approval.test.ts` (EO-final temple), `test/staffing.test.ts` (two-level temple), `test/approvals-visible-C.test.ts`.

## E2-1 · Large works go to the EO; challenges, rate contracts, invoice exceptions; closing the temple to rituals (Shashi, 20 Dec 2026)

Approved by the owner: "Should large works above 50,000 go to EO? Yes." and "Fix everything."

- **Above the limit (all roles with the ₹50,000 limit).** A role whose limit is below an item's amount is no longer shown an Approve/Certify control for it. Its item page and module page say, in plain words, "This is above your approval limit. The Executive Officer decides it." (`src/above-limit.ts`), and it is left out of that role's bell. Covers works milestones, measurements, running bills, contract changes, the execution and completion of a contract, tender sanction and award, maintenance bills, procurement budgets, indents, orders and invoices, asset valuations, disposals and temple transfers, hospitality and ritual rates, priest statements, hall and scheme decisions. The service checks are unchanged; no limit is raised or removed and the requester never decides their own request. Assets still let the lower role send an item back (reject needs the power, not the amount).
- **Award challenges and rate contracts** now have a decision page (`/temple/tender-market/challenge/<id>`, `/temple/tender-market/rate-contract/<id>`), are listed on the tender market page and in the EO's bell and work list. At a one-line temple (AL-1) the EO who sanctioned or signed the tender may decide a challenge on it (`challengeConflict`, `src/tenders-controls.ts`); whoever prepared the tender is always refused, and elsewhere independence is unchanged (`decider_not_independent`).
- **Invoice exceptions** (a bill that does not match the order and the goods received) can be accepted (with a reason) or rejected through `POST /v1/procurement/invoices/exceptions/decide` and a form on the invoices page. The recorder never decides it; the amount limit applies; the decision records which exceptions were accepted; evidence `procurement.invoice.exception.approve|reject`. The ordinary decision still refuses an exception (`invoice_has_exceptions`).
- **Closing the temple to rituals for part of a day** (the part-day closure windows of ritual operations) is proposed by anyone who holds the power to configure it (the module supervisor) and takes effect only when the Executive Officer approves it (`POST /v1/ritual-ops/windows/decide`, item page `/temple/ritual-operations/windows/<id>`, bell). The proposer never decides; scheduled rituals and hall programmes in the time are checked again at approval; the EO's own closure is in force at once. A direct cancel of a single booked ritual instance and whole-day blackouts are unchanged. (Closing ticketing, "Service closure" in the table above, was already the EO's to confirm.)
