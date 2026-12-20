# Temple property and lease revenue (module 9, first slice)

Branch `estate-leases` from `main` 92d7b42 (merge of PR #13). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation; every rule the department must confirm is listed under **Departmental decisions**
(LR-1 … LR-8) and is a labelled demo default in `server/src/estate-policy.ts`. Journal account codes are demo defaults pending the
departmental chart of accounts (FX-1).

**Authority used.** The role catalogue in `server/src/roles.ts`: `asset-custodian` already holds `estate.lease.record` (the blueprint's
"Storekeeper / asset custodian / estate clerk"). Two permissions were added: `estate.lease.approve` on `appointed-administrator` (an authority
action: current authority instrument, different initiator, amount limit) and `estate.rent.collect` on `accountant`. No new role. Obligations
register items this slice maps to: `RN-18.8-numbering` (system numbers for demands and receipts, duplicates blocked), `RN-18.16-18-reconciliation`,
`RN-18.23-audit-trail`, `RN-18.88-accounting` (FX-1 held), `ENG-two-person-sensitive-changes`, `ENG-outbox-lineage`, `ENG-privacy` (lessee data).

## The slice

```
property ──► lease proposed ──► lease approved ──► demand for a month ──► receipt(s) ──► reconciliation
(estate      (estate clerk:     (appointed admin,    (estate clerk; once    (accountant; part       (demanded, received, outstanding,
 clerk)       lessee, rent,      not the proposer,    per lease and month,   payments; never more    overdue and ageing against the
              term, due day)     authority instr.)    after it begins)       than outstanding)       receipt trail and the journal)
```

| Step | Server (`server/src/estate.ts`) | Screen (right drawer) |
|---|---|---|
| Register property | `registerProperty` (idempotent; permanent number `{code}/PRP/000001`; temple reference unique per temple) | `/temple/estate`, drawer `/temple/estate/new` |
| Propose lease | `proposeLease` (`{code}/LSE/…`; monthly due schedule; one open lease per property) | property drawer `/temple/estate/properties/{id}` |
| Approve or reject | `decideLease` (self-approval and over-limit refused; activation marks the property leased) | lease drawer `/temple/estate/leases/{id}` |
| Demand | `raiseDemand` (`{code}/DMD/…`; exactly one per lease and period; posts receivable/income) | lease drawer |
| Receipt | `recordReceipt` (`{code}/RRC/…`; part payment; over-allocation refused; posts cash or bank/receivable) | demand drawer `/temple/estate/demands/{id}` |
| Reconciliation | `reconciliation`, also on the page and in each lease drawer | `/temple/estate` |
| Ministry | `ministryView`, `ministryTemple` | `/ministry/estate`, drawer `/ministry/estate/temples/{id}` |

JSON: `POST /v1/estate/properties`, `/v1/estate/leases`, `/v1/estate/leases/decide`, `/v1/estate/demands`, `/v1/estate/receipts`;
`GET /v1/estate`, `/v1/estate/property?id=`, `/v1/estate/lease?id=`, `/v1/estate/demand?id=`, `/v1/estate/reconciliation`, `/v1/ministry/estate`,
`/v1/ministry/estate/temple?temple=`.

Records live in the hospitality store (same transactions, unique indexes and evidence as modules 6–8): `estate_properties`, `estate_leases`,
`estate_rent_demands`, `estate_rent_receipts`, `estate_journal`. Unique per temple: request keys, numbers, property reference; one open lease per
property (partial unique index on `open`); one demand per `(leaseId, period)`; one journal entry per `(institution, sourceKey)`.

## Rules enforced on the server

- **Temple scope.** Every read and write is checked with the role policy on the record's own temple. Another temple's record is refused like a
  missing one and the refusal is evidenced in the actor's own temple without the foreign record reference.
- **Independent activation.** `estate.lease.approve` is an authority action: a current authority instrument and never the proposer. **No rent or term limit applies** (Shashi, 2026-12-20: "There is no limit"); the amount limit on an instrument is not applied to lease, renewal, revision or auction decisions (`approvalAmountLimit: false` in `src/estate-policy.ts`) (`self_review_refused`), even when that person holds both roles.
  A rejection frees the property for a new proposal.
- **Demands exactly once.** Only on an active lease (`lease_not_active`), for a month inside the term (`period_outside_term`) that has begun
  (`period_not_started`). The same request replays; any other request for that month is refused (`demand_already_raised`), including racing ones.
- **Receipts.** Manual or synthetic only (cash, UPI, bank transfer, cheque; references required except for cash; no future dates). Part
  payments are allowed; a receipt larger than what is outstanding is refused (`over_allocation`), a paid demand takes nothing more
  (`demand_already_paid`). The demand update is conditional on the version and received amount read in the same transaction, so racing receipts
  are re-checked and can never allocate the same outstanding amount twice. A retried receipt (same request key) replays and posts nothing.
- **Journal.** Each demand debits lease rent receivable and credits lease rent income; each receipt debits cash on hand (cash) or bank and
  credits the receivable, in the same transaction, keyed by a source key unique per temple. Codes `1105/1110/1230/4410-DEMO` are demo defaults.
- **Reconciliation.** Per temple and per lease: demanded, received (receipt trail), allocated (demand totals), outstanding, overdue, ageing
  buckets and the journal balances; any mismatch (receipt trail ≠ demand, over-allocation, status, unposted demand or receipt, receivable ≠
  outstanding, income ≠ demanded, cash and bank ≠ receipts, unbalanced journal) is listed as an exception.
- **Retries and races.** Every write is idempotent by request key (same content replays, other content `request_key_reused`).

## Audit and oversight

Every allowed and refused action is written to the shared evidence chain (`estate.property.register`, `estate.lease.propose`,
`estate.lease.approve|reject` (refusals as `estate.lease.decide`), `estate.demand.raise`, `estate.receipt.record`, and the reads
`estate.register.read`, `estate.property.read`, `estate.lease.read`, `estate.demand.read`, `estate.reconcile.read`, `estate.oversight.read`,
`estate.oversight.temple.read`) with property, lease, demand, receipt and journal entry IDs linked, and goes through the existing outbox to the
reporting mart. The lease drawer shows the trail of that lease, refusals included.

Ministry users with `oversight.state.read`, `oversight.jurisdiction.read` or `finance.oversight.read` see, for temples in their state and
jurisdiction only: properties, active leases, amounts demanded, received, outstanding and overdue, oldest days overdue, ageing, journal
balances and whether the temple reconciles; in the temple drawer each lease's number, property number, rent, term and arrears. No lessee names or
phone numbers, and no receipt references.

## Departmental decisions (demo defaults, not approved)

| ID | Demo default | Needs |
|---|---|---|
| LR-1 | Estate clerk registers property in 7 demo kinds; permanent `{code}/PRP/n`; temple reference unique per temple | Kinds, reference scheme (survey/khata), what is registered |
| LR-2 | Estate clerk proposes; monthly rent; 1–60 month term from the first of a month (up to 12 months back); due day 1–28; one open lease per property | Lease terms, auction/tender rules, deposits, escalation, deed |
| LR-3 | Appointed administrator with `estate.lease.approve` and an instrument covering the rent; never the proposer | Sanctioning authority. Value limits: none, by decision of 2026-12-20 |
| LR-4 | One demand per lease and month, for the agreed rent, once the month has begun | Demand calendar, GST, late fee |
| LR-5 | Accountant records manual or synthetic receipts; part payments; never above the outstanding amount | Collection channels, counter receipts, live payments |
| LR-6 | Overdue from the day after the due date; ageing 1–30, 31–90, over 90 days | Grace period, interest, notices |
| LR-7 | Demo account codes 1105/1110/1230/4410-DEMO (accrual on demand) | Chart of accounts (FX-1), accrual versus cash basis |
| LR-8 | Ministry sees amounts and lease/property numbers only, no lessee details | Oversight fields and escalation of arrears |

## Local demo

`MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_ESTATE_SEED=local PORT=8090 node dev/demo.ts`,
then http://localhost:8090/staff/sign-in (local demo password; sign-in only from exactly that origin). Seeds Synthetic Temple A (a leased shop
with a paid, a part-paid and two open months, a vacant hall, and farm land with a proposed lease) and Temple B (a leased office room with an
unpaid overdue month). Logins: `demo-asset-custodian` with `asset-custodian@temple-a` or `@temple-b` (estate clerk), `demo-tariff-approver`
with `appointed-administrator@temple-a` (approves), `demo` with `accountant@temple-a` (receipts), `demo` with `appointed-administrator@temple-a`
after proposing as `asset-custodian@temple-a` (self-approval refused), and Ministry `demo` with `jurisdiction-reviewer@state@dist-1` (temples A
and B), `@dist-2` (neither) or `ministry-finance-reviewer@state`.

## Checks

- `node --test test/estate.test.ts` (journey, self-approval and authority limit, isolation and Ministry scope, retries and races)
- `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-estate-check.ts` (real replica set: racing receipts, forced interleaving of a paused receipt,
  racing demands and proposals, isolation, journal and evidence chain, mart reconciliation)
- `node dev/browser/estate-ui.mjs` (Chrome journey with screenshots)

## Not built

Lease auctions and tenders, lease deed execution and registration, security deposits, rent revision and escalation, GST, interest and late fees,
notices, eviction and legal proceedings, counter-printed rent receipts with QR, live payment collection, bank reconciliation, export of the
estate journal to the departmental accounts, lease renewal and closure, and a module activation gate for estate.

## Court holds (Batch 11)
A court order (GA-4) that stays a lease or a property refuses, with `held_by_court_order` and evidence: a new lease on a held property,
lease approval, auctions on a held property, renewal and revision (proposal and approval) and closure (request and approval).
Rejecting a pending decision, rent demands and receipts continue. Lifting the order releases the record. Estate and procurement dated
commitments now appear in the module catalogue's retirement check (rent due, proposed leases, open auctions, indents, orders, payable invoices,
contractor bills).
