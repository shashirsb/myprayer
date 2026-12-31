// Cleanliness and sanitation (module 12). The executive officer registers the temple's cleaning areas and drafts versioned checklists, which a
// different person with policy approval power approves before use; the sanitation supervisor schedules one-off or recurring rounds with an
// assigned cleaner and a due time; the cleaner records the round item by item (photos where the checklist calls for them); a supervisor who
// did not clean inspects it; every failed item becomes a corrective action with an owner and a deadline (repairs to a registered asset open a
// maintenance work order, module 8); once every action is done an independent reinspection closes the round, or sends actions back. Closed
// rounds can be reopened for a fresh inspection. Overdue rounds, inspections and actions escalate to supervisors and then to the executive
// officer. A critical failure in an accommodation block holds its linked rooms out of use (room readiness, module 6) until closure.
//     area + approved checklist ──► round(s) ──► submitted ──► inspected: pass ──► closed ──► (reopened ──► inspected …)
//                                                                   └─ fail ──► corrective actions ──► done ──► reinspection: pass ──► closed
//                                                                                                                         └─ fail ──► actions reopened
// Rules are the SN-1 … SN-12 settings (src/sanitation-policy.ts) in effect for the temple's district; in production every write is refused
// until the department has decided all of them. Every allowed and refused action writes an evidence event on the shared chain (forwarded
// through the outbox to the reporting mart). Rounds, actions, areas and rooms carry version fences so racing writes are serialized and
// re-checked; request keys make retries idempotent.
import { hazardBlock } from './sanitation-registers.ts';
import { forLine } from './approval-line.ts';
import type { PayoutSeam } from './sanitation-simulators.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import { openFaultOrder } from './assets.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { ChecklistItem, HospitalityStore, HospitalityTx, RitualNotification, RoundItemResult, SanitationAction, SanitationArea, SanitationChecklist, SanitationEvidence,
  SanitationReading, SanitationReport, SanitationRound, SanitationSensor, SanitationSeries } from './hospitality-store.ts';
import { ObjectStoreError } from './object-store.ts';
import type { ObjectStore } from './object-store.ts';
import { processReceiptImage } from './receipt-image-process.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision, ownCase } from './roles.ts';
import type { Assignment } from './roles.ts';
import type { RitualDelivery } from './rituals.ts';
import { seriesDays } from './rituals.ts';
import { areaCategoryLabels, cancelCategoryLabels, eoAutoNote, isEoRequester, reopenCategoryLabels, sanitationPending, sanitationPolicy, sanitationRules, sanitationSettings } from './sanitation-policy.ts';
import type { SanitationSettings } from './sanitation-policy.ts';
import { istDay } from './settlement.ts';

export type SanitationWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type SanitationOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; images?: ObjectStore; workforce?: SanitationWorkforce; delivery?: RitualDelivery; payout?: PayoutSeam };
type Severity = 'critical' | 'major' | 'minor';

const P = sanitationPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const personPattern = /^[A-Za-z0-9._:@-]{3,80}$/;
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const systemActor = 'system:sanitation';
const severities: Severity[] = ['critical', 'major', 'minor'];
const workOrderSeverity = { critical: 'urgent', major: 'high', minor: 'normal' } as const;
const finished = (r: Pick<SanitationRound, 'status'>) => r.status === 'closed' || r.status === 'cancelled';
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,5}$/.test(v.trim()) ? Number(v.trim()) : null;
const field = (body: Record<string, unknown>, name: string) => {
  // Form fields arrive flat ("result.i1") or nested ({ result: { i1 } }).
  const flat = body[name];
  if (flat !== undefined) return flat;
  const [group, ref] = name.split('.');
  const nested = body[group];
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Record<string, unknown>)[ref] : undefined;
};

// Checklist items from form text ("text; critical; photo" per line) or a list of objects. Refs are i1, i2, … in order.
export function parseItems(raw: unknown, max: number): { items: ChecklistItem[] } | { error: string } {
  const rows: Record<string, unknown>[] = Array.isArray(raw) ? raw as Record<string, unknown>[]
    : typeof raw === 'string' ? raw.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
      const [itemText, ...flags] = l.split(/\s*[;|]\s*/);
      return { text: itemText, critical: flags.some(f => /^critical$/i.test(f)), photo: flags.some(f => /^photo$/i.test(f)) };
    }) : [];
  if (!rows.length) return { error: 'checklist_items_required' };
  if (rows.length > max) return { error: 'too_many_checklist_items' };
  const items: ChecklistItem[] = [];
  for (const [i, r] of rows.entries()) {
    const t = text(r.text, 3, 160);
    if (!t) return { error: 'invalid_checklist_item' };
    items.push({ ref: 'i' + (i + 1), text: t, critical: r.critical === true || r.critical === 'true', photo: r.photo === true || r.photo === 'true' });
  }
  if (new Set(items.map(i => i.text.toLowerCase())).size !== items.length) return { error: 'duplicate_checklist_item' };
  return { items };
}
export const roundOverdue = (r: Pick<SanitationRound, 'status' | 'dueAt' | 'inspectionDueAt' | 'reinspectionSince'>, at: Date, s: Pick<SanitationSettings, 'completionGraceMinutes' | 'inspectionWindowMinutes'>) => {
  const t = at.getTime();
  if (r.status === 'scheduled') return t > Date.parse(r.dueAt) + s.completionGraceMinutes * 60_000 ? { kind: 'completion' as const, since: Date.parse(r.dueAt) + s.completionGraceMinutes * 60_000 } : null;
  if ((r.status === 'submitted' || r.status === 'reopened') && r.inspectionDueAt) return t > Date.parse(r.inspectionDueAt) ? { kind: 'inspection' as const, since: Date.parse(r.inspectionDueAt) } : null;
  if (r.status === 'reinspection_due' && r.reinspectionSince) {
    const due = Date.parse(r.reinspectionSince) + s.inspectionWindowMinutes * 60_000;
    return t > due ? { kind: 'reinspection' as const, since: due } : null;
  }
  return null;
};
export const actionOverdue = (a: Pick<SanitationAction, 'status' | 'dueAt'>, at: Date) => a.status === 'open' && at.getTime() > Date.parse(a.dueAt);

