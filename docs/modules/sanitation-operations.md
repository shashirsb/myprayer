# Cleaning operations follow-up (module 12): SMS, crews and payouts, consumables, sensors

Branch `sanitation-operations` from `main` c83cc10 (PR #17). Local only: synthetic fixtures, local simulators, no outbound SMS, no live
payment rails, no credentials. Nothing here claims departmental approval. Four more departmental rules, **SN-13 … SN-16**, join SN-1 … SN-12
in `server/src/sanitation-policy.ts`; all sixteen need a non-synthetic approved version before production writes or activation
(`sanitation_rules_pending`). The role mapping is an engineering proposal recorded in the policy file.

## Role mapping (proposal)

| Who | Permission | Operations allowed |
|---|---|---|
| Executive officer | `slot.configure`, `policy.propose` | Drafts engagements, registers sensors and areas |
| Appointed administrator, a different person | `policy.approve` + authority | Approves an engagement (never the drafter) |
| Contractor crew (`works-contractor`, `assignment.workOrderId` = engagement code, `contract.vendor` = engagement vendor) | `work.order.submit` | Records and performs only rounds assigned to them under their own active engagement; refused (`crew_not_engaged`) once suspended or ended or for another vendor |
| Sanitation supervisor / inspector | `module.tasks.assign` | Verifies rounds by independent inspection; closes sensor-opened rounds |
| Accountant | `contract.invoice.record`, `contract.payment.release` | Records an invoice matched to verified rounds; releases an approved payout |
| Finance approver (authority action) | `contract.payment.approve` | Approves or rejects an invoice (never the recorder) |
| Storekeeper (`asset-custodian`) | `stores.receipt.record`, `stores.issue.record` | Items, receipts, issues, returns, count corrections |
| Cleaner / crew | `room.task.complete` | Records consumption against their own round |
| Ministry readers | jurisdiction read | Counts only (contracts, invoices, items, sensor rounds), no names, vendors, references or amounts |

## What was built

- **SMS** (`sanitation-simulators.ts`): a local provider behind the notification outbox: inspectable messages (`SIM+000-…` numbers, `SIM-SMS-…`
  references), delivery receipts recorded once (a conflicting receipt is refused), scripted transient, permanent and lost-response failures,
  retry with backoff, one provider message per notification, evidence for every attempt.
- **Crews and payouts** (`sanitation-contracts.ts`): engagement drafted, approved by another person, activated, suspended or ended; crew rounds
  verified by independent inspection; invoice recorded only for the verified, unbilled rounds at the engagement rate within tolerance and
  window; approved by a different finance approver; simulated payout idempotent by invoice id, lease and backoff, permanent failure → `payout_failed`
  and retry; reconciliation across verified, invoiced, approved and paid.
- **Consumables** (`sanitation-stock.ts`): items, receipt, issue to a round, consumption, return, count adjustment, low-stock report, per-round and
  per-item lineage and reconciliation. Version-fenced counters and unique request keys: retries count once, concurrent issues never go negative.
- **Sensors** (`sanitation-sensors.ts`): synthetic devices tied to a temple area; an unauthenticated feed with a hashed device key; validation (range,
  age, skew), identical replay accepted once, a conflicting replay refused, stale, invalid and cross-temple refused; a breach streak opens at most
  one inspection or corrective action per cooldown; only a person's inspection or reinspection closes it.
- Pages: drawers for contractors and payments, consumables and sensors on the temple sanitation page; the round drawer shows engagement, trigger
  and stock; the SMS console is `GET /v1/dev/sanitation-simulator/sms` (development only).

## Demo

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_SANITATION_SEED=local node dev/demo.ts
```

Password `Demo-Local-Only-2026`. New logins: `demo-crew-1`, `demo-crew-2` (`works-contractor@temple-a` or `-b`, engagement `SYN-CREW-1`),
`demo-crew-outsider` (another vendor, refused), `demo-sanitation-accountant` (`accountant`), `demo-finance-approver` (`finance-approver`),
`demo-asset-custodian` (storekeeper). Steps: contractors drawer (record an invoice for the unbilled round, approve as finance, release, script a
permanent failure with `POST /v1/dev/sanitation-simulator {action:'payout.script',steps:['permanent']}` and retry) → consumables drawer (issue,
see low stock) → sensors drawer (register a sensor, post readings with `Authorization: Bearer <deviceKey>` to `/v1/sanitation/sensors/readings`, inspect the round).

## Checks

- `node --test test/*.test.ts` (355 tests, one pre-existing skip)
- `MONGODB_URI=… node dev/mongo-sanitation-ops-check.ts` (replica set; ClickHouse reconciliation with `CLICKHOUSE_URL`)
- `node dev/browser/sanitation-ops-ui.mjs` (Chrome, two temples, simulators)

## Departmental decisions needed

SN-1 … SN-16 (SN-13 contractor crews, SN-14 invoices and payouts, SN-15 consumables, SN-16 sensors), each with the approver named in the policy file.
Not built: live SMS provider, live payment rails, bank or tax rules (TDS, GST), contractor onboarding KYC, procurement of consumables beyond module 7,
real device provisioning and signing.
