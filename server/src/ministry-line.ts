// One Ministry officer (owner's decision, Shashi 2026-12-15): while few temples use MyPrayer, the Ministry has ONE officer, the District
// Commissioner (DC, the `deputy-commissioner` seat), and every Ministry decision is his: opening and closing modules, temple onboarding and
// corrections, statewide and temple offerings, first staff grants, department rule values, red flags, evidence exports, inspections and
// government cases. There is no cascading Ministry approval (no registry operator who forwards and a different registry approver who decides,
// no proposer, reviewer and approver of a rule). The other Ministry accounts are switched off, not deleted. Cascading comes back by taking the
// flag off the DC's grant and switching the other accounts back on (dev/ministry-dc-only.command --restore).
//
// The DC's grant carries `soleOfficer: true`. It then holds every Ministry permission, decides what he proposed himself (recorded as
// decided by the sole officer), and is not bound to one case. Temple pages name him wherever they named a registry operator or approver.
// Pilot rule ML-1, an owner decision: not confirmed by the department and not production policy.
export const soleOfficerRole = 'deputy-commissioner';
export const soleOfficerTitle = 'District Commissioner';
export const ministryLineRule = { id: 'ML-1', title: 'One Ministry officer',
  rule: 'The District Commissioner decides every Ministry request alone, in one step. No second Ministry officer forwards, reviews or approves.',
  status: 'Owner decision (2026-12-15); awaiting the department' } as const;

// Committee votes stay with committees: the sole officer reads cases but does not vote or sign for a parishat.
const committeeOnly = new Set(['governance.case.vote', 'governance.case.sign']);
export const soleOfficerPermissions = (ministryTemplates: (readonly string[])[]) =>
  [...new Set(ministryTemplates.flat())].filter(p => !committeeOnly.has(p));

export const isSoleOfficer = (a: { role?: string; soleOfficer?: boolean } | null | undefined) => !!a?.soleOfficer && a.role === soleOfficerRole;
// For checks that see only the acting operation.
export const soleOfficerActor = (actor: { assignment?: { role?: string; soleOfficer?: boolean } | null } | null | undefined) => isSoleOfficer(actor?.assignment);
