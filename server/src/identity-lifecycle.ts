// Identity lifecycle (pre-GCP batch 7):
//   M01-01  officer replacement: an access administrator or executive officer proposes the replacement of one assignment with the government
//           order; a grant approver other than the proposer approves (authority instrument). On or after the effective day the proposer applies
//           it: the successor's assignment begins (same role and scope; decision powers need the successor's own instrument), the outgoing one
//           ends with its sessions, and pending work routed to the outgoing person moves to the successor. Work that cannot be attributed to the
//           replaced office (the person holds other roles at the temple) is listed for routing by hand.
//   M17-02  committee succession: when a committee or administrator is superseded, unfinished votes of the old committee lapse and its
//           scheduled meetings are cancelled; open follow-ups stay open (IA-2).
//   M01-02  privileged access reviews: a review lists every privileged assignment at the temple with the conflicts found (separation of duties,
//           instruments without the role, expired or overlapping instruments); a reviewer who does not hold the assignment keeps it with a
//           reason or asks for it to end. Ending goes through offboarding: requested by an access administrator, applied after the configured
//           number of approvals by other people (IA-4), ending the person's sessions.
// Rules IA-1 … IA-4 (src/identity-lifecycle-policy.ts) are proposed values; production refuses these writes until the department decides.
import { forLine } from './approval-line.ts';
import { randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { FundStore } from './funds-store.ts';
import { Refusal, addDays, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { AccessReview, HospitalityStore, HospitalityTx, Offboarding, Succession } from './hospitality-store.ts';
import { identityLifecycleFamily } from './identity-lifecycle-policy.ts';
import type { IdentityLifecycleSettings } from './identity-lifecycle-policy.ts';
import { grantedPermissions, isAuthorityPermission, ownCase } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';

type Staff = Pick<Account, 'personId' | 'enabled' | 'assignments'> & { id?: string };
const PROPOSE = 'staff.assignment.propose', APPROVE = 'staff.assignment.approve', OFFBOARD = 'staff.offboard', REVIEW = ['staff.assignment.approve', 'audit.read'];
const endReasons = ['offboarding', 'staff_transfer', 'suspension', 'retirement'] as const;
const current = (a: Assignment, at: Date) => !a.revoked && new Date(a.validFrom) <= at && (!a.validUntil || new Date(a.validUntil) > at);
// Privileged: can approve or decide (authority actions), administer access, handle cash, or change rules.
const privilegedPerm = (p: string) => isAuthorityPermission(p) || p.startsWith('staff.') || p.startsWith('registry.') || p === 'cash.collect' || p === 'counter.cash' || p === 'finance.reconcile' || p === 'audit.export';
const conflictPairs: [string, string[], string[]][] = [
  ['cash-and-approval', ['cash.collect', 'counter.sell', 'ticket.sell'], ['adjustment.approve', 'refund.approve']],
  ['custody-and-valuation', ['asset.custody.record'], ['asset.valuation.record']],
  ['propose-and-approve-rules', ['registry.propose', 'policy.propose'], ['registry.approve', 'policy.approve']],
  ['payroll-propose-and-approve', ['finance.reconcile'], ['staff.budget.approve']],
];

export function makeIdentityLifecycle(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & { workforce?: (institution: string) => Promise<Staff[]>; heritageFunds?: FundStore }) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, readAs, synthetic } = core;
  const production = !!options.production;
  const readExtra = (op: Operation) => ({ ...readAs(op), ...ownCase(op.actor.assignment) });
  const templeOf = async (op: Operation) => {
    const id = op.actor.assignment?.institution;
    const t = id ? await options.registry.temple(id) : null;
    if (!t) return refuse(op, op.actor.assignment ? 'permission_denied' : 'assignment_required', 403);
    return t;
  };
  const settingsOf = async (institution: string) => {
    const t = await options.registry.temple(institution);
    return forLine(await identityLifecycleFamily.forDistrict(store, t?.stateScope ?? '', t?.jurisdiction ?? '', production), t);
  };
  async function gate(op: Operation, place: Place, record?: string) {
    const s = await settingsOf(place.id);
    if (production && !s.productionReady) return refuse(op, 'identity_rules_pending', 409, place, record, { missing: s.missing.join(',') });
    return s.settings as IdentityLifecycleSettings;
  }
  const staffOf = async (institution: string) => options.workforce ? await options.workforce(institution) : [];
  const accountId = (s: Staff) => s.id ?? s.personId;
  const numberFor = async (tx: HospitalityTx, institution: string, series: string) => {
    const t = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'IA-' + series);
    return `${t?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}`;
  };
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  const keyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const personPattern = /^[A-Za-z0-9][A-Za-z0-9@._:-]{2,79}$/;

  // ---- Pending work of one person at one temple (M01-01). `assignmentId` marks items routed under a particular assignment. ----
  async function pendingWork(institution: string, personId: string) {
    const items: { kind: string; id: string; number: string; assignmentId?: string }[] = [];
    for (const w of await store.find('workOrders', { institution }, 5000)) if (w.status === 'assigned' && w.assignee?.personId === personId) items.push({ kind: 'workOrders', id: w.id, number: w.number, assignmentId: w.assignee.assignmentId });
    for (const t of await store.find('tasks', { institution }, 5000)) if (['assigned', 'in_progress'].includes(t.status) && t.assignedTo === personId) items.push({ kind: 'tasks', id: t.id, number: t.roomLabel + ' ' + t.kind });
    for (const r of await store.find('sanitationRounds', { institution }, 5000)) if (['scheduled', 'reopened'].includes(r.status) && r.assignee?.personId === personId) items.push({ kind: 'rounds', id: r.id, number: r.number, assignmentId: r.assignee.assignmentId });
    for (const c of await store.find('govCases', { institution }, 5000)) if (c.status === 'routed' && c.route?.reviewer === personId) items.push({ kind: 'caseReviews', id: c.id, number: c.number });
    if (options.heritageFunds) for (const d of await options.heritageFunds.find('heritageDiscrepancies', { institution }, 5000)) if (d.open && d.owner === personId) items.push({ kind: 'discrepancies', id: d.id, number: d.number });
    // Pre-GCP batch 11: devotee grievances assigned to the person (awaiting a response or the resolution), routed under one case-bound assignment.
    for (const g of await store.find('grievances', { institution }, 5000)) if ((g.status === 'assigned' || g.status === 'responded') && g.assignee?.personId === personId) items.push({ kind: 'grievances', id: g.id, number: g.number, assignmentId: g.assignee.assignmentId });
    return items;
  }

  // ---- M01-01 officer replacement. ----
  async function proposeSuccession(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.succession.propose');
    const temple = await templeOf(op);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    await require(op, [PROPOSE], place, temple.id);
    await gate(op, place, temple.id);
    const requestKey = keyOf(body), outgoing = typeof body.outgoing === 'string' && personPattern.test(body.outgoing) ? body.outgoing : null;
    const incoming = typeof body.incoming === 'string' && personPattern.test(body.incoming) ? body.incoming : null;
    const assignmentId = typeof body.assignment === 'string' ? body.assignment.slice(0, 120) : '';
    const effectiveOn = validDay(body.effectiveOn) ? body.effectiveOn as string : null, orderReference = typeof body.orderReference === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._: -]{2,63}$/.test(body.orderReference.trim()) ? body.orderReference.trim() : null;
    const reason = text(body.reason, 10, 300), kind = endReasons.find(r => r === body.kind) ?? null;
    const invalid = !requestKey ? 'request_key_required' : !outgoing || !incoming || outgoing === incoming ? 'invalid_persons' : !effectiveOn || effectiveOn < istDay(op.at) ? 'invalid_effective_day' : !orderReference ? 'order_reference_required' : !reason ? 'reason_required' : !kind ? 'invalid_kind' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    const staff = await staffOf(temple.id);
    const out = staff.find(s => s.personId === outgoing), held = out?.assignments.find(a => a.id === assignmentId && a.institution === temple.id && !a.delegation && current(a, op.at));
    const inn = staff.find(s => s.personId === incoming) ?? null;
    if (!out || !held) return refuse(op, 'assignment_not_found', 404, place, temple.id);
    if (outgoing === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, temple.id);
    if (!inn || !inn.enabled) return refuse(op, 'successor_not_enrolled', 409, place, temple.id, { note: 'the successor must already have an account at the temple' });
    if (inn.assignments.some(a => a.institution === temple.id && a.role === held.role && current(a, op.at))) return refuse(op, 'successor_already_holds_role', 409, place, temple.id, { role: held.role });
    const again = (await store.find('successions', { institution: temple.id, requestKey }, 1))[0];
    if (again) return { succession: again, replayed: true };
    return guarded(op, place, temple.id, async tx => {
      if ((await tx.find('successions', { institution: temple.id })).some(x => x.outgoing.assignmentId === held.id && x.outgoing.personId === outgoing && (x.status === 'proposed' || x.status === 'approved'))) throw new Refusal('succession_pending', 409);
      const at = tx.now().toISOString();
      const work = await pendingWork(temple.id, outgoing!);
      const s: Succession = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'SUC'), requestKey: requestKey!, kind: kind!,
        outgoing: { personId: outgoing!, accountId: accountId(out), assignmentId: held.id, role: held.role }, incoming: { personId: incoming!, accountId: accountId(inn) }, effectiveOn: effectiveOn!,
        orderReference: orderReference!, reason: reason!, status: 'proposed', proposedBy: op.actor.personId, proposedAt: at, pendingAtProposal: work.length, openKey: temple.id + ':' + held.id, version: 1, history: [entry(op.actor.personId, at, 'proposed')], ...synthetic(op) };
      if (await tx.insert('successions', s) === 'duplicate') throw new Refusal((await tx.find('successions', { institution: temple.id, requestKey: requestKey! })).length ? 'request_key_reused' : 'succession_pending', 409);
      await tx.append(event(op, 'allowed', place, s.id, { successionNumber: s.number, outgoing: outgoing!, incoming: incoming!, role: held.role, effectiveOn: effectiveOn!, orderReference: redactText(orderReference!), pendingWork: work.length }));
      return { succession: s, replayed: false };
    });
  }
  async function loadSuccession(op: Operation, id: unknown, perms: string[], extra?: (s: Succession) => Record<string, unknown>) {
    const s = typeof id === 'string' && uuidPattern.test(id) ? await store.get('successions', id) : null;
    await require(op, perms, s ? { id: s.institution, jurisdiction: s.jurisdiction } : null, s?.id, s && extra ? extra(s) : undefined);
    return s!;
  }
  async function decideSuccession(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.succession.decide');
    const s0 = await loadSuccession(op, body.succession, [APPROVE], s => ({ initiatorPersonId: s.proposedBy, amountMinor: 0 }));
    const place: Place = { id: s0.institution, jurisdiction: s0.jurisdiction };
    const st = await gate(op, place, s0.id);
    if ([s0.proposedBy, s0.outgoing.personId, s0.incoming.personId].includes(op.actor.personId)) return refuse(op, 'self_review_refused', 403, place, s0.id);
    const authority = core.decide(op, APPROVE, place, { initiatorPersonId: s0.proposedBy, amountMinor: 0 });
    const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null, note = text(body.note, 5, 300);
    if (!outcome || !note) return refuse(op, 'invalid_decision', 400, place, s0.id);
    void st;
    return guarded(op, place, s0.id, async tx => {
      const s = (await tx.get('successions', s0.id))!;
      if (s.status !== 'proposed') throw new Refusal('succession_not_proposed', 409, { status: s.status });
      const at = tx.now().toISOString();
      const decision = { by: op.actor.personId, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
      if (!await tx.update('successions', s.id, { version: s.version }, { status: outcome, decision, version: s.version + 1, history: [...s.history, entry(op.actor.personId, at, outcome)] }, outcome === 'rejected' ? ['openKey'] : undefined)) throw new Refusal('succession_changed', 409);
      await tx.append(event(op, 'allowed', place, s.id, { successionNumber: s.number, outcome, proposedBy: s.proposedBy, authorityReference: redactText(decision.authorityReference) }));
      return { succession: { ...s, status: outcome, decision } };
    });
  }
  // Applies an approved replacement on or after its effective day: successor assignment, outgoing assignment ended, pending work moved.
  async function applySuccession(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.succession.apply');
    const s = await loadSuccession(op, body.succession, [PROPOSE]);
    const place: Place = { id: s.institution, jurisdiction: s.jurisdiction };
    const st = await gate(op, place, s.id);
    if (s.status === 'applied') return { succession: s, replayed: true };
    if (s.status !== 'approved') return refuse(op, 'succession_not_approved', 409, place, s.id, { status: s.status });
    if (s.effectiveOn > istDay(op.at)) return refuse(op, 'not_yet_effective', 409, place, s.id, { effectiveOn: s.effectiveOn });
    if (!access.grantAssignmentByDecision || !access.endAssignmentByDecision) return refuse(op, 'lifecycle_unavailable', 503, place, s.id);
    const staff = await staffOf(s.institution);
    const out = staff.find(x => x.personId === s.outgoing.personId);
    const held = out?.assignments.find(a => a.id === s.outgoing.assignmentId);
    if (!held) return refuse(op, 'assignment_not_found', 409, place, s.id);
    // The successor's assignment: the same role and scope, from today; the outgoing person's instruments are not inherited.
    const { id: _i, authority: _a, delegation: _d, revoked: _r, expiryRecorded: _e, validFrom: _f, validUntil: _u, ...scope } = held;
    const successorId = 'succession:' + s.id.slice(0, 8) + ':' + held.role + '@' + s.institution.replace('syn-', '');
    const granted: Assignment = { ...scope, id: successorId, permissions: grantedPermissions(held), validFrom: op.at, ...(held.validUntil ? { validUntil: held.validUntil } : {}) };
    if (!await access.grantAssignmentByDecision(s.incoming.accountId, granted, op.actor.personId, 'succession:' + s.number)) return refuse(op, 'lifecycle_unavailable', 503, place, s.id);
    if (st.endOutgoingAssignment && !await access.endAssignmentByDecision(s.outgoing.accountId, held.id, op.actor.personId, 'succession:' + s.number)) return refuse(op, 'lifecycle_unavailable', 503, place, s.id);
    // Pending work: items routed under the replaced assignment move; person-routed items move only when the person holds nothing else here.
    const others = (out?.assignments ?? []).some(a => a.id !== held.id && a.institution === s.institution && current(a, op.at));
    const work = await pendingWork(s.institution, s.outgoing.personId);
    const moved: Record<string, number> = {}, manual: Succession['manual'] = [];
    const at = op.at.toISOString(), by = op.actor.personId;
    for (const w of work) {
      const ours = w.assignmentId ? w.assignmentId === held.id : !others;
      if (!st.reassignKinds.includes(w.kind) || !ours) { manual.push({ kind: w.kind, id: w.id, number: w.number, reason: !st.reassignKinds.includes(w.kind) ? 'kind_not_moved_by_rule' : 'routed_to_another_role' }); continue; }
      let ok = false;
      if (w.kind === 'grievances') {
        // The successor answers the case under the successor assignment (same case binding). An appeal that excludes the successor stays manual.
        const g = await store.get('grievances', w.id);
        if (g?.excludedOfficers?.includes(s.incoming.personId)) { manual.push({ kind: w.kind, id: w.id, number: w.number, reason: 'appeal_needs_different_officer' }); continue; }
        const caseRef = (scope as { caseId?: string }).caseId;
        if (!caseRef) { manual.push({ kind: w.kind, id: w.id, number: w.number, reason: 'successor_not_case_bound' }); continue; }
        ok = await store.transact(async tx => {
          const d = await tx.get('grievances', w.id);
          if (!d?.assignee || d.assignee.personId !== s.outgoing.personId || (d.status !== 'assigned' && d.status !== 'responded')) return false;
          return tx.update('grievances', d.id, { version: d.version }, { assignee: { ...d.assignee, personId: s.incoming.personId, assignmentId: successorId, caseRef, assignedBy: 'succession:' + s.number, assignedByRole: 'succession', at },
            previousAssignees: [...d.previousAssignees, { ...d.assignee, until: at }], version: d.version + 1, history: [...d.history, entry(by, at, 'reassigned', { to: s.incoming.personId, succession: s.number })] });
        });
      } else if (w.kind === 'discrepancies') {
        ok = await options.heritageFunds!.transact(async tx => { const d = await tx.get('heritageDiscrepancies', w.id); return !!d && d.owner === s.outgoing.personId && await tx.update('heritageDiscrepancies', d.id, { version: d.version, owner: d.owner }, { owner: s.incoming.personId, version: d.version + 1, history: [...d.history, entry(by, at, 'owner_succeeded', { succession: s.number })] }); });
      } else ok = await store.transact(async tx => {
        if (w.kind === 'workOrders') {
          const d = await tx.get('workOrders', w.id);
          if (!d?.assignee || d.assignee.personId !== s.outgoing.personId) return false;
          return tx.update('workOrders', d.id, { status: 'assigned' }, { assignee: { ...d.assignee, personId: s.incoming.personId, assignmentId: successorId, assignedBy: 'succession:' + s.number, at }, previousAssignees: [...d.previousAssignees, { ...d.assignee, until: at }] });
        }
        if (w.kind === 'tasks') { const d = await tx.get('tasks', w.id); return !!d && d.assignedTo === s.outgoing.personId && tx.update('tasks', d.id, { version: d.version }, { assignedTo: s.incoming.personId, version: d.version + 1, updatedAt: at }); }
        if (w.kind === 'rounds') {
          const d = await tx.get('sanitationRounds', w.id);
          if (!d?.assignee || d.assignee.personId !== s.outgoing.personId) return false;
          return tx.update('sanitationRounds', d.id, { status: d.status }, { assignee: { ...d.assignee, personId: s.incoming.personId, assignmentId: successorId, assignedBy: 'succession:' + s.number, at }, previousAssignees: [...d.previousAssignees, { ...d.assignee, until: at }] });
        }
        if (w.kind === 'caseReviews') { const d = await tx.get('govCases', w.id); return !!d?.route && d.route.reviewer === s.outgoing.personId && tx.update('govCases', d.id, { status: 'routed' }, { route: { ...d.route, reviewer: s.incoming.personId } }); }
        return false;
      });
      if (ok) moved[w.kind] = (moved[w.kind] ?? 0) + 1; else manual.push({ kind: w.kind, id: w.id, number: w.number, reason: 'changed_meanwhile' });
    }
    return guarded(op, place, s.id, async tx => {
      const fresh = (await tx.get('successions', s.id))!;
      const applied = { by, at, successorAssignmentId: successorId, outgoingEnded: st.endOutgoingAssignment, moved, manual: manual.length };
      if (!await tx.update('successions', s.id, { version: fresh.version, status: 'approved' }, { status: 'applied', applied, manual, version: fresh.version + 1, history: [...fresh.history, entry(by, at, 'applied')] }, ['openKey'])) throw new Refusal('succession_changed', 409);
      await tx.append(event(op, 'allowed', place, s.id, { successionNumber: s.number, outgoing: s.outgoing.personId, incoming: s.incoming.personId, successorAssignment: successorId, outgoingEnded: st.endOutgoingAssignment,
        moved: Object.values(moved).reduce((n, x) => n + x, 0), manual: manual.length }));
      return { succession: { ...fresh, status: 'applied' as const, applied, manual }, replayed: false };
    });
  }

  // ---- M17-02 committee succession (IA-2): settles what a superseded committee left unfinished; idempotent. ----
  async function settleCommittees(institution?: string) {
    let lapsed = 0, cancelled = 0;
    const superseded = (await store.find('govCommittees', institution ? { institution } : {}, 5000)).filter(c => c.status === 'superseded');
    for (const c of superseded) {
      const st = (await settingsOf(c.institution)).settings as IdentityLifecycleSettings;
      await store.transact(async tx => {
        const at = tx.now().toISOString();
        if (st.lapseUnfinishedVotes) for (const r of (await tx.find('govResolutions', { institution: c.institution })).filter(r => r.body.kind === 'committee' && r.body.committeeId === c.id && r.status === 'voting')) {
          if (await tx.update('govResolutions', r.id, { version: r.version, status: 'voting' }, { status: 'lapsed', version: r.version + 1, history: [...r.history, entry('system:identity', at, 'lapsed', { committee: c.number })] })) {
            lapsed++;
            await tx.append({ actor: 'system:identity', actorType: 'service', action: 'governance.resolution.lapse', outcome: 'allowed', institution: c.institution, jurisdiction: c.jurisdiction, record: r.id, correlation: randomUUID(), at: tx.now(), policyVersion: 'identity-ia-v1', detail: { resolutionNumber: r.number, committeeNumber: c.number } } as never);
          }
        }
        if (st.cancelScheduledMeetings) for (const m of (await tx.find('govMeetings', { institution: c.institution })).filter(m => m.committeeId === c.id && m.status === 'scheduled')) {
          if (await tx.update('govMeetings', m.id, { version: m.version, status: 'scheduled' }, { status: 'cancelled', version: m.version + 1, history: [...m.history, entry('system:identity', at, 'cancelled', { reason: 'committee_superseded' })] })) {
            cancelled++;
            await tx.append({ actor: 'system:identity', actorType: 'service', action: 'governance.meeting.cancel', outcome: 'allowed', institution: c.institution, jurisdiction: c.jurisdiction, record: m.id, correlation: randomUUID(), at: tx.now(), policyVersion: 'identity-ia-v1', detail: { meetingNumber: m.number, committeeNumber: c.number, reason: 'committee_superseded' } } as never);
          }
        }
      });
    }
    return { lapsed, cancelled };
  }

  // ---- M01-02 privileged access reviews and conflicts. ----
  function conflictsOf(acct: Staff, institution: string, at: Date, checks: string[]) {
    const here = acct.assignments.filter(a => a.institution === institution && current(a, at));
    const perms = new Set(here.flatMap(a => grantedPermissions(a)));
    const out: { code: string; assignmentId?: string; detail: string }[] = [];
    for (const [code, left, right] of conflictPairs) if (checks.includes(code) && left.some(p => perms.has(p)) && right.some(p => perms.has(p))) out.push({ code, detail: `${left.filter(p => perms.has(p)).join(',')} with ${right.filter(p => perms.has(p)).join(',')}` });
    for (const a of here) for (const g of a.authority ?? []) {
      if (checks.includes('instrument-without-role') && !grantedPermissions(a).includes(g.permission)) out.push({ code: 'instrument-without-role', assignmentId: a.id, detail: g.permission });
      if (checks.includes('instrument-expired') && new Date(g.validUntil) <= at) out.push({ code: 'instrument-expired', assignmentId: a.id, detail: g.permission + ' ' + new Date(g.validUntil).toISOString().slice(0, 10) });
    }
    if (checks.includes('overlapping-instruments')) {
      const live = here.flatMap(a => (a.authority ?? []).filter(g => new Date(g.validFrom) <= at && new Date(g.validUntil) > at).map(g => ({ a: a.id, g })));
      for (const x of live) for (const y of live) if (x !== y && x.g.permission === y.g.permission && x.g.reference < y.g.reference && (x.g.maximumAmountMinor ?? -1) !== (y.g.maximumAmountMinor ?? -1))
        out.push({ code: 'overlapping-instruments', assignmentId: x.a, detail: `${x.g.permission}: ${x.g.reference} and ${y.g.reference}` });
    }
    return out;
  }
  async function startReview(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.review.start');
    const temple = await templeOf(op);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (!REVIEW.some(p => can(op, p, place, readExtra(op)))) return refuse(op, 'permission_denied', 403, place, temple.id);
    const st = await gate(op, place, temple.id);
    const requestKey = keyOf(body);
    if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id);
    const again = (await store.find('accessReviews', { institution: temple.id, requestKey }, 1))[0];
    if (again) return { review: again, replayed: true };
    if (!options.workforce) return refuse(op, 'workforce_unavailable', 503, place, temple.id);
    const items: AccessReview['items'] = [];
    for (const acct of await staffOf(temple.id)) {
      if (!acct.enabled) continue;
      const conflicts = conflictsOf(acct, temple.id, op.at, st.conflictChecks);
      for (const a of acct.assignments.filter(x => x.institution === temple.id && current(x, op.at) && !x.delegation)) {
        const privileged = grantedPermissions(a).filter(privilegedPerm);
        if (!privileged.length) continue;
        items.push({ ref: String(items.length + 1), accountId: accountId(acct), personId: acct.personId, assignmentId: a.id, role: a.role, privileged, conflicts: conflicts.filter(c => !c.assignmentId || c.assignmentId === a.id).map(c => c.code + ': ' + c.detail) });
      }
    }
    return guarded(op, place, temple.id, async tx => {
      if ((await tx.find('accessReviews', { institution: temple.id })).some(r => r.status === 'open')) throw new Refusal('review_already_open', 409);
      const at = tx.now().toISOString();
      const r: AccessReview = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'AR'), requestKey, startedBy: op.actor.personId, startedAt: at,
        dueOn: addDays(istDay(op.at), 14), status: 'open', openKey: temple.id, items, version: 1, ...synthetic(op) };
      if (await tx.insert('accessReviews', r) === 'duplicate') throw new Refusal((await tx.find('accessReviews', { institution: temple.id, requestKey })).length ? 'request_key_reused' : 'review_already_open', 409);
      await tx.append(event(op, 'allowed', place, r.id, { reviewNumber: r.number, items: items.length, conflicts: items.filter(i => i.conflicts.length).length }));
      return { review: r, replayed: false };
    });
  }
  async function reviewItem(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.review.decide');
    const r = typeof body.review === 'string' && uuidPattern.test(body.review) ? await store.get('accessReviews', body.review) : null;
    const place: Place | undefined = r ? { id: r.institution, jurisdiction: r.jurisdiction } : undefined;
    if (!r || !REVIEW.some(p => can(op, p, place!, readExtra(op)))) return refuse(op, 'permission_denied', 403, place, r?.id);
    const st = await gate(op, place!, r.id);
    const item = r.items.find(i => i.ref === String(body.item));
    const outcome = body.outcome === 'keep' ? 'keep' as const : body.outcome === 'end' ? 'end' as const : null, reason = text(body.reason, 10, 300);
    if (!item || !outcome || !reason) return refuse(op, 'invalid_review_decision', 400, place, r.id);
    if (st.reviewerIndependent && item.personId === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, r.id, { item: item.ref });
    if (r.status !== 'open' || item.decision) return refuse(op, 'item_already_decided', 409, place, r.id, { item: item.ref });
    return guarded(op, place, r.id, async tx => {
      const fresh = (await tx.get('accessReviews', r.id))!;
      const at = tx.now().toISOString();
      let offboardingId: string | undefined;
      if (outcome === 'end') {
        const o: Offboarding = { id: randomUUID(), institution: r.institution, jurisdiction: r.jurisdiction, number: await numberFor(tx, r.institution, 'OFB'), requestKey: 'review-' + r.id.slice(0, 8) + '-' + item.ref,
          accountId: item.accountId, personId: item.personId, assignmentId: item.assignmentId, role: item.role, reason: 'offboarding', note: 'Access review ' + r.number + ': ' + reason!, requestedBy: op.actor.personId, requestedAt: at,
          approvals: [], needed: st.offboardingApprovals, status: 'pending', source: { reviewId: r.id, item: item.ref }, openKey: r.institution + ':' + item.assignmentId, version: 1, ...synthetic(op) };
        if (await tx.insert('offboardings', o) === 'duplicate') throw new Refusal('offboarding_pending', 409);
        offboardingId = o.id;
      }
      const items = fresh.items.map(i => i.ref === item.ref ? { ...i, decision: { outcome, by: op.actor.personId, at, reason: reason!, ...(offboardingId ? { offboardingId } : {}) } } : i);
      const done = items.every(i => i.decision);
      if (!await tx.update('accessReviews', r.id, { version: fresh.version }, { items, version: fresh.version + 1, ...(done ? { status: 'completed', completedAt: at } : {}) }, done ? ['openKey'] : undefined)) throw new Refusal('review_changed', 409);
      await tx.append(event(op, 'allowed', place, r.id, { reviewNumber: r.number, item: item.ref, subject: item.personId, role: item.role, outcome, conflicts: item.conflicts.length, ...(offboardingId ? { offboarding: offboardingId } : {}) }));
      return { review: { ...fresh, items, status: done ? 'completed' as const : fresh.status }, offboardingId: offboardingId ?? null };
    });
  }

  // ---- M01-02 offboarding with configurable approvals (IA-4). ----
  async function requestOffboarding(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.offboarding.request');
    const temple = await templeOf(op);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    await require(op, [OFFBOARD], place, temple.id);
    const st = await gate(op, place, temple.id);
    const requestKey = keyOf(body), person = typeof body.person === 'string' ? body.person : '', assignmentId = typeof body.assignment === 'string' ? body.assignment.slice(0, 120) : '';
    const reason = endReasons.find(r => r === body.reason) ?? null, note = text(body.note, 10, 300);
    if (!requestKey || !reason || !note) return refuse(op, 'invalid_offboarding', 400, place, temple.id);
    if (person === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, temple.id);
    const acct = (await staffOf(temple.id)).find(s => s.personId === person);
    const held = acct?.assignments.find(a => a.id === assignmentId && a.institution === temple.id && !a.delegation && current(a, op.at));
    if (!acct || !held) return refuse(op, 'assignment_not_found', 404, place, temple.id);
    const again = (await store.find('offboardings', { institution: temple.id, requestKey }, 1))[0];
    if (again) return { offboarding: again, replayed: true };
    const res = await guarded(op, place, temple.id, async tx => {
      if ((await tx.find('offboardings', { institution: temple.id, assignmentId })).some(o => o.status === 'pending')) throw new Refusal('offboarding_pending', 409);
      const at = tx.now().toISOString();
      const o: Offboarding = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: await numberFor(tx, temple.id, 'OFB'), requestKey: requestKey!, accountId: accountId(acct), personId: person, assignmentId, role: held.role,
        reason: reason!, note: note!, requestedBy: op.actor.personId, requestedAt: at, approvals: [], needed: st.offboardingApprovals, status: 'pending', openKey: temple.id + ':' + assignmentId, version: 1, ...synthetic(op) };
      if (await tx.insert('offboardings', o) === 'duplicate') throw new Refusal((await tx.find('offboardings', { institution: temple.id, requestKey: requestKey! })).length ? 'request_key_reused' : 'offboarding_pending', 409);
      await tx.append(event(op, 'allowed', place, o.id, { offboardingNumber: o.number, subject: person, role: held.role, reason: reason!, approvalsNeeded: o.needed }));
      return { offboarding: o, replayed: false };
    });
    // One approval needed (the request itself): applied at once.
    if (res.offboarding.needed <= 1) return { offboarding: await applyOffboarding(op, res.offboarding.id, st), replayed: false };
    return res;
  }
  async function approveOffboarding(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'identity.offboarding.approve');
    const o = typeof body.offboarding === 'string' && uuidPattern.test(body.offboarding) ? await store.get('offboardings', body.offboarding) : null;
    const place: Place | undefined = o ? { id: o.institution, jurisdiction: o.jurisdiction } : undefined;
    if (!o || ![OFFBOARD, APPROVE].some(p => can(op, p, place!, { initiatorPersonId: o.requestedBy, amountMinor: 0 }))) return refuse(op, 'permission_denied', 403, place, o?.id);
    const st = await gate(op, place!, o.id);
    if ([o.requestedBy, o.personId, ...o.approvals.map(a => a.by)].includes(op.actor.personId)) return refuse(op, 'self_review_refused', 403, place, o.id);
    const decision = body.decision === 'reject' ? 'reject' as const : 'approve' as const;
    const note = text(body.note, 5, 300);
    if (!note) return refuse(op, 'note_required', 400, place, o.id);
    if (o.status !== 'pending') return refuse(op, 'invalid_offboarding_state', 409, place, o.id, { status: o.status });
    const next = await guarded(op, place, o.id, async tx => {
      const fresh = (await tx.get('offboardings', o.id))!;
      const at = tx.now().toISOString();
      const approvals = [...fresh.approvals, { by: op.actor.personId, at, note: note!, decision }];
      const set = decision === 'reject' ? { status: 'rejected' as const, approvals } : { approvals };
      if (!await tx.update('offboardings', o.id, { version: fresh.version, status: 'pending' }, { ...set, version: fresh.version + 1 }, decision === 'reject' ? ['openKey'] : undefined)) throw new Refusal('offboarding_changed', 409);
      await tx.append(event(op, 'allowed', place, o.id, { offboardingNumber: o.number, decision, approvals: approvals.length, needed: o.needed, subject: o.personId }));
      return { ...fresh, ...set, version: fresh.version + 1 };
    });
    // The request counts as the first approval.
    if (next.status === 'pending' && next.approvals.filter(a => a.decision === 'approve').length + 1 >= next.needed) return { offboarding: await applyOffboarding(op, o.id, st) };
    return { offboarding: next };
  }
  async function applyOffboarding(op: Operation, id: string, st: IdentityLifecycleSettings) {
    const o = (await store.get('offboardings', id))!;
    const place: Place = { id: o.institution, jurisdiction: o.jurisdiction };
    if (!access.endAssignmentByDecision || !await access.endAssignmentByDecision(o.accountId, o.assignmentId, op.actor.personId, 'offboarding:' + o.number, st.offboardEndsSessions)) return refuse(op, 'lifecycle_unavailable', 503, place, o.id);
    return guarded(op, place, o.id, async tx => {
      const fresh = (await tx.get('offboardings', o.id))!;
      if (fresh.status === 'applied') return fresh;                       // applied once, however many approvals race to the threshold
      const at = tx.now().toISOString();
      if (!await tx.update('offboardings', o.id, { version: fresh.version, status: 'pending' }, { status: 'applied', appliedAt: at, version: fresh.version + 1 }, ['openKey'])) throw new Refusal('offboarding_changed', 409);
      await tx.append({ ...event(op, 'allowed', place, o.id, { offboardingNumber: o.number, subject: o.personId, assignment: o.assignmentId, sessionsEnded: st.offboardEndsSessions }), action: 'identity.offboarding.apply' });
      return { ...fresh, status: 'applied' as const, appliedAt: at };
    });
  }

  async function overview(session: string) {
    const op = await operation(session, 'identity.lifecycle.read');
    const temple = await templeOf(op);
    const place: Place = { id: temple.id, jurisdiction: temple.jurisdiction };
    if (![PROPOSE, APPROVE, OFFBOARD, 'staff.roster.read', 'audit.read'].some(p => can(op, p, place, readExtra(op)))) return refuse(op, 'permission_denied', 403, place, temple.id);
    const eff = await settingsOf(temple.id);
    const successions = (await store.find('successions', { institution: temple.id }, 500)).sort((x, y) => y.proposedAt.localeCompare(x.proposedAt));
    const staff = can(op, PROPOSE, place) ? (await staffOf(temple.id))
      .filter(a => a.enabled && personPattern.test(a.personId) && a.assignments.some(x => x.institution === temple.id))
      .map(a => {
        const local = a.assignments.filter(x => x.institution === temple.id && current(x, op.at));
        const available = local.filter(x => !x.delegation && a.personId !== op.actor.personId && !successions.some(s =>
          s.outgoing.personId === a.personId && s.outgoing.assignmentId === x.id && ['approved','proposed'].includes(s.status)));
        return { person: a.personId, roles: local.map(x => x.role),
          available: available.map(x => ({ id: x.id, role: x.role, station: x.station })) };
      }) : [];
    const pending = await Promise.all(successions.filter(s => s.status === 'proposed' || s.status === 'approved').map(async s => ({ id: s.id, work: await pendingWork(temple.id, s.outgoing.personId) })));
    await store.record(event(op, 'allowed', place, temple.id, { successions: successions.length }));
    return { temple: { id: temple.id, name: temple.name }, today: istDay(op.at), me: op.actor.personId, settings: eff.settings as IdentityLifecycleSettings, sources: eff.sources, missing: eff.missing, productionReady: eff.productionReady,
      staff, successions, pending, reviews: (await store.find('accessReviews', { institution: temple.id }, 200)).sort((x, y) => y.startedAt.localeCompare(x.startedAt)),
      offboardings: (await store.find('offboardings', { institution: temple.id }, 500)).sort((x, y) => y.requestedAt.localeCompare(x.requestedAt)),
      can: { propose: can(op, PROPOSE, place), approve: can(op, APPROVE, place, readAs(op)), offboard: can(op, OFFBOARD, place), review: REVIEW.some(p => can(op, p, place, readExtra(op))) } };
  }
  return { pendingWork, proposeSuccession, decideSuccession, applySuccession, settleCommittees, conflictsOf, startReview, reviewItem, requestOffboarding, approveOffboarding, overview,
    sweep: () => settleCommittees() };
}
export type IdentityLifecycle = ReturnType<typeof makeIdentityLifecycle>;
