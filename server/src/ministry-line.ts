// One Ministry officer (owner's decision, Shashi 2026-12-15): while few temples use MyPrayer, the Ministry has ONE officer, the District
// Commissioner (DC, the `deputy-commissioner` seat), and every Ministry decision is his: opening and closing modules, temple onboarding and
// corrections, statewide and temple offerings, first staff grants, department rule values, red flags, evidence exports, inspections and
// government cases. There is no cascading Ministry approval (no registry operator who forwards and a different registry approver who decides,
// no proposer, reviewer and approver of a rule).
//
// This is the DEFAULT (Shashi 2026-12-15: "DC-only I want as default behaviour"): no script and no data change. While it holds, the DC's
// seat holds every Ministry permission, decides what he proposed himself, and is not bound to one case; every other Ministry seat holds
// nothing (its account and grant stay stored, untouched). Temple pages name him wherever they named a registry operator or approver.
// Cascading Ministry approval comes back only when someone switches it on: MYPRAYER_MINISTRY_APPROVALS=cascade. Then every grant works
// exactly as stored again.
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

let cascade = process.env.MYPRAYER_MINISTRY_APPROVALS === 'cascade';
// True when cascading Ministry approval is switched on (MYPRAYER_MINISTRY_APPROVALS=cascade); the default is one Ministry officer.
export const ministryCascade = () => cascade;
// Tests and the cascade journeys switch it per process.
export const setMinistryCascade = (on: boolean) => { cascade = on; };
export const isSoleOfficer = (a: { role?: string } | null | undefined) => !cascade && a?.role === soleOfficerRole;
// A Ministry seat other than the District Commissioner's holds nothing while he is the only officer.
export const ministrySeatOff = (role: string, ministry: boolean) => ministry && !cascade && role !== soleOfficerRole;
// For checks that see only the acting operation.
export const soleOfficerActor = (actor: { assignment?: { role?: string } | null } | null | undefined) => isSoleOfficer(actor?.assignment);
