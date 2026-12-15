// Governance, government cases and court orders (module 13): the department's case files about a temple, the court orders register with its
// directions, and compliance tracking; temple governing bodies, inspections and audit findings are in src/governance-bodies.ts on the same
// context.
//
//   case:   draft (secretariat, docket) ──► routed to a reviewer ──► reviewed (findings, recommendation) ──► [parishat advice: votes to quorum]
//           ──► decided by an officer with decision power and an authority instrument (never the drafter; never the reviewer when GV-3 says so):
//           a numbered order, its directions with deadlines, and the effect of its kind (committee constituted, administrator appointed,
//           resolution sanctioned or refused) ──► directions complied with and verified.
//   court order: recorded with its directions ──► stayed / modified / vacated / disposed by later orders (a stay pauses deadlines) ──►
//           each direction reported by whoever owns it (temple or department) ──► verified by a docket officer, or returned.
// Every officer action is case-bound: the officer's Identity & Access assignment must carry the record's docket as its case reference
// (src/roles.ts), hold the temple's jurisdiction when it is jurisdiction-bound, and decisions need a current authority instrument. Rules are
// GV-1 … GV-12 (src/governance-policy.ts) for the temple's district; in production every write is refused until the department has decided
// all of them. Every allowed and refused action writes an evidence event on the shared chain (forwarded through the outbox to the mart).
import { forLine } from './approval-line.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { caseKindLabels, governancePending, governancePolicy, governanceSettings } from './governance-policy.ts';
import type { GovernanceSettings } from './governance-policy.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { GovCase, GovCourtOrder, GovDirection, GovRequest, HistoryEntry, HospitalityStore, HospitalityTx, Kind, Kinds, RitualNotification } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';

export type GovernanceWorkforce = (institution: string) => Promise<(Pick<Account, 'personId' | 'enabled' | 'assignments'> & { id?: string })[]>;
export type GovernanceOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; workforce?: GovernanceWorkforce; delivery?: unknown };
type GovKind = 'staffOrg' | 'staffDelegations' | 'staffWorkers' | 'staffShifts' | 'staffAttendance' | 'staffPayroll' | 'staffBudgets' | 'labourBudgets' | 'labourEngagements' | 'govCases' | 'govCourtOrders' | 'govDirections' | 'govCommittees' | 'govAppointments' | 'govResolutions' | 'govMeetings' | 'govInspections' | 'govFindings';

const P = governancePolicy.permissions;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });
const docketPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,63}$/;
const personPattern = /^[A-Za-z0-9._:@-]{3,80}$/;
const courtCasePattern = /^[A-Za-z0-9][A-Za-z0-9 ./()-]{2,39}$/;
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
export const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
const systemActor = 'system:governance';
const caseKinds = new Map(caseKindLabels);
export const intOf = (v: unknown, digits = 4) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && new RegExp(`^\\d{1,${digits}}$`).test(v.trim()) ? Number(v.trim()) : null;
export const linesOf = (raw: unknown): Record<string, unknown>[] => Array.isArray(raw) ? raw.filter(x => x && typeof x === 'object') as Record<string, unknown>[]
  : typeof raw === 'string' ? raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => ({ line: l })) : [];
// The effective deadline of a direction: its due date moved by the days it spent paused under a stay.
export const effectiveDue = (d: Pick<GovDirection, 'dueOn' | 'pausedDays'>) => addDays(d.dueOn, d.pausedDays);
export const directionOverdue = (d: Pick<GovDirection, 'dueOn' | 'pausedDays' | 'status' | 'paused'>, today: string) => d.status === 'open' && !d.paused && effectiveDue(d) < today;

// Directions from form text ("text | days | owner" per line; days default to GV-5, owner temple or ministry) or a list of objects.
export function parseDirections(raw: unknown, s: GovernanceSettings, today: string): { directions: { text: string; owner: 'temple' | 'ministry'; dueOn: string }[] } | { error: string } {
  const out: { text: string; owner: 'temple' | 'ministry'; dueOn: string }[] = [];
  for (const r of linesOf(raw)) {
    const [t, days, owner] = typeof r.line === 'string' ? r.line.split(/\s*\|\s*/) : [r.text, r.days, r.owner];
    const body = text(t, 5, 300);
    const n = days === undefined || days === '' ? s.defaultComplianceDays : intOf(days, 3);
    const who = owner === undefined || owner === '' ? 'temple' : owner === 'temple' || owner === 'ministry' ? owner : null;
    if (!body || n === null || n < 1 || n > 365 || !who) return { error: 'invalid_direction' };
    out.push({ text: body, owner: who, dueOn: addDays(today, n) });
  }
  if (out.length > 20) return { error: 'too_many_directions' };
  return { directions: out };
}

