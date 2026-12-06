# Fund collection: donations and hundi (module 5)

Branch `fund-collection`, local only. Synthetic data, recorded-offline or simulated payments, local services. No money moves, no production
service is touched and no physical printer is needed. Nothing here claims government compliance; every engineering choice that needs the
department is listed under **Pending departmental confirmation**.

## What is built

| Area | Server | Screens |
|---|---|---|
| Module enablement | `src/funds.ts` `proposeModule` / `decideModule` | Ministry → Fund collection (`/ministry/funds`) |
| Donation receipts | `issueDonation`, `receipt`, `donorDetail`, `counterView` | Temple → Donations and hundi → Donations (`/temple/donations`, drawers `/new`, `/receipts/{id}`, printable `/receipts/{id}/print`) |
| Reconciliation | `recordRemittance`, `reviewRemittance`, `reconciliation`, `remittanceView` | `/temple/donations/reconcile`, drawer `/temple/donations/remittances/{id}` |
| Hundi | `src/hundi.ts` `registerBox`, `open`, `count`, `witness`, `review`, `finalize`, `remit`, `custody` | `/temple/hundi`, drawers `/boxes/new`, `/boxes/{id}/open`, `/openings/{id}` |
| Ministry aggregates | `ministryView` | `/ministry/funds` |
| Audit lineage | `traceFund` | `/audit/funds?ref=…`, `GET /v1/audit/funds?ref=…` |

Stores: `src/funds-store.ts` (contract and the single declaration of unique field sets), `dev/funds.ts` (in-memory, demo and tests),
`src/funds-mongo.ts` (MongoDB transactions, partial unique indexes). Policy: `src/fund-policy.ts` (pilot defaults) and
`dev/fund-policy-fixtures.ts` (project fixtures per synthetic temple). Wiring: `dev/demo.ts`, `dev/local-stack.ts`, and `src/main.ts`
behind `MYPRAYER_FUNDS=enabled`, refused in production until the policy is signed off.

## Rules enforced on the server

**Temple scope.** Every action goes through the Identity & Access role policy (`roleDecision`) on the record's own temple. A record of
another temple is refused like a missing one; the refusal is evidenced in the actor's own temple with only a digest of the reference
(the shared `tenantEvent` rule). Lists read the active assignment's own temple only.

**Module enablement.** Fund collection is off for every temple until a Ministry `registry.propose` holder proposes it and a *different*
`registry.approve` holder with jurisdiction approves it (authority instrument required). One pending change per temple. States reuse the
registry vocabulary: `not_requested → active ⇄ suspended → retired → active`. Every write transaction re-checks that the module is `active`,
so a suspension wins over a concurrent write. Reads stay available.

**Donations.**
- `donation.receipt.issue` at an assigned counter (station) of the temple. Fund: general or designated, from the temple's policy.
- Amounts are typed in rupees and parsed to **integer paise** without floating point (`toPaise`); min/max from policy.
- Modes: cash, UPI, card, cheque, demand draft, bank transfer, all **recorded offline** (`paymentSource: recorded_offline`). Non-cash modes
  need the instrument or transaction reference; cash refuses one.
- Named or anonymous. Anonymous donations keep no donor details at all; supplying any is refused.
- Number `{registry code}/DON-{year}/{seq}`, per temple and series, allocated inside the transaction (an aborted attempt burns no number).
  No QR, `admission: 'none'`, and the gate never admits it (it only accepts ticket QRs).
- **Idempotent**: a client request key, unique per temple. The same key and the same content (fingerprint) by the same cashier returns the
  same receipt (HTTP 200, `replayed: true`, evidenced); the same key with other content is refused (`request_key_reused`).
- **Donor details** live in a separate collection (`fund_donors`). Lists and receipts show a masked name (initials). The details are returned
  only to the temple's counter (`donation.receipt.issue`) or finance (`finance.reconcile`) staff, only with a stated purpose
  (`receipt_print`, `reconciliation_query`, `donor_request`, `statutory_certificate`); every read and refusal is evidenced with its purpose.
  Names, phones and addresses never enter evidence, logs or the mart. Ministry views carry aggregates only.

**Reconciliation.** `finance.reconcile` links issued receipts to one remittance by reference: a **bank deposit** for cash, cheques and DDs, a
**settlement** for UPI, card and transfers. A receipt joins at most one active remittance (conditional claim inside the transaction; a racing
claim retries, re-reads and is refused `receipt_already_remitted`). A reference is used by at most one active remittance, across donations and
hundi deposits. A difference between the amount and the receipts puts the remittance in `variance_review`; it is decided by a holder of the
policy's review permission (`adjustment.approve`, an authority action) who is **not the preparer**. Accept reconciles the receipts; reject
releases them and frees the reference for the corrected entry. The temple statement groups receipts by day/counter/shift, cashier, fund and
mode and checks total = reconciled + in review + not yet remitted. Hundi money is shown in its own section.

