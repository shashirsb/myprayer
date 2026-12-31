import { checks, tariffCheck, counterChecks } from './verification-rules.ts';
import { isSoleOfficer, ministrySeatOff, soleOfficerPermissions } from './ministry-line.ts';
import { MODULE_REQUEST, moduleAdministrators, replacedByAdministrator } from './module-administrators.ts';
export const policyVersion = 'roles-blueprint-v2';

export type Scope = {
  institution: string;
  jurisdiction?: string;
  station?: string;
  shift?: string;
  caseId?: string;
  workOrderId?: string;
};
export type Authority = {
  reference: string;
  permission: string;
  validFrom: Date;
  validUntil: Date;
  maximumAmountMinor?: number;
  // Other institutions this instrument covers (e.g. a remote approver for a small temple). Approvals only; operations stay local.
  institutions?: string[];
  // Districts this instrument covers for first hires (rule SA-1): a Deputy Commissioner approving the first staff at a temple
  // that has no grant approver of its own. Only staff.assignment.approve honours it.
  jurisdictions?: string[];
  // Whether the holder may pass this decision power to an acting officer. Default: no.
  delegable?: boolean;
};
export type Assignment = Scope & {
  eoFinal?: boolean;
  // One approval line (src/approval-line.ts, AL-1): the temple's administrator prepares and checks, the EO approves. Only with eoFinal.
  singleLine?: boolean;
  // Module approver (src/module-approvers.ts): an acting assignment from the EO limited to these modules' decisions.
  modules?: string[];
  id: string;
  role: string;
  permissions: string[];
  validFrom: Date;
  validUntil?: Date;
  revoked?: boolean;
  // Suspended for now by the officer of this temple: this one seat is unavailable, the person's other seats and the account are not touched.
  suspended?: { at: Date; by: string; reason: string };
  // Set once the expiry evidence event has been written (makes the event once-only).
  expiryRecorded?: boolean;
  authority?: Authority[];
  // Contracted workers: linked to the vendor, active roster entry and sponsoring temple. Access ends with the contract or roster eligibility.
  contract?: { vendor: string; rosterRef: string; sponsorInstitution: string; endsOn: Date; rosterActive: boolean; duties: string[] };
  // Present on acting/delegated assignments. A delegated assignment can never be delegated again.
  delegation?: { fromPersonId: string; fromAssignmentId: string; instrument: string; reason?: string };
};

// Pass resource data loaded by the business handler, including the underlying person ID.
export type Resource = Scope & {
  initiatorPersonId?: string;
  // The module an operation belongs to (src/module-approvers.ts moduleOfAction); only module-limited assignments look at it.
  module?: string;
  amountMinor?: number;
  // OM-1: the check reads with the actor's own case reference (caseId taken from their assignment); each joined seat then uses its own.
  ownCase?: true;
};

