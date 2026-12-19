// Governance (module 13), temple side and oversight: managing committees and administrators (constituted or appointed only by a decided
// government case, GV-7), committee resolutions with voting, quorum, recusal and countersignature (GV-8), departmental inspections with
// findings (GV-9), audit objections (GV-10), the temple and Ministry views, notifications and the sweep. Cases, court orders and directions
// are in src/governance.ts; both share one context.
//     resolution: proposed by the executive officer ──► votes of committee members (or, under an administrator, none) ──► closed: passed or
//                 failed ──► signed by a chairperson or trustee who did not propose it (or the appointed administrator), under an authority
//                 instrument ──► effective, or awaiting the government's sanction through a case ──► sanctioned or refused.
//     finding:    raised by an inspector (inspection) or the temple auditor (audit objection) ──► answered by the temple ──► closed by an
//                 independent inspector or auditor, or returned ──► overdue findings escalate; the department may open a case on one.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { makeGovernanceCases, makeGovernanceContext, current, directionOverdue, effectiveDue, entry, fingerprint, intOf, linesOf, personPattern, docketPattern } from './governance.ts';
import type { GovernanceContext, GovernanceOptions } from './governance.ts';
import { caseKindLabels, findingCategoryLabels, governancePending, governancePolicy, governanceRules, resolutionKindLabels } from './governance-policy.ts';
import type { GovernanceSettings } from './governance-policy.ts';
import { Refusal, addDays, daysBetween, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { GovAppointment, GovCase, GovCommittee, GovDirection, GovFinding, GovInspection, GovMeeting, GovResolution, HospitalityStore, HospitalityTx } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, caseRefs } from './roles.ts';
import { istDay } from './settlement.ts';
import { toPaise } from './fund-policy.ts';

const P = governancePolicy.permissions;
const resolutionKinds = new Map(resolutionKindLabels);
const categories = new Map(findingCategoryLabels);
const systemActor = 'system:governance';
// Calendar months on IST dates: the day before the same day N months later (a term of N months from `from`).
export const termEnd = (from: string, months: number) => {
  const [y, m, d] = from.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12), nm = total % 12 + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return addDays(`${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`, -1);
};
export function tally(r: Pick<GovResolution, 'votes'>, members: number, s: GovernanceSettings) {
  const count = (v: string) => r.votes.filter(x => x.vote === v).length;
  const t = { for: count('for'), against: count('against'), abstain: count('abstain'), recused: count('recused') };
  const quorum = Math.max(1, Math.ceil(members * s.quorumPercent / 100));
  const quorate = t.for + t.against + t.abstain >= quorum;
  const passed = quorate && t.for > 0 && t.for * 100 >= s.passPercent * (t.for + t.against);
  return { ...t, members, quorum, quorate, passed };
}

