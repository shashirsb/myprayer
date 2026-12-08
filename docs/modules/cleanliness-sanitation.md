# Cleanliness and sanitation (module 12)

Branch `cleanliness-sanitation` from `main` 3371465 (merge of PR #16). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation. The twelve departmental rules **SN-1 … SN-12** are configurable policy in
`server/src/sanitation-policy.ts`, each with a proposed value, a rationale and a named approver. **None has a departmental decision yet.**
In production every sanitation write is refused and module activation is refused (`sanitation_rules_pending`) until every rule has a
non-synthetic approved version for the temple's district.

The product blueprint and role blueprint documents are not in the repository; the role catalogue (`server/src/roles.ts`, unchanged) and the
obligations register were used as authority. The role mapping below is an engineering proposal recorded in the policy file.

| Who | Permission | What it allows |
|---|---|---|
| Executive officer | `slot.configure` | Registers areas (rooms and assets linked), drafts checklist versions, reopens, level-2 escalations |
| Appointed administrator, a different person | `policy.approve` + current authority instrument | Approves or rejects checklist versions (never the drafter) |
| Sanitation supervisor (`module-supervisor`) | `module.tasks.assign` | Schedules, assigns, cancels, inspects, reinspects, reopens |
| Housekeeping supervisor (`accommodation-supervisor`) | `room.task.assign` | Inspects and reinspects (they already inspect room turnover) |
| Cleaner (`housekeeper`) | `room.task.complete` | Records rounds assigned to them; completes corrective actions they own; sees only their own work (SN-4) |
| Maintenance supervisor | `work.order.assign` | Owns repair actions, which run as asset work orders (module 8) |
| Ministry readers | jurisdiction-scoped read | Counts, overdue rounds and actions, rule status; no staff names (SN-11), no photos, no writes |
| Ministry registry operator / approvers | `registry.propose` / `registry.approve` | Propose, review and decide SN rule versions; two-person module activation |

## Scope checklist

| Item | Where | Status |
|---|---|---|
| Temple-scoped cleaning areas (category, location, linked rooms and assets, retire) | `sanitation.ts` `createArea`, `updateArea` | built |
| Versioned checklists (checksummed items, critical and photo flags), independent approval, superseding | `draftChecklist`, `decideChecklist` (SN-2) | built |
| One-off, daily and weekly rounds with cleaner assignment and due times; each round freezes its checklist version | `schedule`, `assign`, `cancel` (SN-3) | built |
| Round record item by item with required photos; late records marked | `submit`, `attachEvidence` (SN-4) | built |
| Independent inspection (not the cleaner) with results, severities, notes or photos for failures | `inspect` (SN-5) | built |
| Corrective actions with owner and deadline per failure; repairs open a maintenance work order on the linked asset | `inspect`, `completeAction`, `reassignAction`, `assets.openFaultOrder` (SN-6) | built |
| Overdue rounds (missed, not inspected) and actions escalate to supervisors, then the executive officer | `sweep` (SN-7) | built |
| Independent reinspection (photo for critical items) verifies actions and closes; failed items go back with a new deadline | `reinspect` (SN-8) | built |
| Reopening a closed round within a window, fresh independent inspection | `reopen` (SN-9) | built |
| Accommodation readiness: a critical failure holds the area's rooms; booking, check-in and tonight's availability refuse them until closure | `housekeeping.ts` `sanitationHold` (SN-10) | built |
| Ministry oversight, jurisdiction scoped and read only | `ministryView`, `ministryTemple` (SN-11) | built |
| Notifications (assignment, inspection due, action assigned, reinspection due, escalation, reopen) with dedupe and retries | shared `ritual_notifications` store and `rituals.deliver` (SN-12) | built |
| Audit trail of every step and refusal; reporting with ClickHouse lineage | evidence chain, `report`, `dev/mongo-sanitation-check.ts` mart reconciliation | built |
| SN-1 … SN-12 as configurable policy with approval mechanism and production gate | `sanitation-policy.ts`, `pilot-rules.ts` (SN family), `hospitality-core.ts` | built; departmental decisions pending |

## Flow

```
EO: area (+ rooms, assets) ─► checklist version ─► approved by a different administrator
Supervisor: schedule rounds (once/daily/weekly, due time, cleaner) ─► cleaner notified
Cleaner: record items (+ photos) ─► supervisors notified ─► independent inspection
   pass ─► closed
   fail ─► corrective action per failed item (owner, deadline; repair ─► asset work order) ─► rooms held on a critical failure
        ─► owner completes (+ photo) ─► independent reinspection (+ photo for critical) ─► closed, holds released
Overdue round or action ─► escalation level 1 (supervisors) ─► level 2 (executive officer)
Closed ─► reopened (category, reason) ─► fresh independent inspection
```

| Step | Screen (right drawer) | JSON |
|---|---|---|
| Overview: rounds, attention list, actions, areas | `/temple/sanitation` | `GET /v1/sanitation` |
| Areas | `/temple/sanitation/areas/new`, `/areas/{id}` | `POST /v1/sanitation/areas`, `/areas/update` |
| Checklists | `/temple/sanitation/checklists`, `/checklists/{id}` | `POST /v1/sanitation/checklists`, `/checklists/decide` |
| Schedule | `/temple/sanitation/schedule` | `POST /v1/sanitation/rounds` |
| Round: record, inspect, reinspect, reopen, assign, cancel, photos, trail | `/temple/sanitation/rounds/{id}` | `POST /v1/sanitation/rounds/submit`, `/inspect`, `/reinspect`, `/reopen`, `/assign`, `/cancel`; `POST /v1/sanitation/evidence` |
| Corrective action | `/temple/sanitation/actions/{id}` | `POST /v1/sanitation/actions/complete`, `/actions/reassign` |
| Notifications | `/temple/sanitation/notifications` | `GET /v1/sanitation/notifications`, `POST /v1/sanitation/notifications/read` |
| Report | `/temple/sanitation/report` | `GET /v1/sanitation/report` |
| Ministry oversight and module enablement | `/ministry/sanitation`, `/ministry/sanitation/temples/{id}` | `GET /v1/ministry/sanitation`, `/temple`; `POST /v1/hospitality/module/propose`, `/decide` |
| SN rules | `/ministry/sanitation/rules` | `POST /v1/hospitality/rules/propose`, `/review`, `/decide` |

MongoDB collections: `sanitation_areas`, `sanitation_checklists`, `sanitation_rounds`, `sanitation_series`, `sanitation_corrective_actions`,
`sanitation_evidence`; notifications share `ritual_notifications` (field `module: 'sanitation'`).

## Rules enforced on the server

- **Temple scope.** Another temple's records are refused as if missing; the refusal is evidenced in the actor's own temple.
- **Independence.** The checklist drafter cannot approve; the cleaner cannot inspect (`inspector_not_independent`); anyone who cleaned, owned
  or completed work on the round cannot reinspect (`reinspector_not_independent`); SN-8 can also exclude the first inspector.
- **Idempotency.** Every write takes a request key; a replay returns the first result, a different body under the same key is refused.
- **Concurrency.** Version fences and partial unique indexes give one live round per area and start, one inspection outcome per round state,
  one work order per asset, one notification per recipient, channel and change.
- **Evidence.** Photos are resized, stripped of metadata and kept privately per temple; they are linked only when the step is recorded.
  The Ministry never receives photos or staff names.

## Demo

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_SANITATION_SEED=local node dev/demo.ts
```

Password `Demo-Local-Only-2026`. Logins: `demo` (executive officer, Ministry readers), `demo-tariff-approver` (appointed administrator: checklist approver),
`demo-sanitation-supervisor`, `demo-sanitation-inspector` (`module-supervisor`), `demo-cleaner`, `demo-second-cleaner` (`housekeeper`),
`demo-maintenance-supervisor`. The seed activates the module at Synthetic Temples A and B, records SN-1 … SN-12 as **labelled synthetic
fixtures** (order reference `SYNTHETIC-FIXTURE/SN-n`, never departmental), and creates a passed-then-reopened round, a toilet block failure
with a repair work order, an accommodation critical hold with an overdue action, a missed round, and at temple B a failed, corrected and
independently closed round, plus a week of scheduled rounds.

## Checks

- `node --test test/sanitation.test.ts test/sanitation-scope.test.ts`
- `MONGODB_URI=… node dev/mongo-sanitation-check.ts` (replica set; ClickHouse reconciliation when `CLICKHOUSE_URL` is set)
- `node dev/browser/sanitation-ui.mjs` (Chrome, two temples; waits for the scheduled round's real start time, up to 17 minutes)

## Departmental decisions needed

SN-1 … SN-12, each with the approver named in `sanitation-policy.ts`. The follow-up (`sanitation-operations.md`) added SMS simulation, contractor crews and payouts, consumables and sensors with SN-13 … SN-16. Not built: public devotee feedback on cleanliness (grievances cover complaints) and live providers.