const baseRoles: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'ministry-finance-reviewer': ['finance.oversight.read'],
  'ministry-auditor': ['audit.read', 'audit.export', 'oversight.export.request'],
  'state-oversight-reader': ['oversight.state.read'],
  'department-secretariat': ['oversight.state.read', 'government.case.draft', 'government.case.route'],
  // oversight.flag.* and oversight.export.*: government oversight red flags, escalation and controlled exports (module 18, pilot mapping OV-4, OV-6, OV-8).
  'hrice-commissioner': ['oversight.state.read', 'government.case.review', 'government.case.decide', 'oversight.flag.act', 'oversight.flag.close', 'oversight.export.request', 'oversight.export.approve'],
  'state-parishat-member': ['governance.case.read', 'governance.case.vote'],
  'deputy-commissioner': ['oversight.jurisdiction.read', 'government.case.review', 'government.case.decide', 'oversight.flag.act', 'oversight.flag.close', 'oversight.export.request', 'oversight.export.approve', 'staff.assignment.approve'],
  'assistant-commissioner': ['oversight.jurisdiction.read', 'government.case.review', 'government.case.decide', 'oversight.flag.act', 'oversight.flag.close', 'oversight.export.request'],
  'district-parishat-member': ['governance.case.read', 'governance.case.vote'],
  'jurisdiction-reviewer': ['oversight.jurisdiction.read', 'government.case.review', 'oversight.flag.act'],
  'sanctioner': ['government.case.review', 'government.case.decide'],
  'registry-operator': ['registry.propose'],
  'registry-approver': ['registry.approve'],
  // Illustrative ticketing-journey roles (not yet confirmed against the blueprint): statewide darshan/seva definitions, and the
  // jurisdictional review of a temple's own local offerings.
  'catalogue-publisher': ['catalogue.definition.publish'],
  'catalogue-reviewer': ['catalogue.offering.review'],
  'inspector': ['inspection.read', 'inspection.record', 'inspection.recommend'],
  'committee-member': ['governance.case.read', 'governance.case.vote'],
  'committee-chair': ['governance.case.read', 'governance.case.vote', 'governance.case.sign'],
  // estate.lease.approve: lease activation (module 9, pilot mapping LR-3); estate.rent.collect on the accountant records rent receipts (LR-5).
  'appointed-administrator': ['temple.operations.read', 'governance.case.read', 'governance.case.sign', 'tariff.read', 'tariff.approve', 'policy.approve', 'staff.budget.propose', 'purchase.request.approve', 'estate.lease.approve', 'verify.refunds'],
  'executive-officer': ['temple.operations.read', 'oversight.flag.respond', 'staff.budget.approve', 'staff.assignment.propose', 'staff.invite', 'staff.account.create', 'tariff.read', 'tariff.propose', 'temple.publish', 'registry.module.request', 'catalogue.offering.submit', 'slot.configure', 'policy.propose', 'purchase.request.raise', 'refund.approve', 'sankalpa.read', 'sanitation.hazard.close', 'sanitation.water.release'],
  'trustee': ['governance.case.read', 'governance.case.vote', 'governance.case.sign'],
  'auditor': ['audit.read', 'audit.export', 'audit.finding.record', 'audit.finding.close'],
  'project-core': [],
  // roster.confirm: the retired temple sponsor role (roles-simplify RS-5). An access administrator who also confirms skips the separate
  // confirmation for internal hires: the access administrator proposes, the EO approves. Recording a photo enrollment reference needs no
  // photo.enroll here: staff.account.create already allows it (the retired photo enrolment operator role, RS-4).
  'access-administrator': ['staff.roster.read', 'staff.invite', 'staff.account.create', 'staff.assignment.propose', 'staff.offboard', 'staff.session.end', 'roster.confirm'],
  'grant-approver': ['staff.roster.read', 'staff.assignment.approve'],
  'photo-enrollment-operator': ['photo.enroll'],
  'vendor-roster-sponsor': ['roster.propose'],
  'temple-sponsor': ['roster.confirm'],
  'module-supervisor': ['module.tasks.read', 'module.tasks.assign'],
  'ritual-lead': ['ritual.schedule.propose', 'ritual.work.read', 'ritual.fulfil', 'sankalpa.read'],
  'ritual-worker': ['ritual.work.read', 'ritual.fulfil', 'sankalpa.read'],
  // device.register / device.diagnostics.read: the retired device support role (RS-1); the supervisor registers counters, printers and gate devices.
  'ticketing-supervisor': ['ticket.lookup', 'ticket.availability.propose', 'ticket.reprint.approve', 'refund.request', 'staff.session.end', 'device.manage', 'device.register', 'device.diagnostics.read', 'admission.exception.approve'],
  // donation.receipt.issue: the counter clerk also issues donation receipts at their own counter (retired donation counter worker, RS-3).
  'cashier': ['ticket.lookup', 'ticket.issue', 'ticket.print', 'ticket.reprint.request', 'refund.request', 'donation.receipt.issue'],
  'print-operator': ['ticket.lookup', 'ticket.print', 'ticket.reprint.request'],
  'gate-verifier': ['admission.lookup', 'admission.redeem', 'admission.exception.record'],
  'crowd-worker': ['queue.task.read', 'incident.report'],
  // contract.invoice.record / contract.payment.release: contractor invoices and simulated payouts for sanitation crews (module 12, SN-14).
  'accountant': ['finance.reconcile', 'refund.request', 'adjustment.request', 'estate.rent.collect', 'contract.invoice.record', 'contract.payment.release'],
  // Every refund ends with the Executive Officer, at every temple (Shashi, 2026-12-14): the finance approver gives the first-level
  // check (verify.refunds) and the EO holds refund.approve.
  'finance-approver': ['verify.refunds', 'adjustment.approve', 'contract.payment.approve'],
  'donation-counter-worker': ['donation.receipt.issue'],
  'hundi-counter': ['hundi.count.record'],
  'accommodation-worker': ['room.booking.read', 'room.booking.write', 'room.checkin', 'room.checkout'],
  // room.task.assign / room.ready.release: housekeeping supervision (assign turnover work, inspect, release a room as ready, take it out of
  // service). room.guest.id.reveal: restricted, purpose-bound view of a sealed guest identity number (module 6; pending HX-3).
  'accommodation-supervisor': ['room.booking.read', 'room.block.approve', 'room.charge.dispute', 'room.task.assign', 'room.ready.release', 'room.guest.id.reveal'],
  'housekeeper': ['room.task.read', 'room.task.complete'],
  // Phase 10 (red team): cleanliness and sanitation has its own two functional roles. The accommodation housekeeper above keeps room work only and
  // holds no sanitation permission (a person may hold both seats through the normal assignment path). Neither role touches bookings, rooms, heritage
  // assets or its own financial requests. sanitation.round.inspect is held by the supervisor only (never the cleaner who did the round).
  'cleaning-attendant': ['sanitation.task.read', 'sanitation.task.perform', 'sanitation.waste.record', 'sanitation.hazard.report', 'sanitation.materials.request'],
  'sanitation-supervisor': ['sanitation.task.read', 'sanitation.task.perform', 'sanitation.waste.record', 'sanitation.hazard.report', 'sanitation.materials.request',
    'sanitation.work.assign', 'sanitation.round.inspect', 'sanitation.action.initiate'],
  'kitchen-lead': ['meal.shift.read', 'meal.stock.record', 'meal.fulfil', 'meal.hygiene.record', 'purchase.request.raise'],
  'meal-worker': ['meal.shift.read', 'meal.fulfil'],
  'maintenance-supervisor': ['work.order.assign', 'work.order.read'],
  'maintenance-worker': ['work.order.read', 'work.order.complete'],
  'works-contractor': ['work.order.read', 'work.order.submit'],
  'works-certifier': ['work.order.read', 'work.order.certify'],
  // stores.*: the blueprint's "Storekeeper / asset custodian / estate clerk" position (module 7, procurement and stores; pilot mapping PS-1).
  'asset-custodian': ['asset.read', 'asset.custody.record', 'estate.lease.record', 'stores.receipt.record', 'stores.issue.record'],
  'asset-valuer': ['asset.valuation.record'],
  'procurement-officer': ['tender.draft', 'tender.route'],
  'evaluation-panel-member': ['tender.evaluate'],
  'procurement-sanctioner': ['tender.award'],
  'helpdesk-operator': ['support.request.read', 'support.request.route'],
  'grievance-officer': ['support.request.read', 'support.request.resolve'],
  'volunteer': ['queue.task.read', 'visitor.directions'],
  'device-support': ['device.register', 'device.diagnostics.read'],
});

