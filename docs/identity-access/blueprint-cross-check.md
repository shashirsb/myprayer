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
| Contractor linkage (s.2) | partial | Roster flag, vendor, sponsor and end date stop access immediately | Vendor/temple supervisor/administrator workflows; renewal as reviewed assignment |
| Counter verification (s.5 item 3) | partial | Station- and session-bound freshness check | Needs a real camera, recovery to named supervisor, per-action challenge policy |
| Super test user (s.1) | works | No role until explicit selection; every role from synthetic assignments; audit actor stays the test user | Full camera auth deferred to project-end cutover by owner decision |
| Committee term end / administrator appointment (acceptance) | not built | Role `appointed-administrator` exists | Order-scoped governance workflow belongs to a later module |
| Missing or contradictory pilot authority (acceptance) | partial | Decisions without a valid instrument are denied | Department authority register gap view not built |

## Role templates (s.4) vs `server/src/roles.ts`
Templates present for state oversight reader, jurisdiction reviewer, sanctioner, governing-body member (committee/parishat/trustee), auditor, temple operating head
(executive officer), access administrator, module supervisors, cashier, print operator, gate verifier, accountant and service workers, with separate action permissions
(`ticket.print`, `ticket.reprint.approve`, `admission.redeem`, `refund.approve`). Seeded temporary and vendor roles carry expiry in the synthetic roster. Job titles grant nothing.

## Open questions for the original blueprint owners
1. Maximum acting-assignment length and who approves a delegation.
2. Offboarding steps and who may end sessions, by role.
3. Idle session timeout and recovery path after a failed camera check.
4. Contractor roster: who proposes, confirms and renews, and the evidence required.
5. Exception owner when no authorised decision-maker resolves.
