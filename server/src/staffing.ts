// Staff & Governance, workforce side (module 17): the temple's organization and acting arrangements (delegations), its workers (priests, staff,
// contract workers, volunteers), shifts and attendance with audited corrections, a role-restricted payroll export, and budgets. One module
// gate and one rule family (GV-13 … GV-16) with the governance service in src/governance-bodies.ts; both share the same context.
//     delegation: proposed by the delegator (a subset of their own powers) ──► approved by an independent officer against an authority
//                 instrument ──► in force between its dates ──► revoked by the delegator or the approver, or ended with the court order it rests on.
//     shift:      draft ──► assigned to eligible workers (induction, rest, hours) ──► published ──► attendance ──► corrections within the window.
//     payroll:    proposed by a finance officer for a past period ──► approved by the executive officer (PB-1) ──► issued (the period's attendance locks).
//     budget:     proposed by the appointed administrator ──► (committee resolution above the threshold) ──► approved by the executive officer (PB-1) ──► revised.
import { reportingContact } from './reporting-contact.ts';
import { randomUUID } from 'node:crypto';
import type { Operation, Place } from './fund-core.ts';
import { entry, fingerprint, intOf, linesOf, personPattern } from './governance.ts';
import type { GovernanceContext } from './governance.ts';
import { governancePolicy, workerCategoryLabels } from './governance-policy.ts';
import { Refusal, addDays, daysBetween, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { TempleRecord } from './registry.ts';
import type { HospitalityStore, HospitalityTx, LabourBudget, LabourEngagement, StaffAttendance, StaffBudget, StaffDelegation, StaffOrg, StaffPayrollExport, StaffShift, StaffWorker } from './hospitality-store.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { istDay } from './settlement.ts';
import { toPaise } from './fund-policy.ts';

const P = governancePolicy.permissions;
// Roles are the existing catalogue: no new permissions. The mapping is an engineering proposal listed for confirmation with GV-13 … GV-16.
export const staffingPermissions = {
  org: 'staff.assignment.propose',            // executive officer, access administrator: units, positions, workers, delegations
  delegationApprove: 'staff.assignment.approve',   // grant approver (authority instrument)
  roster: 'module.tasks.assign',              // module supervisor: shifts, inductions, attendance
  rosterRead: 'module.tasks.read',
  payroll: 'finance.reconcile',               // accountant: payroll proposals and budget actuals
  payrollApprove: 'staff.budget.approve',     // executive officer: payroll periods, staff budgets, contract-labour budgets (PB-1; authority instrument)
  budgetPropose: 'staff.budget.propose',      // appointed administrator: staff budgets and contract-labour budgets (PB-1)
  read: ['temple.operations.read', 'module.tasks.read', 'module.tasks.assign', 'staff.roster.read', 'finance.reconcile', 'staff.budget.approve', 'staff.budget.propose'],
};
const SP = staffingPermissions;
const categories = new Map(workerCategoryLabels);
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const codePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const nonDelegable = (permission: string) => permission.startsWith('staff.') || permission.startsWith('roster.') || permission === 'sanitation.hazard.close' || permission === 'sanitation.water.release'; // Phase 10: unsafe-work and water decisions stay with the EO

export function makeStaffing(ctx: GovernanceContext) {
  const { access, core, store, options, settingsOf, gate, activeIn, bump, numberFor, notify, templeHolders, requestKeyOf, synthetic, role, operation, event, refuse, guarded, templePlace, templeOf } = ctx;
  const reasonFor = ctx.reasonFor;

  // ---- Access: the acting person's own temple, the permission checked against the temple's place. ----
  async function templeOp(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await templeOf(a.institution) : null;
    if (!temple) return refuse(op, a ? 'permission_denied' : 'assignment_required', 403);
    return { temple, place: templePlace(temple) };
  }
  async function need(op: Operation, permission: string, place: Place, record: string, extra: Record<string, unknown> = {}) {
    if (core.can(op, permission, place, extra)) return core.decide(op, permission, place, extra)!;
    const a = op.actor.assignment;
    if (a && a.institution === place.id && grantedPermissions(a).includes(permission) && extra.initiatorPersonId === op.actor.personId) return refuse(op, 'approver_not_independent', 403, place, record);
    return refuse(op, reasonFor(op, [permission], place), 403, place, record);
  }
  // In-app (and SMS where an adapter exists) notices carry no names or free text beyond the record number (GV-12).
  async function tell(tx: HospitalityTx, temple: TempleRecord, kind: string, recipients: string[], tag: string, subject: { id: string; number: string; institution: string; jurisdiction?: string; synthetic?: boolean }, title: string, body: string) {
    const s = (await settingsOf(temple)).settings;
    return notify(tx, s, subject, kind, recipients.filter(Boolean), tag, { subject, title, body });
  }
  const workerPeople = async (tx: HospitalityTx, assigned: { workerId: string }[]) => (await Promise.all(assigned.map(a => tx.get('staffWorkers', a.workerId)))).map(w => w?.personId ?? '');
  const holds = (op: Operation, p: string) => { const a = op.actor.assignment; return !!a && grantedPermissions(a).includes(p); };
  const reader = (op: Operation, _place: Place) => SP.read.some(p => holds(op, p));
  const today = (op: Operation) => istDay(op.at);
  async function staffOf(institution: string) {
    const list = options.workforce ? await options.workforce(institution) : [];
    return list.filter(a => a.enabled && a.assignments.some(x => x.institution === institution));
  }
  const holdsAt = (account: { assignments: { institution: string; validFrom?: Date; validUntil?: Date; role: string; permissions: string[] }[] }, institution: string, at: Date) =>
    account.assignments.some(x => x.institution === institution && (!x.validFrom || x.validFrom <= at) && (!x.validUntil || x.validUntil > at));
  const nameOf = (text0: unknown) => text(text0, 2, 80);

  // ======================== Organization (units, positions, reporting lines) ========================
  async function orgOf(institution: string) { return store.find('staffOrg', { institution }, 2000); }
  async function createOrg(session: string, body: Record<string, unknown>, kind: 'unit' | 'position') {
    const op = await operation(session, 'staffing.org.' + kind);
    const { temple, place } = await templeOp(op);
    await need(op, SP.org, place, temple.id);
    await gate(op, temple, place);
    const requestKey = requestKeyOf(body), code = typeof body.code === 'string' && codePattern.test(body.code.trim()) ? body.code.trim().toUpperCase() : null, name = nameOf(body.name);
    const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !name ? 'name_required' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    const parentId = typeof body.parent === 'string' && body.parent ? body.parent : undefined, reportsTo = typeof body.reportsTo === 'string' && body.reportsTo ? body.reportsTo : undefined;
    if (kind === 'position' && !parentId) return refuse(op, 'unit_required', 400, place, temple.id, { field: 'unit' });
    const print = fingerprint({ kind, code, name, parentId: parentId ?? null, reportsTo: reportsTo ?? null });
    return guarded(op, place, temple.id, async tx => {
      const [seen] = await tx.find('staffOrg', { institution: temple.id, requestKey });
      if (seen) { if (seen.createdBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { org: seen, replayed: true }; }
      await activeIn(tx, temple.id);
      const all = await tx.find('staffOrg', { institution: temple.id });
      if (all.some(o => o.code === code)) throw new Refusal('code_in_use', 409);
      const parent = parentId ? all.find(o => o.id === parentId && o.status === 'active') : undefined;
      if (parentId && (!parent || (kind === 'position' ? parent.kind !== 'unit' : parent.kind !== 'unit'))) throw new Refusal('unit_not_found', 404);
      const boss = reportsTo ? all.find(o => o.id === reportsTo && o.status === 'active' && o.kind === 'position') : undefined;
      if (reportsTo && (!boss || kind !== 'position')) throw new Refusal('reporting_line_invalid', 400);
      const at = tx.now().toISOString();
      const o: StaffOrg = { id: randomUUID(), kind, code: code!, name: name!, ...(parentId ? { parentId } : {}), ...(reportsTo ? { reportsTo } : {}), status: 'active', heldBefore: [], createdBy: op.actor.personId, createdAt: at,
        institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'created', { fingerprint: print })], ...synthetic(op) };
      if (await tx.insert('staffOrg', o) === 'duplicate') throw new Refusal('code_in_use', 409);
      await tx.append(event(op, 'allowed', place, o.id, { org: o.id, kind, code: o.code, reportsTo: reportsTo ?? '' }));
      return { org: o, replayed: false };
    });
  }
  // A position's reporting chain must not loop back to itself.
  const chainOf = (all: StaffOrg[], id: string) => { const out: string[] = []; for (let cur = all.find(o => o.id === id); cur && !out.includes(cur.id); cur = cur.reportsTo ? all.find(o => o.id === cur!.reportsTo) : undefined) out.push(cur.id); return out; };

  // ======================== Workers ========================
  async function eligibility(tx: { find: HospitalityStore['find'] }, w: StaffWorker, day: string, s: Awaited<ReturnType<typeof settingsOf>>['settings'], needsInduction: boolean, at: Date) {
    const reasons: string[] = [];
    if (w.status !== 'active') reasons.push('worker_inactive');
    if (!s.workerCategories.includes(w.category)) reasons.push('category_not_in_use');
    if (w.category === 'volunteer' && s.volunteerInductionRequired && needsInduction && !(w.induction && w.induction.completedOn <= day && w.induction.validUntil >= day)) reasons.push('induction_required');
    if (w.personId && w.category !== 'volunteer') {
      const person = (await staffOf(w.institution)).find(a => a.personId === w.personId);
      if (!person || !holdsAt(person, w.institution, at)) reasons.push('assignment_not_current');
      if (w.category === 'priest') {
        const quals = await tx.find('ritualQualifications', { institution: w.institution, personId: w.personId, status: 'verified' });
        if (!quals.some(q => !q.validUntil || q.validUntil >= day)) reasons.push('qualification_not_current');
      }
    }
    return reasons;
  }

  const conflictFree = (shifts: StaffShift[], shift: StaffShift, workerId: string, minRestHours: number) => {
    const stamp = (x: StaffShift) => ({ start: Date.parse(x.date + 'T00:00:00Z') / 60000 + minutesOf(x.start), end: Date.parse(x.date + 'T00:00:00Z') / 60000 + minutesOf(x.end) });
    const mine = stamp(shift);
    for (const other of shifts) {
      if (other.id === shift.id || other.status === 'cancelled' || !other.assigned.some(a => a.workerId === workerId) || Math.abs(daysBetween(other.date, shift.date)) > 2) continue;
      const o = stamp(other), gap = mine.start >= o.end ? mine.start - o.end : o.start >= mine.end ? o.start - mine.end : -1;
      if (gap < minRestHours * 60) return other;
    }
    return null;
  }

  return {
    // Only the signed-in assignment can ask for its own contact. No roster is returned.
    async myReportingContact(session: string) {
      const op = await operation(session, 'staffing.myReportingContact');
      const a = op.actor.assignment;
      if (!a || assignmentWorkspace(a.role) !== 'temple') return;
      const org = await orgOf(a.institution);
      if (!org.length) return;
      const [workers, staff] = await Promise.all([store.find('staffWorkers', { institution: a.institution }, 5000), staffOf(a.institution)]);
      return reportingContact(op.actor.personId, a, op.at, org, workers, staff);
    },
    // ---- Organization ----
    createUnit: (session: string, body: Record<string, unknown>) => createOrg(session, body, 'unit'),
    createPosition: (session: string, body: Record<string, unknown>) => createOrg(session, body, 'position'),
    async setReportsTo(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.org.report');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      await gate(op, temple, place);
      const id = typeof body.position === 'string' ? body.position : '', to = typeof body.reportsTo === 'string' && body.reportsTo ? body.reportsTo : null;
      return guarded(op, place, temple.id, async tx => {
        const all = await tx.find('staffOrg', { institution: temple.id });
        const pos = all.find(o => o.id === id && o.kind === 'position');
        if (!pos) throw new Refusal('position_not_found', 404);
        if (to && (!all.some(o => o.id === to && o.kind === 'position' && o.status === 'active') || chainOf(all, to).includes(pos.id))) throw new Refusal('reporting_line_invalid', 400);
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffOrg', pos, to ? { reportsTo: to } : { reportsTo: undefined }, entry(op.actor.personId, at, 'reporting_line', { to: to ?? '' }));
        await tx.append(event(op, 'allowed', place, pos.id, { org: pos.id, code: pos.code, reportsTo: to ?? '' }));
        return { org: next };
      });
    },
    // The holder of a position is a person who holds a current assignment at the temple; the previous holder is kept in its history.
    async holdPosition(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.org.hold');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      await gate(op, temple, place);
      const id = typeof body.position === 'string' ? body.position : '', vacate = body.person === undefined || body.person === '';
      const personId = !vacate && typeof body.person === 'string' && personPattern.test(body.person) ? body.person : null;
      if (!vacate && !personId) return refuse(op, 'person_required', 400, place, temple.id);
      const staff = personId ? (await staffOf(temple.id)).find(a => a.personId === personId) : undefined;
      if (personId && (!staff || !holdsAt(staff, temple.id, op.at))) return refuse(op, 'person_not_in_workforce', 409, place, temple.id);
      const assignment = staff?.assignments.find(x => x.institution === temple.id);
      return guarded(op, place, temple.id, async tx => {
        const pos = (await tx.find('staffOrg', { institution: temple.id })).find(o => o.id === id && o.kind === 'position' && o.status === 'active');
        if (!pos) throw new Refusal('position_not_found', 404);
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString(), day = istDay(tx.now());
        const heldBefore = pos.holder ? [...pos.heldBefore, { personId: pos.holder.personId, from: pos.holder.since, to: day }] : pos.heldBefore;
        const next = await bump(tx, 'staffOrg', pos, { holder: personId ? { personId, assignmentId: assignment!.id, since: day } : undefined, heldBefore }, entry(op.actor.personId, at, personId ? 'held' : 'vacated', { person: personId ?? '' }), personId ? undefined : ['holder']);
        await tx.append(event(op, 'allowed', place, pos.id, { org: pos.id, code: pos.code, vacated: !personId }));
        return { org: next };
      });
    },

    // ---- Delegations (GV-13) ----
    async proposeDelegation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.delegation.propose');
      const { temple, place } = await templeOp(op);
      const s = (await gate(op, temple, place)).settings, day = today(op), a = op.actor.assignment!;
      const requestKey = requestKeyOf(body), delegateId = typeof body.delegate === 'string' && personPattern.test(body.delegate) ? body.delegate : null;
      const kind = ['order', 'letter', 'court-order', 'government-order'].includes(String(body.instrumentKind)) ? String(body.instrumentKind) as StaffDelegation['instrument']['kind'] : null;
      const reference = text(body.instrumentReference, 3, 80), instrumentDate = validDay(body.instrumentDate) ? body.instrumentDate : null, reason = text(body.reason, 10, 500);
      const from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
      const actions = [...new Set((Array.isArray(body.actions) ? body.actions : String(body.actions ?? '').split(/[\s,]+/)).map(x => String(x).trim()).filter(Boolean))];
      const invalid = !requestKey ? 'request_key_required' : !delegateId ? 'delegate_required' : !kind ? 'invalid_instrument' : !reference ? 'instrument_reference_required' : !instrumentDate || instrumentDate > day ? 'invalid_instrument_date'
        : !reason ? 'reason_required' : !from || from < day ? 'invalid_start' : !to || to < from ? 'invalid_end' : !actions.length ? 'actions_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const court = kind === 'court-order' || kind === 'government-order';
      if (court && !s.allowCourtAppointment) return refuse(op, 'court_appointment_not_allowed', 409, place, temple.id);
      // The delegator is the person proposing, unless a court or government order names the appointee (recorded by the executive officer).
      const holderPermissions = grantedPermissions(a);
      if (!court) await need(op, SP.org, place, temple.id);
      else await need(op, SP.org, place, temple.id);
      if (delegateId === op.actor.personId) return refuse(op, 'cannot_delegate_to_self', 400, place, temple.id);
      const delegate = (await staffOf(temple.id)).find(x => x.personId === delegateId);
      if (!delegate || !holdsAt(delegate, temple.id, op.at)) return refuse(op, 'delegate_not_in_workforce', 409, place, temple.id);
      if (daysBetween(from!, to!) + 1 > s.maxDelegationDays) return refuse(op, 'delegation_too_long', 400, place, temple.id, { maxDelegationDays: s.maxDelegationDays });
      if (!court) {
        if (a.validUntil && Date.parse(to! + 'T23:59:59+05:30') > a.validUntil.getTime()) return refuse(op, 'delegation_outlives_delegator', 400, place, temple.id);
        if (actions.some(x => !holderPermissions.includes(x))) return refuse(op, 'actions_not_held', 403, place, temple.id, { actions: actions.filter(x => !holderPermissions.includes(x)).join(',') });
        if (actions.some(nonDelegable)) return refuse(op, 'action_not_delegable', 403, place, temple.id, { actions: actions.filter(nonDelegable).join(',') });
      } else if (actions.some(x => nonDelegable(x) || !x.includes('.'))) return refuse(op, 'action_not_delegable', 403, place, temple.id);
      const courtOrderId = typeof body.courtOrder === 'string' && uuidPattern.test(body.courtOrder) ? body.courtOrder : undefined;
      const print = fingerprint({ delegateId, actions: [...actions].sort(), from, to, kind, reference, courtOrderId: courtOrderId ?? null });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('staffDelegations', { institution: temple.id, requestKey });
        if (seen) { if (seen.proposedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { delegation: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        if (court) {
          const order = courtOrderId ? await tx.get('govCourtOrders', courtOrderId) : null;
          if (kind === 'court-order' && (!order || order.institution !== temple.id || order.status === 'vacated' || order.status === 'disposed')) throw new Refusal('court_order_not_in_force', 409);
        } else {
          // No onward delegation: an action held only through a delegation cannot be delegated again.
          const active = (await tx.find('staffDelegations', { institution: temple.id, status: 'active' })).filter(d => d.delegate.personId === op.actor.personId && d.from <= day && d.to >= day);
          if (active.some(d => d.actions.some(x => actions.includes(x)))) throw new Refusal('no_onward_delegation', 403);
        }
        const open = (await tx.find('staffDelegations', { institution: temple.id })).filter(d => ['proposed', 'active'].includes(d.status) && d.delegate.personId === delegateId && d.to >= from! && d.from <= to! && d.actions.some(x => actions.includes(x)));
        if (open.length) throw new Refusal('delegation_overlaps', 409, { delegation: open[0].number });
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'DEL', temple.registryCode);
        const d: StaffDelegation = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!,
          ...(court ? { courtAppointed: true as const } : { delegator: { personId: op.actor.personId, assignmentId: a.id, role: a.role } }), delegate: { personId: delegateId!, assignmentId: delegate.assignments.find(x => x.institution === temple.id)?.id },
          actions, instrument: { kind: kind!, reference: reference!, date: instrumentDate!, ...(courtOrderId ? { courtOrderId } : {}) }, from: from!, to: to!, status: 'proposed', reason: reason!,
          proposedBy: op.actor.personId, proposedAt: at, version: 1, history: [entry(op.actor.personId, at, 'proposed', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('staffDelegations', d) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, d.id, { delegation: d.id, number, actions: actions.length, from: from!, to: to!, instrument: kind!, courtAppointed: court }));
        return { delegation: d, replayed: false };
      });
    },
    async decideDelegation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.delegation.decide');
      const { temple, place } = await templeOp(op);
      const outcome = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 500);
      const d0 = typeof body.delegation === 'string' && uuidPattern.test(body.delegation) ? await store.get('staffDelegations', body.delegation) : null;
      if (!d0 || d0.institution !== temple.id) return refuse(op, 'delegation_not_found', 404, place, typeof body.delegation === 'string' ? body.delegation.slice(0, 64) : undefined);
      const authority = await need(op, SP.delegationApprove, place, d0.id, { initiatorPersonId: d0.proposedBy, amountMinor: 0 });
      const s = (await gate(op, temple, place)).settings;
      if (op.actor.personId === d0.delegate.personId) return refuse(op, 'approver_not_independent', 403, place, d0.id);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'note_required', 400, place, d0.id);
      return guarded(op, place, temple.id, async tx => {
        const d = (await tx.get('staffDelegations', d0.id))!;
        if (d.status !== 'proposed') { if (d.decision?.by === op.actor.personId && d.decision.outcome === outcome) return { delegation: d, replayed: true }; throw new Refusal('delegation_not_proposed', 409, { status: d.status }); }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString(), day = istDay(tx.now());
        if (outcome === 'approve' && d.to < day) throw new Refusal('delegation_expired', 409);
        const next = await bump(tx, 'staffDelegations', d, { status: outcome === 'approve' ? 'active' : 'rejected', decision: { by: op.actor.personId, at, outcome, note, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } },
          entry(op.actor.personId, at, outcome === 'approve' ? 'approved' : 'rejected'));
        await tx.append(event(op, 'allowed', place, d.id, { delegation: d.id, number: d.number, outcome, needsApproval: s.delegationNeedsApproval, authorityReference: authority.authorityReference ?? '' }));
        await tell(tx, temple, 'delegation_decided', [d.delegate.personId, d.delegator?.personId ?? ''], d.id + ':' + outcome, d, `Delegation ${d.number} ${outcome === 'approve' ? 'approved' : 'rejected'}`, `For ${d.from} to ${d.to}.`);
        return { delegation: next, replayed: false };
      });
    },
    async revokeDelegation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.delegation.revoke');
      const { temple, place } = await templeOp(op);
      const reason = text(body.reason, 5, 500);
      const d0 = typeof body.delegation === 'string' && uuidPattern.test(body.delegation) ? await store.get('staffDelegations', body.delegation) : null;
      if (!d0 || d0.institution !== temple.id) return refuse(op, 'delegation_not_found', 404, place, typeof body.delegation === 'string' ? body.delegation.slice(0, 64) : undefined);
      // The delegator (or whoever recorded a court appointment) and the approving office may revoke; nobody else.
      const own = d0.delegator?.personId === op.actor.personId || d0.proposedBy === op.actor.personId;
      if (!own) await need(op, SP.delegationApprove, place, d0.id);
      await gate(op, temple, place);
      if (!reason) return refuse(op, 'reason_required', 400, place, d0.id);
      return guarded(op, place, temple.id, async tx => {
        const d = (await tx.get('staffDelegations', d0.id))!;
        if (d.status === 'revoked') return { delegation: d, replayed: true };
        if (d.status !== 'active' && d.status !== 'proposed') throw new Refusal('delegation_not_revocable', 409, { status: d.status });
        const at = tx.now().toISOString();
        // The acting assignment is withdrawn first: a revoked record must never leave a working grant behind.
        if (d.granted && !(await access.endDelegatedAssignment?.(d.granted.accountId, d.granted.assignmentId, op.actor.personId, 'delegation_revoked'))) throw new Refusal('grant_not_withdrawn', 503);
        const next = await bump(tx, 'staffDelegations', d, { status: 'revoked', revocation: { by: op.actor.personId, at, reason } }, entry(op.actor.personId, at, 'revoked'));
        await tx.append(event(op, 'allowed', place, d.id, { delegation: d.id, number: d.number, revoked: true, granted: !!d.granted }));
        await tell(tx, temple, 'delegation_decided', [d.delegate.personId, d.delegator?.personId ?? ''], d.id + ':revoked', d, `Delegation ${d.number} revoked`, 'The acting arrangement has ended.');
        return { delegation: next, replayed: false };
      });
    },
    // The delegator turns an approved delegation into a real acting assignment (Identity & Access): a subset of their own permissions at this
    // temple, for the delegation's remaining days, under the same authority-instrument rules as any acting officer. Court appointments are
    // recorded and enforced by the sweep but are not self-activated: no delegator session exists to grant from.
    async activateDelegation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.delegation.activate');
      const { temple, place } = await templeOp(op);
      const d0 = typeof body.delegation === 'string' && uuidPattern.test(body.delegation) ? await store.get('staffDelegations', body.delegation) : null;
      if (!d0 || d0.institution !== temple.id) return refuse(op, 'delegation_not_found', 404, place, typeof body.delegation === 'string' ? body.delegation.slice(0, 64) : undefined);
      if (d0.delegator?.personId !== op.actor.personId) return refuse(op, 'only_delegator_activates', 403, place, d0.id);
      await gate(op, temple, place);
      if (typeof access.delegate !== 'function' || typeof access.endDelegatedAssignment !== 'function') return refuse(op, 'lifecycle_unavailable', 503, place, d0.id);
      const day = today(op);
      if (d0.granted) return { delegation: d0, replayed: true };
      if (d0.status !== 'active') return refuse(op, 'delegation_not_approved', 409, place, d0.id);
      if (d0.from > day || d0.to < day) return refuse(op, 'outside_delegation_dates', 409, place, d0.id);
      const delegate = (await staffOf(temple.id)).find(x => x.personId === d0.delegate.personId);
      if (!delegate) return refuse(op, 'delegate_not_in_workforce', 409, place, d0.id);
      let granted: { assignmentId: string };
      try {
        granted = await access.delegate(session, { toAccountId: delegate.id ?? delegate.personId, permissions: d0.actions, validUntil: new Date(d0.to + 'T23:59:59+05:30'), instrument: d0.instrument.reference, reason: d0.reason.slice(0, 200) });
      } catch (error) {
        const status = typeof (error as { status?: unknown }).status === 'number' ? (error as { status: number }).status : 503;
        return refuse(op, error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'delegation_not_granted', status >= 400 && status < 600 ? status : 503, place, d0.id);
      }
      return guarded(op, place, temple.id, async tx => {
        const d = (await tx.get('staffDelegations', d0.id))!;
        if (d.granted) return { delegation: d, replayed: true };
        if (d.status !== 'active') { await access.endDelegatedAssignment!(delegate.id ?? delegate.personId, granted.assignmentId, op.actor.personId, 'delegation_changed'); throw new Refusal('delegation_not_approved', 409); }
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffDelegations', d, { granted: { assignmentId: granted.assignmentId, accountId: delegate.id ?? delegate.personId, at } }, entry(op.actor.personId, at, 'activated'));
        await tx.append(event(op, 'allowed', place, d.id, { delegation: d.id, number: d.number, activated: true, actions: d.actions.length }));
        return { delegation: next, replayed: false };
      });
    },
    // Whether a person holds an action through an approved delegation today (other services call this to honour acting officers).
    async delegationAllows(institution: string, personId: string, action: string, at: Date) {
      const day = istDay(at);
      return (await store.find('staffDelegations', { institution, status: 'active' }, 500)).some(d => d.delegate.personId === personId && d.actions.includes(action) && d.from <= day && d.to >= day);
    },

    // ---- Workers (GV-14) ----
    async registerWorker(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.worker.register');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = requestKeyOf(body), name = nameOf(body.name), category = typeof body.category === 'string' && categories.has(body.category) ? body.category as StaffWorker['category'] : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim()) ? body.code.trim().toUpperCase() : null;
      const personId = typeof body.person === 'string' && body.person ? (personPattern.test(body.person) ? body.person : null) : undefined;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_code' : !name ? 'name_required' : !category ? 'invalid_category' : !s.workerCategories.includes(category) ? 'category_not_in_use' : personId === null ? 'invalid_person'
        : category !== 'volunteer' && !personId ? 'person_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const positionId = typeof body.position === 'string' && body.position ? body.position : undefined;
      const print = fingerprint({ code, name, category, personId: personId ?? null, positionId: positionId ?? null });
      // Reuse existing records: the identity assignment, the verified qualification (priests), the contract assignment (contract workers).
      let basis: StaffWorker['basis'] = { kind: 'manual', reference: 'volunteer-register', verified: false };
      if (personId) {
        const person = (await staffOf(temple.id)).find(a => a.personId === personId);
        if (!person || !holdsAt(person, temple.id, op.at)) return refuse(op, 'person_not_in_workforce', 409, place, temple.id);
        const assignment = person.assignments.find(x => x.institution === temple.id)!;
        basis = { kind: 'assignment', reference: assignment.id, verified: true };
        if (category === 'contractor') {
          const contract = person.assignments.find(x => x.institution === temple.id && (x as { contract?: { endsOn: Date; rosterActive: boolean; rosterRef: string } }).contract) as { id: string; contract?: { endsOn: Date; rosterActive: boolean; rosterRef: string } } | undefined;
          if (!contract?.contract || !contract.contract.rosterActive || contract.contract.endsOn <= op.at) return refuse(op, 'contract_not_current', 409, place, temple.id);
          basis = { kind: 'contract', reference: contract.contract.rosterRef, verified: true };
        }
      }
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('staffWorkers', { institution: temple.id, requestKey });
        if (seen) { if (seen.recordedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { worker: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const all = await tx.find('staffWorkers', { institution: temple.id });
        if (all.some(x => x.code === code || (personId && x.personId === personId && x.status === 'active'))) throw new Refusal('worker_already_recorded', 409);
        if (positionId && !(await tx.find('staffOrg', { institution: temple.id })).some(o => o.id === positionId && o.kind === 'position' && o.status === 'active')) throw new Refusal('position_not_found', 404);
        if (category === 'priest') {
          const quals = await tx.find('ritualQualifications', { institution: temple.id, personId: personId!, status: 'verified' });
          if (!quals.some(q => !q.validUntil || q.validUntil >= istDay(tx.now()))) throw new Refusal('qualification_not_current', 409);
          basis = { kind: 'qualification', reference: quals[0].code, verified: true };
        }
        const at = tx.now().toISOString();
        const w: StaffWorker = { id: randomUUID(), code: code!, ...(personId ? { personId } : {}), name: name!, category: category!, ...(positionId ? { positionId } : {}), status: 'active', basis,
          recordedBy: op.actor.personId, recordedAt: at, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'registered', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('staffWorkers', w) === 'duplicate') throw new Refusal('worker_already_recorded', 409);
        await tx.append(event(op, 'allowed', place, w.id, { worker: w.id, code: w.code, category: category!, basis: basis.kind }));
        return { worker: w, replayed: false };
      });
    },
    async recordInduction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.worker.induct');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      const s = (await gate(op, temple, place)).settings, day = today(op);
      const completedOn = validDay(body.completedOn) ? body.completedOn : body.completedOn === undefined || body.completedOn === '' ? day : null, topics = text(body.topics, 5, 300);
      const w0 = typeof body.worker === 'string' && uuidPattern.test(body.worker) ? await store.get('staffWorkers', body.worker) : null;
      if (!w0 || w0.institution !== temple.id) return refuse(op, 'worker_not_found', 404, place, typeof body.worker === 'string' ? body.worker.slice(0, 64) : undefined);
      if (!completedOn || completedOn > day || completedOn < addDays(day, -s.inductionValidDays)) return refuse(op, 'invalid_induction_date', 400, place, w0.id);
      if (!topics) return refuse(op, 'topics_required', 400, place, w0.id);
      if (w0.personId === op.actor.personId) return refuse(op, 'induction_not_independent', 403, place, w0.id);
      return guarded(op, place, temple.id, async tx => {
        const w = (await tx.get('staffWorkers', w0.id))!;
        if (w.category !== 'volunteer') throw new Refusal('induction_for_volunteers_only', 409);
        if (w.induction?.completedOn === completedOn && w.induction.topics === topics) return { worker: w, replayed: true };
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffWorkers', w, { induction: { completedOn, validUntil: addDays(completedOn, s.inductionValidDays), topics, by: op.actor.personId, at } }, entry(op.actor.personId, at, 'inducted', { on: completedOn }));
        await tx.append(event(op, 'allowed', place, w.id, { worker: w.id, code: w.code, inducted: true, validUntil: addDays(completedOn, s.inductionValidDays) }));
        return { worker: next, replayed: false };
      });
    },
    async setWorkerStatus(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.worker.status');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      await gate(op, temple, place);
      const status = body.status === 'active' || body.status === 'inactive' ? body.status : null;
      const w0 = typeof body.worker === 'string' && uuidPattern.test(body.worker) ? await store.get('staffWorkers', body.worker) : null;
      if (!w0 || w0.institution !== temple.id) return refuse(op, 'worker_not_found', 404, place);
      if (!status) return refuse(op, 'invalid_status', 400, place, w0.id);
      return guarded(op, place, temple.id, async tx => {
        const w = (await tx.get('staffWorkers', w0.id))!;
        if (w.status === status) return { worker: w, replayed: true };
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffWorkers', w, { status }, entry(op.actor.personId, at, status === 'inactive' ? 'deactivated' : 'activated'));
        // Leaving the roster removes the worker from shifts that have not happened yet.
        if (status === 'inactive') for (const sh of (await tx.find('staffShifts', { institution: temple.id })).filter(x => x.date >= istDay(tx.now()) && x.status !== 'cancelled' && x.assigned.some(a => a.workerId === w.id)))
          await bump(tx, 'staffShifts', sh, { assigned: sh.assigned.filter(a => a.workerId !== w.id) }, entry(op.actor.personId, at, 'worker_removed', { worker: w.code }));
        await tx.append(event(op, 'allowed', place, w.id, { worker: w.id, code: w.code, status }));
        return { worker: next, replayed: false };
      });
    },

    // ---- Shifts and attendance (GV-15) ----
    async createShift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.shift.create');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      const s = (await gate(op, temple, place)).settings, day = today(op);
      const requestKey = requestKeyOf(body), date = validDay(body.date) ? body.date : null, start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null, end = typeof body.end === 'string' && timePattern.test(body.end) ? body.end : null;
      const post = text(body.post, 3, 80), capacity = intOf(body.capacity ?? '1', 3), needsInduction = body.needsInduction === true || body.needsInduction === 'true' || body.needsInduction === 'on';
      const hours = start && end && minutesOf(end) > minutesOf(start) ? Math.round((minutesOf(end) - minutesOf(start)) / 6) / 10 : 0;
      const invalid = !requestKey ? 'request_key_required' : !date || date < day || date > addDays(day, 120) ? 'invalid_date' : !start || !end || !hours ? 'invalid_times' : hours > s.maxShiftHours ? 'shift_too_long' : !post ? 'post_required' : !capacity || capacity < 1 || capacity > 200 ? 'invalid_capacity' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid, ...(invalid === 'shift_too_long' ? { maxShiftHours: s.maxShiftHours } : {}) });
      const print = fingerprint({ date, start, end, post, capacity, needsInduction });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('staffShifts', { institution: temple.id, requestKey });
        if (seen) { if (seen.createdBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { shift: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'SHF', temple.registryCode);
        const sh: StaffShift = { id: randomUUID(), number, seq, date: date!, start: start!, end: end!, hours, post: post!, capacity: capacity!, needsInduction, status: 'draft', assigned: [], createdBy: op.actor.personId, createdAt: at,
          institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'created', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('staffShifts', sh) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, sh.id, { shift: sh.id, number, date: date!, hours, post: post! }));
        return { shift: sh, replayed: false };
      });
    },
    async assignWorker(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.shift.assign');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('staffShifts', body.shift) : null, w0 = typeof body.worker === 'string' && uuidPattern.test(body.worker) ? await store.get('staffWorkers', body.worker) : null;
      if (!sh0 || sh0.institution !== temple.id) return refuse(op, 'shift_not_found', 404, place);
      if (!w0 || w0.institution !== temple.id) return refuse(op, 'worker_not_found', 404, place, sh0.id);
      const remove = body.remove === true || body.remove === 'true';
      return guarded(op, place, temple.id, async tx => {
        const sh = (await tx.get('staffShifts', sh0.id))!, w = (await tx.get('staffWorkers', w0.id))!;
        const at = tx.now().toISOString();
        if (remove) {
          if (!sh.assigned.some(a => a.workerId === w.id)) return { shift: sh, replayed: true };
          if (sh.status === 'cancelled' || (await tx.find('staffAttendance', { institution: temple.id, shiftId: sh.id, workerId: w.id })).length) throw new Refusal('shift_closed', 409);
          const next = await bump(tx, 'staffShifts', sh, { assigned: sh.assigned.filter(a => a.workerId !== w.id) }, entry(op.actor.personId, at, 'unassigned', { worker: w.code }));
          await tx.append(event(op, 'allowed', place, sh.id, { shift: sh.id, number: sh.number, worker: w.code, removed: true }));
          return { shift: next, replayed: false };
        }
        if (sh.assigned.some(a => a.workerId === w.id)) return { shift: sh, replayed: true };
        if (sh.status === 'cancelled') throw new Refusal('shift_closed', 409);
        if (sh.date < today(op)) throw new Refusal('shift_in_past', 409);
        await activeIn(tx, temple.id);
        if (sh.assigned.length >= sh.capacity) throw new Refusal('shift_full', 409);
        const reasons = await eligibility(tx, w, sh.date, s, sh.needsInduction, tx.now());
        if (reasons.length) throw new Refusal('worker_not_eligible', 409, { reasons: reasons.join(',') });
        const clash = conflictFree(await tx.find('staffShifts', { institution: temple.id }), sh, w.id, s.minRestHours);
        if (clash) throw new Refusal('rest_or_overlap', 409, { shift: clash.number, minRestHours: s.minRestHours });
        const next = await bump(tx, 'staffShifts', sh, { assigned: [...sh.assigned, { workerId: w.id, by: op.actor.personId, at }] }, entry(op.actor.personId, at, 'assigned', { worker: w.code }));
        await tx.append(event(op, 'allowed', place, sh.id, { shift: sh.id, number: sh.number, worker: w.code, category: w.category }));
        return { shift: next, replayed: false };
      });
    },
    async publishShift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.shift.publish');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      await gate(op, temple, place);
      const cancel = body.cancel === true || body.cancel === 'true', reason = text(body.reason, 5, 300);
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('staffShifts', body.shift) : null;
      if (!sh0 || sh0.institution !== temple.id) return refuse(op, 'shift_not_found', 404, place);
      if (cancel && !reason) return refuse(op, 'reason_required', 400, place, sh0.id);
      return guarded(op, place, temple.id, async tx => {
        const sh = (await tx.get('staffShifts', sh0.id))!;
        const at = tx.now().toISOString();
        if (cancel) {
          if (sh.status === 'cancelled') return { shift: sh, replayed: true };
          if ((await tx.find('staffAttendance', { institution: temple.id, shiftId: sh.id })).length) throw new Refusal('shift_has_attendance', 409);
          const next = await bump(tx, 'staffShifts', sh, { status: 'cancelled' }, entry(op.actor.personId, at, 'cancelled', { reason: reason! }));
          await tx.append(event(op, 'allowed', place, sh.id, { shift: sh.id, number: sh.number, cancelled: true }));
          await tell(tx, temple, 'shift_published', await workerPeople(tx, sh.assigned), sh.id + ':cancelled', sh, `Shift ${sh.number} on ${sh.date} is cancelled`, 'Your shift has been cancelled.');
          return { shift: next, replayed: false };
        }
        if (sh.status === 'published') return { shift: sh, replayed: true };
        if (sh.status !== 'draft') throw new Refusal('shift_closed', 409);
        if (!sh.assigned.length) throw new Refusal('no_workers_assigned', 409);
        await activeIn(tx, temple.id);
        const next = await bump(tx, 'staffShifts', sh, { status: 'published', publishedBy: op.actor.personId, publishedAt: at }, entry(op.actor.personId, at, 'published'));
        await tx.append(event(op, 'allowed', place, sh.id, { shift: sh.id, number: sh.number, published: true, workers: sh.assigned.length }));
        await tell(tx, temple, 'shift_published', await workerPeople(tx, sh.assigned), sh.id + ':published', sh, `Shift ${sh.number} on ${sh.date}, ${sh.start}-${sh.end}`, `Post: ${sh.post}`);
        return { shift: next, replayed: false };
      });
    },
    async recordAttendance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.attendance.record');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      await gate(op, temple, place);
      const status = ['present', 'late', 'absent', 'excused'].includes(String(body.status)) ? String(body.status) as StaffAttendance['status'] : null, note = text(body.note, 0, 300) || undefined;
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('staffShifts', body.shift) : null, w0 = typeof body.worker === 'string' && uuidPattern.test(body.worker) ? await store.get('staffWorkers', body.worker) : null;
      if (!sh0 || sh0.institution !== temple.id) return refuse(op, 'shift_not_found', 404, place);
      if (!w0 || w0.institution !== temple.id) return refuse(op, 'worker_not_found', 404, place, sh0.id);
      if (!status) return refuse(op, 'invalid_status', 400, place, sh0.id);
      const full = Math.round(sh0.hours * 60), minutes = status === 'absent' || status === 'excused' ? 0 : body.minutes === undefined || body.minutes === '' ? (status === 'present' ? full : null) : intOf(body.minutes, 4);
      if (minutes === null || minutes > full || (status === 'late' && minutes < 1) || (status === 'present' && minutes < 1)) return refuse(op, 'invalid_minutes', 400, place, sh0.id, { fullMinutes: full });
      if (w0.personId === op.actor.personId) return refuse(op, 'attendance_not_independent', 403, place, sh0.id);
      return guarded(op, place, temple.id, async tx => {
        const sh = (await tx.get('staffShifts', sh0.id))!, key = sh.id + ':' + w0.id;
        const [seen] = await tx.find('staffAttendance', { institution: temple.id, key });
        if (seen) { if (seen.status === status && seen.minutes === minutes && seen.recordedBy === op.actor.personId) return { attendance: seen, replayed: true }; throw new Refusal('attendance_already_recorded', 409); }
        if (sh.status !== 'published') throw new Refusal('shift_not_published', 409);
        if (!sh.assigned.some(a => a.workerId === w0.id)) throw new Refusal('worker_not_assigned', 409);
        if (sh.date > istDay(tx.now())) throw new Refusal('shift_not_started', 409);
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const a: StaffAttendance = { id: randomUUID(), key, shiftId: sh.id, workerId: w0.id, date: sh.date, status: status!, minutes: minutes!, ...(note ? { note } : {}), recordedBy: op.actor.personId, recordedAt: at, corrections: [],
          institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, version: 1, history: [entry(op.actor.personId, at, 'recorded', { status: status! })], ...synthetic(op) };
        if (await tx.insert('staffAttendance', a) === 'duplicate') throw new Refusal('attendance_already_recorded', 409);
        await tx.append(event(op, 'allowed', place, a.id, { attendance: a.id, shift: sh.number, worker: w0.code, status: status!, minutes: minutes! }));
        return { attendance: a, replayed: false };
      });
    },
    // A correction keeps the original, states the reason and is allowed only inside the window and before the period's payroll export.
    async correctAttendance(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.attendance.correct');
      const { temple, place } = await templeOp(op);
      await need(op, SP.roster, place, temple.id);
      const s = (await gate(op, temple, place)).settings, day = today(op);
      const a0 = typeof body.attendance === 'string' && uuidPattern.test(body.attendance) ? await store.get('staffAttendance', body.attendance) : null;
      if (!a0 || a0.institution !== temple.id) return refuse(op, 'attendance_not_found', 404, place);
      const status = ['present', 'late', 'absent', 'excused'].includes(String(body.status)) ? String(body.status) as StaffAttendance['status'] : null, reason = text(body.reason, 10, 500);
      if (!status || !reason) return refuse(op, !status ? 'invalid_status' : 'reason_required', 400, place, a0.id);
      const w = await store.get('staffWorkers', a0.workerId), sh = await store.get('staffShifts', a0.shiftId);
      if (!w || !sh) return refuse(op, 'attendance_not_found', 404, place);
      if (w.personId === op.actor.personId) return refuse(op, 'attendance_not_independent', 403, place, a0.id);
      const full = Math.round(sh.hours * 60), minutes = status === 'absent' || status === 'excused' ? 0 : body.minutes === undefined || body.minutes === '' ? (status === 'present' ? full : null) : intOf(body.minutes, 4);
      if (minutes === null || minutes > full || (status !== 'absent' && status !== 'excused' && minutes < 1)) return refuse(op, 'invalid_minutes', 400, place, a0.id, { fullMinutes: full });
      if (daysBetween(a0.date, day) > s.correctionWindowDays) return refuse(op, 'correction_window_closed', 409, place, a0.id, { correctionWindowDays: s.correctionWindowDays });
      return guarded(op, place, temple.id, async tx => {
        const a = (await tx.get('staffAttendance', a0.id))!;
        if (a.exportId) throw new Refusal('period_exported', 409);
        const last = a.corrections.at(-1);
        if (last && last.by === op.actor.personId && last.reason === reason && last.to.status === status && last.to.minutes === minutes) return { attendance: a, replayed: true };
        if (a.status === status && a.minutes === minutes) throw new Refusal('no_change', 409);
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffAttendance', a, { status, minutes, corrections: [...a.corrections, { by: op.actor.personId, at, reason, from: { status: a.status, minutes: a.minutes }, to: { status, minutes } }] },
          entry(op.actor.personId, at, 'corrected', { from: a.status, to: status }));
        await tx.append(event(op, 'allowed', place, a.id, { attendance: a.id, shift: sh.number, worker: w.code, from: a.status, to: status, corrections: next.corrections.length, originalBy: a.recordedBy }));
        return { attendance: next, replayed: false };
      });
    },

    // ---- Payroll export (GV-15): proposed by a finance officer, issued by an independent approver; synthetic demo format only. ----
    async proposePayroll(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.payroll.propose');
      const { temple, place } = await templeOp(op);
      await need(op, SP.payroll, place, temple.id);
      const s = (await gate(op, temple, place)).settings, day = today(op);
      const requestKey = requestKeyOf(body), from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
      const invalid = !requestKey ? 'request_key_required' : !from || !to || to < from || to >= day ? 'invalid_period' : daysBetween(from, to) > 92 ? 'period_too_long' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('staffPayroll', { institution: temple.id, requestKey });
        if (seen) { if (seen.generatedBy !== op.actor.personId || seen.periodFrom !== from || seen.periodTo !== to) throw new Refusal('request_key_reused', 409); return { payroll: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const earlier = (await tx.find('staffPayroll', { institution: temple.id })).filter(p => p.status !== 'rejected' && p.periodFrom <= to! && p.periodTo >= from!);
        if (earlier.length) throw new Refusal('period_already_exported', 409, { payroll: earlier[0].number });
        const shifts = (await tx.find('staffShifts', { institution: temple.id })).filter(x => x.date >= from! && x.date <= to! && x.status === 'published');
        const attendance = (await tx.find('staffAttendance', { institution: temple.id })).filter(x => x.date >= from! && x.date <= to!);
        const missing = shifts.flatMap(sh => sh.assigned.filter(a => !attendance.some(t => t.shiftId === sh.id && t.workerId === a.workerId)).map(a => sh.number + ':' + a.workerId.slice(0, 8)));
        if (missing.length) throw new Refusal('attendance_incomplete', 409, { missing: missing.length });
        const workers = new Map((await tx.find('staffWorkers', { institution: temple.id })).map(w => [w.id, w]));
        const rows = new Map<string, StaffPayrollExport['rows'][number]>();
        for (const t of attendance) {
          const w = workers.get(t.workerId);
          if (!w) continue;
          const r = rows.get(w.id) ?? { workerId: w.id, code: w.code, name: w.name, category: w.category, shifts: 0, present: 0, late: 0, absent: 0, excused: 0, minutes: 0, sources: [] };
          r.shifts += 1; r[t.status] += 1; r.minutes += t.minutes; r.sources.push(t.id);
          rows.set(w.id, r);
        }
        const list = [...rows.values()].sort((x, y) => x.code.localeCompare(y.code));
        const totals = list.reduce((acc, r) => ({ workers: acc.workers + 1, shifts: acc.shifts + r.shifts, present: acc.present + r.present, late: acc.late + r.late, absent: acc.absent + r.absent, excused: acc.excused + r.excused, minutes: acc.minutes + r.minutes }),
          { workers: 0, shifts: 0, present: 0, late: 0, absent: 0, excused: 0, minutes: 0 });
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'PAY', temple.registryCode);
        const p: StaffPayrollExport = { id: randomUUID(), number, seq, periodFrom: from!, periodTo: to!, format: s.payrollFormat, status: 'proposed', rows: list, totals, fingerprint: fingerprint({ from, to, list }),
          generatedBy: op.actor.personId, generatedAt: at, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'proposed')], ...synthetic(op) };
        if (await tx.insert('staffPayroll', p) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, p.id, { payroll: p.id, number, periodFrom: from!, periodTo: to!, workers: totals.workers, shifts: totals.shifts, minutes: totals.minutes }));
        await tell(tx, temple, 'payroll_due', (await templeHolders(temple, SP.payrollApprove, tx.now())).map(x => x.personId).filter(x => x !== op.actor.personId), p.id + ':due', p, `Payroll ${number} for ${from} to ${to} awaits approval`, `${totals.workers} workers.`);
        return { payroll: p, replayed: false };
      });
    },
    async decidePayroll(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.payroll.decide');
      const { temple, place } = await templeOp(op);
      const p0 = typeof body.payroll === 'string' && uuidPattern.test(body.payroll) ? await store.get('staffPayroll', body.payroll) : null;
      if (!p0 || p0.institution !== temple.id) return refuse(op, 'payroll_not_found', 404, place);
      const authority = await need(op, SP.payrollApprove, place, p0.id, { initiatorPersonId: p0.generatedBy, amountMinor: 0 });
      await gate(op, temple, place);
      const outcome = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'note_required', 400, place, p0.id);
      return guarded(op, place, temple.id, async tx => {
        const p = (await tx.get('staffPayroll', p0.id))!;
        if (p.status !== 'proposed') { if (p.decision?.by === op.actor.personId && p.decision.outcome === outcome) return { payroll: p, replayed: true }; throw new Refusal('payroll_not_proposed', 409, { status: p.status }); }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        let csv: string | undefined;
        if (outcome === 'approve') {
          // The proposal is re-derived: attendance changed since it was proposed means a new proposal.
          const attendance = (await tx.find('staffAttendance', { institution: temple.id })).filter(x => x.date >= p.periodFrom && x.date <= p.periodTo);
          const sources = new Set(p.rows.flatMap(r => r.sources));
          if (attendance.length !== sources.size || attendance.some(x => !sources.has(x.id))) throw new Refusal('attendance_changed', 409);
          const live = new Map(p.rows.map(r => [r.workerId, 0]));
          for (const t of attendance) { live.set(t.workerId, (live.get(t.workerId) ?? 0) + t.minutes); }
          if (p.rows.some(r => live.get(r.workerId) !== r.minutes)) throw new Refusal('attendance_changed', 409);
          for (const t of attendance) await bump(tx, 'staffAttendance', t, { exportId: p.id }, entry(op.actor.personId, at, 'exported', { payroll: p.number }));
          csv = ['# SYNTHETIC DEMO FORMAT - not for live payroll; no pay is calculated', 'code,name,category,shifts,present,late,absent,excused,minutes,source_attendance_ids',
            ...p.rows.map(r => [r.code, '"' + r.name.replace(/"/g, '""') + '"', r.category, r.shifts, r.present, r.late, r.absent, r.excused, r.minutes, '"' + r.sources.join(' ') + '"'].join(',')),
            `TOTAL,,,${p.totals.shifts},${p.totals.present},${p.totals.late},${p.totals.absent},${p.totals.excused},${p.totals.minutes},workers=${p.totals.workers}`].join('\n');
        }
        const next = await bump(tx, 'staffPayroll', p, { status: outcome === 'approve' ? 'issued' : 'rejected', ...(csv ? { csv } : {}), decision: { by: op.actor.personId, at, outcome, note, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } },
          entry(op.actor.personId, at, outcome === 'approve' ? 'issued' : 'rejected'));
        await tx.append(event(op, 'allowed', place, p.id, { payroll: p.id, number: p.number, outcome, workers: p.totals.workers, minutes: p.totals.minutes, authorityReference: authority.authorityReference ?? '' }));
        return { payroll: next, replayed: false };
      });
    },

    // ---- Budgets (GV-16) ----
    async proposeBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.budget.propose');
      const { temple, place } = await templeOp(op);
      await need(op, SP.budgetPropose, place, temple.id);
      const s = (await gate(op, temple, place)).settings, day = today(op);
      const requestKey = requestKeyOf(body), period = text(body.period, 4, 20), from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null, reason = text(body.reason, 5, 500);
      const lines: StaffBudget['lines'] = [];
      let bad = false;
      for (const r of linesOf(body.lines)) {
        const [code, head, amount] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.code, r.head, r.amount];
        const paise = toPaise(amount), h = text(head, 2, 80);
        if (typeof code !== 'string' || !codePattern.test(code.trim()) || !h || paise === null || paise <= 0 || lines.some(l => l.code === code.trim().toUpperCase())) { bad = true; break; }
        lines.push({ code: code.trim().toUpperCase(), head: h, amountMinor: paise });
      }
      const total = lines.reduce((n, l) => n + l.amountMinor, 0);
      const invalid = !requestKey ? 'request_key_required' : !period ? 'period_required' : !from || !to || to < from || daysBetween(from, to) > 400 ? 'invalid_period' : !reason ? 'reason_required' : bad || !lines.length || lines.length > 60 ? 'invalid_lines' : total > 99_999_999_999 ? 'invalid_lines' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ period, from, to, lines });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('staffBudgets', { institution: temple.id, requestKey });
        if (seen) { if (seen.proposedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { budget: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const all = (await tx.find('staffBudgets', { institution: temple.id })).filter(b => b.period === period);
        if (all.some(b => b.status === 'proposed')) throw new Refusal('budget_pending', 409);
        const approved = all.find(b => b.status === 'approved');
        if (approved && (approved.periodFrom !== from || approved.periodTo !== to)) throw new Refusal('period_mismatch', 409);
        const delta = approved ? Math.abs(total - approved.totalMinor) : 0;
        const needsCommittee = total > s.budgetCommitteeAboveLakh * 10_000_000 || (!!approved && approved.totalMinor > 0 && delta * 100 > s.budgetRevisionPercent * approved.totalMinor);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'BUD', temple.registryCode);
        const b: StaffBudget = { id: randomUUID(), number, seq, period: period!, periodFrom: from!, periodTo: to!, revision: approved ? approved.revision + 1 : 1, ...(approved ? { parentId: approved.id } : {}), status: 'proposed', lines, totalMinor: total, reason: reason!,
          proposedBy: op.actor.personId, proposedAt: at, needsCommittee, actuals: [], institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'proposed', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('staffBudgets', b) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, number, period: period!, revision: b.revision, totalMinor: total, lines: lines.length, needsCommittee, thresholdProvisional: true }));
        return { budget: b, replayed: false };
      });
    },
    async decideBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.budget.decide');
      const { temple, place } = await templeOp(op);
      const b0 = typeof body.budget === 'string' && uuidPattern.test(body.budget) ? await store.get('staffBudgets', body.budget) : null;
      if (!b0 || b0.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
      const s0 = (await settingsOf(temple)).settings;
      const authority = await need(op, SP.payrollApprove, place, b0.id, s0.budgetApproverDiffersFromProposer ? { initiatorPersonId: b0.proposedBy, amountMinor: 0 } : { amountMinor: 0 });
      const s = (await gate(op, temple, place)).settings;
      const outcome = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 500), resolutionId = typeof body.resolution === 'string' && uuidPattern.test(body.resolution) ? body.resolution : undefined;
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'note_required', 400, place, b0.id);
      return guarded(op, place, temple.id, async tx => {
        const b = (await tx.get('staffBudgets', b0.id))!;
        if (b.status !== 'proposed') { if (b.decision?.by === op.actor.personId && b.decision.outcome === outcome) return { budget: b, replayed: true }; throw new Refusal('budget_not_proposed', 409, { status: b.status }); }
        if (s.budgetApproverDiffersFromProposer && b.proposedBy === op.actor.personId) throw new Refusal('approver_not_independent', 403);
        await activeIn(tx, temple.id);
        if (outcome === 'approve' && b.needsCommittee) {
          const r = resolutionId ? await tx.get('govResolutions', resolutionId) : null;
          if (!r || r.institution !== temple.id || r.kind !== 'budget' || r.status !== 'effective') throw new Refusal('committee_resolution_required', 409, { kind: 'budget' });
        }
        const at = tx.now().toISOString();
        if (outcome === 'approve') for (const old of (await tx.find('staffBudgets', { institution: temple.id })).filter(x => x.period === b.period && x.status === 'approved'))
          await bump(tx, 'staffBudgets', old, { status: 'superseded' }, entry(op.actor.personId, at, 'superseded', { by: b.number }));
        const next = await bump(tx, 'staffBudgets', b, { status: outcome === 'approve' ? 'approved' : 'rejected', ...(resolutionId && outcome === 'approve' ? { resolutionId } : {}),
          decision: { by: op.actor.personId, at, outcome, note, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } }, entry(op.actor.personId, at, outcome === 'approve' ? 'approved' : 'rejected'));
        await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, number: b.number, outcome, revision: b.revision, totalMinor: b.totalMinor, resolution: resolutionId ?? '', authorityReference: authority.authorityReference ?? '' }));
        return { budget: next, replayed: false };
      });
    },
    // Actual spending against a line, read from a record that exists at this temple: an accounting journal entry or a procurement request.
    async recordActual(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'staffing.budget.actual');
      const { temple, place } = await templeOp(op);
      await need(op, SP.payroll, place, temple.id);
      await gate(op, temple, place);
      const source = body.source === 'accounting' || body.source === 'procurement' ? body.source : null, reference = text(body.reference, 3, 80), amount = toPaise(body.amount), code = typeof body.line === 'string' ? body.line.trim().toUpperCase() : '';
      const b0 = typeof body.budget === 'string' && uuidPattern.test(body.budget) ? await store.get('staffBudgets', body.budget) : null;
      if (!b0 || b0.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
      const invalid = !source ? 'invalid_source' : !reference ? 'reference_required' : amount === null || amount <= 0 ? 'invalid_amount' : !b0.lines.some(l => l.code === code) ? 'line_not_found' : null;
      if (invalid) return refuse(op, invalid, 400, place, b0.id, { field: invalid });
      return guarded(op, place, temple.id, async tx => {
        const b = (await tx.get('staffBudgets', b0.id))!;
        if (b.status !== 'approved') throw new Refusal('budget_not_approved', 409);
        if (b.actuals.some(a => a.source === source && a.reference === reference && a.code === code)) return { budget: b, replayed: true };
        const found = source === 'accounting' ? (await tx.find('journal', { institution: temple.id, id: reference! })).length > 0
          : (await tx.find('purchaseRequests', { institution: temple.id, number: reference! })).length > 0;
        if (!found) throw new Refusal('source_record_not_found', 404, { source: source! });
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'staffBudgets', b, { actuals: [...b.actuals, { code, amountMinor: amount!, source: source!, reference: reference!, by: op.actor.personId, at }] }, entry(op.actor.personId, at, 'actual', { code }));
        await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, number: b.number, line: code, source: source!, amountMinor: amount! }));
        return { budget: next, replayed: false };
      });
    },

    // ---- Contract labour (rule CL-1, owner's decision 2026-12-15) ----
    // Contract workers are engaged by the day at the approved daily rate of their trade, and the temple's contract-labour budget for the
    // period can never be passed: an engagement that would take the committed total over the budget is refused. Regular staff pay is the
    // government's and is not shown here. The administrator proposes the budget and its rates; the EO approves it (PB-1).
    async proposeLabourBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'contract-labour.budget.propose');
      const { temple, place } = await templeOp(op);
      await need(op, SP.budgetPropose, place, temple.id);
      await gate(op, temple, place);
      const requestKey = requestKeyOf(body), period = text(body.period, 4, 20), from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
      const reason = text(body.reason, 5, 500), amount = toPaise(body.amount);
      const rates: LabourBudget['rates'] = [];
      let bad = false;
      for (const r of linesOf(body.rates)) {
        const [trade, label, daily] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.trade, r.label, r.daily];
        const paise = toPaise(daily), l = text(label, 2, 60), code = typeof trade === 'string' ? trade.trim().toUpperCase() : '';
        if (!codePattern.test(code) || !l || paise === null || paise <= 0 || paise > 10_000_000 || rates.some(x => x.trade === code)) { bad = true; break; }
        rates.push({ trade: code, label: l, dailyMinor: paise });
      }
      const invalid = !requestKey ? 'request_key_required' : !period ? 'period_required' : !from || !to || to < from || daysBetween(from, to) > 400 ? 'invalid_period'
        : amount === null || amount <= 0 || amount > 99_999_999_999 ? 'invalid_amount' : bad || !rates.length || rates.length > 30 ? 'invalid_rates' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ period, from, to, amount, rates });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('labourBudgets', { institution: temple.id, requestKey });
        if (seen) { if (seen.proposedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { budget: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const all = (await tx.find('labourBudgets', { institution: temple.id })).filter(b => b.period === period);
        if (all.some(b => b.status === 'proposed')) throw new Refusal('budget_pending', 409);
        const approved = all.find(b => b.status === 'approved');
        if (approved && (approved.periodFrom !== from || approved.periodTo !== to)) throw new Refusal('period_mismatch', 409);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'CLB', temple.registryCode);
        const b: LabourBudget = { id: randomUUID(), number, seq, period: period!, periodFrom: from!, periodTo: to!, amountMinor: amount!, committedMinor: 0, rates, status: 'proposed', reason: reason!,
          proposedBy: op.actor.personId, proposedAt: at, ...(approved ? { parentId: approved.id } : {}), institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope,
          requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'proposed', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('labourBudgets', b) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, number, period: period!, amountMinor: amount!, trades: rates.length }));
        await tell(tx, temple, 'labour_budget_due', (await templeHolders(temple, SP.payrollApprove, tx.now())).map(x => x.personId).filter(x => x !== op.actor.personId), b.id + ':due', b, `Contract labour budget ${number} awaits approval`, `For ${period} to be approved.`);
        return { budget: b, replayed: false };
      });
    },
    async decideLabourBudget(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'contract-labour.budget.decide');
      const { temple, place } = await templeOp(op);
      const b0 = typeof body.budget === 'string' && uuidPattern.test(body.budget) ? await store.get('labourBudgets', body.budget) : null;
      if (!b0 || b0.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
      // The proposer never approves; the approver's instrument must cover the budget amount.
      const authority = await need(op, SP.payrollApprove, place, b0.id, { initiatorPersonId: b0.proposedBy, amountMinor: 0 });
      await gate(op, temple, place);
      const outcome = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'note_required', 400, place, b0.id);
      return guarded(op, place, temple.id, async tx => {
        const b = (await tx.get('labourBudgets', b0.id))!;
        if (b.status !== 'proposed') { if (b.decision?.by === op.actor.personId && b.decision.outcome === outcome) return { budget: b, replayed: true }; throw new Refusal('budget_not_proposed', 409, { status: b.status }); }
        const at = tx.now().toISOString();
        let committed = 0;
        if (outcome === 'approve') {
          // A revision carries the engagements already made under the budget it replaces, and may not go below them.
          for (const old of (await tx.find('labourBudgets', { institution: temple.id })).filter(x => x.period === b.period && x.status === 'approved')) {
            committed += old.committedMinor;
            for (const e of (await tx.find('labourEngagements', { institution: temple.id, budgetId: old.id }))) await bump(tx, 'labourEngagements', e, { budgetId: b.id }, null);
            await bump(tx, 'labourBudgets', old, { status: 'superseded' }, entry(op.actor.personId, at, 'superseded', { by: b.number }));
          }
          if (committed > b.amountMinor) throw new Refusal('budget_below_committed', 409, { committedMinor: committed });
        }
        const next = await bump(tx, 'labourBudgets', b, { status: outcome === 'approve' ? 'approved' : 'rejected', committedMinor: committed,
          decision: { by: op.actor.personId, at, outcome, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } }, entry(op.actor.personId, at, outcome === 'approve' ? 'approved' : 'rejected'));
        await tx.append(event(op, 'allowed', place, b.id, { budget: b.id, number: b.number, outcome, amountMinor: b.amountMinor, committedMinor: committed, authorityReference: authority.authorityReference ?? '' }));
        return { budget: next, replayed: false };
      });
    },
    async engageLabour(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'contract-labour.engage');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      await gate(op, temple, place);
      const requestKey = requestKeyOf(body), firm = text(body.firm, 2, 80), name = text(body.worker, 2, 80), trade = typeof body.trade === 'string' ? body.trade.trim().toUpperCase() : '';
      const from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : from, person = typeof body.person === 'string' && personPattern.test(body.person) ? body.person : undefined;
      const invalid = !requestKey ? 'request_key_required' : !firm ? 'firm_required' : !name ? 'worker_required' : !codePattern.test(trade) ? 'trade_required' : !from || !to || to < from ? 'invalid_dates' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const days = daysBetween(from!, to!) + 1;
      if (days > 366) return refuse(op, 'invalid_dates', 400, place, temple.id, { field: 'to' });
      const print = fingerprint({ firm, name, trade, from, to, person: person ?? '' });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('labourEngagements', { institution: temple.id, requestKey });
        if (seen) { if (seen.engagedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { engagement: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const b = (await tx.find('labourBudgets', { institution: temple.id })).find(x => x.status === 'approved' && x.periodFrom <= from! && x.periodTo >= to!);
        if (!b) throw new Refusal('no_labour_budget', 409, { from: from!, to: to! });
        const rate = b.rates.find(r => r.trade === trade);
        if (!rate) throw new Refusal('no_rate_for_trade', 409, { trade });
        const total = rate.dailyMinor * days;
        // The cap: committed plus this engagement may never pass the approved budget. Bumping the budget's version makes two engagements
        // made at the same moment conflict, so one of them is retried against the new total.
        if (b.committedMinor + total > b.amountMinor) throw new Refusal('contract_labour_budget_exceeded', 409, { remainingMinor: b.amountMinor - b.committedMinor, neededMinor: total });
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'CLE', temple.registryCode);
        const e: LabourEngagement = { id: randomUUID(), number, seq, budgetId: b.id, firm: firm!, worker: { name: name!, ...(person ? { personId: person } : {}) }, trade, from: from!, to: to!, days,
          dailyMinor: rate.dailyMinor, totalMinor: total, status: 'engaged', engagedBy: op.actor.personId, engagedAt: at, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope,
          requestKey: requestKey!, version: 1, history: [entry(op.actor.personId, at, 'engaged', { fingerprint: print })], ...synthetic(op) };
        await bump(tx, 'labourBudgets', b, { committedMinor: b.committedMinor + total }, null);
        if (await tx.insert('labourEngagements', e) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, e.id, { engagement: e.id, number, budget: b.number, trade, days, dailyMinor: rate.dailyMinor, totalMinor: total, remainingMinor: b.amountMinor - b.committedMinor - total }));
        return { engagement: e, replayed: false };
      });
    },
    // Closes an engagement at the days actually worked (never more than engaged), or cancels it; the unused amount returns to the budget.
    async closeLabour(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'contract-labour.close');
      const { temple, place } = await templeOp(op);
      await need(op, SP.org, place, temple.id);
      const e0 = typeof body.engagement === 'string' && uuidPattern.test(body.engagement) ? await store.get('labourEngagements', body.engagement) : null;
      if (!e0 || e0.institution !== temple.id) return refuse(op, 'engagement_not_found', 404, place);
      const cancel = body.outcome === 'cancel', actual = cancel ? 0 : intOf(body.actualDays);
      if (!cancel && (actual === null || actual < 0 || actual > e0.days)) return refuse(op, 'invalid_days', 400, place, e0.id, { field: 'actualDays' });
      return guarded(op, place, temple.id, async tx => {
        const e = (await tx.get('labourEngagements', e0.id))!;
        if (e.status !== 'engaged') throw new Refusal('engagement_closed', 409, { status: e.status });
        const b = (await tx.get('labourBudgets', e.budgetId))!;
        const used = e.dailyMinor * actual!, release = e.totalMinor - used, at = tx.now().toISOString();
        await bump(tx, 'labourBudgets', b, { committedMinor: b.committedMinor - release }, null);
        const next = await bump(tx, 'labourEngagements', e, { status: cancel ? 'cancelled' : 'completed', actualDays: actual!, totalMinor: used }, entry(op.actor.personId, at, cancel ? 'cancelled' : 'completed', { actualDays: actual! }));
        await tx.append(event(op, 'allowed', place, e.id, { engagement: e.id, number: e.number, outcome: cancel ? 'cancelled' : 'completed', actualDays: actual!, releasedMinor: release }));
        return { engagement: next };
      });
    },
    async labourView(session: string) {
      const op = await operation(session, 'contract-labour.read');
      const { temple, place } = await templeOp(op);
      const can = (p: string) => holds(op, p);
      if (!(can(SP.org) || can(SP.budgetPropose) || can(SP.payrollApprove) || can(SP.payroll))) return refuse(op, reasonFor(op, [SP.org, SP.budgetPropose, SP.payrollApprove], place), 403, place, temple.id);
      const [budgets, engagements] = await Promise.all([store.find('labourBudgets', { institution: temple.id }, 500), store.find('labourEngagements', { institution: temple.id }, 5000)]);
      const current = budgets.find(b => b.status === 'approved' && b.periodFrom <= today(op) && b.periodTo >= today(op)) ?? budgets.find(b => b.status === 'approved') ?? null;
      await store.record(event(op, 'allowed', place, temple.id, { budgets: budgets.length, engagements: engagements.length }, 'contract-labour.read'));
      return { temple, today: today(op), personId: op.actor.personId, current, budgets: budgets.sort((x, y) => y.seq - x.seq),
        engagements: engagements.sort((x, y) => y.seq - x.seq),
        can: { propose: can(SP.budgetPropose), approve: can(SP.payrollApprove), engage: can(SP.org) } };
    },

    // ======================== Views ========================
    async overview(session: string) {
      const op = await operation(session, 'staffing.read');
      const { temple, place } = await templeOp(op);
      if (!reader(op, place)) return refuse(op, reasonFor(op, SP.read, place), 403, place, temple.id);
      const eff = await settingsOf(temple), day = today(op), me = op.actor.personId;
      const can = (p: string) => holds(op, p);   // affordances only; the services authorize every action
      const [org, delegations, workers, shifts, attendance, payroll, budgets] = await Promise.all([store.find('staffOrg', { institution: temple.id }, 2000), store.find('staffDelegations', { institution: temple.id }, 2000),
        store.find('staffWorkers', { institution: temple.id }, 5000), store.find('staffShifts', { institution: temple.id }, 5000), store.find('staffAttendance', { institution: temple.id }, 20000),
        store.find('staffPayroll', { institution: temple.id }, 500), store.find('staffBudgets', { institution: temple.id }, 500)]);
      const finance = can(SP.payroll) || can(SP.payrollApprove), proposer = can(SP.budgetPropose);
      await store.record(event(op, 'allowed', place, temple.id, { org: org.length, workers: workers.length, shifts: shifts.length, delegations: delegations.length }, 'staffing.overview'));
      return { temple, place, today: day, personId: me, settings: eff.settings, policy: ctx.policyRef(eff), sources: eff.sources,
        org: org.sort((x, y) => x.code.localeCompare(y.code)),
        delegations: delegations.sort((x, y) => y.seq - x.seq).map(d => ({ ...d, inForce: d.status === 'active' && d.from <= day && d.to >= day, expired: d.status === 'active' && d.to < day })),
        workers: can(SP.org) || can(SP.roster) || can(SP.rosterRead) ? workers.sort((x, y) => x.code.localeCompare(y.code)).map(w => ({ ...w, inductionValid: !!w.induction && w.induction.validUntil >= day })) : [],
        shifts: shifts.sort((x, y) => y.date.localeCompare(x.date) || y.seq - x.seq).slice(0, 300),
        attendance: can(SP.roster) || can(SP.payroll) ? attendance.filter(a => a.date >= addDays(day, -92)).sort((x, y) => y.date.localeCompare(x.date)) : [],
        payroll: finance ? payroll.sort((x, y) => y.seq - x.seq).map(({ csv: _csv, ...p }) => p) : [],
        budgets: finance || proposer ? budgets.sort((x, y) => y.seq - x.seq) : [],
        can: { org: can(SP.org), roster: can(SP.roster), delegationApprove: can(SP.delegationApprove), payrollPropose: can(SP.payroll), payrollApprove: can(SP.payrollApprove), budgetPropose: proposer, budgetApprove: can(SP.payrollApprove), actuals: can(SP.payroll) } };
    },
    async payrollFile(session: string, id: string) {
      const op = await operation(session, 'staffing.payroll.export');
      const { temple, place } = await templeOp(op);
      await need(op, SP.payroll, place, temple.id);
      const p = typeof id === 'string' && uuidPattern.test(id) ? await store.get('staffPayroll', id) : null;
      if (!p || p.institution !== temple.id) return refuse(op, 'payroll_not_found', 404, place);
      if (p.status !== 'issued' || !p.csv) return refuse(op, 'payroll_not_issued', 409, place, p.id);
      await store.record(event(op, 'allowed', place, p.id, { payroll: p.id, number: p.number, downloaded: true, rows: p.rows.length }, 'staffing.payroll.download'));
      return { number: p.number, csv: p.csv, fingerprint: p.fingerprint, totals: p.totals };
    },
    async budgetView(session: string, id: string) {
      const op = await operation(session, 'staffing.budget.read');
      const { temple, place } = await templeOp(op);
      if (!(core.can(op, SP.payroll, place) || core.can(op, SP.payrollApprove, place, core.readAs(op)) || core.can(op, SP.budgetPropose, place))) return refuse(op, reasonFor(op, [SP.budgetPropose], place), 403, place, temple.id);
      const b = typeof id === 'string' && uuidPattern.test(id) ? await store.get('staffBudgets', id) : null;
      if (!b || b.institution !== temple.id) return refuse(op, 'budget_not_found', 404, place);
      const spent = new Map<string, number>();
      for (const a of b.actuals) spent.set(a.code, (spent.get(a.code) ?? 0) + a.amountMinor);
      await store.record(event(op, 'allowed', place, b.id, { budget: b.id, number: b.number }, 'staffing.budget.read'));
      return { budget: b, lines: b.lines.map(l => ({ ...l, actualMinor: spent.get(l.code) ?? 0, remainingMinor: l.amountMinor - (spent.get(l.code) ?? 0) })) };
    },

    // ======================== Sweep ========================
    // Delegations end with the court order they rest on; open delegations past their end date lapse; the day is IST.
    async sweep() {
      const now = core.clock(), day = istDay(now);
      let ended = 0, lapsed = 0;
      for (const d of await store.find('staffDelegations', { status: 'active' }, 2000)) {
        const orderId = d.instrument.courtOrderId, order = orderId ? await store.get('govCourtOrders', orderId) : null;
        if (order && (order.status === 'vacated' || order.status === 'disposed' || order.status === 'stayed')) {
          const done = await store.transact(async tx => {
            const fresh = (await tx.get('staffDelegations', d.id))!;
            if (fresh.status !== 'active') return false;
            const at = now.toISOString();
            if (fresh.granted && !(await access.endDelegatedAssignment?.(fresh.granted.accountId, fresh.granted.assignmentId, 'system:governance', 'court_order_' + order.status))) return false;
            await bump(tx, 'staffDelegations', fresh, { status: 'revoked', revocation: { by: 'system:governance', at, reason: 'court_order_' + order.status } }, entry('system:governance', at, 'revoked', { order: order.status }));
            await tx.append(ctx.systemEvent('staffing.delegation.revoke', d.institution, d.jurisdiction, d.id, now, { delegation: d.id, number: d.number, revoked: true, reason: 'court_order_' + order.status }));
            return true;
          });
          if (done) ended += 1;
        } else if (d.to < day) lapsed += 1;
      }
      return { ended, lapsed };
    },
  };
}
export type Staffing = ReturnType<typeof makeStaffing>;