export function makeGovernance(store: HospitalityStore, access: FundAccess, options: GovernanceOptions) {
  const ctx: GovernanceContext = makeGovernanceContext(store, access, options);
  const { core, settingsOf, gate, activeIn, requireOfficer, notify, numberFor, bump, load, requestKeyOf, synthetic, role, temple404, operation, event, refuse, guarded,
    templePlace, ministryPlace, myTemple, viewerOf, officersOf, templeHolders, officersOfTemple, lineageEvents, systemEvent, ministryTemples, inScope, ministryScope, onDocket, readExtra } = ctx;

  // ---- Decision effects (GV-7, GV-8): run inside the deciding transaction of a case. ----
  async function onDecided(tx: HospitalityTx, c: GovCase, body: Record<string, unknown>, s: GovernanceSettings, by: string, at: string): Promise<Partial<NonNullable<GovCase['decision']>>> {
    const d = c.decision!;
    const temple = { id: c.institution, jurisdiction: c.jurisdiction };
    const now = tx.now();
    async function supersede(reason: 'committee' | 'administrator') {
      const [live] = await tx.find('govCommittees', { institution: c.institution, live: true });
      if (live) await bump(tx, 'govCommittees', live, { status: 'superseded' }, entry(by, at, 'superseded', { order: d.orderNumber, by: reason }), ['live']);
      const [admin] = await tx.find('govAppointments', { institution: c.institution, live: true });
      if (admin) await bump(tx, 'govAppointments', admin, { status: 'ended', to: istDay(now) }, entry(by, at, 'ended', { order: d.orderNumber }), ['live']);
    }
    if (c.kind === 'committee-constitution' && d.outcome === 'approve') {
      const kind = body.committeeKind === 'trust-board' ? 'trust-board' : 'management-committee';
      const termFrom = body.termFrom === undefined || body.termFrom === '' ? d.effectiveFrom : validDay(body.termFrom) ? body.termFrom : null;
      const months = intOf(body.termMonths, 2);
      const docket = typeof body.committeeDocket === 'string' && docketPattern.test(body.committeeDocket) ? body.committeeDocket : body.committeeDocket === undefined || body.committeeDocket === '' ? c.docket : null;
      if (!termFrom || termFrom < d.effectiveFrom) throw new Refusal('invalid_term_start', 400);
      if (!months || months < 1 || months > s.maxTermMonths) throw new Refusal('invalid_term', 400, { maxTermMonths: s.maxTermMonths });
      if (!docket) throw new Refusal('invalid_committee_docket', 400);
      const members: GovCommittee['members'] = [];
      for (const r of linesOf(body.members)) {
        const [person, seat] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.personId, r.seat];
        if (typeof person !== 'string' || !personPattern.test(person) || !(seat === 'chair' || seat === 'member' || seat === 'trustee')) throw new Refusal('invalid_members', 400);
        if (members.some(m => m.personId === person)) throw new Refusal('duplicate_member', 400);
        members.push({ personId: person, seat });
      }
      if (members.length < 3 || members.length > s.maxMembers) throw new Refusal('invalid_member_count', 400, { maxMembers: s.maxMembers });
      if (members.filter(m => m.seat === 'chair').length !== 1) throw new Refusal('one_chair_required', 400);
      // Every member must hold a voting assignment at the temple bound to the committee's docket; the chair (and trustees) also sign.
      const voters = new Set((await templeHolders(temple, P.vote, now, docket)).map(x => x.personId));
      const signers = new Set((await templeHolders(temple, P.sign, now, docket)).map(x => x.personId));
      const missing = members.filter(m => !voters.has(m.personId) || (m.seat !== 'member' && !signers.has(m.personId)));
      if (missing.length) throw new Refusal('member_not_eligible', 400, { members: missing.map(m => m.personId).join(',') });
      await supersede('committee');
      const { number } = await numberFor(tx, c.institution, 'CMT', (await ctx.templeOf(c.institution))?.registryCode);
      const committee: GovCommittee = { id: randomUUID(), number, institution: c.institution, jurisdiction: c.jurisdiction, stateScope: c.stateScope, kind, docket, termFrom, termTo: termEnd(termFrom, months),
        members, status: 'active', live: true, constitutedBy: { caseId: c.id, caseNumber: c.number, orderNumber: d.orderNumber }, createdAt: at, version: 1,
        history: [entry(by, at, 'constituted', { order: d.orderNumber, members: members.length })], ...(c.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('govCommittees', committee) === 'duplicate') throw new Refusal('committee_changed', 409);
      return { committeeId: committee.id };
    }
    if (c.kind === 'administrator-appointment' && d.outcome === 'approve') {
      const person = typeof body.person === 'string' && personPattern.test(body.person) ? body.person : null;
      const months = intOf(body.termMonths, 2);
      if (!person) throw new Refusal('administrator_required', 400);
      if (!months || months < 1 || months > s.maxTermMonths) throw new Refusal('invalid_term', 400, { maxTermMonths: s.maxTermMonths });
      const eligible = (await templeHolders(temple, P.sign, now, c.docket)).some(x => x.personId === person && x.role === 'appointed-administrator');
      if (!eligible) throw new Refusal('administrator_not_eligible', 400);
      await supersede('administrator');
      const { number } = await numberFor(tx, c.institution, 'ADM', (await ctx.templeOf(c.institution))?.registryCode);
      const appointment: GovAppointment = { id: randomUUID(), number, institution: c.institution, jurisdiction: c.jurisdiction, stateScope: c.stateScope, personId: person, docket: c.docket,
        from: d.effectiveFrom, to: termEnd(d.effectiveFrom, months), status: 'active', live: true, orderNumber: d.orderNumber, caseId: c.id, caseNumber: c.number, createdAt: at, version: 1,
        history: [entry(by, at, 'appointed', { order: d.orderNumber })], ...(c.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('govAppointments', appointment) === 'duplicate') throw new Refusal('appointment_changed', 409);
      return { appointmentId: appointment.id };
    }
    if (c.kind === 'resolution-sanction' && c.origin?.kind === 'resolution') {
      const r = await tx.get('govResolutions', c.origin.id);
      if (!r || r.status !== 'sanction_required') throw new Refusal('resolution_changed', 409);
      const sanctioned = d.outcome === 'approve';
      await bump(tx, 'govResolutions', r, { status: sanctioned ? 'sanctioned' : 'sanction_refused', sanction: { caseId: c.id, caseNumber: c.number, outcome: sanctioned ? 'sanctioned' : 'refused', orderNumber: d.orderNumber } },
        entry(by, at, sanctioned ? 'sanctioned' : 'sanction_refused', { order: d.orderNumber }));
      return { resolutionId: r.id };
    }
    return {};
  }
  const cases = makeGovernanceCases(ctx, { onDecided });

  // ---- Helpers. ----
  // A temple-side permission on the record's temple; case-bound permissions use the record's docket. A holder bound to another docket is told so.
  async function requireTemple(op: Operation, permission: string, place: Place, record: string, extra: Record<string, unknown> = {}) {
    if (core.can(op, permission, place, extra)) return core.decide(op, permission, place, extra)!;
    const a = op.actor.assignment;
    if (a && a.institution === place.id && grantedPermissions(a).includes(permission) && extra.caseId !== undefined && a.caseId !== extra.caseId) return refuse(op, 'docket_not_assigned', 403, place, record);
    if (a && a.institution === place.id && grantedPermissions(a).includes(permission) && extra.initiatorPersonId === op.actor.personId) return refuse(op, 'signer_not_independent', 403, place, record);
    return refuse(op, ctx.reasonFor(op, [permission], place), 403, place, record);
  }
  async function requireMinistry(op: Operation, permission: string, t: { id: string; stateScope: string; jurisdiction: string }, record: string) {
    const decision = core.decide(op, permission, ministryPlace(t));
    return decision ?? refuse(op, ctx.reasonFor(op, [permission], templePlace(t)), 403, templePlace(t), record);
  }
  const templeRec = (r: { institution: string; stateScope: string; jurisdiction: string }) => ({ id: r.institution, stateScope: r.stateScope, jurisdiction: r.jurisdiction });
  const liveBody = async (reader: { find: HospitalityTx['find'] }, institution: string) => ({
    committee: (await reader.find('govCommittees', { institution, live: true }))[0] ?? null, appointment: (await reader.find('govAppointments', { institution, live: true }))[0] ?? null });
  // A court order linked to the committee and currently stayed holds its signatories (GV-5, GV-8): nothing is proposed or signed meanwhile.
  const heldByOrder = async (reader: { find: HospitalityTx['find'] }, institution: string, committeeNumber: string | undefined) => !!committeeNumber &&
    (await reader.find('govCourtOrders', { institution, status: 'stayed' })).some(o => o.links.some(l => l.kind === 'committee' && l.ref === committeeNumber));
  // A person named by an order that is in force (not stayed, vacated or disposed) as a restrained signatory cannot sign for the temple meanwhile.
  const restrainedSignatory = async (reader: { find: HospitalityTx['find'] }, institution: string, personId: string) =>
    (await reader.find('govCourtOrders', { institution, status: 'in-force' })).some(o => o.links.some(l => l.kind === 'signatory' && l.ref === personId));
  const resolutionFacts = (r: Pick<GovResolution, 'id' | 'number' | 'kind'>) => ({ resolution: r.id, resolutionNumber: r.number, kind: r.kind });
  const findingFacts = (f: Pick<GovFinding, 'id' | 'number' | 'source' | 'severity' | 'category'>) => ({ finding: f.id, findingNumber: f.number, source: f.source, severity: f.severity, category: f.category });
  // Close voting and record the tally (by the proposer's office, or the sweep once the period has ended).
  async function closeVoting(tx: HospitalityTx, r: GovResolution, s: GovernanceSettings, by: string, at: string) {
    if (r.body.kind !== 'committee') throw new Refusal('no_vote_under_administrator', 409);
    const t = tally(r, r.body.members, s);
    const next = await bump(tx, 'govResolutions', r, { status: t.passed ? 'passed' : 'failed', tally: { ...t, closedBy: by, closedAt: at } }, entry(by, at, t.passed ? 'passed' : 'failed', { for: t.for, against: t.against, quorate: t.quorate }));
    if (t.passed) {
      const committee = await tx.get('govCommittees', r.body.committeeId);
      const signers = (committee?.members ?? []).filter(m => m.seat !== 'member' && m.personId !== r.proposedBy).map(m => m.personId);
      await notify(tx, s, r, 'resolution_sign', signers, r.id + ':sign', { subject: r, title: `Resolution ${r.number} passed: signature due`, body: r.title });
    }
    return next;
  }
  const findingOverdue = (f: Pick<GovFinding, 'status' | 'dueOn'>, day: string) => f.status === 'open' && f.dueOn < day;

  // ---- Views shared by the temple and Ministry pages. ----
  // What a viewer sees of a case: the docket's officers see everything; others see the record and the order, internal notes only per GV-11.
  function caseView(c: GovCase, notes: boolean) {
    if (notes) return { ...c, notesHidden: false };
    const { review, advice, route, requests, summary, ...rest } = c;
    return { ...rest, summary: c.status === 'decided' ? summary : '', notesHidden: true, ...(review ? { review: { at: review.at, recommendation: '', findings: '', by: '', role: review.role, decisionDueOn: review.decisionDueOn } } : {}),
      ...(advice ? { advice: { dueOn: advice.dueOn, outcome: advice.outcome, votes: [], requestedAt: advice.requestedAt, requestedBy: '' } } : {}), requests: [] };
  }
  async function templeFigures(t: Pick<TempleRecord, 'id'>, day: string, s: GovernanceSettings) {
    const [cs, orders, dirs, findings, inspections, committees, appointments, resolutions] = await Promise.all([store.find('govCases', { institution: t.id }, 20000), store.find('govCourtOrders', { institution: t.id }, 20000),
      store.find('govDirections', { institution: t.id }, 50000), store.find('govFindings', { institution: t.id }, 50000), store.find('govInspections', { institution: t.id }, 20000),
      store.find('govCommittees', { institution: t.id }, 2000), store.find('govAppointments', { institution: t.id }, 2000), store.find('govResolutions', { institution: t.id }, 20000)]);
    const committee = committees.find(c => c.live) ?? null, appointment = appointments.find(a => a.live) ?? null;
    const last = inspections.map(i => i.visitedOn).sort().at(-1) ?? null;
    return {
      cases: { open: cs.filter(c => c.status !== 'decided' && c.status !== 'withdrawn').length, decided: cs.filter(c => c.status === 'decided').length,
        overdueReview: cs.filter(c => c.status === 'routed' && c.route && c.route.dueOn < day).length, overdueDecision: cs.filter(c => c.status === 'reviewed' && c.review && c.review.decisionDueOn < day).length },
      orders: { inForce: orders.filter(o => o.status === 'in-force' || o.status === 'modified').length, stayed: orders.filter(o => o.status === 'stayed').length, closed: orders.filter(o => o.status === 'vacated' || o.status === 'disposed').length },
      directions: { open: dirs.filter(d => d.status === 'open').length, reported: dirs.filter(d => d.status === 'reported').length, verified: dirs.filter(d => d.status === 'verified').length,
        paused: dirs.filter(d => d.status === 'open' && d.paused).length, overdue: dirs.filter(d => directionOverdue(d, day)).length, escalated2: dirs.filter(d => d.status === 'open' && d.escalation === 2).length },
      findings: { open: findings.filter(f => f.status !== 'closed').length, overdue: findings.filter(f => findingOverdue(f, day)).length, escalated: findings.filter(f => f.status !== 'closed' && (f.escalated?.level ?? 0) >= 2).length,
        auditAmountOpenMinor: findings.filter(f => f.source === 'audit' && f.status !== 'closed').reduce((n, f) => n + (f.amountMinor ?? 0), 0) },
      body: { committee: committee ? { number: committee.number, termTo: committee.termTo, members: committee.members.length, ending: daysBetween(day, committee.termTo) <= s.termNoticeDays } : null,
        appointment: appointment ? { number: appointment.number, to: appointment.to } : null,
        administratorRequired: s.administratorOnExpiry && !committee && !appointment && committees.length > 0 },
      resolutions: { voting: resolutions.filter(r => r.status === 'voting').length, awaitingSignature: resolutions.filter(r => r.status === 'passed').length, awaitingSanction: resolutions.filter(r => r.status === 'sanction_required').length },
      inspections: { last, due: !last || daysBetween(last, day) >= s.inspectionIntervalDays, count: inspections.length },
    };
  }

  return {
    ctx, cases, pending: governancePending, rules: governanceRules,

    // ======================== Temple page ========================
    async overview(session: string) {
      const op = await operation(session, 'governance.read');
      const { temple, place } = await myTemple(op);
      const eff = await settingsOf(temple), s = eff.settings, day = istDay(op.at);
      const [cs, orders, dirs, findings, inspections, committees, appointments, resolutions, module, meetings] = await Promise.all([store.find('govCases', { institution: temple.id }, 2000),
        store.find('govCourtOrders', { institution: temple.id }, 2000), store.find('govDirections', { institution: temple.id }, 5000), store.find('govFindings', { institution: temple.id }, 5000),
        store.find('govInspections', { institution: temple.id }, 2000), store.find('govCommittees', { institution: temple.id }, 200), store.find('govAppointments', { institution: temple.id }, 200),
        store.find('govResolutions', { institution: temple.id }, 2000), core.moduleOf(temple.id, 'governance'), store.find('govMeetings', { institution: temple.id }, 1000)]);
      const committee = committees.find(c => c.live) ?? committees.sort((a, b) => b.termTo.localeCompare(a.termTo))[0] ?? null;
      const appointment = appointments.find(a => a.live) ?? null;
      const me = op.actor.personId, a = op.actor.assignment!;
      const docketExtra = (d?: string) => ({ caseId: d ?? 'none' });
      const member = committee?.live ? committee.members.find(m => m.personId === me) : undefined;
      await store.record(event(op, 'allowed', place, temple.id, { cases: cs.length, orders: orders.length, directions: dirs.length, findings: findings.length }));
      return { temple, place, today: day, personId: me, module: module.state, policy: ctx.policyRef(eff), sources: eff.sources, settings: s, pending: governancePending,
        committee, appointment, administratorRequired: s.administratorOnExpiry && !committees.some(c => c.live) && !appointment && committees.length > 0,
        resolutions: resolutions.sort((x, y) => y.seq - x.seq),
        meetings: meetings.sort((x, y) => y.seq - x.seq).map(m => ({ ...m, followUps: m.followUps.map(f => ({ ...f, overdue: f.status === 'open' && f.dueOn < day })) })),
        orders: orders.sort((x, y) => y.seq - x.seq),
        directions: dirs.filter(d => d.status !== 'withdrawn').map(d => ({ ...d, effectiveDue: effectiveDue(d), overdue: directionOverdue(d, day) })).sort((x, y) => effectiveDue(x).localeCompare(effectiveDue(y))),
        cases: cs.sort((x, y) => y.seq - x.seq).map(c => caseView(c, s.templeSeesCaseNotes)),
        inspections: inspections.sort((x, y) => y.seq - x.seq),
        findings: findings.sort((x, y) => y.seq - x.seq).map(f => ({ ...f, overdue: findingOverdue(f, day) })),
        can: { propose: core.can(op, P.propose, place) && (!!committee?.live || !!appointment), comply: core.can(op, P.comply, place),
          vote: !!member && core.can(op, P.vote, place, docketExtra(committee?.docket)),
          sign: (!!member && member.seat !== 'member' && core.can(op, P.sign, place, { ...docketExtra(committee?.docket), ...ctx.readAs(op) })) || (!!appointment && appointment.personId === me),
          auditRecord: !!a.caseId && core.can(op, P.auditRecord, place, docketExtra(a.caseId)), auditClose: !!a.caseId && core.can(op, P.auditClose, place, { ...docketExtra(a.caseId), ...ctx.readAs(op) }) } };
    },

    // ======================== Resolutions (GV-8) ========================
    async proposeResolution(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.resolution.propose');
      const { temple, place } = await myTemple(op);
      await requireTemple(op, P.propose, place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = requestKeyOf(body), kind = typeof body.kind === 'string' && resolutionKinds.has(body.kind) ? body.kind : null;
      const title = text(body.title, 5, 160), resolutionText = text(body.text, 10, 3000);
      const day = istDay(op.at), meetingOn = body.meetingOn === undefined || body.meetingOn === '' ? day : validDay(body.meetingOn) ? body.meetingOn : null;
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_resolution_kind' : !title ? 'title_required' : !resolutionText ? 'resolution_text_required'
        : !meetingOn || meetingOn > addDays(day, 30) || meetingOn < addDays(day, -30) ? 'invalid_meeting_date' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ kind, title, resolutionText, meetingOn });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govResolutions', { institution: temple.id, requestKey });
        if (seen) {
          if (seen.proposedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { resolution: seen, replayed: true };
        }
        await activeIn(tx, temple.id);
        const { committee, appointment } = await liveBody(tx, temple.id);
        if (!committee && !appointment) throw new Refusal('no_governing_body', 409);
        if (await heldByOrder(tx, temple.id, committee?.number)) throw new Refusal('committee_held_by_court_order', 409);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'RES', temple.registryCode);
        const r: GovResolution = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!,
          body: appointment ? { kind: 'administrator', appointmentId: appointment.id, personId: appointment.personId }
            : { kind: 'committee', committeeId: committee!.id, committeeNumber: committee!.number, docket: committee!.docket, members: committee!.members.length },
          kind: kind!, title: title!, text: resolutionText!, meetingOn: meetingOn!, proposedBy: op.actor.personId, proposedRole: role(op), proposedAt: at,
          votingClosesAt: new Date(tx.now().getTime() + (appointment ? 0 : s.votingDays * 86_400_000)).toISOString(), status: appointment ? 'passed' : 'voting', votes: [], version: 1,
          history: [entry(op.actor.personId, at, 'proposed', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('govResolutions', r) === 'duplicate') throw new Refusal('request_key_reused', 409);
        if (appointment) await notify(tx, s, r, 'resolution_sign', [appointment.personId], r.id + ':sign', { subject: r, title: `Proceeding ${r.number} awaits the administrator's signature`, body: r.title });
        else await notify(tx, s, r, 'resolution_vote', committee!.members.map(m => m.personId).filter(p => p !== op.actor.personId), r.id + ':vote', { subject: r, title: `Resolution ${r.number} open for voting`, body: r.title });
        await tx.append(event(op, 'allowed', place, r.id, { ...resolutionFacts(r), body: r.body.kind, ...(r.body.kind === 'committee' ? { committee: r.body.committeeId, members: r.body.members } : { appointment: r.body.appointmentId }) }));
        return { resolution: r, replayed: false };
      });
    },
    async vote(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.resolution.vote');
      const { doc, ref } = await load('govResolutions', body.resolution);
      if (!doc) return refuse(op, 'resolution_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      if (doc.body.kind !== 'committee') return refuse(op, 'no_vote_under_administrator', 409, place, doc.id);
      await requireTemple(op, P.vote, place, doc.id, { caseId: doc.body.docket });
      const s = (await gate(op, templeRec(doc), place)).settings;
      const vote = typeof body.vote === 'string' && ['for', 'against', 'abstain', 'recused'].includes(body.vote) ? body.vote as GovResolution['votes'][number]['vote'] : null;
      const interest = text(body.interest, 0, 300) || undefined;
      const invalid = !vote ? 'invalid_vote' : vote === 'recused' && !interest ? 'interest_required' : s.recusalOnConflict && interest && vote !== 'recused' ? 'must_recuse' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      const committee = await store.get('govCommittees', doc.body.committeeId);
      if (!committee?.members.some(m => m.personId === op.actor.personId)) return refuse(op, 'not_committee_member', 403, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const r = (await tx.get('govResolutions', doc.id))!;
        const mine = r.votes.find(v => v.personId === op.actor.personId);
        if (mine) { if (mine.vote === vote && (mine.interest ?? undefined) === interest) return { resolution: r, replayed: true }; throw new Refusal('vote_already_cast', 409); }
        if (r.status !== 'voting' || tx.now().toISOString() >= r.votingClosesAt) throw new Refusal('voting_closed', 409, { status: r.status });
        const c = await tx.get('govCommittees', committee.id);
        if (!c?.live) throw new Refusal('committee_not_in_force', 409);
        await activeIn(tx, r.institution);
        const at = tx.now().toISOString();
        let next = await bump(tx, 'govResolutions', r, { votes: [...r.votes, { personId: op.actor.personId, vote: vote!, at, ...(interest ? { interest } : {}) }] }, entry(op.actor.personId, at, 'vote', { vote: vote! }));
        if (next.votes.length >= c.members.length) next = await closeVoting(tx, next, s, op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, r.id, { ...resolutionFacts(r), vote: vote!, votes: next.votes.length, members: c.members.length, ...(next.status !== 'voting' ? { closed: next.status } : {}) }));
        return { resolution: next, replayed: false };
      });
    },
    async closeVoting(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.resolution.close');
      const { doc, ref } = await load('govResolutions', body.resolution);
      if (!doc) return refuse(op, 'resolution_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      await requireTemple(op, P.propose, place, doc.id);
      const s = (await gate(op, templeRec(doc), place)).settings;
      return guarded(op, place, doc.id, async tx => {
        const r = (await tx.get('govResolutions', doc.id))!;
        if (r.status !== 'voting') throw new Refusal('voting_closed', 409, { status: r.status });
        if (r.body.kind === 'committee' && r.votes.length < r.body.members && tx.now().toISOString() < r.votingClosesAt) throw new Refusal('voting_open', 409, { closesAt: r.votingClosesAt });
        await activeIn(tx, r.institution);
        const next = await closeVoting(tx, r, s, op.actor.personId, tx.now().toISOString());
        await tx.append(event(op, 'allowed', place, r.id, { ...resolutionFacts(r), outcome: next.status, for: next.tally!.for, against: next.tally!.against, quorate: next.tally!.quorate }));
        return { resolution: next };
      });
    },
    async sign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.resolution.sign');
      const { doc, ref } = await load('govResolutions', body.resolution);
      if (!doc) return refuse(op, 'resolution_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      let docket: string;
      if (doc.body.kind === 'committee') {
        docket = doc.body.docket;
        const committee = await store.get('govCommittees', doc.body.committeeId);
        const seat = committee?.members.find(m => m.personId === op.actor.personId)?.seat;
        if (!seat || seat === 'member') { await requireTemple(op, P.sign, place, doc.id, { caseId: docket, ...ctx.readAs(op) }); return refuse(op, 'not_committee_member', 403, place, doc.id); }
      } else {
        const appointment = await store.get('govAppointments', doc.body.appointmentId);
        docket = appointment?.docket ?? 'none';
        if (doc.body.personId !== op.actor.personId) { await requireTemple(op, P.sign, place, doc.id, { caseId: docket, ...ctx.readAs(op) }); return refuse(op, 'not_appointed_administrator', 403, place, doc.id); }
      }
      const authority = await requireTemple(op, P.sign, place, doc.id, { caseId: docket, initiatorPersonId: doc.proposedBy, amountMinor: 0 });
      const s = (await gate(op, templeRec(doc), place)).settings;
      return guarded(op, place, doc.id, async tx => {
        const r = (await tx.get('govResolutions', doc.id))!;
        if (r.signature?.by === op.actor.personId) return { resolution: r, replayed: true };
        if (r.status !== 'passed') throw new Refusal('resolution_not_passed', 409, { status: r.status });
        if (r.body.kind === 'committee' && await heldByOrder(tx, r.institution, r.body.committeeNumber)) throw new Refusal('committee_held_by_court_order', 409);
        if (await restrainedSignatory(tx, r.institution, op.actor.personId)) throw new Refusal('signatory_restrained_by_court_order', 409);
        const { committee, appointment } = await liveBody(tx, r.institution);
        if (r.body.kind === 'committee' ? committee?.id !== r.body.committeeId : appointment?.id !== r.body.appointmentId) throw new Refusal('governing_body_changed', 409);
        await activeIn(tx, r.institution);
        const at = tx.now().toISOString();
        const sanction = s.sanctionKinds.includes(r.kind);
        const next = await bump(tx, 'govResolutions', r, { status: sanction ? 'sanction_required' : 'effective', signature: { by: op.actor.personId, role: role(op), at, authorityReference: authority.authorityReference ?? '' },
          ...(sanction ? { sanction: {} } : {}) }, entry(op.actor.personId, at, sanction ? 'signed_sanction_required' : 'signed'));
        await tx.append(event(op, 'allowed', place, r.id, { ...resolutionFacts(r), proposedBy: r.proposedBy, authorityReference: redactText(authority.authorityReference ?? ''), outcome: next.status }));
        return { resolution: next, replayed: false };
      });
    },

    // ======================== Committee meetings (agenda, attendance, quorum, minutes, follow-ups; GV-8) ========================
    async scheduleMeeting(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.schedule');
      const { temple, place } = await myTemple(op);
      await requireTemple(op, P.propose, place, temple.id);
      const s = (await gate(op, temple, place)).settings;
      const day = istDay(op.at), requestKey = requestKeyOf(body), venue = text(body.venue, 2, 120);
      const date = validDay(body.date) ? body.date as string : null;
      const agenda = linesOf(body.agenda).map(l => { const [title, ref] = String(l.line ?? '').split('|').map((x: string) => x.trim()); return { title: title ?? '', ...(ref ? { resolutionNumber: ref } : {}) }; });
      const invalid = !requestKey ? 'request_key_required' : !date || date < day || date > addDays(day, 90) ? 'invalid_meeting_date' : !venue ? 'venue_required'
        : !agenda.length || agenda.length > 20 || agenda.some(a => a.title.length < 3 || a.title.length > 160) ? 'invalid_agenda' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ date, venue, agenda });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govMeetings', { institution: temple.id, requestKey });
        if (seen) { if (seen.scheduledBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409); return { meeting: seen, replayed: true }; }
        await activeIn(tx, temple.id);
        const { committee } = await liveBody(tx, temple.id);
        if (!committee) throw new Refusal('no_committee_in_force', 409);
        if (await heldByOrder(tx, temple.id, committee.number)) throw new Refusal('committee_held_by_court_order', 409);
        for (const a of agenda) if (a.resolutionNumber && !(await tx.find('govResolutions', { institution: temple.id, number: a.resolutionNumber }))[0]) throw new Refusal('agenda_resolution_not_found', 409);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'MTG', temple.registryCode);
        const m: GovMeeting = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, committeeId: committee.id,
          committeeNumber: committee.number, docket: committee.docket, date: date!, venue: venue!, agenda, status: 'scheduled', scheduledBy: op.actor.personId, scheduledAt: at, attendance: [], minutes: [],
          followUps: [], version: 1, history: [entry(op.actor.personId, at, 'scheduled', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('govMeetings', m) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await notify(tx, s, m, 'meeting_scheduled', committee.members.map(x => x.personId), m.id + ':sched', { subject: m, title: `Committee meeting ${m.number} on ${m.date}`, body: `${agenda.length} agenda item(s)` });
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, committee: committee.id, date: m.date, agendaItems: agenda.length }));
        return { meeting: m, replayed: false };
      });
    },
    // Attendance and minutes together: who was present decides quorum; a meeting without quorum is recorded as adjourned and carries no decisions.
    async holdMeeting(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.hold');
      const { doc, ref } = await load('govMeetings', body.meeting);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      await requireTemple(op, P.propose, place, doc.id);
      const s = (await gate(op, templeRec(doc), place)).settings;
      const present = typeof body.present === 'string' ? body.present.split(',').map(x => x.trim()).filter(Boolean) : Array.isArray(body.present) ? (body.present as unknown[]).map(String) : null;
      const minutes = text(body.minutes, 10, 5000);
      const day = istDay(op.at);
      const invalid = !present ? 'attendance_required' : new Set(present).size !== present.length ? 'duplicate_attendance' : doc.date > day ? 'meeting_not_yet_held' : null;
      if (invalid) return refuse(op, invalid, doc.date > day ? 409 : 400, place, doc.id, { field: invalid });
      return guarded(op, place, doc.id, async tx => {
        const m = (await tx.get('govMeetings', doc.id))!;
        if (m.status !== 'scheduled') throw new Refusal('meeting_already_recorded', 409, { status: m.status });
        await activeIn(tx, m.institution);
        const committee = (await tx.get('govCommittees', m.committeeId))!;
        if (!committee.live) throw new Refusal('committee_not_in_force', 409);
        if (await heldByOrder(tx, m.institution, committee.number)) throw new Refusal('committee_held_by_court_order', 409);
        if (present!.some(p => !committee.members.some(x => x.personId === p))) throw new Refusal('not_committee_member', 409);
        const required = Math.max(1, Math.ceil(committee.members.length * s.quorumPercent / 100)), count = present!.length, quorate = count >= required;
        if (quorate && !minutes) throw new Refusal('minutes_required', 400, { field: 'minutes' });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govMeetings', m, { status: quorate ? 'held' : 'no_quorum', attendance: committee.members.map(x => ({ personId: x.personId, present: present!.includes(x.personId) })),
          quorum: { present: count, members: committee.members.length, required, quorate }, heldBy: op.actor.personId, heldAt: at,
          ...(quorate ? { minutes: [{ version: 1, text: minutes!, by: op.actor.personId, at }] } : {}) }, entry(op.actor.personId, at, quorate ? 'held' : 'no_quorum', { present: count, required }));
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, present: count, required, quorate }));
        return { meeting: next };
      });
    },
    async reviseMinutes(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.minutes');
      const { doc, ref } = await load('govMeetings', body.meeting);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      await requireTemple(op, P.propose, place, doc.id);
      await gate(op, templeRec(doc), place);
      const minutes = text(body.minutes, 10, 5000);
      if (!minutes) return refuse(op, 'minutes_required', 400, place, doc.id, { field: 'minutes' });
      return guarded(op, place, doc.id, async tx => {
        const m = (await tx.get('govMeetings', doc.id))!;
        if (m.status !== 'held') throw new Refusal('meeting_not_held', 409, { status: m.status });
        if (m.minutesSigned) throw new Refusal('minutes_signed', 409);
        const last = m.minutes[m.minutes.length - 1];
        if (last?.text === minutes) return { meeting: m, replayed: true };
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govMeetings', m, { minutes: [...m.minutes, { version: m.minutes.length + 1, text: minutes, by: op.actor.personId, at }] }, entry(op.actor.personId, at, 'minutes_revised', { version: m.minutes.length + 1 }));
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, version: next.minutes.length }));
        return { meeting: next, replayed: false };
      });
    },
    async signMinutes(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.sign');
      const { doc, ref } = await load('govMeetings', body.meeting);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      const committee = await store.get('govCommittees', doc.committeeId);
      const seat = committee?.members.find(m => m.personId === op.actor.personId)?.seat;
      if (!seat || seat === 'member') { await requireTemple(op, P.sign, place, doc.id, { caseId: doc.docket, ...ctx.readAs(op) }); return refuse(op, 'not_committee_member', 403, place, doc.id); }
      const authority = await requireTemple(op, P.sign, place, doc.id, { caseId: doc.docket, initiatorPersonId: doc.heldBy, amountMinor: 0 });
      await gate(op, templeRec(doc), place);
      return guarded(op, place, doc.id, async tx => {
        const m = (await tx.get('govMeetings', doc.id))!;
        if (m.minutesSigned?.by === op.actor.personId) return { meeting: m, replayed: true };
        if (m.status !== 'held' || !m.minutes.length) throw new Refusal('meeting_not_held', 409, { status: m.status });
        if (m.minutesSigned) throw new Refusal('minutes_signed', 409);
        if (await heldByOrder(tx, m.institution, m.committeeNumber)) throw new Refusal('committee_held_by_court_order', 409);
        if (await restrainedSignatory(tx, m.institution, op.actor.personId)) throw new Refusal('signatory_restrained_by_court_order', 409);
        const at = tx.now().toISOString(), version = m.minutes.length;
        const next = await bump(tx, 'govMeetings', m, { minutesSigned: { version, by: op.actor.personId, role: role(op), at, authorityReference: authority.authorityReference ?? '' } }, entry(op.actor.personId, at, 'minutes_signed', { version }));
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, version, authorityReference: redactText(authority.authorityReference ?? '') }));
        return { meeting: next, replayed: false };
      });
    },
    async addFollowUp(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.followup');
      const { doc, ref } = await load('govMeetings', body.meeting);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      await requireTemple(op, P.propose, place, doc.id);
      await gate(op, templeRec(doc), place);
      const note = text(body.text, 5, 300), owner = typeof body.owner === 'string' ? body.owner.trim() : '', due = validDay(body.dueOn) ? body.dueOn as string : null, day = istDay(op.at);
      const invalid = !note ? 'followup_text_required' : !owner ? 'owner_required' : !due || due < day || due > addDays(day, 365) ? 'invalid_due_date' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      return guarded(op, place, doc.id, async tx => {
        const m = (await tx.get('govMeetings', doc.id))!;
        if (m.status !== 'held') throw new Refusal('meeting_not_held', 409, { status: m.status });
        const committee = (await tx.get('govCommittees', m.committeeId))!;
        if (!committee.members.some(x => x.personId === owner) && owner !== op.actor.personId) throw new Refusal('owner_not_in_committee', 409);
        if (m.followUps.some(f => f.text === note && f.ownerId === owner && f.dueOn === due)) return { meeting: m, replayed: true };
        if (m.followUps.length >= 30) throw new Refusal('too_many_followups', 409);
        const at = tx.now().toISOString(), id = randomUUID();
        const next = await bump(tx, 'govMeetings', m, { followUps: [...m.followUps, { id, text: note!, ownerId: owner, dueOn: due!, status: 'open' }] }, entry(op.actor.personId, at, 'followup_added', { followUp: id, dueOn: due! }));
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, followUp: id, dueOn: due!, followUps: next.followUps.length }));
        return { meeting: next, replayed: false };
      });
    },
    async completeFollowUp(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.meeting.followup.done');
      const { doc, ref } = await load('govMeetings', body.meeting);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      const fu = doc.followUps.find(f => f.id === body.followUp);
      if (!fu) return refuse(op, 'followup_not_found', 404, place, doc.id);
      // The owner (a committee member) or the executive officer closes it.
      if (fu.ownerId === op.actor.personId) await requireTemple(op, P.vote, place, doc.id, { caseId: doc.docket }); else await requireTemple(op, P.propose, place, doc.id);
      await gate(op, templeRec(doc), place);
      const note = text(body.note, 3, 300);
      if (!note) return refuse(op, 'note_required', 400, place, doc.id, { field: 'note' });
      return guarded(op, place, doc.id, async tx => {
        const m = (await tx.get('govMeetings', doc.id))!;
        const f = m.followUps.find(x => x.id === fu.id)!;
        if (f.status === 'done') return { meeting: m, replayed: true };
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govMeetings', m, { followUps: m.followUps.map(x => x.id === f.id ? { ...x, status: 'done' as const, doneAt: at, doneNote: note!, doneBy: op.actor.personId } : x) }, entry(op.actor.personId, at, 'followup_done', { followUp: f.id }));
        await tx.append(event(op, 'allowed', place, m.id, { meeting: m.id, meetingNumber: m.number, followUp: f.id, late: f.dueOn < istDay(tx.now()) }));
        return { meeting: next, replayed: false };
      });
    },
    async meeting(session: string, id: string) {
      const op = await operation(session, 'governance.meeting.read');
      const { doc, ref } = await load('govMeetings', id);
      if (!doc) return refuse(op, 'meeting_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      if (viewer.kind !== 'temple') return refuse(op, 'forbidden', 403, templePlace(doc), doc.id);
      const place = templePlace(doc), me = op.actor.personId, day = istDay(op.at);
      const committee = await store.get('govCommittees', doc.committeeId);
      const seat = committee?.members.find(m => m.personId === me)?.seat;
      const can = { hold: doc.status === 'scheduled' && doc.date <= day && core.can(op, P.propose, place), revise: doc.status === 'held' && !doc.minutesSigned && core.can(op, P.propose, place),
        sign: doc.status === 'held' && !doc.minutesSigned && !!seat && seat !== 'member' && doc.heldBy !== me, followUp: doc.status === 'held' && core.can(op, P.propose, place) };
      await store.record(event(op, 'allowed', place, doc.id, { meeting: doc.id, meetingNumber: doc.number }));
      return { meeting: { ...doc, followUps: doc.followUps.map(f => ({ ...f, overdue: f.status === 'open' && f.dueOn < day })) }, committee: committee ? { number: committee.number, members: committee.members } : null, personId: me, can, today: day };
    },

    // ======================== Inspections (GV-9) and audit findings (GV-10) ========================
    async recordInspection(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.inspection.record');
      const temple = await temple404(op, body.temple);
      await requireMinistry(op, P.inspect, temple, temple.id);
      const place = templePlace(temple), s = (await gate(op, temple, place)).settings, day = istDay(op.at);
      const requestKey = requestKeyOf(body), visitedOn = validDay(body.visitedOn) ? body.visitedOn : body.visitedOn === undefined || body.visitedOn === '' ? day : null;
      const scope = text(body.scope, 5, 300), summary = text(body.summary, 10, 2000);
      const findings: { category: string; severity: GovFinding['severity']; text: string }[] = [];
      for (const r of linesOf(body.findings)) {
        const [category, severity, t] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.category, r.severity, r.text];
        const ft = text(t, 5, 500);
        if (typeof category !== 'string' || !categories.has(category) || !(severity === 'serious' || severity === 'moderate' || severity === 'minor') || !ft) return refuse(op, 'invalid_finding', 400, place, temple.id);
        findings.push({ category, severity, text: ft });
      }
      const invalid = !requestKey ? 'request_key_required' : !visitedOn || visitedOn > day || visitedOn < addDays(day, -60) ? 'invalid_visit_date' : !scope ? 'scope_required' : !summary ? 'summary_required' : findings.length > 30 ? 'too_many_findings' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const print = fingerprint({ temple: temple.id, visitedOn, scope, summary, findings });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govInspections', { institution: temple.id, requestKey });
        if (seen) {
          if (seen.inspector !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { inspection: seen, findings: await tx.find('govFindings', { sourceId: seen.id }), replayed: true };
        }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'INS', temple.registryCode);
        const created: GovFinding[] = [];
        for (const f of findings) {
          const n = await numberFor(tx, temple.id, 'OBJ', temple.registryCode);
          const doc: GovFinding = { id: randomUUID(), number: n.number, seq: n.seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, source: 'inspection', sourceNumber: number,
            category: f.category, severity: f.severity, text: f.text, raisedBy: op.actor.personId, raisedRole: role(op), raisedAt: at, dueOn: addDays(day, s.findingResponseDays), status: 'open',
            responses: [], returns: [], version: 1, history: [entry(op.actor.personId, at, 'raised')], ...synthetic(op) };
          created.push(doc);
        }
        const inspection: GovInspection = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, requestKey: requestKey!, inspector: op.actor.personId,
          visitedOn: visitedOn!, scope: scope!, summary: summary!, findingIds: created.map(f => f.id), recordedAt: at, version: 1, history: [entry(op.actor.personId, at, 'recorded', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('govInspections', inspection) === 'duplicate') throw new Refusal('request_key_reused', 409);
        for (const f of created) { f.sourceId = inspection.id; if (await tx.insert('govFindings', f) === 'duplicate') throw new Refusal('finding_number_clash', 409); }
        await tx.append(event(op, 'allowed', place, inspection.id, { inspection: inspection.id, inspectionNumber: number, visitedOn: visitedOn!, findings: created.length }));
        for (const f of created) await tx.append(event(op, 'allowed', place, f.id, { ...findingFacts(f), sourceRecord: inspection.id, dueOn: f.dueOn }, 'governance.finding.raise'));
        if (created.length) await notify(tx, s, inspection, 'finding_due', await officersOfTemple(temple, tx.now()), inspection.id + ':findings', { subject: inspection,
          title: `Inspection ${number}: ${created.length} finding(s) to answer`, body: `Answer by ${addDays(day, s.findingResponseDays)}.` });
        return { inspection, findings: created, replayed: false };
      });
    },
    async recommend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.inspection.recommend');
      const { doc, ref } = await load('govInspections', body.inspection);
      if (!doc) return refuse(op, 'inspection_not_found', 404, undefined, ref);
      await requireMinistry(op, P.recommend, templeRec(doc), doc.id);
      const place = templePlace(doc);
      await gate(op, templeRec(doc), place);
      const recommendation = typeof body.recommendation === 'string' && ['open-case', 'direct-temple', 'no-action'].includes(body.recommendation) ? body.recommendation : null;
      const caseKind = recommendation === 'open-case' ? (typeof body.caseKind === 'string' && caseKindLabels.some(([k]) => k === body.caseKind) ? body.caseKind : null) : undefined;
      const note = text(body.note, 5, 500);
      if (!recommendation || caseKind === null || !note) return refuse(op, !recommendation ? 'invalid_recommendation' : caseKind === null ? 'case_kind_required' : 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const i = (await tx.get('govInspections', doc.id))!;
        if (i.recommendation) { if (i.recommendation.by === op.actor.personId && i.recommendation.recommendation === recommendation && i.recommendation.note === note) return { inspection: i, replayed: true }; throw new Refusal('already_recommended', 409); }
        await activeIn(tx, i.institution);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govInspections', i, { recommendation: { by: op.actor.personId, at, recommendation: recommendation!, ...(caseKind ? { caseKind } : {}), note: note! } }, entry(op.actor.personId, at, 'recommended', { recommendation: recommendation! }));
        await tx.append(event(op, 'allowed', place, i.id, { inspection: i.id, inspectionNumber: i.number, recommendation: recommendation!, ...(caseKind ? { caseKind } : {}) }));
        return { inspection: next, replayed: false };
      });
    },
    async recordAuditFinding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.audit.record');
      const a = op.actor.assignment;
      const temple = a && assignmentWorkspace(a.role) === 'temple' ? await ctx.templeOf(a.institution) : null;
      if (!temple || !a) return refuse(op, a ? 'permission_denied' : 'assignment_required', 403);
      const place = templePlace(temple), docket = a.caseId && docketPattern.test(a.caseId) ? a.caseId : 'none';
      await requireTemple(op, P.auditRecord, place, temple.id, { caseId: docket });
      const s = (await gate(op, temple, place)).settings, day = istDay(op.at);
      const requestKey = requestKeyOf(body), category = typeof body.category === 'string' && categories.has(body.category) ? body.category : null;
      const severity = body.severity === 'serious' || body.severity === 'moderate' || body.severity === 'minor' ? body.severity : null;
      const t = text(body.text, 10, 1000), amountMinor = body.amount === undefined || body.amount === '' ? 0 : toPaise(body.amount);
      const days = body.responseDays === undefined || body.responseDays === '' ? s.auditResponseDays : intOf(body.responseDays, 3);
      const invalid = !requestKey ? 'request_key_required' : !category ? 'invalid_category' : !severity ? 'invalid_severity' : !t ? 'finding_text_required'
        : amountMinor === null || amountMinor < 0 || amountMinor > 100_000_000_000 ? 'invalid_amount' : !days || days < 1 || days > s.auditResponseDays ? 'invalid_response_days' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const linkKind = body.linkKind === 'sanitation-action' || body.linkKind === 'maintenance-work-order' ? body.linkKind : null, linkNumber = typeof body.linkNumber === 'string' ? body.linkNumber.trim() : '';
      if ((body.linkKind || linkNumber) && (!linkKind || !linkNumber)) return refuse(op, 'invalid_link', 400, place, temple.id, { field: 'invalid_link' });
      const print = fingerprint({ category, severity, t, amountMinor, days, linkKind, linkNumber });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govFindings', { institution: temple.id, requestKey });
        if (seen) {
          if (seen.raisedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { finding: seen, replayed: true };
        }
        await activeIn(tx, temple.id);
        let linked: GovFinding['linked'];
        if (linkKind) {
          const rec = linkKind === 'sanitation-action' ? (await tx.find('sanitationActions', { institution: temple.id, number: linkNumber }))[0] : (await tx.find('workOrders', { institution: temple.id, number: linkNumber }))[0];
          if (!rec) throw new Refusal('linked_record_not_found', 409);
          linked = { kind: linkKind, id: rec.id, number: rec.number };
        }
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'AUD', temple.registryCode);
        const f: GovFinding = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, source: 'audit', docket, requestKey: requestKey!,
          category: category!, severity: severity!, text: t!, ...(amountMinor ? { amountMinor } : {}), raisedBy: op.actor.personId, raisedRole: role(op), raisedAt: at, dueOn: addDays(day, days!), status: 'open',
          responses: [], returns: [], ...(linked ? { linked } : {}), version: 1, history: [entry(op.actor.personId, at, 'raised', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('govFindings', f) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, f.id, { ...findingFacts(f), docket, amountMinor: amountMinor!, dueOn: f.dueOn }, 'governance.finding.raise'));
        await notify(tx, s, f, 'finding_due', await officersOfTemple(temple, tx.now()), f.id + ':raised', { subject: f, title: `Audit objection ${number} to answer`, body: `Answer by ${f.dueOn}.` });
        return { finding: f, replayed: false };
      });
    },
    async respond(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.finding.respond');
      const { doc, ref } = await load('govFindings', body.finding);
      if (!doc) return refuse(op, 'finding_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      await requireTemple(op, P.comply, place, doc.id);
      await gate(op, templeRec(doc), place);
      const answer = text(body.text, 10, 2000);
      if (!answer) return refuse(op, 'answer_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('govFindings', doc.id))!;
        const last = f.responses.at(-1);
        if (f.status === 'answered' && last?.by === op.actor.personId && last.text === answer) return { finding: f, replayed: true };
        if (f.status !== 'open') throw new Refusal('finding_not_open', 409, { status: f.status });
        await activeIn(tx, f.institution);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govFindings', f, { status: 'answered', responses: [...f.responses, { by: op.actor.personId, role: role(op), at, text: answer! }] }, entry(op.actor.personId, at, 'answered'));
        await tx.append(event(op, 'allowed', place, f.id, { ...findingFacts(f), late: istDay(tx.now()) > f.dueOn }));
        return { finding: next, replayed: false };
      });
    },
    async closeFinding(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.finding.close');
      const { doc, ref } = await load('govFindings', body.finding);
      if (!doc) return refuse(op, 'finding_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      const responder = doc.responses.at(-1)?.by ?? 'none';
      let authority: { authorityReference?: string } = {};
      if (doc.source === 'inspection') await requireMinistry(op, P.inspect, templeRec(doc), doc.id);
      else {
        const s0 = (await settingsOf(templeRec(doc))).settings;
        if ((s0.auditCloserDiffersFromRecorder && doc.raisedBy === op.actor.personId) || responder === op.actor.personId) {
          await requireTemple(op, P.auditClose, place, doc.id, { caseId: doc.docket ?? 'none', ...ctx.readAs(op) });
          return refuse(op, 'closer_not_independent', 403, place, doc.id);
        }
        authority = await requireTemple(op, P.auditClose, place, doc.id, { caseId: doc.docket ?? 'none', initiatorPersonId: responder, amountMinor: 0 });
      }
      await gate(op, templeRec(doc), place);
      const outcome = body.outcome === 'close' || body.outcome === 'return' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('govFindings', doc.id))!;
        if (f.status === 'closed' && f.closure?.by === op.actor.personId && outcome === 'close') return { finding: f, replayed: true };
        if (f.status !== 'answered') throw new Refusal('finding_not_answered', 409, { status: f.status });
        if (outcome === 'close' && f.linked) {
          const rec = f.linked.kind === 'sanitation-action' ? await tx.get('sanitationActions', f.linked.id) : await tx.get('workOrders', f.linked.id);
          const resolved = rec && (f.linked.kind === 'sanitation-action' ? (rec as { status: string }).status === 'verified' : (rec as { status: string }).status === 'closed');
          if (!resolved) throw new Refusal('linked_record_unresolved', 409, { linked: f.linked.number });
        }
        await activeIn(tx, f.institution);
        const at = tx.now().toISOString();
        const next = outcome === 'close'
          ? await bump(tx, 'govFindings', f, { status: 'closed', closure: { by: op.actor.personId, role: role(op), at, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } }, entry(op.actor.personId, at, 'closed'))
          : await bump(tx, 'govFindings', f, { status: 'open', returns: [...f.returns, { by: op.actor.personId, role: role(op), at, note: note! }] }, entry(op.actor.personId, at, 'returned'));
        await tx.append(event(op, 'allowed', place, f.id, { ...findingFacts(f), outcome: outcome!, answeredBy: responder, raisedBy: f.raisedBy, ...(authority.authorityReference ? { authorityReference: redactText(authority.authorityReference) } : {}) }));
        return { finding: next, replayed: false };
      });
    },

    // ======================== Detail views (temple or Ministry, scoped) ========================
    async caseDetail(session: string, id: string) {
      const op = await operation(session, 'governance.case.read');
      const { doc, ref } = await load('govCases', id);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const s = (await settingsOf(templeRec(doc))).settings;
      const notes = viewer.kind === 'ministry' ? viewer.officer : s.templeSeesCaseNotes;
      const [directions, orders] = await Promise.all([store.find('govDirections', { sourceId: doc.id }, 200), Promise.all(doc.courtOrderIds.map(x => store.get('govCourtOrders', x)))]);
      const day = istDay(op.at);
      const m = (p: string, initiator?: string) => !!ctx.officerDecision(op, p, doc, initiator);
      const can = viewer.kind === 'ministry' ? { route: m(P.route) && (doc.status === 'draft' || doc.status === 'routed'), review: m(P.review) && doc.status === 'routed' && doc.route?.reviewer === op.actor.personId,
        advise: m(P.vote) && doc.status === 'advice' && !doc.advice?.votes.some(v => v.personId === op.actor.personId) && doc.draftedBy !== op.actor.personId && doc.review?.by !== op.actor.personId,
        decide: m(P.decide, doc.draftedBy) && doc.status === 'reviewed' && !(s.deciderDiffersFromReviewer && doc.review?.by === op.actor.personId),
        withdraw: m(P.route) && doc.status !== 'decided' && doc.status !== 'withdrawn' } : { route: false, review: false, advise: false, decide: false, withdraw: false };
      const reviewers = can.route ? (await officersOf(doc, doc.docket, P.review, op.at)).filter(o => !s.reviewerDiffersFromDrafter || o.personId !== doc.draftedBy) : [];
      const t = await ctx.templeOf(doc.institution);
      const candidates = can.decide && doc.kind === 'committee-constitution' && t ? { voters: await templeHolders(t, P.vote, op.at, doc.docket), signers: await templeHolders(t, P.sign, op.at, doc.docket) }
        : can.decide && doc.kind === 'administrator-appointment' && t ? { administrators: (await templeHolders(t, P.sign, op.at, doc.docket)).filter(x => x.role === 'appointed-administrator') } : {};
      await store.record(event(op, 'allowed', templePlace(doc), doc.id, { case: doc.id, caseNumber: doc.number, viewer: viewer.kind, notes }));
      return { case: caseView(doc, notes), viewer: viewer.kind, notes, today: day, personId: op.actor.personId, settings: s, can, reviewers, candidates,
        directions: directions.map(d => ({ ...d, effectiveDue: effectiveDue(d), overdue: directionOverdue(d, day) })), courtOrders: orders.filter(o => !!o).map(o => ({ id: o!.id, number: o!.number, court: o!.court, courtCaseNumber: o!.courtCaseNumber, status: o!.status })),
        events: notes ? await lineageEvents(doc.institution, new Set([doc.id, ...directions.map(d => d.id)])) : null };
    },
    async courtOrder(session: string, id: string) {
      const op = await operation(session, 'governance.court-order.read');
      const { doc, ref } = await load('govCourtOrders', id);
      if (!doc) return refuse(op, 'court_order_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const day = istDay(op.at);
      const [directions, linkedCases] = await Promise.all([store.find('govDirections', { sourceId: doc.id }, 500), Promise.all(doc.caseIds.map(x => store.get('govCases', x)))]);
      const officer = viewer.kind === 'ministry' && viewer.officer;
      await store.record(event(op, 'allowed', templePlace(doc), doc.id, { courtOrder: doc.id, courtOrderNumber: doc.number, viewer: viewer.kind }));
      // Traceability: the order, its later orders, directions, reports and verifications, linked cases and their decisions, from the evidence chain.
      const ids = new Set([doc.id, ...directions.map(d => d.id), ...doc.caseIds]);
      return { order: doc, viewer: viewer.kind, today: day, personId: op.actor.personId,
        directions: directions.map(d => ({ ...d, effectiveDue: effectiveDue(d), overdue: directionOverdue(d, day) })).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })),
        cases: linkedCases.filter(c => !!c).map(c => ({ id: c!.id, number: c!.number, kind: c!.kind, status: c!.status, orderNumber: c!.decision?.orderNumber ?? null, outcome: c!.decision?.outcome ?? null })),
        can: { change: officer && !!ctx.officerDecision(op, P.draft, doc) && !['vacated', 'disposed'].includes(doc.status), link: officer && !!ctx.officerDecision(op, P.draft, doc) },
        events: await lineageEvents(doc.institution, ids) };
    },
    async direction(session: string, id: string) {
      const op = await operation(session, 'governance.direction.read');
      const { doc, ref } = await load('govDirections', id);
      if (!doc) return refuse(op, 'direction_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const day = istDay(op.at);
      const place = templePlace(doc);
      const can = viewer.kind === 'temple'
        ? { report: doc.owner === 'temple' && doc.status === 'open' && core.can(op, P.comply, place), verify: false }
        : { report: doc.owner === 'ministry' && doc.status === 'open' && !!ctx.officerDecision(op, P.route, doc), verify: doc.status === 'reported' && !!ctx.officerDecision(op, P.review, doc) && doc.reports.at(-1)?.by !== op.actor.personId };
      await store.record(event(op, 'allowed', place, doc.id, { direction: doc.id, directionNumber: doc.number, viewer: viewer.kind }));
      return { direction: { ...doc, effectiveDue: effectiveDue(doc), overdue: directionOverdue(doc, day) }, viewer: viewer.kind, today: day, can, events: await lineageEvents(doc.institution, new Set([doc.id])) };
    },
    async resolution(session: string, id: string) {
      const op = await operation(session, 'governance.resolution.read');
      const { doc, ref } = await load('govResolutions', id);
      if (!doc) return refuse(op, 'resolution_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const s = (await settingsOf(templeRec(doc))).settings, place = templePlace(doc), me = op.actor.personId;
      const committee = doc.body.kind === 'committee' ? await store.get('govCommittees', doc.body.committeeId) : null;
      const seat = committee?.members.find(m => m.personId === me)?.seat;
      const can = viewer.kind === 'temple' ? {
        vote: doc.status === 'voting' && !!seat && !doc.votes.some(v => v.personId === me) && core.can(op, P.vote, place, { caseId: committee!.docket }),
        close: doc.status === 'voting' && core.can(op, P.propose, place),
        sign: doc.status === 'passed' && doc.proposedBy !== me && (doc.body.kind === 'committee' ? !!seat && seat !== 'member' : doc.body.personId === me),
      } : { vote: false, close: false, sign: false };
      const names = viewer.kind === 'temple' || s.ministryShowsMemberNames;
      await store.record(event(op, 'allowed', place, doc.id, { resolution: doc.id, resolutionNumber: doc.number, viewer: viewer.kind }));
      return { resolution: names ? doc : { ...doc, votes: doc.votes.map(v => ({ ...v, personId: '•••', interest: v.interest ? '•••' : undefined })), proposedBy: '•••' },
        committee: committee ? { number: committee.number, members: names ? committee.members : committee.members.map(m => ({ ...m, personId: '•••' })), termTo: committee.termTo, live: !!committee.live } : null,
        tally: committee ? tally(doc, committee.members.length, s) : null, viewer: viewer.kind, personId: me, can, settings: s,
        events: await lineageEvents(doc.institution, new Set([doc.id])) };
    },
    async finding(session: string, id: string) {
      const op = await operation(session, 'governance.finding.read');
      const { doc, ref } = await load('govFindings', id);
      if (!doc) return refuse(op, 'finding_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const place = templePlace(doc), me = op.actor.personId, s = (await settingsOf(templeRec(doc))).settings;
      const responder = doc.responses.at(-1)?.by;
      const can = viewer.kind === 'temple' ? {
        respond: doc.status === 'open' && core.can(op, P.comply, place),
        close: doc.source === 'audit' && doc.status === 'answered' && responder !== me && !(s.auditCloserDiffersFromRecorder && doc.raisedBy === me) && core.can(op, P.auditClose, place, { caseId: doc.docket ?? 'none', initiatorPersonId: responder ?? 'none', amountMinor: 0 }),
      } : { respond: false, close: doc.source === 'inspection' && doc.status === 'answered' && !!core.decide(op, P.inspect, ministryPlace(templeRec(doc))) };
      await store.record(event(op, 'allowed', place, doc.id, { finding: doc.id, findingNumber: doc.number, viewer: viewer.kind }));
      return { finding: { ...doc, overdue: findingOverdue(doc, istDay(op.at)) }, viewer: viewer.kind, can, personId: me, events: await lineageEvents(doc.institution, new Set([doc.id])) };
    },
    async inspection(session: string, id: string) {
      const op = await operation(session, 'governance.inspection.read');
      const { doc, ref } = await load('govInspections', id);
      if (!doc) return refuse(op, 'inspection_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const findings = await store.find('govFindings', { sourceId: doc.id }, 200);
      await store.record(event(op, 'allowed', templePlace(doc), doc.id, { inspection: doc.id, inspectionNumber: doc.number, viewer: viewer.kind }));
      return { inspection: doc, findings: findings.map(f => ({ ...f, overdue: findingOverdue(f, istDay(op.at)) })).sort((a, b) => a.seq - b.seq), viewer: viewer.kind,
        can: { recommend: viewer.kind === 'ministry' && !doc.recommendation && !!core.decide(op, P.recommend, ministryPlace(templeRec(doc))) },
        events: await lineageEvents(doc.institution, new Set([doc.id, ...findings.map(f => f.id)])) };
    },
    async committee(session: string, id: string) {
      const op = await operation(session, 'governance.committee.read');
      const { doc, ref } = await load('govCommittees', id);
      if (!doc) return refuse(op, 'committee_not_found', 404, undefined, ref);
      const viewer = await viewerOf(op, doc, doc.id);
      const s = (await settingsOf(templeRec(doc))).settings;
      const names = viewer.kind === 'temple' || s.ministryShowsMemberNames;
      const resolutions = await store.find('govResolutions', { institution: doc.institution }, 2000);
      await store.record(event(op, 'allowed', templePlace(doc), doc.id, { committee: doc.id, committeeNumber: doc.number, viewer: viewer.kind }));
      return { committee: names ? doc : { ...doc, members: doc.members.map(m => ({ ...m, personId: '•••' })) }, viewer: viewer.kind, today: istDay(op.at),
        resolutions: resolutions.filter(r => r.body.kind === 'committee' && r.body.committeeId === doc.id).sort((a, b) => b.seq - a.seq),
        events: await lineageEvents(doc.institution, new Set([doc.id])) };
    },

    // ======================== Ministry ========================
    async ministryView(session: string) {
      const op = await operation(session, 'governance.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const day = istDay(op.at);
      const rows = await Promise.all(temples.map(async t => {
        const eff = await settingsOf(t);
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, module: (await core.moduleOf(t.id, 'governance')).state,
          rules: { productionReady: eff.productionReady, source: eff.policy.source, missing: eff.missing.length }, ...(await templeFigures(t, day, eff.settings)) };
      }));
      await store.record({ ...event(op, 'allowed', undefined, scope.stateScope, { temples: rows.length, scopeJurisdiction: scope.jurisdiction ?? '' }), institution: scope.stateScope });
      const a = op.actor.assignment!;
      const officer = grantedPermissions(a).some(p => P.officer.includes(p));
      return { scope, today: day, rows, officer, inspector: grantedPermissions(a).includes(P.inspect), docket: caseRefs(a)[0] ?? null, pending: governancePending, personId: op.actor.personId,
        can: { draft: grantedPermissions(a).includes(P.draft) && !!a.caseId, inspect: grantedPermissions(a).includes(P.inspect) } };
    },
    // The officer's work on their docket within their scope.
    async caseWork(session: string) {
      const op = await operation(session, 'governance.casework.read');
      const { scope, temples } = await ministryTemples(op);
      const a = op.actor.assignment!, me = op.actor.personId, docket = caseRefs(a)[0] ?? null;
      const ids = new Set(temples.map(t => t.id));
      const mine = (c: { docket?: string }) => !!docket && c.docket === docket;
      const all = (await Promise.all(temples.map(t => store.find('govCases', { institution: t.id }, 5000)))).flat().filter(mine);
      const day = istDay(op.at);
      const has = (p: string) => grantedPermissions(a).includes(p);
      const dirs = (await Promise.all(temples.map(t => store.find('govDirections', { institution: t.id }, 20000)))).flat().filter(mine);
      const orders = (await Promise.all(temples.map(t => store.find('govCourtOrders', { institution: t.id }, 5000)))).flat();
      const inspections = (await Promise.all(temples.map(t => store.find('govInspections', { institution: t.id }, 5000)))).flat();
      const resolutions = (await Promise.all(temples.map(t => store.find('govResolutions', { institution: t.id, status: 'sanction_required' }, 2000)))).flat();
      const findings = (await Promise.all(temples.map(t => store.find('govFindings', { institution: t.id }, 20000)))).flat();
      await store.record({ ...event(op, 'allowed', undefined, scope.stateScope, { docket: docket ?? '', cases: all.length }), institution: scope.stateScope });
      const brief = (c: GovCase) => ({ id: c.id, number: c.number, kind: c.kind, templeName: c.templeName, institution: c.institution, subject: c.subject, status: c.status,
        dueOn: c.status === 'routed' ? c.route?.dueOn ?? null : c.status === 'advice' ? c.advice?.dueOn ?? null : c.status === 'reviewed' ? c.review?.decisionDueOn ?? null : null,
        reviewer: c.route?.reviewer ?? null, orderNumber: c.decision?.orderNumber ?? null });
      return { scope, docket, today: day, personId: me,
        can: { draft: has(P.draft) && !!docket, route: has(P.route), review: has(P.review), decide: has(P.decide), advise: has(P.vote), inspect: has(P.inspect) },
        toRoute: has(P.route) ? all.filter(c => c.status === 'draft').map(brief) : [],
        toReview: all.filter(c => c.status === 'routed' && c.route?.reviewer === me).map(brief),
        toAdvise: has(P.vote) ? all.filter(c => c.status === 'advice' && !c.advice?.votes.some(v => v.personId === me) && c.draftedBy !== me && c.review?.by !== me).map(brief) : [],
        toDecide: has(P.decide) ? all.filter(c => c.status === 'reviewed' && c.draftedBy !== me && c.review?.by !== me).map(brief) : [],
        inProgress: all.filter(c => !['decided', 'withdrawn'].includes(c.status)).map(brief),
        decided: all.filter(c => c.status === 'decided').map(brief).slice(0, 100),
        toVerify: has(P.review) ? dirs.filter(d => d.status === 'reported' && d.reports.at(-1)?.by !== me).map(d => ({ id: d.id, number: d.number, text: d.text, institution: d.institution, reportedAt: d.reports.at(-1)?.at ?? '' })) : [],
        overdueDirections: dirs.filter(d => directionOverdue(d, day)).map(d => ({ id: d.id, number: d.number, text: d.text, institution: d.institution, effectiveDue: effectiveDue(d), escalation: d.escalation })),
        courtOrders: orders.filter(o => o.docket === docket || ids.has(o.institution)).map(o => ({ id: o.id, number: o.number, institution: o.institution, court: o.court, courtCaseNumber: o.courtCaseNumber, status: o.status, docket: o.docket })),
        recommendations: inspections.filter(i => i.recommendation?.recommendation === 'open-case' && !i.caseId).map(i => ({ id: i.id, number: i.number, institution: i.institution, caseKind: i.recommendation!.caseKind ?? '', note: i.recommendation!.note })),
        sanctions: resolutions.filter(r => !r.sanction?.caseId).map(r => ({ id: r.id, number: r.number, institution: r.institution, kind: r.kind, title: r.title })),
        escalatedFindings: findings.filter(f => f.status !== 'closed' && !f.caseId && (f.escalated?.level ?? 0) >= (f.source === 'audit' ? 2 : 1)).map(f => ({ id: f.id, number: f.number, institution: f.institution, source: f.source, severity: f.severity, dueOn: f.dueOn })),
        temples: temples.map(t => ({ id: t.id, name: t.name, jurisdiction: t.jurisdiction })) };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'governance.oversight.temple');
      const scope = ministryScope(op);
      const t = /^[a-z0-9-]{3,64}$/.test(templeId) ? await ctx.templeOf(templeId) : null;
      if (!t || !inScope(scope, t)) return refuse(op, 'permission_denied', 403, t ? templePlace(t) : undefined, t?.id);
      const eff = await settingsOf(t), s = eff.settings, day = istDay(op.at);
      const [cs, orders, dirs, findings, inspections, committees, appointments, resolutions] = await Promise.all([store.find('govCases', { institution: t.id }, 2000), store.find('govCourtOrders', { institution: t.id }, 2000),
        store.find('govDirections', { institution: t.id }, 5000), store.find('govFindings', { institution: t.id }, 5000), store.find('govInspections', { institution: t.id }, 2000),
        store.find('govCommittees', { institution: t.id }, 200), store.find('govAppointments', { institution: t.id }, 200), store.find('govResolutions', { institution: t.id }, 2000)]);
      const names = s.ministryShowsMemberNames;
      await store.record(event(op, 'allowed', templePlace(t), t.id, { temple: t.id, cases: cs.length }));
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode, jurisdiction: t.jurisdiction }, today: day, figures: await templeFigures(t, day, s), sources: eff.sources,
        cases: cs.sort((a, b) => b.seq - a.seq).map(c => caseView(c, onDocket(op, c))),
        orders: orders.sort((a, b) => b.seq - a.seq), directions: dirs.filter(d => d.status !== 'withdrawn').map(d => ({ ...d, effectiveDue: effectiveDue(d), overdue: directionOverdue(d, day) })),
        findings: findings.sort((a, b) => b.seq - a.seq).map(f => ({ ...f, overdue: findingOverdue(f, day) })), inspections: inspections.sort((a, b) => b.seq - a.seq),
        committees: committees.map(c => names ? c : { ...c, members: c.members.map(m => ({ ...m, personId: '•••' })) }), appointments, resolutions: resolutions.sort((a, b) => b.seq - a.seq).map(r => ({ ...r, votes: names ? r.votes : [] })) };
    },
    async choices(session: string, query: { temple?: string | null }) {
      const op = await operation(session, 'governance.choices.read');
      const scope = ministryScope(op);
      const t = query.temple && /^[a-z0-9-]{3,64}$/.test(query.temple) ? await ctx.templeOf(query.temple) : null;
      if (!t || !inScope(scope, t)) return refuse(op, 'permission_denied', 403);
      const docket = caseRefs(op.actor.assignment)[0] ?? 'none';
      return { docket, reviewers: await officersOf(t, docket, P.review, op.at), voters: await templeHolders(t, P.vote, op.at, docket), signers: await templeHolders(t, P.sign, op.at, docket) };
    },

    // ======================== Notifications inbox ========================
    async inbox(session: string) {
      const op = await operation(session, 'governance.notifications.read');
      const a = op.actor.assignment;
      if (!a) return refuse(op, 'assignment_required', 403);
      const mine = (await store.find('ritualNotifications', { recipient: op.actor.personId, channel: 'in-app', module: 'governance' }, 500)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      return { notifications: mine, unread: mine.filter(n => !n.readAt).length };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.notifications.mark');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.recipient !== op.actor.personId || n.module !== 'governance') return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', { id: n.institution, jurisdiction: n.jurisdiction }, n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },

    // ======================== Sweep (GV-6, GV-7, GV-8, GV-9, GV-10) ========================
    async sweep() {
      const at = core.clock(), iso = at.toISOString(), day = istDay(at);
      const directions = await cases.sweepDirections(at);
      let closed = 0, expired = 0, ended = 0, noticed = 0, findingsEscalated = 0;
      // Voting periods that have ended.
      for (const r of await store.find('govResolutions', { status: 'voting' }, 5000)) {
        if (r.votingClosesAt > iso) continue;
        const t = await ctx.templeOf(r.institution); if (!t) continue;
        const s = (await settingsOf(t)).settings;
        const done = await store.transact(async tx => {
          const fresh = (await tx.get('govResolutions', r.id))!;
          if (fresh.status !== 'voting') return false;
          const next = await closeVoting(tx, fresh, s, systemActor, iso);
          await tx.append(systemEvent('governance.resolution.close', r.institution, r.jurisdiction, r.id, at, { resolution: r.id, resolutionNumber: r.number, outcome: next.status, for: next.tally!.for, against: next.tally!.against }));
          return true;
        });
        if (done) closed++;
      }
      // Committee terms: notice before the end, expiry after it; administrators' terms.
      for (const c of await store.find('govCommittees', { status: 'active' }, 5000)) {
        const t = await ctx.templeOf(c.institution); if (!t) continue;
        const s = (await settingsOf(t)).settings;
        if (c.termTo < day) {
          const done = await store.transact(async tx => {
            const fresh = (await tx.get('govCommittees', c.id))!;
            if (fresh.status !== 'active') return false;
            await bump(tx, 'govCommittees', fresh, { status: 'expired' }, entry(systemActor, iso, 'expired'), ['live']);
            await tx.append(systemEvent('governance.committee.expire', c.institution, c.jurisdiction, c.id, at, { committee: c.id, committeeNumber: c.number, termTo: c.termTo, administratorRequired: s.administratorOnExpiry }));
            return true;
          });
          if (done) expired++;
        } else if (!c.noticeSent && daysBetween(day, c.termTo) <= s.termNoticeDays) {
          const recipients = [...await officersOfTemple(t, at), ...(await officersOf(c, c.constitutedBy ? (await store.get('govCases', c.constitutedBy.caseId))?.docket ?? 'none' : 'none', P.route, at)).map(o => o.personId)];
          const done = await store.transact(async tx => {
            const fresh = (await tx.get('govCommittees', c.id))!;
            if (fresh.noticeSent || fresh.status !== 'active') return false;
            await bump(tx, 'govCommittees', fresh, { noticeSent: true }, null);
            await notify(tx, s, c, 'term_ending', recipients, c.id + ':term', { subject: c, title: `Committee ${c.number}: term ends ${c.termTo}`, body: 'Constitute a successor or appoint an administrator before the term ends.' });
            await tx.append(systemEvent('governance.committee.notice', c.institution, c.jurisdiction, c.id, at, { committee: c.id, committeeNumber: c.number, termTo: c.termTo }));
            return true;
          });
          if (done) noticed++;
        }
      }
      for (const x of await store.find('govAppointments', { status: 'active' }, 5000)) {
        if (x.to >= day) continue;
        const done = await store.transact(async tx => {
          const fresh = (await tx.get('govAppointments', x.id))!;
          if (fresh.status !== 'active') return false;
          await bump(tx, 'govAppointments', fresh, { status: 'ended' }, entry(systemActor, iso, 'term_ended'), ['live']);
          await tx.append(systemEvent('governance.appointment.end', x.institution, x.jurisdiction, x.id, at, { appointment: x.id, appointmentNumber: x.number, to: x.to }));
          return true;
        });
        if (done) ended++;
      }
      // Findings past their deadline: level 1 at once (the inspector or the auditors of the engagement), level 2 for audit objections after GV-10's days.
      for (const f of await store.find('govFindings', { status: 'open' }, 20000)) {
        if (f.dueOn >= day) continue;
        const t = await ctx.templeOf(f.institution); if (!t) continue;
        const s = (await settingsOf(t)).settings;
        const level = f.source === 'audit' && daysBetween(f.dueOn, day) > s.escalateAuditAfterDays ? 2 : 1;
        if ((f.escalated?.level ?? 0) >= level) continue;
        const recipients = f.source === 'inspection' ? [f.raisedBy, ...await officersOfTemple(t, at)] : level === 1 ? [...(await templeHolders(t, P.auditRecord, at, f.docket)).map(x => x.personId), ...await officersOfTemple(t, at)] : await ctx.stateOfficers(t, at);
        const done = await store.transact(async tx => {
          const fresh = (await tx.get('govFindings', f.id))!;
          if (fresh.status !== 'open' || (fresh.escalated?.level ?? 0) >= level) return false;
          await bump(tx, 'govFindings', fresh, { escalated: { at: iso, level } }, entry(systemActor, iso, 'escalated', { level }));
          await notify(tx, s, f, 'finding_overdue', recipients, f.id + ':overdue:' + level, { subject: f, title: `Finding ${f.number} overdue (level ${level})`, body: `Answer was due ${f.dueOn}.` });
          await tx.append(systemEvent('governance.finding.escalate', f.institution, f.jurisdiction, f.id, at, { finding: f.id, findingNumber: f.number, source: f.source, level, dueOn: f.dueOn }));
          return true;
        });
        if (done) findingsEscalated++;
      }
      // Meeting follow-ups past their date: their owner is told once.
      let followUpsDue = 0;
      for (const m of await store.find('govMeetings', { status: 'held' }, 5000)) {
        const late = m.followUps.filter(f => f.status === 'open' && !f.reminded && f.dueOn < day);
        if (!late.length) continue;
        const t = await ctx.templeOf(m.institution); if (!t) continue;
        const s = (await settingsOf(t)).settings;
        const done = await store.transact(async tx => {
          const fresh = (await tx.get('govMeetings', m.id))!;
          const now = fresh.followUps.filter(f => f.status === 'open' && !f.reminded && f.dueOn < day);
          if (!now.length) return 0;
          await bump(tx, 'govMeetings', fresh, { followUps: fresh.followUps.map(f => now.some(n => n.id === f.id) ? { ...f, reminded: true as const } : f) }, entry(systemActor, iso, 'followups_overdue', { count: now.length }));
          for (const f of now) await notify(tx, s, fresh, 'followup_due', [f.ownerId], f.id + ':due', { subject: fresh, title: `Follow-up from meeting ${fresh.number} was due ${f.dueOn}`, body: f.text });
          await tx.append(systemEvent('governance.meeting.followup_due', m.institution, m.jurisdiction, m.id, at, { meeting: m.id, meetingNumber: m.number, count: now.length }));
          return now.length;
        });
        followUpsDue += done;
      }
      return { directions, followUpsDue, resolutionsClosed: closed, committeesExpired: expired, appointmentsEnded: ended, termNotices: noticed, findingsEscalated };
    },
  };
}
export type Governance = ReturnType<typeof makeGovernance>;
export { current };
