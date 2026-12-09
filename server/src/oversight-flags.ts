// Government oversight (module 18): red flags raised by configured rules from records other modules already keep, escalation beyond the temple's
// executive officer, response and closure, remediation steps and follow-up inspection visits. Dashboards, drill-down and controlled exports are in
// src/oversight-views.ts and src/oversight-exports.ts on the same context.
//
//   scan:    each temple with the module active is read for the OV-1 signals ──► one live flag per temple, signal and subject (a repeated or concurrent
//            scan updates it; a closed one is not raised again within the cooldown) ──► the executive officer is notified.
//   flag:    open (level 0, the temple's executive officer) ──► escalated by the sweep, or by an officer, to the district officers (1) and the state
//            officers (2) ──► responded by the temple (with a remediation plan) ──► returned, or closed (resolved) / dismissed by an officer holding
//            the closing power under an authority instrument who is not the person who answered, and only when every remediation step is verified.
//   remediation: set by an officer or planned by the temple ──► reported done by the temple ──► verified or returned by an inspector's follow-up visit.
// Every officer action is scoped by the officer's Identity & Access assignment (state, or one district); the temple side acts on its own temple only.
// Every allowed and refused action writes an evidence event on the shared chain. Rules are OV-1 … OV-10 (src/oversight-policy.ts): in production every
// write is refused until the department has decided all of them.
import { randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { current, effectiveDue, entry, fingerprint, intOf, linesOf } from './governance.ts';
import type { GovernanceOptions } from './governance.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HistoryEntry, HospitalityStore, HospitalityTx, Kind, Kinds, OvFlag, OvRemediation, OvVisit, RitualNotification } from './hospitality-store.ts';
import type { FundStore } from './funds-store.ts';
import { flagKindLabels, oversightPolicy, oversightSettings } from './oversight-policy.ts';
import type { OversightSettings } from './oversight-policy.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import { istDay } from './settlement.ts';

const P = oversightPolicy.permissions;
const systemActor = 'system:oversight';
const kinds = new Map(flagKindLabels);
type OvKind = 'ovFlags' | 'ovRemediations' | 'ovVisits' | 'ovExports';
// M18-03 (pre-GCP batch 2): heritage records live in the fund-collection store; the scan reads them when that store is configured.
export type OversightOptions = GovernanceOptions & { heritageFunds?: Pick<FundStore, 'find'> };

// What one scan finds for a temple: a candidate flag per live signal.
export type Candidate = { kind: string; dedupeKey: string; subject: OvFlag['subject']; facts: OvFlag['facts']; overdueDays: number; threshold: number; critical: boolean };
export const severityOf = (c: Pick<Candidate, 'overdueDays' | 'threshold' | 'critical'>, s: OversightSettings): OvFlag['severity'] =>
  (s.criticalIsHigh && c.critical) || c.overdueDays >= s.highSeverityFactor * c.threshold ? 'high' : 'medium';

export function makeOversightContext(store: HospitalityStore, access: FundAccess, options: OversightOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, readAs, reasonFor } = core;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>) =>
    oversightSettings((await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500)).filter(v => v.rule.startsWith('OV-')), production);
  const templePlace = (t: { id: string; jurisdiction?: string } | { institution: string; jurisdiction?: string }): Place => 'institution' in t ? { id: t.institution, jurisdiction: t.jurisdiction } : { id: t.id, jurisdiction: t.jurisdiction };
  const ministryPlace = (t: { stateScope: string; jurisdiction?: string }): Place => ({ id: t.stateScope, jurisdiction: t.jurisdiction });
  const templeOf = async (institution: string) => options.registry.temple(institution);
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'oversight_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const activeIn = (tx: HospitalityTx, templeId: string) => core.activeIn(tx, templeId, 'oversight');

  // ---- Scope. Ministry officers: their assignment's state, or its one district. Temple staff: their own temple. ----
  const ministryPerms = [...P.ministryRead, P.act, P.close, P.exportRequest, P.exportApprove, P.inspect];
  const scopeOf = (op: Operation, perms: string[] = ministryPerms): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => perms.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  const inScope = (scope: RegistryScope | null, t: { stateScope: string; jurisdiction: string }) => !!scope && scope.stateScope === t.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction);
  const officerLevel = (op: Operation): 1 | 2 => op.actor.assignment?.jurisdiction ? 1 : 2;
  const minCan = (op: Operation, permission: string, rec: { stateScope: string; jurisdiction: string }, extra: Record<string, unknown> = {}) => core.decide(op, permission, ministryPlace(rec), extra);
  const readsAsMinistry = (op: Operation, rec: { stateScope: string; jurisdiction: string }) => inScope(scopeOf(op, [...P.ministryRead, P.act, P.close]), rec)
    && [...P.ministryRead, P.act, P.close].some(p => !!minCan(op, p, rec, readAs(op)));
  const readsAsTemple = (op: Operation, rec: { institution: string; jurisdiction: string }) => {
    const a = op.actor.assignment;
    return !!a && assignmentWorkspace(a.role) === 'temple' && a.institution === rec.institution && P.templeRead.some(p => core.can(op, p, templePlace(rec)));
  };
  const flagTempleId = (f: { institution: string }) => f.institution;
  type Viewer = { kind: 'temple' } | { kind: 'ministry'; act: boolean; close: boolean; level: 1 | 2 } | { kind: 'inspector' };
  async function viewerOf(op: Operation, rec: { institution: string; jurisdiction: string; stateScope: string }, record: string, inspectorOf?: string[]): Promise<Viewer> {
    const a = op.actor.assignment;
    if (a && assignmentWorkspace(a.role) === 'temple') {
      if (readsAsTemple(op, rec)) return { kind: 'temple' };
      return refuse(op, 'permission_denied', 403, templePlace(rec), record);
    }
    if (readsAsMinistry(op, rec)) return { kind: 'ministry', act: !!minCan(op, P.act, rec), close: !!minCan(op, P.close, rec, { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 }), level: officerLevel(op) };
    if (a && inspectorOf?.includes(op.actor.personId) && inScope(scopeOf(op, [P.inspect]), rec) && minCan(op, P.inspect, rec)) return { kind: 'inspector' };
    return refuse(op, 'permission_denied', 403, templePlace(rec), record);
  }

  // ---- People to notify. ----
  async function templeHolders(t: { id: string; jurisdiction: string }, permission: string, at: Date) {
    const staff = options.workforce ? await options.workforce(t.id) : [];
    const out = new Map<string, string>();
    for (const account of staff as (Pick<Account, 'personId' | 'enabled' | 'assignments'>)[]) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== t.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        if (roleDecision(a, permission, { institution: t.id, jurisdiction: t.jurisdiction, initiatorPersonId: 'lookup:other', amountMinor: 0 }, account.personId, at)) out.set(account.personId, a.role);
      }
    }
    return [...out.keys()].sort();
  }
  // Ministry holders of a permission for a temple: level 1 are the district-bound officers of its jurisdiction, level 2 the state-level officers.
  async function ministryHolders(t: { stateScope: string; jurisdiction: string }, permission: string, at: Date, level: 1 | 2 | 'any') {
    const staff = options.workforce ? await options.workforce(t.stateScope) : [];
    const out = new Set<string>();
    for (const account of staff as (Pick<Account, 'personId' | 'enabled' | 'assignments'>)[]) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== t.stateScope || !current(a, at) || assignmentWorkspace(a.role) !== 'ministry') continue;
        if (level === 1 && a.jurisdiction !== t.jurisdiction) continue;
        if (level === 2 && a.jurisdiction) continue;
        if (roleDecision(a, permission, { institution: t.stateScope, jurisdiction: t.jurisdiction, initiatorPersonId: 'lookup:other', amountMinor: 0 }, account.personId, at)) out.add(account.personId);
      }
    }
    return [...out].sort();
  }
  const officersAt = async (t: { stateScope: string; jurisdiction: string }, level: number, at: Date) => level === 0 ? [] : ministryHolders(t, P.act, at, level === 1 ? 1 : 2);

  // ---- Notifications (OV-10): created in the change's own transaction, one per recipient, channel and change; numbers only, never free text. ----
  const channelsFor = (s: OversightSettings) => s.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery)) as ('in-app' | 'sms')[];
  async function notify(tx: HospitalityTx, s: OversightSettings, base: { institution?: string; stateScope?: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; subject?: { id: string; number: string } }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    const at = tx.now().toISOString();
    let created = 0;
    for (const recipient of [...new Set(recipients)]) for (const channel of channelsFor(s)) {
      const n: RitualNotification = { id: randomUUID(), dedupeKey: ['oversight', kind, tag, recipient, channel].join(':'), institution: base.institution ?? base.stateScope ?? '', ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
        recipient, kind, channel, module: 'oversight', ...(content.subject ? { subjectId: content.subject.id, subjectNumber: content.subject.number } : {}), title: content.title, body: content.body,
        status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds,
        ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}), ...(base.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('ritualNotifications', n) === 'saved') created++;
    }
    return created;
  }

  // ---- Records: numbers, version-fenced updates, evidence. ----
  async function numberFor(tx: HospitalityTx, scope: string, series: string, prefix?: string) {
    const seq = await tx.nextNumber(scope, 'OV-' + series);
    return { seq, number: `${prefix ?? scope}/${series}/${String(seq).padStart(6, '0')}` };
  }
  async function bump<K extends OvKind>(tx: HospitalityTx, kind: K, doc: Kinds[K] & { id: string; version: number; history: HistoryEntry[] }, set: Partial<Kinds[K]>, history: HistoryEntry | null, unset?: string[]) {
    const next = { ...set, version: doc.version + 1, ...(history ? { history: [...doc.history, history] } : {}) } as Partial<Kinds[K]>;
    if (!await tx.update(kind as Kind, doc.id, { version: doc.version }, next as never, unset)) throw new Retry();
    return { ...doc, ...next } as Kinds[K];
  }
  async function load<K extends OvKind>(kind: K, id: unknown): Promise<{ doc: Kinds[K] | null; ref: string | undefined }> {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind as Kind, id) as Kinds[K] | null : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const requestKeyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  const synthetic = core.synthetic;
  const role = (op: Operation) => op.actor.assignment?.role ?? 'unknown';
  const temple404 = async (op: Operation, id: unknown) => {
    const t = typeof id === 'string' && /^[a-z0-9-]{3,64}$/.test(id) ? await templeOf(id) : null;
    return t ?? refuse(op, 'temple_not_found', 404);
  };
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {}, hash: e.hash }))
    : null;
  const flagFacts = (f: Pick<OvFlag, 'id' | 'number' | 'kind' | 'severity' | 'level'>) => ({ flag: f.id, flagNumber: f.number, kind: f.kind, severity: f.severity, level: f.level });
  const flagLabel = (f: Pick<OvFlag, 'kind'>) => kinds.get(f.kind) ?? f.kind;
  return { access, core, store, options, production, settingsOf, templePlace, ministryPlace, templeOf, gate, activeIn, scopeOf, inScope, officerLevel, minCan, readsAsMinistry, readsAsTemple, viewerOf,
    templeHolders, ministryHolders, officersAt, notify, numberFor, bump, load, requestKeyOf, systemEvent, synthetic, role, temple404, lineageEvents, flagFacts, flagLabel, flagTempleId,
    operation, event, refuse, guarded, readAs, reasonFor };
}
export type OversightContext = ReturnType<typeof makeOversightContext>;

