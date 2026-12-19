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

## Extended backlog (built locally on top of fe3cb13)

- **Photos.** Optional photo on a donation receipt (counter staff) and on a hundi count (hundi counter, until finalization). The upload is
  bounded (5 MB, size and pixel limits), decoded and re-encoded to a print-sized JPEG with all camera metadata removed, stored only in
  private S3-compatible object storage under an opaque key (`receipt-images/v1/<uuid>.jpg`). MongoDB keeps the key, size, dimensions,
  digest and version, never pixels. Replacements use compare-and-set on the version, and the replaced object is deleted. Unreferenced
  uploads are swept. Every attach and read is audited with facts only. Locked once the receipt is remitted, certified or voided, or the
  count is finalized. Receipts without a photo stay valid. Code: `src/fund-images.ts`.
- **Hundi count and remittance acknowledgement.** Stable number `{code}/HCA-{year}/{seq}` at finalization. It is an A4 page (print or save as
  PDF) plus an HTML download, scoped to the temple's fund roles. Each print and download is audited. It lists witnesses with how each
  signed (face verified or development sign-in), non-cash finds with register numbers, the deposit and any adjustments.
- **Corrections (FC-7).** Void and void-and-reissue of a donation receipt, a hundi count adjustment after finalization, and box changes
  (location, fund, retirement) with a reason and history. Corrections are requested by counter or finance staff and decided by an
  independent `adjustment.approve` holder. That holder is never the requester, the cashier, the preparer or the counter. Originals are
  never edited: a voided receipt stays on record with its number, and its replacement carries `replaces`/`replacedBy` lineage. A remitted
  receipt may only be reissued with the same amount and mode, and it stays in its remittance (recorded as a substitution), so nothing is
  counted twice. Corrections wait while a receipt is in variance review. A certified receipt needs its certificate revoked first. A count
  adjustment keeps the witnessed count and records the corrected count beside it. It is allowed until the deposit is matched or accepted,
  and it supersedes an open deposit variance. Code: `src/fund-corrections.ts`.
- **Sample donation certificate (FC-6).** Local SAMPLE output only, with no tax-eligibility claim and no departmental approval implied. It
  is issued for a reconciled, named, non-voided receipt whose fund, mode and cash limit fit the policy inputs. A finance user requests it,
  and an independent approver issues it (`{code}/TXC-{FY}/{seq}`, Indian financial year) or declines it. There is one active certificate
  per receipt, and it can be revoked. Printing reads donor details for the audited purpose `statutory_certificate`. PAN is not collected.
  Code: `src/fund-certificates.ts`.
- **Valuables register (FC-8).** Register number `{code}/VAL-{year}/{seq}` at finalization and a full custody history. Custody can be
  transferred only by the current custodian, to a different custodian who accepts and who never recorded the find. Valuation is recorded
  by an `asset-valuer` (not the custodian or recorder). Physical verification is done by someone other than the current custodian; a
  missing item raises an alert that resolves when the item is found. Disposal is requested by the custodian and decided independently.
  Code: `src/fund-valuables.ts`.
- **Variance alerts (FX-2).** One open alert per source: a donation remittance or hundi deposit variance, an open hundi exception, or a
  missing valuable. Alerts go to the temple reviewer at once, and to Ministry finance oversight after 48 hours or at once at ₹10,000 or
  more. They can be acknowledged with a note and resolve automatically when the source is decided. The sweep is idempotent and safe to run
  concurrently. Code: `src/fund-alerts.ts`.
- **Variance notices (FX-2, Pre-GCP Batch 10, M05-02).** Each alert raise, escalation and resolution becomes a notice in the shared
  notification outbox (one per recipient and channel, unique by key, so concurrent sweeps queue it once). Temple recipients hold
  `adjustment.approve` or `finance.reconcile`; escalations also reach Ministry holders of `finance.oversight.read` in the jurisdiction.
  Channels are in-app and SMS through the local simulator only (retries and backoff from the policy). Content carries the alert reference,
  kind and amount only. Pages `/temple/notices/funds` (inbox plus delivery log) and `/ministry/notices/funds`. Recipients, channels, events,
  lookback and retry settings are provisional policy (`notices` in the fund policy). Code: `src/fund-notices.ts`, `src/staff-notices.ts`.
- **Double-entry journal (FX-1).** Every money event posts one balanced entry, keyed uniquely by source: issue, void reversal, remittance,
  accepted variance, rejection reversal, hundi finalization, adjustment and deposit. The pilot account codes come from the policy. The
  journal page shows period and cumulative trial balances. A migration (`migrateFunds`) backfills journal entries, acknowledgement and
  register numbers for records written before this release. It is idempotent, an interrupted run retries cleanly, and it runs at start-up
  when fund collection is enabled. Code: `src/fund-ledger.ts`, `src/fund-books.ts`.
