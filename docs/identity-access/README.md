# Identity & Access (module 1)

Owns: staff identities and enrollment, credentials and OTP delivery, sessions, roles and assignments, server-side authorization policy,
access audit events, and the shared live-camera face/liveness verification capability. Existing routes and file names (`/v1/password`,
`/staff/sign-in`, `server/src/access.ts`) are unchanged.

## Sign-in flow (built and tested; inactive outside development until cutover)
First factor, any of three entries, then mandatory live face check. No authenticated session exists before both succeed.

| Entry | Routes | Notes |
|---|---|---|
| username + password | `POST /v1/password` | scrypt hash, throttled |
| username + OTP | `POST /v1/otp/request {login}` then `/v1/otp/verify` | code goes to the account's registered phone only |
| phone + OTP | `POST /v1/otp/request {phone}` then `/v1/otp/verify` | E.164; lookup by HMAC digest; same response for unknown numbers |

Then `POST /v1/photo/complete` (liveness + match against enrolled reference), then explicit `POST /v1/assignment`. Authorization
(`access.authorize`) is a separate server-side decision on effective role, assignment and temple/jurisdiction scope.
Audit records the entry method, outcomes, assignment snapshot and decisions; never OTPs, passwords, video or biometric material
(enforced by the evidence redaction guard and tested).

## Activation control
* Outside `MYPRAYER_ENVIRONMENT=development`, every sign-in and protected route fails closed with `503 full_authentication_not_enabled`
  unless `MYPRAYER_FULL_AUTH=enabled`. Do not set it before owner-approved cutover.
* `MYPRAYER_DEMO_MODE` and `MYPRAYER_DEV_SHARED_LOGIN` make startup refuse in any non-development environment (`src/mode.ts`).

## Development shortcut (until cutover)
`MYPRAYER_DEV_SHARED_LOGIN=enabled` (development only) enables `POST /v1/dev/sign-in`: the shared test operator signs in with username and
password only, no OTP or camera, then must still select a role explicitly; RBAC applies unchanged. Evidence records `dev_shortcut`.
Test-operator accounts are ineligible for the full flow outside development. Local demo: `cd server && MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development npm run demo`.

## Shared face/liveness step-up
Other modules (e.g. counter printing) call `access.requireFreshVerification(session, purpose, maxAgeSeconds)`; the client obtains it via
`POST /v1/step-up/start` and `/v1/step-up/complete` with the same camera capture. Verification is bound to the purpose and a time window,
challenges are single-use, a store that cannot record it fails closed, and dev-shortcut sessions pass only by an explicit bypass.

## Lifecycle (built, locally tested with synthetic data; see `blueprint-cross-check.md`)
| Capability | API / method | Who may use it | Evidence |
|---|---|---|---|
| End another person's sessions (counter handover, transfer, offboarding, suspension) | `POST /v1/lifecycle/end-sessions`, `lifecycle.endSessions` | `staff.session.end` at that institution/station; target must hold an assignment there; not self | `sessions_ended` with reason and subject; denials evidenced |
| Revoke an assignment before its date | `POST /v1/lifecycle/revoke-assignment` | `staff.offboard` at that institution; not self | `assignment_revoked`; sessions ended |
| Acting officer (delegation) | `POST /v1/lifecycle/delegate`, `/revoke-delegation` | holder of the duties; strict subset, same scope, explicit end date, no re-delegation; decision powers need a delegable authority instrument | `delegation_granted` / `delegation_revoked`; denials as `delegation` |
| Small-temple remote approval | `Authority.institutions` on the instrument | named approver; decisions only, never operations, never own request | `authorize:*` with `reason: remote_approval` |
| Contractor linkage | `Assignment.contract` (vendor, roster entry, sponsor, end date, roster flag, duties) | enforced on every check | denial reason `contract_ended` |
| Station-bound print verification | `access.requirePrintVerification(session, station)` | counter print flow (a later module) | `step_up` events |