// One administrator per module (MA-1, src/module-administrators.ts): each administrator holds the powers of the roles it replaces, plus
// the module's own opening and closing request (limited to its own module by src/module-catalogue.ts).
const union = (lists: (readonly string[] | undefined)[]) => [...new Set(lists.flatMap(l => l ?? []))];
const roles: Readonly<Record<string, readonly string[]>> = Object.freeze({ ...baseRoles,
  ...Object.fromEntries(Object.entries(moduleAdministrators).map(([role, a]) => [role, union([...a.from.map(r => baseRoles[r]), a.add, [MODULE_REQUEST]])])) });

const ministryRoles = new Set([
  'ministry-finance-reviewer', 'ministry-auditor', 'state-oversight-reader', 'department-secretariat', 'hrice-commissioner', 'state-parishat-member',
  'deputy-commissioner', 'assistant-commissioner', 'district-parishat-member', 'jurisdiction-reviewer',
  'sanctioner', 'registry-operator', 'registry-approver', 'inspector', 'catalogue-publisher', 'catalogue-reviewer',
]);

// Retired roles (roles-simplify, Shashi 2026-12-14): too small for a separate person; their powers moved to the role named. They are no
// longer offered for new grants, but grants already issued keep working until they end, so no person loses access on the day of the change.
export const retiredRoles: Readonly<Record<string, string>> = Object.freeze({
  'device-support': 'ticketing-supervisor',
  'print-operator': 'cashier',
  'donation-counter-worker': 'cashier',
  'photo-enrollment-operator': 'access-administrator',
  'temple-sponsor': 'access-administrator',
  'jurisdiction-reviewer': 'assistant-commissioner',
  // MA-1 (Shashi 2026-12-18): supervisor and officer roles replaced by one administrator per module.
  ...replacedByAdministrator,
});
export const isRetiredRole = (role: string) => Object.hasOwn(retiredRoles, role);

