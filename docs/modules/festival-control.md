# Festival Control (Module 13)

Branch `festival-control` from `main` 75a6738. Local only: synthetic fixtures and local services, no outbound SMS, no credentials. Nothing here
claims departmental approval. (Numbering: Festival Control is Module 13; Staff & Governance, cases and court orders is Module 17.)

Thirteen departmental rules, **FE-1 … FE-13**, live in `server/src/festival-policy.ts` and are decided through the Ministry pilot-rule path
(family FE: propose, review, decide). A decision recorded by synthetic accounts is labelled `approved-synthetic-fixture` and is never production
eligible. In production every festival write and the module activation are refused (`festival_rules_pending`) until each rule has a non-synthetic
approved version. The module key is `festivals` on the hospitality module gate (two-person Ministry activation; strict gate for live operations,
`festivals_module_not_active`).

## Scope built

| Area | Where |
|---|---|
| Festival plans, approval (FE-1), zones, gate and meal capacity (FE-3), processions (FE-2), temporary counters (FE-4), shuttles and accessible routes (FE-7), control-room contacts (FE-8) | `src/festival.ts` |
| Shifts and assignments (FE-5, person-day fence across temples), crowd counts and queue actions (FE-6), incidents and escalation (FE-10), notices with revisions (FE-8), sanitation requests linked to rounds (FE-9), shuttle departures | `src/festival-ops.ts` |
| After-action review with findings and follow-ups (FE-12) | `src/festival-review.ts` |
| Notifications (FE-13) via the shared outbox, `module: 'festival'` | `src/rituals.ts` |
| Pages and drawers (temple and Ministry) | `src/festival-pages.ts`, nav in `temple.ts` / `ministry.ts` |
| Public notices (no names) | `GET /v1/public/temples/{code}/festival` |
| Ministry oversight, jurisdiction scoped, read only (FE-11) | `/ministry/festivals`, `/v1/ministry/festivals*` |

Reused: Calendar and Rituals (festival link, priest fence), Sanitation (areas, rounds), Counters, Food and Prasada (meal capacity), audit and
lineage flow. No new roles or permissions.

## Role mapping (engineering proposal; blueprint not in repo)

| Who | Permission | Does |
|---|---|---|
| Executive officer | `slot.configure` | Drafts and edits plans, shifts, notices; publishes notices |
| Approver (a different person) | `policy.approve` | Approves or rejects plans and the after-action review |
| Control room (module supervisor) | `module.tasks.assign` | Queue actions, incident handling, notice drafts, sanitation requests, departures |
| Marshal (crowd worker) | `incident.report`, `queue.task.read` | Own shift, check-in, counts, incidents |
| Volunteer | `queue.task.read` | Own shifts only |
| Ministry | `oversight.*` | Counts only, no names or text |

## Walkthrough

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_SANITATION_SEED=local MYPRAYER_DEMO_FESTIVAL_SEED=local node dev/demo.ts
```
Password `Demo-Local-Only-2026`. Logins: `demo-festival-control`, `demo-marshal`, `demo-second-marshal`, `demo-volunteer`, `demo-second-volunteer`
plus existing officer and approver personas. The seed creates live festival RATHA-DEMO at temple A and a draft UTSAVA-DEMO at temple B.

## Checks

- `npx tsc --noEmit`; `node --test test/*.test.ts`
- `MONGODB_URI=… node dev/mongo-festival-check.ts` (12 checks; `CLICKHOUSE_URL` adds reconciliation)
- `node dev/browser/festival-ui.mjs` (Chrome, two temples, Ministry districts, FE rules; 16 checks, 29 screenshots)

## Decisions needed before activation

FE-1 plan approval, FE-2 processions, FE-3 gate and meal capacity, FE-4 counters, FE-5 shifts and rest, FE-6 crowd thresholds, FE-7 shuttles and
accessible routes, FE-8 contacts and notices, FE-9 sanitation coordination, FE-10 incidents and escalation, FE-11 Ministry oversight, FE-12
after-action review, FE-13 notifications. Approvers are named per rule in the policy file (commissioner or district authority).

## Not built

Live SMS or public-address provider; devotee-facing notifications; live gate and ticketing counts feed (counts are entered by marshals);
counters are plan and session tracking only (no sales); panchanga and utsava link only at plan creation; new roles or permissions.