**Hundi.**
1. *Register box* (`hundi.count.record`): code unique per temple, location, fund, seal number applied.
2. *Open*: the seal number found and its condition are recorded against the seal on record. A different number or a broken seal is a
   **seal discrepancy** that requires evidence references (opaque IDs of photos/videos kept elsewhere; no bytes here) and a note. One open
   opening per box (unique index); idempotent by request key. Number `{registry code}/HUN-{year}/{seq}`.
3. *Count* by denomination (pieces × face value in paise; notes and coins), plus non-cash finds (category, description, quantity, optional
   weight in milligrams, evidence reference). The count is then locked for witnessing.
4. *Witness*: an **independent authenticated** person of the same temple holding one of the policy's witness permissions; never the person
   who opened or counted the box (`self_witness_refused`), never twice (`witness_already_signed`). A fresh face/liveness step-up is required
   on the witness's own session when the policy says so (purpose `hundi-witness:{opening}`; development shortcut sessions are recorded as
   `bypass`, as everywhere else outside printing). Attesting requires the witness's own observed total to equal the count; otherwise the
   witness disputes it with a reason. The policy decides how many witnesses are required.
5. *Exceptions* (seal discrepancy, witness dispute, remittance variance) are decided by a holder of the policy's reviewer permission who is
   not the preparer, the counter or the person who raised it. Seal discrepancy: accept. Dispute: accept (count stands) or recount (count and
   witnesses cleared). Variance: accept, or reject (deposit entry cleared for re-entry).
6. *Finalize* (`hundi.count.record`): only with the required witnesses and no open exception; the box is resealed with a new seal number
   (seal history kept) and each non-cash find becomes a valuables entry awaiting custody.
7. *Remit* (`finance.reconcile`): bank deposit reference, date and amount; variance = deposited − counted. Zero (or within the policy
   tolerance, 0 by default) → `remitted`; otherwise a variance exception.
8. *Custody*: an asset custodian (`asset.custody.record`) who did not record the find takes it into custody with a valuables register
   reference. The departmental valuables register itself is not built (register item `VS-valuables-reporting`).

All transitions are conditional writes on the opening's version, inside one transaction with their evidence; a lost race retries on a fresh
read and is then refused with the state it found (`invalid_opening_state`, `box_already_open`, …).

## Audit and telemetry lineage

Every allowed and refused action writes an evidence event (actor, role, assignment, temple, record, outcome, reason, policy version) on
the shared chain; the outbox forwards it to the reporting mart like every other module. Actions: `funds.module.*`, `funds.donation.issue`,
`funds.donor.read`, `funds.remittance.record|accept|reject|review`, `funds.reconcile.read`, `funds.oversight.read`, `hundi.box.register`,
`hundi.opening.start`, `hundi.exception.raise|accept|recount|reject|review`, `hundi.count.record|witness|finalize`, `hundi.box.reseal`,
`hundi.remittance.record`, `hundi.valuable.custody`. `traceFund` follows a donation receipt number (issue, donor reads, remittance and its
review) or a hundi opening number (opening, count, witnesses including refusals, exceptions, finalization and reseal, remittance, custody).
Payment and deposit references in evidence pass through `redactText`. Records created by synthetic actors carry `synthetic: true` so the
project-end cutover removes them.

## Pending departmental confirmation (FC-1 … FC-10)

Listed in `src/fund-policy.ts` and shown on the Ministry page: fund heads and the chart of accounts (RN-18.88); who witnesses and how many
(pilot: 1; fixture temple B: 2; roles: executive officer/appointed administrator, accountant, finance approver); who registers boxes and seals;
who reviews exceptions and with which authority limits (pilot: `adjustment.approve`); variance tolerance (pilot: none); receipt series and
donor fields (PAN not collected; statutory certificates not built); receipt cancellation (not built); valuables register (not built);
Ministry visibility (aggregates only); handling of ₹2000 and soiled/counterfeit notes.

## Not in this slice

Donation receipt void/cancellation; online payment gateways; statutory (income-tax) certificates; thermal printing of donation receipts
(the receipt prints on A4 through the browser); the departmental valuables register; alert escalation for variances (register RN-18.79);
double-entry posting (RN-18.88).

## Local validation

- `node --test test/funds.test.ts` (16 tests) and the full suite (`npm test`).
- `MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-funds-check.ts` (replica set; forced interleavings).
- `node dev/browser/funds-ui.mjs` against the demo (Chrome journeys and screenshots).
