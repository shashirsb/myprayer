# Staff & Governance (module 17): cases, court orders, committees, inspections, organization, workforce, shifts, payroll export, budgets

Branch `governance-cases` from `main` 75a6738. Local only: synthetic fixtures, no live payroll, no outbound services. Nothing here claims
departmental approval. Sixteen rules **GV-1 … GV-16** live in `server/src/governance-policy.ts`; production refuses writes and activation until
every one has a non-synthetic approved version (`governance_rules_pending`). The master and roles blueprints are not in the repository; the
mapping is to BACKLOG, `docs/identity-access/blueprint-cross-check.md` and the obligations register. Module 13 is Festival Control.

## Where things are
- `server/src/governance.ts`, `governance-bodies.ts`: cases (draft, route, independent review, parishat advice, decision, directions, compliance and
  independent verification), court orders (record, link, hearings, stay, modify, vacate, supersede) and their effects on directions, committees
  (a stayed order holds resolutions) and delegations, committees and resolutions (quorum, recusal, votes, signature, versions), inspections and findings
  (response, independent closure, escalation sweep).
- `server/src/staffing.ts`: units, positions, reporting lines (no loops), delegations (instrument, scope, dates, independent approval, revocation,
  court-appointed exception tied to an in-force order, ended by the sweep when the order is vacated), workers (staff, contractors, priests, volunteers with
  induction), shifts and assignment (rest, hours, capacity), attendance with audited corrections, payroll proposal and independent approval with a
  role-restricted CSV in a synthetic demo format (source attendance ids per row; the period locks), budgets (revisions; committee resolution above the
  provisional threshold or revision share; actuals cite existing journal or procurement records).
- Pages: `/temple/governance`, `/temple/staffing`, `/ministry/governance`; drawers `@governance/<kind>/<id>`. Routes `/v1/governance/*`, `/v1/staffing/*`.
- Evidence events carry no names, person ids or free text.

## Demo and walkthrough
```
MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_GOVERNANCE_SEED=local node dev/demo.ts
node dev/browser/governance-ui.mjs      # puppeteer-core must be resolvable; starts its own demo on port 8099
node dev/mongo-governance-check.ts      # needs a local replica set (MYPRAYER_MONGO_URI)
```
Logins: demo-gov-secretariat, demo-gov-reviewer, demo-gov-second-reviewer, demo-gov-commissioner, demo-gov-sanctioner, demo-committee-chair,
demo-committee-member-1..3, demo-trustee, demo-gov-auditor, demo-gov-second-auditor; temple A and B officers use `demo`.

## Added in the gap-closure pass
- Committee meetings: schedule with an agenda (items may name a resolution), record attendance (quorum from GV-8; a meeting without quorum is recorded as adjourned and takes no minutes), versioned minutes signed by a chairperson or trustee who did not record them, follow-up actions owned by a committee member and closed with a note, overdue follow-ups notified by the sweep. A stay on the committee holds meetings. Routes `/v1/governance/meetings*`, drawer `@governance/meetings/<id>`.
- Audit objections may rest on a Sanitation corrective action or a Maintenance work order of the same temple (`linkKind`, `linkNumber`); they cannot close until that record is verified or closed (`linked_record_unresolved`).
- Delegations: after independent approval the delegator activates them (`/v1/staffing/delegations/activate`), which creates a real time-bound acting assignment through Identity & Access `delegate` (their own authority-instrument rules apply). Revoking the record, or the sweep on a vacated, disposed or stayed court order, withdraws it and ends the delegate's sessions (`endDelegatedAssignment`). Court appointments are recorded and swept but are not self-activated.
- Court orders may name a restrained signatory (link kind `signatory`): while the order is in force that person cannot sign resolutions or minutes (`signatory_restrained_by_court_order`).
- Staffing notices (GV-12): shift published or cancelled, delegation decided or revoked, payroll awaiting approval; meeting scheduled and follow-up due.
- Positive-path tests for a priest with a verified qualification and for budget actuals citing a procurement record.

## Not built
Legal determinations (left to authorized officials); a delegate's account is addressed by account id (falls back to person id where they are the same in the local roster); budget actuals take the amount from the accountant and verify only that the cited accounting or procurement record exists; no automatic actuals pull; no ClickHouse mart reconciliation for governance; blueprints are not in the repository.
