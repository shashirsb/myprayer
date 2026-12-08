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

## Not built
Agendas, minutes and follow-up actions for committee meetings (resolution votes, quorum, recusal, signature and history are built); reuse of Sanitation and
Maintenance findings; staffing notifications; automatic actuals pull; delegations do not grant permissions in the auth core (enforced as records,
`delegationAllows` and sweep); legal determinations stay with authorized officials.
