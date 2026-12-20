import { itmsIdentity } from './temple-profile.ts';
// Festival Control (Module 13), live operations: shifts and check-in with the cross-temple overlap and rest fence (FE-5), temporary counters and
// processions (FE-2, FE-4), crowd counts and queue actions (FE-6), shuttle departures (FE-7), notices in versions (FE-8), sanitation requests that
// link to existing sanitation rounds (FE-9), incidents with acknowledgement and escalation (FE-10), the sweep, the festival board and the
// Ministry read-only view (FE-11). Every allowed and refused action writes an evidence event; every write is fenced by the festival's module gate.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation, Place } from './fund-core.ts';
import { Refusal, Retry, addDays, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { Festival, FestivalAction, FestivalCount, FestivalDeparture, FestivalIncident, FestivalNotice, FestivalRequest, FestivalShift, HospitalityTx } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { P, ackMinutes, codePattern, entry, fingerprint, finished, flag, intOf, levelOf, systemActor, zoneBoard } from './festival.ts';
import type { FestivalCtx } from './festival.ts';
import { festivalPending, festivalRules, incidentCategoryLabels, languageLabels, staffKindLabels } from './festival-policy.ts';
import type { FestivalSettings } from './festival-policy.ts';
import { istDay } from './settlement.ts';

const HOUR = 3_600_000, MIN = 60_000;
const overlaps = (aS: number, aE: number, bS: number, bE: number) => aS < bE && bS < aE;
const gapMs = (aS: number, aE: number, bS: number, bE: number) => overlaps(aS, aE, bS, bE) ? 0 : Math.max(bS - aE, aS - bE);
const hhmmIst = (d: Date) => new Date(d.getTime() + 19_800_000).toISOString().slice(11, 16);

export function makeFestivalOps(ctx: FestivalCtx) {
  const { store, core, options, settingsOf, templeOf, numberFor, full, staffer, myTemple, gate, loadFestival, lineageEvents, systemEvent, people, notify, fresh, save, facts, policyRef } = ctx;
  const { operation, event, refuse, guarded, placeOf, synthetic, readAs, reasonFor, activeIn, can, require } = core;
  const live = (f: Festival) => f.status === 'live';
  const runnable = (f: Festival) => f.status === 'live' || f.status === 'approved';

  // ---- Person-day fence across temples (FE-5): overlapping or too-close shifts at this or any other temple are refused without naming the other. ----
  const stampDays = (shift: Pick<FestivalShift, 'day'>) => [addDays(shift.day, -1), shift.day, addDays(shift.day, 1)];
  async function occupy(tx: HospitalityTx, personId: string, sh: Pick<FestivalShift, 'id' | 'institution' | 'day' | 'startsAt' | 'endsAt' | 'number'>, s: FestivalSettings) {
    const start = Date.parse(sh.startsAt), end = Date.parse(sh.endsAt), rest = s.minRestHours * HOUR;
    const days = stampDays(sh);
    const docs = await Promise.all(days.map(async d => ({ day: d, doc: await tx.get('festivalStaffDays', personId + ':' + d) })));
    for (const { doc } of docs) for (const slot of doc?.slots ?? []) {
      if (slot.shiftId === sh.id) continue;
      const g = gapMs(start, end, Date.parse(slot.startsAt), Date.parse(slot.endsAt));
      if (g >= rest) continue;
      if (slot.institution !== sh.institution) throw new Refusal('person_unavailable_elsewhere', 409, { person: personId, conflict: 'other_temple' });
      const other = await tx.get('festivalShifts', slot.shiftId);
      throw new Refusal(g === 0 ? 'person_unavailable' : 'rest_period_too_short', 409, { person: personId, ...(other ? { conflictNumber: other.number } : {}) });
    }
    // A priest committed to a ritual at the same time is not on a festival shift either (calendar and rituals, CR-6).
    for (const d of days) {
      const ritual = await tx.get('ritualPriestDays', personId + ':' + d);
      for (const slot of ritual?.slots ?? []) if (overlaps(start, end, Date.parse(slot.startsAt), Date.parse(slot.endsAt))) throw new Refusal(slot.institution === sh.institution ? 'person_in_ritual' : 'person_unavailable_elsewhere', 409, { person: personId });
    }
    for (const { day, doc } of docs) {
      const slots = (doc?.slots ?? []).filter(x => x.shiftId !== sh.id);
      if (day === sh.day) slots.push({ shiftId: sh.id, institution: sh.institution, startsAt: sh.startsAt, endsAt: sh.endsAt });
      if (!doc) { if (await tx.insert('festivalStaffDays', { key: personId + ':' + day, personId, day, version: 1, slots }) === 'duplicate') throw new Retry(); }
      else if (!await tx.update('festivalStaffDays', doc.key, { version: doc.version }, { slots, version: doc.version + 1 })) throw new Retry();
    }
  }
  async function release(tx: HospitalityTx, personId: string, shiftId: string, day: string) {
    const doc = await tx.get('festivalStaffDays', personId + ':' + day);
    if (!doc || !doc.slots.some(x => x.shiftId === shiftId)) return;
    if (!await tx.update('festivalStaffDays', doc.key, { version: doc.version }, { slots: doc.slots.filter(x => x.shiftId !== shiftId), version: doc.version + 1 })) throw new Retry();
  }
  const requestPrint = (r: { requestKey: string }, key: string, print: string, existing: { fingerprint?: string } | undefined, by: string, who: string) => {
    if (existing && (existing.fingerprint !== print || who !== by)) throw new Refusal('request_key_reused', 409);
    return !!existing;
  };

  async function festivalFor(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const { doc, ref } = await loadFestival(id);
    await require(op, permissions, doc ? placeOf(doc) : null, ref, extra);
    const f = doc!, place = placeOf(f), temple = await templeOf(f.institution);
    const eff = await gate(op, temple, place);
    return { f, place, temple, eff, s: eff.settings };
  }

  async function recipientsOf(temple: TempleRecord, at: Date, group: 'control' | 'officers' | 'approvers') { return (await people(temple, at))[group]; }

  // ---- Reads of the live record. ----
  async function liveRecords(f: Festival) {
    const [shifts, counts, actions, incidents, notices, requests, departures, review] = await Promise.all([store.find('festivalShifts', { festivalId: f.id }, 5000), store.find('festivalCounts', { festivalId: f.id }, 50000),
      store.find('festivalActions', { festivalId: f.id }, 5000), store.find('festivalIncidents', { festivalId: f.id }, 5000), store.find('festivalNotices', { festivalId: f.id }, 2000),
      store.find('festivalRequests', { festivalId: f.id }, 2000), store.find('festivalDepartures', { festivalId: f.id }, 20000), store.find('festivalReviews', { festivalId: f.id }, 5)]);
    return { shifts, counts, actions, incidents, notices, requests, departures, review: review[0] ?? null };
  }
  // A request's derived state from the linked sanitation round (the sanitation workflow owns the round).
  async function requestStates(list: FestivalRequest[], at: Date, s: FestivalSettings) {
    return Promise.all(list.map(async r => {
      const round = r.roundId ? await store.get('sanitationRounds', r.roundId) : null;
      const overdue = r.status === 'open' && at.getTime() > Date.parse(r.requestedAt) + s.sanitationResponseMinutes * MIN;
      const state = r.status === 'cancelled' ? 'cancelled' : r.status === 'open' ? (overdue ? 'overdue' : 'open') : round?.status === 'closed' ? 'completed' : round?.status === 'cancelled' ? 'round_cancelled' : 'linked';
      return { ...r, state, round: round ? { id: round.id, number: round.number, status: round.status, startsAt: round.startsAt } : null };
    }));
  }
  const ownShifts = (list: FestivalShift[], me: string) => list.filter(sh => sh.assignees.some(a => a.personId === me));

  return {
    // ---- 1. Shifts (FE-5). ----
    async createShift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shift.create');
      const { f, place, temple, s } = await festivalFor(op, body.festival, [P.control]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const day = validDay(body.day) && body.day >= f.startDay && body.day <= f.endDay ? body.day : null;
      const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null, end = typeof body.end === 'string' && timePattern.test(body.end) ? body.end : null;
      const kind = typeof body.postKind === 'string' && ['zone', 'counter', 'procession', 'shuttle'].includes(body.postKind) ? body.postKind as FestivalShift['post']['kind'] : null;
      const ref = typeof body.postRef === 'string' ? body.postRef.trim() : '';
      const staffKind = typeof body.staffKind === 'string' && staffKindLabels.some(([k]) => k === body.staffKind) ? body.staffKind : null, headcount = intOf(body.headcount);
      const exists = kind === 'zone' ? f.zones.some(z => z.code === ref) : kind === 'counter' ? f.counters.some(c => c.code === ref) : kind === 'procession' ? f.processions.some(p => p.id === ref) : kind === 'shuttle' ? f.shuttles.some(x => x.code === ref) : false;
      const hours = start && end ? (Date.parse(`1970-01-01T${end}:00Z`) - Date.parse(`1970-01-01T${start}:00Z`)) / HOUR : 0;
      const invalid = !requestKey ? 'request_key_required' : !runnable(f) ? 'festival_not_running' : !day ? 'invalid_day' : !start || !end || hours <= 0 ? 'invalid_time_window' : hours > s.maxShiftHours ? 'shift_too_long'
        : !kind || !exists ? 'invalid_post' : !staffKind ? 'invalid_staff_kind' : headcount === null || headcount < 1 || headcount > 200 ? 'invalid_headcount' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_running' ? 409 : 400, place, f.id, { field: invalid });
      const print = fingerprint({ f: f.id, day, start, end, kind, ref, staffKind, headcount });
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [existing] = await tx.find('festivalShifts', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.createdBy !== op.actor.personId || fingerprint({ f: existing.festivalId, day: existing.day, start: existing.start, end: existing.end, kind: existing.post.kind, ref: existing.post.ref, staffKind: existing.staffKind, headcount: existing.headcount }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { shift: existing.id, shiftNumber: existing.number, replayed: true }));
          return { shift: existing, replayed: true };
        }
        const cur = await fresh(tx, f.id);
        if (!runnable(cur)) throw new Refusal('festival_not_running', 409, { status: cur.status });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, f.institution, 'FSH');
        const sh: FestivalShift = { id: randomUUID(), institution: f.institution, jurisdiction: temple.jurisdiction, festivalId: f.id, festivalNumber: f.number, number, seq, requestKey: requestKey!, day: day!, start: start!, end: end!,
          startsAt: istInstant(day!, start!).toISOString(), endsAt: istInstant(day!, end!).toISOString(), post: { kind: kind!, ref }, staffKind: staffKind!, headcount: headcount!, assignees: [], status: 'open', version: 1,
          history: [entry(op.actor.personId, at, 'created', { headcount: headcount! })], createdBy: op.actor.personId, createdAt: at, ...synthetic(op) };
        if (await tx.insert('festivalShifts', sh) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, sh.id, { ...facts(f), shift: sh.id, shiftNumber: number, day: day!, start: start!, end: end!, post: kind + ':' + ref, staffKind: staffKind!, headcount: headcount! }));
        return { shift: sh, replayed: false };
      });
    },
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shift.assign');
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('festivalShifts', body.shift) : null;
      await require(op, [P.control], sh0 ? placeOf(sh0) : null, typeof body.shift === 'string' ? body.shift.slice(0, 64) : undefined);
      const { f, place, temple, s } = await festivalFor(op, sh0!.festivalId, [P.control]);
      const [personId, assignmentId] = typeof body.person === 'string' ? body.person.split('|') : [];
      const found = (await people(temple, op.at)).staff.find(x => x.personId === personId && (!assignmentId || x.assignmentId === assignmentId));
      if (!runnable(f)) return refuse(op, 'festival_not_running', 409, place, sh0!.id);
      if (sh0!.status !== 'open') return refuse(op, 'shift_cancelled', 409, place, sh0!.id);
      if (!found) return refuse(op, 'person_not_eligible', 400, place, sh0!.id);
      if (sh0!.staffKind !== 'any' && found.role !== sh0!.staffKind) return refuse(op, 'person_not_eligible', 400, place, sh0!.id, { staffKind: sh0!.staffKind });
      if (Date.parse(sh0!.endsAt) <= op.at.getTime()) return refuse(op, 'shift_over', 409, place, sh0!.id);
      return guarded(op, place, sh0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const sh = await tx.get('festivalShifts', sh0!.id);
        if (!sh || sh.status !== 'open') throw new Refusal('shift_cancelled', 409);
        if (sh.assignees.some(a => a.personId === found.personId)) throw new Refusal('already_assigned', 409);
        if (sh.assignees.length >= sh.headcount) throw new Refusal('shift_full', 409, { headcount: sh.headcount });
        await occupy(tx, found.personId, sh, s);
        const at = op.at.toISOString();
        const assignees = [...sh.assignees, { personId: found.personId, role: found.role, assignmentId: found.assignmentId, assignedBy: op.actor.personId, assignedAt: at }];
        if (!await tx.update('festivalShifts', sh.id, { version: sh.version }, { assignees, version: sh.version + 1, history: [...sh.history, entry(op.actor.personId, at, 'assigned', { person: found.personId })] })) throw new Retry();
        await notify(tx, s, sh, 'shift_assigned', [found.personId], `${sh.id}:${found.personId}`, { subject: sh, title: `Festival shift: ${f.name}`, body: `${sh.number}: ${sh.day} ${sh.start} to ${sh.end} IST at ${sh.post.kind} ${sh.post.ref}.` });
        await tx.append(event(op, 'allowed', place, sh.id, { ...facts(f), shift: sh.id, shiftNumber: sh.number, person: found.personId, role: found.role, assigned: assignees.length, headcount: sh.headcount }));
        return { shift: { ...sh, assignees } };
      });
    },
    async unassign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shift.unassign');
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('festivalShifts', body.shift) : null;
      await require(op, [P.control], sh0 ? placeOf(sh0) : null, typeof body.shift === 'string' ? body.shift.slice(0, 64) : undefined);
      const { f, place } = await festivalFor(op, sh0!.festivalId, [P.control]);
      const personId = typeof body.person === 'string' ? body.person : '', reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, sh0!.id);
      return guarded(op, place, sh0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const sh = await tx.get('festivalShifts', sh0!.id);
        const a = sh?.assignees.find(x => x.personId === personId);
        if (!sh || !a) throw new Refusal('not_assigned', 404);
        if (a.checkedInAt) throw new Refusal('already_checked_in', 409);
        await release(tx, personId, sh.id, sh.day);
        const at = op.at.toISOString(), assignees = sh.assignees.filter(x => x.personId !== personId);
        if (!await tx.update('festivalShifts', sh.id, { version: sh.version }, { assignees, version: sh.version + 1, history: [...sh.history, entry(op.actor.personId, at, 'unassigned', { person: personId, reason: redactText(reason) })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, sh.id, { ...facts(f), shift: sh.id, shiftNumber: sh.number, person: personId, reason: redactText(reason) }));
        return { shift: { ...sh, assignees } };
      });
    },
    async cancelShift(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shift.cancel');
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('festivalShifts', body.shift) : null;
      await require(op, [P.control], sh0 ? placeOf(sh0) : null, typeof body.shift === 'string' ? body.shift.slice(0, 64) : undefined);
      const { f, place } = await festivalFor(op, sh0!.festivalId, [P.control]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, sh0!.id);
      return guarded(op, place, sh0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const sh = await tx.get('festivalShifts', sh0!.id);
        if (!sh || sh.status !== 'open') throw new Refusal('shift_cancelled', 409);
        if (sh.assignees.some(a => a.checkedInAt)) throw new Refusal('already_checked_in', 409);
        for (const a of sh.assignees) await release(tx, a.personId, sh.id, sh.day);
        const at = op.at.toISOString();
        if (!await tx.update('festivalShifts', sh.id, { version: sh.version }, { status: 'cancelled', version: sh.version + 1, history: [...sh.history, entry(op.actor.personId, at, 'cancelled', { reason: redactText(reason) })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, sh.id, { ...facts(f), shift: sh.id, shiftNumber: sh.number, released: sh.assignees.length, reason: redactText(reason) }));
        return { shift: { ...sh, status: 'cancelled' as const } };
      });
    },
    // The person's own shift: check in within the grace period of its start (late after it), check out afterwards.
    async attend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shift.attend');
      const sh0 = typeof body.shift === 'string' && uuidPattern.test(body.shift) ? await store.get('festivalShifts', body.shift) : null;
      const place = sh0 ? placeOf(sh0) : null;
      if (!place || !(can(op, P.staff, place) || can(op, P.report, place))) return refuse(op, reasonFor(op, [P.staff, P.report], place ?? undefined), 403, place ?? undefined, typeof body.shift === 'string' ? body.shift.slice(0, 64) : undefined);
      const f = (await store.get('festivals', sh0!.festivalId))!;
      const s = (await gate(op, await templeOf(f.institution), place)).settings;
      const me = op.actor.personId, out = body.direction === 'out';
      const a = sh0!.assignees.find(x => x.personId === me);
      if (!a) return refuse(op, 'not_assigned', 403, place, sh0!.id);
      if (!live(f)) return refuse(op, 'festival_not_live', 409, place, sh0!.id);
      const start = Date.parse(sh0!.startsAt), end = Date.parse(sh0!.endsAt), now = op.at.getTime();
      if (!out && (now < start - s.checkInGraceMinutes * MIN || now >= end)) return refuse(op, 'outside_shift_window', 409, place, sh0!.id);
      if (out && !a.checkedInAt) return refuse(op, 'not_checked_in', 409, place, sh0!.id);
      if (!out && a.checkedInAt) return refuse(op, 'already_checked_in', 409, place, sh0!.id);
      if (out && a.checkedOutAt) return refuse(op, 'already_checked_out', 409, place, sh0!.id);
      return guarded(op, place, sh0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const sh = await tx.get('festivalShifts', sh0!.id);
        const mine = sh?.assignees.find(x => x.personId === me);
        if (!sh || !mine) throw new Refusal('not_assigned', 403);
        if (out ? !!mine.checkedOutAt || !mine.checkedInAt : !!mine.checkedInAt) throw new Refusal(out ? 'not_checked_in' : 'already_checked_in', 409);
        const at = op.at.toISOString(), late = !out && now > start + s.checkInGraceMinutes * MIN;
        const assignees = sh.assignees.map(x => x.personId === me ? { ...x, ...(out ? { checkedOutAt: at } : { checkedInAt: at, ...(late ? { late: true } : {}) }) } : x);
        if (!await tx.update('festivalShifts', sh.id, { version: sh.version }, { assignees, version: sh.version + 1, history: [...sh.history, entry(me, at, out ? 'checked_out' : 'checked_in', late ? { late: true } : undefined)] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, sh.id, { ...facts(f), shift: sh.id, shiftNumber: sh.number, direction: out ? 'out' : 'in', late }));
        return { shift: { ...sh, assignees }, late };
      });
    },

    // ---- 2. Temporary counters (FE-4): the control room opens and closes a counter inside its window each day. ----
    async counter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.counter.session');
      const { f: f0, place, s } = await festivalFor(op, body.festival, [P.control]);
      const code = typeof body.counter === 'string' ? body.counter : '', closing = body.direction === 'close';
      const c0 = f0.counters.find(c => c.code === code), today = istDay(op.at), clock = hhmmIst(op.at);
      if (!live(f0)) return refuse(op, 'festival_not_live', 409, place, f0.id);
      if (!c0) return refuse(op, 'counter_not_found', 404, place, f0.id);
      if (!closing && (clock < c0.from || clock >= c0.to)) return refuse(op, 'outside_counter_window', 409, place, f0.id, { counter: code, from: c0.from, to: c0.to });
      return guarded(op, place, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals');
        const f = await fresh(tx, f0.id, intOf(body.version));
        if (!live(f)) throw new Refusal('festival_not_live', 409);
        const c = f.counters.find(x => x.code === code);
        if (!c) throw new Refusal('counter_not_found', 404);
        const sess = c.sessions.find(x => x.day === today && !x.closedAt);
        if (closing ? !sess : !!sess) throw new Refusal(closing ? 'counter_not_open' : 'counter_already_open', 409);
        const at = op.at.toISOString();
        const late = closing && (Date.parse(at) > Date.parse(istInstantOf(today, c.to)) + s.counterCloseGraceHours * HOUR);
        const sessions = closing ? c.sessions.map(x => x === sess || (x.day === today && !x.closedAt) ? { ...x, closedAt: at, closedBy: op.actor.personId, ...(late ? { late: true } : {}) } : x) : [...c.sessions, { day: today, openedAt: at, openedBy: op.actor.personId }];
        const saved = await save(tx, f, { counters: f.counters.map(x => x.code === code ? { ...x, sessions } : x) }, closing ? 'counter closed' : 'counter opened', op.actor.personId, at, { counter: code });
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), counter: code, direction: closing ? 'close' : 'open', day: today, late: late || false, ...(c.station ? { station: c.station } : {}) }));
        return { festival: saved };
      });
    },
    // ---- 3. Procession progress (FE-2): the control room, or the procession's own marshal. ----
    async procession(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.procession.progress');
      const { doc, ref } = await loadFestival(body.festival);
      const place = doc ? placeOf(doc) : null;
      const id = typeof body.procession === 'string' ? body.procession : '';
      const p = doc?.processions.find(x => x.id === id);
      const marshalOwn = !!p && !!place && p.marshal === op.actor.personId && (can(op, P.staff, place) || can(op, P.report, place));
      if (!marshalOwn) await require(op, [P.control], place, ref);
      const f0 = doc!, s = (await gate(op, await templeOf(f0.institution), place!)).settings;
      const action = body.action === 'start' || body.action === 'complete' || body.action === 'cancel' ? body.action : null, note = text(body.note, 5, 250) ?? undefined;
      void s;
      if (!live(f0)) return refuse(op, 'festival_not_live', 409, place!, f0.id);
      if (!p) return refuse(op, 'procession_not_found', 404, place!, f0.id);
      if (!action || (action === 'cancel' && !note)) return refuse(op, !action ? 'invalid_action' : 'reason_required', 400, place!, f0.id);
      if (action === 'cancel' && marshalOwn) await require(op, [P.control], place, ref);
      if (action === 'start' && p.day !== istDay(op.at)) return refuse(op, 'not_procession_day', 409, place!, f0.id, { day: p.day });
      return guarded(op, place!, f0.id, async tx => {
        await activeIn(tx, f0.institution, 'festivals');
        const f = await fresh(tx, f0.id, intOf(body.version));
        const cur = f.processions.find(x => x.id === id);
        if (!cur || !live(f)) throw new Refusal('procession_not_found', 404);
        if ((action === 'start' && cur.status !== 'planned') || (action === 'complete' && cur.status !== 'started') || (action === 'cancel' && (cur.status === 'completed' || cur.status === 'cancelled'))) throw new Refusal('invalid_procession_state', 409, { status: cur.status });
        const at = op.at.toISOString();
        const next = { ...cur, status: action === 'start' ? 'started' as const : action === 'complete' ? 'completed' as const : 'cancelled' as const, ...(note ? { note } : {}),
          ...(action === 'start' ? { startedAt: at, startedBy: op.actor.personId } : action === 'complete' ? { completedAt: at, completedBy: op.actor.personId } : {}) };
        const saved = await save(tx, f, { processions: f.processions.map(x => x.id === id ? next : x) }, 'procession ' + action, op.actor.personId, at, { procession: cur.name });
        await tx.append(event(op, 'allowed', place!, f.id, { ...facts(f), procession: cur.id, name: redactText(cur.name), action: action!, ...(note ? { note: redactText(note) } : {}) }));
        return { festival: saved };
      });
    },

    // ---- 4. Crowd counts (FE-6): marshals on post (or the control room) record the count; red notifies the control room. ----
    async count(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.count.record');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.report, P.control], doc ? placeOf(doc) : null, ref);
      const f = doc!, place = placeOf(f), temple = await templeOf(f.institution);
      const s = (await gate(op, temple, place)).settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const zone = f.zones.find(z => z.code === body.zone), count = intOf(body.count), wait = body.waitMinutes === undefined || body.waitMinutes === '' ? undefined : intOf(body.waitMinutes);
      const controller = can(op, P.control, place);
      const invalid = !requestKey ? 'request_key_required' : !live(f) ? 'festival_not_live' : !zone ? 'zone_not_found' : count === null || count > zone.capacity * 3 ? 'invalid_count' : wait === null || (wait !== undefined && wait > 1440) ? 'invalid_wait' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_live' ? 409 : 400, place, f.id, { field: invalid });
      if (!controller) {
        const shifts = await store.find('festivalShifts', { festivalId: f.id }, 5000);
        const now = op.at.getTime();
        const onPost = shifts.some(sh => sh.status === 'open' && sh.post.kind === 'zone' && sh.post.ref === zone!.code && Date.parse(sh.startsAt) <= now && now < Date.parse(sh.endsAt)
          && sh.assignees.some(a => a.personId === op.actor.personId && a.checkedInAt && !a.checkedOutAt));
        if (!onPost) return refuse(op, 'not_on_post', 403, place, f.id, { zone: zone!.code });
      }
      const waitMin = wait ?? undefined;
      const { percent, level } = levelOf(count!, zone!.capacity, waitMin, s);
      const plan = f.gates.find(g => g.zone === zone!.code && g.day === istDay(op.at));
      const overPlan = !!plan && zone!.kind === 'gate' && count! > plan.perHour * (100 + s.varianceAlertPercent) / 100;
      const print = fingerprint({ f: f.id, zone: zone!.code, count, wait: waitMin ?? null });
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [existing] = await tx.find('festivalCounts', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.by !== op.actor.personId || fingerprint({ f: existing.festivalId, zone: existing.zone, count: existing.count, wait: existing.waitMinutes ?? null }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { zone: existing.zone, replayed: true }));
          return { count: existing, replayed: true };
        }
        if (!live((await fresh(tx, f.id)))) throw new Refusal('festival_not_live', 409);
        const previous = (await tx.find('festivalCounts', { festivalId: f.id, zone: zone!.code })).sort((a, b) => b.at.localeCompare(a.at))[0];
        const at = op.at.toISOString();
        const row: FestivalCount = { id: randomUUID(), institution: f.institution, jurisdiction: temple.jurisdiction, festivalId: f.id, zone: zone!.code, requestKey: requestKey!, at, count: count!,
          ...(waitMin !== undefined ? { waitMinutes: waitMin } : {}), level, percent, ...(plan ? { planPerHour: plan.perHour } : {}), ...(overPlan ? { overPlan: true as const } : {}), by: op.actor.personId, role: op.actor.assignment!.role, ...synthetic(op) };
        if (await tx.insert('festivalCounts', row) === 'duplicate') throw new Retry();
        if (level === 'red' && previous?.level !== 'red') await notify(tx, s, f, 'zone_red', await recipientsOf(temple, op.at, 'control'), `${f.id}:${zone!.code}:${row.id}`, { subject: f,
          title: `Zone ${zone!.code} is red: ${f.name}`, body: `${zone!.name}: ${count} people (${percent}% of capacity${waitMin !== undefined ? `, wait ${waitMin} min` : ''}).` });
        await tx.append(event(op, 'allowed', place, row.id, { ...facts(f), zone: zone!.code, count: count!, percent, level, ...(waitMin !== undefined ? { waitMinutes: waitMin } : {}), ...(overPlan ? { overPlan: true } : {}) }));
        return { count: row, replayed: false };
      });
    },
    // ---- 5. Queue actions (FE-6): hold entry, divert, open a standby counter, announce, resume; always with a reason. ----
    async queueAction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.queue.action');
      const { f, place, temple, s } = await festivalFor(op, body.festival, [P.control]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const action = typeof body.action === 'string' && s.queueActions.includes(body.action) ? body.action : null, reason = text(body.reason, 5, 250);
      const zoneCode = typeof body.zone === 'string' && body.zone ? body.zone : undefined, zone = f.zones.find(z => z.code === zoneCode);
      const needsZone = action === 'hold-entry' || action === 'resume' || action === 'divert';
      const invalid = !requestKey ? 'request_key_required' : !live(f) ? 'festival_not_live' : !action ? 'invalid_action' : !reason ? 'reason_required' : needsZone && !zone ? 'zone_required' : zoneCode && !zone ? 'zone_not_found' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_live' ? 409 : 400, place, f.id, { field: invalid });
      void temple;
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [existing] = await tx.find('festivalActions', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.by !== op.actor.personId || existing.action !== action || existing.zone !== zoneCode || existing.reason !== reason) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { action: existing.action, replayed: true }));
          return { action: existing, replayed: true };
        }
        if (!live(await fresh(tx, f.id))) throw new Refusal('festival_not_live', 409);
        const past = (await tx.find('festivalActions', { festivalId: f.id, zone: zoneCode })).filter(a => a.action === 'hold-entry' || a.action === 'resume').sort((a, b) => b.at.localeCompare(a.at))[0];
        if (action === 'hold-entry' && past?.action === 'hold-entry') throw new Refusal('already_held', 409, { zone: zoneCode ?? '' });
        if (action === 'resume' && past?.action !== 'hold-entry') throw new Refusal('not_held', 409, { zone: zoneCode ?? '' });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, f.institution, 'FAC');
        const row: FestivalAction = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number, seq, requestKey: requestKey!, ...(zoneCode ? { zone: zoneCode } : {}), action: action!, reason: reason!, at, by: op.actor.personId, role: op.actor.assignment!.role, ...synthetic(op) };
        if (await tx.insert('festivalActions', row) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, row.id, { ...facts(f), action: action!, actionNumber: number, ...(zoneCode ? { zone: zoneCode } : {}), reason: redactText(reason!) }));
        return { action: row, replayed: false };
      });
    },

    // ---- 6. Incidents (FE-10): reported by marshals and the control room; acknowledged, escalated and resolved by the control room. ----
    async reportIncident(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.incident.report');
      const { doc, ref } = await loadFestival(body.festival);
      await require(op, [P.report, P.control], doc ? placeOf(doc) : null, ref);
      const f = doc!, place = placeOf(f), temple = await templeOf(f.institution);
      const eff = await gate(op, temple, place), s = eff.settings;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const category = typeof body.category === 'string' && s.incidentCategories.includes(body.category) ? body.category : null;
      const severity = body.severity === 'critical' || body.severity === 'high' || body.severity === 'normal' ? body.severity : null, description = text(body.description, 10, 500);
      const zone = typeof body.zone === 'string' && body.zone ? body.zone : undefined;
      const invalid = !requestKey ? 'request_key_required' : !live(f) ? 'festival_not_live' : !category ? 'invalid_category' : !severity ? 'invalid_severity' : !description ? 'description_required' : zone && !f.zones.some(z => z.code === zone) ? 'zone_not_found' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_live' ? 409 : 400, place, f.id, { field: invalid });
      const print = fingerprint({ f: f.id, category, severity, zone: zone ?? null, description });
      const found = await people(temple, op.at);
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [existing] = await tx.find('festivalIncidents', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.reportedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { incident: existing.id, incidentNumber: existing.number, replayed: true }));
          return { incident: existing, replayed: true };
        }
        if (!live(await fresh(tx, f.id))) throw new Refusal('festival_not_live', 409);
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, f.institution, 'FIN');
        const inc: FestivalIncident = { id: randomUUID(), institution: f.institution, jurisdiction: temple.jurisdiction, festivalId: f.id, festivalNumber: f.number, number, seq, requestKey: requestKey!, fingerprint: print,
          category: category!, severity: severity!, ...(zone ? { zone } : {}), description: description!, reportedBy: op.actor.personId, reportedRole: op.actor.assignment!.role, reportedAt: at, status: 'open',
          ackDueAt: new Date(op.at.getTime() + ackMinutes(severity!, s) * MIN).toISOString(), version: 1, history: [entry(op.actor.personId, at, 'reported', { severity: severity! })], policy: policyRef(eff), ...synthetic(op) };
        if (await tx.insert('festivalIncidents', inc) === 'duplicate') throw new Retry();
        await notify(tx, s, f, 'incident_reported', [...found.control, ...(severity === 'critical' ? found.officers : [])].filter(p => p !== op.actor.personId), `${inc.id}:reported`, { subject: inc,
          title: `${severity} incident ${number}: ${category}`, body: `${f.name}${zone ? ', zone ' + zone : ''}: ${description!.slice(0, 160)}` });
        await tx.append(event(op, 'allowed', place, inc.id, { ...facts(f), incident: inc.id, incidentNumber: number, category: category!, severity: severity!, ...(zone ? { zone } : {}), ackDueAt: inc.ackDueAt, description: redactText(description!) }));
        return { incident: inc, replayed: false };
      });
    },
    async incidentStep(session: string, body: Record<string, unknown>, step: 'acknowledge' | 'escalate' | 'resolve') {
      const op = await operation(session, 'festival.incident.' + step);
      const i0 = typeof body.incident === 'string' && uuidPattern.test(body.incident) ? await store.get('festivalIncidents', body.incident) : null;
      await require(op, [P.control], i0 ? placeOf(i0) : null, typeof body.incident === 'string' ? body.incident.slice(0, 64) : undefined);
      const { f, place, temple, s } = await festivalFor(op, i0!.festivalId, [P.control]);
      const note = text(body.note, step === 'acknowledge' ? 0 : 5, 300) ?? undefined;
      if (step !== 'acknowledge' && !note) return refuse(op, 'reason_required', 400, place, i0!.id);
      if (!live(f) && step !== 'resolve') return refuse(op, 'festival_not_live', 409, place, i0!.id);
      const found = await people(temple, op.at);
      return guarded(op, place, i0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', step === 'resolve' ? ['suspended'] : []);
        const i = await tx.get('festivalIncidents', i0!.id);
        if (!i || i.version !== intOf(body.version ?? i.version)) throw new Refusal('incident_changed_meanwhile', 409);
        const at = op.at.toISOString();
        let set: Partial<FestivalIncident>;
        if (step === 'acknowledge') {
          if (i.status !== 'open') throw new Refusal('already_acknowledged', 409, { status: i.status });
          set = { status: 'acknowledged', ack: { by: op.actor.personId, at, ...(note ? { note } : {}), late: Date.parse(at) > Date.parse(i.ackDueAt) } };
        } else if (step === 'escalate') {
          if (i.status === 'resolved') throw new Refusal('incident_resolved', 409);
          const level = (i.escalation?.level ?? 0) + 1;
          if (level > 2) throw new Refusal('already_at_top_level', 409);
          set = { escalation: { level, at, manual: true, by: op.actor.personId, reason: note! } };
        } else {
          if (i.status === 'resolved') throw new Refusal('incident_resolved', 409);
          if (i.status !== 'acknowledged') throw new Refusal('acknowledge_first', 409);
          set = { status: 'resolved', resolution: { by: op.actor.personId, at, outcome: note! } };
        }
        if (!await tx.update('festivalIncidents', i.id, { version: i.version }, { ...set, version: i.version + 1, history: [...i.history, entry(op.actor.personId, at, step, note ? { note: redactText(note) } : undefined)] })) throw new Retry();
        if (step === 'escalate') await notify(tx, s, f, 'incident_escalated', (set.escalation!.level >= 2 ? found.officers : found.control), `${i.id}:L${set.escalation!.level}`, { subject: i, title: `Incident ${i.number} escalated (level ${set.escalation!.level})`, body: `${f.name}: ${i.category}, ${i.severity}. ${note}` });
        await tx.append(event(op, 'allowed', place, i.id, { ...facts(f), incident: i.id, incidentNumber: i.number, step, severity: i.severity, ...(set.ack ? { late: set.ack.late } : {}), ...(set.escalation ? { level: set.escalation.level } : {}), ...(note ? { note: redactText(note) } : {}) }));
        return { incident: { ...i, ...set } };
      });
    },

    // ---- 7. Notices (FE-8): drafted by the executive officer or the control room, published by another person; a revision supersedes the earlier one. ----
    async draftNotice(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.notice.draft');
      const { f, place, temple, s } = await festivalFor(op, body.festival, [P.configure, P.control]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const topic = typeof body.topic === 'string' && codePattern.test(body.topic.trim().toUpperCase()) ? body.topic.trim().toUpperCase() : null, reason = text(body.reason, 0, 250) ?? undefined;
      const texts: Record<string, { title: string; body: string }> = {};
      for (const [lang] of languageLabels) {
        const title = text(body['title_' + lang] ?? (body.texts as Record<string, Record<string, unknown>> | undefined)?.[lang]?.title, 3, 120), content = text(body['body_' + lang] ?? (body.texts as Record<string, Record<string, unknown>> | undefined)?.[lang]?.body, 10, 800);
        if (title && content) texts[lang] = { title, body: content };
      }
      const missing = s.noticeLanguages.filter(l => !texts[l]);
      const invalid = !requestKey ? 'request_key_required' : !topic ? 'invalid_topic' : !runnable(f) && f.status !== 'closed' ? 'festival_not_running' : missing.length ? 'language_missing' : null;
      if (invalid) return refuse(op, invalid, 400, place, f.id, { field: invalid, ...(missing.length ? { missing: missing.join(',') } : {}) });
      const print = fingerprint({ f: f.id, topic, texts });
      void temple;
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals', ['not_requested', 'suspended']);
        const [existing] = await tx.find('festivalNotices', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.draftedBy !== op.actor.personId || fingerprint({ f: existing.festivalId, topic: existing.topic, texts: existing.texts }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { notice: existing.id, noticeNumber: existing.number, replayed: true }));
          return { notice: existing, replayed: true };
        }
        const versions = await tx.find('festivalNotices', { festivalId: f.id, topic });
        if (versions.some(v => v.status === 'draft')) throw new Refusal('notice_draft_already_open', 409, { topic: topic! });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, f.institution, 'FNT');
        const n: FestivalNotice = { id: randomUUID(), institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, number, seq, requestKey: requestKey!, topic: topic!, revision: versions.reduce((m, v) => Math.max(m, v.revision), 0) + 1,
          texts, status: 'draft', draftedBy: op.actor.personId, draftedAt: at, ...(reason ? { reason } : {}), ...synthetic(op) };
        if (await tx.insert('festivalNotices', n) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, n.id, { ...facts(f), notice: n.id, noticeNumber: number, topic: topic!, revision: n.revision, languages: Object.keys(texts).join(',') }));
        return { notice: n, replayed: false };
      });
    },
    async publishNotice(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.notice.publish');
      const n0 = typeof body.notice === 'string' && uuidPattern.test(body.notice) ? await store.get('festivalNotices', body.notice) : null;
      await require(op, [P.control, P.configure, P.decide], n0 ? placeOf(n0) : null, typeof body.notice === 'string' ? body.notice.slice(0, 64) : undefined);
      const { f, place, temple, s } = await festivalFor(op, n0!.festivalId, [P.control, P.configure, P.decide]);
      if (s.noticeIndependentPublish && n0!.draftedBy === op.actor.personId) return refuse(op, 'publisher_not_independent', 403, place, n0!.id);
      if (!runnable(f)) return refuse(op, 'festival_not_running', 409, place, n0!.id);
      const found = await people(temple, op.at), shifts = await store.find('festivalShifts', { festivalId: f.id }, 5000);
      return guarded(op, place, n0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const n = await tx.get('festivalNotices', n0!.id);
        if (!n || n.status !== 'draft') throw new Refusal('notice_not_draft', 409, { status: n?.status ?? 'missing' });
        const at = op.at.toISOString();
        const [prior] = (await tx.find('festivalNotices', { festivalId: f.id, topic: n.topic })).filter(v => v.current);
        if (prior && !await tx.update('festivalNotices', prior.id, { status: 'published' }, { status: 'superseded', supersededBy: n.id }, ['current'])) throw new Retry();
        if (!await tx.update('festivalNotices', n.id, { status: 'draft' }, { status: 'published', current: true, publishedBy: op.actor.personId, publishedAt: at })) throw new Retry();
        const onShift = [...new Set(shifts.filter(sh => sh.status === 'open').flatMap(sh => sh.assignees.map(a => a.personId)))];
        const title = n.texts.en?.title ?? Object.values(n.texts)[0].title;
        await notify(tx, s, f, 'notice_published', [...onShift, ...found.officers].filter(p => p !== op.actor.personId), `${n.id}`, { subject: n, title: `${prior ? 'Revised notice' : 'Notice'}: ${title}`, body: `${f.name}: notice ${n.number} (revision ${n.revision}) is now in force.` });
        await tx.append(event(op, 'allowed', place, n.id, { ...facts(f), notice: n.id, noticeNumber: n.number, topic: n.topic, revision: n.revision, draftedBy: n.draftedBy, ...(prior ? { supersedes: prior.number } : {}) }));
        return { notice: { ...n, status: 'published' as const, current: true as const, publishedBy: op.actor.personId, publishedAt: at }, superseded: prior?.number ?? null };
      });
    },

    // ---- 8. Sanitation coordination (FE-9): a request for a round by a time; a sanitation supervisor links an existing round of that area. ----
    async requestSanitation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.sanitation.request');
      const { f, place, temple, s } = await festivalFor(op, body.festival, [P.control]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const area = typeof body.area === 'string' && uuidPattern.test(body.area) ? await store.get('sanitationAreas', body.area) : null;
      const day = validDay(body.day) && body.day >= f.startDay && body.day <= f.endDay ? body.day : null, time = typeof body.time === 'string' && timePattern.test(body.time) ? body.time : null, reason = text(body.reason, 5, 250);
      const needBy = day && time ? istInstant(day, time) : null;
      const sanitation = await core.moduleOf(f.institution, 'sanitation');
      const invalid = !requestKey ? 'request_key_required' : !runnable(f) ? 'festival_not_running' : !area || area.institution !== f.institution || area.status !== 'active' ? 'area_not_found' : !needBy || needBy.getTime() <= op.at.getTime() ? 'invalid_need_by'
        : !reason ? 'reason_required' : sanitation.state !== 'active' ? 'sanitation_module_not_active' : null;
      if (invalid) return refuse(op, invalid, invalid === 'area_not_found' ? 404 : invalid === 'festival_not_running' || invalid === 'sanitation_module_not_active' ? 409 : 400, place, f.id, { field: invalid });
      const print = fingerprint({ f: f.id, area: area!.id, needBy: needBy!.toISOString(), reason });
      const found = await people(temple, op.at);
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const [existing] = await tx.find('festivalRequests', { institution: f.institution, requestKey });
        if (existing) {
          if (existing.requestedBy !== op.actor.personId || fingerprint({ f: existing.festivalId, area: existing.areaId, needBy: existing.needBy, reason: existing.reason }) !== print) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place, existing.id, { request: existing.id, requestNumber: existing.number, replayed: true }));
          return { request: existing, replayed: true };
        }
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, f.institution, 'FSR');
        const r: FestivalRequest = { id: randomUUID(), institution: f.institution, jurisdiction: temple.jurisdiction, festivalId: f.id, number, seq, requestKey: requestKey!, areaId: area!.id, areaCode: area!.code, areaName: area!.name,
          needBy: needBy!.toISOString(), reason: reason!, status: 'open', requestedBy: op.actor.personId, requestedAt: at, version: 1, history: [entry(op.actor.personId, at, 'requested')], ...synthetic(op) };
        if (await tx.insert('festivalRequests', r) === 'duplicate') throw new Retry();
        await notify(tx, s, f, 'sanitation_requested', found.control.filter(p => p !== op.actor.personId), r.id, { subject: r, title: `Festival sanitation request ${number}`, body: `${f.name}: round needed at ${area!.name} by ${day} ${time} IST. ${reason}` });
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), request: r.id, requestNumber: number, area: area!.code, needBy: r.needBy, reason: redactText(reason!) }));
        return { request: r, replayed: false };
      });
    },
    async linkSanitation(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.sanitation.link');
      const r0 = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('festivalRequests', body.request) : null;
      await require(op, [P.control], r0 ? placeOf(r0) : null, typeof body.request === 'string' ? body.request.slice(0, 64) : undefined);
      const { f, place } = await festivalFor(op, r0!.festivalId, [P.control]);
      const round = typeof body.round === 'string' && uuidPattern.test(body.round) ? await store.get('sanitationRounds', body.round) : null;
      if (r0!.status !== 'open') return refuse(op, 'request_not_open', 409, place, r0!.id, { status: r0!.status });
      if (!round || round.institution !== f.institution || round.areaId !== r0!.areaId || round.status === 'cancelled') return refuse(op, 'round_not_suitable', 400, place, r0!.id);
      if (Date.parse(round.startsAt) > Date.parse(r0!.needBy)) return refuse(op, 'round_too_late', 409, place, r0!.id, { needBy: r0!.needBy });
      return guarded(op, place, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const r = await tx.get('festivalRequests', r0!.id);
        if (!r || r.status !== 'open') throw new Refusal('request_not_open', 409);
        const [taken] = (await tx.find('festivalRequests', { festivalId: f.id, roundId: round.id })).filter(x => x.status === 'linked');
        if (taken) throw new Refusal('round_already_linked', 409, { request: taken.number });
        const at = op.at.toISOString();
        if (!await tx.update('festivalRequests', r.id, { version: r.version }, { status: 'linked', roundId: round.id, roundNumber: round.number, linkedBy: op.actor.personId, linkedAt: at, version: r.version + 1,
          history: [...r.history, entry(op.actor.personId, at, 'linked', { round: round.number })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), request: r.id, requestNumber: r.number, round: round.id, roundNumber: round.number, area: r.areaCode }));
        return { request: { ...r, status: 'linked' as const, roundId: round.id, roundNumber: round.number } };
      });
    },
    async cancelRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.sanitation.cancel');
      const r0 = typeof body.request === 'string' && uuidPattern.test(body.request) ? await store.get('festivalRequests', body.request) : null;
      await require(op, [P.control], r0 ? placeOf(r0) : null, typeof body.request === 'string' ? body.request.slice(0, 64) : undefined);
      const { f, place } = await festivalFor(op, r0!.festivalId, [P.control]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, r0!.id);
      return guarded(op, place, r0!.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const r = await tx.get('festivalRequests', r0!.id);
        if (!r || r.status === 'cancelled') throw new Refusal('request_not_open', 409);
        const at = op.at.toISOString();
        if (!await tx.update('festivalRequests', r.id, { version: r.version }, { status: 'cancelled', version: r.version + 1, history: [...r.history, entry(op.actor.personId, at, 'cancelled', { reason: redactText(reason) })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { ...facts(f), request: r.id, requestNumber: r.number, reason: redactText(reason) }));
        return { request: { ...r, status: 'cancelled' as const } };
      });
    },

    // ---- 9. Shuttle departures (FE-7): the control room records each scheduled departure as run, delayed or cancelled. ----
    async departure(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.shuttle.departure');
      const { f, place } = await festivalFor(op, body.festival, [P.control]);
      const shuttle = f.shuttles.find(x => x.code === body.shuttle), today = istDay(op.at);
      const time = typeof body.time === 'string' ? body.time : '', status = body.status === 'run' || body.status === 'delayed' || body.status === 'cancelled' ? body.status : null;
      const delay = body.delayMinutes === undefined || body.delayMinutes === '' ? undefined : intOf(body.delayMinutes), note = text(body.note, 3, 200) ?? undefined;
      const invalid = !live(f) ? 'festival_not_live' : !shuttle ? 'shuttle_not_found' : !shuttle.departures.includes(time) ? 'departure_not_scheduled' : !status ? 'invalid_status'
        : status === 'delayed' && (delay === undefined || delay === null || delay < 1 || delay > 600) ? 'delay_required' : status === 'cancelled' && !note ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'festival_not_live' ? 409 : 400, place, f.id, { field: invalid });
      const key = `${f.id}|${shuttle!.code}|${today}|${time}`;
      return guarded(op, place, f.id, async tx => {
        await activeIn(tx, f.institution, 'festivals');
        const prior = await tx.get('festivalDepartures', key), at = op.at.toISOString();
        const row: FestivalDeparture = { key, institution: f.institution, jurisdiction: f.jurisdiction, festivalId: f.id, shuttle: shuttle!.code, day: today, time, status: status!, ...(delay ? { delayMinutes: delay } : {}), ...(note ? { note } : {}), by: op.actor.personId, at, ...synthetic(op) };
        if (prior) {
          if (prior.status === 'run' || prior.status === 'cancelled') throw new Refusal('departure_already_recorded', 409, { status: prior.status });
          if (!await tx.update('festivalDepartures', key, { status: prior.status }, { ...row })) throw new Retry();
        } else if (await tx.insert('festivalDepartures', row) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, f.id, { ...facts(f), shuttle: shuttle!.code, day: today, time, status: status!, ...(delay ? { delayMinutes: delay } : {}), ...(note ? { note: redactText(note) } : {}) }));
        return { departure: row };
      });
    },

    // ---- Sweep: unacknowledged incidents (FE-10) and unlinked sanitation requests (FE-9) escalate once per level. ----
    async sweep(limit = 500) {
      const at = ctx.core.clock(), iso = at.toISOString(), counts = { incidents: 0, requests: 0 };
      const cache = new Map<string, { temple: TempleRecord; s: FestivalSettings; people: Awaited<ReturnType<typeof people>> }>();
      const c = async (institution: string) => {
        let x = cache.get(institution);
        if (!x) { const temple = await templeOf(institution); x = { temple, s: (await settingsOf(temple)).settings, people: await people(temple, at) }; cache.set(institution, x); }
        return x;
      };
      for (const i of await store.find('festivalIncidents', { status: 'open' }, limit)) {
        const { s, people: ppl } = await c(i.institution);
        const due = Date.parse(i.ackDueAt);
        const level = at.getTime() >= due + s.escalateLevel2Minutes * MIN ? 2 : at.getTime() >= due ? 1 : 0;
        if (level <= (i.escalation?.level ?? 0)) continue;
        await store.transact(async tx => {
          const cur = await tx.get('festivalIncidents', i.id), f = await tx.get('festivals', i.festivalId);
          if (!cur || !f || cur.version !== i.version || cur.status !== 'open') return;
          if (!await tx.update('festivalIncidents', i.id, { version: i.version }, { escalation: { level, at: iso }, version: i.version + 1, history: [...i.history, entry(systemActor, iso, 'escalated', { level })] })) return;
          await notify(tx, s, i, 'incident_escalated', level >= 2 ? ppl.officers : ppl.control, `${i.id}:L${level}`, { subject: i, title: `Incident ${i.number} not acknowledged (level ${level})`, body: `${f.name}: ${i.category}, ${i.severity}, due ${i.ackDueAt}.` });
          await tx.append(systemEvent('festival.incident.escalate', i.institution, i.jurisdiction, i.id, at, { ...facts(f), incident: i.id, incidentNumber: i.number, severity: i.severity, level }));
        });
        counts.incidents++;
      }
      for (const r of await store.find('festivalRequests', { status: 'open' }, limit)) {
        const { s, people: ppl } = await c(r.institution);
        const due = Date.parse(r.requestedAt) + s.sanitationResponseMinutes * MIN;
        const level = at.getTime() >= due + s.sanitationResponseMinutes * MIN ? 2 : at.getTime() >= due ? 1 : 0;
        if (level <= (r.escalation?.level ?? 0)) continue;
        await store.transact(async tx => {
          const cur = await tx.get('festivalRequests', r.id), f = await tx.get('festivals', r.festivalId);
          if (!cur || !f || cur.version !== r.version || cur.status !== 'open') return;
          if (!await tx.update('festivalRequests', r.id, { version: r.version }, { escalation: { level, at: iso }, version: r.version + 1, history: [...r.history, entry(systemActor, iso, 'escalated', { level })] })) return;
          await notify(tx, s, r, 'sanitation_requested', level >= 2 ? ppl.officers : ppl.control, `${r.id}:L${level}`, { subject: r, title: `Festival sanitation request ${r.number} has no round (level ${level})`, body: `${f.name}: ${r.areaName} by ${r.needBy}.` });
          await tx.append(systemEvent('festival.sanitation.escalate', r.institution, r.jurisdiction, r.id, at, { ...facts(f), request: r.id, requestNumber: r.number, level }));
        });
        counts.requests++;
      }
      return counts;
    },

    // ---- Festival page: the whole live record for readers; a restricted view for marshals and volunteers. ----
    async detail(session: string, id: string) {
      const op = await operation(session, 'festival.read');
      const { doc, ref } = await loadFestival(id);
      const place = doc ? placeOf(doc) : null;
      const isFull = !!place && full(op, place), isStaff = !!place && staffer(op, place);
      if (!place || !(isFull || isStaff)) return refuse(op, reasonFor(op, [...P.read, P.staff, P.report], place ?? undefined), 403, place ?? undefined, place ? doc!.id : ref);
      const f = doc!, me = op.actor.personId, temple = await templeOf(f.institution), eff = await settingsOf(temple), s = eff.settings;
      const rec = await liveRecords(f);
      if (!isFull) {
        const mine = ownShifts(rec.shifts, me);
        if (!mine.length && f.status !== 'live') return refuse(op, 'permission_denied', 403, place, f.id);
      }
      const board = zoneBoard(f, rec.counts, rec.actions, op.at, s);
      const requests = isFull ? await requestStates(rec.requests, op.at, s) : [];
      await store.record(event(op, 'allowed', place, f.id, { ...facts(f), mode: isFull ? 'temple' : 'assigned', status: f.status }));
      const canControl = can(op, P.control, place), canConfigure = can(op, P.configure, place);
      return { festival: f, temple, today: istDay(op.at), personId: me, mode: isFull ? 'temple' as const : 'assigned' as const, settings: s, sources: eff.sources, productionReady: eff.productionReady, board,
        shifts: isFull ? rec.shifts.sort((a, b) => a.startsAt.localeCompare(b.startsAt)) : ownShifts(rec.shifts, me), counts: isFull ? rec.counts.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60) : [],
        actions: isFull ? rec.actions.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60) : [], incidents: (isFull ? rec.incidents : rec.incidents.filter(x => x.reportedBy === me)).sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)),
        notices: (isFull ? rec.notices : rec.notices.filter(n => n.current)).sort((a, b) => a.topic.localeCompare(b.topic) || b.revision - a.revision), requests,
        departures: rec.departures.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time)), review: isFull ? rec.review : null,
        events: isFull ? await lineageEvents(f.institution, new Set([f.id, ...rec.incidents.map(x => x.id), ...rec.requests.map(x => x.id), ...rec.shifts.map(x => x.id), ...rec.notices.map(x => x.id), ...(rec.review ? [rec.review.id] : [])])) : null,
        can: { configure: canConfigure, decide: can(op, P.decide, place), approve: can(op, P.approve, place, readAs(op)), approveHeld: can(op, P.approve, place, { initiatorPersonId: f.submittedBy ?? f.draftedBy, amountMinor: 0 }), control: canControl, report: can(op, P.report, place) } };
    },
    async notifications(session: string) {
      const op = await operation(session, 'festival.notification.list');
      const { temple, place } = await myTemple(op);
      if (!full(op, place) && !staffer(op, place)) return refuse(op, reasonFor(op, [...P.read, P.staff, P.report], place), 403, place, temple.id);
      const me = op.actor.personId;
      const mine = (await store.find('ritualNotifications', { institution: temple.id, recipient: me, channel: 'in-app', module: 'festival' }, 500)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const log = full(op, place) ? (await store.find('ritualNotifications', { institution: temple.id, module: 'festival' }, 2000)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200)
        .map(n => ({ id: n.id, kind: n.kind, recipient: n.recipient, channel: n.channel, status: n.status, attempts: n.attempts, subjectNumber: n.subjectNumber ?? null, createdAt: n.createdAt, sentAt: n.sentAt ?? null, lastError: n.lastError ?? null })) : null;
      await store.record(event(op, 'allowed', place, temple.id, { notifications: mine.length, unread: mine.filter(n => !n.readAt).length }));
      return { temple, personId: me, notifications: mine, log };
    },
    async markRead(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'festival.notification.read');
      const n = typeof body.notification === 'string' && uuidPattern.test(body.notification) ? await store.get('ritualNotifications', body.notification) : null;
      if (!n || n.module !== 'festival' || n.recipient !== op.actor.personId || op.actor.assignment?.institution !== n.institution) return refuse(op, 'notification_not_found', 404);
      if (n.readAt) return { notification: n };
      const readAt = op.at.toISOString();
      await store.transact(async tx => { await tx.update('ritualNotifications', n.id, { readAt: null }, { readAt }); await tx.append(event(op, 'allowed', placeOf(n), n.id, { notification: n.id, kind: n.kind })); });
      return { notification: { ...n, readAt } };
    },

    // ---- Public festival page (FE-8): published notices, shuttles and accessible routes of a live or approved festival; no contacts, no staff. ----
    async publicView(templeCode: string) {
      const temple = options.registry.byCode ? await options.registry.byCode(templeCode) : null;
      if (!temple) return null;
      const eff = await settingsOf(temple);
      const module = await core.moduleOf(temple.id, 'festivals');
      if (module.state !== 'active' || !eff.settings.publicNotices || (ctx.production && !eff.productionReady)) return { temple: { name: temple.name, code: temple.registryCode }, open: false as const, festivals: [] };
      const festivals = (await store.find('festivals', { institution: temple.id, status: ['live', 'approved'] }, 50)).filter(f => f.endDay >= istDay(ctx.core.clock()));
      return { temple: { name: temple.name, code: temple.registryCode }, open: true as const, languages: eff.settings.noticeLanguages, festivals: await Promise.all(festivals.map(async f => ({
        name: f.name, startDay: f.startDay, endDay: f.endDay, status: f.status,
        notices: (await store.find('festivalNotices', { festivalId: f.id, current: true }, 100)).sort((a, b) => a.topic.localeCompare(b.topic)).map(n => ({ topic: n.topic, revision: n.revision, texts: n.texts, publishedAt: n.publishedAt ?? null })),
        shuttles: f.shuttles.map(x => ({ name: x.name, stops: x.stops, departures: x.departures, accessible: x.accessible })),
        routes: f.routes.map(x => ({ name: x.name, from: x.from, to: x.to, stepFree: x.stepFree, wheelchairs: x.wheelchairs, assistancePoint: x.assistancePoint })) }))) };
    },

    // ---- Ministry oversight (FE-11): read only, jurisdiction-scoped; counts and statuses, never text, phone numbers or (unless allowed) staff names. ----
    async ministryView(session: string) {
      const op = await operation(session, 'festival.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await ministryFigures(t, op.at)) })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, today: istDay(op.at), rows, pending: festivalPending, personId: op.actor.personId, canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'festival.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const eff = await settingsOf(t), s = eff.settings, name = (p?: string) => s.ministryShowsNames ? p ?? null : null;
      const festivals = (await store.find('festivals', { institution: t.id }, 500)).sort((a, b) => b.startDay.localeCompare(a.startDay));
      const per = await Promise.all(festivals.map(async f => {
        const rec = await liveRecords(f), board = zoneBoard(f, rec.counts, rec.actions, op.at, s);
        return { number: f.number, code: f.code, name: f.name, status: f.status, startDay: f.startDay, endDay: f.endDay, zones: f.zones.length, zonesRed: board.filter(z => z.level === 'red').length, zonesHeld: board.filter(z => z.held).length,
          incidents: { total: rec.incidents.length, open: rec.incidents.filter(i => i.status !== 'resolved').length, critical: rec.incidents.filter(i => i.severity === 'critical').length, escalated: rec.incidents.filter(i => (i.escalation?.level ?? 0) > 0 && i.status !== 'resolved').length,
            lateAck: rec.incidents.filter(i => i.ack?.late || (i.status === 'open' && Date.parse(i.ackDueAt) < op.at.getTime())).length },
          shifts: { headcount: rec.shifts.filter(x => x.status === 'open').reduce((n, x) => n + x.headcount, 0), assigned: rec.shifts.filter(x => x.status === 'open').reduce((n, x) => n + x.assignees.length, 0), checkedIn: rec.shifts.reduce((n, x) => n + x.assignees.filter(a => a.checkedInAt).length, 0) },
          sanitationRequests: { total: rec.requests.length, open: rec.requests.filter(r => r.status === 'open').length }, review: rec.review ? rec.review.status : f.status === 'closed' ? 'not_started' : null, reviewDue: f.reviewDue ?? null,
          marshals: s.ministryShowsNames ? [...new Set(f.processions.map(p => name(p.marshal)).filter(Boolean))] : [] };
      }));
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { festivals: festivals.length }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today: istDay(op.at), sources: eff.sources, festivals: per };
    },
  };

  async function ministryTemples(op: Operation) {
    const a = op.actor.assignment;
    const scope: RegistryScope | null = a && assignmentWorkspace(a.role) === 'ministry' && grantedPermissions(a).some(p => (P.ministry as readonly string[]).includes(p) || p === 'registry.propose' || p === 'registry.approve')
      ? { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) } : null;
    if (!scope || !options.registry.list) return refuse(op, 'permission_denied', 403);
    return { scope, temples: (await options.registry.list(scope)).filter(t => t.stateScope === scope.stateScope && (!scope.jurisdiction || scope.jurisdiction === t.jurisdiction)) };
  }
  async function ministryFigures(t: TempleRecord, at: Date) {
    const eff = await settingsOf(t), s = eff.settings, today = istDay(at);
    const lo = addDays(today, -s.ministryWindowDays), hi = addDays(today, s.ministryWindowDays);
    const [module, change, all] = await Promise.all([core.moduleOf(t.id, 'festivals'), store.find('changes', { templeId: t.id, module: 'festivals', status: 'pending' }, 1), store.find('festivals', { institution: t.id }, 500)]);
    const inWindow = all.filter(f => f.endDay >= lo && f.startDay <= hi);
    let red = 0, held = 0, open = 0, critical = 0, escalated = 0, lateAck = 0, reqOpen = 0, reqOverdue = 0, reviewsPending = 0, reviewsOverdue = 0;
    for (const f of inWindow) {
      const rec = await liveRecords(f);
      if (f.status === 'live') { const b = zoneBoard(f, rec.counts, rec.actions, at, s); red += b.filter(z => z.level === 'red' && !z.stale).length; held += b.filter(z => z.held).length; }
      open += rec.incidents.filter(i => i.status !== 'resolved').length; critical += rec.incidents.filter(i => i.severity === 'critical').length;
      escalated += rec.incidents.filter(i => (i.escalation?.level ?? 0) > 0 && i.status !== 'resolved').length;
      lateAck += rec.incidents.filter(i => i.ack?.late || (i.status === 'open' && Date.parse(i.ackDueAt) < at.getTime())).length;
      reqOpen += rec.requests.filter(r => r.status === 'open').length; reqOverdue += rec.requests.filter(r => r.status === 'open' && at.getTime() > Date.parse(r.requestedAt) + s.sanitationResponseMinutes * MIN).length;
      if (f.status === 'closed' && rec.review?.status !== 'approved') { reviewsPending++; if (f.reviewDue && f.reviewDue < today) reviewsOverdue++; }
    }
    return { module: module.state, pendingChange: change[0] ?? null, window: s.ministryWindowDays, rulesMissing: eff.missing, festivals: inWindow.length, live: inWindow.filter(f => f.status === 'live').length,
      pendingApproval: inWindow.filter(f => f.status === 'pending').length, approved: inWindow.filter(f => f.status === 'approved').length, closed: inWindow.filter(f => f.status === 'closed').length,
      zonesRed: red, zonesHeld: held, incidentsOpen: open, incidentsCritical: s.ministryCritical ? critical : 0, incidentsEscalated: escalated, incidentsLateAck: lateAck, sanitationRequestsOpen: reqOpen, sanitationRequestsOverdue: reqOverdue,
      reviewsPending, reviewsOverdue };
  }
}
const istInstantOf = (day: string, hhmm: string) => istInstant(day, hhmm).toISOString();
export type FestivalOps = ReturnType<typeof makeFestivalOps>;
export { festivalRules, incidentCategoryLabels, flag, finished };
export type { Place, FestivalAction as _FA };