- **Inactive module guidance and local demo seed.** Pages show the module state, the two-person activation steps, and what the signed-in
  role can do once the module is active. `MYPRAYER_DEMO_FUNDS_SEED=local` (local demo only) activates temple A through the real
  two-person decision with synthetic actors and adds sample records. Temple B stays inactive. Tests never set it.
- **Witness face step-up.** On a full sign-in (password or OTP plus camera), signing as a hundi witness needs a fresh face and liveness
  check for `hundi-witness:<opening>` in the drawer. The local demo can judge Chrome's synthetic camera by frame content
  (`MYPRAYER_DEMO_CAMERA=synthetic-content`): lit frames are verified and dark frames are denied. Real-camera and real face-match
  verification is not part of local validation.

## Temple-managed funds (TF-1, owner decision 2026-12-19)

The four funds (General, Annadana, Jeernoddhara, Goshala) were a fixed starter list in `server/src/fund-policy.ts`. Each temple now keeps
its own list on **Donations and hundi → Funds** (`/temple/donations/funds`, `server/src/fund-heads.ts`, `fund-heads-view.ts`):

- The Hundi administrator proposes a new fund (name, what it is for, income account code; the next free code is suggested), a new name,
  stopping a fund, or using a stopped fund again. The Executive Officer approves or sends it back with a reason (approval bell and My work).
  What the EO asks for himself is his own decision at once (same-person rule). The requester may withdraw while it waits.
- Names are unique (case-insensitive); an income code may not match a ledger account, another fund (stopped ones included) or a code
  waiting for approval. The General fund can never be stopped; a fund cannot be stopped while an active box still points to it.
- Only funds in use are offered (boxes, donations, corrections, online giving, endowments). Stopped funds keep their income account in the
  ledger map, so old receipts, counts, corrections and journal entries stay sound; every record keeps the fund it was made with.
- The applied policy version gains a `.tfN` suffix with every approved change, so receipts record which fund list applied.
- Stored in `fund_heads` and `fund_head_requests`; evidence actions `funds.heads.propose|decide|withdraw`.
- Fund names and codes remain pilot values pending FC-1 and FX-1; the page says so.

## Pending external decisions (FX-1 … FX-3)

FX-1 chart-of-accounts codes and posting rules and the feed to departmental accounts; FX-2 alert thresholds, recipients and delivery
channels; FX-3 photo retention and access, and whether a donation photo may show the donor. All are listed with FC-1 … FC-10 on the
Ministry page. The departmental FC-1 … FC-10 sign-off stays held.

## Pending departmental confirmation (FC-1 … FC-10)

Listed in `src/fund-policy.ts` and shown on the Ministry page: fund heads and the chart of accounts (RN-18.88); who witnesses and how many
(pilot: 1; fixture temple B: 2; roles: executive officer/appointed administrator, accountant, finance approver); who registers boxes and seals;
who reviews exceptions and with which authority limits (pilot: `adjustment.approve`); variance tolerance (pilot: none); receipt series and
donor fields and the certificate format (PAN not collected; certificate is a local SAMPLE); receipt void/reissue rules (built, FC-7);
valuables register (built locally, FC-8);
Ministry visibility (aggregates only); handling of ₹2000 and soiled/counterfeit notes.

## Not in this slice

Online payment gateways; a real (departmentally approved) statutory certificate; thermal printing of donation receipts (A4 through the
browser); live SMS or e-mail alert delivery (only the local simulator exists); a feed from the journal to the departmental accounting system.

## Local validation

- `node --test test/funds.test.ts test/funds-extended.test.ts` (17 + 16 tests) and the full suite (`npm test`).
- `MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-funds-check.ts`: a replica set with forced
  interleavings, concurrent corrections, certificates, transfers and alert sweeps, and the migration with an interrupted run. With
  `MYPRAYER_OBJECT_STORE_*` set to a loopback S3-compatible store, it also runs the photo round trip. Validated on MongoDB 8.0 and 7.0.
- `node dev/browser/funds-ui.mjs` and `node dev/browser/funds-extended-ui.mjs`: Chrome journeys and screenshots, including the full
  sign-in and the witness step-up with Chrome's synthetic camera (live: verified; a dark Y4M file: denied).

## Fund journal export (pre-GCP batch 2, SH-02)

`POST /v1/funds/ledger/export {requestKey}` (finance.reconcile of the temple) sends unexported fund journal entries in one idempotent batch to the same local accounts sandbox as the hospitality, amenity and institutional journals (`journal: 'funds'`). Pilot codes only (FC-1 / FX-1 pending), so a departmental destination is refused (`fund_codes_not_approved`). Entries are claimed for a batch before it is sent (conditional on being unclaimed), so concurrent exports never send an entry twice; the same claim-before-send now applies to the hospitality export. A temporary failure retries under the same key; a content rejection is recorded as `rejected`, releases its entries and refuses its key. Tests: `server/test/fund-ledger-export.test.ts`; Mongo check in `server/dev/mongo-funds-check.ts`.
