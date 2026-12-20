# Jewellery & Heritage (Module 15)

Branch `jewellery-heritage` from `main` 2e1ca94. Local only: synthetic fixtures, a simulated insurer, no outbound messages, no credentials. Nothing
here claims departmental approval. (Numbering confirmed by the owner on 2026-12-08: Module 13 Festival Control, 14 Pilgrim Amenities, 15 Jewellery &
Heritage, 17 Staff & Governance.)

The module extends the Fund Collection **valuables register** (`valuables` records, the same `{code}/VAL-{year}/{seq}` register numbers) rather than
creating a second register, so every item keeps its lineage back to its hundi opening or its intake record. Ten departmental rules, **JH-1 … JH-10**, live
in `server/src/heritage-policy.ts` and are decided through the Ministry pilot-rule path (family JH: propose, review by a different person, decide by a
third with an authority instrument). A decision recorded by synthetic accounts is labelled `approved-synthetic-fixture` and is never production eligible.
In production every heritage write and the module activation are refused (`heritage_rules_pending`) until each rule has a non-synthetic approved version.
The module key is `heritage` on the hospitality module gate (two-person Ministry activation); Fund Collection must also be active at the temple.

## Scope built

| Area | Where |
|---|---|
| Intake of gifts, inventory and transfers-in, idempotent by request key; new item is awaiting custody (JH-1) | `src/heritage.ts` `intake` |
| Custody receipt by a different custodian (existing `/v1/hundi/valuables/custody`) | `src/hundi.ts` |
| Valuation, revaluation history, independent approval above a threshold (JH-2); the legacy value call refuses to overwrite a valuation (`revaluation_required`) | `src/heritage.ts`, `src/fund-valuables.ts` |
| Ritual issue: request, authorisation (authority instrument; not the requester, recipient or custodian), hand-over, acknowledgement, hand-back, receipt with weight and condition checks (JH-3, JH-4), overdue sweep | `src/heritage.ts`, `src/heritage-ops.ts` `sweep` |
| Inspections by an inspector who holds none of the items, line by line, countersigned by a different person; discrepancies (missing, weight, condition, location) with owner, response, closure, escalation to the temple then the Ministry (JH-5, JH-6) | `src/heritage-ops.ts` |
| Insurance cover proposed by an accountant, approved by a different person, bound and claimed through the simulated insurer, under-insurance flag, renewal notices (JH-7) | `src/heritage-ops.ts`, `src/heritage-insurer.ts` |
| Loss, theft and damage incidents: report, investigate, claim, recover, repair, close or write off by an independent approver (JH-8) | `src/heritage-ops.ts` |
| Ministry oversight: counts and statuses, no names; values and descriptions only if JH-9 allows | `/ministry/heritage`, `/v1/ministry/heritage*` |
| In-app notifications (JH-10) | `module: 'heritage'` in the shared notification store |
| Pages and drawers (temple and Ministry), nav, drawer error texts | `src/heritage-pages.ts`, `temple.ts`, `ministry.ts`, `assets/staff/drawer.js` |

**EO's own request (decided 2026-12-20).** When the executive officer asks for a ritual issue (the only heritage request the EO's seat can make), it is authorised on the spot, no second person is needed, and the decision is marked: the reason starts "Auto-approved: own request of the executive officer.", the evidence event carries `autoApproved: true`, and the issue page shows an "Auto-approved" chip. It works in both EO seats (ordinary and final-decision). Everyone else keeps the same-person rule: the requester, the recipient and the custodian never authorise it. Tests: `test/heritage-eo-auto-approve.test.ts`.

Reused: Fund Collection valuables, store and Mongo transactions; Roles and authority instruments; Calendar and Rituals (recipient eligibility from the
current assignment, optional ritual link); the evidence chain (every allowed and refused action) and lineage. No new roles or permissions.

## Role mapping (engineering proposal; blueprint not in repo)

| Who | Permission | Does |
|---|---|---|
| Asset custodian | `asset.custody.record` | Intake, custody, hand-over and receipt, discrepancy responses, recovery and repair |
| Asset valuer | `asset.valuation.record` | Valuations and revaluations; inspections (never of items held) |
| Finance approver | `adjustment.approve` | Revaluation, cover, discrepancy and incident approvals (not the initiator) |
| Appointed administrator | `policy.approve` | Authorises ritual issue; countersigns inspections (not the requester or inspector) |
| Executive officer / ritual lead | `slot.configure`, `ritual.schedule.propose` | Requests a ritual issue |
| Priest (ritual worker) | `ritual.fulfil` | Receives, acknowledges and hands back; sees only items issued to them |
| Accountant | `finance.reconcile` | Proposes and binds cover; lodges claims |
| Ministry | `oversight.*` | Counts and statuses only |

## Walkthrough

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_HERITAGE_SEED=local node dev/demo.ts
```
Password `Demo-Local-Only-2026`. Logins: `demo-asset-custodian` (clerk), `demo-second-custodian` (holds the items), `demo-asset-valuer`,
`demo-finance-approver`, `demo-tariff-approver` (administrator), `demo-priest`, `demo-second-priest`, and `demo` (officer, accountant, same person as every
super-user role). The seed activates Fund Collection and the module at A and B, records JH-1 … JH-10 as synthetic fixtures, four valued items at A (one with
a requested ritual issue, two under bound simulated cover, one with an open damage incident) and one at B.

## Checks

- `npx tsc --noEmit`; `node --test test/*.test.ts` (heritage: `heritage*.test.ts`)
- `MONGODB_URI=… node dev/mongo-heritage-check.ts` (10 checks; `CLICKHOUSE_URL` adds reconciliation)
- `node dev/browser/heritage-ui.mjs` (Chrome, two temples, Ministry districts, JH rules; 10 checks, 25 screenshots)

## Decisions needed before activation

JH-1 intake kinds and evidence, JH-2 revaluation interval and approval threshold, JH-3 issue authorisation, window and value limit, JH-4 weight tolerance
and overdue grace, JH-5 inspection interval and countersignature, JH-6 discrepancy response and escalation times, JH-7 insurance threshold, renewal notice
and under-insurance alert, JH-8 incident kinds, police reference for theft, reporting time and write-off authority, JH-9 what the Ministry sees, JH-10
notification events. Also: the role mapping above, how write-offs post to the books, how claim settlements are paid, and which insurers are integrated.

## Not built

Live insurer integration (simulator only: synthetic policy and claim references, claim outcomes decided in development), claim payments, journal posting of
write-offs and settlements, appraisal documents and photographs, SMS and e-mail, bulk import of an existing inventory.