export function makeGovernanceContext(store: HospitalityStore, access: FundAccess, options: GovernanceOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, readAs, reasonFor } = core;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(governanceSettings(approved.filter(v => v.rule.startsWith('GV-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const policyRef = (s: Effective) => ({ version: s.policy.version, source: s.policy.source });
  const templePlace = (t: Pick<TempleRecord, 'id' | 'jurisdiction'> | { institution: string; jurisdiction?: string }): Place =>
    'institution' in t ? { id: t.institution, jurisdiction: t.jurisdiction } : { id: t.id, jurisdiction: t.jurisdiction };
  const ministryPlace = (t: { stateScope: string; jurisdiction: string }): Place => ({ id: t.stateScope, jurisdiction: t.jurisdiction });
  const templeOf = async (institution: string) => options.registry.temple(institution);
  // Production gate (GV-1 … GV-12): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'governance_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const activeIn = (tx: HospitalityTx, templeId: string) => core.activeIn(tx, templeId, 'governance');

  // ---- Officer decisions (Ministry, case-bound): the record's docket is the case reference; decisions carry the initiator. ----
  const officerDecision = (op: Operation, permission: string, rec: { stateScope: string; jurisdiction: string; docket: string }, initiator?: string) =>
    core.decide(op, permission, ministryPlace(rec), { caseId: rec.docket, ...(initiator ? { initiatorPersonId: initiator, amountMinor: 0 } : {}) });
  async function requireOfficer(op: Operation, permission: string, rec: { institution: string; stateScope: string; jurisdiction: string; docket: string }, record?: string, initiator?: string) {
    const decision = officerDecision(op, permission, rec, initiator);
    if (decision) return decision;
    const a = op.actor.assignment;
    const own = templePlace(rec);
    if (a && assignmentWorkspace(a.role) === 'ministry' && grantedPermissions(a).includes(permission) && a.institution === rec.stateScope && (!a.jurisdiction || a.jurisdiction === rec.jurisdiction)) {
      // In scope, holding the power: refused for the docket binding or for independence (the initiator is this person, or no instrument).
      if (a.caseId !== rec.docket) return refuse(op, 'docket_not_assigned', 403, own, record);
      if (initiator && initiator === op.actor.personId) return refuse(op, 'decider_not_independent', 403, own, record);
      return refuse(op, 'authority_required', 403, own, record);
    }
    return refuse(op, reasonFor(op, [permission], own), 403, own, record);
  }
  // Ministry read scope of the acting assignment (state and, when set, district) for oversight readers and case officers.
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => [...P.ministry, ...P.officer, P.inspect, P.recommend].includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  const inScope = (scope: RegistryScope | null, t: { stateScope: string; jurisdiction: string }) => !!scope && scope.stateScope === t.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction);
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => inScope(scope, t)) };
  }
  // A Ministry officer on the record's docket (any officer power), read-only check.
  const onDocket = (op: Operation, rec: { stateScope: string; jurisdiction: string; docket: string }) =>
    P.officer.some(p => !!core.decide(op, p, ministryPlace(rec), { caseId: rec.docket, ...readAs(op) }));
  // Temple-side readers (own temple): the case-bound reads use the assignment's own case reference.
  const readExtra = (op: Operation) => ({ ...readAs(op), caseId: op.actor.assignment?.caseId });
  const templeReader = (op: Operation, place: Place) => P.read.some(p => core.can(op, p, place, readExtra(op)));
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await templeOf(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, P.read) : 'assignment_required', 403);
    const place = templePlace(temple);
    if (!templeReader(op, place)) return refuse(op, reasonFor(op, P.read, place), 403, place, temple.id);
    return { temple, place };
  }
  // Who may see a record about a temple: its own temple's readers, Ministry readers whose scope covers it, and officers on its docket.
  type Viewer = { kind: 'temple'; place: Place } | { kind: 'ministry'; officer: boolean };
  async function viewerOf(op: Operation, rec: { institution: string; jurisdiction: string; stateScope: string; docket?: string }, record: string): Promise<Viewer> {
    const a = op.actor.assignment;
    const place = templePlace(rec);
    if (a && assignmentWorkspace(a.role) === 'temple') {
      if (a.institution === rec.institution && templeReader(op, place)) return { kind: 'temple', place };
      return refuse(op, reasonFor(op, P.read, place), 403, place, record);
    }
    if (inScope(ministryScope(op), rec)) return { kind: 'ministry', officer: !!rec.docket && onDocket(op, { ...rec, docket: rec.docket }) };
    return refuse(op, 'permission_denied', 403, place, record);
  }

  // ---- People: Ministry officers on a docket (workforce of the state scope), temple holders of a permission (workforce of the temple). ----
  async function officersOf(t: { stateScope: string; jurisdiction: string }, docket: string, permission: string, at: Date, initiator = 'lookup:other') {
    const staff = options.workforce ? await options.workforce(t.stateScope) : [];
    const out = new Map<string, { personId: string; role: string; assignmentId: string }>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== t.stateScope || !current(a, at) || assignmentWorkspace(a.role) !== 'ministry') continue;
        if (roleDecision(a, permission, { institution: t.stateScope, jurisdiction: t.jurisdiction, caseId: docket, initiatorPersonId: initiator, amountMinor: 0 }, account.personId, at)) {
          if (!out.has(account.personId)) out.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id });
        }
      }
    }
    return [...out.values()].sort((x, y) => x.personId.localeCompare(y.personId));
  }
  async function stateOfficers(t: { stateScope: string }, at: Date) {
    const staff = options.workforce ? await options.workforce(t.stateScope) : [];
    return [...new Set(staff.filter(acc => acc.enabled && acc.assignments.some(a => a.institution === t.stateScope && !a.jurisdiction && current(a, at) && assignmentWorkspace(a.role) === 'ministry'
      && grantedPermissions(a).includes('oversight.state.read'))).map(acc => acc.personId))].sort();
  }
  async function templeHolders(t: { id: string; jurisdiction: string }, permission: string, at: Date, caseId?: string) {
    const staff = options.workforce ? await options.workforce(t.id) : [];
    const out = new Map<string, { personId: string; role: string; assignmentId: string; caseId?: string }>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== t.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        if (roleDecision(a, permission, { institution: t.id, jurisdiction: t.jurisdiction, ...(caseId ? { caseId } : a.caseId ? { caseId: a.caseId } : {}), initiatorPersonId: 'lookup:other', amountMinor: 0 }, account.personId, at)) {
          if (!out.has(account.personId)) out.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id, ...(a.caseId ? { caseId: a.caseId } : {}) });
        }
      }
    }
    return [...out.values()].sort((x, y) => x.personId.localeCompare(y.personId));
  }
  const officersOfTemple = async (t: { id: string; jurisdiction: string }, at: Date) => (await templeHolders(t, P.comply, at)).map(x => x.personId);

  // ---- Notifications (GV-12): created in the change's own transaction, one per recipient, channel and change (unique dedupe key); delivered by
  // the shared notification store and adapter (src/rituals.ts deliver). ----
  const channelsFor = (s: GovernanceSettings) => s.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery)) as ('in-app' | 'sms')[];
  async function notify(tx: HospitalityTx, s: GovernanceSettings, base: { institution: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; subject?: { id: string; number: string } }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    const at = tx.now().toISOString();
    let created = 0;
    for (const recipient of [...new Set(recipients)]) for (const channel of channelsFor(s)) {
      const n: RitualNotification = { id: randomUUID(), dedupeKey: ['governance', kind, tag, recipient, channel].join(':'), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
        recipient, kind, channel, module: 'governance', ...(content.subject ? { subjectId: content.subject.id, subjectNumber: content.subject.number } : {}), title: content.title, body: content.body,
        status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds,
        ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}), ...(base.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('ritualNotifications', n) === 'saved') created++;
    }
    return created;
  }

  // ---- Records: numbers, version-fenced updates, request-key replays, evidence. ----
  async function numberFor(tx: HospitalityTx, scope: string, series: string, prefix?: string) {
    const seq = await tx.nextNumber(scope, 'GOV-' + series);
    return { seq, number: `${prefix ?? scope}/${series}/${String(seq).padStart(6, '0')}` };
  }
  async function bump<K extends GovKind>(tx: HospitalityTx, kind: K, doc: Kinds[K] & { id: string; version: number; history: HistoryEntry[] }, set: Partial<Kinds[K]>, history: HistoryEntry | null, unset?: string[]) {
    const next = { ...set, version: doc.version + 1, ...(history ? { history: [...doc.history, history] } : {}) } as Partial<Kinds[K]>;
    if (!await tx.update(kind as Kind, doc.id, { version: doc.version }, next as never, unset)) throw new Retry();
    return { ...doc, ...next } as Kinds[K];
  }
  async function load<K extends GovKind>(kind: K, id: unknown): Promise<{ doc: Kinds[K] | null; ref: string | undefined }> {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind as Kind, id) as Kinds[K] | null : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  // A retried request against a case: the same key, action, content and person replays; any other use of the key is refused.
  function replayOf(r: { requests: GovRequest[]; number: string }, key: string | null, action: string, print: string, by: string) {
    if (!key) return false;
    const seen = r.requests.find(x => x.key === key);
    if (!seen) return false;
    if (seen.action !== action || seen.fingerprint !== print || seen.by !== by) throw new Refusal('request_key_reused', 409, { record: r.number });
    return true;
  }
  const requestKeyOf = (body: Record<string, unknown>) => typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);
  const synthetic = core.synthetic;
  const role = (op: Operation) => op.actor.assignment?.role ?? 'unknown';
  const temple404 = async (op: Operation, id: unknown) => {
    const t = typeof id === 'string' && /^[a-z0-9-]{3,64}$/.test(id) ? await templeOf(id) : null;
    return t ?? refuse(op, 'temple_not_found', 404);
  };

  // ---- Directions: created by a court order or a case decision, inside its transaction. ----
  async function createDirections(tx: HospitalityTx, rec: { institution: string; jurisdiction: string; stateScope: string; docket: string; synthetic?: boolean },
    source: { kind: GovDirection['source']; id: string; number: string }, list: { text: string; owner: 'temple' | 'ministry'; dueOn: string }[], by: string, at: string, startIndex = 0) {
    const out: GovDirection[] = [];
    for (const [i, d] of list.entries()) {
      const dir: GovDirection = { id: randomUUID(), number: `${source.number}/D${startIndex + i + 1}`, institution: rec.institution, jurisdiction: rec.jurisdiction, stateScope: rec.stateScope,
        docket: rec.docket, source: source.kind, sourceId: source.id, sourceNumber: source.number, text: d.text, owner: d.owner, dueOn: d.dueOn, status: 'open', pausedDays: 0,
        reports: [], verifications: [], escalation: 0, version: 1, history: [entry(by, at, 'issued', { dueOn: d.dueOn, owner: d.owner })], ...(rec.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('govDirections', dir) === 'duplicate') throw new Retry();
      out.push(dir);
    }
    return out;
  }

  return { access, core, store, options, production, settingsOf, policyRef, templePlace, ministryPlace, templeOf, gate, activeIn, officerDecision, requireOfficer, ministryScope, inScope,
    ministryTemples, onDocket, readExtra, templeReader, myTemple, viewerOf, officersOf, stateOfficers, templeHolders, officersOfTemple, notify, numberFor, bump, load, replayOf,
    requestKeyOf, lineageEvents, systemEvent, synthetic, role, temple404, createDirections, operation, event, refuse, guarded, readAs, reasonFor };
}
export type GovernanceContext = ReturnType<typeof makeGovernanceContext>;

