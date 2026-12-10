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

## Not built (as of Module 13; see the pre-GCP batch 9 section below for what has since been added)

Live SMS or public-address provider; devotee-facing notifications; live gate and ticketing counts feed (counts are entered by marshals);
counters are plan and session tracking only (no sales); panchanga and utsava link only at plan creation; new roles or permissions.

## Pre-GCP batch 9 extensions (M13-01, M13-02, M13-03)

Local branch `pre-gcp-batch-9` (from main 7571cd1). Screens: `/temple/festival-extensions/<festival>` (linked from the festival page) and
`/ministry/festival-extensions` (counts only, plus the FV rules for the registry roles). Outside systems are simulators; production refuses every
write until FV-1 … FV-7 are decided by the department (`festival_extension_rules_pending`), on top of the FE gate.

- **M13-01 notifications, public address, counter sales, attendance feeds** (`src/festival-extensions.ts`).
  - Devotee SMS: consent recorded at the control room or by staff on a help-desk counter shift (purpose `festival-updates`, the shared SH-03
    consent and unsubscribe store); a published notice is texted once to consenting devotees by a control-room person who did not draft it; daily cap (FV-1).
  - Public address (simulator): emergency plays at once; routine waits for a second person; failed plays retry with backoff in the sweep (FV-2).
  - Counter sales: price list drafted by the officer and approved by a different approver; sales only at an open counter by a cashier on a
    checked-in counter shift or the control room; cash or simulated UPI (`SIMUPI-…`); receipts numbered per temple; voids asked by the seller and
    decided by an independent control-room person within the void window; closing declares cash, a difference above tolerance waits for an
    independent acceptance; every sale, void and accepted difference is posted to `festivalJournal` on a demo chart of accounts (FV-3, FX-1 pending).
  - Attendance feeds: a gate-counter feed is registered per zone; its device key is shown once and stored only as a SHA-256 hash; devices post to
    `POST /v1/festival/feed/readings` (Bearer key); late, future and oversized batches are refused; sequence numbers deduplicate; gaps are
    counted; occupancy becomes a zone count (`feed:CODE`) and a red level notifies the control room (FV-4). Simulator: `dev/festival-feed-sim.ts`.
- **M13-02 calendar-version impact review** (`src/festival-planning.ts`): a newer approved utsava source (or panchanga adoption) that moves,
  cancels or changes the plan's calendar entry or procession days opens one review per festival (scan by the officer or control room, or the
  sweep); going live is blocked while it is open (FV-5). The officer either realigns (every dated item moves; the plan returns to draft) or keeps
  the plan, which a different approver confirms.
- **M13-03 demand forecast and referrals**: the forecast takes the peak per day and zone from earlier closed festivals of the same calendar
  festival or code family, applies growth, or falls back to a default share of capacity; it recommends gate rate and marshals and is checked
  against actual counts (FV-6). Referrals of incidents to an agency go through the referral simulator; summaries with phone numbers, ID numbers or
  emails are refused; unacknowledged referrals retry and escalate (FV-7).

Checks: `node --test test/festival-extensions.test.ts test/festival-planning.test.ts` (10, including the FV production gate);
`MONGODB_URI=… node dev/mongo-festival-ext-check.ts` (10 concurrency and isolation checks);
`node dev/browser/festival-ext-ui.mjs` (Chrome, port 8131, 10 checks, 13 screenshots).

Decisions needed from the department: FV-1 … FV-7 (values, rationale and approver in `src/festival-extensions-policy.ts`). Still not connected:
live SMS gateway, speakers, payment rails, gate-counter hardware and agency systems.