export function assignmentWorkspace(role: string): 'ministry' | 'temple' {
  return ministryRoles.has(role) ? 'ministry' : 'temple';
}

const caseActions = new Set([
  'government.case.draft', 'government.case.route', 'government.case.review', 'government.case.decide',
  'governance.case.read', 'governance.case.vote', 'governance.case.sign', 'audit.read', 'audit.export',
  'audit.finding.record', 'audit.finding.close', 'finance.oversight.read', 'tender.evaluate', 'tender.award', 'support.request.resolve',
]);
const authorityActions = new Set([
  'government.case.decide', 'governance.case.sign', 'registry.approve', 'staff.assignment.approve',
  'ticket.reprint.approve', 'admission.exception.approve', 'refund.approve', 'policy.approve', 'adjustment.approve', 'room.block.approve', 'tariff.approve', 'catalogue.offering.review',
  'work.order.certify', 'tender.award', 'audit.finding.close', 'purchase.request.approve', 'estate.lease.approve', 'contract.payment.approve', 'staff.budget.approve',
  'oversight.flag.close', 'oversight.export.approve',
]);
const stationActions = new Set([
  'ticket.print', 'ticket.issue', 'ticket.reprint.request', 'admission.lookup', 'admission.redeem', 'donation.receipt.issue',
]);
const assignedWorkRoles = new Set(['maintenance-worker', 'works-contractor']);