export function makeSanitation(store: HospitalityStore, access: FundAccess, options: SanitationOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, decide, placeOf, synthetic, readAs, reasonFor, activeIn } = core;
  // Contractor crew members (SN-13) are works-contractor assignments bound to their engagement code as the work order: they perform rounds with the
  // contractor's own permission, and the binding is satisfied by their own assignment. Which rounds they may touch is decided per record
  // (assignee and engagement code), and a crew without an active engagement is refused at the temple (myTemple).
  const crewCode = (op: Operation) => { const a = op.actor.assignment; return a?.role === 'works-contractor' && a.workOrderId ? a.workOrderId : null; };
  const crewPermission = (op: Operation, permission: string) => crewCode(op) && permission === P.perform ? P.crewPerform : permission;
  const crewExtra = (op: Operation, extra?: Record<string, unknown>) => { const code = crewCode(op); return code ? { ...extra, workOrderId: code } : extra; };
  const can = (op: Operation, permission: string, place: Place, extra?: Record<string, unknown>) => core.can(op, crewPermission(op, permission), place, crewExtra(op, extra));
  const require = (op: Operation, permissions: string[], place: Place | null, record?: string, extra?: Record<string, unknown>) =>
    core.require(op, permissions.map(p => crewPermission(op, p)), place, record, crewExtra(op, extra));
  // The round is the person's own: assigned to them (a crew member also under the engagement of their assignment) or recorded by them.
  const mineOf = (op: Operation, r: Pick<SanitationRound, 'assignee' | 'submission'>) => {
    const me = op.actor.personId, code = crewCode(op);
    return (r.assignee?.personId === me && (!code || r.assignee.engagementCode === code)) || r.submission?.by === me;
  };
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(sanitationSettings(approved.filter(v => v.rule.startsWith('SN-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const policyRef = (s: Effective) => ({ version: s.policy.version, source: s.policy.source });

  const numberFor = async (tx: HospitalityTx, institution: string, series: 'SAN' | 'SSR' | 'CAP' | 'CLR' | 'SFT' | 'SRG') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'SANITATION-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const readExtra = (op: Operation) => ({ ...readAs(op), ...ownCase(op.actor.assignment) });
  const fullReader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readExtra(op)));
  const assignedReader = (op: Operation, place: Place) => P.assigned.some(p => can(op, p, place));
  const inspector = (op: Operation, place: Place) => P.inspect.some(p => can(op, p, place));
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...P.read, ...P.assigned]) : 'assignment_required', 403);
    const place = { id: temple.id, jurisdiction: temple.jurisdiction } as Place;
    const code = crewCode(op);
    if (code) {
      // A crew member's access ends with the engagement (suspended, ended or past its period).
      const [contract] = await store.find('sanitationContracts', { institution: temple.id, code });
      if (!contract || contract.status !== 'active' || contract.validTo < istDay(op.at) || contract.validFrom > istDay(op.at)) return refuse(op, 'crew_not_engaged', 403, place, temple.id);
    }
    return { temple, place };
  }
  async function load<K extends 'sanitationRounds' | 'sanitationActions' | 'sanitationAreas' | 'sanitationChecklists'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  // Production gate (SN-1 … SN-12): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'sanitation_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const roundFacts = (r: Pick<SanitationRound, 'id' | 'number' | 'areaCode' | 'day' | 'start'>) => ({ round: r.id, roundNumber: r.number, area: r.areaCode, day: r.day, start: r.start });
  const actionFacts = (a: SanitationAction) => ({ action: a.id, actionNumber: a.number, round: a.roundId, roundNumber: a.roundNumber, item: a.itemRef, severity: a.severity, kind: a.kind });
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);

  // ---- People of the temple: cleaners (perform), possible action owners, supervisors (level-1 escalation), executive officers (level 2). ----
  async function people(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
    const cleaners = new Map<string, { personId: string; role: string; assignmentId: string }>();
    const owners = new Map<string, { personId: string; role: string; assignmentId: string }>();
    const supervisors = new Set<string>(), officers = new Set<string>();
    const crew = new Map<string, { personId: string; role: string; assignmentId: string; workOrderId: string; vendor: string }>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        // Contract crew: a contracted worker whose roster entry and contract are live, bound to an engagement code (checked against the engagement when assigned).
        if (a.role === 'works-contractor' && a.workOrderId && a.contract && a.contract.rosterActive && dateOf(a.contract.endsOn)! > at && grantedPermissions(a).includes(P.crewPerform)) {
          crew.set(account.personId + '|' + a.id, { personId: account.personId, role: a.role, assignmentId: a.id, workOrderId: a.workOrderId, vendor: a.contract.vendor });
          continue;
        }
        const ok = (p: string) => grantedPermissions(a).includes(p) && !!roleDecision(a, p, resource, account.personId, at);
        if (ok(P.perform) && !cleaners.has(account.personId)) cleaners.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id });
        if (P.owner.some(ok) && !owners.has(account.personId + '|' + a.id)) owners.set(account.personId + '|' + a.id, { personId: account.personId, role: a.role, assignmentId: a.id });
        if (ok(P.schedule)) supervisors.add(account.personId);
        if (ok(P.escalateTo) && ok(P.configure)) officers.add(account.personId);
      }
    }
    const sort = <T extends { personId: string }>(list: T[]) => list.sort((x, y) => x.personId.localeCompare(y.personId));
    return { cleaners: sort([...cleaners.values()]), owners: sort([...owners.values()]), supervisors: [...supervisors].sort(), officers: [...officers].sort(), crew: sort([...crew.values()]) };
  }

  // Who may be assigned a round (SN-13): a cleaner of the temple, or a contract crew member whose engagement is active, names this area and covers
  // every day of the request. The engagement and its rate are frozen on the round.
  type Engagement = NonNullable<SanitationRound['engagement']>;
  type Assignee = { personId: string; role: string; assignmentId: string; engagementCode?: string };
  async function resolveAssignee(temple: TempleRecord, areaId: string, raw: unknown, days: string[], at: Date, s: SanitationSettings):
    Promise<{ none: true } | { error: string } | { assignee: Assignee; engagement?: Engagement }> {
    const [personId, assignmentId] = typeof raw === 'string' && raw ? raw.split('|') : [];
    if (!personId) return { none: true };
    const found = await people(temple, at);
    const cleaner = found.cleaners.find(c => c.personId === personId && (!assignmentId || c.assignmentId === assignmentId));
    if (cleaner) return { assignee: { ...cleaner } };
    const crew = found.crew.find(c => c.personId === personId && (!assignmentId || c.assignmentId === assignmentId));
    if (!crew) return { error: 'cleaner_not_eligible' };
    if (!s.crewsEnabled) return { error: 'crews_not_enabled' };
    const [contract] = await store.find('sanitationContracts', { institution: temple.id, code: crew.workOrderId });
    if (!contract || contract.status !== 'active' || contract.vendorRef !== crew.vendor) return { error: 'engagement_not_active' };
    if (!contract.areaIds.includes(areaId)) return { error: 'crew_not_scoped_to_area' };
    if (days.some(d => d < contract.validFrom || d > contract.validTo)) return { error: 'engagement_period' };
    return { assignee: { personId: crew.personId, role: crew.role, assignmentId: crew.assignmentId, engagementCode: contract.code },
      engagement: { contractId: contract.id, code: contract.code, number: contract.number, vendorName: contract.vendorName, rateMinor: contract.ratePerRoundMinor } };
  }
  // Inside the writing transaction: the engagement must still be active and unchanged (a suspension or a new rate wins over a racing assignment).
  async function engagementHolds(tx: HospitalityTx, e: Engagement | undefined) {
    if (!e) return;
    const c = await tx.get('sanitationContracts', e.contractId);
    if (!c || c.status !== 'active' || c.ratePerRoundMinor !== e.rateMinor) throw new Refusal('engagement_not_active', 409, { contract: e.number });
  }
  // People of the temple holding a permission (to notify: finance approvers, accounts staff, storekeepers).
  async function holdersOf(temple: TempleRecord, at: Date, permissions: string[]) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
    const out = new Set<string>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        if (permissions.some(perm => grantedPermissions(a).includes(perm) && !!roleDecision(a, perm, { ...resource, initiatorPersonId: 'holder-lookup:other', amountMinor: 0 }, account.personId, at))) out.add(account.personId);
      }
    }
    return [...out].sort();
  }

  // ---- Notifications (SN-12): created in the change's own transaction, one per recipient, channel and change (unique dedupe key); delivered
  // through the shared notification store and adapter (src/rituals.ts deliver). ----
  const channelsFor = (s: SanitationSettings) => s.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery)) as ('in-app' | 'sms')[];
  async function notify(tx: HospitalityTx, s: SanitationSettings, base: { institution: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; subject?: { id: string; number: string } }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    const at = tx.now().toISOString();
    let created = 0;
    for (const recipient of [...new Set(recipients)]) for (const channel of channelsFor(s)) {
      const n: RitualNotification = { id: randomUUID(), dedupeKey: ['sanitation', kind, tag, recipient, channel].join(':'), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
        recipient, kind, channel, module: 'sanitation', ...(content.subject ? { subjectId: content.subject.id, subjectNumber: content.subject.number } : {}), title: content.title, body: content.body,
        status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds,
        ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}), ...(base.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('ritualNotifications', n) === 'saved') created++;
    }
    return created;
  }
  const when = (r: Pick<SanitationRound, 'day' | 'start' | 'dueAt'>) => `${r.day} ${r.start} IST (due ${new Date(Date.parse(r.dueAt) + 19_800_000).toISOString().slice(11, 16)})`;

  // A retried request against a round: the same key, action, content and person replays; any other use of the key is refused.
  function replayOf(r: SanitationRound, key: string, action: string, print: string, by: string) {
    const seen = r.requests.find(x => x.key === key);
    if (!seen) return false;
    if (seen.action !== action || seen.fingerprint !== print || seen.by !== by) throw new Refusal('request_key_reused', 409, { roundNumber: r.number });
    return true;
  }
  const requestOf = (key: string, action: string, print: string, by: string, at: string) => ({ key, action, fingerprint: print, by, at });

  // Evidence photos this person uploaded for a step and has not used yet (linked when the step is recorded).
  const unlinked = (reader: { find: HospitalityTx['find'] }, by: string, purpose: SanitationEvidence['purpose'], roundId: string, actionId?: string) =>
    reader.find('sanitationEvidence', { roundId, purpose, uploadedBy: by, status: 'unlinked' })
      .then(list => list.filter(e => (e.actionId ?? null) === (actionId ?? null)).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)));
  async function link(tx: HospitalityTx, list: SanitationEvidence[], to: string) {
    for (const e of list) if (!await tx.update('sanitationEvidence', e.id, { status: 'unlinked' }, { status: 'linked', linkedTo: to })) throw new Retry();
    return list;
  }
  const evidenceMeta = (e: SanitationEvidence) => ({ id: e.id, purpose: e.purpose, itemRef: e.itemRef ?? null, actionId: e.actionId ?? null, width: e.width, height: e.height, size: e.size,
    uploadedBy: e.uploadedBy, uploadedAt: e.uploadedAt, status: e.status, linkedTo: e.linkedTo ?? null, digest: e.sha256.slice(0, 16) });

  // ---- Room holds (SN-10): a critical failure in an accommodation area holds its linked rooms; closing the round releases them (or hands the
  // hold to another open round of the same area that also holds them). Each room write bumps its room type so same-day sales re-check. ----
  async function holdRooms(tx: HospitalityTx, area: SanitationArea, round: SanitationRound, by: string, at: string) {
    const held: string[] = [];
    for (const id of area.roomIds) {
      const room = await tx.get('rooms', id);
      if (!room || room.institution !== area.institution) continue;
      held.push(room.id);
      if (room.sanitationHold) continue;
      const hold = { areaId: area.id, areaCode: area.code, roundId: round.id, roundNumber: round.number, since: at };
      if (!await tx.update('rooms', room.id, { version: room.version }, { sanitationHold: hold, version: room.version + 1, history: [...room.history, entry(by, at, 'sanitation_hold', { round: round.number })] })) throw new Retry();
      const type = await tx.get('roomTypes', room.roomTypeId);
      if (type && !await tx.update('roomTypes', type.id, { version: type.version }, { version: type.version + 1 })) throw new Retry();
    }
    return held;
  }
  async function releaseRooms(tx: HospitalityTx, round: SanitationRound, by: string, at: string) {
    let released = 0;
    for (const id of round.hold?.roomIds ?? []) {
      const room = await tx.get('rooms', id);
      if (!room?.sanitationHold || room.sanitationHold.roundId !== round.id) continue;
      const other = (await tx.find('sanitationRounds', { areaId: round.areaId })).find(x => x.id !== round.id && x.hold?.roomIds.includes(id) && !finished(x));
      const set = other ? { sanitationHold: { ...room.sanitationHold, roundId: other.id, roundNumber: other.number }, version: room.version + 1, history: [...room.history, entry(by, at, 'sanitation_hold_moved', { round: other.number })] }
        : { version: room.version + 1, history: [...room.history, entry(by, at, 'sanitation_hold_released', { round: round.number })] };
      if (!await tx.update('rooms', room.id, { version: room.version }, set, other ? [] : ['sanitationHold'])) throw new Retry();
      const type = await tx.get('roomTypes', room.roomTypeId);
      if (type && !await tx.update('roomTypes', type.id, { version: type.version }, { version: type.version + 1 })) throw new Retry();
      if (!other) released++;
    }
    return released;
  }

  // ---- Ministry read scope (SN-11). ----
  const ministryScope = (op: Operation): RegistryScope | null => {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !grantedPermissions(a).some(p => P.ministry.includes(p))) return null;
    return { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
  };
  async function ministryTemples(op: Operation) {
    const scope = ministryScope(op);
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  // Figures for one temple and window: rounds by outcome, on-time completion, first-time pass, failures by severity, actions and escalations.
  // Operations counts for the Ministry (SN-13 … SN-16): numbers only, no vendor names, invoice numbers, people or readings.
  async function opsFigures(t: Pick<TempleRecord, 'id'>) {
    const [contracts, invoices, items, sensors, rounds, notifications] = await Promise.all([store.find('sanitationContracts', { institution: t.id }, 5000), store.find('sanitationInvoices', { institution: t.id }, 20000),
      store.find('sanitationItems', { institution: t.id }, 5000), store.find('sanitationSensors', { institution: t.id }, 5000), store.find('sanitationRounds', { institution: t.id }, 50000),
      store.find('ritualNotifications', { institution: t.id, module: 'sanitation', channel: 'sms' }, 20000)]);
    const by = (status: string) => invoices.filter(i => i.status === status);
    const sum = (list: { amountMinor: number }[]) => list.reduce((n, i) => n + i.amountMinor, 0);
    return { contractsActive: contracts.filter(c => c.status === 'active').length, contractsPending: contracts.filter(c => c.status === 'pending').length,
      crewRounds: rounds.filter(r => r.engagement).length, crewRoundsInvoiced: rounds.filter(r => r.engagement && r.invoiceId).length,
      invoices: { matched: by('matched').length, approved: by('approved').length, paid: by('paid').length, payoutFailed: by('payout_failed').length, rejected: by('rejected').length,
        paidMinor: sum(by('paid')), awaitingPaymentMinor: sum(by('approved')) + sum(by('payout_failed')) },
      itemsActive: items.filter(i => i.status === 'active').length, itemsLow: items.filter(i => i.status === 'active' && i.low).length,
      sensorsActive: sensors.filter(x => x.status === 'active').length, sensorRounds: rounds.filter(r => r.trigger).length, sensorRoundsOpen: rounds.filter(r => r.trigger && !finished(r)).length,
      smsSent: notifications.filter(n => n.status === 'sent').length, smsFailed: notifications.filter(n => n.status === 'failed').length, smsPermanentFailures: notifications.filter(n => n.permanentFailure).length,
      smsUndelivered: notifications.filter(n => n.receipt && n.receipt.status !== 'delivered').length };
  }
  async function figures(t: Pick<TempleRecord, 'id'>, from: string, to: string, at: Date, s: SanitationSettings) {
    const [rounds, actions, areas] = await Promise.all([store.find('sanitationRounds', { institution: t.id, day: { $gte: from, $lte: to } }, 50000),
      store.find('sanitationActions', { institution: t.id }, 50000), store.find('sanitationAreas', { institution: t.id }, 5000)]);
    const ids = new Set(rounds.map(r => r.id));
    const inWindow = actions.filter(a => ids.has(a.roundId));
    const live = rounds.filter(r => r.status !== 'cancelled');
    const submitted = live.filter(r => r.submission);
    const firsts = live.filter(r => r.inspections.some(i => i.kind === 'inspection')).map(r => r.inspections.find(i => i.kind === 'inspection')!);
    const failures = firsts.flatMap(i => i.results.filter(x => x.result === 'fail'));
    const overdueRounds = live.filter(r => roundOverdue(r, at, s));
    const openActions = actions.filter(a => a.status !== 'verified');
    const summary = {
      areas: areas.filter(a => a.status === 'active').length, rounds: live.length, cancelled: rounds.length - live.length,
      dueSoFar: live.filter(r => Date.parse(r.dueAt) <= at.getTime()).length, submitted: submitted.length, submittedLate: submitted.filter(r => r.submission!.late).length,
      missed: overdueRounds.filter(r => r.status === 'scheduled').length, inspected: firsts.length, firstTimePass: firsts.filter(i => i.outcome === 'pass').length,
      failedCritical: failures.filter(x => x.severity === 'critical').length, failedMajor: failures.filter(x => x.severity === 'major').length, failedMinor: failures.filter(x => x.severity === 'minor').length,
      awaitingInspection: overdueRounds.filter(r => r.status !== 'scheduled').length + live.filter(r => (r.status === 'submitted' || r.status === 'reopened' || r.status === 'reinspection_due') && !roundOverdue(r, at, s)).length,
      closed: live.filter(r => r.status === 'closed').length, reopened: live.filter(r => r.reopenings.length).length,
      actionsOpen: openActions.length, actionsOverdue: openActions.filter(a => actionOverdue(a, at)).length, actionsInWindow: inWindow.length,
      actionsVerifiedOnTime: inWindow.filter(a => a.status === 'verified' && a.completion && a.completion.at <= a.dueAt).length,
      escalatedRounds: live.filter(r => (r.escalation?.level ?? 0) > 0 && !finished(r)).length, escalatedActions: openActions.filter(a => (a.escalation?.level ?? 0) > 0).length,
      roomsOnHold: live.filter(r => r.hold && !finished(r)).reduce((n, r) => n + (r.hold?.roomIds.length ?? 0), 0),
    };
    return { rounds, actions, areas, overdueRounds, openActions, summary };
  }

  // ---- Escalation (SN-7): overdue rounds and actions move to level 1 (supervisors) and level 2 (executive officers), once each. ----
  async function escalate(limit = 500) {
    const at = core.clock(), iso = at.toISOString();
    const counts = { rounds: 0, actions: 0 };
    const open = [...(await store.find('sanitationRounds', { status: ['scheduled', 'submitted', 'reopened', 'reinspection_due'] }, limit))];
    const cache = new Map<string, { temple: TempleRecord; s: SanitationSettings; people: Awaited<ReturnType<typeof people>> }>();
    const ctx = async (institution: string) => {
      let c = cache.get(institution);
      if (!c) { const temple = await templeOf(institution); c = { temple, s: (await settingsOf(temple)).settings, people: await people(temple, at) }; cache.set(institution, c); }
      return c;
    };
    const levelOf = (since: number, s: SanitationSettings) => at.getTime() >= since + s.escalateLevel2Minutes * 60_000 ? 2 : at.getTime() >= since + s.escalateLevel1Minutes * 60_000 ? 1 : 0;
    for (const r of open) {
      const { s, people: ppl } = await ctx(r.institution);
      const due = roundOverdue(r, at, s);
      if (!due) continue;
      const level = levelOf(due.since, s);
      const known = r.escalation && r.escalation.kind === due.kind ? r.escalation.level : 0;
      if (level <= known) continue;
      await store.transact(async tx => {
        const fresh = await tx.get('sanitationRounds', r.id);
        if (!fresh || fresh.version !== r.version) return;
        const escalation = { kind: due.kind, level, at: iso };
        if (!await tx.update('sanitationRounds', r.id, { version: r.version }, { escalation, version: r.version + 1, history: [...r.history, entry(systemActor, iso, 'escalated', { kind: due.kind, level })] })) return;
        const recipients = level >= 2 ? ppl.officers : [...ppl.supervisors, ...(due.kind === 'completion' && r.assignee ? [r.assignee.personId] : [])];
        await notify(tx, s, r, 'escalation', recipients, `${r.id}:${due.kind}:${level}`, { subject: r,
          title: `Overdue ${due.kind} (level ${level}): ${r.areaName} ${r.number}`, body: `Round ${r.number} at ${r.areaName} on ${when(r)} is overdue for ${due.kind}.` });
        await tx.append(systemEvent('sanitation.round.escalate', r.institution, r.jurisdiction, r.id, at, { ...roundFacts(r), kind: due.kind, level, recipients: recipients.length }));
      });
      counts.rounds++;
    }
    const actions = await store.find('sanitationActions', { status: 'open' }, limit);
    for (const a of actions) {
      if (!actionOverdue(a, at)) continue;
      const { s, people: ppl } = await ctx(a.institution);
      const level = levelOf(Date.parse(a.dueAt), s);
      if (level <= (a.escalation?.level ?? 0)) continue;
      await store.transact(async tx => {
        const fresh = await tx.get('sanitationActions', a.id);
        if (!fresh || fresh.version !== a.version) return;
        if (!await tx.update('sanitationActions', a.id, { version: a.version }, { escalation: { level, at: iso }, version: a.version + 1, history: [...a.history, entry(systemActor, iso, 'escalated', { level })] })) return;
        const recipients = level >= 2 ? ppl.officers : [...ppl.supervisors, a.owner.personId];
        await notify(tx, s, a, 'escalation', recipients, `${a.id}:action:${level}`, { subject: a,
          title: `Corrective action overdue (level ${level}): ${a.number}`, body: `${a.severity} action ${a.number} on round ${a.roundNumber} (${a.areaCode}) was due ${a.dueAt}.` });
        await tx.append(systemEvent('sanitation.action.escalate', a.institution, a.jurisdiction, a.id, at, { ...actionFacts(a), level, recipients: recipients.length }));
      });
      counts.actions++;
    }
    return counts;
  }

  // ---- Sensor breach routing (SN-16): called by src/sanitation-sensors.ts inside its own transaction. Opens a round with no schedule and a one-item
  // checklist for the sensor's condition: for the supervisors to inspect, or (with a named, still eligible owner) already failed with a corrective
  // action. Either way a person closes it: only an independent inspection or reinspection closes the round. ----
  const sensorActor = 'system:sensor';
  async function openSensorRound(tx: HospitalityTx, input: { sensor: SanitationSensor; reading: SanitationReading; s: SanitationSettings; temple: TempleRecord; at: Date; owners: { personId: string; role: string; assignmentId: string }[]; supervisors: string[]; policy: SanitationRound['policy'] }) {
    const { sensor, reading, s, at } = input;
    const area = await tx.get('sanitationAreas', sensor.areaId);
    if (!area || area.institution !== sensor.institution || area.status !== 'active') return null;
    const iso = at.toISOString();
    const owner = sensor.ownerPersonId ? input.owners.find(o => o.personId === sensor.ownerPersonId && (!sensor.ownerAssignmentId || o.assignmentId === sensor.ownerAssignmentId)) : undefined;
    const mode = sensor.action === 'corrective-action' && owner && s.breachActions.includes('corrective-action') ? 'corrective-action' as const : 'inspection' as const;
    const item = { ref: 'i1', text: `${sensor.name} (${sensor.code}): ${sensor.op === 'gt' ? 'reading not above' : 'reading not below'} ${sensor.threshold} ${sensor.unit}`.slice(0, 160), critical: sensor.severity === 'critical', photo: false };
    const checksum = createHash('sha256').update(JSON.stringify([item])).digest('hex');
    const { seq, number } = await numberFor(tx, sensor.institution, 'SAN');
    const day = istDay(at), start = new Date(at.getTime() + 19_800_000).toISOString().slice(11, 16);
    const trigger = { sensorId: sensor.id, sensorCode: sensor.code, readingId: reading.id, value: reading.value, unit: sensor.unit, threshold: sensor.threshold, op: sensor.op, action: mode };
    const round: SanitationRound = { id: randomUUID(), institution: sensor.institution, jurisdiction: sensor.jurisdiction, number, seq, requestKey: 'sensor-reading:' + reading.id, fingerprint: reading.digest,
      areaId: area.id, areaCode: area.code, areaName: area.name, category: area.category, checklistId: 'sensor:' + sensor.id, checklistCode: 'SENSOR', checklistVersion: 0, checksum, items: [item],
      day, start, startsAt: iso, dueAt: new Date(at.getTime() + s.inspectionWindowMinutes * 60_000).toISOString(), slotKey: `sensor:${sensor.id}:${reading.id}`, live: true,
      status: mode === 'inspection' ? 'scheduled' : 'action_required', previousAssignees: [], inspections: [], actionIds: [], reopenings: [], trigger, requests: [], version: 1,
      createdBy: sensorActor, createdRole: 'sensor', createdAt: iso, history: [entry(sensorActor, iso, 'opened_by_sensor', { sensor: sensor.code, value: reading.value, action: mode })],
      policy: input.policy, ...(sensor.synthetic ? { synthetic: true as const } : {}) };
    let action: SanitationAction | undefined;
    if (mode === 'corrective-action') {
      const cap = await numberFor(tx, sensor.institution, 'CAP');
      const hours = sensor.severity === 'critical' ? s.criticalHours : sensor.severity === 'major' ? s.majorHours : s.minorHours;
      action = { id: randomUUID(), institution: sensor.institution, jurisdiction: sensor.jurisdiction, number: cap.number, seq: cap.seq, roundId: round.id, roundNumber: number, areaId: area.id, areaCode: area.code,
        itemRef: 'i1', itemText: item.text, severity: sensor.severity, kind: 'cleaning', description: `Sensor ${sensor.code} read ${reading.value} ${sensor.unit} (limit ${sensor.threshold})`, open: true,
        owner: { personId: owner!.personId, role: owner!.role, assignmentId: owner!.assignmentId, assignedBy: sensorActor, at: iso }, dueAt: new Date(at.getTime() + hours * 3_600_000).toISOString(), status: 'open', reworks: [], version: 1,
        createdBy: sensorActor, createdAt: iso, history: [entry(sensorActor, iso, 'opened', { severity: sensor.severity, owner: owner!.personId, kind: 'cleaning', sensor: sensor.code })], ...(sensor.synthetic ? { synthetic: true as const } : {}) };
      round.inspections = [{ kind: 'inspection', by: sensorActor, role: 'sensor', at: iso, outcome: 'fail', requestKey: 'sensor-reading:' + reading.id, note: '',
        results: [{ ref: 'i1', result: 'fail', severity: sensor.severity, note: `Sensor ${sensor.code}: ${reading.value} ${sensor.unit} (limit ${sensor.threshold})`, evidenceIds: [] }] }];
      round.actionIds = [action.id];
      if (sensor.severity === 'critical' && s.holdRoomsOnCritical && s.roomLinkCategories.includes(area.category) && area.roomIds.length) round.hold = { roomIds: await holdRooms(tx, area, round, sensorActor, iso), since: iso };
      if (await tx.insert('sanitationActions', action) === 'duplicate') throw new Retry();
    }
    if (await tx.insert('sanitationRounds', round) === 'duplicate') throw new Retry();
    const recipients = mode === 'inspection' ? input.supervisors : [...input.supervisors, owner!.personId];
    await notify(tx, s, round, 'sensor_breach', recipients, round.id, { subject: round, title: `Sensor ${sensor.code} breached: ${area.name}`,
      body: `${sensor.name} read ${reading.value} ${sensor.unit} (limit ${sensor.threshold}). ${mode === 'inspection' ? 'Inspection' : 'Corrective action ' + action!.number} opened as ${number}.` });
    await tx.append(systemEvent('sanitation.sensor.route', sensor.institution, sensor.jurisdiction, round.id, at, { ...roundFacts(round), sensor: sensor.code, reading: reading.id, value: reading.value,
      threshold: sensor.threshold, mode, action: action?.number ?? 'none', roomsHeld: round.hold?.roomIds.length ?? 0 }));
    return { round, action: action ?? null, mode };
  }

  // ---- Public cleanliness report (Phase 10): called by src/sanitation-reports.ts inside its own transaction. A devotee's report of an area opens ONE inspection
  // for the supervisors (a one-item round with no schedule). While that round is open, further reports of the same area join it (counted, never a second round
  // or a second corrective action). A person closes it: only an independent inspection closes the round, exactly like a sensor round. ----
  const reportActor = 'system:public-report';
  async function openReportRound(tx: HospitalityTx, input: { report: SanitationReport; area: SanitationArea; s: SanitationSettings; temple: TempleRecord; at: Date; supervisors: string[]; policy: SanitationRound['policy']; label: string }) {
    const { report, area, s, at } = input;
    if (area.institution !== report.institution || area.status !== 'active') return null;
    const iso = at.toISOString();
    const item = { ref: 'i1', text: `Public report: ${input.label} at ${area.name}`.slice(0, 160), critical: false, photo: false };
    const checksum = createHash('sha256').update(JSON.stringify([item])).digest('hex');
    const { seq, number } = await numberFor(tx, report.institution, 'SAN');
    const day = istDay(at), start = new Date(at.getTime() + 19_800_000).toISOString().slice(11, 16);
    const round: SanitationRound = { id: randomUUID(), institution: report.institution, jurisdiction: report.jurisdiction, number, seq, requestKey: 'public-report:' + report.id, fingerprint: report.id,
      areaId: area.id, areaCode: area.code, areaName: area.name, category: area.category, checklistId: 'report:' + report.id, checklistCode: 'REPORT', checklistVersion: 0, checksum, items: [item],
      day, start, startsAt: iso, dueAt: new Date(at.getTime() + s.inspectionWindowMinutes * 60_000).toISOString(), slotKey: `report:${area.id}:${report.id}`, live: true, status: 'scheduled',
      previousAssignees: [], inspections: [], actionIds: [], reopenings: [], report: { reportId: report.id, reference: report.reference, category: report.category ?? 'other', count: 1 }, requests: [], version: 1,
      createdBy: reportActor, createdRole: 'public', createdAt: iso, history: [entry(reportActor, iso, 'opened_by_public_report', { category: report.category ?? 'other' })], policy: input.policy,
      ...(report.synthetic ? { synthetic: true as const } : {}) };
    if (await tx.insert('sanitationRounds', round) === 'duplicate') throw new Retry();
    await notify(tx, s, round, 'public_report', input.supervisors, round.id, { subject: round, title: `Devotee report: ${area.name}`,
      body: `A devotee reported "${input.label}" at ${area.name}. Inspection ${number} is open.` });
    await tx.append(systemEvent('sanitation.public_report.route', report.institution, report.jurisdiction, round.id, at, { ...roundFacts(round), category: report.category ?? 'other', report: report.id }));
    return round;
  }

  return {
    policy: sanitationPolicy, pending: sanitationPending, rules: sanitationRules, escalate, settingsOf,
    // Internals shared with the sanitation operations services (contracts and payments, consumables, sensors).
    ctx: { core, store, options, settingsOf, gate, myTemple, people, holdersOf, notify, templeOf, systemEvent, roundFacts, numberFor, fullReader, can, require, crewCode, openSensorRound, openReportRound, production,
      lineageEvents, readExtra, load, fullReaderPermissions: P.read, mineOf, finished },
    async sweep() { return escalate(); },

    // ---- Temple page: areas, checklists, rounds in a window, open actions (readers); own rounds and actions only for cleaners (SN-4). ----
    async overview(session: string, query: { from?: string; days?: string } = {}) {
      const op = await operation(session, 'sanitation.overview.read');
      const { temple, place } = await myTemple(op);
      const eff = await settingsOf(temple), s = eff.settings;
      const today = istDay(op.at), me = op.actor.personId;
      const from = validDay(query.from) ? query.from : today;
      const days = Math.min(Math.max(intOf(query.days) ?? 7, 1), 31);
      const to = addDays(from, days - 1);
      const full = fullReader(op, place);
      if (!full && !assignedReader(op, place)) return refuse(op, reasonFor(op, [...P.read, ...P.assigned], place), 403, place, temple.id);
      const [areas, checklists, windowRounds, openRounds, actions] = await Promise.all([store.find('sanitationAreas', { institution: temple.id }, 5000),
        store.find('sanitationChecklists', { institution: temple.id }, 5000), store.find('sanitationRounds', { institution: temple.id, day: { $gte: from, $lte: to } }, 20000),
        store.find('sanitationRounds', { institution: temple.id, status: ['scheduled', 'submitted', 'action_required', 'reinspection_due', 'reopened'] }, 20000),
        store.find('sanitationActions', { institution: temple.id, status: ['open', 'done'] }, 20000)]);
      const seen = new Set<string>();
      const rounds = [...windowRounds, ...openRounds.filter(r => r.day < from)].filter(r => !seen.has(r.id) && !!seen.add(r.id));
      const own = !full && (s.cleanerSeesOnlyOwn || !!crewCode(op));
      const visibleRounds = own ? rounds.filter(r => mineOf(op, r)) : rounds;
      const visibleActions = own ? actions.filter(a => a.owner.personId === me) : actions;
      const shown = visibleRounds.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.number.localeCompare(b.number)).map(r => ({ ...r, overdue: roundOverdue(r, op.at, s) }));
      await store.record(event(op, 'allowed', place, temple.id, { mode: full ? 'temple' : 'assigned', from, to, rounds: shown.length, actions: visibleActions.length }));
      const latest = new Map<string, SanitationChecklist>();
      for (const c of checklists.filter(c => c.status === 'approved')) if (!latest.has(c.code) || latest.get(c.code)!.version < c.version) latest.set(c.code, c);
      return { mode: full ? 'temple' as const : 'assigned' as const, temple, place, today, from, to, days, personId: me,
        areas: full ? areas.sort((a, b) => a.code.localeCompare(b.code)) : [], checklists: full ? checklists.sort((a, b) => a.code.localeCompare(b.code) || b.version - a.version) : [],
        approvedChecklists: [...latest.values()], rounds: shown,
        actions: visibleActions.sort((a, b) => a.dueAt.localeCompare(b.dueAt)).map(a => ({ ...a, overdue: actionOverdue(a, op.at) })),
        settings: s, sources: eff.sources, productionReady: eff.productionReady, moduleState: (await core.moduleOf(temple.id, 'sanitation')).state,
        can: { configure: can(op, P.configure, place), approve: can(op, P.approveChecklist, place, readAs(op)), schedule: can(op, P.schedule, place), inspect: inspector(op, place),
          perform: can(op, P.perform, place), reopen: P.reopen.some(p => can(op, p, place)), report: full },
        // Which operations screens (SN-13 … SN-16) this person may open from the board.
        ops: { contracts: full || [P.invoiceRecord, P.paymentApprove, P.paymentRelease].some(p => can(op, p, place, readAs(op))), stock: full || can(op, P.stockReceive, place) || can(op, P.stockIssue, place), sensors: full } };
    },
    // Eligible people, rooms and assets for the drawers (holders of the power to choose only).
    async choices(session: string) {
      const op = await operation(session, 'sanitation.people.read');
      const { temple, place } = await myTemple(op);
      const chooser = can(op, P.schedule, place) || inspector(op, place) || can(op, P.configure, place);
      if (!chooser) return { cleaners: [], crew: [] as { personId: string; role: string; assignmentId: string; workOrderId: string; vendor: string }[], owners: [], rooms: [], assets: [] };
      const found = await people(temple, op.at);
      const [rooms, assets] = await Promise.all([store.find('rooms', { institution: temple.id }, 5000), store.find('assets', { institution: temple.id }, 20000)]);
      const contracts = found.crew.length && (await settingsOf(temple)).settings.crewsEnabled
        ? await store.find('sanitationContracts', { institution: temple.id, status: 'active' }, 5000) : [];
      const today = istDay(op.at);
      const crew = found.crew.filter(member => contracts.some(contract => contract.code === member.workOrderId
        && contract.vendorRef === member.vendor && contract.validTo >= today));
      return { cleaners: found.cleaners, crew, owners: found.owners, rooms: rooms.map(r => ({ id: r.id, label: r.label, roomTypeName: r.roomTypeName, status: r.status, hold: !!r.sanitationHold })),
        assets: assets.map(a => ({ id: a.id, number: a.number, name: a.name, location: a.location, openWorkOrderId: a.openWorkOrderId ?? null })) };
    },

    // ---- Area drawer: details, linked rooms and assets, checklist in use, recent rounds, trail. ----
    async area(session: string, id: string) {
      const op = await operation(session, 'sanitation.area.read');
      const { doc, ref } = await load('sanitationAreas', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readExtra(op));
      const a = doc!, place = placeOf(a);
      const [rounds, checklists, rooms, assets] = await Promise.all([store.find('sanitationRounds', { areaId: a.id }, 5000), store.find('sanitationChecklists', { institution: a.institution, code: a.checklistCode }, 200),
        Promise.all(a.roomIds.map(r => store.get('rooms', r))), Promise.all(a.assetIds.map(x => store.get('assets', x)))]);
      await store.record(event(op, 'allowed', place, a.id, { area: a.id, areaCode: a.code }));
      const s = (await settingsOf(await templeOf(a.institution))).settings;
      return { area: a, checklists: checklists.sort((x, y) => y.version - x.version), personId: op.actor.personId,
        rounds: rounds.sort((x, y) => y.startsAt.localeCompare(x.startsAt)).slice(0, 60).map(r => ({ ...r, overdue: roundOverdue(r, op.at, s) })),
        rooms: rooms.filter(Boolean).map(r => ({ id: r!.id, label: r!.label, status: r!.status, hold: r!.sanitationHold ?? null })),
        assets: assets.filter(Boolean).map(x => ({ id: x!.id, number: x!.number, name: x!.name, status: x!.status, openWorkOrderId: x!.openWorkOrderId ?? null })),
        events: await lineageEvents(a.institution, new Set([a.id])), can: { configure: can(op, P.configure, place), schedule: can(op, P.schedule, place) && a.status === 'active' } };
    },
    async checklist(session: string, id: string) {
      const op = await operation(session, 'sanitation.checklist.read');
      const { doc, ref } = await load('sanitationChecklists', id);
      const place = doc ? placeOf(doc) : null;
      if (!place || !(fullReader(op, place) || can(op, P.approveChecklist, place, readAs(op)))) return refuse(op, reasonFor(op, [...P.read, P.approveChecklist], place ?? undefined), 403, place ?? undefined, place ? doc!.id : ref);
      const c = doc!;
      const versions = await store.find('sanitationChecklists', { institution: c.institution, code: c.code }, 200);
      await store.record(event(op, 'allowed', place, c.id, { checklist: c.id, code: c.code, version: c.version }));
      return { checklist: c, versions: versions.sort((x, y) => y.version - x.version), personId: op.actor.personId, events: await lineageEvents(c.institution, new Set([c.id])),
        can: { decide: c.status === 'pending' && c.draftedBy !== op.actor.personId && can(op, P.approveChecklist, place, { initiatorPersonId: c.draftedBy, amountMinor: 0 }),
          decideHeld: c.status === 'pending' && can(op, P.approveChecklist, place, readAs(op)) } };
    },

    // ---- 1. Areas (SN-1), idempotent by request key. ----
    async createArea(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.area.create');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const name = text(body.name, 3, 80), location = text(body.location, 3, 120);
      const category = typeof body.category === 'string' && s.areaCategories.includes(body.category) ? body.category : null;
      const checklistCode = typeof body.checklistCode === 'string' && codePattern.test(body.checklistCode.trim().toUpperCase()) ? body.checklistCode.trim().toUpperCase() : null;
      const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      const roomIds = [...new Set(list(body.rooms))], assetIds = [...new Set(list(body.assets))];
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_area_code' : !name ? 'name_required' : !category ? 'invalid_category' : !location ? 'location_required'
        : !checklistCode ? 'invalid_checklist_code' : roomIds.length && !s.roomLinkCategories.includes(category) ? 'rooms_not_allowed_for_category'
        : roomIds.some(x => !uuidPattern.test(x)) || assetIds.some(x => !uuidPattern.test(x)) || roomIds.length > 200 || assetIds.length > 200 ? 'invalid_links' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const print = fingerprint({ code, name, category, location, checklistCode, roomIds: [...roomIds].sort(), assetIds: [...assetIds].sort() });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'sanitation', ['not_requested', 'suspended']);
        const [existing] = await tx.find('sanitationAreas', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { area: existing.code });
          await tx.append(event(op, 'allowed', place, existing.id, { area: existing.id, areaCode: existing.code, replayed: true }));
          return { area: existing, replayed: true };
        }
        for (const id of roomIds) { const r = await tx.get('rooms', id); if (!r || r.institution !== temple.id) throw new Refusal('room_not_found', 409); }
        for (const id of assetIds) { const x = await tx.get('assets', id); if (!x || x.institution !== temple.id) throw new Refusal('asset_not_found', 409); }
        const at = op.at.toISOString();
        const area: SanitationArea = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, category: category!, location: location!, checklistCode: checklistCode!,
          roomIds, assetIds, status: 'active', version: 1, requestKey: requestKey!, fingerprint: print, createdBy: op.actor.personId, createdAt: at,
          history: [entry(op.actor.personId, at, 'created', { category: category!, rooms: roomIds.length, assets: assetIds.length })], policy: policyRef(await settingsOf(temple)), ...synthetic(op) };
        if (await tx.insert('sanitationAreas', area) === 'duplicate') throw new Refusal('area_code_taken', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, area.id, { area: area.id, areaCode: area.code, category: area.category, checklistCode: area.checklistCode, rooms: roomIds.length, assets: assetIds.length,
          name: redactText(area.name), location: redactText(area.location) }));
        return { area, replayed: false };
      });
    },
    // Change the checklist, links or status of an area (version fence; retired areas take no new rounds).
    async updateArea(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.area.update');
      const { doc, ref } = await load('sanitationAreas', body.area);
      await require(op, [P.configure], doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a);
      const s = (await gate(op, await templeOf(a.institution), place)).settings;
      const list = (v: unknown) => v === undefined ? null : (Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      const roomIds = list(body.rooms), assetIds = list(body.assets);
      const checklistCode = body.checklistCode === undefined || body.checklistCode === '' ? a.checklistCode : typeof body.checklistCode === 'string' && codePattern.test(body.checklistCode.trim().toUpperCase()) ? body.checklistCode.trim().toUpperCase() : null;
      const status = body.status === 'retired' || body.status === 'active' ? body.status : a.status;
      const reason = text(body.reason, 5, 250);
      const expected = intOf(body.version);
      const invalid = !checklistCode ? 'invalid_checklist_code' : !reason ? 'reason_required' : roomIds?.length && !s.roomLinkCategories.includes(a.category) ? 'rooms_not_allowed_for_category'
        : [...(roomIds ?? []), ...(assetIds ?? [])].some(x => !uuidPattern.test(x)) ? 'invalid_links' : null;
      if (invalid) return refuse(op, invalid, 400, place, a.id, { field: invalid });
      return guarded(op, place, a.id, async tx => {
        await activeIn(tx, a.institution, 'sanitation', ['not_requested', 'suspended']);
        const fresh = (await tx.get('sanitationAreas', a.id))!;
        if (expected !== null && expected !== fresh.version) throw new Refusal('area_changed_meanwhile', 409, { version: fresh.version });
        for (const id of roomIds ?? []) { const r = await tx.get('rooms', id); if (!r || r.institution !== a.institution) throw new Refusal('room_not_found', 409); }
        for (const id of assetIds ?? []) { const x = await tx.get('assets', id); if (!x || x.institution !== a.institution) throw new Refusal('asset_not_found', 409); }
        const at = op.at.toISOString();
        const set = { checklistCode: checklistCode!, status, roomIds: roomIds ? [...new Set(roomIds)] : fresh.roomIds, assetIds: assetIds ? [...new Set(assetIds)] : fresh.assetIds, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'updated', { checklistCode: checklistCode!, status, rooms: (roomIds ?? fresh.roomIds).length, assets: (assetIds ?? fresh.assetIds).length, reason: redactText(reason!) })] };
        if (!await tx.update('sanitationAreas', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { area: fresh.id, areaCode: fresh.code, checklistCode: set.checklistCode, status, rooms: set.roomIds.length, assets: set.assetIds.length, reason: redactText(reason!) }));
        return { area: { ...fresh, ...set } };
      });
    },

    // ---- 2. Checklist versions (SN-2): drafted by the executive officer, decided by a different approver with an authority instrument. ----
    async draftChecklist(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.checklist.draft');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const eff = await gate(op, temple, place), s = eff.settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const title = text(body.title, 3, 120), reason = text(body.reason, 5, 250);
      const parsed = parseItems(body.items, s.maxChecklistItems);
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_checklist_code' : !title ? 'title_required' : 'error' in parsed ? parsed.error : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const items = (parsed as { items: ChecklistItem[] }).items;
      const checksum = createHash('sha256').update(JSON.stringify({ code, title, items })).digest('hex');
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'sanitation', ['not_requested', 'suspended']);
        const [existing] = await tx.find('sanitationChecklists', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.checksum !== checksum || existing.draftedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { code: existing.code });
          await tx.append(event(op, 'allowed', place, existing.id, { checklist: existing.id, code: existing.code, version: existing.version, replayed: true }));
          return { checklist: existing, replayed: true };
        }
        const versions = await tx.find('sanitationChecklists', { institution: temple.id, code });
        const at = op.at.toISOString();
        const version = versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
        // Without an approval step (SN-2 checklistApproval = false) the draft is in use at once; the record says no approval was required.
        // The Executive Officer's own draft is approved at once and marked (no second person; Shashi, 2026-12-20).
        const byEo = s.checklistApproval && isEoRequester(op);
        const auto = !s.checklistApproval || byEo;
        const c: SanitationChecklist = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, title: title!, version, items, checksum,
          status: auto ? 'approved' : 'pending', ...(auto ? {} : { open: true as const }), requestKey: requestKey!, draftedBy: op.actor.personId, draftedRole: op.actor.assignment!.role, draftedAt: at, reason: reason!,
          ...(byEo ? { decision: { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome: 'approved' as const, note: eoAutoNote, auto: true as const } }
            : auto ? { decision: { by: systemActor, role: 'none', at, outcome: 'approved' as const, note: 'SN-2: no independent approval required' } } : {}), ...synthetic(op) };
        if (await tx.insert('sanitationChecklists', c) === 'duplicate') throw new Refusal('checklist_draft_already_open', 409, { code: code! });
        if (auto) for (const v of versions.filter(v => v.status === 'approved')) await tx.update('sanitationChecklists', v.id, { status: 'approved' }, { status: 'superseded' });
        await tx.append(event(op, 'allowed', place, c.id, { checklist: c.id, code: c.code, version, items: items.length, critical: items.filter(i => i.critical).length, imageItems: items.filter(i => i.photo).length,
          checksum: checksum.slice(0, 16), approvalRequired: !auto, ...(byEo ? { autoApproved: 'executive-officer' } : {}), reason: redactText(reason!) }));
        return { checklist: c, replayed: false };
      });
    },
    async decideChecklist(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.checklist.decide');
      const { doc, ref } = await load('sanitationChecklists', body.checklist);
      const place = doc ? placeOf(doc) : null;
      const extra = { initiatorPersonId: doc?.draftedBy, amountMinor: 0 };
      if (doc && doc.draftedBy === op.actor.personId && can(op, P.approveChecklist, place!, { ...extra, initiatorPersonId: doc.draftedBy + ':other' })) {
        return refuse(op, 'self_review_refused', 403, place!, doc.id);
      }
      await require(op, [P.approveChecklist], place, ref, extra);
      const c = doc!, authority = decide(op, P.approveChecklist, place!, extra);
      await gate(op, await templeOf(c.institution), place!);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, c.id);
      return guarded(op, place!, c.id, async tx => {
        await activeIn(tx, c.institution, 'sanitation', ['not_requested', 'suspended']);
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('sanitationChecklists', c.id, { status: 'pending' }, { status: outcome, decision }, ['open'])) throw new Refusal('checklist_already_decided', 409);
        if (outcome === 'approved') {
          for (const v of (await tx.find('sanitationChecklists', { institution: c.institution, code: c.code, status: 'approved' })).filter(v => v.id !== c.id)) {
            await tx.update('sanitationChecklists', v.id, { status: 'approved' }, { status: 'superseded' });
          }
        }
        await tx.append({ ...event(op, 'allowed', place!, c.id, { checklist: c.id, code: c.code, version: c.version, decision: outcome, draftedBy: c.draftedBy, checksum: c.checksum.slice(0, 16),
          authorityReference: redactText(decision.authorityReference), note: redactText(note!) }), action: 'sanitation.checklist.' + (outcome === 'approved' ? 'approve' : 'reject') });
        return { checklist: { ...c, status: outcome, decision } };
      });
    },

    // ---- 3. Schedule rounds (SN-3): once, daily or weekly at one or more times; the area's approved checklist version is frozen on each. ----
    async schedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.schedule');
      const { doc, ref } = await load('sanitationAreas', body.area);
      await require(op, [P.schedule], doc ? placeOf(doc) : null, ref);
      const area = doc!, place = placeOf(area);
      const temple = await templeOf(area.institution);
      const eff = await gate(op, temple, place), s = eff.settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const repeat = body.repeat === 'daily' || body.repeat === 'weekly' ? body.repeat : body.repeat === undefined || body.repeat === '' || body.repeat === 'once' ? 'once' as const : null;
      const date = validDay(body.date) ? body.date : null;
      const until = repeat === 'once' ? date : validDay(body.until) ? body.until : null;
      const times = [...new Set((Array.isArray(body.times) ? body.times : typeof body.times === 'string' ? body.times.split(',') : []).map(x => String(x).trim()).filter(Boolean))].sort();
      const weekdays = [...new Set((Array.isArray(body.weekdays) ? body.weekdays : typeof body.weekdays === 'string' && body.weekdays ? body.weekdays.split(',') : []).map(x => Number(x)))].filter(n => Number.isInteger(n) && n >= 0 && n <= 6);
      const dueMinutes = intOf(body.dueMinutes);
      const today = istDay(op.at);
      const invalid = !requestKey ? 'request_key_required' : !repeat ? 'invalid_repeat' : !date ? 'invalid_date' : !until || until < date ? 'invalid_until'
        : !times.length || times.length > 12 || times.some(t => !timePattern.test(t) || minutesOf(t) % s.minuteStep) ? 'invalid_times'
        : repeat === 'weekly' && !weekdays.length ? 'weekdays_required' : dueMinutes === null || dueMinutes < s.minDueMinutes || dueMinutes > s.maxDueMinutes ? 'invalid_due_minutes'
        : date < today || addDays(today, s.horizonDays) < until ? 'outside_scheduling_window' : area.status !== 'active' ? 'area_retired' : null;
      if (invalid) return refuse(op, invalid, 400, place, area.id, { field: invalid });
      const days = seriesDays(repeat!, date!, until!, weekdays, s.maxRoundsPerSeries);
      const starts = days.flatMap(d => times.map(t => ({ day: d, start: t, at: istInstant(d, t) }))).filter(x => x.at.getTime() > op.at.getTime());
      if (!starts.length) return refuse(op, 'outside_scheduling_window', 400, place, area.id, { field: 'date' });
      if (starts.length > s.maxRoundsPerSeries) return refuse(op, 'too_many_rounds', 400, place, area.id, { requested: starts.length, limit: s.maxRoundsPerSeries });
      const resolved = await resolveAssignee(temple, area.id, body.assignee, [...new Set(starts.map(x => x.day))], op.at, s);
      if ('error' in resolved) return refuse(op, resolved.error, 409, place, area.id, { to: String(body.assignee ?? '').split('|')[0].slice(0, 80) });
      const cleaner = 'assignee' in resolved ? resolved.assignee : undefined, engagement = 'assignee' in resolved ? resolved.engagement : undefined;
      const print = fingerprint({ area: area.id, repeat, date, until, times, weekdays, dueMinutes, assignee: cleaner?.personId ?? null });
      return guarded(op, place, area.id, async tx => {
        await activeIn(tx, area.institution, 'sanitation');
        await engagementHolds(tx, engagement);
        const [existing] = await tx.find('sanitationSeries', { institution: area.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          const rounds = (await Promise.all(existing.roundIds.map(id => tx.get('sanitationRounds', id)))).filter(Boolean) as SanitationRound[];
          await tx.append(event(op, 'allowed', place, existing.id, { series: existing.id, seriesNumber: existing.number, rounds: rounds.length, replayed: true }));
          return { series: existing, rounds, replayed: true };
        }
        const fresh = (await tx.get('sanitationAreas', area.id))!;
        if (fresh.status !== 'active') throw new Refusal('area_retired', 409);
        await hazardBlock(tx, area.institution, area.id);
        const checklist = (await tx.find('sanitationChecklists', { institution: area.institution, code: fresh.checklistCode, status: 'approved' })).sort((a, b) => b.version - a.version)[0];
        if (!checklist) throw new Refusal('checklist_not_approved', 409, { code: fresh.checklistCode });
        const at = op.at.toISOString();
        const sr = await numberFor(tx, area.institution, 'SSR');
        const series: SanitationSeries = { id: randomUUID(), institution: area.institution, jurisdiction: area.jurisdiction, number: sr.number, seq: sr.seq, requestKey: requestKey!, fingerprint: print,
          areaId: area.id, areaCode: fresh.code, repeat: repeat!, startDay: date!, until: until!, weekdays, times, dueMinutes: dueMinutes!, roundIds: [], createdBy: op.actor.personId,
          createdRole: op.actor.assignment!.role, createdAt: at, policy: policyRef(eff), ...synthetic(op) };
        const rounds: SanitationRound[] = [];
        for (const x of starts) {
          const { seq, number } = await numberFor(tx, area.institution, 'SAN');
          const startsAt = x.at.toISOString();
          const r: SanitationRound = { id: randomUUID(), institution: area.institution, jurisdiction: area.jurisdiction, number, seq, requestKey: requestKey! + ':' + x.day + 'T' + x.start, fingerprint: print,
            seriesId: series.id, seriesNumber: series.number, areaId: area.id, areaCode: fresh.code, areaName: fresh.name, category: fresh.category,
            checklistId: checklist.id, checklistCode: checklist.code, checklistVersion: checklist.version, checksum: checklist.checksum, items: checklist.items,
            day: x.day, start: x.start, startsAt, dueAt: new Date(x.at.getTime() + dueMinutes! * 60_000).toISOString(), slotKey: area.id + '|' + startsAt, live: true,
            status: 'scheduled', ...(cleaner ? { assignee: { ...cleaner, assignedBy: op.actor.personId, at } } : {}), ...(engagement ? { engagement } : {}), previousAssignees: [], inspections: [], actionIds: [], reopenings: [],
            requests: [], version: 1, createdBy: op.actor.personId, createdRole: op.actor.assignment!.role, createdAt: at,
            history: [entry(op.actor.personId, at, 'scheduled', { checklist: checklist.code + ' v' + checklist.version, ...(cleaner ? { assignee: cleaner.personId } : {}) })], policy: policyRef(eff), ...synthetic(op) };
          if (await tx.insert('sanitationRounds', r) === 'duplicate') throw new Refusal('round_exists', 409, { day: x.day, start: x.start });
          rounds.push(r);
        }
        series.roundIds = rounds.map(r => r.id);
        if (await tx.insert('sanitationSeries', series) === 'duplicate') throw new Retry();
        if (cleaner) await notify(tx, s, area, 'round_assigned', [cleaner.personId], series.id, { subject: { id: series.id, number: series.number },
          title: `Cleaning rounds assigned: ${fresh.name}`, body: `${rounds.length} round(s) at ${fresh.name} from ${rounds[0].day} ${rounds[0].start} IST (${series.number}).` });
        await tx.append(event(op, 'allowed', place, series.id, { series: series.id, seriesNumber: series.number, area: area.id, areaCode: fresh.code, repeat: repeat!, rounds: rounds.length,
          first: rounds[0].startsAt, last: rounds.at(-1)!.startsAt, checklist: checklist.code, checklistVersion: checklist.version, checksum: checklist.checksum.slice(0, 16), assignee: cleaner?.personId ?? 'none' }));
        return { series, rounds, replayed: false };
      });
    },
    // Assign or reassign the cleaner of a scheduled round.
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.assign');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, [P.schedule], doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r);
      const temple = await templeOf(r.institution);
      const s = (await gate(op, temple, place)).settings;
      const resolved = await resolveAssignee(temple, r.areaId, body.assignee, [r.day], op.at, s);
      if ('none' in resolved || 'error' in resolved) return refuse(op, 'error' in resolved ? resolved.error : 'assignee_required', 'error' in resolved ? 409 : 400, place, r.id, roundFacts(r));
      const cleaner = resolved.assignee, engagement = resolved.engagement;
      return guarded(op, place, r.id, async tx => {
        await activeIn(tx, r.institution, 'sanitation', ['suspended']);
        await engagementHolds(tx, engagement);
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (fresh.assignee?.personId === cleaner.personId && fresh.status === 'scheduled') {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), to: cleaner.personId, replayed: true }));
          return { round: fresh, replayed: true };
        }
        if (fresh.status !== 'scheduled') throw new Refusal('round_not_assignable', 409, { status: fresh.status });
        await hazardBlock(tx, fresh.institution, fresh.areaId);
        const at = op.at.toISOString();
        const assignee = { ...cleaner, assignedBy: op.actor.personId, at };
        const set = { assignee, ...(engagement ? { engagement } : {}), previousAssignees: fresh.assignee ? [...fresh.previousAssignees, { ...fresh.assignee, until: at }] : fresh.previousAssignees, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, fresh.assignee ? 'reassigned' : 'assigned', { to: cleaner.personId })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: 'scheduled' }, set, engagement ? [] : ['engagement'])) throw new Retry();
        await notify(tx, s, fresh, 'round_assigned', [cleaner.personId], fresh.id + ':' + (fresh.version + 1), { subject: fresh,
          title: `Cleaning round assigned: ${fresh.areaName}`, body: `Round ${fresh.number} at ${fresh.areaName} on ${when(fresh)}.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), to: cleaner.personId, from: fresh.assignee?.personId ?? 'none' }));
        return { round: { ...fresh, ...set }, replayed: false };
      });
    },
    // Cancel a round that has not been recorded (category and reason).
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.cancel');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, [P.schedule], doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r);
      await gate(op, await templeOf(r.institution), place);
      const category = typeof body.category === 'string' && cancelCategoryLabels.some(([k]) => k === body.category) ? body.category : null;
      const reason = text(body.reason, 5, 250);
      if (!category || !reason) return refuse(op, !category ? 'invalid_category' : 'reason_required', 400, place, r.id, roundFacts(r));
      return guarded(op, place, r.id, async tx => {
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (fresh.status === 'cancelled') { await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), replayed: true })); return { round: fresh, replayed: true }; }
        if (fresh.status !== 'scheduled') throw new Refusal('round_already_recorded', 409, { status: fresh.status });
        const at = op.at.toISOString();
        const set = { status: 'cancelled' as const, cancellation: { by: op.actor.personId, role: op.actor.assignment!.role, at, category, reason: reason! }, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'cancelled', { category })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: 'scheduled' }, set, ['live'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), category, reason: redactText(reason!) }));
        const { live: _live, ...rest } = fresh;
        return { round: { ...rest, ...set }, replayed: false };
      });
    },

    // ---- Round drawer: checklist snapshot, record, inspections, actions, evidence and trail. The cleaner sees their own round only. ----
    async round(session: string, id: string) {
      const op = await operation(session, 'sanitation.round.read');
      const { doc, ref } = await load('sanitationRounds', id);
      const place = doc ? placeOf(doc) : null, me = op.actor.personId;
      const full = !!place && fullReader(op, place);
      const seesAll = !!place && !crewCode(op) && !(await settingsOf(await templeOf(place.id))).settings.cleanerSeesOnlyOwn;
      if (!full) {
        const own = !!doc && !!place && assignedReader(op, place) && (seesAll || mineOf(op, doc));
        if (!own) {
          const a = op.actor.assignment;
          const held = !!place && !!a && a.institution === place.id && P.assigned.some(p => grantedPermissions(a).includes(p));
          return refuse(op, held ? 'round_not_assigned' : reasonFor(op, [...P.read, ...P.assigned], place ?? undefined), 403, place ?? undefined, place ? doc!.id : ref);
        }
      }
      const r = doc!;
      const s = (await settingsOf(await templeOf(r.institution))).settings;
      const [actions, evidence, area] = await Promise.all([store.find('sanitationActions', { roundId: r.id }, 500), store.find('sanitationEvidence', { roundId: r.id }, 2000), store.get('sanitationAreas', r.areaId)]);
      await store.record(event(op, 'allowed', place!, r.id, { ...roundFacts(r), view: full ? 'reader' : 'assignee' }));
      const actors = new Set([r.submission?.by, r.assignee?.personId, ...actions.flatMap(a => [a.owner.personId, a.completion?.by])].filter(Boolean) as string[]);
      const firstInspectors = new Set(r.inspections.filter(i => i.kind === 'inspection').map(i => i.by));
      const ids = new Set([r.id, ...actions.map(a => a.id), ...evidence.map(e => e.id), ...(r.seriesId ? [r.seriesId] : []), ...actions.flatMap(a => a.workOrderId ? [a.workOrderId] : [])]);
      return { round: { ...r, overdue: roundOverdue(r, op.at, s) }, view: full ? 'reader' as const : 'assignee' as const, personId: me, settings: s,
        area: area ? { id: area.id, code: area.code, name: area.name, location: area.location, category: area.category, roomIds: area.roomIds, assetIds: area.assetIds } : null,
        actions: actions.sort((a, b) => a.number.localeCompare(b.number)).map(a => ({ ...a, overdue: actionOverdue(a, op.at) })),
        evidence: evidence.filter(e => e.status === 'linked' || e.uploadedBy === me).map(evidenceMeta),
        events: full ? await lineageEvents(r.institution, ids) : null,
        can: { assign: full && can(op, P.schedule, place!) && r.status === 'scheduled', cancel: full && can(op, P.schedule, place!) && r.status === 'scheduled',
          submit: r.status === 'scheduled' && r.assignee?.personId === me && (!crewCode(op) || r.assignee.engagementCode === crewCode(op)) && can(op, P.perform, place!) && Date.parse(r.startsAt) <= op.at.getTime(),
          inspect: (r.status === 'submitted' || r.status === 'reopened' || (r.status === 'scheduled' && (r.trigger?.action === 'inspection' || !!r.report))) && inspector(op, place!) && r.submission?.by !== me && r.assignee?.personId !== me,
          inspectHeld: (r.status === 'submitted' || r.status === 'reopened' || (r.status === 'scheduled' && (r.trigger?.action === 'inspection' || !!r.report))) && inspector(op, place!),
          reinspect: r.status === 'reinspection_due' && inspector(op, place!) && !actors.has(me) && !(s.reinspectorDiffersFromInspector && firstInspectors.has(me)),
          reinspectHeld: r.status === 'reinspection_due' && inspector(op, place!),
          reopen: r.status === 'closed' && P.reopen.some(p => can(op, p, place!)) && !!r.closedAt && op.at.getTime() <= Date.parse(r.closedAt) + s.reopenWindowDays * 86_400_000 } };
    },

    // ---- 4. Record the round (assigned cleaner, SN-4): item by item; photo-required items need a photo; late records are marked late. ----
    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.submit');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, [P.perform], doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r), me = op.actor.personId;
      if (r.assignee?.personId !== me || (crewCode(op) && r.assignee.engagementCode !== crewCode(op))) return refuse(op, 'not_round_assignee', 403, place, r.id, roundFacts(r));
      const s = (await gate(op, await templeOf(r.institution), place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const note = body.note === undefined || body.note === '' ? '' : text(body.note, 2, 300);
      const items = r.items.map(i => {
        const v = field(body, 'done.' + i.ref);
        const n = field(body, 'itemNote.' + i.ref);
        return { ref: i.ref, done: v === true || v === 'true' || v === 'on' || v === 'yes', note: typeof n === 'string' && n.trim() ? text(n, 2, 200) : '' };
      });
      const invalid = !requestKey ? 'request_key_required' : note === null ? 'invalid_note' : items.some(x => x.note === null) ? 'invalid_note'
        : items.some(x => !x.done && !x.note) ? 'reason_required_for_undone_item' : Date.parse(r.startsAt) > op.at.getTime() ? 'round_not_started' : null;
      if (invalid) return refuse(op, invalid, invalid === 'round_not_started' ? 409 : 400, place, r.id, { ...roundFacts(r), field: invalid });
      const print = fingerprint({ items, note });
      return guarded(op, place, r.id, async tx => {
        await activeIn(tx, r.institution, 'sanitation', ['suspended']);
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (replayOf(fresh, requestKey!, 'submit', print, me)) { await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), replayed: true })); return { round: fresh, replayed: true }; }
        if (fresh.status !== 'scheduled') throw new Refusal(fresh.status === 'cancelled' ? 'round_cancelled' : 'round_already_recorded', 409, { status: fresh.status });
        if (fresh.assignee?.personId !== me) throw new Refusal('round_reassigned', 409);
        const photos = await unlinked(tx, me, 'completion', fresh.id);
        if (s.photoItemsRequirePhoto) {
          const missing = fresh.items.filter(i => i.photo && items.find(x => x.ref === i.ref)!.done && !photos.some(p => p.itemRef === i.ref)).map(i => i.ref);
          if (missing.length) throw new Refusal('photo_required', 409, { items: missing.join(',') });
        }
        const at = op.at.toISOString();
        await link(tx, photos, fresh.id);
        const late = op.at.getTime() > Date.parse(fresh.dueAt) + s.completionGraceMinutes * 60_000;
        const submission = { by: me, role: op.actor.assignment!.role, at, items: items.map(x => ({ ref: x.ref, done: x.done, ...(x.note ? { note: x.note } : {}), evidenceIds: photos.filter(p => p.itemRef === x.ref).map(p => p.id) })),
          note: note!, late };
        const set = { status: 'submitted' as const, submission, submittedAt: at, inspectionDueAt: new Date(op.at.getTime() + s.inspectionWindowMinutes * 60_000).toISOString(),
          requests: [...fresh.requests, requestOf(requestKey!, 'submit', print, me, at)], version: fresh.version + 1,
          history: [...fresh.history, entry(me, at, 'submitted', { done: items.filter(x => x.done).length, notDone: items.filter(x => !x.done).length, photos: photos.length, late })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: 'scheduled' }, set, ['escalation'])) throw new Retry();
        const ppl = await people(await templeOf(fresh.institution), op.at);
        await notify(tx, s, fresh, 'inspection_due', ppl.supervisors.filter(x => x !== me), fresh.id + ':submitted', { subject: fresh,
          title: `Inspection due: ${fresh.areaName} ${fresh.number}`, body: `${fresh.areaName} round on ${when(fresh)} was recorded${late ? ' late' : ''}; inspect it by ${set.inspectionDueAt}.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), done: items.filter(x => x.done).length, notDone: items.filter(x => !x.done).length, images: photos.length,
          evidenceIds: photos.map(p => p.id), late, checklist: fresh.checklistCode, checklistVersion: fresh.checklistVersion }));
        const { escalation: _e, ...rest } = fresh;
        return { round: { ...rest, ...set }, replayed: false };
      });
    },

    // ---- 5. Inspection (SN-5): a supervisor who did not clean; failures become corrective actions (SN-6) with owners and deadlines; a critical
    // failure in an accommodation area holds its rooms (SN-10). Also the fresh inspection of a reopened round (SN-9). ----
    async inspect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.inspect');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, P.inspect, doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r), me = op.actor.personId;
      if (r.submission?.by === me || r.assignee?.personId === me) return refuse(op, 'inspector_not_independent', 403, place, r.id, roundFacts(r));
      const temple = await templeOf(r.institution);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const note = body.note === undefined || body.note === '' ? '' : text(body.note, 2, 300);
      const ppl = await people(temple, op.at);
      type Plan = RoundItemResult & { owner?: { personId: string; role: string; assignmentId: string }; kind?: 'cleaning' | 'repair'; assetId?: string };
      const plan: Plan[] = [];
      let invalid: string | null = !requestKey ? 'request_key_required' : note === null ? 'invalid_note' : null;
      for (const i of r.items) {
        if (invalid) break;
        const result = field(body, 'result.' + i.ref);
        const res = result === 'pass' || result === 'fail' || result === 'na' ? result : null;
        if (!res) { invalid = 'result_required'; break; }
        const n = field(body, 'itemNote.' + i.ref);
        const itemNote = typeof n === 'string' && n.trim() ? text(n, 3, 200) : '';
        if (itemNote === null) { invalid = 'invalid_note'; break; }
        if (res !== 'fail') { plan.push({ ref: i.ref, result: res, ...(itemNote ? { note: itemNote } : {}), evidenceIds: [] }); continue; }
        const sev = field(body, 'severity.' + i.ref);
        const severity = i.critical ? 'critical' as const : typeof sev === 'string' && (severities as string[]).includes(sev) ? sev as Severity : null;
        const [ownerPerson, ownerAssignment] = typeof field(body, 'owner.' + i.ref) === 'string' ? String(field(body, 'owner.' + i.ref)).split('|') : [];
        const owner = ppl.owners.find(o => o.personId === ownerPerson && (!ownerAssignment || o.assignmentId === ownerAssignment));
        const kind = field(body, 'kind.' + i.ref) === 'repair' ? 'repair' as const : 'cleaning' as const;
        const assetId = kind === 'repair' ? String(field(body, 'asset.' + i.ref) ?? '') : '';
        if (!severity) invalid = 'severity_required';
        else if (!ownerPerson) invalid = 'owner_required';
        else if (!owner) invalid = 'owner_not_eligible';
        else if (kind === 'repair' && (!s.maintenanceViaWorkOrder || !r || !assetId)) invalid = !s.maintenanceViaWorkOrder ? 'repairs_not_enabled' : 'asset_required';
        else plan.push({ ref: i.ref, result: 'fail', severity, ...(itemNote ? { note: itemNote } : {}), evidenceIds: [], owner, kind, ...(assetId ? { assetId } : {}) });
      }
      if (invalid) return refuse(op, invalid, invalid === 'owner_not_eligible' ? 409 : 400, place, r.id, { ...roundFacts(r), field: invalid });
      const print = fingerprint({ plan: plan.map(p => ({ ref: p.ref, result: p.result, severity: p.severity ?? null, owner: p.owner?.personId ?? null, kind: p.kind ?? null, asset: p.assetId ?? null, note: p.note ?? null })), note });
      return guarded(op, place, r.id, async tx => {
        await activeIn(tx, r.institution, 'sanitation', ['suspended']);
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (replayOf(fresh, requestKey!, 'inspect', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), replayed: true }));
          return { round: fresh, actions: (await tx.find('sanitationActions', { roundId: fresh.id })), replayed: true };
        }
        // A round opened by a sensor breach (SN-16) is inspected directly: nobody cleaned it, so there is no record to wait for.
        if (fresh.status !== 'submitted' && fresh.status !== 'reopened' && !(fresh.status === 'scheduled' && (fresh.trigger?.action === 'inspection' || !!fresh.report))) throw new Refusal(fresh.status === 'scheduled' ? 'round_not_recorded' : 'round_not_awaiting_inspection', 409, { status: fresh.status });
        if (fresh.submission?.by === me || fresh.assignee?.personId === me) throw new Refusal('inspector_not_independent', 403);
        const area = (await tx.get('sanitationAreas', fresh.areaId))!;
        for (const p of plan.filter(x => x.kind === 'repair')) if (!area.assetIds.includes(p.assetId!)) throw new Refusal('asset_not_in_area', 409, { item: p.ref });
        const photos = await unlinked(tx, me, 'inspection', fresh.id);
        for (const p of plan) p.evidenceIds = photos.filter(x => x.itemRef === p.ref).map(x => x.id);
        const evidenceMissing = plan.filter(p => p.result === 'fail' && !p.evidenceIds.length && (s.failEvidence === 'photo' || !p.note)).map(p => p.ref);
        if (evidenceMissing.length) throw new Refusal(s.failEvidence === 'photo' ? 'photo_required' : 'evidence_or_note_required', 409, { items: evidenceMissing.join(',') });
        const at = op.at.toISOString();
        await link(tx, photos, fresh.id);
        const fails = plan.filter(p => p.result === 'fail');
        const outcome = fails.some(p => p.severity === 'critical') || fails.length > s.nonCriticalFailuresAllowed ? 'fail' as const : 'pass' as const;
        const results: RoundItemResult[] = plan.map(({ owner: _o, kind: _k, assetId: _a, ...x }) => x);
        const inspection = { kind: 'inspection' as const, by: me, role: op.actor.assignment!.role, at, outcome, results, note: note!, requestKey: requestKey! };
        const actions: SanitationAction[] = [];
        for (const p of fails) {
          const { seq, number } = await numberFor(tx, fresh.institution, 'CAP');
          const item = fresh.items.find(i => i.ref === p.ref)!;
          const hours = p.severity === 'critical' ? s.criticalHours : p.severity === 'major' ? s.majorHours : s.minorHours;
          const a: SanitationAction = { id: randomUUID(), institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, seq, roundId: fresh.id, roundNumber: fresh.number, areaId: fresh.areaId,
            areaCode: fresh.areaCode, itemRef: p.ref, itemText: item.text, severity: p.severity!, kind: p.kind!, description: p.note ?? item.text, open: true,
            owner: { ...p.owner!, assignedBy: me, at }, dueAt: new Date(op.at.getTime() + hours * 3_600_000).toISOString(), status: 'open', reworks: [], version: 1,
            createdBy: me, createdAt: at, history: [entry(me, at, 'opened', { severity: p.severity!, owner: p.owner!.personId, kind: p.kind! })], ...synthetic(op) };
          if (p.kind === 'repair') {
            const asset = (await tx.get('assets', p.assetId!))!;
            let order = asset.openWorkOrderId ? await tx.get('workOrders', asset.openWorkOrderId) : null;
            if (!order) {
              order = await openFaultOrder(tx, { id: randomUUID(), assetId: asset.id, registryCode: temple.registryCode, requestKey: 'sanitation-' + a.id, fingerprint: fingerprint({ action: a.id }),
                description: `Sanitation ${fresh.number} item ${p.ref}: ${item.text}${p.note ? ' — ' + p.note : ''}`.slice(0, 300), severity: workOrderSeverity[p.severity!], reportedBy: me,
                reportedRole: op.actor.assignment!.role, at: op.at, evidenceIds: [], synthetic: !!op.actor.synthetic, source: { module: 'sanitation', actionId: a.id, actionNumber: number, roundNumber: fresh.number } });
              await tx.append(event(op, 'allowed', place, order.id, { workOrder: order.id, workOrderNumber: order.number, asset: asset.id, assetNumber: asset.number, severity: order.fault.severity,
                dueBy: order.dueBy, source: 'sanitation', action: a.id, actionNumber: number, roundNumber: fresh.number }, 'assets.fault.report'));
            }
            Object.assign(a, { assetId: asset.id, assetNumber: asset.number, workOrderId: order.id, workOrderNumber: order.number });
          }
          if (await tx.insert('sanitationActions', a) === 'duplicate') throw new Refusal('action_already_open', 409, { item: p.ref });
          actions.push(a);
        }
        const critical = fails.some(p => p.severity === 'critical');
        const held = critical && s.holdRoomsOnCritical && s.roomLinkCategories.includes(area.category) && area.roomIds.length ? await holdRooms(tx, area, fresh, me, at) : [];
        const status = actions.length ? 'action_required' as const : 'closed' as const;
        const set = { status, inspections: [...fresh.inspections, inspection], actionIds: [...fresh.actionIds, ...actions.map(a => a.id)],
          requests: [...fresh.requests, requestOf(requestKey!, 'inspect', print, me, at)], version: fresh.version + 1,
          ...(status === 'closed' ? { closed: { by: me, at, via: 'inspection' as const }, closedAt: at } : {}), ...(held.length ? { hold: { roomIds: held, since: at } } : {}),
          history: [...fresh.history, entry(me, at, 'inspected', { outcome, failed: fails.length, actions: actions.length, roomsHeld: held.length })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: fresh.status }, set, ['escalation', 'inspectionDueAt'])) throw new Retry();
        for (const a of actions) await notify(tx, s, a, 'action_assigned', [a.owner.personId], a.id, { subject: a,
          title: `Corrective action ${a.number}: ${a.areaCode}`, body: `${a.severity} — ${a.itemText}. Due ${a.dueAt}.${a.workOrderNumber ? ' Repair through work order ' + a.workOrderNumber + '.' : ''}` });
        for (const a of actions) await tx.append(event(op, 'allowed', place, a.id, { ...actionFacts(a), owner: a.owner.personId, dueAt: a.dueAt, workOrderNumber: a.workOrderNumber ?? 'none' }, 'sanitation.action.open'));
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), kind: fresh.status === 'reopened' ? 'reinspection-after-reopen' : 'inspection', outcome, itemsOk: plan.filter(p => p.result === 'pass').length,
          failed: fails.length, notApplicable: plan.filter(p => p.result === 'na').length, critical: fails.filter(p => p.severity === 'critical').length, actions: actions.length,
          evidenceIds: photos.map(p => p.id), cleaner: fresh.submission?.by ?? 'none', roomsHeld: held.length }));
        const { escalation: _e, inspectionDueAt: _d, ...rest } = fresh;
        return { round: { ...rest, ...set }, actions, replayed: false };
      });
    },

    // ---- Corrective action drawer: the action, its work order state; the owner sees their own actions. ----
    async action(session: string, id: string) {
      const op = await operation(session, 'sanitation.action.read');
      const { doc, ref } = await load('sanitationActions', id);
      const place = doc ? placeOf(doc) : null, me = op.actor.personId;
      const full = !!place && fullReader(op, place);
      if (!full && !(doc && place && doc.owner.personId === me && op.actor.assignment?.institution === place.id && P.owner.some(p => can(op, p, place)))) {
        const a = op.actor.assignment;
        const held = !!place && !!a && a.institution === place.id && P.owner.some(p => grantedPermissions(a).includes(p));
        return refuse(op, held ? 'not_action_owner' : reasonFor(op, [...P.read, ...P.owner], place ?? undefined), 403, place ?? undefined, place ? doc!.id : ref);
      }
      const a = doc!;
      const [order, evidence] = await Promise.all([a.workOrderId ? store.get('workOrders', a.workOrderId) : null, store.find('sanitationEvidence', { actionId: a.id }, 500)]);
      await store.record(event(op, 'allowed', place!, a.id, { ...actionFacts(a), view: full ? 'reader' : 'owner' }));
      return { action: { ...a, overdue: actionOverdue(a, op.at) }, personId: me, view: full ? 'reader' as const : 'owner' as const,
        workOrder: order ? { id: order.id, number: order.number, status: order.status, dueBy: order.dueBy, assignee: order.assignee?.personId ?? null, signedOff: order.signOff ? order.signOff.at : null } : null,
        evidence: evidence.filter(e => e.status === 'linked' || e.uploadedBy === me).map(evidenceMeta),
        events: full ? await lineageEvents(a.institution, new Set([a.id, ...(a.workOrderId ? [a.workOrderId] : [])])) : null,
        can: { complete: a.status === 'open' && a.owner.personId === me && P.owner.some(p => can(op, p, place!)) && (a.kind === 'cleaning' || order?.status === 'closed'),
          reassign: full && a.status === 'open' && can(op, P.schedule, place!) } };
    },
    // ---- 6. Complete a corrective action (its owner): cleaning with a note and photo; a repair once its work order is signed off. When every
    // action of the round is done, the round waits for reinspection. ----
    async completeAction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.action.complete');
      const { doc, ref } = await load('sanitationActions', body.action);
      await require(op, P.owner, doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a), me = op.actor.personId;
      if (a.owner.personId !== me) return refuse(op, 'not_action_owner', 403, place, a.id, actionFacts(a));
      const s = (await gate(op, await templeOf(a.institution), place)).settings;
      const note = text(body.note, 5, 300);
      if (!note) return refuse(op, 'note_required', 400, place, a.id, actionFacts(a));
      return guarded(op, place, a.id, async tx => {
        await activeIn(tx, a.institution, 'sanitation', ['suspended']);
        const fresh = (await tx.get('sanitationActions', a.id))!;
        if (fresh.status === 'done' && fresh.completion?.by === me) { await tx.append(event(op, 'allowed', place, fresh.id, { ...actionFacts(fresh), replayed: true })); return { action: fresh, replayed: true }; }
        if (fresh.status !== 'open') throw new Refusal('action_not_open', 409, { status: fresh.status });
        if (fresh.owner.personId !== me) throw new Refusal('action_reassigned', 409);
        if (fresh.kind === 'repair') {
          const order = fresh.workOrderId ? await tx.get('workOrders', fresh.workOrderId) : null;
          if (!order || order.status !== 'closed') throw new Refusal('work_order_open', 409, { workOrderNumber: fresh.workOrderNumber ?? 'none', status: order?.status ?? 'none' });
        }
        const photos = await unlinked(tx, me, 'corrective', fresh.roundId, fresh.id);
        if (fresh.kind === 'cleaning' && !photos.length) throw new Refusal('photo_required', 409, { action: fresh.number });
        const at = op.at.toISOString();
        await link(tx, photos, fresh.id);
        const completion = { by: me, role: op.actor.assignment!.role, at, note: note!, evidenceIds: photos.map(p => p.id) };
        const set = { status: 'done' as const, completion, version: fresh.version + 1, history: [...fresh.history, entry(me, at, 'done', { photos: photos.length, late: at > fresh.dueAt })] };
        if (!await tx.update('sanitationActions', fresh.id, { version: fresh.version, status: 'open' }, set)) throw new Retry();
        const round = (await tx.get('sanitationRounds', fresh.roundId))!;
        const all = await tx.find('sanitationActions', { roundId: round.id });
        const remaining = all.filter(x => x.id !== fresh.id && x.status === 'open').length;
        let roundState = round.status;
        if (!remaining && round.status === 'action_required') {
          if (!await tx.update('sanitationRounds', round.id, { version: round.version, status: 'action_required' }, { status: 'reinspection_due', reinspectionSince: at, version: round.version + 1,
            history: [...round.history, entry(me, at, 'reinspection_due', { actions: all.length })] }, ['escalation'])) throw new Retry();
          roundState = 'reinspection_due';
          const ppl = await people(await templeOf(round.institution), op.at);
          await notify(tx, s, round, 'reinspection_due', ppl.supervisors.filter(x => x !== me), round.id + ':reinspect:' + round.version, { subject: round,
            title: `Reinspection due: ${round.areaName} ${round.number}`, body: `All ${all.length} corrective action(s) of round ${round.number} are done; an independent reinspection closes it.` });
        } else if (!await tx.update('sanitationRounds', round.id, { version: round.version }, { version: round.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...actionFacts(fresh), images: photos.length, evidenceIds: photos.map(p => p.id), late: at > fresh.dueAt, workOrderNumber: fresh.workOrderNumber ?? 'none',
          remaining, roundStatus: roundState, note: redactText(note!) }));
        return { action: { ...fresh, ...set }, roundStatus: roundState, replayed: false };
      });
    },
    async reassignAction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.action.reassign');
      const { doc, ref } = await load('sanitationActions', body.action);
      await require(op, [P.schedule], doc ? placeOf(doc) : null, ref);
      const a = doc!, place = placeOf(a);
      const temple = await templeOf(a.institution);
      const s = (await gate(op, temple, place)).settings;
      const [personId, assignmentId] = typeof body.owner === 'string' ? body.owner.split('|') : [];
      const owner = personId ? (await people(temple, op.at)).owners.find(o => o.personId === personId && (!assignmentId || o.assignmentId === assignmentId)) : undefined;
      if (!owner) return refuse(op, personId ? 'owner_not_eligible' : 'owner_required', personId ? 409 : 400, place, a.id, actionFacts(a));
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, a.id, actionFacts(a));
      return guarded(op, place, a.id, async tx => {
        const fresh = (await tx.get('sanitationActions', a.id))!;
        if (fresh.status !== 'open') throw new Refusal('action_not_open', 409, { status: fresh.status });
        if (fresh.owner.personId === owner.personId) { await tx.append(event(op, 'allowed', place, fresh.id, { ...actionFacts(fresh), to: owner.personId, replayed: true })); return { action: fresh, replayed: true }; }
        const at = op.at.toISOString();
        const set = { owner: { ...owner, assignedBy: op.actor.personId, at }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'reassigned', { to: owner.personId, from: fresh.owner.personId })] };
        if (!await tx.update('sanitationActions', fresh.id, { version: fresh.version, status: 'open' }, set)) throw new Retry();
        await notify(tx, s, fresh, 'action_assigned', [owner.personId], fresh.id + ':' + (fresh.version + 1), { subject: fresh, title: `Corrective action ${fresh.number}: ${fresh.areaCode}`, body: `${fresh.severity} — ${fresh.itemText}. Due ${fresh.dueAt}.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...actionFacts(fresh), to: owner.personId, from: fresh.owner.personId, reason: redactText(reason!) }));
        return { action: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- 7. Independent reinspection (SN-8): never the cleaner, an action owner or completer (optionally not the first inspector). Every
    // failed item is re-judged; all pass ─► actions verified, round closed, room holds released; any fail ─► those actions reopen. ----
    async reinspect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.reinspect');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, P.inspect, doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r), me = op.actor.personId;
      const temple = await templeOf(r.institution);
      const s = (await gate(op, temple, place)).settings;
      const actions0 = await store.find('sanitationActions', { roundId: r.id }, 500);
      const involved = new Set([r.submission?.by, r.assignee?.personId, ...actions0.flatMap(a => [a.owner.personId, a.completion?.by])].filter(Boolean) as string[]);
      if (involved.has(me) || (s.reinspectorDiffersFromInspector && r.inspections.some(i => i.kind === 'inspection' && i.by === me))) return refuse(op, 'reinspector_not_independent', 403, place, r.id, roundFacts(r));
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const note = body.note === undefined || body.note === '' ? '' : text(body.note, 2, 300);
      if (!requestKey || note === null) return refuse(op, !requestKey ? 'request_key_required' : 'invalid_note', 400, place, r.id, roundFacts(r));
      const pending = actions0.filter(a => a.status === 'done');
      const judged: { action: SanitationAction; result: 'pass' | 'fail'; note: string }[] = [];
      for (const a of pending) {
        const v = field(body, 'result.' + a.itemRef), n = field(body, 'itemNote.' + a.itemRef);
        const result = v === 'pass' || v === 'fail' ? v : null;
        const itemNote = typeof n === 'string' && n.trim() ? text(n, 3, 200) : '';
        if (!result) return refuse(op, 'result_required', 400, place, r.id, { ...roundFacts(r), field: 'result.' + a.itemRef });
        if (itemNote === null || (result === 'fail' && !itemNote)) return refuse(op, 'reason_required', 400, place, r.id, { ...roundFacts(r), field: 'itemNote.' + a.itemRef });
        judged.push({ action: a, result, note: itemNote });
      }
      const print = fingerprint({ judged: judged.map(j => [j.action.id, j.result, j.note]), note });
      return guarded(op, place, r.id, async tx => {
        await activeIn(tx, r.institution, 'sanitation', ['suspended']);
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (replayOf(fresh, requestKey, 'reinspect', print, me)) { await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), replayed: true })); return { round: fresh, replayed: true }; }
        if (fresh.status !== 'reinspection_due') throw new Refusal(fresh.status === 'closed' ? 'round_already_closed' : 'round_not_awaiting_reinspection', 409, { status: fresh.status });
        const now = await tx.find('sanitationActions', { roundId: fresh.id });
        // Everything re-read inside the transaction: the set of done actions and who did them must be what was judged.
        if (now.some(a => a.status === 'open') || now.filter(a => a.status === 'done').map(a => a.id).sort().join() !== judged.map(j => j.action.id).sort().join()) throw new Refusal('actions_changed_meanwhile', 409);
        if (now.some(a => a.owner.personId === me || a.completion?.by === me)) throw new Refusal('reinspector_not_independent', 403);
        const photos = await unlinked(tx, me, 'reinspection', fresh.id);
        if (s.reinspectionPhotoRequired) {
          const missing = judged.filter(j => j.result === 'pass' && j.action.severity === 'critical' && !photos.some(p => p.itemRef === j.action.itemRef)).map(j => j.action.itemRef);
          if (missing.length) throw new Refusal('photo_required', 409, { items: missing.join(',') });
        }
        const at = op.at.toISOString();
        await link(tx, photos, fresh.id);
        const outcome = judged.every(j => j.result === 'pass') ? 'pass' as const : 'fail' as const;
        for (const j of judged) {
          const a = now.find(x => x.id === j.action.id)!;
          if (j.result === 'pass') {
            if (!await tx.update('sanitationActions', a.id, { version: a.version, status: 'done' }, { status: 'verified', verified: { by: me, at }, version: a.version + 1,
              history: [...a.history, entry(me, at, 'verified')] }, ['open', 'escalation'])) throw new Retry();
          } else {
            const hours = a.severity === 'critical' ? s.criticalHours : a.severity === 'major' ? s.majorHours : s.minorHours;
            const dueAt = new Date(op.at.getTime() + hours * 3_600_000).toISOString();
            if (!await tx.update('sanitationActions', a.id, { version: a.version, status: 'done' }, { status: 'open', dueAt, reworks: [...a.reworks, { completion: a.completion, rejectedBy: me, rejectedAt: at, note: j.note, previousDueAt: a.dueAt }],
              version: a.version + 1, history: [...a.history, entry(me, at, 'reopened', { note: redactText(j.note, 200) })] }, ['completion', 'escalation'])) throw new Retry();
            await notify(tx, s, a, 'action_assigned', [a.owner.personId], a.id + ':rework:' + (a.version + 1), { subject: a, title: `Corrective action ${a.number} sent back`, body: `Reinspection failed: ${j.note}. New deadline ${dueAt}.` });
          }
        }
        const inspection = { kind: 'reinspection' as const, by: me, role: op.actor.assignment!.role, at, outcome, requestKey,
          results: judged.map(j => ({ ref: j.action.itemRef, result: j.result, severity: j.action.severity, ...(j.note ? { note: j.note } : {}), evidenceIds: photos.filter(p => p.itemRef === j.action.itemRef).map(p => p.id) })), note: note! };
        const base = { inspections: [...fresh.inspections, inspection], requests: [...fresh.requests, requestOf(requestKey, 'reinspect', print, me, at)], version: fresh.version + 1 };
        let set: Partial<SanitationRound>;
        let released = 0;
        if (outcome === 'pass') {
          released = await releaseRooms(tx, fresh, me, at);
          set = { ...base, status: 'closed', closed: { by: me, at, via: 'reinspection' }, closedAt: at, history: [...fresh.history, entry(me, at, 'closed', { via: 'reinspection', roomsReleased: released })] };
        } else set = { ...base, status: 'action_required', history: [...fresh.history, entry(me, at, 'reinspection_failed', { failed: judged.filter(j => j.result === 'fail').length })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: 'reinspection_due' }, set, ['escalation', 'reinspectionSince'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), outcome, itemsOk: judged.filter(j => j.result === 'pass').length, failed: judged.filter(j => j.result === 'fail').length,
          evidenceIds: photos.map(p => p.id), roomsReleased: released, actions: judged.map(j => j.action.number).join(','), closed: outcome === 'pass' }));
        const { escalation: _e, reinspectionSince: _r, ...rest } = fresh;
        return { round: { ...rest, ...set } as SanitationRound, replayed: false };
      });
    },

    // ---- 8. Reopen a closed round (SN-9): within the window, with a category and reason; a fresh independent inspection follows. ----
    async reopen(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.round.reopen');
      const { doc, ref } = await load('sanitationRounds', body.round);
      await require(op, P.reopen, doc ? placeOf(doc) : null, ref);
      const r = doc!, place = placeOf(r), me = op.actor.personId;
      const s = (await gate(op, await templeOf(r.institution), place)).settings;
      const category = typeof body.category === 'string' && s.reopenCategories.includes(body.category) && reopenCategoryLabels.some(([k]) => k === body.category) ? body.category : null;
      const reason = text(body.reason, 10, 300);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      if (!requestKey || !category || !reason) return refuse(op, !requestKey ? 'request_key_required' : !category ? 'invalid_category' : 'reason_required', 400, place, r.id, roundFacts(r));
      const print = fingerprint({ category, reason });
      return guarded(op, place, r.id, async tx => {
        await activeIn(tx, r.institution, 'sanitation', ['suspended']);
        const fresh = (await tx.get('sanitationRounds', r.id))!;
        if (replayOf(fresh, requestKey, 'reopen', print, me)) { await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), replayed: true })); return { round: fresh, replayed: true }; }
        if (fresh.status !== 'closed' || !fresh.closedAt) throw new Refusal('round_not_closed', 409, { status: fresh.status });
        if (op.at.getTime() > Date.parse(fresh.closedAt) + s.reopenWindowDays * 86_400_000) throw new Refusal('reopen_window_closed', 409, { closedAt: fresh.closedAt });
        // A round whose contractor invoice is approved or paid cannot be reopened (the payment was made on its verification); a matched invoice is held until it closes again.
        if (fresh.invoiceId) {
          const invoice = await tx.get('sanitationInvoices', fresh.invoiceId);
          if (invoice && ['approved', 'paid', 'payout_failed'].includes(invoice.status)) throw new Refusal('round_invoice_in_payment', 409, { invoice: invoice.number, status: invoice.status });
        }
        const at = op.at.toISOString();
        const set = { status: 'reopened' as const, reopenings: [...fresh.reopenings, { by: me, role: op.actor.assignment!.role, at, category, reason: reason! }],
          inspectionDueAt: new Date(op.at.getTime() + s.inspectionWindowMinutes * 60_000).toISOString(), requests: [...fresh.requests, requestOf(requestKey, 'reopen', print, me, at)],
          version: fresh.version + 1, history: [...fresh.history, entry(me, at, 'reopened', { category })] };
        if (!await tx.update('sanitationRounds', fresh.id, { version: fresh.version, status: 'closed' }, set)) throw new Retry();
        const ppl = await people(await templeOf(fresh.institution), op.at);
        await notify(tx, s, fresh, 'reopened', ppl.supervisors.filter(x => x !== me), fresh.id + ':reopen:' + fresh.reopenings.length, { subject: fresh,
          title: `Round reopened: ${fresh.areaName} ${fresh.number}`, body: `Reopened (${category}); a fresh independent inspection is due by ${set.inspectionDueAt}.` });
        await tx.append(event(op, 'allowed', place, fresh.id, { ...roundFacts(fresh), category, reason: redactText(reason!), reopenings: set.reopenings.length }));
        return { round: { ...fresh, ...set }, replayed: false };
      });
    },

    // ---- Evidence photos: upload for a step (unlinked until it is recorded) and authorized, audited reads (never the Ministry). ----
    async attachEvidence(session: string, query: { round?: string | null; action?: string | null; purpose?: string | null; item?: string | null }, declaredType: string, data: Buffer) {
      const op = await operation(session, 'sanitation.evidence.attach');
      const purpose = query.purpose === 'completion' || query.purpose === 'inspection' || query.purpose === 'reinspection' || query.purpose === 'corrective' ? query.purpose : null;
      if (!purpose) return refuse(op, 'invalid_purpose', 400);
      const me = op.actor.personId;
      let round: SanitationRound, action: SanitationAction | undefined;
      if (purpose === 'corrective') {
        const { doc, ref } = await load('sanitationActions', query.action);
        await require(op, P.owner, doc ? placeOf(doc) : null, ref);
        if (doc!.owner.personId !== me) return refuse(op, 'not_action_owner', 403, placeOf(doc!), doc!.id, actionFacts(doc!));
        if (doc!.status !== 'open') return refuse(op, 'action_not_open', 409, placeOf(doc!), doc!.id, actionFacts(doc!));
        action = doc!; round = (await store.get('sanitationRounds', doc!.roundId))!;
      } else {
        const { doc, ref } = await load('sanitationRounds', query.round);
        await require(op, purpose === 'completion' ? [P.perform] : P.inspect, doc ? placeOf(doc) : null, ref);
        round = doc!;
        if (purpose === 'completion' && round.assignee?.personId !== me) return refuse(op, 'not_round_assignee', 403, placeOf(round), round.id, roundFacts(round));
        const wanted = purpose === 'completion' ? ['scheduled'] : purpose === 'inspection' ? ['submitted', 'reopened'] : ['reinspection_due'];
        if (!wanted.includes(round.status)) return refuse(op, 'round_not_open_for_' + purpose, 409, placeOf(round), round.id, roundFacts(round));
      }
      const place = placeOf(round);
      const item = purpose === 'corrective' ? action!.itemRef : typeof query.item === 'string' && round.items.some(i => i.ref === query.item) ? query.item : null;
      if (!item) return refuse(op, 'item_required', 400, place, round.id, roundFacts(round));
      const facts = { ...roundFacts(round), purpose, item, ...(action ? { action: action.id } : {}) };
      const mine = await unlinked(store, me, purpose, round.id, action?.id);
      if (mine.length >= 12) return refuse(op, 'too_many_photos', 409, place, round.id, { ...facts, attached: mine.length });
      if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place, round.id, facts);
      const processed = processReceiptImage(data, declaredType);
      if ('refused' in processed) {
        const status = processed.refused === 'image_too_large' ? 413 : processed.refused === 'unsupported_image_type' || processed.refused === 'unsupported_image_encoding' ? 415 : 400;
        return refuse(op, processed.refused, status, place, round.id, { ...facts, size: data.length, declaredType: declaredType.slice(0, 40) });
      }
      const again = mine.find(e => e.sha256 === processed.sha256 && e.itemRef === item);
      if (again) {
        await store.record(event(op, 'allowed', place, again.id, { ...facts, evidence: again.id, imageDigest: processed.sha256.slice(0, 16), replayed: true }));
        return { evidence: evidenceMeta(again), replayed: true, roundId: round.id, actionId: action?.id ?? null };
      }
      const key = `receipt-images/v1/${randomUUID()}.jpg`;
      try { await options.images.put(key, processed.bytes, processed.contentType); }
      catch (error) { if (error instanceof ObjectStoreError) return refuse(op, 'image_storage_unavailable', 503, place, round.id, facts); throw error; }
      const ev: SanitationEvidence = { id: randomUUID(), institution: round.institution, jurisdiction: round.jurisdiction, roundId: round.id, ...(action ? { actionId: action.id } : {}), itemRef: item, purpose,
        key, sha256: processed.sha256, width: processed.width, height: processed.height, size: processed.bytes.length, contentType: 'image/jpeg', uploadedBy: me, uploadedAt: op.at.toISOString(),
        status: 'unlinked', ...synthetic(op) };
      try {
        await guarded(op, place, round.id, async tx => {
          if (await tx.insert('sanitationEvidence', ev) === 'duplicate') throw new Retry();
          // Facts only: no pixels, no camera metadata, no location. The digest proves which copy was attached.
          await tx.append(event(op, 'allowed', place, ev.id, { ...facts, evidence: ev.id, storedBytes: ev.size, width: ev.width, height: ev.height, uploadBytes: processed.source.size,
            uploadType: processed.source.contentType, imageDigest: processed.sha256.slice(0, 16), metadataRemoved: true }));
        });
      } catch (error) { await options.images.delete(key).catch(() => undefined); throw error; }
      return { evidence: evidenceMeta(ev), replayed: false, roundId: round.id, actionId: action?.id ?? null };
    },
    async readEvidence(session: string, id: string) {
      const op = await operation(session, 'sanitation.evidence.read');
      const ev = uuidPattern.test(id) ? await store.get('sanitationEvidence', id) : null;
      const place = ev ? placeOf(ev) : null;
      const round = ev ? await store.get('sanitationRounds', ev.roundId) : null;
      const action = ev?.actionId ? await store.get('sanitationActions', ev.actionId) : null;
      const me = op.actor.personId, inTemple = !!place && op.actor.assignment?.institution === place.id;
      const allowed = !!place && (fullReader(op, place) || (inTemple && (round?.assignee?.personId === me || round?.submission?.by === me || action?.owner.personId === me))
        || (inTemple && ev!.status === 'unlinked' && ev!.uploadedBy === me));
      if (!allowed) return refuse(op, ev && inTemple ? 'permission_denied' : reasonFor(op, P.read, place ?? undefined), 403, place ?? undefined, ev?.id ?? id.slice(0, 64));
      if (!options.images) return refuse(op, 'image_storage_unavailable', 503, place!, ev!.id);
      const object = await options.images.get(ev!.key).catch(() => null);
      if (!object) return refuse(op, 'image_unavailable', 404, place!, ev!.id);
      await store.record(event(op, 'allowed', place!, ev!.id, { evidence: ev!.id, round: ev!.roundId, purpose: ev!.purpose, item: ev!.itemRef ?? 'none' }));
      return { body: object.body, contentType: 'image/jpeg' };
    },

    // ---- Notifications: the person's own sanitation inbox; readers also see the temple's delivery log. ----
    async notifications(session: string) {
      const op = await operation(session, 'sanitation.notification.list');
      const { temple, place } = await myTemple(op);
      if (!fullReader(op, place) && !assignedReader(op, place) && ![...P.owner, P.invoiceRecord, P.paymentApprove, P.paymentRelease, P.stockReceive, P.stockIssue].some(p => can(op, p, place, readAs(op)))) return refuse(op, reasonFor(op, [...P.read, ...P.assigned], place), 403, place, temple.id);
      const me = op.actor.personId;
      const mine = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: 'sanitation' }, 500)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const log = fullReader(op, place) ? (await store.find('ritualNotifications', { institution: temple.id, module: 'sanitation' }, 2000)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
        .map(n => ({ id: n.id, kind: n.kind, recipient: n.recipient, channel: n.channel, status: n.status, attempts: n.attempts, subjectNumber: n.subjectNumber ?? null, createdAt: n.createdAt, sentAt: n.sentAt ?? null, lastError: n.lastError ?? null, receipt: n.receipt ?? null, permanentFailure: n.permanentFailure === true, providerRef: n.channel === 'sms' ? n.providerRef ?? null : null })) : null;
      await store.record(event(op, 'allowed', place, temple.id, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length }));
      return { temple, personId: me, notifications: mine, log };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'sanitation.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.module !== 'sanitation' || n.recipient !== op.actor.personId || op.actor.assignment?.institution !== n.institution) return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', placeOf(n), n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },

    // ---- Temple report (local reporting): per area and in total for a window, from the records; the same events reach the mart. ----
    async report(session: string, query: { from?: string | null; to?: string | null } = {}) {
      const op = await operation(session, 'sanitation.report.read');
      const { temple, place } = await core.ownTemple(op, P.read, true);
      const s = (await settingsOf(temple)).settings;
      const today = istDay(op.at);
      const from = validDay(query.from) ? query.from : addDays(today, -6), to = validDay(query.to) && query.to >= from ? query.to : today;
      if (addDays(from, 92) < to) return refuse(op, 'window_too_long', 400, place, temple.id);
      const f = await figures(temple, from, to, op.at, s);
      const byArea = f.areas.sort((a, b) => a.code.localeCompare(b.code)).map(area => {
        const rs = f.rounds.filter(r => r.areaId === area.id && r.status !== 'cancelled');
        const firsts = rs.map(r => r.inspections.find(i => i.kind === 'inspection')).filter(Boolean);
        const acts = f.actions.filter(a => rs.some(r => r.id === a.roundId));
        return { area: { id: area.id, code: area.code, name: area.name, category: area.category }, rounds: rs.length, submitted: rs.filter(r => r.submission).length,
          late: rs.filter(r => r.submission?.late).length, missed: rs.filter(r => r.status === 'scheduled' && roundOverdue(r, op.at, s)).length,
          inspected: firsts.length, firstTimePass: firsts.filter(i => i!.outcome === 'pass').length, failedItems: firsts.reduce((n, i) => n + i!.results.filter(x => x.result === 'fail').length, 0),
          actions: acts.length, actionsOpen: acts.filter(a => a.status !== 'verified').length, actionsOverdue: acts.filter(a => actionOverdue(a, op.at)).length, closed: rs.filter(r => r.status === 'closed').length };
      });
      const failedItems = new Map<string, number>();
      for (const r of f.rounds) for (const i of r.inspections.filter(x => x.kind === 'inspection')) for (const x of i.results.filter(y => y.result === 'fail')) {
        const k = `${r.checklistCode}: ${r.items.find(it => it.ref === x.ref)?.text ?? x.ref}`;
        failedItems.set(k, (failedItems.get(k) ?? 0) + 1);
      }
      await store.record(event(op, 'allowed', place, temple.id, { from, to, rounds: f.summary.rounds, actions: f.summary.actionsInWindow }));
      return { temple, from, to, today, summary: f.summary, byArea, topFailures: [...failedItems.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([item, count]) => ({ item, count })) };
    },

    // ---- Ministry oversight (read only, SN-11): figures per temple in scope; a temple drill-down without free text, photos or names. ----
    async ministryView(session: string) {
      const op = await operation(session, 'sanitation.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => {
        const eff = await settingsOf(t), s = eff.settings;
        const today = istDay(op.at);
        const f = await figures(t, addDays(today, -s.ministryWindowDays), addDays(today, s.ministryWindowDays), op.at, s);
        const [module, pendingChange] = await Promise.all([core.moduleOf(t.id, 'sanitation'), store.find('changes', { templeId: t.id, module: 'sanitation', status: 'pending' }, 1)]);
        return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, module: module.state, pendingChange: pendingChange[0] ?? null, window: s.ministryWindowDays, rulesMissing: eff.missing, ...f.summary };
      }));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, today: istDay(op.at), rows, pending: sanitationPending, personId: op.actor.personId,
        canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'sanitation.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const eff = await settingsOf(t), s = eff.settings;
      const today = istDay(op.at);
      const f = await figures(t, addDays(today, -s.ministryWindowDays), addDays(today, s.ministryWindowDays), op.at, s);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { rounds: f.summary.rounds, overdueRounds: f.overdueRounds.length, actionsOverdue: f.summary.actionsOverdue }));
      const name = (p?: string) => s.ministryShowsNames ? p ?? null : null;
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, today, summary: f.summary, sources: eff.sources, operations: await opsFigures(t),
        areas: f.areas.sort((a, b) => a.code.localeCompare(b.code)).map(a => {
          const rs = f.rounds.filter(r => r.areaId === a.id && r.status !== 'cancelled');
          return { code: a.code, category: a.category, status: a.status, rounds: rs.length, missed: rs.filter(r => r.status === 'scheduled' && roundOverdue(r, op.at, s)).length,
            failed: rs.filter(r => r.inspections.some(i => i.kind === 'inspection' && i.outcome === 'fail')).length, open: rs.filter(r => !finished(r)).length };
        }),
        overdueRounds: f.overdueRounds.sort((a, b) => a.dueAt.localeCompare(b.dueAt)).map(r => ({ number: r.number, areaCode: r.areaCode, category: r.category, day: r.day, start: r.start, dueAt: r.dueAt,
          status: r.status, overdue: roundOverdue(r, op.at, s)!.kind, escalation: r.escalation?.level ?? 0, cleaner: name(r.assignee?.personId) })),
        openActions: f.openActions.sort((a, b) => a.dueAt.localeCompare(b.dueAt)).map(a => ({ number: a.number, roundNumber: a.roundNumber, areaCode: a.areaCode, severity: a.severity, kind: a.kind,
          status: a.status, dueAt: a.dueAt, overdue: actionOverdue(a, op.at), escalation: a.escalation?.level ?? 0, owner: name(a.owner.personId), workOrderNumber: a.workOrderNumber ?? null })) };
    },
  };
}
export type Sanitation = ReturnType<typeof makeSanitation>;
export { areaCategoryLabels };
