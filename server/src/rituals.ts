// Calendar and ritual fulfilment (module 11, first slice): the ritual lead picks one of the temple's own approved sevas and schedules dated
// occurrences (once, or a bounded daily or weekly recurrence) in Asia/Kolkata wall-clock time; the executive officer declares whole-day
// temple blackouts, which no occurrence may fall on; the ritual lead assigns an eligible priest, never to two overlapping rituals; and the
// assigned priest (or the ritual lead on their behalf) records fulfilment, or the ritual lead cancels with a reason:
//     approved seva ──► occurrence(s) (blackout days skipped) ──► priest assigned (no overlap) ──► fulfilled | cancelled
// Rules are enforced here, on the server, with the Identity & Access role decision on the record's own temple. Every allowed and refused
// action writes an evidence event on the shared chain (forwarded through the outbox to the reporting mart) carrying the occurrence, series
// and seva identifiers that link them. Calendar days and priests carry version fences so that racing writes are serialized and re-checked.
import { createHash, randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import { redactText } from './evidence.ts';
import type { EvidenceEvent } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, addDays, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityTx, HospitalityStore, RitualDay, RitualOccurrence, RitualRequest, RitualSeries } from './hospitality-store.ts';
import type { Definition } from './offerings.ts';
import { reviewOf } from './offerings.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';
import { ritualsPending, ritualsPolicy } from './rituals-policy.ts';
import { istDay } from './settlement.ts';
import type { CatalogueItem } from './ticketing.ts';

// The temple's darshan and seva catalogue (read only): items by ID and by temple, and statewide definitions for adopted items.
export type RitualCatalogue = {
  item(id: string): Promise<CatalogueItem | null>;
  list(scope: { institution: string; jurisdiction?: string }): Promise<CatalogueItem[]>;
  definition?(id: string): Promise<Definition | null>;
};
export type RitualWorkforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type RitualsOptions = HospitalityOptions & { evidenceLog?: { all(): Promise<EvidenceEvent[]> }; catalogue?: RitualCatalogue; workforce?: RitualWorkforce };

const P = ritualsPolicy.permissions;
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
const policyRef = { version: ritualsPolicy.version, source: ritualsPolicy.source };
const blackoutCategories = new Map(ritualsPolicy.blackoutCategories);
const cancelCategories = new Map(ritualsPolicy.cancelCategories);
const intOf = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const timeOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
// Day of the week of an IST calendar date (0 = Sunday); noon UTC is the same date in IST.
export const weekdayOf = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
const dayKey = (institution: string, day: string) => institution + ':' + day;
const dateOf = (v: Date | string | undefined) => v === undefined ? undefined : new Date(v);
const current = (a: Assignment, now: Date) => !a.revoked && dateOf(a.validFrom)! <= now && (!a.validUntil || dateOf(a.validUntil)! > now);
const overlaps = (a: Pick<RitualOccurrence, 'startsAt' | 'endsAt'>, b: Pick<RitualOccurrence, 'startsAt' | 'endsAt'>, bufferMinutes: number) => {
  const pad = bufferMinutes * 60_000;
  return Date.parse(a.startsAt) < Date.parse(b.endsAt) + pad && Date.parse(b.startsAt) < Date.parse(a.endsAt) + pad;
};

// The dates a scheduling request asks for (before blackouts are applied): one date, every day, or chosen weekdays, from start to until.
export function seriesDays(repeat: 'once' | 'daily' | 'weekly', startDay: string, until: string, weekdays: number[]) {
  if (repeat === 'once') return [startDay];
  const days: string[] = [];
  for (let d = startDay; d <= until && days.length <= ritualsPolicy.maxOccurrencesPerSeries; d = addDays(d, 1)) {
    if (repeat === 'daily' || weekdays.includes(weekdayOf(d))) days.push(d);
  }
  return days;
}