// ======================================================================================================================================
// Signals (OV-1): read from the records other modules keep; nothing is copied.
// ======================================================================================================================================
export async function signalsFor(store: HospitalityStore, t: TempleRecord, now: Date, s: OversightSettings, funds?: Pick<FundStore, 'find'>): Promise<Candidate[]> {
  const today = istDay(now), out: Candidate[] = [];
  const on = (k: string) => s.flagKinds.includes(k);
  const id = t.id;
  if (on('finding_overdue')) for (const f of await store.find('govFindings', { institution: id }, 5000)) {
    if (f.status !== 'open') continue;
    const days = daysBetween(f.dueOn, today);
    if (days >= s.findingOverdueDays) out.push({ kind: 'finding_overdue', dedupeKey: 'finding_overdue:' + f.id, subject: { kind: 'finding', id: f.id, number: f.number },
      facts: { category: f.category, severity: f.severity, dueOn: f.dueOn, daysOverdue: days, source: f.source }, overdueDays: days, threshold: s.findingOverdueDays, critical: f.severity === 'serious' });
  }
  if (on('direction_overdue')) for (const d of await store.find('govDirections', { institution: id }, 5000)) {
    if (d.status !== 'open' || d.paused) continue;
    const due = effectiveDue(d), days = daysBetween(due, today);
    if (days >= s.directionOverdueDays) out.push({ kind: 'direction_overdue', dedupeKey: 'direction_overdue:' + d.id, subject: { kind: 'direction', id: d.id, number: d.number },
      facts: { dueOn: due, daysOverdue: days, owner: d.owner, source: d.source, sourceNumber: d.sourceNumber }, overdueDays: days, threshold: s.directionOverdueDays, critical: false });
  }
  if (on('inspection_stale')) {
    const inspections = await store.find('govInspections', { institution: id }, 5000);
    const module = await store.get('modules', id + '|oversight');
    const baseline = [...inspections.map(i => i.visitedOn), ...(module?.updatedAt ? [istDay(new Date(module.updatedAt))] : [])].sort().at(-1);
    if (baseline) {
      const days = daysBetween(baseline, today);
      if (days >= s.inspectionStaleDays) out.push({ kind: 'inspection_stale', dedupeKey: 'inspection_stale:' + id, subject: { kind: 'temple', id, number: t.registryCode },
        facts: { lastVisitOrActivation: baseline, daysSince: days, inspections: inspections.length }, overdueDays: days, threshold: s.inspectionStaleDays, critical: false });
    }
  }
  if (on('committee_expired')) {
    const committees = await store.find('govCommittees', { institution: id }, 500), appointments = await store.find('govAppointments', { institution: id }, 500);
    const inForce = committees.some(c => c.termTo >= today && c.status === 'active') || appointments.some(a => a.to >= today && a.status === 'active');
    const last = committees.sort((a, b) => a.termTo.localeCompare(b.termTo)).at(-1);
    if (!inForce && last) {
      const days = daysBetween(last.termTo, today);
      if (days >= s.committeeExpiredDays) out.push({ kind: 'committee_expired', dedupeKey: 'committee_expired:' + last.id, subject: { kind: 'committee', id: last.id, number: last.number },
        facts: { termTo: last.termTo, daysSince: days }, overdueDays: days, threshold: s.committeeExpiredDays, critical: false });
    }
  }
  if (on('grievance_overdue')) {
    const late = (await store.find('grievances', { institution: id }, 5000)).filter(g => !g.response && g.status !== 'resolved' && now.getTime() - Date.parse(g.responseDueAt) >= s.grievanceOverdueHours * 3_600_000);
    if (late.length >= s.grievanceOverdueCount) {
      const oldest = Math.max(...late.map(g => Math.floor((now.getTime() - Date.parse(g.responseDueAt)) / 3_600_000)));
      out.push({ kind: 'grievance_overdue', dedupeKey: 'grievance_overdue:' + id, subject: { kind: 'temple', id, number: t.registryCode },
        facts: { overdueCount: late.length, oldestHoursOverdue: oldest, urgent: late.filter(g => g.priority === 'urgent').length }, overdueDays: Math.floor(oldest / 24),
        threshold: Math.max(1, Math.ceil(s.grievanceOverdueHours / 24)), critical: late.some(g => g.priority === 'urgent') });
    }
  }
  if (on('sanitation_action_overdue')) for (const a of await store.find('sanitationActions', { institution: id }, 5000)) {
    if (a.status !== 'open') continue;
    const days = daysBetween(istDay(new Date(a.dueAt)), today);
    if (days >= s.sanitationActionOverdueDays) out.push({ kind: 'sanitation_action_overdue', dedupeKey: 'sanitation_action_overdue:' + a.id, subject: { kind: 'sanitation-action', id: a.id, number: a.number },
      facts: { severity: a.severity, kind: a.kind, daysOverdue: days, round: a.roundNumber }, overdueDays: days, threshold: s.sanitationActionOverdueDays, critical: a.severity === 'critical' });
  }
  if (on('maintenance_overdue')) for (const w of await store.find('workOrders', { institution: id }, 5000)) {
    if (w.status === 'closed') continue;
    const days = daysBetween(w.dueBy, today);
    if (days >= s.maintenanceOverdueDays) out.push({ kind: 'maintenance_overdue', dedupeKey: 'maintenance_overdue:' + w.id, subject: { kind: 'work-order', id: w.id, number: w.number },
      facts: { severity: w.fault.severity, status: w.status, dueBy: w.dueBy, daysOverdue: days, asset: w.assetNumber }, overdueDays: days, threshold: s.maintenanceOverdueDays, critical: w.fault.severity === 'urgent' });
  }
  if (on('rent_overdue')) for (const d of await store.find('rentDemands', { institution: id }, 5000)) {
    if (d.status === 'paid') continue;
    const days = daysBetween(d.dueOn, today);
    if (days >= s.rentOverdueDays) out.push({ kind: 'rent_overdue', dedupeKey: 'rent_overdue:' + d.id, subject: { kind: 'rent-demand', id: d.id, number: d.number },
      facts: { dueOn: d.dueOn, daysPastDue: days, outstandingMinor: d.amountMinor - d.receivedMinor, lease: d.leaseNumber, period: d.period }, overdueDays: days, threshold: s.rentOverdueDays, critical: false });
  }
  // Pre-GCP batch 2 (M18-03): heritage (fund-collection store, when configured).
  if (funds && on('heritage_return_overdue')) for (const i of await funds.find('heritageIssues', { institution: id }, 5000)) {
    if (!['handed_over', 'issued', 'return_offered'].includes(i.status)) continue;
    const days = Math.floor((now.getTime() - Date.parse(i.dueBack)) / 86_400_000);
    if (days >= s.heritageReturnOverdueDays) out.push({ kind: 'heritage_return_overdue', dedupeKey: 'heritage_return_overdue:' + i.id, subject: { kind: 'heritage-issue', id: i.id, number: i.number },
      facts: { register: i.registerNumber, dueBack: i.dueBack, daysOverdue: days, issueStatus: i.status }, overdueDays: days, threshold: s.heritageReturnOverdueDays, critical: true });
  }
  if (funds && on('heritage_discrepancy_overdue')) for (const d of await funds.find('heritageDiscrepancies', { institution: id }, 5000)) {
    if (d.status !== 'open') continue;
    const days = daysBetween(d.dueDay, today);
    if (days >= s.heritageDiscrepancyOverdueDays) out.push({ kind: 'heritage_discrepancy_overdue', dedupeKey: 'heritage_discrepancy_overdue:' + d.id, subject: { kind: 'heritage-discrepancy', id: d.id, number: d.number },
      facts: { register: d.registerNumber, discrepancy: d.kind, dueOn: d.dueDay, daysOverdue: days }, overdueDays: days, threshold: s.heritageDiscrepancyOverdueDays, critical: d.escalation === 'ministry' });
  }
  if (funds && on('heritage_cover_lapsed')) {
    const covers = (await funds.find('heritageCoverages', { institution: id }, 2000)).filter(c => c.status === 'bound' || c.status === 'renewed');
    const last = covers.sort((a, b) => a.endDay.localeCompare(b.endDay)).at(-1);
    if (last && !covers.some(c => c.startDay <= today && c.endDay >= today)) {
      const days = daysBetween(last.endDay, today);
      if (days >= s.heritageCoverLapsedDays) out.push({ kind: 'heritage_cover_lapsed', dedupeKey: 'heritage_cover_lapsed:' + last.id, subject: { kind: 'heritage-coverage', id: last.id, number: last.number },
        facts: { endedOn: last.endDay, daysLapsed: days, insurer: last.insurerName }, overdueDays: days, threshold: s.heritageCoverLapsedDays, critical: false });
    }
  }
  // Pre-GCP batch 2 (M18-03): amenity refunds, works milestones and works bills.
  if (on('amenity_refund_overdue')) for (const b of await store.find('amenityServiceBookings', { institution: id, status: 'cancelled' }, 5000)) {
    if (!b.refund || b.refund.status === 'paid') continue;
    const days = daysBetween(istDay(new Date(b.refund.dueAt)), today);
    if (days >= s.amenityRefundOverdueDays) out.push({ kind: 'amenity_refund_overdue', dedupeKey: 'amenity_refund_overdue:' + b.id, subject: { kind: 'amenity-booking', id: b.id, number: b.number },
      facts: { refundStatus: b.refund.status, amountMinor: b.refund.amountMinor, daysUnpaid: days, service: b.serviceCode }, overdueDays: days, threshold: s.amenityRefundOverdueDays,
      critical: b.refund.status === 'unknown' });
  }
  if (on('works_milestone_overdue')) for (const c of await store.find('worksContracts', { institution: id, status: 'active' }, 5000)) {
    for (const m of c.milestones) {
      if (m.status === 'certified') continue;
      const days = daysBetween(m.dueDay, today);
      if (days >= s.worksMilestoneOverdueDays) out.push({ kind: 'works_milestone_overdue', dedupeKey: 'works_milestone_overdue:' + c.id + ':' + m.id, subject: { kind: 'works-contract', id: c.id, number: c.number },
        facts: { milestone: m.name, dueOn: m.dueDay, daysOverdue: days, progress: m.progress, milestoneStatus: m.status, vendor: c.vendorName }, overdueDays: days, threshold: s.worksMilestoneOverdueDays, critical: false });
    }
  }
  if (on('works_bill_unpaid')) for (const bill of await store.find('worksBills', { institution: id }, 5000)) {
    if ((bill.status !== 'approved' && bill.status !== 'payout_failed') || !bill.decision) continue;
    const days = daysBetween(istDay(new Date(bill.decision.at)), today);
    if (days >= s.worksBillUnpaidDays) out.push({ kind: 'works_bill_unpaid', dedupeKey: 'works_bill_unpaid:' + bill.id, subject: { kind: 'works-bill', id: bill.id, number: bill.number },
      facts: { contract: bill.contractNumber, netMinor: bill.netMinor, daysSinceApproval: days, billStatus: bill.status }, overdueDays: days, threshold: s.worksBillUnpaidDays, critical: bill.status === 'payout_failed' });
  }
  return out;
}

