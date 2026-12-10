# Devotee support and grievances (module 10, first slice)

Branch `devotee-grievances` from `main` 80aab27 (merge of PR #14). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation; every rule the department must confirm is listed under **Departmental decisions**
(GR-1 … GR-8) and is a labelled demo default in `server/src/grievance-policy.ts`, shown on every grievance screen.

**Authority used.** The role catalogue in `server/src/roles.ts` already had the support roles: `helpdesk-operator` (`support.request.read`,
`support.request.route`) and `grievance-officer` (`support.request.read`, `support.request.resolve`, a case action that needs a case-bound
assignment). No new role and no new permission. Temple oversight (`temple.operations.read`, `audit.read`, e.g. the executive officer) sees case
metadata and overdue lists; Ministry readers with `oversight.state.read` or `oversight.jurisdiction.read` see overdue cases in their scope.
Obligations register items this slice maps to: `ENG-privacy` (complaint text and contact minimised and kept out of audit and the mart),
`ENG-records-retention` (contact erasure, GR-5), `RN-18.23-audit-trail`, `ENG-outbox-lineage`, `ENG-activation-gate` (module gate; production activation refused until GR-1 … GR-8 are confirmed).

## The slice

```
public page (kn/en) ─┐                                  ┌─► respond (assigned officer) ─► resolve (assigned officer) ─► private status
                     ├─► case + reference + access code ─► triage and assign (help desk) ─┤      shows response and resolution
help desk (drawer) ──┘                                  └─► overdue for the assigning supervisor; escalated to the EO 48 h later (GR-4)
```

| Step | Server (`server/src/grievances.ts`) | Screen |
|---|---|---|
| Public intake | `submitPublic` (anonymous; idempotent by request key; `{code}/GRV/000001`; returns the access code once and on a replay) | `/temples/{code}/grievances` (Kannada; `?lang=en`) |
| Help-desk intake | `recordForDevotee` (channel help desk, phone or letter) | `/temple/grievances`, drawer `/temple/grievances/new` |
| Private status | `statusCheck` (reference and access code; unknown reference and wrong code give the same 404; lockout) | same public page |
| Triage and assign | `assign` (category, priority, an eligible grievance officer of the temple; stale version refused) | case drawer `/temple/grievances/cases/{id}` |
| Internal note | `addNote` (help desk or assignee; never shown to the devotee; does not change the case version) | case drawer |
| Respond / resolve | `respond`, `resolve` (assigned officer only; respond before resolve; stale version refused) | case drawer |
| Overdue | `overview` (overdue list for help desk, oversight and the officer's own cases; escalated chip) | `/temple/grievances` |
| Ministry | `ministryView`, `ministryCase` (only cases that missed the deadline, restricted fields, action-only history) | `/ministry/grievances`, drawer `/ministry/grievances/cases/{id}` |
| Module enablement | existing `/v1/hospitality/module/propose|decide` with module `grievances` (two Ministry people) | `/ministry/grievances` |
| Retention | `purgeDue` from the existing hospitality sweep (erases name and contact 180 days after resolution) | — |

JSON: `POST /v1/public/temples/{code}/grievances`, `/v1/public/temples/{code}/grievances/status`, `/v1/grievances/cases`,
`/v1/grievances/cases/assign|notes|respond|resolve`; `GET /v1/grievances`, `/v1/grievances/case?id=`, `/v1/ministry/grievances`,
`/v1/ministry/grievances/case?id=`.

Records live in the hospitality store (same transactions, unique indexes and evidence as modules 6–9): `grievance_cases` (unique per temple:
request key and number) and `grievance_status_checks` (failed-code counters, kept apart so status checks never conflict with staff actions).

## Rules enforced on the server

- **Private status.** The reference is sequential and predictable, so it is never enough. The access code is an HMAC-SHA256 of the case ID with
  `MYPRAYER_GRIEVANCE_KEY` (32 bytes, base64; required outside development), 12 characters from an unambiguous alphabet. It is never stored,
  compared in constant time, and returned again on a replay of the same request key. Unknown references, wrong codes and a reference used on
  another temple's page all return `404 not_found`; five wrong codes in 15 minutes lock the reference for 15 minutes (`429 status_check_locked`).
- **Data minimisation.** Only the complaint text, an optional name and an optional phone or e-mail (with explicit consent). Lists never show
  the text. Text and the masked contact are shown only to the help desk and the assigned officer; the full contact only on request, which is
  evidenced (`grievance.contact.read`) without the value. Executive officers and auditors see metadata only.
- **Internal versus public.** Notes are internal and never returned by the status check; only the response and the resolution summary are.
- **Audit and reporting.** Evidence detail carries flags (`hasName`, `hasContact`), category, priority, status and IDs, never text, names or
  contacts. Checked against the evidence collection and the local ClickHouse mart in `server/dev/mongo-grievances-check.ts`.
- **Assignment.** Only a current, case-bound `grievance-officer` assignment of the same temple is eligible; the case stores that assignment's
  `caseId` and the respond/resolve check uses it, plus the same person and assignment ID. Reassignment ends the previous officer's access.
- **Conflicts and retries.** Every write carries a request key (replays return the first result; a key reused for different content is
  refused). Status changes carry the version the person saw; a changed case is refused with `case_changed`, a responded or resolved one with
  `case_already_responded` / `case_resolved`.
- **Tenancy.** Every read and write is scoped to the actor's temple; cross-temple attempts are refused and recorded in the actor's own temple
  with `crossTenant`. Ministry reads are limited to state and jurisdiction.
- **Module gate.** Intake (public and help desk) needs the temple's `grievances` module to be active; cases already open can still be
  processed. In production, activation is refused with `grievance_rules_pending` until GR-1 … GR-8 are confirmed.

## Departmental decisions (demo defaults, not approved)

| ID | Demo default | Needs |
|---|---|---|
| GR-1 | Nine categories with a default priority (safety urgent; donations and staff conduct high; others normal) | Category list and priorities |
| GR-2 | First response due 24 h (urgent), 72 h (high), 7 days (normal) after intake | Service standards |
| GR-3 | Help desk records, triages and assigns; case-bound grievance officer responds and resolves; EO and auditors see metadata | Role mapping |
| GR-4 | Overdue for the assigning supervisor and help desk; escalated to the EO 48 h past the deadline; no notifications | Escalation ladder and notices |
| GR-5 | Name and contact erased 180 days after resolution; text, response and resolution kept | Retention periods and legal basis |
| GR-6 | Ministry sees counts, overdue cases (reference, category, priority, dates, roles, status) and their audit history only | Oversight fields |
| GR-7 | 12-character access code; 5 wrong codes in 15 min lock for 15 min | Status access method (e.g. OTP to phone) |
| GR-8 | Kannada and English; Kannada wording is an engineering draft | Language review |

## Local demo

`MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_GRIEVANCES_SEED=local PORT=8090 node dev/demo.ts`,
then http://localhost:8090/staff/sign-in (local demo password; sign-in only from exactly that origin). The console prints the public page URL and
the seeded references with their access codes. The seed activates the module at Synthetic Temples A and B through the two-person Ministry
decision and creates: at A, a Kannada prasada complaint 10 days old (assigned, overdue and escalated), a donations complaint 4 days old (assigned,
overdue), a help-desk complaint answered and resolved, and a new darshan complaint; at B, a Kannada accommodation complaint (assigned, overdue)
and a new English one. Temple C stays inactive (public page closed).

Logins: `demo-helpdesk` with `helpdesk-operator@temple-a` or `@temple-b` (records, triages, assigns), `demo-grievance-officer` with
`grievance-officer@temple-a` or `@temple-b` (the seeded assignee), `demo-second-grievance-officer` (another officer, refused on cases not assigned
to them), `demo` with `executive-officer@temple-a` (overdue and escalated, no text), Ministry `demo` with `jurisdiction-reviewer@state@dist-1`
(temples A and B) or `@dist-2` (neither), and `demo-registry-operator` / `demo-registry-approver` to propose and approve the module per temple.

## Checks

- `node --test test/grievances.test.ts` (journey, isolation and Ministry, retries and conflicts, lockout, module gate and retention)
- `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-grievances-check.ts` (real replica set: concurrent submissions, racing assignments,
  responses and resolutions, a forced interleaving of a paused response, concurrent wrong codes, isolation, Ministry, evidence and mart without
  complaint text or contacts)
- `node dev/browser/grievances-ui.mjs` (Chrome journey with screenshots, two temples)

## Not built

Lost property, helpline (telephone/IVR) integration, SMS or e-mail notifications to devotees, OTP-based status access, attachments, appeals and
reopening, satisfaction feedback, Kannada translation of staff screens and of outcome labels on the public page, CAPTCHA or rate limiting of public
intake beyond the request key, and reporting exports.

## Succession (Batch 11)
Identity succession (IA-1) moves grievances assigned to the outgoing officer (assigned or responded) to the successor's case-bound assignment,
with history `reassigned`. An appeal that excludes the successor, or a successor without a case-bound scope, is left for manual reassignment.
