// Cleaning shifts, attendance and handover (Phase 10, red team; decisions DD-3xx). A sanitation supervisor plans who is on duty (day, hours, areas); the attendant checks
// in and out with their own login; an absence is recorded with a reason and a replacement takes over the unfinished rounds without losing them; at the end of a shift
// every unfinished round is handed to a named person before checkout. One worker cannot hold overlapping shifts at this temple or at any other (the refusal never
// names the other temple). Lightweight: no wages, no payroll.
import { randomUUID } from 'node:crypto';
import { Refusal, Retry, keyPattern, text, validDay, addDays } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess } from './fund-core.ts';
import type { HospitalityStore, SanitationShift } from './hospitality-store.ts';
import { redactText } from './evidence.ts';
import { sanitationPolicy, shiftLimits } from './sanitation-policy.ts';
import { entry, fingerprint } from './sanitation-ops-util.ts';
import type { makeSanitation } from './sanitation.ts';
import { istDay } from './settlement.ts';

type Ctx = ReturnType<typeof makeSanitation>['ctx'];
const P = sanitationPolicy.permissions;
const clockRe = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const istClock = (d: Date) => new Date(d.getTime() + 19_800_000).toISOString().slice(11, 16);
const overlaps = (a: Pick<SanitationShift, 'day' | 'start' | 'end'>, b: Pick<SanitationShift, 'day' | 'start' | 'end'>) => a.day === b.day && mins(a.start) < mins(b.end) && mins(b.start) < mins(a.end);
const live = (s: Pick<SanitationShift, 'status'>) => s.status === 'planned' || s.status === 'present';

