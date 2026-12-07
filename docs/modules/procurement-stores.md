# Procurement and stores (module 7, first slice)

Branch `procurement-stores` from `main` f23cce9 (merge of PR #11). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation; every rule the department must confirm is listed under **Departmental decisions**
(PS-1 … PS-6) and is a labelled demo default in `server/src/stores-policy.ts`.

**Authority used.** The obligations register item `RN-18.74-76-procurement` (transparent procurement, PO-GRN-invoice matching) and the role
catalogue in `server/src/roles.ts`. The RBAC matrix maps the blueprint position "Storekeeper / asset custodian / estate clerk" to
`asset-custodian`, so stores duties were added to that role rather than creating a new one.

## The slice

```
purchase request ──► decision ──► goods receipt(s) ──► stores lot ──► issue(s) ──► kitchen lot ──► production batch(es)
 (kitchen lead /     (different     (storekeeper:       (one per        (storekeeper)  (same supplier   (existing kitchen code:
  executive officer)  approver,      supplier ref,       ingredient +                    lot code)        first-expiring-first)
                      reason,        lot, received /     supplier lot)
                      authority)     accepted / rejected,
                                     expiry)
```

| Step | Server (`server/src/stores.ts`) | Screen (right drawer unless noted) |
|---|---|---|
| Purchase request | `createRequest` (idempotent by request key) | `/temple/stores` page, drawer `/temple/stores/requests/new` |
| Decision | `decideRequest` (approve or reject with a reason) | request drawer `/temple/stores/requests/{id}` |
| Goods receipt | `receive` (idempotent by request key) | "Record a goods receipt" in the request drawer |
| Stores lot and issue | `issue` (idempotent by request key) | lot drawer `/temple/stores/lots/{id}` |
| Kitchen consumption | unchanged `kitchen.produce` draws the issued lot like any other | `/temple/kitchen`, plan drawer |
| Lineage | `lineage` (both directions, with evidence) | `/temple/stores/lineage?ref=…`, Ministry `/ministry/stores/lineage?temple=…&ref=…` |
| Ministry oversight | `ministryView` (counts and lot reconciliation per temple in scope) | `/ministry/stores` page |

JSON: `POST /v1/stores/requests`, `/v1/stores/requests/decide`, `/v1/stores/receipts`, `/v1/stores/issues`; `GET /v1/stores`,
`/v1/stores/lineage?ref=…[&temple=…]`, `/v1/ministry/stores`.

Records live in the hospitality store (same transactions, unique indexes and evidence as the kitchen): `stores_purchase_requests`,
`stores_goods_receipts`, `stores_lots`, `stores_issues`. Numbers are per temple: `{registry code}/PR|GRN|ISS/{000001}`.

## Rules enforced on the server

- **Temple scope.** Every action and read is checked with the role policy on the record's own temple. Another temple's record is refused like
  a missing one, and the refusal is evidenced in the actor's own temple with only a digest of the reference.
- **Independent decision.** `purchase.request.approve` is an authority action: a current authority instrument and a different person from the
  requester. Self-approval is refused (`self_review_refused`) even when the requester also holds the approver role. A decided request cannot be
  decided again.
- **Receipts.** Only against an approved or partially received request. Received = accepted + rejected; rejected quantity needs a reason.
  The cumulative received quantity (accepted plus rejected) never exceeds the approved quantity (`over_receipt`), checked against the
  request version read inside the transaction, so racing receipts cannot pass the cap together. Rejected goods count toward the approved
  quantity and go back to the supplier; a replacement needs a new request. Accepted quantity is what enters the stores lot. Partial receipts
  move the request to `partially_received`; the receipt that brings received up to the approved quantity moves it to `received`, after which
  any further receipt is refused (`request_fully_received`). The same request key with the same content replays the receipt (no stock
  added); with other content it is refused (`request_key_reused`).
- **Supplier lot identity.** One stores lot per temple, ingredient and supplier lot code; a later delivery of the same lot adds to it and must
  carry the same supplier and expiry. The kitchen lot created by the first issue keeps the supplier lot code and records every issue that fed it.
  A kitchen lot with that code received by hand is never merged (`kitchen_lot_code_conflict`).
- **Issues.** Only accepted quantity on hand, never below zero (`insufficient_stores_stock`), never from an expired lot. The stores lot and the
  kitchen lot are updated at the version read, in one transaction with both evidence events, so concurrent issues cannot overdraw and a retried
  issue (same request key) is applied once.
- **Reconciliation per supplier lot** (shown on the lot drawer, the lineage and the Ministry page):
  accepted = Σ receipts = on hand + issued; issued = Σ issues = kitchen received = kitchen remaining + used by batches + discarded;
  kitchen usage = Σ batch consumption of that lot.
- **Module gate.** Requests, decisions and issues need the temple's prasada module active; receipts are also accepted while it is suspended (PS-6).

## Audit and oversight

Every allowed and refused action is written to the shared evidence chain (`stores.request.create`, `stores.request.approve|reject`,
`stores.request.decide` refusals, `stores.receipt.record`, `stores.issue.record`, `kitchen.stock.from_stores`, `stores.overview.read`,
`stores.lineage.read`, `stores.oversight.read`) and goes through the existing outbox to the reporting mart. The lineage view lists the
evidence (allowed and refused) of every record it contains.

Readers: temple staff with a stores, kitchen-stock, operations or audit permission see their own temple only. Ministry users with
`oversight.state.read`, `oversight.jurisdiction.read` or `finance.oversight.read` see counts and lineage only for temples inside their
state and, when set, their jurisdiction; any other temple is refused.

## Departmental decisions (demo defaults, not approved)

| ID | Demo default | Needs |
|---|---|---|
| PS-1 | Kitchen lead or executive officer raises; appointed administrator approves (authority instrument); storekeeper (asset custodian) receives and issues | Confirmed roles and approval route |
| PS-2 | Over-receipt judged on cumulative received quantity (accepted plus rejected), no tolerance; rejected goods count and a replacement needs a new request | Confirmation, any tolerance above approval, any replacement allowance |
| PS-3 | Expiry optional at receipt; past expiry refused; expired lots not issued; one supplier and expiry per supplier lot | Which ingredients need expiry |
| PS-4 | Issues only to the temple kitchen, from one supplier lot per issue | Other destinations, kitchen acknowledgement |
| PS-5 | No prices or value limits; authority instruments checked without an amount | Value limits, tendering, invoices, payments, accounting |
| PS-6 | Runs under the prasada module gate; no separate Ministry activation for procurement | Whether procurement needs its own activation |

## Local demo

`MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_STORES_SEED=local PORT=8090 node dev/demo.ts`
seeds Synthetic Temples A and B (prasada activated by the two-person Ministry decision, ingredients, one approved request with a receipt and an
issue, one request awaiting a decision). Logins (local demo password): `demo` with `kitchen-lead@temple-a` (requests),
`demo-tariff-approver` with `appointed-administrator@temple-a` (approves), `demo-asset-custodian` with `asset-custodian@temple-a` (receives and
issues), `demo` with `auditor@temple-a`, and Ministry `demo` with `jurisdiction-reviewer@state@dist-1` (temples A and B) or `@dist-2` (temple C only).

## Checks

- `node --test test/stores.test.ts` (acceptance, concurrency and duplicates, received cap with mixed accepted/rejected receipts and the exact boundary, racing receipts, cross-temple, Ministry scope, validation, module gate)
- `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-stores-check.ts` (real concurrent receipts and issues, same-key retries, a forced
  interleaving, batch consumption, lineage, isolation, evidence chain, mart reconciliation)
- `node dev/browser/stores-ui.mjs` (Chrome journey with screenshots)

## Not built

Tendering, quotations and supplier selection; prices, value-based approval limits and budgets; supplier invoices and three-way matching;
supplier payments and accounting postings; QC units and inspection certificates; returns to supplier as a document; stores-to-stores transfers
and destinations other than the kitchen; stock counts and adjustments in stores; a kitchen-side acknowledgement of each issue.
