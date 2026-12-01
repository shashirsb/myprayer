# Roles blueprint cross-check (Identity & Access)

Reference: *Pray | Roles and Responsibilities Blueprint*, 25 November 2026 (attached by the project owner; section numbers below are its own),
and the *Master Product and Build Blueprint*. Roles, limits and routes in both are illustrative; nothing here is a confirmed legal position.
Status words: **works** = implemented and unit-tested with synthetic data in memory stores; **partial**; **not built**; **open** = needs a decision.
No packaged MongoDB/ClickHouse run has happened, so none of these is "validated" yet.

## Flows asked about
| Flow | Status | What actually works | Not covered / open |
|---|---|---|---|
| Counter handover (s.2, acceptance "supervisor hands over the counter") | works | Supervisor with `staff.session.end` at the temple/station ends the outgoing worker's sessions; outgoing worker's next call is 401; incoming worker signs in fresh; other temple, cashier, self, unassigned targets refused; all evidenced | Print verification invalidation is by session end only; the counter print module is not built |
| Session invalidation (staff transfer, offboarding, suspension, revocation) | works | Epoch check on every request; `revokeAssignment` ends sessions; roster-flag or contract-end denies on next use with the reason recorded | Idle expiry and passive-expiry events not built |
| Delegation / acting officer (s.1 Administrator, s.4 Authority) | works, policy open | Strict subset of own duties, same scope, explicit end date within delegator's own end, delegable instrument for decision powers, no re-delegation, per-delegate limits travel with instrument, revocation by delegator or offboarding holder, expiry automatic | Maximum duration **not assumed** (option unset); approval chain for delegations; who may delegate which decisions; handover of pending work (s.3 "Officer replacement reassigns pending work") |
| Small-temple remote approval (s.2, acceptance "no onsite independent approver") | works | Instrument naming other institutions allows approvals only there, within limit, not own request, expiry honoured, no operations | Routing a case to a pending exception owner when no approver resolves (s.3) not built |
| Dual control (s.3) | works | Compared by person ID; requires current authority instrument with amount limit | Production limits unconfirmed (s.6) |
| Contractor linkage and roster workflow (s.2, s.3 "Invite staff or contractor") | works | Vendor sponsor proposes only on its own contract and never privileged powers; temple sponsor confirms; grant approver (current instrument) authorises; three different people; retries idempotent; vendor withdraws own workers; roster flag/contract end stops access; renewal is a new reviewed request | Production role names and who counts as "temple sponsor" are mapped to `temple-sponsor` / `vendor-roster-sponsor` templates, an engineering assumption |
| Exception routing (s.3 "remains pending with an exception owner") | works | Unresolvable approvals stay `exception`, owner = temple operating head or the department authority register; re-route when an approver appears | Owner designation rule is an assumption |
| Roster import, assignment expiry and idle expiry evidence | works | `roster_import`, `assignment_expired`, `session_idle_expired`, each once, retry-safe | Real MongoDB behaviour of the once-only marks is unverified |
| Counter verification (s.5 item 3) | partial | Station- and session-bound freshness check | Needs a real camera, recovery to named supervisor, per-action challenge policy |
| Super test user (s.1) | works | No role until explicit selection; every role from synthetic assignments; audit actor stays the test user | Full camera auth deferred to project-end cutover by owner decision |
| Committee term end / administrator appointment (acceptance) | not built | Role `appointed-administrator` exists | Order-scoped governance workflow belongs to a later module |
| Missing or contradictory pilot authority (acceptance) | partial | Decisions without a valid instrument are denied | Department authority register gap view not built |

## Role templates (s.4) vs `server/src/roles.ts`

Full role-by-role acceptance results, and the classification of the five blueprint positions with no dedicated role (one alias to confirm, four future-module), are in `rbac-acceptance-matrix.md`.
Templates present for state oversight reader, jurisdiction reviewer, sanctioner, governing-body member (committee/parishat/trustee), auditor, temple operating head
(executive officer), access administrator, module supervisors, cashier, print operator, gate verifier, accountant and service workers, with separate action permissions
(`ticket.print`, `ticket.reprint.approve`, `admission.redeem`, `refund.approve`). Seeded temporary and vendor roles carry expiry in the synthetic roster. Job titles grant nothing.

## Policy state: what is configured, what is an engineering default, what awaits governance
The audit pack carries `policyDecisions` with the same vocabulary. Nothing below grants authority by default; where a policy or approver is missing, the item stays pending.

| Item | State | In force today | Proposed (not applied) | Blueprint reference |
|---|---|---|---|---|
| Idle session timeout | **unset** unless an operator configures `MYPRAYER_IDLE_SECONDS`; a configured value is *configured, not approved* | no idle limit (sessions end at their 4-hour lifetime) | 900 seconds | s.5 item 3 (silent) |
| Maximum acting-assignment length | **unset** unless `maxDelegationDays` is configured | bounded by the delegator's end date and the instrument validity | 90 days | s.1, s.4, s.6 (silent) |
| Exception owner when no approver resolves | **engineering default** (fallback) | request stays pending, nothing granted; owner is the holder of `temple.operations.read`, else the department authority register | none | s.3 "exception owner" (no rule given) |
| Session end and offboarding by single permission (`staff.session.end`, `staff.offboard`) | **engineering default** | in force, evidenced | none | s.2 admin row, s.3 (no approval step defined) |
| Approval chain for offboarding or delegation | **awaiting governance decision** | not built | none | s.2, s.3 |
| Roster role designations (`temple-sponsor`, `vendor-roster-sponsor`) | engineering mapping | in force | none | s.2 contracted work, s.3 |
| Recovery after a failed camera check | awaiting governance decision; needs the real-camera work | printing stays locked | named supervisor re-verifies | s.5 item 3 |
| Officer replacement reassigns pending work | awaiting the work modules | not built | belongs to the modules that own work items | s.3 last paragraph |

Scale note: the approver lookup reads at most 500 candidate accounts per query. If it ever truncated, the effect is a request routed to the fallback exception owner (pending, nothing granted), never a grant. Revisit with real roster sizes.