// ======================================================================================================================================
// Government cases, court orders and directions.
// ======================================================================================================================================
export function makeGovernanceCases(ctx: GovernanceContext, hooks: { onDecided?: (tx: HospitalityTx, c: GovCase, body: Record<string, unknown>, s: GovernanceSettings, by: string, at: string) => Promise<Partial<NonNullable<GovCase['decision']>>> } = {}) {
  const { core, store, settingsOf, gate, activeIn, requireOfficer, notify, numberFor, bump, load, replayOf, requestKeyOf, synthetic, role, temple404, createDirections,
    operation, event, refuse, guarded, templePlace, officersOf, officersOfTemple, systemEvent } = ctx;
  const caseFacts = (c: Pick<GovCase, 'id' | 'number' | 'kind' | 'docket'>) => ({ case: c.id, caseNumber: c.number, kind: c.kind, docket: c.docket });
  const orderFacts = (o: Pick<GovCourtOrder, 'id' | 'number' | 'court' | 'courtCaseNumber'>) => ({ courtOrder: o.id, courtOrderNumber: o.number, court: redactText(o.court), courtCaseNumber: redactText(o.courtCaseNumber) });
  const docketOf = (op: Operation) => { const d = op.actor.assignment?.caseId; return d && docketPattern.test(d) ? d : null; };
  const today = (op: Operation) => istDay(op.at);

  // The origin record a case is opened from (same temple, not already linked).
  async function originOf(op: Operation, temple: TempleRecord, raw: unknown, kind: string) {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : typeof raw === 'string' && raw.includes(':') ? { kind: raw.split(':')[0], id: raw.split(':')[1] } : null;
    if (!o || o.kind === undefined || o.kind === '') return null;
    const id = typeof o.id === 'string' && uuidPattern.test(o.id) ? o.id : null;
    const place = templePlace(temple);
    if (!id) return refuse(op, 'invalid_origin', 400, place, temple.id);
    if (o.kind === 'inspection') {
      const x = await store.get('govInspections', id);
      if (!x || x.institution !== temple.id || x.caseId || x.recommendation?.recommendation !== 'open-case') return refuse(op, 'invalid_origin', 409, place, id);
      return { kind: 'inspection' as const, id, number: x.number, version: x.version };
    }
    if (o.kind === 'finding') {
      const x = await store.get('govFindings', id);
      if (!x || x.institution !== temple.id || x.caseId || x.status === 'closed') return refuse(op, 'invalid_origin', 409, place, id);
      return { kind: 'finding' as const, id, number: x.number, version: x.version };
    }
    if (o.kind === 'resolution') {
      const x = await store.get('govResolutions', id);
      if (!x || x.institution !== temple.id || x.status !== 'sanction_required' || x.sanction?.caseId || kind !== 'resolution-sanction') return refuse(op, 'invalid_origin', 409, place, id);
      return { kind: 'resolution' as const, id, number: x.number, version: x.version };
    }
    if (o.kind === 'court-order') {
      const x = await store.get('govCourtOrders', id);
      if (!x || x.institution !== temple.id) return refuse(op, 'invalid_origin', 409, place, id);
      return { kind: 'court-order' as const, id, number: x.number, version: x.version };
    }
    return refuse(op, 'invalid_origin', 400, place, temple.id);
  }

  return {
    // ---- Draft (GV-1): the secretariat opens a case on its own docket about a temple in its scope. ----
    async draft(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.draft');
      const temple = await temple404(op, body.temple);
      const docket = docketOf(op);
      const rec = { institution: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, docket: docket ?? 'none' };
      await requireOfficer(op, P.draft, rec, temple.id);
      const place = templePlace(temple);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = requestKeyOf(body), kind = typeof body.kind === 'string' && s.caseKinds.includes(body.kind) && caseKinds.has(body.kind) ? body.kind : null;
      const subject = text(body.subject, 5, 160), summary = text(body.summary, 10, 2000);
      const invalid = !requestKey ? 'request_key_required' : !kind ? 'invalid_case_kind' : !subject ? 'subject_required' : !summary ? 'summary_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const origin = await originOf(op, temple, body.origin, kind!);
      if (kind === 'resolution-sanction' && origin?.kind !== 'resolution') return refuse(op, 'resolution_required', 400, place, temple.id);
      const print = fingerprint({ temple: temple.id, kind, subject, summary, origin: origin?.id ?? null });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govCases', { institution: temple.id, requestKey });
        if (seen) {
          if (seen.draftedBy !== op.actor.personId || seen.requests[0]?.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { case: seen, replayed: true };
        }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.stateScope, 'GC');
        const c: GovCase = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, templeName: temple.name, docket: docket!, kind: kind!,
          subject: subject!, summary: summary!, ...(origin ? { origin: { kind: origin.kind, id: origin.id, number: origin.number } } : {}), requestKey: requestKey!, status: 'draft',
          draftedBy: op.actor.personId, draftedRole: role(op), draftedAt: at, courtOrderIds: origin?.kind === 'court-order' ? [origin.id] : [],
          requests: [{ key: requestKey!, action: 'draft', fingerprint: print, by: op.actor.personId, at }], version: 1, history: [entry(op.actor.personId, at, 'drafted', { kind: kind! })], ...synthetic(op) };
        if (await tx.insert('govCases', c) === 'duplicate') throw new Retry();
        // Link the origin record to the case (version-fenced: a racing case on the same origin loses).
        if (origin) {
          const kindOf = { inspection: 'govInspections', finding: 'govFindings', resolution: 'govResolutions', 'court-order': 'govCourtOrders' } as const;
          const k = kindOf[origin.kind];
          const doc = await tx.get(k, origin.id) as { id: string; version: number; history: HistoryEntry[]; caseIds?: string[] } | null;
          if (!doc || doc.version !== origin.version) throw new Refusal('origin_changed', 409);
          const set = origin.kind === 'court-order' ? { caseIds: [...(doc.caseIds ?? []), c.id] } : origin.kind === 'resolution' ? { sanction: { caseId: c.id, caseNumber: c.number } } : { caseId: c.id };
          await bump(tx, k, doc as never, set as never, entry(op.actor.personId, at, 'case_opened', { case: c.number }));
        }
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), ...(origin ? { origin: origin.kind, originRecord: origin.id } : {}) }));
        return { case: c, replayed: false };
      });
    },

    // ---- Route (GV-2): to a reviewer bound to the docket with the temple's jurisdiction (not the drafter when GV-2 says so). ----
    async route(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.route');
      const { doc, ref } = await load('govCases', body.case);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      await requireOfficer(op, P.route, doc, doc.id);
      const place = templePlace(doc), s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      const reviewer = typeof body.reviewer === 'string' && personPattern.test(body.reviewer) ? body.reviewer : null;
      const note = text(body.note, 0, 500) ?? '';
      const eligible = reviewer ? (await officersOf(doc, doc.docket, P.review, op.at)).some(o => o.personId === reviewer) : false;
      const invalid = !reviewer ? 'reviewer_required' : !eligible ? 'reviewer_not_eligible' : s.reviewerDiffersFromDrafter && reviewer === doc.draftedBy ? 'reviewer_not_independent' : null;
      if (invalid) return refuse(op, invalid, invalid === 'reviewer_not_independent' ? 403 : 400, place, doc.id, { field: invalid });
      const key = requestKeyOf(body), print = fingerprint({ reviewer, note });
      return guarded(op, place, doc.id, async tx => {
        const c = (await tx.get('govCases', doc.id))!;
        if (replayOf(c, key, 'route', print, op.actor.personId)) return { case: c, replayed: true };
        if (c.status !== 'draft' && c.status !== 'routed') throw new Refusal('case_not_routable', 409, { status: c.status });
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString(), dueOn = addDays(istDay(tx.now()), s.reviewDays);
        const next = await bump(tx, 'govCases', c, { status: 'routed', route: { by: op.actor.personId, at, reviewer: reviewer!, dueOn, note },
          requests: [...c.requests, ...(key ? [{ key, action: 'route', fingerprint: print, by: op.actor.personId, at }] : [])] }, entry(op.actor.personId, at, 'routed', { reviewer: reviewer!, dueOn }));
        await notify(tx, s, c, 'case_routed', [reviewer!], c.id + ':route:' + next.version, { subject: c, title: `Case ${c.number} routed to you for review`, body: `${c.templeName}: ${c.subject}. Review by ${dueOn}.` });
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), reviewer: reviewer!, dueOn, rerouted: c.status === 'routed' }));
        return { case: next, replayed: false };
      });
    },

    // ---- Review (GV-2): the routed reviewer records findings and a recommendation; kinds needing advice go to the parishat (GV-3, GV-4). ----
    async review(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.review');
      const { doc, ref } = await load('govCases', body.case);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      await requireOfficer(op, P.review, doc, doc.id);
      const place = templePlace(doc), s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      if (s.reviewerDiffersFromDrafter && doc.draftedBy === op.actor.personId) return refuse(op, 'reviewer_not_independent', 403, place, doc.id);
      if (doc.route && doc.route.reviewer !== op.actor.personId) return refuse(op, 'not_assigned_reviewer', 403, place, doc.id);
      const findings = text(body.findings, 10, 2000), recommendation = typeof body.recommendation === 'string' && ['approve', 'reject', 'direct', 'no-action'].includes(body.recommendation) ? body.recommendation : null;
      if (!findings || !recommendation) return refuse(op, !findings ? 'findings_required' : 'invalid_recommendation', 400, place, doc.id);
      const key = requestKeyOf(body), print = fingerprint({ findings, recommendation });
      return guarded(op, place, doc.id, async tx => {
        const c = (await tx.get('govCases', doc.id))!;
        if (replayOf(c, key, 'review', print, op.actor.personId)) return { case: c, replayed: true };
        if (c.status !== 'routed') throw new Refusal('case_not_routed', 409, { status: c.status });
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString(), day = istDay(tx.now());
        const needsAdvice = s.adviceKinds.includes(c.kind);
        const next = await bump(tx, 'govCases', c, { status: needsAdvice ? 'advice' : 'reviewed',
          review: { by: op.actor.personId, role: role(op), at, findings: findings!, recommendation: recommendation!, decisionDueOn: addDays(day, s.decisionDays + (needsAdvice ? s.adviceDays : 0)) },
          ...(needsAdvice ? { advice: { requestedBy: op.actor.personId, requestedAt: at, dueOn: addDays(day, s.adviceDays), votes: [] } } : {}),
          requests: [...c.requests, ...(key ? [{ key, action: 'review', fingerprint: print, by: op.actor.personId, at }] : [])] }, entry(op.actor.personId, at, 'reviewed', { recommendation: recommendation!, advice: needsAdvice }));
        if (needsAdvice) {
          const members = (await officersOf(c, c.docket, P.vote, tx.now())).map(m => m.personId).filter(p => p !== c.draftedBy && p !== op.actor.personId);
          await notify(tx, s, c, 'advice_due', members, c.id + ':advice', { subject: c, title: `Advice requested on case ${c.number}`, body: `${c.templeName}: ${c.subject}. Advice by ${addDays(day, s.adviceDays)}.` });
        } else {
          const deciders = (await officersOf(c, c.docket, P.decide, tx.now(), c.draftedBy)).map(m => m.personId).filter(p => p !== c.draftedBy && (!s.deciderDiffersFromReviewer || p !== op.actor.personId));
          await notify(tx, s, c, 'case_reviewed', deciders, c.id + ':review', { subject: c, title: `Case ${c.number} reviewed: decision due`, body: `${c.templeName}: recommendation ${recommendation}.` });
        }
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), recommendation: recommendation!, adviceRequested: needsAdvice }));
        return { case: next, replayed: false };
      });
    },

    // ---- Advice (GV-4): parishat members on the docket vote once; at the quorum the advice is recorded and the case goes for decision. ----
    async advise(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.advise');
      const { doc, ref } = await load('govCases', body.case);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      await requireOfficer(op, P.vote, doc, doc.id);
      const place = templePlace(doc), s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      const vote = body.vote === 'for' || body.vote === 'against' || body.vote === 'abstain' ? body.vote : null;
      const note = text(body.note, 0, 500) ?? undefined;
      if (!vote) return refuse(op, 'invalid_vote', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const c = (await tx.get('govCases', doc.id))!;
        const mine = c.advice?.votes.find(v => v.personId === op.actor.personId);
        if (mine) { if (mine.vote === vote && (mine.note ?? undefined) === note) return { case: c, replayed: true }; throw new Refusal('advice_already_given', 409); }
        if (c.status !== 'advice' || !c.advice) throw new Refusal('advice_not_open', 409, { status: c.status });
        if (c.draftedBy === op.actor.personId || c.review?.by === op.actor.personId) throw new Refusal('reviewer_not_independent', 403);
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString();
        const votes = [...c.advice.votes, { personId: op.actor.personId, role: role(op), vote: vote as 'for' | 'against' | 'abstain', at, ...(note ? { note } : {}) }];
        const counted = votes.length >= s.adviceQuorum;
        const pro = votes.filter(v => v.vote === 'for').length, con = votes.filter(v => v.vote === 'against').length;
        const outcome = pro + con > 0 && pro * 100 >= s.adviceMajorityPercent * (pro + con) ? 'favourable' as const : 'unfavourable' as const;
        const next = await bump(tx, 'govCases', c, { advice: { ...c.advice, votes, ...(counted ? { outcome, recordedAt: at } : {}) }, ...(counted ? { status: 'reviewed' as const } : {}) },
          entry(op.actor.personId, at, 'advice_vote', { vote, ...(counted ? { outcome } : {}) }));
        if (counted) {
          const deciders = (await officersOf(c, c.docket, P.decide, tx.now(), c.draftedBy)).map(m => m.personId).filter(p => p !== c.draftedBy && (!s.deciderDiffersFromReviewer || p !== c.review?.by));
          await notify(tx, s, c, 'case_reviewed', deciders, c.id + ':advised', { subject: c, title: `Advice recorded on case ${c.number}: decision due`, body: `${c.templeName}: advice ${outcome} (${pro} for, ${con} against).` });
        }
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), vote, votes: votes.length, quorum: s.adviceQuorum, ...(counted ? { adviceOutcome: outcome } : {}) }));
        return { case: next, replayed: false };
      });
    },

    // ---- Decide (GV-3): an officer with decision power and a current authority instrument, never the drafter (nor the reviewer when set). ----
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.decide');
      const { doc, ref } = await load('govCases', body.case);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      const authority = await requireOfficer(op, P.decide, doc, doc.id, doc.draftedBy);
      const place = templePlace(doc), s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      if (s.deciderDiffersFromReviewer && doc.review?.by === op.actor.personId) return refuse(op, 'decider_not_independent', 403, place, doc.id);
      const outcome = typeof body.outcome === 'string' && ['approve', 'reject', 'direct', 'no-action'].includes(body.outcome) ? body.outcome : null;
      const orderText = text(body.orderText, 10, 3000);
      const effectiveFrom = body.effectiveFrom === undefined || body.effectiveFrom === '' ? today(op) : validDay(body.effectiveFrom) ? body.effectiveFrom : null;
      const departure = text(body.departureReason, 0, 1000) || undefined;
      const parsed = parseDirections(body.directions, s, today(op));
      const invalid = !outcome ? 'invalid_outcome' : !orderText ? 'order_text_required' : !effectiveFrom || effectiveFrom < today(op) ? 'invalid_effective_date' : 'error' in parsed ? parsed.error
        : outcome === 'direct' && !parsed.directions.length ? 'directions_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      const directions = 'directions' in parsed ? parsed.directions : [];
      const key = requestKeyOf(body), print = fingerprint({ outcome, orderText, effectiveFrom, directions: directions.map(d => [d.text, d.owner, d.dueOn]), extra: [body.members, body.person, body.termMonths, body.termFrom, body.committeeDocket] });
      return guarded(op, place, doc.id, async tx => {
        const c = (await tx.get('govCases', doc.id))!;
        if (replayOf(c, key, 'decide', print, op.actor.personId)) return { case: c, replayed: true };
        if (c.status === 'advice') throw new Refusal('advice_pending', 409);
        if (c.status !== 'reviewed') throw new Refusal('case_not_reviewed', 409, { status: c.status });
        // Departing from the parishat's advice needs reasons (GV-4).
        const departs = c.advice?.outcome && ((c.advice.outcome === 'favourable' && (outcome === 'reject' || outcome === 'no-action')) || (c.advice.outcome === 'unfavourable' && outcome === 'approve'));
        if (departs && s.departureNeedsReason && !departure) throw new Refusal('departure_reason_required', 400);
        await activeIn(tx, c.institution);
        const at = tx.now().toISOString();
        const { number: orderNumber } = await numberFor(tx, c.stateScope, 'GO');
        const created = await createDirections(tx, c, { kind: 'government-order', id: c.id, number: orderNumber }, directions, op.actor.personId, at);
        const effect = hooks.onDecided ? await hooks.onDecided(tx, { ...c, decision: { by: op.actor.personId, role: role(op), at, outcome: outcome!, orderNumber, orderText: orderText!, effectiveFrom: effectiveFrom!,
          authorityReference: authority.authorityReference ?? '', directionIds: [] } }, body, s, op.actor.personId, at) : {};
        const decision = { by: op.actor.personId, role: role(op), at, outcome: outcome!, orderNumber, orderText: orderText!, effectiveFrom: effectiveFrom!, authorityReference: authority.authorityReference ?? '',
          ...(departure ? { departureReason: departure } : {}), directionIds: created.map(d => d.id), ...effect };
        const next = await bump(tx, 'govCases', c, { status: 'decided', decision, requests: [...c.requests, ...(key ? [{ key, action: 'decide', fingerprint: print, by: op.actor.personId, at }] : [])] },
          entry(op.actor.personId, at, 'decided', { outcome: outcome!, order: orderNumber, directions: created.length }));
        const officers = await officersOfTemple({ id: c.institution, jurisdiction: c.jurisdiction }, tx.now());
        await notify(tx, s, c, 'order_issued', officers, c.id + ':order', { subject: { id: c.id, number: orderNumber }, title: `Order ${orderNumber} issued on case ${c.number}`,
          body: `${c.subject}: ${outcome}. ${created.length} direction(s) to comply with.` });
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), outcome: outcome!, orderNumber, directions: created.length, authorityReference: redactText(authority.authorityReference ?? ''),
          draftedBy: c.draftedBy, reviewedBy: c.review?.by ?? '', ...(c.advice?.outcome ? { adviceOutcome: c.advice.outcome, departsFromAdvice: !!departs } : {}),
          ...(effect.committeeId ? { committee: effect.committeeId } : {}), ...(effect.appointmentId ? { appointment: effect.appointmentId } : {}), ...(effect.resolutionId ? { resolution: effect.resolutionId } : {}) }));
        for (const d of created) await tx.append(event(op, 'allowed', place, d.id, { direction: d.id, directionNumber: d.number, source: 'government-order', sourceRecord: c.id, owner: d.owner, dueOn: d.dueOn }, 'governance.direction.issue'));
        return { case: next, replayed: false };
      });
    },

    // ---- Withdraw: before a decision, by a routing officer on the docket, with a reason; the origin record is released. ----
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.case.withdraw');
      const { doc, ref } = await load('govCases', body.case);
      if (!doc) return refuse(op, 'case_not_found', 404, undefined, ref);
      await requireOfficer(op, P.route, doc, doc.id);
      const place = templePlace(doc);
      await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place);
      const reason = text(body.reason, 5, 500);
      if (!reason) return refuse(op, 'reason_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const c = (await tx.get('govCases', doc.id))!;
        if (c.status === 'decided' || c.status === 'withdrawn') throw new Refusal('case_closed', 409, { status: c.status });
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govCases', c, { status: 'withdrawn', withdrawal: { by: op.actor.personId, at, reason: reason! } }, entry(op.actor.personId, at, 'withdrawn'));
        if (c.origin && c.origin.kind !== 'court-order' && c.origin.kind !== 'committee') {
          const k = c.origin.kind === 'inspection' ? 'govInspections' : c.origin.kind === 'finding' ? 'govFindings' : 'govResolutions';
          const o = await tx.get(k, c.origin.id) as { id: string; version: number; history: HistoryEntry[] } | null;
          if (o) await bump(tx, k, o as never, {} as never, entry(op.actor.personId, at, 'case_withdrawn', { case: c.number }), c.origin.kind === 'resolution' ? ['sanction'] : ['caseId']);
        }
        await tx.append(event(op, 'allowed', place, c.id, { ...caseFacts(c), withdrawn: true }));
        return { case: next };
      });
    },

    // ---- Court orders register (GV-5): recorded by the secretariat on its docket with the order's directions. ----
    async recordCourtOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.court-order.record');
      const temple = await temple404(op, body.temple);
      const docket = docketOf(op);
      await requireOfficer(op, P.draft, { institution: temple.id, stateScope: temple.stateScope, jurisdiction: temple.jurisdiction, docket: docket ?? 'none' }, temple.id);
      const place = templePlace(temple);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = requestKeyOf(body), court = text(body.court, 3, 120), courtCaseNumber = typeof body.courtCaseNumber === 'string' && courtCasePattern.test(body.courtCaseNumber.trim()) ? body.courtCaseNumber.trim() : null;
      const kind = body.kind === 'interim' || body.kind === 'final' ? body.kind : null;
      const orderDate = validDay(body.orderDate) ? body.orderDate : null, receivedOn = validDay(body.receivedOn) ? body.receivedOn : body.receivedOn === undefined || body.receivedOn === '' ? today(op) : null;
      const parties = text(body.parties, 3, 300), summary = text(body.summary, 10, 2000);
      const parsed = parseDirections(body.directions, s, receivedOn ?? today(op));
      const invalid = !requestKey ? 'request_key_required' : !court ? 'court_required' : !courtCaseNumber ? 'court_case_number_required' : !kind ? 'invalid_order_kind'
        : !orderDate || orderDate > today(op) ? 'invalid_order_date' : !receivedOn || receivedOn < orderDate || receivedOn > today(op) ? 'invalid_received_date'
        : !parties ? 'parties_required' : !summary ? 'summary_required' : 'error' in parsed ? parsed.error : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      const directions = 'directions' in parsed ? parsed.directions : [];
      const print = fingerprint({ temple: temple.id, court, courtCaseNumber, kind, orderDate, receivedOn, parties, summary, directions: directions.map(d => [d.text, d.owner, d.dueOn]) });
      return guarded(op, place, temple.id, async tx => {
        const [seen] = await tx.find('govCourtOrders', { institution: temple.id, requestKey });
        if (seen) {
          if (seen.recordedBy !== op.actor.personId || seen.history[0]?.detail?.fingerprint !== print) throw new Refusal('request_key_reused', 409);
          return { order: seen, directions: await tx.find('govDirections', { sourceId: seen.id }), replayed: true };
        }
        await activeIn(tx, temple.id);
        const at = tx.now().toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'CO', temple.registryCode);
        const o: GovCourtOrder = { id: randomUUID(), number, seq, institution: temple.id, jurisdiction: temple.jurisdiction, stateScope: temple.stateScope, docket: docket!, requestKey: requestKey!,
          court: court!, courtCaseNumber: courtCaseNumber!, kind: kind!, orderDate: orderDate!, receivedOn: receivedOn!, parties: parties!, summary: summary!, status: 'in-force', changes: [],
          directionIds: [], caseIds: [], links: [], recordedBy: op.actor.personId, recordedAt: at, version: 1,
          history: [entry(op.actor.personId, at, 'recorded', { fingerprint: print })], ...synthetic(op) };
        if (await tx.insert('govCourtOrders', o) === 'duplicate') throw new Refusal('court_order_already_recorded', 409);
        const created = await createDirections(tx, o, { kind: 'court-order', id: o.id, number: o.number }, directions, op.actor.personId, at);
        const saved = created.length ? await bump(tx, 'govCourtOrders', o, { directionIds: created.map(d => d.id) }, null) : o;
        await tx.append(event(op, 'allowed', place, o.id, { ...orderFacts(o), kind: o.kind, orderDate: o.orderDate, receivedOn: o.receivedOn, directions: created.length, docket: o.docket }));
        for (const d of created) await tx.append(event(op, 'allowed', place, d.id, { direction: d.id, directionNumber: d.number, source: 'court-order', sourceRecord: o.id, owner: d.owner, dueOn: d.dueOn }, 'governance.direction.issue'));
        const officers = await officersOfTemple(temple, tx.now());
        if (created.some(d => d.owner === 'temple')) await notify(tx, s, o, 'order_issued', officers, o.id + ':recorded', { subject: o, title: `Court order ${o.number} recorded`, body: `${o.court} ${o.courtCaseNumber}: ${created.filter(d => d.owner === 'temple').length} direction(s) for the temple.` });
        return { order: saved, directions: created, replayed: false };
      });
    },
    // A later order: stay (pauses open directions when GV-5 says so), modification (adds or withdraws directions), vacation (withdraws open
    // directions), a stay lifted (deadlines resume, moved by the days paused) or disposal (only when no direction is still open).
    async changeCourtOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.court-order.change');
      const { doc, ref } = await load('govCourtOrders', body.order);
      if (!doc) return refuse(op, 'court_order_not_found', 404, undefined, ref);
      await requireOfficer(op, P.draft, doc, doc.id);
      const place = templePlace(doc), s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      const to = typeof body.to === 'string' && ['in-force', 'stayed', 'modified', 'vacated', 'disposed'].includes(body.to) ? body.to as GovCourtOrder['status'] : null;
      const laterOrderRef = text(body.laterOrderRef, 3, 80), laterOrderDate = validDay(body.laterOrderDate) ? body.laterOrderDate : null, court = text(body.court, 3, 120) ?? doc.court, note = text(body.note, 5, 500);
      const parsed = parseDirections(body.directions, s, today(op));
      const withdraw = (Array.isArray(body.withdraw) ? body.withdraw : typeof body.withdraw === 'string' && body.withdraw ? body.withdraw.split(',') : []).map(x => String(x).trim()).filter(x => uuidPattern.test(x));
      const invalid = !to ? 'invalid_status' : !laterOrderRef ? 'later_order_required' : !laterOrderDate || laterOrderDate > today(op) || laterOrderDate < doc.orderDate ? 'invalid_later_order_date' : !note ? 'note_required'
        : 'error' in parsed ? parsed.error : to !== 'modified' && (('directions' in parsed && parsed.directions.length) || withdraw.length) ? 'directions_only_on_modification' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      const added = 'directions' in parsed ? parsed.directions : [];
      return guarded(op, place, doc.id, async tx => {
        const o = (await tx.get('govCourtOrders', doc.id))!;
        const allowed: Record<string, string[]> = { 'in-force': ['stayed', 'modified', 'vacated', 'disposed'], stayed: ['in-force', 'modified', 'vacated', 'disposed'], modified: ['stayed', 'vacated', 'disposed', 'modified'], vacated: [], disposed: [] };
        if (!allowed[o.status].includes(to!)) throw new Refusal('invalid_order_change', 409, { from: o.status, to: to! });
        await activeIn(tx, o.institution);
        const at = tx.now().toISOString(), day = istDay(tx.now());
        const dirs = await tx.find('govDirections', { sourceId: o.id });
        const live = dirs.filter(d => d.status === 'open' || d.status === 'reported');
        if (to === 'disposed' && live.length) throw new Refusal('directions_open', 409, { open: live.length });
        let paused = 0, resumed = 0, withdrawn = 0;
        for (const d of live) {
          if (to === 'stayed' && s.stayPausesDeadlines && !d.paused) { await bump(tx, 'govDirections', d, { paused: { since: day, by: op.actor.personId, orderRef: laterOrderRef! } }, entry(op.actor.personId, at, 'paused', { order: laterOrderRef! })); paused++; continue; }
          if (to !== 'stayed' && d.paused && to !== 'vacated') {
            const days = Math.max(0, daysBetween(d.paused.since, day));
            await bump(tx, 'govDirections', d, { pausedDays: d.pausedDays + days }, entry(op.actor.personId, at, 'resumed', { pausedDays: days }), ['paused']); resumed++;
          }
          if (to === 'vacated' || (to === 'modified' && withdraw.includes(d.id))) {
            const fresh = (await tx.get('govDirections', d.id))!;
            await bump(tx, 'govDirections', fresh, { status: 'withdrawn' }, entry(op.actor.personId, at, 'withdrawn', { order: laterOrderRef! }), ['paused']); withdrawn++;
          }
        }
        const created = to === 'modified' ? await createDirections(tx, o, { kind: 'court-order', id: o.id, number: o.number }, added, op.actor.personId, at, dirs.length) : [];
        const change = { at, by: op.actor.personId, from: o.status, to: to!, laterOrderRef: laterOrderRef!, laterOrderDate: laterOrderDate!, court: court!, note: note! };
        const next = await bump(tx, 'govCourtOrders', o, { status: to!, changes: [...o.changes, change], directionIds: [...o.directionIds, ...created.map(d => d.id)] },
          entry(op.actor.personId, at, 'status_' + to, { laterOrder: laterOrderRef! }));
        await tx.append(event(op, 'allowed', place, o.id, { ...orderFacts(o), from: o.status, to: to!, laterOrderRef: redactText(laterOrderRef!), laterOrderDate: laterOrderDate!, paused, resumed, withdrawn, added: created.length }));
        for (const d of created) await tx.append(event(op, 'allowed', place, d.id, { direction: d.id, directionNumber: d.number, source: 'court-order', sourceRecord: o.id, owner: d.owner, dueOn: d.dueOn }, 'governance.direction.issue'));
        return { order: next, paused, resumed, withdrawn, added: created };
      });
    },
    // Cross-module traceability: link a court order to a record it concerns (an estate property or lease, a registered asset, a case).
    async linkCourtOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.court-order.link');
      const { doc, ref } = await load('govCourtOrders', body.order);
      if (!doc) return refuse(op, 'court_order_not_found', 404, undefined, ref);
      await requireOfficer(op, P.draft, doc, doc.id);
      const place = templePlace(doc);
      await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place);
      const kind = typeof body.kind === 'string' && ['property', 'lease', 'asset', 'case', 'committee', 'signatory'].includes(body.kind) ? body.kind : null;
      const number = typeof body.ref === 'string' && /^[A-Za-z0-9][A-Za-z0-9/._-]{2,63}$/.test(body.ref.trim()) ? body.ref.trim() : null;
      if (!kind || !number) return refuse(op, 'invalid_link', 400, place, doc.id);
      const target = kind === 'property' ? (await store.find('properties', { institution: doc.institution, number }))[0]
        : kind === 'lease' ? (await store.find('leases', { institution: doc.institution, number }))[0]
        : kind === 'asset' ? (await store.find('assets', { institution: doc.institution, number }))[0]
        : kind === 'committee' ? (await store.find('govCommittees', { institution: doc.institution, number }))[0]
        // A signatory is a person who now signs for the temple: a chairperson or trustee of its live committee, or its appointed administrator.
        : kind === 'signatory' ? ((await store.find('govCommittees', { institution: doc.institution, live: true }))[0]?.members.some(m => m.personId === number && m.seat !== 'member') ? { id: number } : (await store.find('govAppointments', { institution: doc.institution, live: true }))[0]?.personId === number ? { id: number } : undefined)
        : (await store.find('govCases', { institution: doc.institution, number }))[0];
      if (!target) return refuse(op, 'linked_record_not_found', 404, place, doc.id, { kind });
      return guarded(op, place, doc.id, async tx => {
        const o = (await tx.get('govCourtOrders', doc.id))!;
        if (o.links.some(l => l.id === target.id)) return { order: o, replayed: true };
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govCourtOrders', o, { links: [...o.links, { kind: kind!, ref: number!, id: target.id, at, by: op.actor.personId }],
          ...(kind === 'case' && !o.caseIds.includes(target.id) ? { caseIds: [...o.caseIds, target.id] } : {}) }, entry(op.actor.personId, at, 'linked', { kind: kind!, ref: number! }));
        if (kind === 'case') {
          const c = (await tx.get('govCases', target.id))!;
          if (!c.courtOrderIds.includes(o.id)) await bump(tx, 'govCases', c, { courtOrderIds: [...c.courtOrderIds, o.id] }, entry(op.actor.personId, at, 'court_order_linked', { order: o.number }));
        }
        await tx.append(event(op, 'allowed', place, o.id, { ...orderFacts(o), linkKind: kind!, linkedRecord: target.id, linkedNumber: number! }));
        return { order: next, replayed: false };
      });
    },

    // A hearing date or its outcome, recorded against the order (the department tracks dates; it makes no legal determination).
    async recordHearing(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.court-order.hearing');
      const { doc, ref } = await load('govCourtOrders', body.order);
      if (!doc) return refuse(op, 'court_order_not_found', 404, undefined, ref);
      await requireOfficer(op, P.draft, doc, doc.id);
      const place = templePlace(doc);
      await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place);
      const date = validDay(body.date) ? body.date : null, purpose = text(body.purpose, 3, 200), outcome = text(body.outcome, 0, 500) || undefined;
      const invalid = !date || date < addDays(today(op), -365) || date > addDays(today(op), 730) ? 'invalid_hearing_date' : !purpose ? 'purpose_required' : outcome && date > today(op) ? 'outcome_before_hearing' : null;
      if (invalid) return refuse(op, invalid, 400, place, doc.id, { field: invalid });
      return guarded(op, place, doc.id, async tx => {
        const o = (await tx.get('govCourtOrders', doc.id))!;
        const seen = (o.hearings ?? []).find(h => h.date === date && h.purpose === purpose);
        if (seen && (seen.outcome ?? '') === (outcome ?? '')) return { order: o, replayed: true };
        const at = tx.now().toISOString();
        const hearings = seen ? (o.hearings ?? []).map(h => h === seen ? { ...h, outcome, recordedBy: op.actor.personId, recordedAt: at } : h) : [...(o.hearings ?? []), { date: date!, purpose: purpose!, ...(outcome ? { outcome } : {}), recordedBy: op.actor.personId, recordedAt: at }];
        const next = await bump(tx, 'govCourtOrders', o, { hearings: hearings.sort((x, y) => x.date.localeCompare(y.date)) }, entry(op.actor.personId, at, seen ? 'hearing_outcome' : 'hearing_set', { date: date! }));
        await tx.append(event(op, 'allowed', place, o.id, { ...orderFacts(o), hearing: date!, outcomeRecorded: !!outcome }));
        return { order: next, replayed: false };
      });
    },

    // ---- Directions: compliance reported by the owner (temple: its operating head; department: a routing officer on the docket); verified by
    // a reviewing officer on the docket who did not report it (GV-5). ----
    async report(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.direction.report');
      const { doc, ref } = await load('govDirections', body.direction);
      if (!doc) return refuse(op, 'direction_not_found', 404, undefined, ref);
      const place = templePlace(doc);
      if (doc.owner === 'temple') await core.require(op, [P.comply], place, doc.id);
      else await requireOfficer(op, P.route, doc, doc.id);
      const s = (await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place)).settings;
      const report = text(body.text, 10, 2000), references = text(body.references, 0, 300) ?? '';
      if (!report) return refuse(op, 'compliance_text_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const d = (await tx.get('govDirections', doc.id))!;
        const last = d.reports.at(-1);
        if (d.status === 'reported' && last?.by === op.actor.personId && last.text === report) return { direction: d, replayed: true };
        if (d.status !== 'open') throw new Refusal('direction_not_open', 409, { status: d.status });
        await activeIn(tx, d.institution);
        const at = tx.now().toISOString();
        const verify = s.complianceVerification;
        const next = await bump(tx, 'govDirections', d, { status: verify ? 'reported' : 'verified', reports: [...d.reports, { by: op.actor.personId, role: role(op), at, text: report!, references }] },
          entry(op.actor.personId, at, 'reported', { verification: verify }));
        if (verify) {
          const reviewers = (await officersOf(d, d.docket, P.review, tx.now())).map(m => m.personId).filter(p => p !== op.actor.personId);
          await notify(tx, s, d, 'compliance_reported', reviewers, d.id + ':report:' + next.reports.length, { subject: d, title: `Compliance reported: ${d.number}`, body: `Verification due for: ${d.text}` });
        }
        await tx.append(event(op, 'allowed', place, d.id, { direction: d.id, directionNumber: d.number, sourceRecord: d.sourceId, owner: d.owner, late: istDay(tx.now()) > effectiveDue(d), verificationRequired: verify }));
        return { direction: next, replayed: false };
      });
    },
    async verify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'governance.direction.verify');
      const { doc, ref } = await load('govDirections', body.direction);
      if (!doc) return refuse(op, 'direction_not_found', 404, undefined, ref);
      await requireOfficer(op, P.review, doc, doc.id);
      const place = templePlace(doc);
      await gate(op, { id: doc.institution, stateScope: doc.stateScope, jurisdiction: doc.jurisdiction }, place);
      const outcome = body.outcome === 'accepted' || body.outcome === 'returned' ? body.outcome : null, note = text(body.note, 5, 500);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_outcome' : 'note_required', 400, place, doc.id);
      return guarded(op, place, doc.id, async tx => {
        const d = (await tx.get('govDirections', doc.id))!;
        if (d.status !== 'reported') throw new Refusal('direction_not_reported', 409, { status: d.status });
        if (d.reports.at(-1)?.by === op.actor.personId) throw new Refusal('reviewer_not_independent', 403);
        await activeIn(tx, d.institution);
        const at = tx.now().toISOString();
        const next = await bump(tx, 'govDirections', d, { status: outcome === 'accepted' ? 'verified' : 'open', verifications: [...d.verifications, { by: op.actor.personId, role: role(op), at, outcome: outcome!, note: note! }] },
          entry(op.actor.personId, at, 'verification_' + outcome));
        await tx.append(event(op, 'allowed', place, d.id, { direction: d.id, directionNumber: d.number, sourceRecord: d.sourceId, outcome: outcome!, reportedBy: d.reports.at(-1)?.by ?? '' }));
        return { direction: next };
      });
    },

    // ---- Sweep (GV-6): reminders before the deadline, level-1 escalation when overdue, level-2 after the set days. ----
    async sweepDirections(at: Date) {
      const day = istDay(at);
      let reminded = 0, escalated = 0;
      const open = await store.find('govDirections', { status: 'open' }, 20000);
      for (const d of open) {
        if (d.paused) continue;
        const temple = await ctx.templeOf(d.institution);
        if (!temple) continue;
        const s = (await settingsOf(temple)).settings;
        const due = effectiveDue(d);
        const owners = d.owner === 'temple' ? await officersOfTemple(temple, at) : (await officersOf(d, d.docket, P.route, at)).map(m => m.personId);
        if (!d.reminded && due >= day && daysBetween(day, due) <= s.reminderDaysBefore) {
          const done = await store.transact(async tx => {
            const fresh = (await tx.get('govDirections', d.id))!;
            if (fresh.reminded || fresh.status !== 'open' || fresh.version !== d.version) return false;
            await bump(tx, 'govDirections', fresh, { reminded: true }, null);
            await notify(tx, s, d, 'direction_due', owners, d.id + ':due', { subject: d, title: `Direction ${d.number} due ${due}`, body: d.text });
            await tx.append(systemEvent('governance.direction.remind', d.institution, d.jurisdiction, d.id, at, { direction: d.id, directionNumber: d.number, dueOn: due }));
            return true;
          });
          if (done) reminded++;
          continue;
        }
        if (due >= day) continue;
        const level = daysBetween(due, day) > s.escalateAfterDays ? 2 : 1;
        if (d.escalation >= level) continue;
        const done = await store.transact(async tx => {
          const fresh = (await tx.get('govDirections', d.id))!;
          if (fresh.status !== 'open' || fresh.paused || fresh.escalation >= level) return false;
          await bump(tx, 'govDirections', fresh, { escalation: level as 1 | 2 }, entry(systemActor, at.toISOString(), 'escalated', { level }));
          const recipients = level === 1 ? [...owners, ...(await officersOf(d, d.docket, P.review, at)).map(m => m.personId)] : await ctx.stateOfficers(d, at);
          await notify(tx, s, d, 'direction_overdue', recipients, d.id + ':overdue:' + level, { subject: d, title: `Direction ${d.number} overdue (level ${level})`, body: `Due ${due}: ${d.text}` });
          await tx.append(systemEvent('governance.direction.escalate', d.institution, d.jurisdiction, d.id, at, { direction: d.id, directionNumber: d.number, level, dueOn: due, daysOverdue: daysBetween(due, day) }));
          return true;
        });
        if (done) escalated++;
      }
      return { reminded, escalated };
    },
  };
}
export type GovernanceCases = ReturnType<typeof makeGovernanceCases>;
export { caseKinds, docketPattern, personPattern, governancePending };
