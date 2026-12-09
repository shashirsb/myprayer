# Government Oversight (Module 18)

Branch `government-oversight` from `main` 2e1ca94, then merged with `main` b37a00b (Module 14 merged). Local only: synthetic fixtures, no outbound SMS, no
credentials, nothing pushed, no activation. Nothing here claims departmental approval; the blueprint documents are not in the repo, so the numbered
scope below is the one in the owner's request of 2026-12-08.

Ten departmental rules, **OV-1 … OV-10**, live in `server/src/oversight-policy.ts` and are decided through the Ministry pilot-rule path (family OV:
propose, review by a different person, decide by a third with a recorded order). A decision recorded by synthetic accounts is labelled
`approved-synthetic-fixture` and is never production eligible. In production every oversight write and the module activation are refused
(`oversight_rules_pending`) until each rule has a non-synthetic approved version. The module key is `oversight` on the hospitality module gate
(two-person Ministry activation).

## Numbered scope

| # | Scope | Where |
|---|---|---|
| 18.1 | Jurisdiction-scoped dashboards: counts by signal, level, age, district, temple, remediation and visits; trend; scope is the officer's own state or district | `src/oversight-views.ts` `dashboard`, `/ministry/oversight` |
| 18.2 | Evidence drill-down: every count opens the list of records it counts (same scope rule, length limited); each flag opens its facts, escalation trail, responses, steps, visits and the evidence chain in the right drawer | `list`, `detail`, `/ministry/oversight/flags` |
| 18.3 | Configurable red-flag rules (OV-1 thresholds per signal, OV-2 severity) over records other modules keep: governance findings and directions, inspections, committees, grievances, sanitation actions, work orders, rent demands; nothing is copied | `signalsFor` in `src/oversight-flags.ts` |
| 18.4 | Deduplication: one live flag per temple, signal and subject; a repeated or concurrent scan updates it; cooldown after closure, then a new flag that records the earlier one (OV-5) | `applyCandidate` |
| 18.5 | Escalation beyond the executive officer: unanswered flags move to district officers, then state officers (OV-4); manual escalation with a reason; each new level and the temple told once | `escalateDue`, `escalate` |
| 18.6 | Response and closure: executive officer answers with a remediation plan; officers return or acknowledge; closure by an officer with the closing power under an authority instrument who did not answer (OV-3, OV-6) | `respond`, `returnResponse`, `close` |
| 18.7 | Inspection and remediation follow-up: steps with deadlines reported by the temple and verified by an inspector who did not create them; follow-up visits, missed visits, unsatisfactory visit escalates and reopens (OV-6, OV-7) | `setRemediation`, `scheduleVisit`, `recordVisit`, `followUpDue` |
| 18.8 | Controlled audit evidence exports: one district, purpose, independent approver under an instrument, generated at first download, requester-only, expiry, download limit, row limit, sha256, pseudonymised actors, formula-safe CSV, revocation (OV-8) | `src/oversight-exports.ts` |
| 18.9 | Notifications through the shared outbox (`module: 'oversight'`), record numbers only (OV-10) | `notify` |
| 18.10 | Pages for temple (`/temple/oversight`) and Ministry (`/ministry/oversight`: dashboard, flags, visits, exports, rules OV-1..OV-10, module enablement) | `src/oversight-pages.ts` |

Reused: governance (findings, directions, inspections, committees), grievances, sanitation actions, maintenance work orders, rent demands, the module gate,
pilot rules, notifications outbox, evidence chain and right drawer. New permissions are added to existing roles; no new role.

## Role mapping (engineering proposal; to be confirmed with OV-1 … OV-10)

| Who | Permission | Does |
|---|---|---|
| Executive officer | `oversight.flag.respond` | Sees own temple's flags, responds, reports remediation done |
| Jurisdiction reviewer | `oversight.flag.act` | Acknowledge, return, escalate, set steps, schedule visits (district) |
| Assistant commissioner | `act`, `oversight.flag.close`, `oversight.export.request` | As above, closes under an instrument, requests exports |
| Deputy commissioner, HRI&CE commissioner | `act`, `close`, `request`, `oversight.export.approve` | As above, and approves exports (a different officer from the requester) |
| Ministry auditor | `oversight.export.request` | Requests exports; cannot approve or close |
| Inspector | `inspection.record` | Records visits named for them |
| State oversight reader | `oversight.state.read` | Reads state counts and records; cannot act |

