// Festival Control (Module 13). The executive officer drafts a festival plan (dates, zones and gate capacity, meal plan, processions with
// marshals and accessible diversions, temporary counters, shuttles, accessible routes, control-room contacts); a different person with policy
// approval power approves it; the control room takes it live, runs shifts, crowd counts, queue actions, incidents, notices, sanitation
// requests and shuttle departures (src/festival-ops.ts), closes it, and the executive officer writes the after-action review which a different
// person approves (src/festival-review.ts).
//     draft ─► pending ─► approved ─► live ─► closed ─► after-action review: draft ─► pending ─► approved
//                └─ returned to draft            └─ amendment ─► pending again (FE-1)
// Rules are the FE-1 … FE-13 settings (src/festival-policy.ts) in effect for the temple's district; in production every write is refused until the
// department has decided all of them. Every allowed and refused action writes an evidence event on the shared chain. Plans, shifts, incidents
// and requests carry version fences so racing writes are serialized and re-checked; request keys make retries idempotent.
// Reused: calendar and rituals (utsava entries, scheduled occurrences, priest-day fence), prasada slots and coupons, sanitation areas and rounds,
// counter station codes (Identity & Access assignments), the shared notification store and delivery adapter, the evidence chain and lineage.
import { forLine } from './approval-line.ts';
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';
import { redactText } from './evidence.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { Festival, FestivalCount, FestivalStatus, HospitalityStore, HospitalityTx, RitualNotification } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import type { RitualDelivery } from './rituals.ts';
import { counterKindLabels, festivalPending, festivalPolicy, festivalSettings, zoneKindLabels } from './festival-policy.ts';
import type { FestivalSettings } from './festival-policy.ts';
import { istDay } from './settlement.ts';

export type FestivalWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type FestivalOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; workforce?: FestivalWorkforce; delivery?: RitualDelivery };

export const P = festivalPolicy.permissions;
export const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
export const codePattern = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
export const systemActor = 'system:festival';
export const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : null;
export const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
export const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const lines = (v: unknown, max = 60) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n|;/) : []).map(x => String(x).trim()).filter(Boolean).slice(0, max);
export const flag = (v: unknown) => v === true || v === 'true' || v === 'on' || v === 'yes';
export const staffDayKey = (personId: string, day: string) => personId + ':' + day;
export const finished = (f: Pick<Festival, 'status'>) => f.status === 'closed' || f.status === 'cancelled';
export const festivalDays = (f: Pick<Festival, 'startDay' | 'endDay'>) => { const out: string[] = []; for (let d = f.startDay; d <= f.endDay; d = addDays(d, 1)) out.push(d); return out; };
export const levelOf = (count: number, capacity: number, wait: number | undefined, s: Pick<FestivalSettings, 'amberPercent' | 'redPercent' | 'redWaitMinutes'>) => {
  const percent = Math.round(count * 1000 / Math.max(capacity, 1)) / 10;
  const level: FestivalCount['level'] = percent >= s.redPercent || (wait !== undefined && wait >= s.redWaitMinutes) ? 'red' : percent >= s.amberPercent ? 'amber' : 'green';
  return { percent, level };
};
export const ackMinutes = (severity: string, s: FestivalSettings) => severity === 'critical' ? s.ackCriticalMinutes : severity === 'high' ? s.ackHighMinutes : s.ackNormalMinutes;

// Live state of the festival from its counts and queue actions: per zone the latest count (level, stale), the hold state and the planned gate rate.
export function zoneBoard(f: Pick<Festival, 'zones' | 'gates'>, counts: FestivalCount[], actions: { zone?: string; action: string; at: string; reason: string }[], at: Date, s: FestivalSettings) {
  const today = istDay(at);
  return f.zones.map(z => {
    const last = counts.filter(c => c.zone === z.code).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
    const hold = actions.filter(a => a.zone === z.code && (a.action === 'hold-entry' || a.action === 'resume')).sort((a, b) => b.at.localeCompare(a.at))[0];
    const plan = f.gates.find(g => g.zone === z.code && g.day === today);
    return { zone: z, last, stale: !last || at.getTime() - Date.parse(last.at) > s.countStaleMinutes * 60_000, held: hold?.action === 'hold-entry' ? { since: hold.at, reason: hold.reason } : null,
      planPerHour: plan?.perHour ?? null, level: last?.level ?? null };
  });
}