// ======================================================================================================================================
// Flags, remediation and follow-up visits.
// ======================================================================================================================================
export function makeOversight(ctx: OversightContext) {
  const { core, store, settingsOf, gate, activeIn, scopeOf, inScope, officerLevel, minCan, viewerOf, templeHolders, officersAt, ministryHolders, notify, numberFor, bump, load, requestKeyOf,
    systemEvent, synthetic, role, temple404, operation, event, refuse, guarded, readAs, flagFacts, flagLabel, templePlace, ministryPlace, templeOf, options } = ctx;
  const remFacts = (r: Pick<OvRemediation, 'id' | 'number' | 'flagNumber'>) => ({ remediation: r.id, remediationNumber: r.number, flagNumber: r.flagNumber });
  const visitFacts = (v: Pick<OvVisit, 'id' | 'number' | 'flagNumber'>) => ({ visit: v.id, visitNumber: v.number, flagNumber: v.flagNumber });
  const templeRec = (r: { institution: string; stateScope: string; jurisdiction: string }) => ({ id: r.institution, stateScope: r.stateScope, jurisdiction: r.jurisdiction });
  const lastResponder = (f: OvFlag) => f.responses.at(-1)?.by;

  // Steps typed as "text | days" lines (or objects), days defaulting to OV-6.
  function parseSteps(raw: unknown, s: OversightSettings, today: string): { steps: { text: string; dueOn: string }[] } | { error: string } {
    const steps: { text: string; dueOn: string }[] = [];
    for (const r of linesOf(raw)) {
      const [t, days] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.text, r.days];
      const body = text(t, 5, 300);
      const n = days === undefined || days === '' ? s.remediationDays : intOf(days, 3);
      if (!body || n === null || n < 1 || n > 365) return { error: 'invalid_remediation' };
      steps.push({ text: body, dueOn: addDays(today, n) });
    }
    return steps.length > 20 ? { error: 'too_many_remediation_steps' } : { steps };
  }
  async function createSteps(tx: HospitalityTx, f: OvFlag, steps: { text: string; dueOn: string }[], by: string, byRole: string, level: number, at: string, keyBase: string, syn: boolean) {
    const out: OvRemediation[] = [];
    for (const [i, st] of steps.entries()) {
      const n = await numberFor(tx, f.institution, 'REM', (await templeOf(f.institution))?.registryCode);
      const r: OvRemediation = { id: randomUUID(), number: n.number, seq: n.seq, institution: f.institution, jurisdiction: f.jurisdiction, stateScope: f.stateScope, flagId: f.id, flagNumber: f.number,
        requestKey: `${keyBase}:${i}`, text: st.text, dueOn: st.dueOn, status: 'open', createdBy: by, createdRole: byRole, createdAt: at, createdLevel: level, reports: [], returns: [], version: 1,
        history: [entry(by, at, 'set', { dueOn: st.dueOn })], ...(syn ? { synthetic: true } : {}) };
      if (await tx.insert('ovRemediations', r) === 'duplicate') throw new Refusal('request_key_reused', 409);
      out.push(r);
    }
    return out;
  }

  // ---- Raise or update one flag from a candidate (inside the scan's transaction). ----
  async function applyCandidate(tx: HospitalityTx, t: TempleRecord, c: Candidate, s: OversightSettings, at: Date): Promise<'raised' | 'updated' | 'suppressed'> {
    const iso = at.toISOString(), day = istDay(at);
    const severity = severityOf(c, s);
    const same = await tx.find('ovFlags', { institution: t.id, dedupeKey: c.dedupeKey });
    const live = same.find(f => f.live);
    if (live) {
      const upgraded = live.severity === 'medium' && severity === 'high';
      await bump(tx, 'ovFlags', live, { lastSeenAt: iso, occurrences: live.occurrences + 1, facts: c.facts, ...(upgraded ? { severity } : {}) },
        upgraded ? entry(systemActor, iso, 'severity_raised', { severity }) : null, ['clearedAt']);
      return 'updated';
    }
    const closed = same.filter(f => f.closure).sort((a, b) => a.closure!.at.localeCompare(b.closure!.at)).at(-1);
    if (closed && daysBetween(istDay(new Date(closed.closure!.at)), day) < s.reflagCooldownDays) return 'suppressed';
    const { seq, number } = await numberFor(tx, t.id, 'FLG', t.registryCode);
    const flag: OvFlag = { id: randomUUID(), number, seq, institution: t.id, jurisdiction: t.jurisdiction, stateScope: t.stateScope, kind: c.kind, dedupeKey: c.dedupeKey, live: true, subject: c.subject, severity,
      status: 'open', level: 0, levelSince: iso, responseDueOn: addDays(day, s.respondDays), detectedOn: day, detectedAt: iso, lastSeenAt: iso, occurrences: 1, facts: c.facts, ...(closed ? { recurrenceOf: closed.id } : {}),
      acknowledgements: [], responses: [], returns: [], escalations: [], remediationIds: [], visitIds: [], version: 1, history: [entry(systemActor, iso, 'raised', { kind: c.kind, severity })], ...(t.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('ovFlags', flag) === 'duplicate') return 'updated';
    await tx.append(systemEvent('oversight.flag.raise', t.id, t.jurisdiction, flag.id, at, { ...flagFacts(flag), subject: c.subject.number ?? '', recurrence: !!closed }));
    await notify(tx, s, { institution: t.id, jurisdiction: t.jurisdiction, synthetic: flag.synthetic }, 'flag_raised', await templeHolders(t, P.respond, at), flag.id + ':raised',
      { subject: flag, title: `Red flag ${number}`, body: `${flagLabel(flag)}. Respond by ${flag.responseDueOn}.` });
    return 'raised';
  }

  // ---- Scan one temple (OV-1, OV-5): candidates are applied in one transaction; live flags whose condition is gone are marked cleared (or closed). ----
  async function scanTemple(t: TempleRecord, at: Date) {
    const s = (await settingsOf(t)).settings;
    const found = await signalsFor(store, t, at, s, options.heritageFunds);
    return store.transact(async tx => {
      await activeIn(tx, t.id);
      const tally = { raised: 0, updated: 0, suppressed: 0, cleared: 0, autoClosed: 0 };
      const keys = new Set(found.map(c => c.dedupeKey));
      for (const c of found) tally[await applyCandidate(tx, t, c, s, at)]++;
      const iso = at.toISOString();
      for (const f of (await tx.find('ovFlags', { institution: t.id, live: true })).filter(x => !keys.has(x.dedupeKey) && !x.clearedAt)) {
        // A flag of a signal no longer in use is cleared too.
        if (s.keepClearedFlagsOpen) {
          await bump(tx, 'ovFlags', f, { clearedAt: iso }, entry(systemActor, iso, 'condition_cleared'));
          await tx.append(systemEvent('oversight.flag.clear', t.id, t.jurisdiction, f.id, at, { ...flagFacts(f) }));
          tally.cleared++;
        } else {
          await bump(tx, 'ovFlags', f, { clearedAt: iso, status: 'closed', closure: { by: systemActor, role: 'system', at: iso, outcome: 'resolved', note: 'Condition cleared' } }, entry(systemActor, iso, 'auto_closed'), ['live']);
          await tx.append(systemEvent('oversight.flag.close', t.id, t.jurisdiction, f.id, at, { ...flagFacts(f), outcome: 'resolved', automatic: true }));
          tally.autoClosed++;
        }
      }
      return tally;
    });
  }

  // ---- Escalation (OV-4): an open flag unanswered for the period moves one level up; the officers of the new level and the temple are told, once. ----
  async function moveUp(tx: HospitalityTx, f: OvFlag, s: OversightSettings, at: Date, why: { reason: 'no_response' | 'manual'; by?: string; note?: string }) {
    const iso = at.toISOString(), to = (f.level + 1) as 1 | 2, t = (await templeOf(f.institution))!;
    const next = await bump(tx, 'ovFlags', f, { level: to, levelSince: iso, escalations: [...f.escalations, { at: iso, from: f.level, to, reason: why.reason, ...(why.by ? { by: why.by } : {}), ...(why.note ? { note: redactText(why.note, 200) } : {}) }] },
      entry(why.by ?? systemActor, iso, 'escalated', { from: f.level, to, reason: why.reason }));
    await tx.append(systemEvent('oversight.flag.escalate', f.institution, f.jurisdiction, f.id, at, { ...flagFacts(next), from: f.level, reason: why.reason, ...(why.by ? { escalatedBy: why.by } : {}) }));
    const recipients = [...await officersAt(t, to, at), ...await templeHolders(t, P.respond, at)];
    await notify(tx, s, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'flag_escalated', recipients, `${f.id}:escalated:${to}`,
      { subject: f, title: `Red flag ${f.number} escalated to ${to === 1 ? 'district' : 'state'} officers`, body: `${flagLabel(f)}. Unanswered at the previous level.` });
    return next;
  }
  async function escalateDue(at: Date) {
    const today = istDay(at);
    let moved = 0;
    for (const f of await store.find('ovFlags', { live: true, status: 'open' }, 5000)) {
      if (f.level >= 2) continue;
      const t = await templeOf(f.institution); if (!t) continue;
      const s = (await settingsOf(t)).settings;
      if (!s.managerEscalation) continue;
      const wait = f.level === 0 ? s.escalateToDistrictAfterDays : s.escalateToStateAfterDays;
      if (daysBetween(istDay(new Date(f.levelSince)), today) < wait) continue;
      const done = await store.transact(async tx => {
        const fresh = await tx.get('ovFlags', f.id);
        if (!fresh || fresh.status !== 'open' || fresh.level !== f.level) return false;
        await moveUp(tx, fresh, s, at, { reason: 'no_response' });
        return true;
      });
      if (done) moved++;
    }
    return moved;
  }

  // ---- Overdue follow-up (OV-6, OV-7): remediation steps past their date notify the flag's officers once; visits not recorded in time are missed. ----
  async function followUpDue(at: Date) {
    const today = istDay(at), iso = at.toISOString();
    let overdue = 0, missed = 0;
    for (const r of await store.find('ovRemediations', { status: 'open' }, 5000)) {
      if (r.dueOn >= today || r.overdueNotified) continue;
      const t = await templeOf(r.institution); if (!t) continue;
      const s = (await settingsOf(t)).settings;
      await store.transact(async tx => {
        const fresh = await tx.get('ovRemediations', r.id), f = fresh ? await tx.get('ovFlags', fresh.flagId) : null;
        if (!fresh || fresh.status !== 'open' || fresh.overdueNotified || !f) return;
        await bump(tx, 'ovRemediations', fresh, { overdueNotified: true }, entry(systemActor, iso, 'overdue', { dueOn: fresh.dueOn }));
        await tx.append(systemEvent('oversight.remediation.overdue', r.institution, r.jurisdiction, r.id, at, { ...remFacts(fresh), dueOn: fresh.dueOn }));
        const recipients = [...await officersAt(t, Math.max(1, f.level), at), ...await templeHolders(t, P.respond, at)];
        await notify(tx, s, { institution: r.institution, jurisdiction: r.jurisdiction, synthetic: r.synthetic }, 'remediation_overdue', recipients, r.id + ':overdue', { subject: r, title: `Remediation ${r.number} overdue`, body: `For red flag ${r.flagNumber}.` });
      });
      overdue++;
    }
    for (const v of await store.find('ovVisits', { status: 'scheduled' }, 5000)) {
      const t = await templeOf(v.institution); if (!t) continue;
      const s = (await settingsOf(t)).settings;
      if (daysBetween(v.scheduledOn, today) <= s.visitGraceDays) continue;
      const done = await store.transact(async tx => {
        const fresh = await tx.get('ovVisits', v.id), f = fresh ? await tx.get('ovFlags', fresh.flagId) : null;
        if (!fresh || fresh.status !== 'scheduled' || !f) return false;
        await bump(tx, 'ovVisits', fresh, { status: 'missed' }, entry(systemActor, iso, 'missed', { scheduledOn: fresh.scheduledOn }));
        await tx.append(systemEvent('oversight.visit.missed', v.institution, v.jurisdiction, v.id, at, { ...visitFacts(fresh), scheduledOn: fresh.scheduledOn }));
        await notify(tx, s, { institution: v.institution, jurisdiction: v.jurisdiction, synthetic: v.synthetic }, 'visit_missed', await officersAt(t, Math.max(1, f.level), at), v.id + ':missed',
          { subject: v, title: `Follow-up visit ${v.number} missed`, body: `For red flag ${v.flagNumber}.` });
        return true;
      });
      if (done) missed++;
    }
    return { overdue, missed };
  }

  const stepList = async (f: OvFlag) => (await store.find('ovRemediations', { flagId: f.id }, 200)).sort((a, b) => a.seq - b.seq);
  const today = (op: Operation) => istDay(op.at);

  return {
    scanTemple,
    // ---- Scan on request (Ministry officer, for temples in scope) and the background sweep. ----
    async scan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.scan');
      const scope = scopeOf(op, [P.act, P.close]);
      if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
      const one = body.temple === undefined || body.temple === '' ? null : await temple404(op, body.temple);
      const temples = (one ? [one] : await options.registry.list(scope)).filter(t => inScope(scope, t));
      if (one && !inScope(scope, one)) return refuse(op, 'permission_denied', 403, templePlace(one), one.id);
      const total = { temples: 0, skipped: 0, raised: 0, updated: 0, suppressed: 0, cleared: 0, autoClosed: 0 };
      for (const t of temples) {
        if (!minCan(op, P.act, t)) { total.skipped++; continue; }
        const m = await store.get('modules', t.id + '|oversight');
        if (m?.state !== 'active') { total.skipped++; continue; }
        if (ctx.production && !(await settingsOf(t)).productionReady) { total.skipped++; continue; }
        const r = await scanTemple(t, op.at);
        total.temples++; total.raised += r.raised; total.updated += r.updated; total.suppressed += r.suppressed; total.cleared += r.cleared; total.autoClosed += r.autoClosed;
        await store.record(event(op, 'allowed', templePlace(t), t.id, { ...r }, 'oversight.scan.temple'));
      }
      await store.record(event(op, 'allowed', { id: scope.stateScope, jurisdiction: scope.jurisdiction }, scope.stateScope, { ...total, scopeJurisdiction: scope.jurisdiction ?? 'state' }));
      return total;
    },
    async sweep() {
      const at = core.clock();
      let temples = 0, raised = 0, cleared = 0;
      for (const m of await store.find('modules', { module: 'oversight', state: 'active' }, 5000)) {
        const t = await templeOf(m.templeId); if (!t) continue;
        if (ctx.production && !(await settingsOf(t)).productionReady) continue;
        const r = await scanTemple(t, at).catch(error => { if (error instanceof Refusal) return null; throw error; });
        if (r) { temples++; raised += r.raised; cleared += r.cleared + r.autoClosed; }
      }
      const escalated = await escalateDue(at);
      return { temples, raised, cleared, escalated, ...(await followUpDue(at)) };
    },

    // ---- Temple response (OV-3): the executive officer answers, optionally with a remediation plan. ----
    async respond(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.flag.respond');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      if (!core.can(op, P.respond, place)) return refuse(op, ctx.reasonFor(op, [P.respond], place), 403, place, doc.id);
      await gate(op, templeRec(doc), place);
      const answer = text(body.text, 10, 2000);
      const s0 = (await settingsOf(doc)).settings;
      const plan = parseSteps(body.remediation, s0, today(op));
      if (!answer) return refuse(op, 'response_required', 400, place, doc.id);
      if ('error' in plan) return refuse(op, plan.error, 400, place, doc.id);
      const requestKey = requestKeyOf(body);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        const last = f.responses.at(-1);
        if (f.status === 'responded' && last?.by === op.actor.personId && last.text === answer) return { flag: f, remediations: await stepList(f), replayed: true };
        if (f.status !== 'open') throw new Refusal('flag_not_open', 409, { status: f.status });
        await activeIn(tx, f.institution);
        if (plan.steps.length && !requestKey) throw new Refusal('request_key_required', 400);
        const at = tx.now().toISOString();
        const made = await createSteps(tx, f, plan.steps, op.actor.personId, role(op), 0, at, 'resp:' + (requestKey ?? f.id), !!f.synthetic);
        const next = await bump(tx, 'ovFlags', f, { status: 'responded', responses: [...f.responses, { by: op.actor.personId, role: role(op), at, level: f.level, text: answer }], remediationIds: [...f.remediationIds, ...made.map(r => r.id)] },
          entry(op.actor.personId, at, 'responded', { steps: made.length }));
        await tx.append(event(op, 'allowed', place, f.id, { ...flagFacts(f), late: today(op) > f.responseDueOn, steps: made.length, responseChars: answer.length }));
        for (const r of made) await tx.append(event(op, 'allowed', place, r.id, { ...remFacts(r), dueOn: r.dueOn }, 'oversight.remediation.plan'));
        const t = (await templeOf(f.institution))!;
        await notify(tx, s0, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'flag_responded', await officersAt(t, Math.max(1, f.level), tx.now()), f.id + ':responded:' + next.responses.length,
          { subject: f, title: `Red flag ${f.number}: temple has responded`, body: `${flagLabel(f)}. Review the response.` });
        return { flag: next, remediations: [...await stepList(next)], replayed: false };
      });
    },
    // ---- Officers (district or state) act within their scope. ----
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.flag.acknowledge');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const place = templePlace(doc);
      await gate(op, templeRec(doc), place);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        if (f.acknowledgements.some(a => a.by === op.actor.personId)) return { flag: f, replayed: true };
        if (!f.live) throw new Refusal('flag_closed', 409, { status: f.status });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'ovFlags', f, { acknowledgements: [...f.acknowledgements, { by: op.actor.personId, role: role(op), at, level: officerLevel(op) }] }, entry(op.actor.personId, at, 'acknowledged', { level: officerLevel(op) }));
        await tx.append(event(op, 'allowed', place, f.id, { ...flagFacts(f), officerLevel: officerLevel(op) }));
        return { flag: next, replayed: false };
      });
    },
    async escalate(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.flag.escalate');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const place = templePlace(doc), s = (await gate(op, templeRec(doc), place)).settings;
      const note = text(body.note, 5, 300);
      if (!note) return refuse(op, 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        if (!f.live) throw new Refusal('flag_closed', 409, { status: f.status });
        if (f.level >= 2) throw new Refusal('already_at_top_level', 409);
        await activeIn(tx, f.institution);
        return { flag: await moveUp(tx, f, s, tx.now(), { reason: 'manual', by: op.actor.personId, note }) };
      });
    },
    async returnResponse(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.flag.return');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const place = templePlace(doc), s = (await gate(op, templeRec(doc), place)).settings;
      const note = text(body.note, 5, 500);
      if (!note) return refuse(op, 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        if (f.status !== 'responded') throw new Refusal('flag_not_responded', 409, { status: f.status });
        const at = tx.now().toISOString(), t = (await templeOf(f.institution))!;
        const next = await bump(tx, 'ovFlags', f, { status: 'open', levelSince: at, responseDueOn: addDays(istDay(tx.now()), s.returnRespondDays), returns: [...f.returns, { by: op.actor.personId, role: role(op), at, note }] },
          entry(op.actor.personId, at, 'returned'));
        await tx.append(event(op, 'allowed', place, f.id, { ...flagFacts(f), noteChars: note.length }));
        await notify(tx, s, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'flag_returned', await templeHolders(t, P.respond, tx.now()), f.id + ':returned:' + next.returns.length,
          { subject: f, title: `Red flag ${f.number}: response returned`, body: `Answer again by ${next.responseDueOn}.` });
        return { flag: next };
      });
    },
    // ---- Remediation: set by an officer, reported by the temple. ----
    async setRemediation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.remediation.set');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const place = templePlace(doc), s = (await gate(op, templeRec(doc), place)).settings;
      const plan = parseSteps(body.steps, s, today(op)), requestKey = requestKeyOf(body);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, doc.id);
      if ('error' in plan || !plan.steps.length) return refuse(op, 'error' in plan ? plan.error : 'steps_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        const [seen] = await tx.find('ovRemediations', { institution: f.institution, requestKey: `set:${requestKey}:0` });
        if (seen) { if (seen.createdBy !== op.actor.personId || seen.flagId !== f.id) throw new Refusal('request_key_reused', 409); return { flag: f, remediations: await stepList(f), replayed: true }; }
        if (!f.live) throw new Refusal('flag_closed', 409, { status: f.status });
        await activeIn(tx, f.institution);
        const at = tx.now().toISOString(), t = (await templeOf(f.institution))!;
        const made = await createSteps(tx, f, plan.steps, op.actor.personId, role(op), officerLevel(op), at, 'set:' + requestKey, !!f.synthetic);
        const next = await bump(tx, 'ovFlags', f, { remediationIds: [...f.remediationIds, ...made.map(r => r.id)] }, entry(op.actor.personId, at, 'remediation_set', { steps: made.length }));
        for (const r of made) await tx.append(event(op, 'allowed', place, r.id, { ...remFacts(r), dueOn: r.dueOn }, 'oversight.remediation.set'));
        await notify(tx, s, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'remediation_set', await templeHolders(t, P.respond, tx.now()), f.id + ':set:' + requestKey,
          { subject: f, title: `Red flag ${f.number}: ${made.length} remediation step(s) set`, body: `Report each step when done.` });
        return { flag: next, remediations: await stepList(next), replayed: false };
      });
    },
    async reportRemediation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.remediation.report');
      const { doc, ref } = await load('ovRemediations', body.remediation);
      if (!doc) return refuse(op, 'remediation_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      if (!core.can(op, P.respond, place)) return refuse(op, ctx.reasonFor(op, [P.respond], place), 403, place, doc.id);
      await gate(op, templeRec(doc), place);
      const report = text(body.text, 10, 1000);
      if (!report) return refuse(op, 'report_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const r = (await tx.get('ovRemediations', doc.id))!;
        const last = r.reports.at(-1);
        if (r.status === 'reported' && last?.by === op.actor.personId && last.text === report) return { remediation: r, replayed: true };
        if (r.status !== 'open') throw new Refusal('remediation_not_open', 409, { status: r.status });
        await activeIn(tx, r.institution);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'ovRemediations', r, { status: 'reported', reports: [...r.reports, { by: op.actor.personId, role: role(op), at, text: report }] }, entry(op.actor.personId, at, 'reported'));
        await tx.append(event(op, 'allowed', place, r.id, { ...remFacts(r), late: today(op) > r.dueOn, reportChars: report.length }));
        return { remediation: next, replayed: false };
      });
    },

    // ---- Follow-up inspection visits (OV-7). ----
    async scheduleVisit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.visit.schedule');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      if (!minCan(op, P.act, doc)) return refuse(op, 'permission_denied', 403, templePlace(doc), doc.id);
      const place = templePlace(doc), s = (await gate(op, templeRec(doc), place)).settings, day = today(op);
      const requestKey = requestKeyOf(body);
      const on = typeof body.scheduledOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.scheduledOn) ? body.scheduledOn : null;
      const inspector = typeof body.inspector === 'string' && /^[A-Za-z0-9._:@-]{3,80}$/.test(body.inspector) ? body.inspector : null;
      const invalid = !requestKey ? 'request_key_required' : !on || on < day || on > addDays(day, s.visitMaxLeadDays) ? 'invalid_visit_date' : !inspector ? 'inspector_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      const t = (await templeOf(doc.institution))!;
      if (!(await ministryHolders(t, P.inspect, op.at, 1)).includes(inspector!)) return refuse(op, 'inspector_not_eligible', 400, place, doc.id);
      const wanted = Array.isArray(body.remediations) ? body.remediations.filter((x): x is string => typeof x === 'string') : typeof body.remediations === 'string' && body.remediations ? body.remediations.split(',') : [];
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        const [seen] = await tx.find('ovVisits', { institution: f.institution, requestKey: requestKey! });
        if (seen) { if (seen.scheduledBy !== op.actor.personId || seen.flagId !== f.id || seen.inspector !== inspector) throw new Refusal('request_key_reused', 409); return { visit: seen, flag: f, replayed: true }; }
        if (!f.live) throw new Refusal('flag_closed', 409, { status: f.status });
        await activeIn(tx, f.institution);
        const steps = (await tx.find('ovRemediations', { flagId: f.id })).filter(r => r.status !== 'verified');
        const chosen = wanted.length ? steps.filter(r => wanted.includes(r.id) || wanted.includes(r.number)) : steps;
        if (wanted.length && chosen.length !== wanted.length) throw new Refusal('remediation_not_found', 400);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, f.institution, 'VST', t.registryCode);
        const visit: OvVisit = { id: randomUUID(), number, seq, institution: f.institution, jurisdiction: f.jurisdiction, stateScope: f.stateScope, flagId: f.id, flagNumber: f.number, requestKey: requestKey!,
          scheduledOn: on!, inspector: inspector!, remediationIds: chosen.map(r => r.id), status: 'scheduled', scheduledBy: op.actor.personId, scheduledAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'scheduled', { scheduledOn: on! })], ...synthetic(op) };
        if (await tx.insert('ovVisits', visit) === 'duplicate') throw new Refusal('request_key_reused', 409);
        const next = await bump(tx, 'ovFlags', f, { visitIds: [...f.visitIds, visit.id] }, entry(op.actor.personId, at, 'visit_scheduled', { scheduledOn: on! }));
        await tx.append(event(op, 'allowed', place, visit.id, { ...visitFacts(visit), scheduledOn: on!, steps: chosen.length, inspector: inspector! }));
        await notify(tx, s, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'visit_scheduled', [inspector!, ...await templeHolders(t, P.respond, tx.now())], visit.id + ':scheduled',
          { subject: visit, title: `Follow-up visit ${number} on ${on}`, body: `For red flag ${f.number}.` });
        return { visit, flag: next, replayed: false };
      });
    },
    async recordVisit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.visit.record');
      const { doc, ref } = await load('ovVisits', body.visit);
      if (!doc) return refuse(op, 'visit_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      if (!minCan(op, P.inspect, doc)) return refuse(op, 'permission_denied', 403, place, doc.id);
      if (doc.inspector !== op.actor.personId) return refuse(op, 'visit_inspector_mismatch', 403, place, doc.id);
      const s = (await gate(op, templeRec(doc), place)).settings;
      const outcome = body.outcome === 'satisfactory' || body.outcome === 'partial' || body.outcome === 'unsatisfactory' ? body.outcome : null;
      const note = text(body.note, 10, 1000);
      const results: { remediation: string; result: 'verified' | 'returned'; note: string }[] = [];
      for (const r of linesOf(body.results)) {
        const [rem, res, n] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.remediation, r.result, r.note];
        const nt = text(n, 5, 300);
        if (typeof rem !== 'string' || !(res === 'verified' || res === 'returned') || !nt) return refuse(op, 'invalid_results', 400, place, doc.id);
        results.push({ remediation: rem, result: res, note: nt });
      }
      const invalid = !outcome ? 'invalid_outcome' : !note ? 'note_required' : istDay(op.at) < doc.scheduledOn ? 'visit_not_yet_due' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      return guarded(op, place, doc.id, async tx => {
        const v = (await tx.get('ovVisits', doc.id))!;
        if (v.status === 'done' && v.recordedBy === op.actor.personId && v.outcome === outcome && v.note === note) return { visit: v, replayed: true };
        if (v.status !== 'scheduled' && v.status !== 'missed') throw new Refusal('visit_not_open', 409, { status: v.status });
        const f = (await tx.get('ovFlags', v.flagId))!;
        await activeIn(tx, v.institution);
        const steps = new Map<string, OvRemediation>();
        for (const id of v.remediationIds) { const r = await tx.get('ovRemediations', id); if (r) steps.set(id, r); }
        const chosen: { r: OvRemediation; result: 'verified' | 'returned'; note: string }[] = [];
        for (const res of results) {
          const r = [...steps.values()].find(x => x.id === res.remediation || x.number === res.remediation);
          if (!r) throw new Refusal('remediation_not_in_visit', 400);
          if (r.status === 'verified') throw new Refusal('remediation_already_verified', 409);
          if (res.result === 'verified' && r.status !== 'reported') throw new Refusal('remediation_not_reported', 409, { remediation: r.number });
          if (s.verifierDiffersFromCreator && res.result === 'verified' && r.createdBy === op.actor.personId) throw new Refusal('verifier_not_independent', 403);
          chosen.push({ r, result: res.result, note: res.note });
        }
        if (v.remediationIds.length && chosen.length !== v.remediationIds.length) throw new Refusal('result_required_for_every_step', 400);
        if (outcome === 'satisfactory' && chosen.some(c => c.result === 'returned')) throw new Refusal('outcome_inconsistent', 400);
        if (outcome === 'unsatisfactory' && chosen.length && !chosen.some(c => c.result === 'returned')) throw new Refusal('outcome_inconsistent', 400);
        const at = tx.now().toISOString();
        for (const c of chosen) {
          if (c.result === 'verified') await bump(tx, 'ovRemediations', c.r, { status: 'verified', verification: { by: op.actor.personId, role: role(op), at, note: c.note, visitId: v.id } }, entry(op.actor.personId, at, 'verified'));
          else await bump(tx, 'ovRemediations', c.r, { status: 'open', dueOn: addDays(istDay(tx.now()), s.remediationDays), returns: [...c.r.returns, { by: op.actor.personId, role: role(op), at, note: c.note, visitId: v.id }] }, entry(op.actor.personId, at, 'returned'));
          await tx.append(event(op, 'allowed', place, c.r.id, { ...remFacts(c.r), result: c.result, visit: v.number }, c.result === 'verified' ? 'oversight.remediation.verify' : 'oversight.remediation.return'));
        }
        const next = await bump(tx, 'ovVisits', v, { status: 'done', outcome: outcome!, note: note!, recordedBy: op.actor.personId, recordedAt: at, results: chosen.map(c => ({ remediation: c.r.id, result: c.result })) }, entry(op.actor.personId, at, 'recorded', { outcome: outcome! }));
        await tx.append(event(op, 'allowed', place, v.id, { ...visitFacts(v), outcome: outcome!, verified: chosen.filter(c => c.result === 'verified').length, returned: chosen.filter(c => c.result === 'returned').length, late: v.status === 'missed' }));
        let flag = f;
        if (chosen.some(c => c.result === 'returned') && f.live) {
          flag = await bump(tx, 'ovFlags', f, { status: 'open', levelSince: at, responseDueOn: addDays(istDay(tx.now()), s.returnRespondDays) }, entry(op.actor.personId, at, 'reopened_by_visit', { visit: v.number }));
        }
        if (outcome === 'unsatisfactory' && s.unsatisfactoryVisitEscalates && flag.live && flag.level < 2) flag = await moveUp(tx, flag, s, tx.now(), { reason: 'manual', by: op.actor.personId, note: 'Unsatisfactory follow-up visit ' + v.number });
        return { visit: next, flag, replayed: false };
      });
    },

    // ---- Closure (OV-6): an officer with the closing power under an authority instrument, who is not the person who answered. ----
    async close(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.flag.close');
      const { doc, ref } = await load('ovFlags', body.flag);
      if (!doc) return refuse(op, 'flag_not_found', 404, undefined, ref);
      const place = templePlace(doc), s0 = (await settingsOf(doc)).settings;
      const responder = s0.closerDiffersFromResponder ? lastResponder(doc) ?? 'oversight:none' : 'oversight:none';
      const authority = minCan(op, P.close, doc, { initiatorPersonId: responder, amountMinor: 0 });
      if (!authority) {
        if (minCan(op, P.close, doc, { initiatorPersonId: 'lookup:other', amountMinor: 0 })) return refuse(op, 'closer_not_independent', 403, place, doc.id);
        return refuse(op, 'permission_denied', 403, place, doc.id);
      }
      const s = (await gate(op, templeRec(doc), place)).settings;
      const outcome = body.outcome === 'resolved' || body.outcome === 'dismissed' ? body.outcome : null, note = text(body.note, 10, 1000);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const f = (await tx.get('ovFlags', doc.id))!;
        if (!f.live) {
          if (f.closure?.by === op.actor.personId && f.closure.outcome === outcome) return { flag: f, replayed: true };
          throw new Refusal('flag_closed', 409, { status: f.status });
        }
        if (outcome === 'resolved' && f.status !== 'responded' && !f.clearedAt) throw new Refusal('flag_not_responded', 409, { status: f.status });
        if (s.closeNeedsVerifiedRemediation) {
          const open = (await tx.find('ovRemediations', { flagId: f.id })).filter(r => r.status !== 'verified');
          if (open.length) throw new Refusal('remediation_unverified', 409, { steps: open.map(r => r.number).join(',') });
        }
        await activeIn(tx, f.institution);
        const at = tx.now().toISOString(), t = (await templeOf(f.institution))!;
        const next = await bump(tx, 'ovFlags', f, { status: outcome === 'resolved' ? 'closed' : 'dismissed',
          closure: { by: op.actor.personId, role: role(op), at, outcome: outcome!, note: note!, ...(authority.authorityReference ? { authorityReference: authority.authorityReference } : {}) } }, entry(op.actor.personId, at, outcome === 'resolved' ? 'closed' : 'dismissed'), ['live']);
        await tx.append(event(op, 'allowed', place, f.id, { ...flagFacts(f), outcome: outcome!, answeredBy: lastResponder(f) ?? 'none', noteChars: note!.length, ...(authority.authorityReference ? { authorityReference: redactText(authority.authorityReference) } : {}) }));
        await notify(tx, s, { institution: f.institution, jurisdiction: f.jurisdiction, synthetic: f.synthetic }, 'flag_closed', await templeHolders(t, P.respond, tx.now()), f.id + ':closed',
          { subject: f, title: `Red flag ${f.number} ${outcome === 'resolved' ? 'closed' : 'dismissed'}`, body: flagLabel(f) });
        return { flag: next, replayed: false };
      });
    },
    // ---- Inbox: notifications of this module for the signed-in person. ----
    async inbox(session: string) {
      const op = await operation(session, 'oversight.notifications.read');
      if (!op.actor.assignment) return refuse(op, 'assignment_required', 403);
      const mine = (await store.find('ritualNotifications', { recipient: op.actor.personId, channel: 'in-app', module: 'oversight' }, 500)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      return { notifications: mine, unread: mine.filter(n => !n.readAt).length };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'oversight.notifications.mark');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.recipient !== op.actor.personId || n.module !== 'oversight') return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', { id: n.institution, jurisdiction: n.jurisdiction }, n.id, { notification: n.id, kind: n.kind }, 'oversight.notification.read')); });
      return { notification: { ...n, readAt } };
    },
    stepList, fingerprint, ministryPlace, viewerOf, readAs,
  };
}
export type Oversight = ReturnType<typeof makeOversight>;
