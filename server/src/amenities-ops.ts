import { itmsIdentity } from './temple-profile.ts';
// Pilgrim Amenities (Module 14), services and reads: bathing and rest facilities by capacity (AM-7), tonsure slots and appointments with the
// barber roster (AM-8), parking passes per vehicle class (AM-9), the temple's own vehicle services (AM-10), pilgrimage route and shuttle
// information with the festival plan's shuttles and accessible routes (AM-11, reusing Festival Control), the amenities board, point pages with
// the audit trail, the public amenities page, the jurisdiction-scoped Ministry view (AM-12) and the sweep. Every allowed and refused action
// writes an evidence event; every write is fenced by the amenities module gate and the point's (or slot's) version.
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import type { Operation } from './fund-core.ts';
import { Refusal, Retry, addDays, istInstant, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { AmenityAppointment, AmenityPoint, AmenityRoute, AmenityService, AmenityServiceBooking, AmenityVehicle, AmenityVisit, HospitalityTx } from './hospitality-store.ts';
import type { RegistryScope, TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions } from './roles.ts';
import { P, entry, fingerprint, flag, intOf, isDeposit, isVisit, lines, maskPhoneNumber, maskPlate, plateOf, amenityAccounts, postAmenityEntry, postAmenityFee, systemActor } from './amenities.ts';
import type { AmenityCtx } from './amenities.ts';
import { amenityPending, facilityLabels, routeKindLabels } from './amenities-policy.ts';
import type { AmenitySettings } from './amenities-policy.ts';
import { istDay } from './settlement.ts';

const HOUR = 3_600_000, MIN = 60_000;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmmOf = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const slotStarts = (p: Pick<AmenityPoint, 'opens' | 'closes'>, s: Pick<AmenitySettings, 'slotMinutes'>) => {
  const out: string[] = [];
  for (let m = minutesOf(p.opens); m + s.slotMinutes <= minutesOf(p.closes); m += s.slotMinutes) out.push(hhmmOf(m));
  return out;
};
// Places in one tonsure slot (AM-8): one per barber on duty that day, never more than the chairs; appointments leave the walk-in share free.
// A walk-in joins a slot that has already started: its check-in window runs from when it was added, not from the slot start.
export const checkInDeadline = (a: Pick<AmenityAppointment, 'startsAt' | 'walkIn' | 'bookedAt'>, s: Pick<AmenitySettings, 'noShowGraceMinutes'>) =>
  Math.max(Date.parse(a.startsAt), a.walkIn ? Date.parse(a.bookedAt) : 0) + s.noShowGraceMinutes * 60_000;
export const slotCapacity = (p: Pick<AmenityPoint, 'capacity' | 'barbers'>, day: string, s: Pick<AmenitySettings, 'walkInPercent'>) => {
  const total = Math.min(p.capacity, p.barbers?.[day]?.length ?? 0);
  return { total, appointments: total - Math.ceil(total * s.walkInPercent / 100) };
};
const phoneOf = (v: unknown) => typeof v === 'string' && /^[6-9]\d{9}$/.test(v.trim()) ? v.trim() : null;

export function makeAmenityOps(ctx: AmenityCtx) {
  const { store, core, options, settingsOf, templeOf, numberFor, pointFor, people, freshPoint, savePoint, charge, facts, requestKeyOf, lineageEvents, systemEvent, myTemple, atCounter, custodian, checkCode, gate } = ctx;
  const { operation, event, refuse, guarded, synthetic, activeIn, placeOf, can, readAs } = core;
  const full = (op: Operation, place: { id: string; jurisdiction?: string }) => P.read.some(p => can(op, p, place, readAs(op)));
  const openNow = (p: AmenityPoint, at: Date) => { const m = minutesOf(new Date(at.getTime() + 19_800_000).toISOString().slice(11, 16)); return p.status === 'open' && m >= minutesOf(p.opens) && m < minutesOf(p.closes); };
  const replayCheck = (existing: { fingerprint?: string } & Record<string, unknown>, print: string, by: string, me: string) => { if (existing.fingerprint !== print || by !== me) throw new Refusal('request_key_reused', 409); };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Bathing and rest (AM-7)
  const visits = {
    async enter(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.visit.enter');
      const { p, place, s } = await pointFor(op, body.point, 'counter');
      const persons = intOf(body.persons), requestKey = requestKeyOf(body);
      const paid = charge(p, 'person', persons ?? 1, body, s);
      const invalid = !isVisit(p.kind) ? 'not_a_facility' : !requestKey ? 'request_key_required' : persons === null || persons < 1 || persons > Math.min(p.capacity, 50) ? 'invalid_persons' : paid && 'invalid' in paid ? paid.invalid : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const [existing] = await tx.find('amenityVisits', { institution: p.institution, requestKey });
        if (existing) { if (existing.enteredBy !== op.actor.personId || existing.persons !== persons || existing.pointId !== p.id) throw new Refusal('request_key_reused', 409); return { visit: existing, replayed: true }; }
        const cur = await freshPoint(tx, p.id);
        if (!openNow(cur, op.at)) throw new Refusal('point_closed', 409, { status: cur.status });
        if (cur.occupancy + persons! > cur.capacity) throw new Refusal('point_full', 409, { occupancy: cur.occupancy, capacity: cur.capacity });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'AVS');
        const stay = p.kind === 'bathing' ? s.bathingMaxMinutes * MIN : s.restMaxHours * HOUR;
        const v: AmenityVisit = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, kind: p.kind, number, seq, requestKey: requestKey!, persons: persons!,
          enteredAt: at, dueAt: new Date(op.at.getTime() + stay).toISOString(), enteredBy: op.actor.personId, inside: true, ...(paid && !('invalid' in paid) ? { fee: paid } : {}), ...synthetic(op) };
        if (await tx.insert('amenityVisits', v) === 'duplicate') throw new Retry();
        await postAmenityFee(tx, v, v.fee, 'visit_fee', op.actor.personId, op.at, s);
        await savePoint(tx, cur, { occupancy: cur.occupancy + persons! }, 'entry', op.actor.personId, at, { visit: number, persons: persons! });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(p), visit: v.id, visitNumber: number, persons: persons!, occupancy: cur.occupancy + persons!, capacity: cur.capacity, dueAt: v.dueAt,
          ...(v.fee ? { feeMinor: v.fee.amountMinor, mode: v.fee.mode ?? '' } : {}) }));
        return { visit: v, replayed: false };
      });
    },
    async exit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.visit.exit');
      const v0 = typeof body.visit === 'string' && uuidPattern.test(body.visit) ? await store.get('amenityVisits', body.visit) : null;
      if (!v0 || v0.institution !== op.actor.assignment?.institution) return refuse(op, 'visit_not_found', 404);
      const supervisor = can(op, P.supervise, placeOf(v0));
      const { p, place } = supervisor ? await pointFor(op, v0.pointId, [P.supervise]) : await pointFor(op, v0.pointId, 'counter');
      return guarded(op, place, v0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const v = (await tx.get('amenityVisits', v0.id))!;
        if (!v.inside) throw new Refusal('visit_already_closed', 409);
        const cur = await freshPoint(tx, p.id);
        const at = op.at.toISOString(), overstay = op.at.getTime() > Date.parse(v.dueAt);
        if (!await tx.update('amenityVisits', v.id, { inside: true }, { exitedAt: at, exitedBy: op.actor.personId, ...(overstay ? { overstay: true } : {}) }, ['inside'])) throw new Retry();
        await savePoint(tx, cur, { occupancy: Math.max(0, cur.occupancy - v.persons) }, 'exit', op.actor.personId, at, { visit: v.number, persons: v.persons });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(p), visit: v.id, visitNumber: v.number, persons: v.persons, minutes: Math.round((op.at.getTime() - Date.parse(v.enteredAt)) / MIN), overstay, by: supervisor ? 'supervisor' : 'counter' }));
        const { inside: _inside, ...rest } = v;
        return { visit: { ...rest, exitedAt: at, exitedBy: op.actor.personId, ...(overstay ? { overstay: true } : {}) } as AmenityVisit };
      });
    },
  };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Tonsure appointments (AM-8)
  async function takePlaces(tx: HospitalityTx, p: AmenityPoint, day: string, start: string, persons: number, walkIn: boolean, s: AmenitySettings, release = false) {
    const key = p.id + '|' + day + '|' + start;
    const slot = await tx.get('amenitySlots', key);
    const cap = slotCapacity(p, day, s);
    const booked = slot?.booked ?? 0, walkIns = slot?.walkIns ?? 0;
    const next = release ? { booked: walkIn ? booked : Math.max(0, booked - persons), walkIns: walkIn ? Math.max(0, walkIns - persons) : walkIns }
      : { booked: walkIn ? booked : booked + persons, walkIns: walkIn ? walkIns + persons : walkIns };
    if (!release) {
      if (cap.total === 0) throw new Refusal('no_barbers_on_duty', 409, { day });
      if (!walkIn && next.booked > cap.appointments) throw new Refusal('slot_full', 409, { capacity: cap.appointments, booked });
      if (next.booked + next.walkIns > cap.total) throw new Refusal('slot_full', 409, { capacity: cap.total, booked: booked + walkIns });
    }
    if (!slot) { if (await tx.insert('amenitySlots', { key, institution: p.institution, pointId: p.id, day, start, ...next, version: 1 }) === 'duplicate') throw new Retry(); }
    else if (!await tx.update('amenitySlots', key, { version: slot.version }, { ...next, version: slot.version + 1 })) throw new Retry();
    return { ...next, capacity: cap };
  }
  async function saveAppt(tx: HospitalityTx, a: AmenityAppointment, set: Partial<AmenityAppointment>, action: string, by: string, at: string, unset: string[] = []) {
    const next = { ...set, version: a.version + 1, history: [...a.history, entry(by, at, action)] };
    if (!await tx.update('amenityAppointments', a.id, { version: a.version }, next, unset)) throw new Retry();
    return { ...a, ...next } as AmenityAppointment;
  }
  async function apptFor(op: Operation, body: Record<string, unknown>) {
    const a = typeof body.appointment === 'string' && uuidPattern.test(body.appointment) ? await store.get('amenityAppointments', body.appointment) : null;
    if (!a || a.institution !== op.actor.assignment?.institution) return refuse(op, 'appointment_not_found', 404);
    return a;
  }
  const aFacts = (a: Pick<AmenityAppointment, 'id' | 'number' | 'day' | 'start'>) => ({ appointment: a.id, appointmentNumber: a.number, day: a.day, start: a.start });
  // Pre-GCP batch 6 (M14-01): the same booking for the public page (anonymous actor, no walk-in, mobile number required; DS-12).
  // A public pre-booking draws on the same slot places as the counter and is evidenced under the anonymous public actor.
  async function bookTonsure(op: Operation, p: AmenityPoint, place: { id: string; jurisdiction?: string }, s: AmenitySettings, body: Record<string, unknown>, pub = false) {
      const event = (o: Operation, outcome: Parameters<typeof core.event>[1], pl: Parameters<typeof core.event>[2], record?: string, detail?: Parameters<typeof core.event>[4]) =>
        ({ ...core.event(o, outcome, pl, record, detail), ...(pub ? { actorType: 'anonymous' as const } : {}) });
      const today = istDay(op.at), walkIn = pub ? false : flag(body.walkIn), requestKey = requestKeyOf(body);
      const day = walkIn ? today : validDay(body.day) ? body.day : null;
      const nowMin = minutesOf(new Date(op.at.getTime() + 19_800_000).toISOString().slice(11, 16));
      const starts = slotStarts(p, s);
      const start = walkIn ? starts.find(x => minutesOf(x) <= nowMin && nowMin < minutesOf(x) + s.slotMinutes) ?? null : typeof body.start === 'string' && starts.includes(body.start) ? body.start : null;
      const persons = intOf(body.persons), name = text(body.devoteeName, 2, 80), phone = body.phone === undefined || body.phone === '' ? undefined : phoneOf(body.phone);
      const invalid = p.kind !== 'tonsure' ? 'not_a_tonsure_hall' : !requestKey ? 'request_key_required' : !day || day < today || day > addDays(today, s.bookingWindowDays) ? 'invalid_day'
        : !start ? (walkIn ? 'no_slot_now' : 'invalid_slot') : !walkIn && day === today && minutesOf(start) + s.slotMinutes <= nowMin ? 'slot_in_the_past' : persons === null || persons < 1 || persons > s.maxPersonsPerAppointment ? 'invalid_persons'
        : !name ? 'name_required' : phone === null || (pub && !phone) ? 'invalid_phone' : null;
      if (invalid) { if (pub) throw new Refusal(invalid, 400, { field: invalid }); return refuse(op, invalid, 400, place, p.id, { field: invalid }); }
      const print = fingerprint({ p: p.id, day, start, persons, name, walkIn });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const [existing] = await tx.find('amenityAppointments', { institution: p.institution, requestKey });
        if (existing) { replayCheck(existing, print, existing.bookedBy, op.actor.personId); return { appointment: existing, replayed: true }; }
        const cur = await freshPoint(tx, p.id);
        if (cur.status !== 'open') throw new Refusal('point_closed', 409, { status: cur.status });
        const places = await takePlaces(tx, cur, day!, start!, persons!, walkIn, s);
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'ATN');
        const a: AmenityAppointment = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, number, seq, requestKey: requestKey!, fingerprint: print, day: day!, start: start!,
          startsAt: istInstant(day!, start!).toISOString(), persons: persons!, devoteeName: name!, ...(phone ? { phone, phoneMasked: maskPhoneNumber(phone) } : {}), walkIn, status: 'booked', bookedBy: op.actor.personId, bookedAt: at,
          version: 1, history: [entry(op.actor.personId, at, walkIn ? 'walk-in' : 'booked')], ...synthetic(op) };
        if (await tx.insert('amenityAppointments', a) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(p), ...aFacts(a), persons: persons!, walkIn, slotBooked: places.booked, slotWalkIns: places.walkIns, slotCapacity: places.capacity.total, name: redactText(name!), ...(pub ? { channel: 'online' } : {}) }));
        return { appointment: a, replayed: false };
      });
  }
  const tonsure = {
    async book(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.tonsure.book');
      const { p, place, s } = await pointFor(op, body.point, 'counter');
      return bookTonsure(op, p, place, s, body);
    },
    // Check-in at the counter: on the day, from 30 minutes before the slot to the no-show grace after it; to a barber on duty who is not busy; fee if approved.
    async checkIn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.tonsure.checkin');
      const a0 = await apptFor(op, body);
      const { p, place, s } = await pointFor(op, a0.pointId, 'counter');
      const barber = typeof body.barber === 'string' ? body.barber.trim() : '';
      const paid = charge(p, 'person', a0.persons, body, s);
      const t = op.at.getTime(), starts = Date.parse(a0.startsAt);
      const invalid = a0.status !== 'booked' ? 'appointment_not_booked' : t < starts - 30 * MIN ? 'too_early_to_check_in' : t > checkInDeadline(a0, s) ? 'check_in_window_over'
        : !(p.barbers?.[a0.day] ?? []).includes(barber) ? 'barber_not_on_duty' : paid && 'invalid' in paid ? paid.invalid : null;
      if (invalid) return refuse(op, invalid, ['appointment_not_booked', 'too_early_to_check_in', 'check_in_window_over'].includes(invalid) ? 409 : 400, place, a0.id, { field: invalid });
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const a = (await tx.get('amenityAppointments', a0.id))!;
        if (a.status !== 'booked') throw new Refusal('appointment_not_booked', 409);
        if ((await tx.find('amenityAppointments', { pointId: p.id, day: a.day, status: 'checked-in', barber })).length) throw new Refusal('barber_busy', 409);
        // The roster is read inside the transaction (a barber removed meanwhile is refused).
        const cur = await freshPoint(tx, p.id);
        if (!(cur.barbers?.[a.day] ?? []).includes(barber)) throw new Refusal('barber_not_on_duty', 409);
        await savePoint(tx, cur, {}, 'check-in', op.actor.personId, op.at.toISOString(), { appointment: a.number });
        const at = op.at.toISOString();
        const saved = await saveAppt(tx, a, { status: 'checked-in', barber, checkedInAt: at, checkedInBy: op.actor.personId, ...(paid && !('invalid' in paid) ? { fee: paid } : {}) }, 'checked in', op.actor.personId, at);
        await postAmenityFee(tx, saved, saved.fee, 'tonsure_fee', op.actor.personId, op.at, s);
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(p), ...aFacts(a), barber, persons: a.persons, lateMinutes: Math.max(0, Math.round((t - starts) / MIN)), ...(saved.fee ? { feeMinor: saved.fee.amountMinor, mode: saved.fee.mode ?? '' } : {}) }));
        return { appointment: saved };
      });
    },
    // Completion by the barber the appointment was given to (assigned work only).
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.tonsure.complete');
      const a0 = await apptFor(op, body);
      await core.require(op, [P.perform], placeOf(a0), a0.id);
      const place = placeOf(a0);
      await gate(op, await templeOf(a0.institution), place);
      if (a0.barber !== op.actor.personId) return refuse(op, 'not_assigned_barber', 403, place, a0.id);
      if (a0.status !== 'checked-in') return refuse(op, 'appointment_not_checked_in', 409, place, a0.id);
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, a0.institution, 'amenities', ['suspended']);
        const a = (await tx.get('amenityAppointments', a0.id))!;
        if (a.status !== 'checked-in' || a.barber !== op.actor.personId) throw new Refusal('appointment_not_checked_in', 409);
        const at = op.at.toISOString();
        const saved = await saveAppt(tx, a, { status: 'completed', completedAt: at, completedBy: op.actor.personId }, 'completed', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, a.id, { ...aFacts(a), pointCode: a.pointCode, persons: a.persons, minutes: Math.round((op.at.getTime() - Date.parse(a.checkedInAt!)) / MIN) }));
        return { appointment: saved };
      });
    },
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.tonsure.cancel');
      const a0 = await apptFor(op, body);
      const supervisor = can(op, P.supervise, placeOf(a0));
      const { p, place, s } = supervisor ? await pointFor(op, a0.pointId, [P.supervise]) : await pointFor(op, a0.pointId, 'counter');
      const reason = text(body.reason, 5, 200);
      if (a0.status !== 'booked') return refuse(op, 'appointment_not_booked', 409, place, a0.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, a0.id);
      return guarded(op, place, a0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const a = (await tx.get('amenityAppointments', a0.id))!;
        if (a.status !== 'booked') throw new Refusal('appointment_not_booked', 409);
        const cur = await freshPoint(tx, p.id);
        await takePlaces(tx, cur, a.day, a.start, a.persons, a.walkIn, s, true);
        const at = op.at.toISOString();
        const saved = await saveAppt(tx, a, { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason: reason! } }, 'cancelled', op.actor.personId, at);
        await tx.append(event(op, 'allowed', place, a.id, { ...facts(p), ...aFacts(a), persons: a.persons, reason: redactText(reason!) }));
        return { appointment: saved };
      });
    },
  };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Parking (AM-9)
  const vFacts = (v: Pick<AmenityVehicle, 'id' | 'number' | 'vehicleClass' | 'plateMasked'>) => ({ vehicleEntry: v.id, entryNumber: v.number, vehicleClass: v.vehicleClass, plate: v.plateMasked });
  async function passFor(op: Operation, body: Record<string, unknown>) {
    const institution = op.actor.assignment?.institution ?? '';
    const byId = typeof body.pass === 'string' && uuidPattern.test(body.pass) ? await store.get('amenityVehicles', body.pass) : null;
    const num = typeof body.passNumber === 'string' ? body.passNumber.trim().toUpperCase().slice(0, 40) : '';
    const v = byId ?? (num ? (await store.find('amenityVehicles', { institution, number: num }, 1))[0] ?? null : null);
    if (!v || v.institution !== institution) return refuse(op, 'pass_not_found', 404);
    return v;
  }
  async function leave(tx: HospitalityTx, v: AmenityVehicle, by: string, at: Date, s: AmenitySettings) {
    const cur = await freshPoint(tx, v.pointId);
    const overstay = at.getTime() - Date.parse(v.enteredAt) > s.maxStayHours * HOUR;
    if (!await tx.update('amenityVehicles', v.id, { parked: true, version: v.version }, { status: 'exited', exitedAt: at.toISOString(), exitedBy: by, ...(overstay ? { overstay: true } : {}), version: v.version + 1 }, ['parked'])) throw new Retry();
    const classOccupancy = { ...(cur.classOccupancy ?? {}), [v.vehicleClass]: Math.max(0, (cur.classOccupancy?.[v.vehicleClass] ?? 0) - 1) };
    await savePoint(tx, cur, { occupancy: Math.max(0, cur.occupancy - 1), classOccupancy }, 'exit', by, at.toISOString(), { pass: v.number });
    return overstay;
  }
  const parking = {
    async park(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.parking.enter');
      const { p, place, s } = await pointFor(op, body.point, 'counter');
      const vehicleClass = typeof body.vehicleClass === 'string' && p.classes?.[body.vehicleClass] && s.vehicleClasses.includes(body.vehicleClass) ? body.vehicleClass : null;
      const plate = plateOf(body.plate), requestKey = requestKeyOf(body);
      const paid = vehicleClass ? charge(p, vehicleClass, 1, body, s) : null;
      const invalid = p.kind !== 'parking' ? 'not_a_parking_lot' : !requestKey ? 'request_key_required' : !vehicleClass ? 'invalid_vehicle_class' : !plate ? 'invalid_registration' : paid && 'invalid' in paid ? paid.invalid : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const [existing] = await tx.find('amenityVehicles', { institution: p.institution, requestKey });
        if (existing) { if (existing.enteredBy !== op.actor.personId || existing.plate !== plate || existing.pointId !== p.id) throw new Refusal('request_key_reused', 409); return { pass: existing, replayed: true }; }
        const cur = await freshPoint(tx, p.id);
        if (!openNow(cur, op.at)) throw new Refusal('point_closed', 409, { status: cur.status });
        const used = cur.classOccupancy?.[vehicleClass!] ?? 0;
        if (used >= (cur.classes?.[vehicleClass!] ?? 0)) throw new Refusal('parking_full', 409, { vehicleClass: vehicleClass!, capacity: cur.classes?.[vehicleClass!] ?? 0 });
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'APK');
        const v: AmenityVehicle = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, pointCode: p.code, number, seq, requestKey: requestKey!, vehicleClass: vehicleClass!, plate: plate!,
          plateMasked: maskPlate(plate!), parked: true, status: 'parked', enteredAt: at, enteredBy: op.actor.personId, ...(paid && !('invalid' in paid) ? { fee: paid } : {}), version: 1, ...synthetic(op) };
        if (await tx.insert('amenityVehicles', v) === 'duplicate') throw new Refusal('vehicle_already_parked', 409);
        await postAmenityFee(tx, v, v.fee, 'parking_fee', op.actor.personId, op.at, s);
        await savePoint(tx, cur, { occupancy: cur.occupancy + 1, classOccupancy: { ...(cur.classOccupancy ?? {}), [vehicleClass!]: used + 1 } }, 'entry', op.actor.personId, at, { pass: number });
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(p), ...vFacts(v), occupancy: used + 1, capacity: cur.classes?.[vehicleClass!] ?? 0, ...(v.fee ? { feeMinor: v.fee.amountMinor, mode: v.fee.mode ?? '' } : {}) }));
        return { pass: v, replayed: false };
      });
    },
    // Exit against the pass and the registration number (both must match the pass).
    async unpark(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.parking.exit');
      const v0 = await passFor(op, body);
      const { p, place, s } = await pointFor(op, v0.pointId, 'counter');
      if (v0.status !== 'parked') return refuse(op, 'vehicle_not_parked', 409, place, v0.id);
      if (v0.lostPass?.status === 'pending') return refuse(op, 'lost_pass_claim_pending', 409, place, v0.id);
      if (plateOf(body.plate) !== v0.plate) return refuse(op, 'registration_mismatch', 409, place, v0.id, vFacts(v0));
      return guarded(op, place, v0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const v = (await tx.get('amenityVehicles', v0.id))!;
        if (v.status !== 'parked') throw new Refusal('vehicle_not_parked', 409);
        const overstay = await leave(tx, v, op.actor.personId, op.at, s);
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(p), ...vFacts(v), via: 'pass', hours: Math.round((op.at.getTime() - Date.parse(v.enteredAt)) / HOUR * 10) / 10, overstay }));
        return { pass: { ...v, status: 'exited' as const, exitedAt: op.at.toISOString() } };
      });
    },
    // Lost pass: the attendant records the claim with the registration number; a supervisor who did not record it releases the vehicle (AM-9).
    async claimLostPass(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.parking.lost.claim');
      const plate = plateOf(body.plate);
      const { p, place, s } = await pointFor(op, body.point, 'counter');
      const note = text(body.note, 5, 200);
      const v0 = plate ? (await store.find('amenityVehicles', { pointId: p.id, plate, status: 'parked' }, 1))[0] : undefined;
      if (!plate || !note) return refuse(op, !plate ? 'invalid_registration' : 'note_required', 400, place, p.id);
      if (!v0) return refuse(op, 'vehicle_not_parked', 409, place, p.id);
      if (v0.lostPass?.status === 'pending') return refuse(op, 'lost_pass_claim_pending', 409, place, v0.id);
      return guarded(op, place, v0.id, async tx => {
        const v = (await tx.get('amenityVehicles', v0.id))!;
        if (v.status !== 'parked' || v.lostPass?.status === 'pending') throw new Refusal('vehicle_changed_meanwhile', 409);
        const at = op.at.toISOString();
        if (!s.lostPassApproval) {
          await leave(tx, v, op.actor.personId, op.at, s);
          await tx.update('amenityVehicles', v.id, {}, { lostPass: { by: op.actor.personId, at, note: note!, status: 'approved', decidedBy: systemActor, decidedAt: at } });
        } else if (!await tx.update('amenityVehicles', v.id, { version: v.version }, { lostPass: { by: op.actor.personId, at, note: note!, status: 'pending' }, version: v.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, v.id, { ...facts(p), ...vFacts(v), approvalRequired: s.lostPassApproval, note: redactText(note!) }));
        return { pass: (await tx.get('amenityVehicles', v.id))! };
      });
    },
    async decideLostPass(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.parking.lost.decide');
      const v0 = await passFor(op, body);
      const { p, place, s } = await pointFor(op, v0.pointId, [P.supervise, P.decide]);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, note = text(body.note, 5, 250);
      if (v0.lostPass?.status !== 'pending') return refuse(op, 'no_pending_claim', 409, place, v0.id);
      if (v0.lostPass.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, v0.id);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place, v0.id);
      return guarded(op, place, v0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['suspended']);
        const v = (await tx.get('amenityVehicles', v0.id))!;
        if (v.lostPass?.status !== 'pending' || v.status !== 'parked') throw new Refusal('no_pending_claim', 409);
        const at = op.at.toISOString();
        const lostPass = { ...v.lostPass, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at };
        if (!await tx.update('amenityVehicles', v.id, { version: v.version }, { lostPass, version: v.version + 1 })) throw new Retry();
        const overstay = decision === 'approve' ? await leave(tx, { ...v, version: v.version + 1 }, op.actor.personId, op.at, s) : false;
        await tx.append({ ...event(op, 'allowed', place, v.id, { ...facts(p), ...vFacts(v), decision, recordedBy: v.lostPass.by, overstay, note: redactText(note!) }), action: 'amenity.parking.lost.' + decision });
        return { pass: (await tx.get('amenityVehicles', v.id))! };
      });
    },
  };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Vehicle services (AM-10): the temple's own catalogue, approved before it is offered; bookings within daily capacity; completion by the performer.
  async function serviceFor(op: Operation, id: unknown) {
    const sv = typeof id === 'string' && uuidPattern.test(id) ? await store.get('amenityServices', id) : null;
    if (!sv || sv.institution !== op.actor.assignment?.institution) return refuse(op, 'service_not_found', 404);
    return sv;
  }
  async function saveService(tx: HospitalityTx, sv: AmenityService, set: Partial<AmenityService>, action: string, by: string, at: string) {
    const next = { ...set, version: sv.version + 1, history: [...sv.history, entry(by, at, action)] };
    if (!await tx.update('amenityServices', sv.id, { version: sv.version }, next)) throw new Retry();
    return { ...sv, ...next } as AmenityService;
  }
  // Pre-GCP batch 6 (M14-01): the same booking for the public page (anonymous actor; a paid service is paid at the counter when performed).
  async function bookService(op: Operation, sv0: AmenityService, p: AmenityPoint, place: { id: string; jurisdiction?: string }, s: AmenitySettings, body: Record<string, unknown>, pub = false) {
      const event = (o: Operation, outcome: Parameters<typeof core.event>[1], pl: Parameters<typeof core.event>[2], record?: string, detail?: Parameters<typeof core.event>[4]) =>
        ({ ...core.event(o, outcome, pl, record, detail), ...(pub ? { actorType: 'anonymous' as const } : {}) });
      const today = istDay(op.at), day = validDay(body.day) ? body.day : null, requestKey = requestKeyOf(body);
      const vehicleClass = typeof body.vehicleClass === 'string' && sv0.vehicleClasses.includes(body.vehicleClass) ? body.vehicleClass : null;
      const plate = plateOf(body.plate), name = text(body.devoteeName, 2, 80);
      // SH-03: a number is taken only with the devotee's explicit yes to SMS updates, and only where SMS delivery exists.
      const noticePhone = body.phone === undefined || body.phone === '' ? undefined : phoneOf(body.phone);
      const noticeInvalid = noticePhone === undefined ? null : noticePhone === null ? 'invalid_phone' : body.noticeConsent !== true ? 'notice_consent_required' : !options.notices ? 'notices_not_available' : null;
      const paid = sv0.amountMinor > 0 && !pub ? core.parsePayment(body, s.paymentModes as never, sv0.amountMinor) : null;
      const invalid = sv0.status !== 'active' ? 'service_not_offered' : !requestKey ? 'request_key_required' : !day || day < today || day > addDays(today, s.bookingWindowDays) ? 'invalid_day'
        : !vehicleClass ? 'invalid_vehicle_class' : !plate ? 'invalid_registration' : !name ? 'name_required' : paid && 'invalid' in paid ? paid.invalid : noticeInvalid;
      if (invalid) { const st = invalid === 'service_not_offered' || invalid === 'notices_not_available' ? 409 : 400; if (pub) throw new Refusal(invalid, st, { field: invalid }); return refuse(op, invalid, st, place, sv0.id, { field: invalid }); }
      const print = fingerprint({ sv: sv0.id, day, vehicleClass, plate, name, ...(noticePhone ? { noticePhone } : {}) });
      return guarded(op, place, sv0.id, async tx => {
        await activeIn(tx, p.institution, 'amenities');
        const [existing] = await tx.find('amenityServiceBookings', { institution: p.institution, requestKey });
        if (existing) { replayCheck(existing, print, existing.bookedBy, op.actor.personId); return { booking: existing, replayed: true }; }
        const sv = (await tx.get('amenityServices', sv0.id))!;
        if (sv.status !== 'active') throw new Refusal('service_not_offered', 409);
        const key = sv.id + '|' + day, dayDoc = await tx.get('amenityServiceDays', key);
        if ((dayDoc?.booked ?? 0) >= sv.dailyCapacity) throw new Refusal('service_full', 409, { capacity: sv.dailyCapacity });
        if (!dayDoc) { if (await tx.insert('amenityServiceDays', { key, institution: sv.institution, serviceId: sv.id, day: day!, booked: 1, version: 1 }) === 'duplicate') throw new Retry(); }
        else if (!await tx.update('amenityServiceDays', key, { version: dayDoc.version }, { booked: dayDoc.booked + 1, version: dayDoc.version + 1 })) throw new Retry();
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'AVB');
        const consentKey = noticePhone ? await options.notices!.recordConsent(tx, { institution: p.institution, jurisdiction: p.jurisdiction, phone: noticePhone, purposes: ['service-updates'],
          by: op.actor.personId, at, source: (pub ? 'online pre-booking ' : 'amenity counter ') + p.code, ...synthetic(op) }) : undefined;
        const b: AmenityServiceBooking = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, serviceId: sv.id, serviceCode: sv.code, serviceName: sv.name, pointId: p.id, number, seq, requestKey: requestKey!,
          fingerprint: print, day: day!, vehicleClass: vehicleClass!, plateMasked: maskPlate(plate!), devoteeName: name!, status: 'booked',
          ...(paid && !('invalid' in paid) ? { fee: { amountMinor: sv.amountMinor, feeVersion: sv.version, mode: paid.mode, ...(paid.reference ? { reference: paid.reference } : {}) } } : {}),
          ...(consentKey ? { notice: { consentKey, phoneMasked: maskPhoneNumber(noticePhone!) } } : {}), ...(pub && sv0.amountMinor > 0 ? { payAtCounter: true as const } : {}),
          bookedBy: op.actor.personId, bookedAt: at, version: 1, history: [entry(op.actor.personId, at, 'booked')], ...synthetic(op) };
        if (await tx.insert('amenityServiceBookings', b) === 'duplicate') throw new Retry();
        await postAmenityFee(tx, b, b.fee, 'vehicle_service_fee', op.actor.personId, op.at, s);
        await tx.append(event(op, 'allowed', place, b.id, { ...facts(p), booking: b.id, bookingNumber: number, serviceCode: sv.code, day: day!, vehicleClass: vehicleClass!, plate: b.plateMasked, booked: (dayDoc?.booked ?? 0) + 1,
          capacity: sv.dailyCapacity, ...(b.fee ? { feeMinor: b.fee.amountMinor, mode: b.fee.mode ?? '' } : {}), name: redactText(name!), ...(pub ? { channel: 'online', payAtCounter: !!b.payAtCounter } : {}) }));
        return { booking: b, replayed: false };
      });
  }
  async function bookingFor(op: Operation, id: unknown) {
    const b = typeof id === 'string' && uuidPattern.test(id) ? await store.get('amenityServiceBookings', id) : null;
    if (!b || b.institution !== op.actor.assignment?.institution) return refuse(op, 'booking_not_found', 404);
    return b;
  }
  const services = {
    async proposeService(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.propose');
      const { p, place, s } = await pointFor(op, body.point, [P.configure]);
      const requestKey = requestKeyOf(body), code = typeof body.code === 'string' && /^[A-Z0-9][A-Z0-9-]{1,15}$/.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const name = text(body.name, 3, 80), description = text(body.description, 5, 300), reason = text(body.reason, 5, 250);
      const classes = [...new Set((Array.isArray(body.vehicleClasses) ? body.vehicleClasses : typeof body.vehicleClasses === 'string' ? body.vehicleClasses.split(',') : []).map(x => String(x).trim()).filter(Boolean))];
      const duration = intOf(body.durationMinutes), capacity = intOf(body.dailyCapacity);
      const amount = typeof body.amount === 'string' && /^\d{1,5}(\.\d{1,2})?$/.test(body.amount.trim()) ? Math.round(Number(body.amount.trim()) * 100) : body.amount === undefined || body.amount === '' ? 0 : null;
      const invalid = p.kind !== 'vehicle' ? 'not_a_vehicle_desk' : !requestKey ? 'request_key_required' : !code ? 'invalid_service_code' : !name ? 'name_required' : !description ? 'description_required'
        : !classes.length || classes.some(c => !s.vehicleClasses.includes(c)) ? 'invalid_vehicle_classes' : duration === null || duration < 5 || duration > 480 ? 'invalid_duration'
        : capacity === null || capacity < 1 || capacity > s.maxServicesPerDay ? 'invalid_capacity' : amount === null ? 'invalid_amount' : amount > s.maxFeeRupees * 100 ? 'fee_above_limit' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, p.id, { field: invalid });
      return guarded(op, place, p.id, async tx => {
        await activeIn(tx, p.institution, 'amenities', ['not_requested', 'suspended']);
        const [existing] = await tx.find('amenityServices', { institution: p.institution, requestKey });
        if (existing) { if (existing.proposedBy !== op.actor.personId || existing.code !== code) throw new Refusal('request_key_reused', 409); return { service: existing, replayed: true }; }
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, p.institution, 'AVC');
        const auto = !s.serviceApproval;
        const sv: AmenityService = { id: randomUUID(), institution: p.institution, jurisdiction: p.jurisdiction, pointId: p.id, code: code!, number, seq, requestKey: requestKey!, name: name!, description: description!, vehicleClasses: classes,
          durationMinutes: duration!, dailyCapacity: capacity!, amountMinor: amount!, status: auto ? 'active' : 'pending', proposedBy: op.actor.personId, proposedAt: at,
          ...(auto ? { decision: { by: systemActor, at, outcome: 'approved' as const, note: 'AM-10: no independent approval required', approval: 'not-required' as const } } : {}),
          version: 1, history: [entry(op.actor.personId, at, 'proposed')], ...synthetic(op) };
        if (await tx.insert('amenityServices', sv) === 'duplicate') throw new Refusal('service_code_taken', 409);
        await tx.append(event(op, 'allowed', place, sv.id, { ...facts(p), service: sv.id, serviceNumber: number, serviceCode: code!, dailyCapacity: capacity!, amountMinor: amount!, approvalRequired: !auto, name: redactText(name!), reason: redactText(reason!) }));
        return { service: sv, replayed: false };
      });
    },
    async decideService(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.decide');
      const sv0 = typeof body.service === 'string' && uuidPattern.test(body.service) ? await store.get('amenityServices', body.service) : null;
      const place = sv0 ? placeOf(sv0) : null, extra = { initiatorPersonId: sv0?.proposedBy ?? 'none', amountMinor: 0 };
      if (sv0 && sv0.proposedBy === op.actor.personId && can(op, P.approve, place!, { ...extra, initiatorPersonId: sv0.proposedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, sv0.id);
      await core.require(op, [P.approve], place, typeof body.service === 'string' ? body.service.slice(0, 64) : undefined, extra);
      const authority = core.decide(op, P.approve, place!, extra);
      await gate(op, await templeOf(sv0!.institution), place!);
      const decision = body.decision === 'approve' ? 'approved' as const : body.decision === 'return' ? 'returned' as const : null, note = text(body.note, 5, 300);
      if (sv0!.status !== 'pending') return refuse(op, 'service_not_pending', 409, place!, sv0!.id);
      if (!decision || !note) return refuse(op, !decision ? 'invalid_decision' : 'reason_required', 400, place!, sv0!.id);
      return guarded(op, place!, sv0!.id, async tx => {
        await activeIn(tx, sv0!.institution, 'amenities', ['not_requested', 'suspended']);
        const sv = (await tx.get('amenityServices', sv0!.id))!;
        if (sv.status !== 'pending') throw new Refusal('service_not_pending', 409);
        const at = op.at.toISOString();
        const saved = await saveService(tx, sv, { status: decision === 'approved' ? 'active' : 'returned', decision: { by: op.actor.personId, at, outcome: decision, note: note!, approval: 'independent',
          ...(authority?.authorityReference ? { authorityReference: authority.authorityReference } : {}) } }, decision, op.actor.personId, at);
        await tx.append(event(op, 'allowed', place!, sv.id, { service: sv.id, serviceNumber: sv.number, serviceCode: sv.code, outcome: decision, proposedBy: sv.proposedBy, authorityReference: redactText(authority?.authorityReference ?? ''), note: redactText(note!) }));
        return { service: saved };
      });
    },
    async withdrawService(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.withdraw');
      const sv0 = await serviceFor(op, body.service);
      await core.require(op, [P.configure], placeOf(sv0), sv0.id);
      const place = placeOf(sv0), reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, sv0.id);
      if (sv0.status === 'withdrawn') return refuse(op, 'service_withdrawn', 409, place, sv0.id);
      return guarded(op, place, sv0.id, async tx => {
        const sv = (await tx.get('amenityServices', sv0.id))!;
        const saved = await saveService(tx, sv, { status: 'withdrawn' }, 'withdrawn', op.actor.personId, op.at.toISOString());
        await tx.append(event(op, 'allowed', place, sv.id, { service: sv.id, serviceNumber: sv.number, from: sv.status, reason: redactText(reason!) }));
        return { service: saved };
      });
    },
    async book(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.book');
      const sv0 = await serviceFor(op, body.service);
      const { p, place, s } = await pointFor(op, sv0.pointId, 'counter');
      return bookService(op, sv0, p, place, s, body);
    },
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.complete');
      const b0 = await bookingFor(op, body.booking);
      await core.require(op, [P.perform], placeOf(b0), b0.id);
      const place = placeOf(b0);
      await gate(op, await templeOf(b0.institution), place);
      if (b0.status !== 'booked') return refuse(op, 'booking_not_open', 409, place, b0.id);
      if (b0.day !== istDay(op.at)) return refuse(op, 'not_the_booked_day', 409, place, b0.id);
      // M14-01: an online pre-booking of a paid service is paid here, at the fee version in force when it was booked.
      const sv = b0.payAtCounter && !b0.fee ? await store.get('amenityServices', b0.serviceId) : null;
      const s = sv ? (await settingsOf((await templeOf(b0.institution))!)).settings : null;
      const paid = sv && s ? core.parsePayment(body, s.paymentModes as never, sv.amountMinor) : null;
      if (paid && 'invalid' in paid) return refuse(op, paid.invalid, 400, place, b0.id, { field: paid.invalid });
      return guarded(op, place, b0.id, async tx => {
        await activeIn(tx, b0.institution, 'amenities', ['suspended']);
        const b = (await tx.get('amenityServiceBookings', b0.id))!;
        const at = op.at.toISOString();
        const fee = paid && sv ? { amountMinor: sv.amountMinor, feeVersion: sv.version, mode: paid.mode, ...(paid.reference ? { reference: paid.reference } : {}) } : undefined;
        if (!await tx.update('amenityServiceBookings', b.id, { status: 'booked', version: b.version }, { status: 'completed', performer: op.actor.personId, completedAt: at, ...(fee ? { fee } : {}), version: b.version + 1, history: [...b.history, entry(op.actor.personId, at, 'completed')] })) throw new Refusal('booking_not_open', 409);
        if (fee) await postAmenityFee(tx, b, fee, 'vehicle_service_fee', op.actor.personId, op.at, s!);
        await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, serviceCode: b.serviceCode, day: b.day, ...(fee ? { feeMinor: fee.amountMinor, mode: fee.mode ?? '', paidAtCounter: true } : {}) }));
        return { booking: { ...b, status: 'completed' as const, performer: op.actor.personId, completedAt: at, ...(fee ? { fee } : {}) } };
      });
    },
    // Cancellation releases the place; an amount already collected becomes a refund due (M14-02): the income is reversed into refunds payable
    // in the same transaction (only when the fee was posted), and the refund is paid later by `payRefund`.
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.service.cancel');
      const b0 = await bookingFor(op, body.booking);
      const supervisor = can(op, P.supervise, placeOf(b0));
      const { place } = supervisor ? await pointFor(op, b0.pointId, [P.supervise]) : await pointFor(op, b0.pointId, 'counter');
      const reason = text(body.reason, 5, 200);
      if (b0.status !== 'booked') return refuse(op, 'booking_not_open', 409, place, b0.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, b0.id);
      return guarded(op, place, b0.id, async tx => {
        const b = (await tx.get('amenityServiceBookings', b0.id))!;
        const at = op.at.toISOString();
        if (!await tx.update('amenityServiceBookings', b.id, { status: 'booked', version: b.version }, { status: 'cancelled', cancelled: { by: op.actor.personId, at, reason: reason! }, version: b.version + 1,
          history: [...b.history, entry(op.actor.personId, at, 'cancelled')] })) throw new Refusal('booking_not_open', 409);
        const key = b.serviceId + '|' + b.day, dayDoc = await tx.get('amenityServiceDays', key);
        if (dayDoc && !await tx.update('amenityServiceDays', key, { version: dayDoc.version }, { booked: Math.max(0, dayDoc.booked - 1), version: dayDoc.version + 1 })) throw new Retry();
        const due = b.fee?.mode && b.fee.amountMinor > 0 ? b.fee.amountMinor : 0;
        let refund: AmenityServiceBooking['refund'];
        if (due) {
          refund = { status: 'due', amountMinor: due, dueAt: at, attempts: 0 };
          if (!await tx.update('amenityServiceBookings', b.id, { version: b.version + 1 }, { refund, version: b.version + 2 })) throw new Retry();
          const [feeEntry] = await tx.find('amenityJournal', { institution: b.institution, sourceKey: 'amenity-fee|' + b.id });
          if (feeEntry) await postAmenityEntry(tx, b, 'amenity-refund-due|' + b.id, 'refund_due', 'amenityIncome', 'refundsPayable', due, op.actor.personId, op.at);
        }
        const sms = await serviceNotice(tx, b, 'cancelled', 'Booking ' + b.number + ' cancelled', 'Your ' + b.serviceName + ' booking ' + b.number + ' for ' + b.day + ' was cancelled.'
          + (due ? ' A refund of Rs ' + rupees(due) + ' is due; collect it at the counter or it will be paid to the original payment.' : ''));
        await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, serviceCode: b.serviceCode, day: b.day, refundDueMinor: due, reason: redactText(reason!), ...(sms ? { sms } : {}) }));
        return { booking: { ...b, status: 'cancelled' as const, ...(refund ? { refund } : {}) } };
      });
    },
  };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Refund payout for cancelled vehicle services (M14-02, pre-GCP batch 2; AM-10 refundPayoutModes and refundSeparatePayer, demo policy only).
  // Paid by an accounts holder (finance.reconcile) of the temple who did not cancel the booking. Cash and bank are recorded in one transaction;
  // the provider path marks the refund 'requested' (one payer at a time), calls the refund provider outside the transaction with the booking as
  // its idempotency key, and records the outcome. A lost answer leaves 'unknown' and a decline 'failed': both can be retried, and the provider
  // never pays twice for one key. Paying debits refunds payable and credits cash or bank once (source key unique per temple).
  const refundPayer = core.policy.permissions.accounts.record;
  // SH-03: an SMS to the devotee of a booking (only with the consent recorded at booking; suppressed after an unsubscribe). One per change.
  const rupees = (minor: number) => (minor / 100).toFixed(2);
  async function serviceNotice(tx: HospitalityTx, b: AmenityServiceBooking, kind: string, title: string, body: string) {
    if (!b.notice || !options.notices) return undefined;
    return options.notices.queue(tx, { consentKey: b.notice.consentKey, purpose: 'service-updates', module: 'amenities', kind, tag: b.id, title, body, subject: { id: b.id, number: b.number }, ...(b.synthetic ? { synthetic: true } : {}) });
  }
  async function payRefund(session: string, body: Record<string, unknown>) {
    const op = await operation(session, 'amenity.service.refund');
    const b0 = await bookingFor(op, body.booking);
    const place = placeOf(b0);
    await core.require(op, [refundPayer], place, b0.id);
    const s = (await settingsOf((await templeOf(b0.institution))!)).settings;
    const via: 'cash' | 'provider' | 'bank' | null = body.via === 'cash' || body.via === 'provider' || body.via === 'bank' ? body.via : null;
    const reference = typeof body.reference === 'string' && /^[A-Za-z0-9/._-]{4,40}$/.test(body.reference.trim()) ? body.reference.trim() : null;
    if (!via || !s.refundPayoutModes.includes(via)) return refuse(op, 'refund_mode_not_allowed', 400, place, b0.id, { via: String(body.via ?? '').slice(0, 20) });
    if (via === 'bank' && !reference) return refuse(op, 'reference_required', 400, place, b0.id);
    if (!b0.refund) return refuse(op, 'no_refund_due', 409, place, b0.id);
    if (s.refundSeparatePayer && b0.cancelled?.by === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, b0.id);
    if (via === 'provider' && !options.refunds) return refuse(op, 'refund_provider_not_configured', 409, place, b0.id);
    const me = op.actor.personId;
    // Two approvals (finance check, then the Executive Officer) before the first payout attempt at an EO-final temple.
    const gate = options.refundApprovals, twoLevel = !!gate && await gate.required(b0.institution);
    const approve = async (tx: Parameters<Parameters<typeof guarded>[3]>[0], b: AmenityServiceBooking) => !gate || b.refund!.status !== 'due' ? { proceed: true as const }
      : gate.take(tx, me, { module: 'amenity', targetId: b.id, number: b.number, institution: b.institution, jurisdiction: b.jurisdiction, amountMinor: b.refund!.amountMinor }, twoLevel);
    const paidSet = (b: AmenityServiceBooking, at: string, extra: Partial<NonNullable<AmenityServiceBooking['refund']>>) =>
      ({ refund: { ...b.refund!, status: 'paid' as const, via: via as 'cash' | 'provider' | 'bank', paidBy: me, paidAt: at, ...extra }, version: b.version + 1, history: [...b.history, entry(me, at, 'refund paid', { via: via! })] });
    if (via !== 'provider') {
      return guarded(op, place, b0.id, async tx => {
        const b = (await tx.get('amenityServiceBookings', b0.id))!;
        if (b.refund?.status === 'paid') throw new Refusal('refund_already_paid', 409);
        if (!b.refund || !['due', 'failed'].includes(b.refund.status)) throw new Refusal('refund_in_progress', 409, { status: b.refund?.status ?? 'none' });
        const g = await approve(tx, b);
        if (!g.proceed) { await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, stage: 'approval_requested', amountMinor: b.refund.amountMinor })); return { booking: b, awaitingApproval: true }; }
        const at = op.at.toISOString(), set = paidSet(b, at, { ...(reference ? { reference } : {}) });
        if (!await tx.update('amenityServiceBookings', b.id, { version: b.version }, set)) throw new Retry();
        await postAmenityEntry(tx, b, 'amenity-refund-paid|' + b.id, 'refund_paid', 'refundsPayable', via === 'cash' ? 'cash' : 'bank', b.refund.amountMinor, me, op.at, { via: via! });
        const sms = await serviceNotice(tx, b, 'refund_paid', 'Refund paid for ' + b.number, 'Your refund of Rs ' + rupees(b.refund.amountMinor) + ' for booking ' + b.number + ' was paid (' + via + ').');
        await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, via: via!, amountMinor: b.refund.amountMinor, ...(sms ? { sms } : {}) }));
        return { booking: { ...b, ...set } };
      });
    }
    // Provider: claim the refund (one payer at a time), call the provider, record the outcome.
    const claimed = await guarded(op, place, b0.id, async tx => {
      const b = (await tx.get('amenityServiceBookings', b0.id))!;
      if (b.refund?.status === 'paid') throw new Refusal('refund_already_paid', 409);
      if (!b.refund || !['due', 'failed', 'unknown'].includes(b.refund.status)) throw new Refusal('refund_in_progress', 409, { status: b.refund?.status ?? 'none' });
      const g = await approve(tx, b);
      if (!g.proceed) { await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, stage: 'approval_requested', amountMinor: b.refund.amountMinor })); return null; }
      const at = op.at.toISOString();
      const set = { refund: { ...b.refund, status: 'requested' as const, requestedBy: me, attempts: b.refund.attempts + 1 }, version: b.version + 1, history: [...b.history, entry(me, at, 'refund requested')] };
      if (!await tx.update('amenityServiceBookings', b.id, { version: b.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, via: 'provider', stage: 'requested', attempt: set.refund.attempts, amountMinor: b.refund.amountMinor }));
      return { ...b, ...set };
    });
    if (!claimed) return { booking: (await store.get('amenityServiceBookings', b0.id))!, awaitingApproval: true };
    let outcome: { status: 'refunded'; providerRef: string } | { status: 'declined'; error: string } | { status: 'unknown' };
    try { outcome = await options.refunds!.refund({ key: 'amenity-refund|' + claimed.id, orderId: claimed.id, institution: claimed.institution, amountMinor: claimed.refund!.amountMinor, currency: 'INR' }); }
    catch { outcome = { status: 'unknown' }; }
    return guarded({ ...op, at: new Date(op.at.getTime()) }, place, b0.id, async tx => {
      const b = (await tx.get('amenityServiceBookings', b0.id))!;
      if (b.refund?.status !== 'requested') throw new Refusal('refund_in_progress', 409, { status: b.refund?.status ?? 'none' });
      const at = op.at.toISOString();
      if (outcome.status === 'refunded') {
        const set = paidSet(b, at, { providerRef: outcome.providerRef });
        if (!await tx.update('amenityServiceBookings', b.id, { version: b.version }, set)) throw new Retry();
        await postAmenityEntry(tx, b, 'amenity-refund-paid|' + b.id, 'refund_paid', 'refundsPayable', 'bank', b.refund.amountMinor, me, op.at, { via: 'provider', providerRef: outcome.providerRef });
        const sms = await serviceNotice(tx, b, 'refund_paid', 'Refund paid for ' + b.number, 'Your refund of Rs ' + rupees(b.refund.amountMinor) + ' for booking ' + b.number + ' was sent to the original payment.');
        await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, via: 'provider', stage: 'paid', providerRef: outcome.providerRef, amountMinor: b.refund.amountMinor, ...(sms ? { sms } : {}) }));
        return { booking: { ...b, ...set } };
      }
      const status = outcome.status === 'declined' ? 'failed' as const : 'unknown' as const;
      const set = { refund: { ...b.refund, status, lastError: outcome.status === 'declined' ? outcome.error : 'provider_response_lost' }, version: b.version + 1, history: [...b.history, entry(me, at, 'refund ' + status)] };
      if (!await tx.update('amenityServiceBookings', b.id, { version: b.version }, set)) throw new Retry();
      await tx.append(event(op, 'allowed', place, b.id, { booking: b.id, bookingNumber: b.number, via: 'provider', stage: status, error: set.refund.lastError!, amountMinor: b.refund.amountMinor }));
      return { booking: { ...b, ...set } };
    });
  }
  // Refunds due and paid for one temple, and the reconciliation of refunds payable in the amenity journal against the open refunds.
  async function refundLedger(institution: string) {
    const [bookings, journal] = await Promise.all([store.find('amenityServiceBookings', { institution }, 20000), store.find('amenityJournal', { institution }, 50000)]);
    const withRefund = bookings.filter(b => b.refund);
    const open = withRefund.filter(b => b.refund!.status !== 'paid');
    const payable = journal.flatMap(e => e.lines).filter(l => l.account === amenityAccounts.refundsPayable.code).reduce((s, l) => s + l.creditMinor - l.debitMinor, 0);
    const posted = new Set(journal.filter(e => e.kind === 'refund_due').map(e => e.refs.source));
    const openPosted = open.filter(b => posted.has(b.id)).reduce((s, b) => s + b.refund!.amountMinor, 0);
    return { open: open.map(b => ({ id: b.id, number: b.number, amountMinor: b.refund!.amountMinor, status: b.refund!.status, cancelledBy: b.cancelled?.by ?? '', dueAt: b.refund!.dueAt })),
      paid: withRefund.filter(b => b.refund!.status === 'paid').length, payableMinor: payable, openPostedMinor: openPosted, reconciled: payable === openPosted };
  }

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Routes and shuttle information (AM-11): drafted by the executive officer, published by a different person; a revision supersedes.
  const routes = {
    async draft(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.route.draft');
      const { temple, place } = await core.ownTemple(op, [P.configure]);
      await gate(op, temple, place);
      const requestKey = requestKeyOf(body), code = typeof body.code === 'string' && /^[A-Z0-9][A-Z0-9-]{1,15}$/.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const kind = typeof body.kind === 'string' && routeKindLabels.some(([k]) => k === body.kind) ? body.kind : null;
      const name = text(body.name, 3, 80), from = text(body.from, 2, 80), to = text(body.to, 2, 80), notes = text(body.notes ?? '', 0, 400) ?? '';
      const waypoints = lines(body.waypoints, 30), departures = [...new Set(lines(body.departures, 200).map(x => x.slice(0, 5)))].sort();
      const facilities = [...new Set((Array.isArray(body.facilities) ? body.facilities : typeof body.facilities === 'string' ? body.facilities.split(',') : []).map(x => String(x).trim()).filter(Boolean))];
      const km = typeof body.distanceKm === 'string' && /^\d{1,4}(\.\d)?$/.test(body.distanceKm.trim()) ? Number(body.distanceKm.trim()) : typeof body.distanceKm === 'number' ? body.distanceKm : undefined;
      const invalid = !requestKey ? 'request_key_required' : !code ? 'invalid_route_code' : !kind ? 'invalid_route_kind' : !name ? 'name_required' : !from || !to ? 'route_ends_required'
        : facilities.some(f => !facilityLabels.some(([k]) => k === f)) ? 'invalid_facilities' : departures.some(t => !timePattern.test(t)) ? 'invalid_departures' : kind === 'shuttle' && !departures.length ? 'departures_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'amenities', ['not_requested', 'suspended']);
        const [existing] = await tx.find('amenityRoutes', { institution: temple.id, requestKey });
        if (existing) { if (existing.draftedBy !== op.actor.personId || existing.code !== code) throw new Refusal('request_key_reused', 409); return { route: existing, replayed: true }; }
        const all = await tx.find('amenityRoutes', { institution: temple.id, code });
        if (all.some(r => r.status === 'draft')) throw new Refusal('route_draft_exists', 409);
        const at = op.at.toISOString(), { seq, number } = await numberFor(tx, temple.id, 'ART');
        const r: AmenityRoute = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, number, seq, requestKey: requestKey!, revision: all.reduce((m, x) => Math.max(m, x.revision), 0) + 1, kind: kind!,
          name: name!, from: from!, to: to!, waypoints, ...(km !== undefined ? { distanceKm: km } : {}), stepFree: flag(body.stepFree), facilities, departures, notes, status: 'draft', draftedBy: op.actor.personId, draftedAt: at,
          version: 1, history: [entry(op.actor.personId, at, 'drafted')], ...synthetic(op) };
        if (await tx.insert('amenityRoutes', r) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { route: r.id, routeNumber: number, routeCode: code!, revision: r.revision, kind: kind!, stepFree: r.stepFree, waypoints: waypoints.length, departures: departures.length }));
        return { route: r, replayed: false };
      });
    },
    async publish(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.route.publish');
      const r0 = typeof body.route === 'string' && uuidPattern.test(body.route) ? await store.get('amenityRoutes', body.route) : null;
      const place = r0 ? placeOf(r0) : null, extra = { initiatorPersonId: r0?.draftedBy ?? 'none', amountMinor: 0 };
      // The drafter holding publishing power is told why (AM-11 independent publication) rather than a bare denial.
      if (r0 && r0.draftedBy === op.actor.personId && P.publish.some(x => can(op, x, place!, { ...extra, initiatorPersonId: r0.draftedBy + ':other' }))
        && (await settingsOf(await templeOf(r0.institution))).settings.independentPublish) return refuse(op, 'self_review_refused', 403, place!, r0.id);
      await core.require(op, [...P.publish], place, typeof body.route === 'string' ? body.route.slice(0, 64) : undefined, extra);
      const s = (await gate(op, await templeOf(r0!.institution), place!)).settings;
      if (s.independentPublish && r0!.draftedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place!, r0!.id);
      if (r0!.status !== 'draft') return refuse(op, 'route_not_draft', 409, place!, r0!.id);
      return guarded(op, place!, r0!.id, async tx => {
        await activeIn(tx, r0!.institution, 'amenities', ['not_requested', 'suspended']);
        const r = (await tx.get('amenityRoutes', r0!.id))!;
        if (r.status !== 'draft') throw new Refusal('route_not_draft', 409);
        const at = op.at.toISOString();
        const [prev] = await tx.find('amenityRoutes', { institution: r.institution, code: r.code, current: true });
        if (prev && !await tx.update('amenityRoutes', prev.id, { current: true }, { status: 'superseded', version: prev.version + 1 }, ['current'])) throw new Retry();
        if (!await tx.update('amenityRoutes', r.id, { status: 'draft', version: r.version }, { status: 'published', current: true, publishedBy: op.actor.personId, publishedAt: at, version: r.version + 1,
          history: [...r.history, entry(op.actor.personId, at, 'published')] })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, r.id, { route: r.id, routeNumber: r.number, routeCode: r.code, revision: r.revision, draftedBy: r.draftedBy, ...(prev ? { supersedes: prev.number } : {}) }));
        return { route: { ...r, status: 'published' as const, current: true as const, publishedBy: op.actor.personId, publishedAt: at } };
      });
    },
    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'amenity.route.withdraw');
      const r0 = typeof body.route === 'string' && uuidPattern.test(body.route) ? await store.get('amenityRoutes', body.route) : null;
      await core.require(op, [P.configure, ...P.publish], r0 ? placeOf(r0) : null, typeof body.route === 'string' ? body.route.slice(0, 64) : undefined, { initiatorPersonId: 'read-only:' + op.actor.personId, amountMinor: 0 });
      const place = placeOf(r0!), reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, r0!.id);
      if (r0!.status !== 'published' && r0!.status !== 'draft') return refuse(op, 'route_not_current', 409, place, r0!.id);
      return guarded(op, place, r0!.id, async tx => {
        const r = (await tx.get('amenityRoutes', r0!.id))!;
        const at = op.at.toISOString();
        if (!await tx.update('amenityRoutes', r.id, { version: r.version }, { status: 'withdrawn', withdrawn: { by: op.actor.personId, at, reason: reason! }, version: r.version + 1 }, ['current'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, r.id, { route: r.id, routeNumber: r.number, routeCode: r.code, from: r.status, reason: redactText(reason!) }));
        return { route: { ...r, status: 'withdrawn' as const } };
      });
    },
  };

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Reads
  // Festival shuttles and accessible routes from approved or live festival plans that have not ended (Festival Control, module 13; read only).
  async function festivalTransport(institution: string, at: Date) {
    const today = istDay(at);
    const festivals = (await store.find('festivals', { institution, status: ['approved', 'live'] }, 50)).filter(f => f.endDay >= today);
    return festivals.map(f => ({ festival: f.name, number: f.number, startDay: f.startDay, endDay: f.endDay, status: f.status,
      shuttles: f.shuttles.map(x => ({ code: x.code, name: x.name, stops: x.stops, departures: x.departures, capacity: x.capacity, accessible: x.accessible })),
      routes: f.routes.map(x => ({ code: x.code, name: x.name, from: x.from, to: x.to, stepFree: x.stepFree, wheelchairs: x.wheelchairs, assistancePoint: x.assistancePoint })) }));
  }
  const band = (occupancy: number, capacity: number) => occupancy >= capacity ? 'full' : occupancy * 100 >= capacity * 80 ? 'filling' : 'available';
  async function pointSummary(p: AmenityPoint, at: Date, s: AmenitySettings) {
    const today = istDay(at);
    const base = { id: p.id, number: p.number, code: p.code, kind: p.kind, name: p.name, location: p.location, station: p.station, capacity: p.capacity, classes: p.classes ?? null, classOccupancy: p.classOccupancy ?? null,
      occupancy: p.occupancy, status: p.status, openNow: openNow(p, at), opens: p.opens, closes: p.closes, accessible: p.accessible, audience: p.audience, fees: p.fees, feeProposal: p.feeProposal ?? null,
      custodian: p.custodian ?? null, version: p.version, barbersToday: p.barbers?.[today] ?? [] };
    if (isDeposit(p.kind)) {
      const [held, unclaimed, open] = await Promise.all([store.find('amenityDeposits', { pointId: p.id, status: 'held' }, 20000), store.find('amenityDeposits', { pointId: p.id, status: 'unclaimed' }, 20000),
        store.find('amenityHandovers', { pointId: p.id, open: true }, 5)]);
      return { ...base, held: held.length, unclaimed: unclaimed.length, lostPending: [...held, ...unclaimed].filter(d => d.lostClaim?.status === 'pending').length, disposalPending: unclaimed.filter(d => d.disposal?.status === 'proposed').length, locked: held.filter(d => d.locked).length,
        handover: open[0] ? { id: open[0].id, number: open[0].number, status: open[0].status } : null };
    }
    if (isVisit(p.kind)) {
      const inside = await store.find('amenityVisits', { pointId: p.id, inside: true }, 5000);
      return { ...base, inside: inside.length, overstays: inside.filter(v => Date.parse(v.dueAt) < at.getTime()).length };
    }
    if (p.kind === 'tonsure') {
      const appts = await store.find('amenityAppointments', { pointId: p.id, day: today }, 5000);
      return { ...base, today: { booked: appts.filter(a => a.status === 'booked').length, checkedIn: appts.filter(a => a.status === 'checked-in').length, completed: appts.filter(a => a.status === 'completed').length,
        noShow: appts.filter(a => a.status === 'no-show').length, capacityPerSlot: slotCapacity(p, today, s) } };
    }
    if (p.kind === 'parking') {
      const parked = await store.find('amenityVehicles', { pointId: p.id, status: 'parked' }, 20000);
      return { ...base, parked: parked.length, lostPassPending: parked.filter(v => v.lostPass?.status === 'pending').length, overstays: parked.filter(v => at.getTime() - Date.parse(v.enteredAt) > s.maxStayHours * HOUR).length };
    }
    const servicesOf = await store.find('amenityServices', { pointId: p.id }, 200);
    return { ...base, services: servicesOf.length, offered: servicesOf.filter(x => x.status === 'active').length };
  }
  // Collections of the day at a point, by mode, from the records themselves (AM-1 reconciliation per point and day).
  function collections(records: { fee?: { amountMinor: number; mode?: string }; at: string }[], day: string) {
    const out: Record<string, { count: number; amountMinor: number }> = {};
    for (const r of records) if (r.fee && istDay(new Date(r.at)) === day) { const k = r.fee.mode ?? 'none'; out[k] = { count: (out[k]?.count ?? 0) + 1, amountMinor: (out[k]?.amountMinor ?? 0) + r.fee.amountMinor }; }
    return out;
  }

  const reads = {
    // ---- The amenities board: readers see every point; counter attendants the points of their station; barbers and priests their work. ----
    async overview(session: string) {
      const op = await operation(session, 'amenity.overview.read');
      const { temple, place } = await myTemple(op);
      const isFull = full(op, place);
      const [all, module] = await Promise.all([store.find('amenityPoints', { institution: temple.id }, 500), core.moduleOf(temple.id, 'amenities')]);
      const mine = all.filter(p => atCounter(op, p));
      const performer = can(op, P.perform, place);
      if (!isFull && !mine.length && !performer) return refuse(op, ctx.core.reasonFor(op, [...P.read, P.operate, P.perform], place), 403, place, temple.id);
      const eff = await settingsOf(temple), s = eff.settings;
      const shown = isFull ? all : mine;
      const points = await Promise.all(shown.filter(p => p.status !== 'retired' || isFull).sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code)).map(p => pointSummary(p, op.at, s)));
      const today = istDay(op.at), me = op.actor.personId;
      const work = performer ? {
        tonsure: (await store.find('amenityAppointments', { institution: temple.id, day: today, status: 'checked-in', barber: me }, 200)).map(a => ({ id: a.id, number: a.number, start: a.start, persons: a.persons, pointCode: a.pointCode })),
        vehicle: (await store.find('amenityServiceBookings', { institution: temple.id, day: today, status: 'booked' }, 500)).map(b => ({ id: b.id, number: b.number, serviceName: b.serviceName, vehicleClass: b.vehicleClass, plate: b.plateMasked })),
      } : null;
      const [servicesAll, routesAll] = isFull ? await Promise.all([store.find('amenityServices', { institution: temple.id }, 500), store.find('amenityRoutes', { institution: temple.id }, 1000)]) : [[], []];
      await store.record(event(op, 'allowed', place, temple.id, { mode: isFull ? 'temple' : mine.length ? 'counter' : 'performer', points: points.length }));
      return { mode: isFull ? 'temple' as const : mine.length ? 'counter' as const : 'performer' as const, temple, place, today, personId: me, points, work,
        services: servicesAll.sort((a, b) => a.code.localeCompare(b.code)), routes: routesAll.filter(r => r.status === 'draft' || r.status === 'published').sort((a, b) => a.code.localeCompare(b.code) || b.revision - a.revision),
        festivalTransport: isFull ? await festivalTransport(temple.id, op.at) : [], settings: s, sources: eff.sources, productionReady: eff.productionReady, moduleState: module.state,
        can: { configure: can(op, P.configure, place), supervise: can(op, P.supervise, place), decide: can(op, P.decide, place), fee: can(op, P.fee, place, readAs(op)), approve: can(op, P.approve, place, readAs(op)),
          publish: P.publish.some(x => can(op, x, place, readAs(op))), perform: performer, read: isFull } };
    },
    // Choices for drawers: attendants (per station), performers.
    async choices(session: string) {
      const op = await operation(session, 'amenity.people.read');
      const { temple, place } = await myTemple(op);
      if (!(can(op, P.supervise, place) || can(op, P.configure, place))) return { attendants: [], performers: [], supervisors: [] };
      return people(temple, op.at);
    },
    // ---- One point with its records, the day's collections and (for readers) the audit trail of the point and its records. ----
    async point(session: string, id: string, opts: { issued?: string | null; day?: string | null } = {}) {
      const op = await operation(session, 'amenity.point.read');
      const p = uuidPattern.test(id) ? await store.get('amenityPoints', id) : null;
      const place = p ? placeOf(p) : null;
      const isFull = !!place && full(op, place), counterHere = !!p && atCounter(op, p), performer = !!place && can(op, P.perform, place) && (p!.kind === 'tonsure' || p!.kind === 'vehicle');
      if (!p || !(isFull || counterHere || performer)) return refuse(op, place ? ctx.core.reasonFor(op, [...P.read, P.operate], place) : 'point_not_found', place ? 403 : 404, place ?? undefined, place ? p!.id : undefined);
      const temple = await templeOf(p.institution), eff = await settingsOf(temple), s = eff.settings, today = istDay(op.at);
      const day = opts.day && validDay(opts.day) ? opts.day : today;
      const summary = await pointSummary(p, op.at, s);
      const blind = !isFull && counterHere && s.blindCount && !custodian(op, p);
      const [deposits, handovers, visitsAll, appointments, slots, vehicles, servicesOf, bookings] = await Promise.all([
        isDeposit(p.kind) ? store.find('amenityDeposits', { pointId: p.id }, 20000) : [], isDeposit(p.kind) ? store.find('amenityHandovers', { pointId: p.id }, 500) : [],
        isVisit(p.kind) ? store.find('amenityVisits', { pointId: p.id }, 20000) : [], p.kind === 'tonsure' ? store.find('amenityAppointments', { pointId: p.id, day }, 5000) : [],
        p.kind === 'tonsure' ? store.find('amenitySlots', { pointId: p.id, day }, 200) : [], p.kind === 'parking' ? store.find('amenityVehicles', { pointId: p.id }, 20000) : [],
        p.kind === 'vehicle' ? store.find('amenityServices', { pointId: p.id }, 200) : [], p.kind === 'vehicle' ? store.find('amenityServiceBookings', { pointId: p.id }, 5000) : []]);
      const recent = (at: string) => op.at.getTime() - Date.parse(at) < 2 * 86_400_000;
      const issued = opts.issued ? deposits.find(d => d.id === opts.issued && d.depositedBy === op.actor.personId && op.at.getTime() - Date.parse(d.depositedAt) <= s.issuedViewMinutes * MIN) : undefined;
      const ids = new Set<string>([p.id, ...deposits.map(x => x.id), ...handovers.map(x => x.id), ...visitsAll.filter(v => recent(v.enteredAt)).map(x => x.id), ...appointments.map(x => x.id),
        ...vehicles.filter(v => recent(v.enteredAt)).map(x => x.id), ...servicesOf.map(x => x.id), ...bookings.map(x => x.id)]);
      const events = isFull ? (await lineageEvents(p.institution, ids))?.slice(-400) ?? null : null;
      const pending = handovers.find(h => h.status === 'pending');
      const showPlate = (v: AmenityVehicle) => ({ ...v, plate: counterHere && v.status === 'parked' ? v.plate : undefined });
      await store.record(event(op, 'allowed', place!, p.id, { ...facts(p), mode: isFull ? 'temple' : counterHere ? 'counter' : 'performer', blind }));
      return { mode: isFull ? 'temple' as const : counterHere ? 'counter' as const : 'performer' as const, point: summary, raw: p, personId: op.actor.personId, assignmentId: op.actor.assignment?.id ?? '', day, today,
        custodian: custodian(op, p), blind, settings: s, sources: eff.sources,
        deposits: blind ? [] : deposits.filter(d => d.status === 'held' || d.status === 'unclaimed' || recent(d.depositedAt) || d.lostClaim?.status === 'pending' || d.disposal?.status === 'proposed').sort((a, b) => b.seq - a.seq),
        issued: issued ? { deposit: issued.id, token: issued.token, checkCode: checkCode(issued.id, s.checkCodeDigits) } : null,
        handovers: handovers.sort((a, b) => b.seq - a.seq).slice(0, 50).map(h => blind && h.status === 'pending' ? { ...h, expected: -1, heldTokens: [], outgoingCount: -1 } : h),
        pendingHandover: pending ? { id: pending.id, number: pending.number, from: pending.from.personId, mine: pending.from.personId === op.actor.personId } : null,
        visits: visitsAll.filter(v => v.inside || recent(v.enteredAt)).sort((a, b) => b.seq - a.seq),
        appointments: appointments.sort((a, b) => a.start.localeCompare(b.start) || a.seq - b.seq).map(a => ({ ...a, phone: undefined })),
        slots: p.kind === 'tonsure' ? slotStarts(p, s).map(start => { const x = slots.find(y => y.start === start); const cap = slotCapacity(p, day, s); return { start, booked: x?.booked ?? 0, walkIns: x?.walkIns ?? 0, ...cap }; }) : [],
        vehicles: vehicles.filter(v => v.status === 'parked' || recent(v.enteredAt)).sort((a, b) => b.seq - a.seq).map(showPlate),
        services: servicesOf.sort((a, b) => a.code.localeCompare(b.code)), bookings: bookings.filter(b => b.day >= addDays(today, -1)).sort((a, b) => a.day.localeCompare(b.day) || a.seq - b.seq),
        collections: collections([...deposits.map(d => ({ fee: d.fee, at: d.depositedAt })), ...visitsAll.map(v => ({ fee: v.fee, at: v.enteredAt })), ...appointments.map(a => ({ fee: a.fee, at: a.checkedInAt ?? a.bookedAt })),
          ...vehicles.map(v => ({ fee: v.fee, at: v.enteredAt })), ...bookings.map(b => ({ fee: b.fee, at: b.bookedAt }))], today),
        events, can: { configure: can(op, P.configure, place!), supervise: can(op, P.supervise, place!), decide: can(op, P.decide, place!), fee: can(op, P.fee, place!, readAs(op)), approve: can(op, P.approve, place!, readAs(op)), perform: performer } };
    },
    // ---- Public amenities page (AM-11): open points (how full, where allowed), approved fees, published routes, festival transport. No names. ----
    async publicView(templeCode: string) {
      const temple = options.registry.byCode ? await options.registry.byCode(templeCode) : null;
      if (!temple) return null;
      const eff = await settingsOf(temple), s = eff.settings, at = core.clock();
      const module = await core.moduleOf(temple.id, 'amenities');
      if (module.state !== 'active' || !s.publicPage || (ctx.production && !eff.productionReady)) return { temple: { name: temple.name, code: temple.registryCode }, open: false as const, points: [], routes: [], festivals: [] };
      const points = (await store.find('amenityPoints', { institution: temple.id }, 500)).filter(p => p.status === 'open');
      const published = (await store.find('amenityRoutes', { institution: temple.id, current: true }, 500)).filter(r => r.status === 'published');
      return { temple: { name: temple.name, code: temple.registryCode }, open: true as const, at: at.toISOString(),
        points: points.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name)).map(p => ({ kind: p.kind, name: p.name, location: p.location, opens: p.opens, closes: p.closes, openNow: openNow(p, at), accessible: p.accessible,
          audience: p.audience, fees: [...new Set(p.fees.map(f => f.unit))].map(u => { const f = p.fees.filter(x => x.unit === u).sort((a, b) => b.version - a.version)[0]; return { unit: u, amountMinor: f.amountMinor }; }),
          ...(s.publicOccupancy ? p.kind === 'parking' ? { free: Object.fromEntries(Object.entries(p.classes ?? {}).map(([k, n]) => [k, Math.max(0, n - (p.classOccupancy?.[k] ?? 0))])) }
            : p.kind === 'vehicle' || p.kind === 'tonsure' ? {} : { band: band(p.occupancy, p.capacity) } : {}) })),
        routes: published.sort((a, b) => a.code.localeCompare(b.code)).map(r => ({ code: r.code, kind: r.kind, name: r.name, from: r.from, to: r.to, waypoints: r.waypoints, distanceKm: r.distanceKm ?? null, stepFree: r.stepFree,
          facilities: r.facilities, departures: r.departures, notes: r.notes, revision: r.revision, publishedAt: r.publishedAt ?? null })),
        festivals: s.showFestivalTransport ? (await festivalTransport(temple.id, at)).map(({ number: _n, ...f }) => f) : [] };
    },
    // ---- Ministry (AM-12): counts per temple in scope, read only; no tokens, registration numbers, devotee or staff names. ----
    async ministryView(session: string) {
      const op = await operation(session, 'amenity.oversight.read');
      const { scope, temples } = await ministryTemples(op);
      const rows = await Promise.all(temples.map(async t => ({ temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, ...(await ministryFigures(t, op.at)) })));
      await store.record(event(op, 'allowed', undefined, op.actor.assignment!.institution, { stateScope: scope.stateScope, ...(scope.jurisdiction ? { scopeJurisdiction: scope.jurisdiction } : {}), temples: rows.length }));
      const a = op.actor.assignment!;
      return { scope, today: istDay(op.at), rows, pending: amenityPending, personId: op.actor.personId, canPropose: grantedPermissions(a).includes('registry.propose'), canDecide: grantedPermissions(a).includes('registry.approve') };
    },
    async ministryTemple(session: string, templeId: string) {
      const op = await operation(session, 'amenity.oversight.temple.read');
      const { scope, temples } = await ministryTemples(op);
      const t = temples.find(x => x.id === templeId);
      if (!t) return refuse(op, 'permission_denied', 403, undefined, undefined, { scope: scope.stateScope + (scope.jurisdiction ? '|' + scope.jurisdiction : ''), refDigest: fingerprint({ templeId }).slice(0, 16) });
      const eff = await settingsOf(t), s = eff.settings;
      const points = await store.find('amenityPoints', { institution: t.id }, 500);
      const per = await Promise.all(points.sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code)).map(async p => {
        const x = await pointSummary(p, op.at, s) as Record<string, unknown>;
        return { number: p.number, code: p.code, kind: p.kind, name: p.name, status: p.status, capacity: p.capacity, occupancy: p.occupancy, held: x.held ?? null, unclaimed: x.unclaimed ?? null, lostPending: x.lostPending ?? null,
          inside: x.inside ?? null, overstays: x.overstays ?? null, parked: x.parked ?? null, today: x.today ? { booked: (x.today as Record<string, number>).booked, completed: (x.today as Record<string, number>).completed, noShow: (x.today as Record<string, number>).noShow } : null,
          fees: p.fees.length, custodian: s.ministryShowsNames ? p.custodian?.personId ?? null : null };
      }));
      await store.record(event(op, 'allowed', { id: t.id, jurisdiction: t.jurisdiction }, t.id, { points: points.length }));
      return { temple: { id: t.id, name: t.name, jurisdiction: t.jurisdiction, registryCode: t.registryCode, ...itmsIdentity(t) }, today: istDay(op.at), sources: eff.sources, points: per };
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
    const eff = await settingsOf(t), s = eff.settings, today = istDay(at), since = new Date(at.getTime() - s.ministryWindowDays * 86_400_000).toISOString();
    const [module, change, points, deposits, handovers, appts, vehicles, bookings, inside] = await Promise.all([core.moduleOf(t.id, 'amenities'), store.find('changes', { templeId: t.id, module: 'amenities', status: 'pending' }, 1),
      store.find('amenityPoints', { institution: t.id }, 500), store.find('amenityDeposits', { institution: t.id }, 50000), store.find('amenityHandovers', { institution: t.id }, 5000),
      store.find('amenityAppointments', { institution: t.id }, 50000), store.find('amenityVehicles', { institution: t.id }, 50000), store.find('amenityServiceBookings', { institution: t.id }, 50000),
      store.find('amenityVisits', { institution: t.id, inside: true }, 50000)]);
    const inWindow = (iso?: string) => !!iso && iso >= since;
    return { module: module.state, pendingChange: change[0] ?? null, window: s.ministryWindowDays, rulesMissing: eff.missing, points: points.filter(p => p.status !== 'retired').length, open: points.filter(p => p.status === 'open').length,
      held: deposits.filter(d => d.status === 'held').length, unclaimed: deposits.filter(d => d.status === 'unclaimed').length, disposed: deposits.filter(d => d.status === 'disposed' && inWindow(d.disposal?.decidedAt)).length,
      lostReleases: deposits.filter(d => d.status === 'released' && inWindow(d.returned?.at)).length, lostPending: deposits.filter(d => d.lostClaim?.status === 'pending').length,
      sealsBroken: deposits.filter(d => d.sealBroken && inWindow(d.returned?.at)).length, locked: deposits.filter(d => d.locked && (d.status === 'held' || d.status === 'unclaimed')).length,
      handoverDisputes: handovers.filter(h => h.status === 'disputed').length, inside: inside.reduce((n, v) => n + v.persons, 0), visitOverstays: inside.filter(v => Date.parse(v.dueAt) < at.getTime()).length,
      tonsureToday: appts.filter(a => a.day === today && a.status !== 'cancelled').length, tonsureCompleted: appts.filter(a => a.status === 'completed' && inWindow(a.completedAt)).length,
      noShows: appts.filter(a => a.status === 'no-show' && a.day >= since.slice(0, 10)).length, parked: vehicles.filter(v => v.status === 'parked').length,
      parkingOverstays: vehicles.filter(v => v.status === 'parked' && at.getTime() - Date.parse(v.enteredAt) > s.maxStayHours * HOUR).length,
      vehicleServices: bookings.filter(b => b.status === 'completed' && inWindow(b.completedAt)).length };
  }

  // ---------------------------------------------------------------------------------------------------------------------------------------
  // Sweep: unclaimed deposits (src/amenities.ts), tonsure no-shows, contact and registration erasure (AM-8, AM-9), overstay flags.
  async function sweep(sweepDeposits: (at: Date) => Promise<{ unclaimed: number }>, limit = 500) {
    const at = core.clock(), iso = at.toISOString();
    const settings = new Map<string, AmenitySettings>();
    const sOf = async (institution: string) => {
      const t = await templeOf(institution);
      if (!t) return null;
      const k = t.stateScope + '|' + t.jurisdiction;
      if (!settings.has(k)) settings.set(k, (await settingsOf(t)).settings);
      return settings.get(k)!;
    };
    const deposits = await sweepDeposits(at);
    let noShows = 0, contactsErased = 0, platesErased = 0, overstays = 0;
    const tx1 = <T>(run: (tx: HospitalityTx) => Promise<T>) => store.transact(run).catch(error => { if (error instanceof Retry) return null; throw error; });
    for (const a of await store.find('amenityAppointments', { status: 'booked' }, 20000)) {
      if (noShows >= limit) break;
      const s = await sOf(a.institution);
      if (!s || at.getTime() <= checkInDeadline(a, s)) continue;
      if (await tx1(async tx => {
        const cur = await tx.get('amenityAppointments', a.id);
        if (!cur || cur.status !== 'booked') return false;
        await saveAppt(tx, cur, { status: 'no-show' }, 'no-show', systemActor, iso);
        await tx.append(systemEvent('amenity.tonsure.noshow', a.institution, a.jurisdiction, a.id, at, { ...aFacts(a), pointCode: a.pointCode, persons: a.persons, graceMinutes: s.noShowGraceMinutes }));
        return true;
      })) noShows++;
    }
    for (const a of (await store.find('amenityAppointments', {}, 50000)).filter(x => x.phone)) {
      const s = await sOf(a.institution);
      if (!s || at.getTime() < Date.parse(a.bookedAt) + s.contactRetentionDays * 86_400_000) continue;
      if (await tx1(async tx => {
        const cur = await tx.get('amenityAppointments', a.id);
        if (!cur?.phone) return false;
        await saveAppt(tx, cur, { contactErasedAt: iso }, 'contact erased', systemActor, iso, ['phone']);
        await tx.append(systemEvent('amenity.tonsure.contact.erase', a.institution, a.jurisdiction, a.id, at, { ...aFacts(a), retentionDays: s.contactRetentionDays }));
        return true;
      })) contactsErased++;
    }
    for (const v of await store.find('amenityVehicles', { status: 'exited' }, 50000)) {
      if (!v.plate) continue;
      const s = await sOf(v.institution);
      if (!s || at.getTime() < Date.parse(v.exitedAt!) + s.plateRetentionDays * 86_400_000) continue;
      if (await tx1(async tx => {
        const cur = await tx.get('amenityVehicles', v.id);
        if (!cur?.plate || cur.status !== 'exited') return false;
        if (!await tx.update('amenityVehicles', v.id, { version: cur.version }, { plateErasedAt: iso, version: cur.version + 1 }, ['plate'])) throw new Retry();
        await tx.append(systemEvent('amenity.parking.plate.erase', v.institution, v.jurisdiction, v.id, at, { ...vFacts(v), retentionDays: s.plateRetentionDays }));
        return true;
      })) platesErased++;
    }
    for (const v of await store.find('amenityVisits', { inside: true }, 50000)) {
      if (v.overstay || at.getTime() <= Date.parse(v.dueAt)) continue;
      if (await tx1(async tx => {
        if (!await tx.update('amenityVisits', v.id, { inside: true, overstay: null }, { overstay: true })) return false;
        await tx.append(systemEvent('amenity.visit.overstay', v.institution, v.jurisdiction, v.id, at, { visit: v.id, visitNumber: v.number, pointCode: v.pointCode, persons: v.persons, dueAt: v.dueAt }));
        return true;
      })) overstays++;
    }
    for (const v of await store.find('amenityVehicles', { status: 'parked' }, 50000)) {
      const s = await sOf(v.institution);
      if (!s || v.overstay || at.getTime() - Date.parse(v.enteredAt) <= s.maxStayHours * HOUR) continue;
      if (await tx1(async tx => {
        if (!await tx.update('amenityVehicles', v.id, { status: 'parked', overstay: null }, { overstay: true })) return false;
        await tx.append(systemEvent('amenity.parking.overstay', v.institution, v.jurisdiction, v.id, at, { ...vFacts(v), maxStayHours: s.maxStayHours }));
        return true;
      })) overstays++;
    }
    return { ...deposits, noShows, contactsErased, platesErased, overstays };
  }

  // Pre-GCP batch 6 (M14-01): bookings from the public page (src/amenity-prebooking.ts checks DS-12 and records consent markers). The point
  // or service must belong to the temple named by the public registry code; module gate, slot places, daily capacity and fees as at the counter.
  const publicBook = {
    async tonsure(op: Operation, temple: TempleRecord, body: Record<string, unknown>) {
      const p = typeof body.point === 'string' && uuidPattern.test(body.point) ? await store.get('amenityPoints', body.point) : null;
      if (!p || p.institution !== temple.id || p.kind !== 'tonsure') throw new Refusal('point_not_found', 404);
      const eff = await settingsOf(temple);
      if (ctx.production && !eff.productionReady) throw new Refusal('amenity_rules_pending', 409);
      return bookTonsure(op, p, placeOf(p), eff.settings, body, true);
    },
    async service(op: Operation, temple: TempleRecord, body: Record<string, unknown>) {
      const sv = typeof body.service === 'string' && uuidPattern.test(body.service) ? await store.get('amenityServices', body.service) : null;
      const p = sv ? await store.get('amenityPoints', sv.pointId) : null;
      if (!sv || !p || sv.institution !== temple.id) throw new Refusal('service_not_found', 404);
      const eff = await settingsOf(temple);
      if (ctx.production && !eff.productionReady) throw new Refusal('amenity_rules_pending', 409);
      return bookService(op, sv, p, placeOf(p), eff.settings, body, true);
    },
    // Open tonsure halls with their free appointment places per slot for a day, and active vehicle services with places left (no names).
    async options(temple: TempleRecord, day: string) {
      const eff = await settingsOf(temple), s = eff.settings;
      const points = (await store.find('amenityPoints', { institution: temple.id }, 500)).filter(p => p.status === 'open');
      const now = core.clock();
      const elapsed = day === istDay(now) ? minutesOf(new Date(now.getTime() + 19_800_000).toISOString().slice(11, 16)) : 0;
      const halls = await Promise.all(points.filter(p => p.kind === 'tonsure').map(async p => {
        const cap = slotCapacity(p, day, s);
        const starts = slotStarts(p, s).filter(start => minutesOf(start) + s.slotMinutes > elapsed);
        const slots = await Promise.all(starts.map(async start => { const doc = await store.get('amenitySlots', p.id + '|' + day + '|' + start);
          return { start, free: Math.max(0, Math.min(cap.appointments - (doc?.booked ?? 0), cap.total - (doc?.booked ?? 0) - (doc?.walkIns ?? 0))) }; }));
        return { id: p.id, name: p.name, location: p.location, slots };
      }));
      const services = await Promise.all((await store.find('amenityServices', { institution: temple.id, status: 'active' }, 500)).map(async sv => {
        const d = await store.get('amenityServiceDays', sv.id + '|' + day);
        return { id: sv.id, name: sv.name, vehicleClasses: sv.vehicleClasses, amountMinor: sv.amountMinor, left: Math.max(0, sv.dailyCapacity - (d?.booked ?? 0)) };
      }));
      return { halls, services, bookingWindowDays: s.bookingWindowDays, maxPersons: s.maxPersonsPerAppointment, ready: !(ctx.production && !eff.productionReady) };
    },
  };
  return { visits, tonsure, parking, services, routes, ...reads, sweep, festivalTransport, refunds: { pay: payRefund, ledger: refundLedger }, publicBook };
}
export type AmenityOps = ReturnType<typeof makeAmenityOps>;
export { routeKindLabels, facilityLabels };
export type { AmenityVehicle, AmenityServiceBooking, AmenityService, AmenityRoute };