export function makeContext(store: HospitalityStore, access: FundAccess, options: FestivalOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, decide, placeOf, synthetic, readAs, reasonFor, activeIn, can, require } = core;
  const production = !!options.production;
  const settingsOf = async (t: Pick<TempleRecord, 'stateScope' | 'jurisdiction'> & { approvalLine?: string }) => {
    const approved = await store.find('rules', { scopeKey: t.stateScope + '|' + t.jurisdiction, status: 'approved' }, 500);
    return forLine(festivalSettings(approved.filter(v => v.rule.startsWith('FE-')), production), t);
  };
  type Effective = Awaited<ReturnType<typeof settingsOf>>;
  const policyRef = (s: Effective) => ({ version: s.policy.version, source: s.policy.source });
  const templeOf = async (institution: string) => (await options.registry.temple(institution))!;
  const numberFor = async (tx: HospitalityTx, institution: string, series: 'FES' | 'FSH' | 'FIN' | 'FAC' | 'FNT' | 'FSR' | 'FAR') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'FESTIVAL-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const full = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  const staffer = (op: Operation, place: Place) => can(op, P.staff, place) || can(op, P.report, place);
  async function myTemple(op: Operation) {
    const a = op.actor.assignment;
    const temple = a && assignmentWorkspace(a.role) === 'temple' ? await options.registry.temple(a.institution) : null;
    if (!temple) return refuse(op, a ? reasonFor(op, [...P.read, P.staff, P.report]) : 'assignment_required', 403);
    return { temple, place: { id: temple.id, jurisdiction: temple.jurisdiction } as Place };
  }
  // Production gate (FE-1 … FE-13): every write is refused until the department has decided every rule for this district.
  async function gate(op: Operation, temple: Pick<TempleRecord, 'id' | 'stateScope' | 'jurisdiction'>, place: Place) {
    const s = await settingsOf(temple);
    if (production && !s.productionReady) return refuse(op, 'festival_rules_pending', 409, place, temple.id, { missing: s.missing.join(',') });
    return s;
  }
  async function loadFestival(id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get('festivals', id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;
  const systemEvent = (action: string, institution: string, jurisdiction: string | undefined, record: string, at: Date, detail: EvidenceInput['detail']): EvidenceInput =>
    ({ actor: systemActor, actorType: 'service', action, outcome: 'allowed', institution, jurisdiction, record, correlation: randomUUID(), at, policyVersion, detail } as EvidenceInput);

  // People of the temple by what they may do (current assignments only): marshals and volunteers (shift candidates), control room, officers, approvers.
  async function people(temple: TempleRecord, at: Date) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
    const out = { staff: new Map<string, { personId: string; role: string; assignmentId: string }>(), control: new Set<string>(), officers: new Set<string>(), approvers: new Set<string>() };
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
        const ok = (p: string, extra: Record<string, unknown> = {}) => grantedPermissions(a).includes(p) && !!roleDecision(a, p, { ...resource, ...extra }, account.personId, at);
        if ((ok(P.staff) || ok(P.report)) && !out.staff.has(account.personId + '|' + a.id)) out.staff.set(account.personId + '|' + a.id, { personId: account.personId, role: a.role, assignmentId: a.id });
        if (ok(P.control)) out.control.add(account.personId);
        if (ok(P.configure)) out.officers.add(account.personId);
        if (ok(P.approve, { initiatorPersonId: 'holder-lookup:other', amountMinor: 0 })) out.approvers.add(account.personId);
      }
    }
    const staffList = [...out.staff.values()].sort((a, b) => a.personId.localeCompare(b.personId) || a.assignmentId.localeCompare(b.assignmentId));
    return { staff: staffList, control: [...out.control].sort(), officers: [...out.officers].sort(), approvers: [...out.approvers].sort() };
  }
  // Notifications (FE-13): created in the change's own transaction, one per recipient, channel and change (unique dedupe key); delivered through
  // the shared notification store and adapter (src/rituals.ts deliver).
  const channelsFor = (s: FestivalSettings) => s.channels.filter(c => c === 'in-app' || (c === 'sms' && !!options.delivery)) as ('in-app' | 'sms')[];
  async function notify(tx: HospitalityTx, s: FestivalSettings, base: { institution: string; jurisdiction?: string; synthetic?: boolean }, kind: string, recipients: string[], tag: string,
    content: { title: string; body: string; subject?: { id: string; number: string } }) {
    if (!s.notifyEvents.includes(kind)) return 0;
    const at = tx.now().toISOString();
    let created = 0;
    for (const recipient of [...new Set(recipients)]) for (const channel of channelsFor(s)) {
      const n: RitualNotification = { id: randomUUID(), dedupeKey: ['festival', kind, tag, recipient, channel].join(':'), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}),
        recipient, kind, channel, module: 'festival', ...(content.subject ? { subjectId: content.subject.id, subjectNumber: content.subject.number } : {}), title: content.title, body: content.body,
        status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, maxAttempts: s.maxAttempts, backoffSeconds: s.backoffSeconds,
        ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}), ...(base.synthetic ? { synthetic: true } : {}) };
      if (await tx.insert('ritualNotifications', n) === 'saved') created++;
    }
    return created;
  }
  // The plan changes only at the version read (racing writers re-check): returns the fresh plan or refuses.
  async function fresh(tx: HospitalityTx, id: string, expected?: number | null) {
    const f = await tx.get('festivals', id);
    if (!f) throw new Refusal('festival_not_found', 404);
    if (expected !== undefined && expected !== null && expected !== f.version) throw new Refusal('festival_changed_meanwhile', 409, { version: f.version });
    return f;
  }
  async function save(tx: HospitalityTx, f: Festival, set: Partial<Festival>, action: string, by: string, at: string, detail?: Record<string, string | number | boolean>) {
    const next = { ...set, version: f.version + 1, history: [...f.history, entry(by, at, action, detail)] };
    if (!await tx.update('festivals', f.id, { version: f.version }, next)) throw new Retry();
    return { ...f, ...next } as Festival;
  }
  const facts = (f: Pick<Festival, 'id' | 'number' | 'code' | 'startDay' | 'endDay'>) => ({ festival: f.id, festivalNumber: f.number, code: f.code, startDay: f.startDay, endDay: f.endDay });

  // Extra readiness checks registered by other festival services (pre-GCP batch 9: open calendar-version reviews and demand forecasts, src/festival-planning.ts).
  const readinessHooks: ((f: Festival, at: Date, phase: 'submit' | 'live') => Promise<{ code: string; text: string }[]>)[] = [];

  return { store, core, options, settingsOf, templeOf, numberFor, full, staffer, myTemple, gate, loadFestival, lineageEvents, systemEvent, people, notify, fresh, save, facts, policyRef, production, readinessHooks };
}
export type FestivalCtx = ReturnType<typeof makeContext>;
export function makeFestival(store: HospitalityStore, access: FundAccess, options: FestivalOptions) {
  const ctx = makeContext(store, access, options);
  return { ctx, ...makePlan(ctx) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Plan: sections, readiness, submit, decide, go live, close, cancel; reads.
function makePlan(ctx: FestivalCtx) {
  const { store, core, options, settingsOf, templeOf, numberFor, full, staffer, myTemple, gate, loadFestival, lineageEvents, systemEvent, people, notify, fresh, save, facts, policyRef } = ctx;
  const { operation, event, refuse, guarded, decide, placeOf, synthetic, readAs, reasonFor, activeIn, can, require } = core;
  const sectionKeys = ['zones', 'processions', 'gates', 'meals', 'counters', 'shuttles', 'routes', 'contacts'] as const;
  type Section = typeof sectionKeys[number];

  // One section item from the form or JSON body, validated against the rule settings and the plan. Returns the item and its key.
  async function parseItem(section: Section, body: Record<string, unknown>, f: Festival, s: FestivalSettings, temple: TempleRecord, at: Date): Promise<{ item: never; key: string } | { error: string }> {
    const ret = (item: unknown, key: string) => ({ item: item as never, key });
    const upper = (v: unknown) => typeof v === 'string' && codePattern.test(v.trim().toUpperCase()) ? v.trim().toUpperCase() : null;
    const hhmm = (v: unknown) => typeof v === 'string' && timePattern.test(v.trim()) ? v.trim() : null;
    const day = (v: unknown) => validDay(v) && v >= f.startDay && v <= f.endDay ? v : null;
    if (section === 'zones') {
      const code = upper(body.code), name = text(body.name, 3, 80), kind = typeof body.kind === 'string' && zoneKindLabels.some(([k]) => k === body.kind) ? body.kind : null, capacity = intOf(body.capacity);
      const areaCode = typeof body.areaCode === 'string' && body.areaCode.trim() ? body.areaCode.trim().toUpperCase() : undefined;
      if (!code || !name || !kind || capacity === null || capacity < 10 || capacity > 200_000) return { error: !code ? 'invalid_zone_code' : !name ? 'name_required' : !kind ? 'invalid_zone_kind' : 'invalid_capacity' };
      if (areaCode) { const [area] = await store.find('sanitationAreas', { institution: f.institution, code: areaCode }); if (!area || area.status !== 'active') return { error: 'sanitation_area_not_found' }; }
      return ret({ code, name, kind, capacity, ...(areaCode ? { areaCode } : {}), accessible: flag(body.accessible) }, code);
    }
    if (section === 'processions') {
      const d = day(body.day), name = text(body.name, 3, 80), start = hhmm(body.start), end = hhmm(body.end), route = lines(body.route, s.maxWaypoints + 1), diversion = lines(body.diversion, s.maxWaypoints + 1);
      const marshal = typeof body.marshal === 'string' ? body.marshal.trim() : '';
      if (!d || !name || !start || !end || end <= start) return { error: !d ? 'invalid_day' : !name ? 'name_required' : 'invalid_time_window' };
      if (route.length < 2 || route.length > s.maxWaypoints) return { error: 'invalid_route' };
      if (diversion.length > s.maxWaypoints || (s.diversionRequired && diversion.length < 2)) return { error: 'accessible_diversion_required' };
      if (s.marshalRequired && !marshal) return { error: 'marshal_required' };
      if (marshal && !(await people(temple, at)).staff.some(x => x.personId === marshal)) return { error: 'marshal_not_eligible' };
      const occurrenceNumber = typeof body.occurrence === 'string' && body.occurrence.trim() ? body.occurrence.trim() : undefined;
      if (occurrenceNumber) { const [o] = await store.find('ritualOccurrences', { institution: f.institution, number: occurrenceNumber }); if (!o || o.day !== d || o.status === 'cancelled') return { error: 'occurrence_not_found' }; }
      if (f.processions.filter(p => p.day === d && p.id !== body.id).length >= s.maxProcessionsPerDay && !f.processions.some(p => p.id === body.id)) return { error: 'too_many_processions' };
      if (f.processions.some(p => p.id !== body.id && p.day === d && p.name.toLowerCase() === name.toLowerCase())) return { error: 'procession_exists' };
      const id = typeof body.id === 'string' && f.processions.some(p => p.id === body.id) ? body.id : randomUUID();
      const prior = f.processions.find(p => p.id === id);
      return ret({ id, day: d, name, start, end, marshal, route, diversion, ...(occurrenceNumber ? { occurrenceNumber } : {}), status: prior?.status ?? 'planned' }, id);
    }
    if (section === 'gates') {
      const zone = upper(body.zone), d = day(body.day), perHour = intOf(body.perHour);
      const z = f.zones.find(x => x.code === zone);
      if (!z || z.kind !== 'gate') return { error: 'zone_is_not_a_gate' };
      if (!d) return { error: 'invalid_day' };
      const ceiling = Math.floor(s.maxGatePerHour * (100 - s.headroomPercent) / 100);
      if (perHour === null || perHour < 1 || perHour > ceiling) return { error: 'gate_rate_above_safe_maximum' };
      return ret({ zone, day: d, perHour }, zone + '|' + d);
    }
    if (section === 'meals') {
      const offering = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
      const d = day(body.day), planned = intOf(body.planned);
      if (!offering || offering.institution !== f.institution || offering.status === 'retired') return { error: 'offering_not_found' };
      if (!d) return { error: 'invalid_day' };
      if (planned === null || planned < 1 || planned > 1_000_000) return { error: 'invalid_planned_quantity' };
      return ret({ offeringId: offering.id, offeringName: offering.name, day: d, planned }, offering.id + '|' + d);
    }
    if (section === 'counters') {
      const code = upper(body.code), name = text(body.name, 3, 80), location = text(body.location, 3, 120), kind = typeof body.kind === 'string' && s.counterKinds.includes(body.kind) ? body.kind : null;
      const from = hhmm(body.from), to = hhmm(body.to), station = typeof body.station === 'string' && body.station.trim() ? body.station.trim().slice(0, 40) : undefined;
      if (!code || !name || !location || !kind) return { error: !code ? 'invalid_counter_code' : !name ? 'name_required' : !location ? 'location_required' : 'invalid_counter_kind' };
      if (!from || !to || to <= from) return { error: 'invalid_time_window' };
      if (!f.counters.some(c => c.code === code) && f.counters.length >= s.maxTemporaryCounters) return { error: 'too_many_counters' };
      return ret({ code, kind, name, location, from, to, ...(station ? { station } : {}), sessions: f.counters.find(c => c.code === code)?.sessions ?? [] }, code);
    }
    if (section === 'shuttles') {
      const code = upper(body.code), name = text(body.name, 3, 80), stops = lines(body.stops, 30), departures = [...new Set(lines(body.departures, 400).map(x => x.slice(0, 5)))].sort(), capacity = intOf(body.capacity);
      if (!code || !name) return { error: !code ? 'invalid_shuttle_code' : 'name_required' };
      if (stops.length < 2) return { error: 'stops_required' };
      if (!departures.length || departures.length > s.maxDeparturesPerDay || departures.some(t => !timePattern.test(t))) return { error: 'invalid_departures' };
      if (capacity === null || capacity < 1 || capacity > 500) return { error: 'invalid_capacity' };
      return ret({ code, name, stops, departures, capacity, accessible: flag(body.accessible) }, code);
    }
    if (section === 'routes') {
      const code = upper(body.code), name = text(body.name, 3, 80), from = text(body.from, 2, 80), to = text(body.to, 2, 80), point = text(body.assistancePoint, 3, 100), wheelchairs = intOf(body.wheelchairs ?? '0');
      if (!code || !name || !from || !to || !point) return { error: !code ? 'invalid_route_code' : !name ? 'name_required' : !from || !to ? 'route_ends_required' : 'assistance_point_required' };
      if (wheelchairs === null || wheelchairs > 500) return { error: 'invalid_wheelchairs' };
      return ret({ code, name, from, to, stepFree: flag(body.stepFree), wheelchairs, assistancePoint: point }, code);
    }
    const desk = text(body.desk, 3, 60), name = text(body.name, 3, 80), phone = typeof body.phone === 'string' && /^[6-9]\d{9}$/.test(body.phone.trim()) ? body.phone.trim() : null, hours = text(body.hours, 3, 60);
    if (!desk || !name || !phone || !hours) return { error: !desk ? 'desk_required' : !name ? 'name_required' : !phone ? 'invalid_phone' : 'hours_required' };
    return ret({ desk, name, phone, hours }, desk.toLowerCase() + '|' + name.toLowerCase());
  }
  const keyOfItem = (section: Section, i: Record<string, unknown>) => section === 'zones' || section === 'counters' || section === 'shuttles' || section === 'routes' ? String(i.code) : section === 'processions' ? String(i.id)
    : section === 'gates' ? i.zone + '|' + i.day : section === 'meals' ? i.offeringId + '|' + i.day : String(i.desk).toLowerCase() + '|' + String(i.name).toLowerCase();

  // What a plan still needs (FE-1, 2, 3, 7, 8, 9). `submit` checks structure and the lead time; `live` also checks meal capacity, sanitation rounds and the accessible options.
  async function readiness(f: Festival, s: FestivalSettings, at: Date, phase: 'submit' | 'live') {
    const problems: { code: string; text: string }[] = [];
    const add = (code: string, t: string) => problems.push({ code, text: t });
    const today = istDay(at);
    if (!f.zones.length) add('zones_required', 'Add at least one zone.');
    if (phase === 'submit' && addDays(today, s.minLeadDays) > f.startDay) add('lead_time', `Submit at least ${s.minLeadDays} day(s) before the first day (${f.startDay}).`);
    if (f.contacts.length < s.minContacts) add('contacts_required', `At least ${s.minContacts} control-room contact(s) are needed (${f.contacts.length} listed).`);
    for (const p of f.processions) if (!p.marshal && s.marshalRequired) add('marshal_required', `Procession "${p.name}" needs a marshal.`);
    if (s.accessibleRouteRequired && !f.routes.some(r => r.stepFree)) add('accessible_route_required', 'Add at least one step-free accessible route.');
    if (s.accessibleShuttleRequired && f.shuttles.length && !f.shuttles.some(x => x.accessible)) add('accessible_shuttle_required', 'Shuttles run, but none is accessible.');
    for (const g of f.gates) if (!f.zones.some(z => z.code === g.zone)) add('gate_zone_missing', `Gate plan for removed zone ${g.zone}.`);
    if (phase === 'live') {
      if (s.mealWithinSlots) for (const m of f.meals) {
        const slots = (await store.find('slots', { institution: f.institution, offeringId: m.offeringId, date: m.day }, 500)).filter(x => x.status === 'open');
        const capacity = slots.reduce((n, x) => n + x.capacity, 0);
        if (capacity < m.planned) add('meal_over_capacity', `${m.offeringName} on ${m.day}: ${m.planned} planned but approved service slots hold ${capacity}.`);
      }
      if (s.minRoundsPerAreaPerDay > 0) for (const z of f.zones.filter(x => x.areaCode)) {
        const [area] = await store.find('sanitationAreas', { institution: f.institution, code: z.areaCode });
        if (!area) { add('sanitation_area_missing', `Zone ${z.code} links sanitation area ${z.areaCode}, which is not registered.`); continue; }
        const rounds = (await store.find('sanitationRounds', { institution: f.institution, areaId: area.id }, 5000)).filter(r => r.status !== 'cancelled');
        for (const d of festivalDays(f)) if (rounds.filter(r => r.day === d).length < s.minRoundsPerAreaPerDay) add('sanitation_rounds', `${z.areaCode} has fewer than ${s.minRoundsPerAreaPerDay} rounds on ${d}.`);
      }
    }
    for (const hook of ctx.readinessHooks) problems.push(...await hook(f, at, phase));
    return problems;
  }

  const editable = (f: Festival, section?: Section) => f.status === 'draft' || f.status === 'approved' || f.status === 'pending' || (f.status === 'live' && section === 'contacts');
  const overlapDay = (f: Festival, d: string) => d >= f.startDay && d <= f.endDay;

  return {
    // ---- Overview: festivals of the temple (readers: all; marshals and volunteers: approved, live or closed festivals they work on). ----
    async overview(session: string) {
      const op = await operation(session, 'festival.overview.read');
      const { temple, place } = await myTemple(op);
      const isFull = full(op, place);
      if (!isFull && !staffer(op, place)) return refuse(op, reasonFor(op, [...P.read, P.staff, P.report], place), 403, place, temple.id);
      const eff = await settingsOf(temple);
      const [festivals, module, reviews] = await Promise.all([store.find('festivals', { institution: temple.id }, 500), core.moduleOf(temple.id, 'festivals'), store.find('festivalReviews', { institution: temple.id }, 500)]);
      const me = op.actor.personId;
      let shown = festivals;
      if (!isFull) {
        const mine = await store.find('festivalShifts', { institution: temple.id }, 20000);
        const ids = new Set(mine.filter(sh => sh.assignees.some(a => a.personId === me)).map(sh => sh.festivalId));
        shown = festivals.filter(f => f.status === 'live' || ids.has(f.id));
      }
      await store.record(event(op, 'allowed', place, temple.id, { mode: isFull ? 'temple' : 'assigned', festivals: shown.length }));
      return { mode: isFull ? 'temple' as const : 'assigned' as const, temple, place, today: istDay(op.at), personId: me,
        festivals: shown.sort((a, b) => b.startDay.localeCompare(a.startDay)).map(f => ({ ...f, review: reviews.find(r => r.festivalId === f.id) ?? null })),
        settings: eff.settings, sources: eff.sources, productionReady: eff.productionReady, moduleState: module.state,
        can: { configure: can(op, P.configure, place), decide: can(op, P.decide, place), approve: can(op, P.approve, place, readAs(op)), control: can(op, P.control, place), report: can(op, P.report, place), read: isFull } };
    },
    // Eligible people and choices for the drawers (those who may configure or run the festival only).
    async choices(session: string) {
      const op = await operation(session, 'festival.people.read');
      const { temple, place } = await myTemple(op);
      if (!(can(op, P.configure, place) || can(op, P.control, place))) return { staff: [], offerings: [], areas: [], occurrences: [], rounds: [] };
      const [found, offerings, areas, occurrences, rounds] = await Promise.all([people(temple, op.at), store.find('offerings', { institution: temple.id }, 2000), store.find('sanitationAreas', { institution: temple.id }, 2000),
        store.find('ritualOccurrences', { institution: temple.id, day: { $gte: istDay(op.at) }, status: 'scheduled' }, 500), store.find('sanitationRounds', { institution: temple.id, day: { $gte: istDay(op.at) } }, 1000)]);
      return { staff: found.staff, offerings: offerings.filter(o => o.status !== 'retired').map(o => ({ id: o.id, name: o.name, kind: o.kind })), areas: areas.filter(a => a.status === 'active').map(a => ({ id: a.id, code: a.code, name: a.name })),
        occurrences: occurrences.slice(0, 200).map(o => ({ number: o.number, itemName: o.itemName, day: o.day, start: o.start })),
        rounds: rounds.filter(r => r.status === 'scheduled').slice(0, 300).map(r => ({ id: r.id, number: r.number, areaCode: r.areaCode ?? r.areaName, areaId: r.areaId, day: r.day, start: r.start })) };
    },

    async calendarChoices(session: string) {
      const op = await operation(session, 'festival.people.read');
      const { temple, place } = await myTemple(op);
      if (!can(op, P.configure, place)) return [];
      const [local, statewide] = await Promise.all([
        store.find('ritualSources', { institution: temple.id, status: 'approved' }, 500),
        store.find('ritualSources', { scope: 'state', stateScope: temple.stateScope, status: 'approved' }, 500),
      ]);
      return [...new Map([...local,...statewide].map(s => [s.id,s])).values()].flatMap(s => s.entries.map(x => ({
        source: s.id, ref: x.ref, day: x.day, label: [x.day, x.festival, x.tithi, s.edition, s.number].filter(Boolean).join(' · '),
      }))).sort((a,b) => a.day.localeCompare(b.day));
    },

    // ---- 1. Create a plan (FE-1): code, name, dates, an optional approved utsava or panchanga entry from the calendar (provenance kept). ----
    async create(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.create');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const name = text(body.name, 3, 100), reason = text(body.reason, 5, 250);
      const startDay = validDay(body.startDay) ? body.startDay : null, endDay = validDay(body.endDay) ? body.endDay : null;
      const today = istDay(op.at);
      const days = startDay && endDay ? Math.round((Date.parse(endDay + 'T12:00:00Z') - Date.parse(startDay + 'T12:00:00Z')) / 86_400_000) + 1 : 0;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_festival_code' : !name ? 'name_required' : !startDay || !endDay || endDay < startDay ? 'invalid_dates' : startDay < today ? 'start_in_the_past'
        : days > s.maxFestivalDays ? 'festival_too_long' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      let calendarRef: Festival['calendarRef'];
      const sourceId = typeof body.utsavaSource === 'string' && body.utsavaSource ? body.utsavaSource : null;
      if (sourceId) {
        const src = uuidPattern.test(sourceId) ? await store.get('ritualSources', sourceId) : null;
        const entryRef = typeof body.utsavaEntry === 'string' ? body.utsavaEntry.trim() : '';
        const e = src?.entries.find(x => x.ref === entryRef);
        const mine = !!src && src.status === 'approved' && (src.institution === temple.id || (src.scope === 'state' && src.stateScope === temple.stateScope));
        if (!src || !mine || !e || e.day < startDay! || e.day > endDay!) return refuse(op, 'calendar_entry_not_found', 400, place, undefined, { field: 'calendar_entry_not_found' });
        calendarRef = { sourceId: src.id, sourceNumber: src.number, kind: src.kind, edition: src.edition, checksum: src.checksum, entryRef: e.ref, ...(e.festival ? { festival: e.festival } : {}), ...(e.tithi ? { tithi: e.tithi } : {}) };
      }
      const print = fingerprint({ code, name, startDay, endDay, calendarRef: calendarRef?.entryRef ?? null });
      const eff = await settingsOf(temple);
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'festivals', ['not_requested', 'suspended']);
        const [existing] = await tx.find('festivals', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.draftedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { code: existing.code });
          await tx.append(event(op, 'allowed', place, existing.id, { ...facts(existing), replayed: true }));
          return { festival: existing, replayed: true };
        }
        const at = op.at.toISOString();
        const { seq, number } = await numberFor(tx, temple.id, 'FES');
        const f: Festival = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, code: code!, name: name!, startDay: startDay!, endDay: endDay!, ...(calendarRef ? { calendarRef } : {}),
          status: 'draft', requestKey: requestKey!, fingerprint: print, zones: [], processions: [], gates: [], meals: [], counters: [], shuttles: [], routes: [], contacts: [], draftedBy: op.actor.personId, draftedAt: at,
          version: 1, history: [entry(op.actor.personId, at, 'created', { days })], policy: policyRef(eff), ...synthetic(op) };
        if (await tx.insert('festivals', f) === 'duplicate') throw new Refusal('festival_code_taken', 409, { code: code! });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), days, ...(calendarRef ? { calendarEntry: calendarRef.entryRef, calendarSource: calendarRef.sourceNumber } : {}), name: redactText(f.name), reason: redactText(reason!) }));
        return { festival: f, replayed: false };
      });
    },

    // ---- 2. Plan sections (FE-2 … FE-8): add or replace an item, or remove one, under the plan's version fence. ----
    async amend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.plan.amend');
      const { doc, ref } = await loadFestival(body.festival);
      const section = typeof body.section === 'string' && (sectionKeys as readonly string[]).includes(body.section) ? body.section as Section : null;
      await require(op, [P.configure, ...(section === 'contacts' ? [P.control] : [])], doc ? placeOf(doc) : null, ref);
      const f0 = doc!, place = placeOf(f0), temple = await templeOf(f0.institution);
      const s = (await gate(op, temple, place)).settings;
      const removing = body.action === 'remove', expected = intOf(body.version);
      if (!section) return refuse(op, 'invalid_section', 400, place, f0.id);
      if (!editable(f0, section)) return refuse(op, 'festival_not_editable', 409, place, f0.id, { status: f0.status });
      const parsed = removing ? null : await parseItem(section, body, f0, s, temple, op.at);
      if (parsed && 'error' in parsed) return refuse(op, parsed.error, 400, place, f0.id, { field: parsed.error, section });
      const removeKey = removing ? (typeof body.key === 'string' ? body.key : '') : '';
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals', ['not_requested', 'suspended']);
        const f = await fresh(tx, f0.id, expected);
        if (!editable(f, section)) throw new Refusal('festival_not_editable', 409, { status: f.status });
        const list = [...f[section]] as Record<string, unknown>[];
        const at = op.at.toISOString();
        if (removing) {
          const i = list.findIndex(x => keyOfItem(section, x) === removeKey);
          if (i < 0) throw new Refusal('item_not_found', 404);
          if (section === 'processions' && (list[i] as { status?: string }).status !== 'planned') throw new Refusal('procession_already_started', 409);
          if (section === 'counters' && (list[i] as { sessions?: unknown[] }).sessions?.length) throw new Refusal('counter_already_used', 409);
          list.splice(i, 1);
        } else {
          const { item, key } = parsed as { item: Record<string, unknown>; key: string };
          const i = list.findIndex(x => keyOfItem(section, x) === key);
          if (i >= 0) list[i] = item; else list.push(item);
        }
        // An approved plan that changes goes back for approval (FE-1); a live plan changes only its contacts, which never need approval.
        const reapprove = f.status === 'approved' && s.reapproveAmendments && section !== 'contacts';
        const set: Partial<Festival> = { [section]: list, ...(reapprove ? { status: 'draft' as FestivalStatus } : {}), ...(f.status === 'pending' ? { status: 'draft' as FestivalStatus } : {}) } as Partial<Festival>;
        const saved = await save(tx, f, set, removing ? 'removed ' + section : 'saved ' + section, op.actor.personId, at, { section, ...(reapprove ? { reapproval: true } : {}) });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), section, change: removing ? 'remove' : 'save', items: list.length, ...(reapprove || f.status === 'pending' ? { backToDraft: true } : {}) }));
        return { festival: saved };
      });
    },

    // ---- 3. Submit for approval (FE-1): readiness is checked; the approvers are notified. ----
    async submit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.submit');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.configure], doc ? placeOf(doc) : null, ref);
      const f0 = doc!, place = placeOf(f0), temple = await templeOf(f0.institution);
      const eff = await gate(op, temple, place), s = eff.settings;
      if (f0.status !== 'draft') return refuse(op, 'festival_not_draft', 409, place, f0.id, { status: f0.status });
      const problems = await readiness(f0, s, op.at, 'submit');
      if (problems.length) return refuse(op, problems[0].code, 409, place, f0.id, { problems: problems.map(p => p.code).join(','), count: problems.length });
      const found = await people(temple, op.at);
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals', ['not_requested', 'suspended']);
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (f.status !== 'draft') throw new Refusal('festival_not_draft', 409, { status: f.status });
        const at = op.at.toISOString();
        // Without an approval step (FE-1 planApproval = false) the plan is approved at once; the record says no approval was required.
        const auto = !s.planApproval;
        const saved = await save(tx, f, { status: auto ? 'approved' : 'pending', submittedBy: op.actor.personId, submittedAt: at,
          ...(auto ? { decision: { by: systemActor, role: 'none', at, outcome: 'approved' as const, note: 'FE-1: no independent approval required' } } : {}) }, 'submitted', op.actor.personId, at, { approvalRequired: !auto });
        if (!auto) await notify(tx, s, f, 'plan_submitted', found.approvers.filter(p => p !== op.actor.personId), `${f.id}:${saved.version}`, { subject: f, title: `Festival plan awaiting approval: ${f.name}`, body: `${f.number} (${f.startDay} to ${f.endDay}) was submitted for approval.` });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), approvalRequired: !auto, zones: f.zones.length, processions: f.processions.length, counters: f.counters.length, shuttles: f.shuttles.length }));
        return { festival: saved };
      });
    },
    // ---- 4. Decision on a plan (FE-1): policy approval power with a current authority instrument; never the person who submitted it. ----
    async decidePlan(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.decide');
      const { doc, ref } = await loadFestival(body.festival);
      const place = doc ? placeOf(doc) : null;
      const initiator = doc?.submittedBy ?? doc?.draftedBy;
      const extra = { initiatorPersonId: initiator, amountMinor: 0 };
      if (doc && initiator === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: initiator + ':other' })) return refuse(op, 'self_review_refused', 403, place!, doc.id);
      await require(op, [P.approve], place, ref, extra);
      const f0 = doc!, authority = decide(op, P.approve, place!, extra);
      const temple = await templeOf(f0.institution);
      const s = (await gate(op, temple, place!)).settings;
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'return' ? 'returned' as const : null;
      const note = text(body.note, 5, 300);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'reason_required', 400, place!, f0.id);
      if (f0.status !== 'pending') return refuse(op, 'festival_not_pending', 409, place!, f0.id, { status: f0.status });
      const found = await people(temple, op.at);
      return guarded(op, place!, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals', ['not_requested', 'suspended']);
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (f.status !== 'pending') throw new Refusal('festival_not_pending', 409, { status: f.status });
        const at = op.at.toISOString();
        const decision = { by: op.actor.personId, role: op.actor.assignment!.role, at, outcome, note: note!, ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}) };
        const saved = await save(tx, f, { status: outcome === 'approved' ? 'approved' : 'draft', decision }, outcome === 'approved' ? 'approved' : 'returned', op.actor.personId, at, { outcome });
        await notify(tx, s, f, 'plan_decided', found.officers.filter(p => p !== op.actor.personId), `${f.id}:${saved.version}`, { subject: f, title: `Festival plan ${outcome}: ${f.name}`, body: `${f.number} was ${outcome}. ${note}` });
        await tx.append(event(op, 'allowed', place!, f.id, { ...facts(f), outcome, submittedBy: f.submittedBy ?? '', authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }));
        return { festival: saved };
      });
    },
    // ---- 5. Go live (control room): the approved plan, from the earliest day allowed, with the live-phase readiness checks. ----
    async goLive(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.golive');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.control], doc ? placeOf(doc) : null, ref);
      const f0 = doc!, place = placeOf(f0), temple = await templeOf(f0.institution);
      const s = (await gate(op, temple, place)).settings;
      const today = istDay(op.at);
      if (f0.status !== 'approved') return refuse(op, 'festival_not_approved', 409, place, f0.id, { status: f0.status });
      if (today < addDays(f0.startDay, -s.goLiveEarlyDays)) return refuse(op, 'too_early_to_go_live', 409, place, f0.id, { startDay: f0.startDay });
      if (today > f0.endDay) return refuse(op, 'festival_period_over', 409, place, f0.id, { endDay: f0.endDay });
      const problems = await readiness(f0, s, op.at, 'live');
      if (problems.length) return refuse(op, problems[0].code, 409, place, f0.id, { problems: problems.map(p => p.code).join(','), count: problems.length });
      const found = await people(temple, op.at);
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals');
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (f.status !== 'approved') throw new Refusal('festival_not_approved', 409, { status: f.status });
        const at = op.at.toISOString();
        const saved = await save(tx, f, { status: 'live', liveAt: at, liveBy: op.actor.personId }, 'live', op.actor.personId, at);
        await notify(tx, s, f, 'notice_published', [...found.control, ...found.officers].filter(p => p !== op.actor.personId), `${f.id}:live`, { subject: f, title: `Festival live: ${f.name}`, body: `${f.number} is now live.` });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), liveAt: at }));
        return { festival: saved };
      });
    },
    // ---- 6. Close (control room or executive officer): ends operations; the after-action review is then due (FE-12). ----
    async close(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.close');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.control, P.configure], doc ? placeOf(doc) : null, ref);
      const f0 = doc!, place = placeOf(f0), temple = await templeOf(f0.institution);
      const s = (await gate(op, temple, place)).settings;
      const note = text(body.note, 5, 300), today = istDay(op.at);
      if (f0.status !== 'live') return refuse(op, 'festival_not_live', 409, place, f0.id, { status: f0.status });
      if (!note) return refuse(op, 'reason_required', 400, place, f0.id);
      if (today < f0.endDay && body.early !== 'yes') return refuse(op, 'festival_not_over', 409, place, f0.id, { endDay: f0.endDay });
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals', ['not_requested', 'suspended']);
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (f.status !== 'live') throw new Refusal('festival_not_live', 409, { status: f.status });
        const at = op.at.toISOString();
        // Counters still open are closed with the festival; open incidents stay open (the control room owns them) and are flagged in the review.
        const counters = f.counters.map(c => ({ ...c, sessions: c.sessions.map(x => x.closedAt ? x : { ...x, closedAt: at, closedBy: op.actor.personId, late: true }) }));
        const saved = await save(tx, f, { status: 'closed', closedAt: at, closedBy: op.actor.personId, closeNote: note!, reviewDue: addDays(today, s.reviewDueDays), counters }, 'closed', op.actor.personId, at, { early: today < f.endDay });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), reviewDue: saved.reviewDue ?? '', early: today < f.endDay, note: redactText(note!) }));
        return { festival: saved };
      });
    },
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.cancel');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.configure], doc ? placeOf(doc) : null, ref);
      const f0 = doc!, place = placeOf(f0);
      await gate(op, await templeOf(f0.institution), place);
      const reason = text(body.reason, 5, 300);
      if (!reason) return refuse(op, 'reason_required', 400, place, f0.id);
      if (!['draft', 'pending', 'approved'].includes(f0.status)) return refuse(op, 'festival_not_cancellable', 409, place, f0.id, { status: f0.status });
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals', ['not_requested', 'suspended']);
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (!['draft', 'pending', 'approved'].includes(f.status)) throw new Refusal('festival_not_cancellable', 409, { status: f.status });
        const at = op.at.toISOString();
        const saved = await save(tx, f, { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason } }, 'cancelled', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), reason: redactText(reason) }));
        return { festival: saved };
      });
    },
    // Readiness for the page and the live checklist.
    async readinessOf(f: Festival, at: Date, phase: 'submit' | 'live') { return readiness(f, (await settingsOf(await templeOf(f.institution))).settings, at, phase); },
    overlapDay,
  };
}
export type FestivalPlan = ReturnType<typeof makeFestival>;
export { counterKindLabels, festivalPending };
export type { RegistryScope, Place };
export { istInstant };
