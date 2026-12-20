# Temple asset register and maintenance (module 8, first slice)

Branch `asset-maintenance` from `main` 2c1cdc9 (merge of PR #12). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation; every rule the department must confirm is listed under **Departmental decisions**
(MA-1 … MA-8) and is a labelled demo default in `server/src/assets-policy.ts`.

**Authority used.** The role catalogue in `server/src/roles.ts` (`asset-custodian`, `asset-valuer`, `maintenance-supervisor`,
`maintenance-worker`, `works-contractor`, `works-certifier`; `work.order.certify` is already an authority action) and the obligations register
(`RN-18.23` audit trail; no asset-specific item exists yet, `VS-valuables-reporting` is the nearest). No new role or permission was added.
The accommodation housekeeping flow was reused as a pattern (reporter, assignee, independent inspector) and is unchanged.

## The slice

```
register ──► custody ──► independent verification ──► fault ──► work order assigned ──► repair + photo ──► sign-off ──► asset back in service
(clerk)      (clerk,     (not custodian, registrar     (temple     (maintenance           (only the named    (works certifier,
             not self)    or custody assigner;          staff)      supervisor; staff or   assignee)          not repairer/assignee;
                          photo or reason)                          bound contractor)                         approve or send back)
```

| Step | Server (`server/src/assets.ts`) | Screen (right drawer) |
|---|---|---|
| Register | `register` (idempotent by request key; permanent number `{code}/AST/000001`) | `/temple/assets`, drawer `/temple/assets/new` |
| Custody | `assignCustody` (history kept) | asset drawer `/temple/assets/items/{id}` |
| Verification | `verify` (`{code}/VER/…`; verified or discrepancy) | asset drawer |
| Fault | `reportFault` (`{code}/WO/…`; one open order per asset; due date by severity) | asset drawer |
| Assignment | `assign` (staff or contractor; reassignment ends the earlier assignee's access) | work-order drawer `/temple/assets/work-orders/{id}` |
| Repair | `recordRepair` (named assignee only, at least one repair photo) | work-order drawer |
| Sign-off | `signOff` (approve closes the order and returns the asset to service; reject sends it back for rework) | work-order drawer |
| Evidence photos | `attachEvidence`, `readEvidence` | photo capture in the drawers; `/temple/assets/evidence/{id}` |
| Ministry oversight | `ministryView`, `ministryTemple` (counts only) | `/ministry/assets`, drawer `/ministry/assets/temples/{id}` |

JSON: `POST /v1/assets/register`, `/custody`, `/verify`, `/faults`, `/work-orders/assign`, `/work-orders/repair`, `/work-orders/sign-off`,
`/v1/assets/evidence?purpose=…&asset=…|workOrder=…` (raw JPEG/PNG, 5 MB cap); `GET /v1/assets`, `/v1/assets/asset?id=`,
`/v1/assets/work-order?id=`, `/v1/ministry/assets`, `/v1/ministry/assets/temple?temple=`.

Records live in the hospitality store (same transactions, unique indexes and evidence as modules 6 and 7): `asset_register`,
`asset_verifications`, `asset_evidence`, `asset_work_orders`. Unique per temple: request key, number, serial number; one open work order per asset
(partial unique index on `open`).

## Rules enforced on the server

- **Temple scope.** Every read and write is checked with the role policy on the record's own temple. Another temple's record is refused like
  a missing one and the refusal is evidenced in the actor's own temple with only a digest of the reference.
- **Custody.** Recorded by an asset clerk (`asset.custody.record`) for an eligible current staff assignment at the temple; a clerk cannot make
  themselves custodian (`self_custody_refused`). A stale version is refused (`asset_changed_meanwhile`).
- **Independent verification.** Needs a custodian; the verifier must not be the custodian, the registrar or the person who assigned custody
  (`self_verification_refused`, `verifier_not_independent`). A photo or a reason of at least 10 characters is required
  (`evidence_or_reason_required`); a discrepancy needs a reason, and a location different from the register must be recorded as a discrepancy.
- **Faults.** Reported by temple staff with an asset, kitchen, room or operations permission; a second open order is refused
  (`fault_already_open`), including two racing reports. The asset goes to `under_maintenance`.
- **Assignment.** `work.order.assign`; never to oneself (`self_assignment_refused`); the assignee must pass the role policy for repair at that
  temple. A contractor or maintenance worker is bound to the order through its assignment's contracted work reference.
- **Assigned-work-only access.** Contractors and maintenance workers see only orders assigned to them (no register, no other orders, no asset
  drawer). Each repair checks both the role decision with the bound work reference and the named assignee; an unassigned or reassigned
  contractor is refused (`work_order_not_assigned`, `work_order_reassigned`).
- **Repair.** Only on an assigned order, with at least one repair photo (`repair_evidence_required`). A retry by the same person replays.
- **Sign-off.** `work.order.certify` is an authority action (authority instrument, different initiator). The certifier must be neither the
  repairer nor the assignee (`self_review_refused`), even when holding both roles. Approve closes the order once; a rejection keeps the
  repair as a rework entry and returns the order to the assignee.
- **Evidence photos.** Processed like receipt images (print-sized JPEG only, no HD original kept), stored only in private object storage under
  an opaque key; MongoDB keeps the key and SHA-256. Readable by temple readers, the order's assignee, or the uploader while unlinked; never by
  the Ministry. No photo bytes in the database, logs, evidence details or the mart.
- **Retries and races.** Every write is idempotent by request key (same content replays, other content `request_key_reused`) and conditional
  on the version read inside a transaction.

## Audit and oversight

Every allowed and refused action is written to the shared evidence chain (`assets.asset.register`, `assets.custody.assign`,
`assets.verification.record`, `assets.fault.report`, `assets.workorder.assign`, `assets.repair.record`, `assets.workorder.signoff.approve|reject`,
`assets.evidence.attach|read`, and the reads `assets.register.read`, `assets.asset.read`, `assets.workorder.read`, `assets.people.read`,
`assets.oversight.read`, `assets.oversight.temple.read`) with asset, verification, work-order and evidence IDs linked, and goes through the
existing outbox to the reporting mart. The asset drawer shows the trail of that asset, refusals included.

Ministry users with `oversight.state.read` or `oversight.jurisdiction.read` see per temple, for temples in their state and jurisdiction only:
assets, verified, due, unverified, discrepancy, without custodian, open, overdue, awaiting sign-off and closed orders, and in the temple
drawer each asset's number, name, category, location, condition, whether custody is assigned and verification state, and each open
order's severity and due date. No person names, photos, fault descriptions
or repair notes.

## Departmental decisions (demo defaults, not approved)

| ID | Demo default | Needs |
|---|---|---|
| MA-1 | Asset clerk (`asset-custodian`) registers; 9 categories, 4 conditions; permanent number `{code}/AST/n`; serial number unique per temple | Categories, numbering, what counts as a fixed asset, value threshold |
| MA-2 | Custody to any current non-contract staff assignment at the temple; not to oneself | Who may hold custody, handover acknowledgement |
| MA-3 | Verifier is an asset clerk or valuer who is not the custodian, registrar or custody assigner; photo or reason; due every 180 days | Interval, who verifies, whether a photo is mandatory |
| MA-4 | Every temple worker (not contractors) reports a fault on an asset of their own temple and sees only the assets they look after and the faults they reported; one open order per asset; due in 1/3/7 days by severity. Contractors see the names and work phones of the maintenance administrator, works certifier, EO and accountant, and no other staff (Shashi, 2026-12-20) | Reporters, severities, response times |
| MA-5 | Maintenance supervisor assigns staff or a contractor whose contract binds the work reference; only the assignee repairs, with at least 1 photo (max 4 per step) | Contractor onboarding, evidence standard |
| MA-6 | Works certifier signs off with an authority instrument; not the repairer or assignee; reject sends it back | Certifying officer, value limits |
| MA-7 | Ministry sees counts only (verification status and overdue work) by state and jurisdiction | Oversight fields and escalation |
| MA-8 | Photos processed to print size; retention not decided | Retention period |

## Local demo

`MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_ASSETS_SEED=local PORT=8090 node dev/demo.ts`,
then http://localhost:8090/staff/sign-in (local demo password). Seeds Synthetic Temple A (verified cold-room refrigerator, water purifier, PA
amplifier with an open high fault) and Temple B (verified generator with an overdue urgent fault, steel almirah). Logins:
`demo-asset-custodian` (registers, assigns custody), `demo-second-custodian` (verifies), `demo` as `kitchen-lead@temple-a` (reports faults),
`demo-maintenance-supervisor` (assigns), `demo-contractor` (Synthetic Cooling Services, repairs), `demo-second-contractor` (unassigned),
`demo-works-certifier` (signs off), and Ministry `demo` with `jurisdiction-reviewer@state@dist-1` (temples A and B) or `@dist-2`.

## Checks

- `node --test test/assets.test.ts` (journey, separation of duties incl. rework and reassignment, isolation and Ministry scope, retries and races)
- `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-assets-check.ts` (real replica set, concurrent reports and assignments, forced interleaving,
  same-key retries, staff lookup, isolation, evidence chain, mart reconciliation)
- `node dev/browser/assets-ui.mjs` (Chrome journey with screenshots)

## Room faults linked to asset work orders (M06-04 / M08-03, pre-GCP batch 1)

A housekeeping room fault may name a registered asset of the same temple (`asset`, optional `severity`; drawer: "Registered asset" on the
room's Report fault form). The reporter needs the asset fault-report permission as well (MA-4: housekeeping and supervisors have it, the front
desk does not). In one transaction the maintenance task is created and either a new asset work order is opened (numbered, due by severity,
`source: housekeeping` with the room) or the asset's existing open order is joined (one open order per asset). The room's maintenance task
cannot be completed until that order is repaired with evidence and signed off by a different authorised person (refusal `work_order_open`);
then the usual independent inspection and Ready release apply, and only then is the room sold for tonight. Room fault, order and refusals are
evidenced and linked by id; task, room and work-order drawers link to each other. Faults without an asset keep the earlier housekeeping-only
path. Tests: `test/room-work-orders.test.ts`; MongoDB: `dev/mongo-hospitality-check.ts` (concurrent linked faults open one order).

## Not built

Asset valuation and depreciation, disposal and write-off, transfers between temples, preventive maintenance schedules, spare parts drawn from
stores, contractor bills and payments, tendering of works, QR asset tags, a separate module activation for assets, and photo retention.