// Explicit cutover. Existing grants and authority instruments must never expand by inference.
// Not EO decisions (roles-simplify RS-7..RS-9, Shashi 2026-12-14): day-to-day counter and room decisions stay with the supervisor on the spot
// (ticket.reprint.approve, admission.exception.approve, room.block.approve), and the tender award is signed by the procurement sanctioner
// (tender.award): the EO sanctions the estimate, and a preparer may never sign the award, so an EO-only award could never be made.
// The requester still never decides (authority actions need a different initiator and a current authority instrument).
const templeDecisions = new Set([
  'tariff.approve', 'policy.approve', 'purchase.request.approve', 'estate.lease.approve',
  'refund.approve', 'adjustment.approve', 'contract.payment.approve', 'staff.assignment.approve', 'staff.budget.approve',
]);
// At an EO-final temple the EO decides these for every request (ED-1, Shashi 2026-12-19; was: supervisor, EO only when escalated).
// Elsewhere the supervisor decides them. Same list as supervisorDecisions in src/escalation.ts.
const escalatedDecisions = ['ticket.reprint.approve', 'admission.exception.approve', 'room.block.approve'];
const preparation: Record<string,string[]> = {
  'ticketing-supervisor': ['tariff.read','tariff.propose','ticket.slot.configure'],
  'module-supervisor': ['slot.configure','hospitality.rate.propose'],
  'sanitation-supervisor': ['slot.configure'],
  // verify.refunds: the appointed administrator gives the first-level refund check (Shashi, 2026-12-14); an EO who also holds this
  // role, or a temple with no other checker, passes the refund straight to the EO (same-person rule).
  'appointed-administrator': ['policy.propose','verify.refunds'],
  // With no appointed administrator, someone on the temple staff must prepare budgets, policies, receipt templates and
  // resolutions for the EO's decision; the accountant does, so the EO never approves their own proposal.
  accountant: ['policy.propose'],
  'procurement-officer': ['purchase.request.raise'],
  // verify.refunds: first-level refund check; the Executive Officer gives the final approval (two levels for every refund).
  'finance-approver': ['finance.review','verify.refunds'],
  'procurement-sanctioner': ['procurement.review'],
};
// An administrator prepares what the roles it replaces prepared (MA-1).
for (const [role, a] of Object.entries(moduleAdministrators)) {
  const prep = union([...a.from.map(r => preparation[r]), a.add?.filter(p => ['tariff.propose', 'ticket.slot.configure', 'slot.configure', 'hospitality.rate.propose', 'policy.propose'].includes(p))]);
  if (a.from.includes('ticketing-supervisor')) prep.push('tariff.read', 'tariff.propose');
  if (prep.length) preparation[role] = [...new Set(prep)];
}
// One approval line (AL-1): decisions that otherwise need a third person at a temple of two (the tender award signed by someone who
// neither prepared nor evaluated, an audit finding closed by someone other than its recorder) are the EO's.
const lineDecisions = ['tender.award', 'audit.finding.close'];
// "The EO decides everything" (Shashi, 2026-12-20): at an EO-final, one-line temple the EO also holds the decisions that another role holds elsewhere.
// None is an authority action (no instrument). room.charge.dispute only decides room deposit deductions; the other three are narrow permissions
// that exist only for these decisions, so the EO does not also gain the help desk (support.request.route) or the module supervisor's
// powers (module.tasks.assign: rosters, counters, tasks).
//   support.request.decide  - lost property release, support restriction (block) decision (src/grievance-support.ts)
//   amenity.claim.decide    - lost claim token, lost pass and custody handover dispute decisions (src/amenities*.ts)
//   festival.decide         - festival announcement review and counter void decision (src/festival-*.ts)
export const oneLineEoDecisions = ['room.charge.dispute', 'support.request.decide', 'amenity.claim.decide', 'festival.decide'];
function template(role: string, eoFinal = false, singleLine = false): readonly string[] {
  // One Ministry officer (ML-1, the default): the District Commissioner holds every Ministry permission; other Ministry seats hold nothing.
  if (isSoleOfficer({ role })) return soleOfficerPermissions([...ministryRoles].map(r => roles[r] ?? []));
  if (ministrySeatOff(role, isMinistryRole(role))) return [];
  if (eoFinal && singleLine && Object.hasOwn(roles, role) && !isMinistryRole(role)) {
    const base = template(role, true);
    return role === 'executive-officer' ? [...base, ...lineDecisions, ...oneLineEoDecisions] : base.filter(p => !lineDecisions.includes(p));
  }
  if (eoFinal && role==='workflow-verifier') return [...checks,tariffCheck,...counterChecks].map(rule=>rule.permission);
  if (eoFinal && Object.hasOwn(roles,role) && !isMinistryRole(role)) {
    // The supervisor decisions are the EO's only for requests escalated by the same-person rule (src/escalation.ts checks the record).
    if (role === 'executive-officer') return ['temple.operations.read','staff.roster.read','staff.invite','staff.account.create','oversight.flag.respond',
      'tariff.read','temple.publish','registry.module.request','catalogue.offering.submit', ...templeDecisions, ...escalatedDecisions,
      // RS-1 (Shashi 2026-12-20): the EO signs off a repair that its own giver may not (src/assets.ts signOff).
      'work.order.certify',
      // Sankalpa details (Red Team Phase 3): the EO reads the priest's list.
      'sankalpa.read',
      // Phase 10 (cleanliness): only the EO closes a manual-entry hazard, and may release a restricted water point another person tested.
      'sanitation.hazard.close', 'sanitation.water.release'];
    // A set: an administrator (MA-1) can hold a preparation permission in its own template too; a duplicate makes a grant proposal fail.
    // ED-1 (Shashi 2026-12-19 "only EO can do this work"): ticket reprints, gate exceptions and room blocks are the EO's alone, whoever asks.
    return [...new Set([...roles[role].filter(p => !templeDecisions.has(p) && !escalatedDecisions.includes(p)), ...(preparation[role] ?? [])])];
  }
  return Object.hasOwn(roles, role) ? roles[role] : [];
}

