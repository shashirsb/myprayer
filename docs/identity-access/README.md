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