| Roster workflow (blueprint s.2, s.3) | `POST /v1/roster/propose`, `confirm`, `approve`, `reject`, `reroute`, `withdraw` | vendor sponsor (own contract only, no privileged powers) or clerk proposes; temple sponsor confirms duties; grant approver with a current instrument decides; three different people | `roster_proposed`, `roster_confirmed`, `roster_approved`, `roster_rejected`, `roster_routed`; retries by key write nothing twice |
| Exception routing (s.3) | on confirm / `reroute` | when no approver can decide, the request is `exception`, owned by the temple operating head, or the department authority register if none; nothing is granted | `approval_exception` (pending) |
| Roster import evidence | `src/roster-import.ts`, called by `provision-staff.ts` | trusted operator | `roster_import` per assignment, once, re-runnable |
| Assignment expiry evidence | `access.sweepExpired()` (every 60 s in `main.ts`) | system | `assignment_expired` once per ended assignment (date or contract end) |
| Idle session expiry | `MYPRAYER_IDLE_SECONDS` (30-86400; unset = off) | every request | `session_idle_expired` once per session |

Session invalidation is by epoch: ending sessions raises the account's epoch and every older session fails with 401 `session_ended`.
Policy values are unset or non-granting by default and reported in the audit pack (`policyDecisions`): `MYPRAYER_IDLE_SECONDS` and `maxDelegationDays` are unset until an operator configures them (a configured value is in force but not governance-approved; the proposed 900 s and 90 days are never applied automatically); the exception-owner fallback and the single-step end-session/offboarding permissions are engineering defaults awaiting governance approval.
Genuinely unresolved (blueprint silent): see `blueprint-cross-check.md`, "Unresolved decisions". Not built: an approval chain for offboarding or delegation (the blueprint defines none), reassigning pending work on officer replacement (needs the work modules).

## RBAC acceptance

The role-by-role, account-by-account matrix (every role, every catalog permission, scope, approval, grant/revoke/expiry, tester switching, direct URL/API) is `server/test/rbac-matrix.test.ts`; results, the account-level HTTP coverage, the blueprint-position reconciliation and the browser selector coverage (`server/dev/browser/roster-ui.mjs`, all 143 assignments of the synthetic roster) are in `rbac-acceptance-matrix.md`.

## Needs a real camera and enrolment before cutover (not testable in this sandbox)
1. Real enrolled staff reference images and the production verifier model on the target host.
2. Live camera sign-in on target browsers/devices, including low light, glasses and masks, with measured false accept/reject rates.
3. Presentation-attack testing (printed photo, screen replay) against the liveness check.
4. Step-up from a real counter terminal, including the print flow.
5. Re-enrolment and revocation procedure with named operators.

## End-of-project cutover checklist (owner decides each)
1. All modules complete; exact-commit local full-stack evidence and CI green; post-build review finished.
2. SMS/OTP delivery provider chosen, integrated and tested (none is integrated: OTP requests return 503 without one).
3. Staff enrolment and individual operator accounts loaded; shared test account removed from the production database.
4. HTTPS origin live; `MYPRAYER_DEV_SHARED_LOGIN` and `MYPRAYER_DEMO_MODE` unset; `MYPRAYER_FULL_AUTH=enabled` set by the owner.
5. Real-camera items above passed; evidence chain verified (`node src/verify-evidence.ts`); ClickHouse forwarding configured and reconciled.
6. Rollback tested; owner approves the one merge and deploy.

## Local validation and the pending packaged run
Local: `cd server && npm run check && npm test` (71 passing, 0 failing; 14 further `todo` placeholders for later modules are not counted), browser suites `server/dev/browser/test-ui.mjs` (8 checks; since the layout redesign it runs the maintained drawer checks from `deploy/wave2/test-ui.mjs`) and `lifecycle-ui.mjs` (3 checks; starts its own demo on port 8091), run with puppeteer-core and `CHROME_BIN`.
Pending, needs a Docker-capable machine: the packaged MongoDB + ClickHouse run (`bash deploy/wave2/test-stack.sh`, which sources `extended-checks.sh`). It now includes `server/dev/packaged-lifecycle.ts` against the real MongoDB (evidence contention, idempotent `addAssignment`, raced roster propose/confirm/approve, exception routing, once-only expiry and idle events, roster-import evidence) before the ClickHouse retry, drain, duplicate and reconciliation steps, which then carry those events.
Operating notes for the ClickHouse mart: `docs/identity-access/clickhouse-operations.md`.