## Walkthrough

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_OVERSIGHT_SEED=local node dev/demo.ts
```
Password `Demo-Local-Only-2026`. Logins: `demo-ov-deputy` (`deputy-commissioner@syn-state@syn-dist-1` or `…@syn-dist-2`), `demo-ov-second-deputy`,
`demo-ov-assistant`, `demo-ov-auditor`, `demo-ov-state-reader`, `demo-ov-second-inspector`, plus `demo` as executive officer at temple A and B. The seed
activates oversight at A and B, approves OV-1..OV-10 as synthetic fixtures, and leaves five overdue-rent flags of different ages (one answered with a plan,
two at the state level at A; two at the district level at B) and an export awaiting approval.

## Checks

- `npx tsc --noEmit`; `node --test test/*.test.ts` (`test/oversight.test.ts` 14 tests, `test/oversight-seed.test.ts`)
- `MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/mongo-oversight-check.ts` (8 checks, Mongo 7 and 8)
- `node dev/browser/oversight-ui.mjs` (Chrome, two temples and two districts; 10 checks, 13 screenshots)

## Decisions needed before activation

OV-1 signals and thresholds (commissioner), OV-2 severity (commissioner), OV-3 response periods (commissioner), OV-4 escalation periods and chain
(secretary), OV-5 cooldown and cleared flags (commissioner), OV-6 closure and remediation (commissioner), OV-7 visits (commissioner), OV-8 exports
(secretary with the Law Department), OV-9 dashboards (commissioner), OV-10 notifications (commissioner). Also: the role and permission mapping above;
whether district officers may act on flags already at the state level; one-district exports only (no state-wide export); closure authority per level; the
actor pseudonym policy and export retention; and what lies above the state officers.

## Not built

Live SMS delivery (the adapter is the shared simulator); state-wide exports; an escalation level above the state officers; ClickHouse reconciliation;
new roles; signals from modules not yet built.

## Sources added in pre-GCP batch 2 (M18-03)

OV-1 now also watches three sources added after module 18 (proposed thresholds, demo policy only; an approved OV-1 version that lists its own signals keeps them off until the department adds them):

- `amenity_refund_overdue`: a cancelled vehicle-service booking whose refund is not paid `amenityRefundOverdueDays` (7) after it fell due; high when the provider outcome is unknown.
- `works_milestone_overdue`: an uncertified milestone of an active works contract `worksMilestoneOverdueDays` (14) past its due day (one flag per milestone).
- `works_bill_unpaid`: an approved works bill not paid `worksBillUnpaidDays` (30) after approval; high when the payout failed.

Heritage (Module 15) signals read the fund-collection store when it is configured (`heritageFunds`):

- `heritage_return_overdue`: a valuable issued for a ritual (handed over, issued or return offered) not returned `heritageReturnOverdueDays` (1) after its due time; always high.
- `heritage_discrepancy_overdue`: an open valuables discrepancy `heritageDiscrepancyOverdueDays` (7) past its due day; high when escalated to the Ministry.
- `heritage_cover_lapsed`: the last bound or renewed insurance cover ended `heritageCoverLapsedDays` (1) ago and no cover is in force.

Tests: `server/test/oversight-sources.test.ts` (both sets).

## Pre-GCP batch 7: M18-01 drill-downs and evidence, M18-02 packs, disclosures and privileged review

**M18-01 (verified, gaps fixed).** Every count on the Ministry dashboard now links to a drill-down that returns exactly the flags it counts. Before
this, "Escalated" linked to level 1 only (level-2 flags were missing) and "Response overdue" linked to every open flag; aging and weekly trend
counts had no drill-down. The list accepts `escalated=yes`, `overdue=yes` (or `status=overdue`), `age=0-7|8-30|31+` and `week=<Monday>`
(`src/oversight-views.ts`, `flagQueryKeys`). A flag read re-verifies the whole evidence hash chain and shows "Evidence chain verified" or the
event where it breaks (`integrity` in `/v1/oversight/flag`).

**M18-02 (built, rules OP-1 … OP-3 provisional, `src/oversight-packs-policy.ts`).** `src/oversight-packs.ts`, pages `/ministry/oversight/packs`:
- Monthly pack (OP-1): one district, one ended month; counts of flags, remediation, visits, exports and per temple, no names and no free text;
  canonical JSON sealed with SHA-256; released only by a different holder of `oversight.export.approve` under an instrument. A released pack never
  changes; reading it re-checks the checksum and lists figures that now differ from the records (`drift`). A corrected pack supersedes it with a
  reason and its own independent release; both stay readable.
- Public disclosure (OP-2): drafted only from a released pack; counts above zero and below `suppressBelow` (5) become "<5"; exports and people are
  never disclosed and per-temple counts only if the rule says so. Published after an independent approval at `/oversight-disclosures/<id>` (HTML)
  and `/v1/public/oversight-disclosures/<id>` (JSON); withdrawable with a reason, after which the page says it was withdrawn.
- Privileged access review (OP-3): every Ministry assignment in the district (and state level) holding `oversight.flag.act`, `.close`,
  `oversight.export.request` or `.approve`, with its use in the window from the evidence chain; findings `many_downloads`,
  `repeated_approvals_of_one_requester`, `unused_privilege`. Each holder is retained (a finding needs an explanation) or recommended for removal by
  someone other than that holder; removal recommendations are listed for the commissioner. Production refuses all three as
  `oversight_pack_rules_pending` until OP-1 … OP-3 are departmentally approved.

Tests: `server/test/oversight-packs.test.ts` (5).
