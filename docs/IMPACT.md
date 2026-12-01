# Impact report: Identity & Access milestone (draft PR #8) — 2026-11-30

No government compliance, pilot readiness or production claim is made. Formal court-order verification, departmental confirmation and review of
release evidence are post-build activities (owner decision of 2026-11-30).

## What exists and is locally tested
* Three first-factor entries (username+password, username+OTP, phone+OTP) each followed by mandatory live face/liveness verification; no session before both.
* Server-side authorization on effective role, assignment and temple/jurisdiction scope; explicit role selection; separation of duties.
* Activation control: outside development everything fails closed until `MYPRAYER_FULL_AUTH=enabled`; demo mode and the shared dev login refuse to start elsewhere.
* Development shortcut (shared test login, no OTP/camera) for isolated development only.
* Shared step-up verification other modules can require for sensitive actions (e.g. counter print).
* Hash-chained evidence log with redaction guard, durable Mongo store, atomic event+outbox record, retrying forwarder and mart reconciliation, scoped audit read/export evidenced as access, drawer drill-down.
* Obligations register v0.3.1 (34 items, all pending post-build review); ticketing journey acceptance spec (14 TODO items); release workflow and benchmark prepared, inactive.

## Not done / not verified
* Real camera and enrolment testing, OTP delivery provider, real ClickHouse and real MongoDB behaviour (sandbox cannot reach them; CI is the evidence).
* Handover/session invalidation, assignment revocation, acting officers, remote small-temple approval and contractor roster linkage exist and are unit-tested; the roster workflow with exception routing, roster-import evidence, assignment-expiry evidence and idle expiry are built and unit-tested. The only gap listed in every audit pack is an approval chain for offboarding or delegation, which the blueprint does not define. Idle timeout and delegation length are unset until configured; the exception-owner fallback and single-step offboarding are engineering defaults awaiting governance approval. The audit pack reports each with its state.
* The roles blueprint and master blueprint are now available and are the build reference (`docs/identity-access/blueprint-cross-check.md`). The 13 reference PNGs in Drive were not reachable; original SVG illustrations in the site style are used instead.
* Packaged MongoDB + ClickHouse run: pending (no container runtime available locally); the lifecycle code is unit-tested against in-memory stores only.

## Decisions needed from the department (tracked in the register)
Approved hosting profile and backup/retention periods; applicable accounting sections and chart of accounts; procurement framework for buying MyPrayer;
GIGW version and level; data-protection basis for face data; whether the 6653/2025 general directions bind this product and their current status;
the OTP/SMS provider and enrolment authority.