// Powers a vendor-side proposer may never request for a worker: decisions, staff administration and roster powers.
export const isPrivilegedPermission = (permission: string) => authorityActions.has(permission) || permission.startsWith('verify.') || permission.startsWith('staff.') || permission.startsWith('roster.');
// OM-1 (one menu for all jobs, Shashi 2026-12-19): a person's working assignment can carry the other open seats they hold at the same place
// (access.activeActor). Services check it with roleDecision as before; each check is then decided by the first of those seats that may do it,
// so one decision is always one seat's (its own station, case, work order, authority instrument and the person rules), never a mix.
const placeSeatsOf = new WeakMap<Assignment, readonly Assignment[]>();
// OM-1: a joined person's active job is their main one, but they hold every role of the jobs joined with it. Pages that show
// something for a role ask this, so the same thing shows whichever of their jobs is the main one.
export function holdsRole(active: { role: string; roles?: readonly string[] }, ...names: string[]): boolean {
  return names.some(name => active.role === name || !!active.roles?.includes(name));
}
export function withPlaceSeats(primary: Assignment, seats: readonly Assignment[]): Assignment {
  if (seats.length < 2) return primary;
  const joined: Assignment = { ...primary, permissions: [...new Set(seats.flatMap(seat => grantedPermissions(seat)))] };
  placeSeatsOf.set(joined, seats);
  return joined;
}
export const placeSeatsFor = (assignment: Assignment): readonly Assignment[] => placeSeatsOf.get(assignment) ?? [assignment];
// OM-1: "read with my own case": a joined person's committee or case seat keeps its docket even when another job is the main one.
export const ownCase = (assignment?: Assignment) => ({ caseId: assignment?.caseId, ownCase: true as const });
// Every case reference the actor's seats carry, the main job's first.
export const caseRefs = (assignment?: Assignment): string[] => assignment ? [...new Set(placeSeatsFor(assignment).map(seat => seat.caseId).filter((c): c is string => !!c))] : [];
export function grantedPermissions(assignment: Assignment): string[] {
  const seats = placeSeatsOf.get(assignment);
  if (seats) return [...new Set(seats.flatMap(seat => grantedPermissions(seat)))];
  // ML-1: the sole officer's seat is the Ministry; it holds the whole Ministry template whatever his stored grant lists.
  if (isSoleOfficer(assignment)) return [...template(assignment.role)];
  return template(assignment.role,assignment.eoFinal,assignment.singleLine).filter(permission => assignment.permissions.includes(permission));
}

// A remote approver (e.g. a small temple with no on-site independent approver) is covered only by an explicit instrument naming the
// institution, and only for approval-type decisions. Every other permission stays institution-bound.
function remoteCover(assignment: Assignment, permission: string, resource: Resource) {
  return permission !== 'tariff.approve' && permission !== 'policy.approve' && authorityActions.has(permission) && !!assignment.authority?.some(g => g.permission === permission && (g.institutions?.includes(resource.institution) || districtCover(g, resource)));
}
const districtCover = (grant: Authority, resource: Resource) => grant.permission === 'staff.assignment.approve' && !!resource.jurisdiction && !!grant.jurisdictions?.includes(resource.jurisdiction);