export function makeRituals(store: HospitalityStore, access: FundAccess, options: RitualsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, readAs, reasonFor } = core;

  const numberFor = async (tx: HospitalityTx, institution: string, series: 'RIT' | 'RSR') => {
    const temple = await options.registry.temple(institution);
    const seq = await tx.nextNumber(institution, 'RITUAL-' + series);
    return { seq, number: `${temple?.registryCode ?? institution}/${series}/${String(seq).padStart(6, '0')}` };
  };
  const fullReader = (op: Operation, place: Place) => P.read.some(p => can(op, p, place, readAs(op)));
  const assignedReader = (op: Operation, place: Place) => P.assigned.some(p => can(op, p, place));
  const occFacts = (o: RitualOccurrence) => ({ occurrence: o.id, occurrenceNumber: o.number, series: o.seriesId, seriesNumber: o.seriesNumber, seva: o.itemId, day: o.day, start: o.start });
  const now = (op: Operation) => op.at;
  const overdue = (o: RitualOccurrence, at: Date) => o.status === 'scheduled' && Date.parse(o.endsAt) <= at.getTime();
  const fulfilmentCloses = (o: RitualOccurrence) => Date.parse(o.endsAt) + ritualsPolicy.fulfilmentWindowDays * 86_400_000;
  const view = (o: RitualOccurrence, at: Date) => ({ ...o, overdue: overdue(o, at) });
  async function load<K extends 'ritualOccurrences' | 'ritualSeries'>(kind: K, id: unknown) {
    const doc = typeof id === 'string' && uuidPattern.test(id) ? await store.get(kind, id) : null;
    return { doc, ref: typeof id === 'string' ? id.slice(0, 64) : undefined };
  }
  const lineageEvents = async (institution: string, ids: Set<string>) => options.evidenceLog
    ? (await options.evidenceLog.all()).filter(e => e.institution === institution && e.record && ids.has(e.record))
      .map(e => ({ seq: e.seq, at: e.at, action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor, role: e.role ?? null, record: e.record!, detail: e.detail ?? {} }))
    : null;

  // ---- Seva eligibility for scheduling (CR-1): the temple's own seva, approved in the catalogue. ----
  async function sevaState(item: CatalogueItem, temple: TempleRecord) {
    if (item.kind !== 'seva') return 'not_a_seva';
    if (item.source === 'statewide') {
      const d = item.definitionId && options.catalogue?.definition ? await options.catalogue.definition(item.definitionId) : null;
      return d && d.status === 'published' && d.stateScope === temple.stateScope && d.kind === 'seva' ? null : 'seva_not_approved';
    }
    return reviewOf(item).status === 'approved' ? null : 'seva_not_approved';
  }
  async function sevas(temple: TempleRecord) {
    const items = options.catalogue ? await options.catalogue.list({ institution: temple.id }) : [];
    return Promise.all(items.filter(i => i.kind === 'seva' && i.institution === temple.id).map(async i => {
      const reason = await sevaState(i, temple);
      return { id: i.id, name: i.name, source: i.source ?? 'local', eligible: !reason, reason: reason ?? null };
    }));
  }
  // ---- Priests eligible for an occurrence (CR-5): a current assignment at this temple with ritual.fulfil, valid until the ritual ends. ----
  async function priests(temple: TempleRecord, at: Date, endsAt?: string) {
    const staff = options.workforce ? await options.workforce(temple.id) : [];
    const out = new Map<string, { personId: string; role: string; assignmentId: string }>();
    for (const account of staff) {
      if (!account.enabled) continue;
      for (const a of account.assignments) {
        if (a.institution !== temple.id || !current(a, at) || assignmentWorkspace(a.role) !== 'temple' || !grantedPermissions(a).includes(P.fulfil)) continue;
        if (endsAt && a.validUntil && dateOf(a.validUntil)!.getTime() < Date.parse(endsAt)) continue;
        if (!roleDecision(a, P.fulfil, { institution: temple.id, jurisdiction: temple.jurisdiction }, account.personId, at)) continue;
        if (!out.has(account.personId)) out.set(account.personId, { personId: account.personId, role: a.role, assignmentId: a.id });
      }
    }
    return [...out.values()].sort((x, y) => x.personId.localeCompare(y.personId));
  }
  // A retried request against an occurrence: the same key, action, content and person replays; any other use of the key is refused.
  function replayOf(o: RitualOccurrence, key: string, action: RitualRequest['action'], print: string, by: string) {
    const seen = o.requests.find(r => r.key === key);
    if (!seen) return false;
    if (seen.action !== action || seen.fingerprint !== print || seen.by !== by) throw new Refusal('request_key_reused', 409, { occurrenceNumber: o.number });
    return true;
  }
  // Calendar-day fence: insert the day or bump its version (a concurrent blackout or schedule on the same day forces a retry and re-check).
  async function touchDay(tx: HospitalityTx, existing: RitualDay | null, base: { institution: string; jurisdiction?: string; day: string }, set: Partial<RitualDay> = {}, unset: string[] = []) {
    if (!existing) {
      const doc: RitualDay = { key: dayKey(base.institution, base.day), institution: base.institution, ...(base.jurisdiction ? { jurisdiction: base.jurisdiction } : {}), day: base.day, version: 1, history: [], ...set };
      if (await tx.insert('ritualDays', doc) === 'duplicate') throw new Retry();
      return;
    }
    if (!await tx.update('ritualDays', existing.key, { version: existing.version }, { ...set, version: existing.version + 1 }, unset)) throw new Retry();
  }

  // Ministry read scope: the assignment's state and (when set) jurisdiction, for holders of an oversight permission (CR-9).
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
  async function oversightOf(t: TempleRecord, at: Date) {
    const today = istDay(at);
    const [occurrences, days] = await Promise.all([
      store.find('ritualOccurrences', { institution: t.id, day: { $gte: addDays(today, -30), $lte: addDays(today, 30) } }, 20000),
      store.find('ritualDays', { institution: t.id, day: { $gte: today, $lte: addDays(today, ritualsPolicy.blackoutHorizonDays) } }, 2000)]);
    const ahead = occurrences.filter(o => o.status === 'scheduled' && o.day >= today);
    const past = occurrences.filter(o => o.day <= today);
    const blackouts = days.filter(d => d.blackout).sort((a, b) => a.day.localeCompare(b.day));
    const allOverdue = (await store.find('ritualOccurrences', { institution: t.id, status: 'scheduled', day: { $lte: today } }, 20000)).filter(o => overdue(o, at));
    return { occurrences, blackouts, summary: { scheduledAhead: ahead.length, unassignedAhead: ahead.filter(o => !o.priestId).length,
      fulfilled30: past.filter(o => o.status === 'fulfilled').length, cancelled30: past.filter(o => o.status === 'cancelled').length,
      overdue: allOverdue.length, blackoutDays: blackouts.length } };
  }

  return {
    policy: ritualsPolicy, pending: ritualsPending,

    // ---- Temple calendar: occurrences in a window, overdue rituals, blackout days, schedulable sevas and eligible priests. ----
    async overview(session: string, query: { from?: string; days?: string } = {}) {
      const op = await operation(session, 'ritual.calendar.read');
      const { temple, place } = await core.ownTemple(op, [...P.read, ...P.assigned], true);
      const full = fullReader(op, place), me = op.actor.personId, at = now(op), today = istDay(at);
      const from = validDay(query.from) ? query.from : today;
      const span = Math.min(Math.max(intOf(query.days) ?? 14, 1), 31);
      const to = addDays(from, span - 1);
      const mine = (o: RitualOccurrence) => full || o.priestId === me;
      const occurrences = (await store.find('ritualOccurrences', { institution: temple.id, day: { $gte: from, $lte: to } }, 5000)).filter(mine)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.seq - b.seq);
      const late = (await store.find('ritualOccurrences', { institution: temple.id, status: 'scheduled', day: { $lte: today } }, 5000)).filter(o => mine(o) && overdue(o, at))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      const blackouts = (await store.find('ritualDays', { institution: temple.id, day: { $gte: today, $lte: addDays(today, ritualsPolicy.blackoutHorizonDays) } }, 2000))
        .filter(d => d.blackout).sort((a, b) => a.day.localeCompare(b.day));
      const canSchedule = can(op, P.schedule, place);
      await store.record(event(op, 'allowed', place, temple.id, { from, to, occurrences: occurrences.length, scope: full ? 'temple' : 'assigned' }));
      return { temple, place, today, from, to, days: span, personId: me, full,
        occurrences: occurrences.map(o => view(o, at)), overdue: late.map(o => view(o, at)), blackouts,
        sevas: full ? await sevas(temple) : [], priests: canSchedule ? await priests(temple, at) : [],
        can: { schedule: canSchedule, blackout: can(op, P.blackout, place), fulfil: can(op, P.fulfil, place) }, pending: ritualsPending };
    },

    // ---- Occurrence drawer: details, assignment, outcome, eligible priests for (re)assignment and the linked audit trail. ----
    async occurrence(session: string, id: string) {
      const op = await operation(session, 'ritual.occurrence.read');
      const { doc, ref } = await load('ritualOccurrences', id);
      const place = doc ? placeOf(doc) : null, me = op.actor.personId, at = now(op);
      if (!doc || !place || !(fullReader(op, place) || (assignedReader(op, place) && doc.priestId === me))) {
        return refuse(op, doc && place && assignedReader(op, place) ? 'permission_denied' : reasonFor(op, [...P.read, ...P.assigned], place ?? undefined), 403, place ?? undefined, place ? ref : undefined);
      }
      const o = doc;
      const temple = (await options.registry.temple(o.institution))!;
      const series = await store.get('ritualSeries', o.seriesId);
      await store.record(event(op, 'allowed', place, o.id, occFacts(o)));
      const lead = can(op, P.schedule, place);
      const scheduled = o.status === 'scheduled', ended = Date.parse(o.endsAt) <= at.getTime(), started = Date.parse(o.startsAt) <= at.getTime();
      return { occurrence: view(o, at), series, today: istDay(at), personId: me, full: fullReader(op, place), startsLater: !started,
        priests: lead && scheduled && !ended ? await priests(temple, at, o.endsAt) : [],
        events: fullReader(op, place) ? await lineageEvents(o.institution, new Set([o.id, o.seriesId])) : null,
        can: { assign: lead && scheduled && !ended, cancel: lead && scheduled,
          fulfil: scheduled && !!o.priestId && started && at.getTime() <= fulfilmentCloses(o) && can(op, P.fulfil, place) && (o.priestId === me || lead), onBehalf: o.priestId !== me } };
    },

    // ---- Series drawer: the scheduling request, its occurrences and skipped blackout days. ----
    async series(session: string, id: string) {
      const op = await operation(session, 'ritual.series.read');
      const { doc, ref } = await load('ritualSeries', id);
      await require(op, P.read, doc ? placeOf(doc) : null, ref, readAs(op));
      const s = doc!, at = now(op);
      const occurrences = (await store.find('ritualOccurrences', { seriesId: s.id }, 100)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      await store.record(event(op, 'allowed', placeOf(s), s.id, { series: s.id, seriesNumber: s.number, occurrences: occurrences.length }));
      return { series: s, occurrences: occurrences.map(o => view(o, at)), events: await lineageEvents(s.institution, new Set([s.id])) };
    },

    // ---- 1. Schedule one occurrence or a bounded recurrence of an approved seva (ritual lead), idempotent by request key. ----
    async schedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.schedule');
      const { temple, place } = await core.ownTemple(op, [P.schedule]);
      const at = now(op), today = istDay(at), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const item = typeof body.seva === 'string' && uuidPattern.test(body.seva) && options.catalogue ? await options.catalogue.item(body.seva) : null;
      // Another temple's seva is refused like a missing one (the evidence stays in this temple, without the other temple's reference).
      if (!item || item.institution !== temple.id) return refuse(op, 'seva_not_found', 404, item ? { id: item.institution, jurisdiction: item.jurisdiction } : place, item?.id);
      const sevaReason = await sevaState(item, temple);
      if (sevaReason) return refuse(op, sevaReason, 409, place, item.id, { seva: item.id });
      const repeat = body.repeat === undefined || body.repeat === '' || body.repeat === 'once' ? 'once' as const : body.repeat === 'daily' || body.repeat === 'weekly' ? body.repeat : null;
      const startDay = validDay(body.date) ? body.date : null;
      const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null;
      const duration = body.durationMinutes === undefined || body.durationMinutes === '' ? ritualsPolicy.duration.default : intOf(body.durationMinutes);
      const until = repeat === 'once' ? startDay : validDay(body.until) ? body.until : null;
      const rawDays = Array.isArray(body.weekdays) ? body.weekdays : typeof body.weekdays === 'string' && body.weekdays ? [body.weekdays] : [];
      const weekdays = repeat === 'weekly' ? [...new Set(rawDays.map(v => intOf(v)))].sort() : [];
      const location = body.location === undefined || body.location === '' ? undefined : text(body.location, 3, 80);
      const horizon = addDays(today, ritualsPolicy.horizonDays);
      const D = ritualsPolicy.duration;
      const invalid = !requestKey ? 'request_key_required' : !repeat ? 'invalid_repeat' : !startDay ? 'invalid_date' : !start || minutesOf(start) % ritualsPolicy.minuteStep ? 'invalid_start_time'
        : duration === null || duration < D.minimum || duration > D.maximum ? 'invalid_duration' : minutesOf(start) + duration > 24 * 60 ? 'ends_after_midnight'
        : !until || until < startDay ? 'invalid_until' : repeat === 'weekly' && (!weekdays.length || weekdays.some(w => w === null || w > 6)) ? 'weekdays_required'
        : location === null ? 'invalid_location' : startDay < today || istInstant(startDay, start).getTime() <= at.getTime() ? 'start_in_past'
        : until > horizon ? 'beyond_horizon' : null;
      if (invalid) return refuse(op, invalid, 400, place, item.id, { seva: item.id, field: invalid });
      const days = seriesDays(repeat!, startDay!, until!, weekdays as number[]);
      if (days.length > ritualsPolicy.maxOccurrencesPerSeries) return refuse(op, 'too_many_occurrences', 400, place, item.id, { seva: item.id, requested: days.length });
      if (!days.length) return refuse(op, 'no_matching_days', 400, place, item.id, { seva: item.id });
      const end = timeOf(minutesOf(start!) + duration!);
      const print = fingerprint({ seva: item.id, repeat, startDay, until, weekdays, start, duration, location: location ?? null });
      return guarded(op, place, item.id, async tx => {
        const [existing] = await tx.find('ritualSeries', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.createdBy !== me) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { series: existing.id, seriesNumber: existing.number, replayed: true }));
          return { series: existing, occurrences: (await tx.find('ritualOccurrences', { seriesId: existing.id })).sort((a, b) => a.seriesIndex - b.seriesIndex), replayed: true };
        }
        const skipped: { day: string; reason: string }[] = [], kept: { day: string; doc: RitualDay | null }[] = [];
        for (const day of days) {
          const doc = await tx.get('ritualDays', dayKey(temple.id, day));
          if (doc?.blackout) skipped.push({ day, reason: 'blackout:' + doc.blackout.category }); else kept.push({ day, doc });
        }
        if (!kept.length) throw new Refusal(repeat === 'once' ? 'blackout_day' : 'all_days_blacked_out', 409, { seva: item.id, day: days[0], skipped: skipped.length });
        for (const { day } of kept) {
          const [clash] = await tx.find('ritualOccurrences', { slotKey: `${item.id}|${day}|${start}`, live: true });
          if (clash) throw new Refusal('occurrence_exists', 409, { seva: item.id, day, start: start!, occurrenceNumber: clash.number });
        }
        for (const { day, doc } of kept) await touchDay(tx, doc, { institution: temple.id, jurisdiction: temple.jurisdiction, day });
        const iso = at.toISOString();
        const s = await numberFor(tx, temple.id, 'RSR');
        const series: RitualSeries = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: s.number, seq: s.seq, requestKey: requestKey!, fingerprint: print,
          itemId: item.id, itemName: item.name, repeat: repeat!, startDay: startDay!, until: until!, weekdays: weekdays as number[], start: start!, durationMinutes: duration!,
          ...(location ? { location } : {}), occurrenceIds: [], skipped, createdBy: me, createdRole: op.actor.assignment!.role, createdAt: iso, policy: policyRef, ...synthetic(op) };
        const occurrences: RitualOccurrence[] = [];
        for (const [i, { day }] of kept.entries()) {
          const n = await numberFor(tx, temple.id, 'RIT');
          const startsAt = istInstant(day, start!);
          const o: RitualOccurrence = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number: n.number, seq: n.seq, requestKey: requestKey! + '#' + (i + 1),
            seriesId: series.id, seriesNumber: series.number, seriesIndex: i + 1, itemId: item.id, itemName: item.name, itemSource: item.source ?? 'local', day, start: start!, end,
            durationMinutes: duration!, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + duration! * 60_000).toISOString(), ...(location ? { location } : {}),
            slotKey: `${item.id}|${day}|${start}`, live: true, status: 'scheduled', scheduledBy: me, scheduledRole: op.actor.assignment!.role, scheduledAt: iso, requests: [], version: 1,
            history: [entry(me, iso, 'scheduled', { series: series.number, day, start: start! })], policy: policyRef, ...synthetic(op) };
          if (await tx.insert('ritualOccurrences', o) === 'duplicate') throw new Retry();
          occurrences.push(o);
        }
        series.occurrenceIds = occurrences.map(o => o.id);
        if (await tx.insert('ritualSeries', series) === 'duplicate') throw new Retry();
        await tx.append({ ...event(op, 'allowed', place, series.id, { series: series.id, seriesNumber: series.number, seva: item.id, sevaName: redactText(item.name), repeat: repeat!,
          startDay: startDay!, until: until!, weekdays: (weekdays as number[]).join(','), start: start!, durationMinutes: duration!, occurrences: occurrences.length, skipped: skipped.length,
          skippedDays: skipped.map(x => x.day).join(',') }), action: 'ritual.series.create' });
        for (const o of occurrences) await tx.append(event(op, 'allowed', place, o.id, { ...occFacts(o), end, startsAt: o.startsAt }));
        return { series, occurrences, replayed: false };
      });
    },

    // ---- 2. Assign (or reassign, with a reason) an eligible priest who has no overlapping ritual at this temple (ritual lead). ----
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.priest.assign');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      await require(op, [P.assign], doc ? placeOf(doc) : null, ref);
      const o = doc!, place = placeOf(o), me = op.actor.personId, at = now(op);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const priestId = typeof body.priest === 'string' && /^[A-Za-z0-9._@-]{1,80}$/.test(body.priest) ? body.priest : null;
      const reason = body.reason === undefined || body.reason === '' ? undefined : text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !priestId ? 'priest_required' : reason === null ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, priestId, reason: reason ?? null });
      const temple = (await options.registry.temple(o.institution))!;
      const chosen = o.requests.some(r => r.key === requestKey) ? null : (await priests(temple, at, o.endsAt)).find(p => p.personId === priestId);
      if (!chosen && !o.requests.some(r => r.key === requestKey)) return refuse(op, 'priest_not_eligible', 409, place, o.id, { ...occFacts(o), priest: priestId!.slice(0, 80) });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'assign', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: fresh.priestId ?? 'none', replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (Date.parse(fresh.endsAt) <= at.getTime()) throw new Refusal('occurrence_ended', 409, occFacts(fresh));
        if (fresh.priestId === priestId) throw new Refusal('priest_already_assigned', 409, { ...occFacts(fresh), priest: priestId! });
        if (fresh.priestId && !reason) throw new Refusal('reassign_reason_required', 409, { ...occFacts(fresh), priest: fresh.priestId });
        // Overlap (CR-6): the priest's other rituals that day at this temple, scheduled or already performed.
        const same = await tx.find('ritualOccurrences', { institution: fresh.institution, priestId: priestId!, day: fresh.day, status: ['scheduled', 'fulfilled'] });
        const conflict = same.find(x => x.id !== fresh.id && overlaps(x, fresh, ritualsPolicy.priestBufferMinutes));
        if (conflict) throw new Refusal('priest_unavailable', 409, { ...occFacts(fresh), priest: priestId!, conflictNumber: conflict.number, conflictStart: conflict.start, conflictEnd: conflict.end });
        const fenceKey = fresh.institution + ':' + priestId;
        const fence = await tx.get('ritualPriests', fenceKey);
        if (!fence) { if (await tx.insert('ritualPriests', { key: fenceKey, institution: fresh.institution, personId: priestId!, version: 1 }) === 'duplicate') throw new Retry(); }
        else if (!await tx.update('ritualPriests', fenceKey, { version: fence.version }, { version: fence.version + 1 })) throw new Retry();
        const iso = at.toISOString();
        const set = { priestId: priestId!, version: fresh.version + 1,
          assignment: { priestId: priestId!, priestRole: chosen!.role, priestAssignmentId: chosen!.assignmentId, by: me, role: op.actor.assignment!.role, at: iso, ...(reason ? { reason } : {}) },
          requests: [...fresh.requests, { key: requestKey!, action: 'assign' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, fresh.priestId ? 'reassigned' : 'assigned', { priest: priestId!, ...(fresh.priestId ? { from: fresh.priestId } : {}) })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: priestId!, priestRole: chosen!.role, previousPriest: fresh.priestId ?? 'none',
          ...(reason ? { reassignReason: redactText(reason, 250) } : {}) }));
        return { occurrence: view({ ...fresh, ...set }, at), replayed: false };
      });
    },

    // ---- 3. Record fulfilment: the assigned priest, or the ritual lead on their behalf with a note, within the window (CR-7). ----
    async fulfil(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.fulfil');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      const place0 = doc ? placeOf(doc) : null, me = op.actor.personId;
      // A ritual worker who is not the assignee is refused like a missing record (they cannot see it).
      if (doc && place0 && !can(op, P.schedule, place0) && can(op, P.fulfil, place0) && doc.priestId !== me) return refuse(op, 'not_assigned_priest', 409, place0, doc.id, occFacts(doc));
      await require(op, [P.fulfil], place0, ref);
      const o = doc!, place = place0!, at = now(op);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 250);
      const onBehalf = o.priestId !== me;
      const invalid = !requestKey ? 'request_key_required' : note === null ? 'invalid_note' : onBehalf && !note ? 'note_required_on_behalf' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, note: note ?? null });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'fulfil', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        if (!fresh.priestId) throw new Refusal('no_priest_assigned', 409, occFacts(fresh));
        if ((fresh.priestId !== me) !== onBehalf) throw new Refusal('assignment_changed_meanwhile', 409, occFacts(fresh));
        if (Date.parse(fresh.startsAt) > at.getTime()) throw new Refusal('not_started', 409, { ...occFacts(fresh), startsAt: fresh.startsAt });
        if (at.getTime() > fulfilmentCloses(fresh)) throw new Refusal('fulfilment_window_closed', 409, occFacts(fresh));
        const iso = at.toISOString();
        const set = { status: 'fulfilled' as const, version: fresh.version + 1, fulfilment: { by: me, role: op.actor.assignment!.role, at: iso, onBehalf, ...(note ? { note } : {}) },
          requests: [...fresh.requests, { key: requestKey!, action: 'fulfil' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, 'fulfilled', { priest: fresh.priestId, onBehalf })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), priest: fresh.priestId, onBehalf, ...(note ? { note: redactText(note, 250) } : {}) }));
        return { occurrence: view({ ...fresh, ...set }, at), replayed: false };
      });
    },

    // ---- 4. Cancel a scheduled occurrence with a category and reason (ritual lead, CR-8): frees the priest and the seva time. ----
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.occurrence.cancel');
      const { doc, ref } = await load('ritualOccurrences', body.occurrence);
      await require(op, [P.cancel], doc ? placeOf(doc) : null, ref);
      const o = doc!, place = placeOf(o), me = op.actor.personId, at = now(op);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const category = typeof body.category === 'string' && cancelCategories.has(body.category) ? body.category : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !category ? 'invalid_category' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, o.id, { ...occFacts(o), field: invalid });
      const print = fingerprint({ occurrence: o.id, category, reason });
      return guarded(op, place, o.id, async tx => {
        const fresh = (await tx.get('ritualOccurrences', o.id))!;
        if (replayOf(fresh, requestKey!, 'cancel', print, me)) {
          await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), replayed: true }));
          return { occurrence: view(fresh, at), replayed: true };
        }
        if (fresh.status !== 'scheduled') throw new Refusal('occurrence_not_scheduled', 409, { ...occFacts(fresh), status: fresh.status });
        const iso = at.toISOString();
        const set = { status: 'cancelled' as const, version: fresh.version + 1, cancellation: { by: me, role: op.actor.assignment!.role, at: iso, category: category!, reason: reason! },
          requests: [...fresh.requests, { key: requestKey!, action: 'cancel' as const, fingerprint: print, by: me, at: iso }],
          history: [...fresh.history, entry(me, iso, 'cancelled', { category: category!, ...(fresh.priestId ? { priest: fresh.priestId } : {}) })] };
        if (!await tx.update('ritualOccurrences', fresh.id, { version: fresh.version, status: 'scheduled' }, set, ['live'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { ...occFacts(fresh), category: category!, reason: redactText(reason!, 250), priest: fresh.priestId ?? 'none',
          afterStart: Date.parse(fresh.startsAt) <= at.getTime() }));
        const { live: _live, ...rest } = fresh;
        return { occurrence: view({ ...rest, ...set } as RitualOccurrence, at), replayed: false };
      });
    },

    // ---- 5. Declare a whole-day temple blackout (executive officer, CR-4): refused while rituals are scheduled that day. ----
    async declareBlackout(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.blackout.declare');
      const { temple, place } = await core.ownTemple(op, [P.blackout]);
      const at = now(op), today = istDay(at), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.day) ? body.day : null;
      const category = typeof body.category === 'string' && blackoutCategories.has(body.category) ? body.category : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_date' : day < today ? 'blackout_in_past' : day > addDays(today, ritualsPolicy.blackoutHorizonDays) ? 'beyond_horizon'
        : !category ? 'invalid_category' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, dayKey(temple.id, day!), async tx => {
        const existing = await tx.get('ritualDays', dayKey(temple.id, day!));
        if (existing?.blackout) {
          if (existing.blackout.requestKey === requestKey && existing.blackout.by === me && existing.blackout.category === category && existing.blackout.reason === reason) {
            await tx.append(event(op, 'allowed', place, existing.key, { day: day!, category: category!, replayed: true }));
            return { day: existing, replayed: true };
          }
          throw new Refusal('already_blacked_out', 409, { day: day!, category: existing.blackout.category });
        }
        const scheduled = await tx.find('ritualOccurrences', { institution: temple.id, day: day!, status: 'scheduled' });
        if (scheduled.length) throw new Refusal('rituals_scheduled_on_day', 409, { day: day!, scheduled: scheduled.length, numbers: scheduled.slice(0, 5).map(o => o.number).join(',') });
        const iso = at.toISOString();
        const blackout = { category: category!, reason: reason!, by: me, role: op.actor.assignment!.role, at: iso, requestKey: requestKey! };
        const history = [...(existing?.history ?? []), entry(me, iso, 'blackout_declared', { category: category!, requestKey: requestKey! })];
        await touchDay(tx, existing, { institution: temple.id, jurisdiction: temple.jurisdiction, day: day! }, { blackout, history, ...synthetic(op) });
        await tx.append(event(op, 'allowed', place, dayKey(temple.id, day!), { day: day!, category: category!, reason: redactText(reason!, 250) }));
        return { day: { ...(existing ?? { key: dayKey(temple.id, day!), institution: temple.id, jurisdiction: temple.jurisdiction, day: day!, version: 0 }), blackout, history,
          version: (existing?.version ?? 0) + 1 } as RitualDay, replayed: false };
      });
    },

    // ---- 6. Lift a blackout with a reason (executive officer). ----
    async liftBlackout(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.blackout.lift');
      const { temple, place } = await core.ownTemple(op, [P.blackout]);
      const at = now(op), me = op.actor.personId;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.day) ? body.day : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_date' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
      return guarded(op, place, dayKey(temple.id, day!), async tx => {
        const existing = await tx.get('ritualDays', dayKey(temple.id, day!));
        if (!existing?.blackout) {
          const last = existing?.history.at(-1);
          if (existing && last?.action === 'blackout_lifted' && last.detail?.requestKey === requestKey && last.by === me) {
            await tx.append(event(op, 'allowed', place, existing.key, { day: day!, replayed: true }));
            return { day: existing, replayed: true };
          }
          throw new Refusal('no_blackout', 409, { day: day! });
        }
        const iso = at.toISOString();
        const history = [...existing.history, entry(me, iso, 'blackout_lifted', { category: existing.blackout.category, requestKey: requestKey! })];
        await touchDay(tx, existing, existing, { history }, ['blackout']);
        await tx.append(event(op, 'allowed', place, existing.key, { day: day!, category: existing.blackout.category, reason: redactText(reason!, 250) }));
        const { blackout: _b, ...rest } = existing;
        return { day: { ...rest, history, version: existing.version + 1 } as RitualDay, replayed: false };
      });
    },

    // ---- Ministry oversight (read only, CR-9): counts per temple in scope; a temple drill-down without priest identities or reasons. ----
    async ministryView(session: string) {
      const op = await operation(session, 'ritual.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, ...(await oversightOf(t, op.at)).summary })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      return { scope, today: istDay(op.at), rows, pending: ritualsPending };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'ritual.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const o = await oversightOf(t, op.at);
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { scheduledAhead: o.summary.scheduledAhead, overdue: o.summary.overdue }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode }, today: istDay(op.at), summary: o.summary,
        occurrences: o.occurrences.sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(x => ({ number: x.number, seva: x.itemName, day: x.day, start: x.start, end: x.end,
          status: x.status, assigned: !!x.priestId, overdue: overdue(x, op.at), ...(x.cancellation ? { cancelCategory: x.cancellation.category } : {}) })),
        blackouts: o.blackouts.map(d => ({ day: d.day, category: d.blackout!.category })) };
    },
  };
}
export type Rituals = ReturnType<typeof makeRituals>;