export function makeSanitationShifts(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, ctx: Ctx) {
  const core = ctx.core;
  const { operation, event, refuse, guarded, placeOf, synthetic, activeIn } = core;
  const view = (s: SanitationShift) => s;

  // A worker's other live shifts on that day, here or elsewhere. Elsewhere is reported without naming the temple.
  async function clash(tx: { find: HospitalityStore['find'] }, workerPersonId: string, candidate: Pick<SanitationShift, 'day' | 'start' | 'end'>, institution: string, except?: string) {
    const others = (await tx.find('sanitationShifts', { workerPersonId, day: candidate.day }, 50)).filter(s => live(s) && s.id !== except && overlaps(s, candidate));
    return others.length ? (others.some(s => s.institution === institution) ? 'shift_conflict' : 'worker_unavailable') : null;
  }
  const areasOf = async (institution: string, raw: unknown) => {
    const ids = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : []).filter((x): x is string => typeof x === 'string' && x.length > 0);
    const found = await Promise.all([...new Set(ids)].map(id => store.get('sanitationAreas', id)));
    return found.some(a => !a || a.institution !== institution || a.status !== 'active') ? null : found.map(a => a!);
  };

  async function plan(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.plan');
    const { temple, place } = await ctx.myTemple(op);
    await ctx.require(op, [P.schedule], place, temple.id);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const today = istDay(op.at), day = typeof body.day === 'string' && validDay(body.day) ? body.day : null;
    const start = typeof body.start === 'string' && clockRe.test(body.start) ? body.start : null, end = typeof body.end === 'string' && clockRe.test(body.end) ? body.end : null;
    const [workerId, workerAssignment] = typeof body.worker === 'string' ? body.worker.split('|') : [];
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 3, 200);
    const length = start && end ? mins(end) - mins(start) : 0;
    const invalid = !requestKey ? 'request_key_required' : !day ? 'invalid_day' : day < today ? 'day_in_past' : day > addDays(today, shiftLimits.horizonDays) ? 'day_too_far' : !start || !end ? 'invalid_time'
      : length < shiftLimits.minMinutes || length > shiftLimits.maxMinutes ? 'invalid_shift_length' : !workerId ? 'worker_required' : note === null ? 'invalid_note' : null;
    if (invalid) return refuse(op, invalid, 400, place, temple.id, { field: invalid });
    const found = (await ctx.people(temple, op.at)).cleaners.find(c => c.personId === workerId && (!workerAssignment || c.assignmentId === workerAssignment));
    if (!found) return refuse(op, 'worker_not_eligible', 409, place, temple.id);
    const areas = body.areas === undefined || body.areas === '' ? [] : await areasOf(temple.id, body.areas);
    if (areas === null) return refuse(op, 'area_not_found', 409, place, temple.id);
    const print = fingerprint({ day, start, end, workerId, areas: areas.map(a => a.id) });
    return guarded(op, place, requestKey!, async tx => {
      await activeIn(tx, temple.id, 'sanitation');
      const [existing] = await tx.find('sanitationShifts', { institution: temple.id, requestKey });
      if (existing) {
        if ((existing as SanitationShift & { fingerprint?: string }).fingerprint !== print) throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, existing.id, { shift: existing.number, replayed: true }));
        return { shift: view(existing), replayed: true };
      }
      const why = await clash(tx, found.personId, { day: day!, start: start!, end: end! }, temple.id);
      if (why) throw new Refusal(why, 409, { day: day!, start: start!, end: end! });
      const { seq, number } = await ctx.numberFor(tx, temple.id, 'SFT');
      const at = op.at.toISOString();
      const shift: SanitationShift & { fingerprint: string } = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, number, seq, requestKey: requestKey!, fingerprint: print, day: day!, start: start!, end: end!,
        workerPersonId: found.personId, workerAssignmentId: found.assignmentId, areaIds: areas.map(a => a.id), areaCodes: areas.map(a => a.code), ...(note ? { note } : {}), status: 'planned', version: 1,
        createdBy: op.actor.personId, createdAt: at, history: [entry(op.actor.personId, at, 'planned', { day: day!, start: start!, end: end! })], ...synthetic(op) };
      if (await tx.insert('sanitationShifts', shift) === 'duplicate') throw new Retry();
      await ctx.notify(tx, s, shift, 'shift_planned', [found.personId], shift.id, { subject: shift, title: `Cleaning shift ${number}`, body: `You are on duty on ${day} from ${start} to ${end} IST.` });
      await tx.append(event(op, 'allowed', place, shift.id, { shift: number, day: day!, start: start!, end: end!, worker: found.personId, areas: shift.areaCodes.join(',') || 'any' }));
      return { shift: view(shift), replayed: false };
    });
  }

  const loadOwn = async (op: Awaited<ReturnType<typeof operation>>, id: unknown, mine: boolean) => {
    const doc = typeof id === 'string' ? await store.get('sanitationShifts', id).catch(() => null) : null;
    await ctx.require(op, [mine ? P.perform : P.schedule], doc ? placeOf(doc) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    if (mine && doc && doc.workerPersonId !== op.actor.personId) await refuse(op, 'not_your_shift', 403, placeOf(doc), doc.id);
    return doc!;
  };

  async function checkIn(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.checkin');
    const sh = await loadOwn(op, body.shift, true), place = placeOf(sh);
    await ctx.gate(op, await ctx.templeOf(sh.institution), place);
    if (sh.status !== 'planned' && sh.status !== 'present') return refuse(op, 'shift_not_open', 409, place, sh.id, { status: sh.status });
    const today = istDay(op.at), now = mins(istClock(op.at));
    if (sh.day !== today) return refuse(op, 'not_shift_day', 409, place, sh.id, { day: sh.day });
    if (now < mins(sh.start) - shiftLimits.earlyCheckInMinutes) return refuse(op, 'too_early', 409, place, sh.id);
    if (now > mins(sh.end)) return refuse(op, 'shift_over', 409, place, sh.id);
    return guarded(op, place, sh.id, async tx => {
      const fresh = (await tx.get('sanitationShifts', sh.id))!;
      if (fresh.status === 'present') { await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replayed: true })); return { shift: view(fresh), replayed: true }; }
      if (fresh.status !== 'planned') throw new Refusal('shift_not_open', 409, { status: fresh.status });
      const at = op.at.toISOString(), late = now > mins(fresh.start) + 15;
      const set = { status: 'present' as const, checkInAt: at, ...(late ? { late: true } : {}), version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'checked_in', { late })] };
      if (!await tx.update('sanitationShifts', fresh.id, { version: fresh.version, status: 'planned' }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, late }));
      return { shift: view({ ...fresh, ...set }), replayed: false };
    });
  }

  // Hand over: move every still-unrecorded round of this worker on that day to a named eligible person (kept in the round's history, nothing lost).
  async function moveRounds(tx: Parameters<Parameters<HospitalityStore['transact']>[0]>[0], sh: SanitationShift, to: { personId: string; role: string; assignmentId: string }, byPerson: string, at: string, action: string) {
    const rounds = (await tx.find('sanitationRounds', { institution: sh.institution, day: sh.day })).filter(r => r.status === 'scheduled' && r.assignee?.personId === sh.workerPersonId);
    for (const r of rounds) {
      const set = { assignee: { personId: to.personId, role: to.role, assignmentId: to.assignmentId, assignedBy: byPerson, at }, previousAssignees: [...r.previousAssignees, { ...r.assignee!, until: at }], version: r.version + 1,
        history: [...r.history, entry(byPerson, at, action, { to: to.personId })] };
      if (!await tx.update('sanitationRounds', r.id, { version: r.version, status: 'scheduled' }, set)) throw new Retry();
    }
    return rounds.map(r => r.id);
  }

  async function checkOut(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.checkout');
    const sh = await loadOwn(op, body.shift, true), place = placeOf(sh);
    const temple = await ctx.templeOf(sh.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const [toId, toAssignment] = typeof body.handoverTo === 'string' ? body.handoverTo.split('|') : [];
    const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 300);
    if (note === null) return refuse(op, 'invalid_note', 400, place, sh.id);
    const target = toId ? (await ctx.people(temple, op.at)).cleaners.find(c => c.personId === toId && (!toAssignment || c.assignmentId === toAssignment) && c.personId !== sh.workerPersonId) : undefined;
    if (toId && !target) return refuse(op, 'handover_target_not_eligible', 409, place, sh.id);
    return guarded(op, place, sh.id, async tx => {
      const fresh = (await tx.get('sanitationShifts', sh.id))!;
      if (fresh.status === 'completed') { await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replayed: true })); return { shift: view(fresh), replayed: true }; }
      if (fresh.status !== 'present') throw new Refusal('not_checked_in', 409, { status: fresh.status });
      const at = op.at.toISOString();
      const open = (await tx.find('sanitationRounds', { institution: fresh.institution, day: fresh.day })).filter(r => r.status === 'scheduled' && r.assignee?.personId === fresh.workerPersonId);
      if (open.length && (!target || !note)) throw new Refusal('handover_required', 409, { unfinished: open.length });
      const moved = open.length && target ? await moveRounds(tx, fresh, target, op.actor.personId, at, 'handed_over') : [];
      const set = { status: 'completed' as const, checkOutAt: at, ...(moved.length && target ? { handover: { to: target.personId, at, note: note!, rounds: moved, by: op.actor.personId } } : {}), version: fresh.version + 1,
        history: [...fresh.history, entry(op.actor.personId, at, 'checked_out', { handedOver: moved.length })] };
      if (!await tx.update('sanitationShifts', fresh.id, { version: fresh.version, status: 'present' }, set)) throw new Retry();
      if (moved.length && target) await ctx.notify(tx, s, fresh, 'shift_handover', [target.personId, ...(await ctx.people(temple, op.at)).supervisors], fresh.id, { subject: fresh,
        title: `Cleaning handover ${fresh.number}`, body: `${moved.length} unfinished round${moved.length === 1 ? '' : 's'} handed over at the end of shift ${fresh.number}.` });
      await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, handedOver: moved.length, ...(target ? { to: target.personId } : {}) }));
      return { shift: view({ ...fresh, ...set }), replayed: false, handedOver: moved.length };
    });
  }

  async function markAbsent(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.absent');
    const sh = await loadOwn(op, body.shift, false), place = placeOf(sh);
    const temple = await ctx.templeOf(sh.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const reason = text(body.reason, 5, 250);
    if (!reason) return refuse(op, 'reason_required', 400, place, sh.id);
    return guarded(op, place, sh.id, async tx => {
      const fresh = (await tx.get('sanitationShifts', sh.id))!;
      if (fresh.status === 'absent') { await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replayed: true })); return { shift: view(fresh), replayed: true }; }
      if (fresh.status !== 'planned') throw new Refusal('shift_not_open', 409, { status: fresh.status });
      const at = op.at.toISOString();
      const set = { status: 'absent' as const, absence: { by: op.actor.personId, at, reason: reason! }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'absent', {})] };
      if (!await tx.update('sanitationShifts', fresh.id, { version: fresh.version, status: 'planned' }, set)) throw new Retry();
      await ctx.notify(tx, s, fresh, 'shift_absent', (await ctx.people(temple, op.at)).supervisors, fresh.id, { subject: fresh, title: `Attendant absent: ${fresh.number}`, body: `A replacement is needed for shift ${fresh.number} on ${fresh.day}.` });
      await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, reason: redactText(reason!) }));
      return { shift: view({ ...fresh, ...set }), replayed: false };
    });
  }

  async function replace(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.replace');
    const sh = await loadOwn(op, body.shift, false), place = placeOf(sh);
    const temple = await ctx.templeOf(sh.institution);
    const s = (await ctx.gate(op, temple, place)).settings;
    const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
    const [toId, toAssignment] = typeof body.replacement === 'string' ? body.replacement.split('|') : [];
    if (!requestKey || !toId) return refuse(op, !requestKey ? 'request_key_required' : 'worker_required', 400, place, sh.id);
    const target = (await ctx.people(temple, op.at)).cleaners.find(c => c.personId === toId && (!toAssignment || c.assignmentId === toAssignment));
    if (!target || target.personId === sh.workerPersonId) return refuse(op, 'worker_not_eligible', 409, place, sh.id);
    return guarded(op, place, requestKey, async tx => {
      const fresh = (await tx.get('sanitationShifts', sh.id))!;
      if (fresh.status === 'replaced' && fresh.replacedBy?.personId === target.personId) { await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replayed: true })); return { shift: view(fresh), replayed: true }; }
      if (fresh.status !== 'absent') throw new Refusal('shift_not_absent', 409, { status: fresh.status });
      const why = await clash(tx, target.personId, fresh, fresh.institution);
      if (why) throw new Refusal(why, 409);
      const { seq, number } = await ctx.numberFor(tx, fresh.institution, 'SFT');
      const at = op.at.toISOString();
      const next: SanitationShift = { id: randomUUID(), institution: fresh.institution, jurisdiction: fresh.jurisdiction, number, seq, requestKey, day: fresh.day, start: fresh.start, end: fresh.end,
        workerPersonId: target.personId, workerAssignmentId: target.assignmentId, areaIds: fresh.areaIds, areaCodes: fresh.areaCodes, status: 'planned', replaces: { shiftId: fresh.id, personId: fresh.workerPersonId },
        version: 1, createdBy: op.actor.personId, createdAt: at, history: [entry(op.actor.personId, at, 'planned_as_replacement', { replaces: fresh.number })], ...synthetic(op) };
      if (await tx.insert('sanitationShifts', next) === 'duplicate') throw new Retry();
      // The absent worker's unfinished rounds go to the replacement, in the round's own history; nothing is lost.
      const moved = await moveRounds(tx, fresh, target, op.actor.personId, at, 'reassigned_on_absence');
      const set = { status: 'replaced' as const, replacedBy: { shiftId: next.id, personId: target.personId, at, by: op.actor.personId }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'replaced', { by: target.personId, rounds: moved.length })] };
      if (!await tx.update('sanitationShifts', fresh.id, { version: fresh.version, status: 'absent' }, set)) throw new Retry();
      await ctx.notify(tx, s, next, 'shift_planned', [target.personId], next.id, { subject: next, title: `Cleaning shift ${number}`, body: `You replace an absent colleague on ${next.day} from ${next.start} to ${next.end} IST. ${moved.length} round${moved.length === 1 ? '' : 's'} moved to you.` });
      await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replacement: number, to: target.personId, rounds: moved.length }));
      return { shift: view({ ...fresh, ...set }), replacement: view(next), moved: moved.length, replayed: false };
    });
  }

  async function review(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'sanitation.shift.review');
    const sh = await loadOwn(op, body.shift, false), place = placeOf(sh);
    await ctx.gate(op, await ctx.templeOf(sh.institution), place);
    const note = body.note === undefined || body.note === '' ? '' : text(body.note, 3, 300);
    if (note === null) return refuse(op, 'invalid_note', 400, place, sh.id);
    if (sh.workerPersonId === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, sh.id);
    return guarded(op, place, sh.id, async tx => {
      const fresh = (await tx.get('sanitationShifts', sh.id))!;
      if (fresh.review) { await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number, replayed: true })); return { shift: view(fresh), replayed: true }; }
      if (fresh.status !== 'completed') throw new Refusal('shift_not_completed', 409, { status: fresh.status });
      const at = op.at.toISOString();
      const set = { review: { by: op.actor.personId, at, note }, version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'reviewed', {})] };
      if (!await tx.update('sanitationShifts', fresh.id, { version: fresh.version, status: 'completed' }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, fresh.id, { shift: fresh.number }));
      return { shift: view({ ...fresh, ...set }), replayed: false };
    });
  }

  // The day's roster: supervisors and readers see every shift of the temple; an attendant sees only their own.
  async function roster(session: string, day?: string) {
    const op = await operation(session, 'sanitation.shift.read');
    const { temple, place } = await ctx.myTemple(op);
    const full = ctx.fullReader(op, place);
    const today = istDay(op.at), d = day && validDay(day) ? day : today;
    const rows = (await store.find('sanitationShifts', { institution: temple.id, day: d }, 500)).filter(r => full || r.workerPersonId === op.actor.personId).sort((a, b) => a.start.localeCompare(b.start) || a.number.localeCompare(b.number));
    await store.record(event(op, 'allowed', place, temple.id, { day: d, shifts: rows.length }));
    const missing = full ? rows.filter(r => r.status === 'planned' && d === today && mins(istClock(op.at)) > mins(r.start) + 15).map(r => r.id) : [];
    return { temple, day: d, today, personId: op.actor.personId, shifts: rows.map(view), missingCheckIn: missing, ...(full ? { absentNeedingReplacement: rows.filter(r => r.status === 'absent').map(r => r.id) } : {}) };
  }
  return { plan, checkIn, checkOut, markAbsent, replace, review, roster };
}