export type Decision = { authorityReference?: string; remote?: boolean; district?: boolean };
export function roleDecision(assignment: Assignment, permission: string, resource: Resource, personId: string, now: Date): Decision | null {
  const seats = placeSeatsOf.get(assignment);
  if (seats) {
    for (const seat of seats) {
      const decision = roleDecision(seat, permission, resource.ownCase ? { ...resource, caseId: seat.caseId } : resource, personId, now);
      if (decision) return decision;
    }
    return null;
  }
  const sole = isSoleOfficer(assignment);
  if (!grantedPermissions(assignment).includes(permission)) return null;
  // A module approver's acting assignment decides only for its modules; an operation that names no module is outside it.
  if (assignment.modules && !(resource.module && assignment.modules.includes(resource.module))) return null;

  // Jurisdiction-wide grants cover only the explicitly assigned jurisdiction. Case decisions and
  // operating permissions remain institution-scoped even for an officer with multiple assignments.
  if (permission === 'oversight.jurisdiction.read') {
    if (!assignment.jurisdiction || assignment.jurisdiction !== resource.jurisdiction) return null;
  } else if (assignment.institution !== resource.institution && !remoteCover(assignment, permission, resource)) {
    return null;
  }
  if (assignment.jurisdiction !== undefined && assignment.jurisdiction !== resource.jurisdiction) return null;
  if (assignment.station !== undefined && assignment.station !== resource.station) return null;
  if (stationActions.has(permission) && !assignment.station) return null;
  if (assignment.shift !== undefined && assignment.shift !== resource.shift) return null;
  // A case binding limits case actions only. A standing permission held next to case permissions (e.g. a state dashboard read) has no case dimension.
  // The sole Ministry officer (ML-1) handles every case in his scope; nobody else is there to be bound to the others.
  if (!sole && assignment.caseId !== undefined && caseActions.has(permission) && assignment.caseId !== resource.caseId) return null;
  // One approval line (AL-1): at a temple where one administrator does the work, case work (tender evaluation and award, audit findings,
  // grievance resolution) is not bound to one case at hiring; a grant that names a case still acts only on it.
  if (!sole && caseActions.has(permission) && !assignment.caseId && !(assignment.singleLine && assignment.institution === resource.institution)) return null;
  if (assignment.workOrderId !== undefined && assignment.workOrderId !== resource.workOrderId) return null;
  if (assignedWorkRoles.has(assignment.role) && !assignment.workOrderId) return null;

  if (!authorityActions.has(permission)) return {};
  // ML-1: the sole Ministry officer decides what he proposed himself (there is no second officer). A temple's request always has a temple
  // initiator; everyone else still never decides their own request.
  if (!resource.initiatorPersonId || (resource.initiatorPersonId === personId && !sole)) return null;
  // ML-1: the sole officer decides under his own current instrument as District Commissioner (any of his instruments that covers the
  // resource and amount); he never decides without one.
  const authority = assignment.authority?.find(grant =>
    (grant.permission === permission || sole) && grant.reference && grant.validFrom <= now && grant.validUntil > now &&
    (resource.institution === assignment.institution || !!grant.institutions?.includes(resource.institution) || districtCover(grant, resource)) &&
    (grant.maximumAmountMinor === undefined ||
      (typeof resource.amountMinor === 'number' && Number.isSafeInteger(resource.amountMinor) &&
        resource.amountMinor >= 0 && resource.amountMinor <= grant.maximumAmountMinor)),
  );
  return authority ? { authorityReference: authority.reference, remote: resource.institution !== assignment.institution,
    ...(resource.institution !== assignment.institution && !authority.institutions?.includes(resource.institution) ? { district: true } : {}) } : null;
}

export function developmentAssignments(institution: string, jurisdiction: string): Assignment[] {
  const validFrom = new Date();
  return Object.entries(roles).filter(([, permissions]) => permissions.length).map(([role, permissions]) => ({
    id: role, role, institution, jurisdiction, permissions: [...permissions], validFrom,
    ...(permissions.some(p => stationActions.has(p)) ? {station: 'development-counter'} : {}),
    ...(assignedWorkRoles.has(role) ? {workOrderId: 'development-work-order'} : {}),
    ...(permissions.some(p => caseActions.has(p)) ? {caseId: 'development-case'} : {}),
  }));
}

// Read-only description of the extra checks a permission carries. Grants are unchanged.
export function permissionConditions(permission: string): string[] {
  return [
    ...(stationActions.has(permission) ? ['Only at your assigned station'] : []),
    ...(caseActions.has(permission) ? ['Only for your assigned case'] : []),
    ...(authorityActions.has(permission) ? ['Needs a current authority instrument and a different initiator'] : []),
  ];
}

// Read-only views used by the synthetic roster, cutover checks and tests. They do not change any grant.
export const allRoles = (): string[] => Object.keys(roles).filter(role => roles[role].length > 0);
// Roles offered when adding or proposing staff: every role except the retired ones.
export const assignableRoles = (): string[] => allRoles().filter(role => !isRetiredRole(role));
export const roleTemplate = (role: string, eoFinal = false, singleLine = false): readonly string[] => template(role,eoFinal,singleLine);
export const isAuthorityPermission = (permission: string) => authorityActions.has(permission);
// The decisions an EO-final executive officer holds (PR 48). Those that are authority actions need the department's order on the appointment.
export const eoDecisions = (): string[] => [...templeDecisions, ...escalatedDecisions];
export const needsStation = (permission: string) => stationActions.has(permission);
export const needsCase = (permission: string) => caseActions.has(permission);
export const needsWorkOrder = (role: string) => assignedWorkRoles.has(role);
export const isMinistryRole = (role: string) => ministryRoles.has(role);
