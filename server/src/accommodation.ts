// Accommodation (module 6, docs/modules/accommodation-prasada.md): temple staff configure facilities and room types (inventory units, guest
// capacity, free or paid with tariff-style rates); front-desk staff look up and create bookings for date ranges, check guests in and out,
// and cancel. Each temple's data is its own (temple ID); the module must be active for the temple (two-person Ministry decision).
//
// Inventory: one counter per room type and IST night. A booking reserves `rooms` on every night of [checkIn, checkOut) inside one transaction,
// each counter written only at the version it read, and the room type's own version is bumped too, so a concurrent booking, block or unit
// change of the same room type conflicts and is retried on fresh data. Nights are released exactly once (cancellation, early departure,
// block release). Create is idempotent by request key; check-in, check-out and cancel are conditional state transitions whose retry by the
// same person returns the recorded result.
import { decidesHere, escalationRefusal, withEscalation } from './escalation.ts';
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, addDays, codePattern, daysBetween, hospitalityCore, keyPattern, maskName, maskPhone, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { TempleRecord } from './registry.ts';
import { nightKey } from './hospitality-store.ts';
import type { Facility, HistoryEntry, HospitalityStore, HospitalityTx, RoomBlock, RoomBooking, RoomType, StayReceipt } from './hospitality-store.ts';
import { istDay, shiftOf } from './settlement.ts';
import { placeSeatsFor } from './roles.ts';
import { postDepositDeduction, postDepositHeld, postDepositReturned, postPayment, postRefundDue } from './hospitality-accounts.ts';
import { openOrder } from './hospitality-payments.ts';
import { occupyRooms, turnover, unreadyTonight } from './housekeeping.ts';
import { activeCancelPolicy, activeChannelLimits, activeDeposit, refundFor } from './stay-governance.ts';
import { newVerifyRef } from './fund-core.ts';
import { defaultCancelRules } from './hospitality-store.ts';

const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const nightsOf = (checkIn: string, checkOut: string) => Array.from({ length: daysBetween(checkIn, checkOut) }, (_, i) => addDays(checkIn, i));
const phonePattern = /^\+?\d{10,13}$/;

// Change the booked or blocked count of a room type on each night by `delta` (negative releases), refusing when it would exceed the units.
export async function adjustNights(tx: HospitalityTx, roomType: RoomType, nights: string[], field: 'booked' | 'blocked', delta: number) {
  const fresh = await tx.get('roomTypes', roomType.id);
  if (!fresh || fresh.version !== roomType.version) throw new Retry();
  for (const date of nights) {
    const key = nightKey(roomType.id, date);
    const night = await tx.get('nights', key);
    const booked = night?.booked ?? 0, blocked = night?.blocked ?? 0;
    const next = { booked: booked + (field === 'booked' ? delta : 0), blocked: blocked + (field === 'blocked' ? delta : 0) };
    if (next.booked < 0 || next.blocked < 0) throw new Error('inventory_invariant');
    if (delta > 0 && next.booked + next.blocked > fresh.units) throw new Refusal('no_availability', 409, { date, available: Math.max(fresh.units - booked - blocked, 0), requested: delta });
    if (!night) {
      if (await tx.insert('nights', { key, institution: roomType.institution, roomTypeId: roomType.id, date, ...next, version: 1 }) === 'duplicate') throw new Retry();
    } else if (!await tx.update('nights', key, { version: night.version }, { ...next, version: night.version + 1 })) throw new Retry();
  }
  // Serializes every inventory change of this room type (bookings, releases, blocks, unit changes).
  if (!await tx.update('roomTypes', roomType.id, { version: fresh.version }, { version: fresh.version + 1 })) throw new Retry();
}

// ---- Rolling 24-hour day (Phase 5 round 2). A rolling stay holds a room from its allotment time for 24 hours a night, plus the cleaning gap; capacity is checked by time overlap, not by calendar night. ----
const IST_OFFSET = '+05:30';
const hhmmOk = /^([01]\d|2[0-3]):[0-5]\d$/;
export const rollingStart = (day: string, time: string) => new Date(`${day}T${time}:00${IST_OFFSET}`).getTime();
const eoSeatAt = (op: { actor: { assignment?: unknown } }, institution: string) => (op.actor.assignment ? placeSeatsFor(op.actor.assignment as Parameters<typeof placeSeatsFor>[0]).some(x => x.institution === institution && x.role === 'executive-officer' && !x.delegation) : false);
// Calendar nights a booking holds in the counters: none for a rolling stay (it is held by time).
export const holdNights = (b: { rolling?: unknown }, nights: string[]) => b.rolling ? [] : nights;
// A rolling stay that ends early frees the room from now (the cleaning gap still follows).
export const endRolling = (b: { rolling?: { startAt: string; endAt: string; turnaroundMinutes: number; arrivalTime: string } }, at: string) =>
  b.rolling && Date.parse(at) < Date.parse(b.rolling.endAt) ? { rolling: { ...b.rolling, endAt: at } } : {};
const ACTIVE_STAYS = ['awaiting_payment', 'confirmed', 'checked_in'];
// Refuse when this window would put more rooms on the room type than it has units (other stays by time; blocks by the calendar days the window touches). Runs inside the transaction that serializes the room type.
export async function rollingFits(tx: HospitalityTx, rt: RoomType, startAt: number, endAt: number, turnaround: number, rooms: number, excludeId?: string) {
  const busyUntil = endAt + turnaround * 60000;
  const others = (await tx.find('bookings', { institution: rt.institution, roomTypeId: rt.id })).filter(b => b.rolling && ACTIVE_STAYS.includes(b.status) && b.id !== excludeId);
  const windows = others.map(b => ({ s: Date.parse(b.rolling!.startAt), e: Date.parse(b.rolling!.endAt) + b.rolling!.turnaroundMinutes * 60000, rooms: b.rooms }))
    .filter(w => w.s < busyUntil && w.e > startAt);
  // Peak load is reached at some window's start (or at the new start); check each.
  const points = [startAt, ...windows.map(w => w.s).filter(t => t > startAt && t < busyUntil)];
  let peak = 0;
  for (const t of points) peak = Math.max(peak, windows.filter(w => w.s <= t && w.e > t).reduce((s, w) => s + w.rooms, 0));
  let blocked = 0;
  const days = new Set<string>();
  for (let t = startAt; t < busyUntil; t += 3600000) days.add(new Date(t + 19800000).toISOString().slice(0, 10));
  for (const date of days) blocked = Math.max(blocked, (await tx.get('nights', nightKey(rt.id, date)))?.blocked ?? 0);
  if (peak + blocked + rooms > rt.units) throw new Refusal('no_availability', 409, { available: Math.max(rt.units - peak - blocked, 0), requested: rooms });
}

// ---- Closures (Phase 5 round 2): a guest house or some kinds of room are closed for [from, to). New sales, extensions and moves into the closed days are refused; stays already booked become cases the temple resolves one by one. ----
type StayChangeRow = { id: string; kind: string; status: string; payload: Record<string, unknown> };
export const activeClosures = async (reader: Pick<HospitalityTx, 'find'>, institution: string) =>
  (await reader.find('stayChanges', { institution, kind: 'closure' })).filter(c => c.status === 'approved' && !c.payload.reopened) as StayChangeRow[];
const closureCovers = (c: StayChangeRow, roomTypeId: string, firstDay: string, endExclusive: string) =>
  (c.payload.roomTypes as string[]).includes(roomTypeId) && firstDay < String(c.payload.to) && endExclusive > String(c.payload.from);
export async function refuseIfClosed(reader: Pick<HospitalityTx, 'find'>, institution: string, roomTypeId: string, firstDay: string, endExclusive: string) {
  const hit = (await activeClosures(reader, institution)).find(c => closureCovers(c, roomTypeId, firstDay, endExclusive));
  if (hit) throw new Refusal('closed_for_dates', 409, { from: String(hit.payload.from), to: String(hit.payload.to) });
}
// Stays a closure touches (confirmed, unpaid hold or in the house) and what is still unresolved: those still on a closed kind of room inside the closed days.
export function closureAffected(c: StayChangeRow, bookings: RoomBooking[]) {
  const ids = c.payload.roomTypes as string[], from = String(c.payload.from), to = String(c.payload.to);
  return bookings.filter(b => ids.includes(b.roomTypeId) && ['awaiting_payment', 'confirmed', 'checked_in'].includes(b.status) && b.checkIn < to && b.checkOut > from);
}
export const closureCaseLine = (b: RoomBooking) => ({ id: b.id, number: b.number, status: b.status, checkIn: b.checkIn, checkOut: b.checkOut, rooms: b.rooms, guests: b.guests, roomType: b.roomTypeName,
  facility: b.facilityName, guest: b.guestDisplay, paidMinor: b.payment ? b.amountMinor : 0, amountMinor: b.amountMinor, online: b.payment?.mode === 'online', notified: !!b.history.find(h => h.action === 'closure_notified') });

// A receipt for money that came in or went back, numbered in the temple's own accommodation series (never the booking series, never wrapping).
export async function issueStayReceipt(tx: HospitalityTx, b: { institution: string; registryCode: string }, r: { kind: StayReceipt['kind']; amountMinor: number; mode: string; by: string; at: string; reference?: string }): Promise<StayReceipt> {
  const series = 'ACR-' + istDay(new Date(r.at)).slice(0, 4);
  const seq = await tx.nextNumber(b.institution, series).catch(error => { throw (error as Error)?.message === 'receipt_series_exhausted' ? new Refusal('receipt_series_exhausted', 409, { series }) : error; });
  return { number: `${b.registryCode}/${series}/${String(seq).padStart(10, '0')}`, series, seq, kind: r.kind, amountMinor: r.amountMinor, mode: r.mode, at: r.at, by: r.by, ...(r.reference ? { reference: r.reference } : {}), copies: 0 };
}
export type AccommodationHooks = {
  // After a cancellation commits (online refunds through the provider).
  onCancelled?: (booking: RoomBooking) => Promise<unknown>;
  // Inside the check-in transaction: a guest identity record is required (approved HX-3 says so).
  requireGuestId?: (tx: HospitalityTx, booking: RoomBooking) => Promise<void>;
};
// A short code made from the name when none is given (the Rooms and prices page does not ask for one): initials and four random characters.
const autoCode = (name: unknown) => ((typeof name === 'string' ? name.toUpperCase().match(/[A-Z0-9]+/g)?.map(w => w[0]).join('').slice(0, 6) : '') || 'R') + '-' + randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase();
export function makeAccommodation(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, hooks: AccommodationHooks = {}) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, readAs, activeIn, placeOf, synthetic, policy } = core;
  const P = policy.permissions;
  const readPermissions = [...P.booking.read, P.booking.blockApprove, P.configure, P.rates.propose, P.rates.approve, 'temple.operations.read', 'room.charge.dispute'];
  const history = (op: Operation, at: string, action: string, detail?: HistoryEntry['detail']): HistoryEntry => ({ at, by: op.actor.personId, action, ...(detail ? { detail } : {}) });

  // Tonight (the IST business day) also deducts rooms that cannot be checked into today (unreadyTonight); other nights use the counters only.
  async function availability(institution: string, roomTypes: RoomType[], from: string, days: number, today: string) {
    const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
    const nights = await store.find('nights', { institution, date: { $gte: dates[0], $lte: dates.at(-1)! } }, 20000);
    const unready = new Map(dates.includes(today) ? await Promise.all(roomTypes.map(async t => [t.id, await unreadyTonight(store, t, today)] as const)) : []);
    // Rolling guest houses: booked rooms are the stays holding the room at the usual check-in time of that day (src: rollingFits).
    const facilities = await store.find('facilities', { institution }, 500);
    const rollingBookings = facilities.some(f => f.dayModel?.mode === 'rolling') ? (await store.find('bookings', { institution }, 20000)).filter(b => b.rolling && ACTIVE_STAYS.includes(b.status)) : [];
    const heldAt = (t: RoomType, date: string) => {
      const f = facilities.find(x => x.id === t.facilityId);
      if (f?.dayModel?.mode !== 'rolling') return null;
      const at = rollingStart(date, f.dayModel.checkInTime);
      return rollingBookings.filter(b => b.roomTypeId === t.id && Date.parse(b.rolling!.startAt) <= at && Date.parse(b.rolling!.endAt) + b.rolling!.turnaroundMinutes * 60000 > at).reduce((s, b) => s + b.rooms, 0);
    };
    const closures = await activeClosures(store, institution);
    return roomTypes.map(t => ({ roomType: t, nights: dates.map(date => {
      const n0 = nights.find(x => x.roomTypeId === t.id && x.date === date);
      const rollingHeld = heldAt(t, date);
      const n = rollingHeld === null ? n0 : { booked: rollingHeld, blocked: n0?.blocked ?? 0 };
      const notReady = date === today ? unready.get(t.id) ?? 0 : 0;
      return { date, booked: n?.booked ?? 0, blocked: n?.blocked ?? 0, ...(notReady ? { notReady } : {}),
        available: t.status === 'active' && !closures.some(c => closureCovers(c, t.id, date, addDays(date, 1))) ? Math.max(t.units - (n?.booked ?? 0) - (n?.blocked ?? 0) - notReady, 0) : 0 };
    }) }));
  }
  async function bookingIn(op: Operation, id: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const booking = typeof id === 'string' && uuidPattern.test(id) ? await store.get('bookings', id) : null;
    await require(op, permissions, booking ? placeOf(booking) : null, typeof id === 'string' ? id.slice(0, 64) : undefined, extra);
    return { booking: booking!, place: placeOf(booking!) };
  }
  // Conditional state transition of a booking. A retry by the same person of a transition already applied returns it (replayed).
  async function transition(op: Operation, booking: RoomBooking, place: Place, from: RoomBooking['status'], to: RoomBooking['status'], action: string,
    apply: (tx: HospitalityTx, b: RoomBooking, today: string, at: string) => Promise<{ set: Partial<RoomBooking>; detail: Record<string, string | number | boolean | string[]> }>, allow: ('suspended')[] = []) {
    return guarded(op, place, booking.id, async tx => {
      await activeIn(tx, booking.institution, 'accommodation', allow);
      const current = (await tx.get('bookings', booking.id))!;
      const last = current.history.at(-1);
      if (current.status === to && last?.action === action && last.by === op.actor.personId) {
        await tx.append(event(op, 'allowed', place, current.id, { number: current.number, replayed: true, status: current.status }));
        return { booking: current, replayed: true };
      }
      if (current.status !== from) throw new Refusal('invalid_booking_state', 409, { status: current.status });
      const now = tx.now(), at = now.toISOString(), today = istDay(now);
      const { set, detail } = await apply(tx, current, today, at);
      const next = { ...set, status: to, version: current.version + 1, history: [...current.history, history(op, at, action)] };
      if (!await tx.update('bookings', current.id, { version: current.version, status: from }, next)) throw new Retry();
      await tx.append(event(op, 'allowed', place, current.id, { number: current.number, from, to, roomType: current.roomTypeId, ...detail }));
      return { booking: { ...current, ...next } as RoomBooking, replayed: false };
    });
  }

  const api = {
    core,
    availability,

    // ---- Configuration (executive officer: slot.configure). Allowed before activation so a temple can set up; refused once retired. ----
    async createFacility(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.facility.create');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const code = typeof body.code === 'string' && body.code.trim() ? (codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null) : autoCode(body.name);
      const name = text(body.name, 3, 80), location = text(body.location, 3, 120);
      const invalid = !code ? 'invalid_code' : !name ? 'invalid_name' : !location ? 'invalid_location' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      // Red Team Phase 5 P5-D02: the same guest house name twice made two identical choices at the front desk.
      if ((await store.find('facilities', { institution: temple.id }, 500)).some(f => f.status === 'active' && f.name.trim().toLowerCase() === name!.trim().toLowerCase())) return refuse(op, 'name_taken', 409, place, undefined, { field: 'name' });
      // Phase 5: the day model. Fixed (default 12:00 to 12:00) or a rolling 24 hours from check-in with a turnaround gap before the next guest.
      const dm = body.dayModel && typeof body.dayModel === 'object' ? body.dayModel as Record<string, unknown> : null;
      const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
      const dayModel = !dm ? { mode: 'fixed' as const, checkInTime: '12:00', checkOutTime: '12:00', turnaroundMinutes: 60 } : {
        mode: dm.mode === 'rolling' ? 'rolling' as const : 'fixed' as const, checkInTime: String(dm.checkInTime ?? '12:00'), checkOutTime: String(dm.checkOutTime ?? dm.checkInTime ?? '12:00'), turnaroundMinutes: Number(dm.turnaroundMinutes ?? 60) };
      if (!hhmm.test(dayModel.checkInTime) || !hhmm.test(dayModel.checkOutTime) || !Number.isInteger(dayModel.turnaroundMinutes) || dayModel.turnaroundMinutes < 0 || dayModel.turnaroundMinutes > 480) return refuse(op, 'invalid_day_model', 400, place, undefined, { field: 'dayModel' });
      const facility: Facility = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, location: location!, status: 'active', dayModel,
        createdBy: op.actor.personId, createdAt: op.at.toISOString(), ...synthetic(op) };
      return guarded(op, place, facility.id, async tx => {
        await activeIn(tx, temple.id, 'accommodation', ['not_requested', 'suspended']);
        if (await tx.insert('facilities', facility) === 'duplicate') throw new Refusal('code_taken', 409);
        await tx.append(event(op, 'allowed', place, facility.id, { code: facility.code, name: redactText(facility.name) }));
        return facility;
      });
    },
    async createRoomType(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.roomtype.create');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const facility = typeof body.facility === 'string' && uuidPattern.test(body.facility) ? await store.get('facilities', body.facility) : null;
      const code = typeof body.code === 'string' && body.code.trim() ? (codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null) : autoCode(body.name);
      const name = text(body.name, 3, 80);
      const units = Number(body.units), maxGuests = Number(body.maxGuests);
      const charge = body.charge === 'free' || body.charge === 'paid' ? body.charge : null;
      const climate = body.climate === 'ac' || body.climate === 'non_ac' ? body.climate : body.climate === undefined || body.climate === '' ? undefined : null;
      const sold = body.sold === 'bed' ? 'bed' as const : body.sold === undefined || body.sold === '' || body.sold === 'room' ? 'room' as const : null;
      const amenities = body.amenities === undefined || body.amenities === '' ? undefined : text(body.amenities, 2, 200);
      const accessible = body.accessible === true || body.accessible === 'true' || body.accessible === 'on';
      const invalid = !facility || facility.institution !== temple.id || facility.status !== 'active' ? 'facility_not_found' : !code ? 'invalid_code' : !name ? 'invalid_name' : climate === null ? 'invalid_climate' : !sold ? 'invalid_sold' : amenities === null ? 'invalid_amenities'
        : sold === 'bed' && maxGuests !== 1 ? 'bed_needs_one_guest' : !Number.isInteger(units) || units < 1 || units > 500 ? 'invalid_units' : !Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 20 ? 'invalid_max_guests' : !charge ? 'invalid_charge' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      // P5-D02: one kind of room name per guest house.
      if ((await store.find('roomTypes', { institution: temple.id }, 1000)).some(t => t.facilityId === facility!.id && t.status === 'active' && t.name.trim().toLowerCase() === name!.trim().toLowerCase())) return refuse(op, 'name_taken', 409, place, undefined, { field: 'name' });
      const at = op.at.toISOString();
      const roomType: RoomType = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, facilityId: facility!.id, code: code!, name: name!, units, maxGuests, charge: charge!,
        status: 'active', version: 1, createdBy: op.actor.personId, createdAt: at, history: [history(op, at, 'created', { units, maxGuests, charge: charge! })], ...synthetic(op),
        ...(climate ? { climate } : {}), sold: sold!, ...(accessible ? { accessible: true } : {}), ...(amenities ? { amenities } : {}) };
      return guarded(op, place, roomType.id, async tx => {
        await activeIn(tx, temple.id, 'accommodation', ['not_requested', 'suspended']);
        if (await tx.insert('roomTypes', roomType) === 'duplicate') throw new Refusal('code_taken', 409);
        await tx.append(event(op, 'allowed', place, roomType.id, { code: roomType.code, facility: facility!.id, units, maxGuests, charge: charge! }));
        return roomType;
      });
    },
    // Units or guest capacity change, or retirement. Units never go below what is booked or blocked on any night from today.
    async updateRoomType(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.roomtype.update');
      const roomType = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const place = roomType ? placeOf(roomType) : null;
      await require(op, [P.configure], place, typeof body.roomType === 'string' ? body.roomType.slice(0, 64) : undefined);
      const units = body.units === undefined || body.units === '' ? roomType!.units : Number(body.units);
      const maxGuests = body.maxGuests === undefined || body.maxGuests === '' ? roomType!.maxGuests : Number(body.maxGuests);
      const status = body.status === 'retired' ? 'retired' as const : roomType!.status;
      const reason = text(body.reason, 5, 250);
      const invalid = !Number.isInteger(units) || units < 0 || units > 500 ? 'invalid_units' : !Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 20 ? 'invalid_max_guests'
        : !reason ? 'reason_required' : units === roomType!.units && maxGuests === roomType!.maxGuests && status === roomType!.status ? 'no_change' : null;
      if (invalid) return refuse(op, invalid, 400, place!, roomType!.id, { field: invalid });
      return guarded(op, place!, roomType!.id, async tx => {
        await activeIn(tx, roomType!.institution, 'accommodation', ['not_requested', 'suspended']);
        const fresh = (await tx.get('roomTypes', roomType!.id))!;
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const future = await tx.find('nights', { roomTypeId: fresh.id, date: { $gte: today } });
        const peak = future.reduce((m, n) => Math.max(m, n.booked + n.blocked), 0);
        if (units < peak || (status === 'retired' && peak > 0)) throw new Refusal('units_below_reserved', 409, { reserved: peak });
        const set = { units, maxGuests, status, version: fresh.version + 1, history: [...fresh.history, history(op, at, 'updated', { from: fresh.units, units, maxGuests, status, reason: redactText(reason!) })] };
        if (!await tx.update('roomTypes', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { fromUnits: fresh.units, units, maxGuests, status, reservedPeak: peak, reason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },

    // ---- Staff page data: setup, availability for 7 nights, arrivals, in-house and departures for a day. ----
    async overview(session: string, day?: string | null) {
      const op = await operation(session, 'accommodation.overview.read');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const today = istDay(op.at);
      const date = validDay(day) ? day : today;
      const [facilities, roomTypes, bookings, blocks, rates, module] = await Promise.all([store.find('facilities', { institution: temple.id }, 500), store.find('roomTypes', { institution: temple.id }, 1000),
        store.find('bookings', { institution: temple.id }, 5000), store.find('blocks', { institution: temple.id }, 1000), core.ratesFor(temple.id, 'accommodation', op, place), core.moduleOf(temple.id, 'accommodation')]);
      const grid = await availability(temple.id, roomTypes.filter(t => t.status === 'active'), date, 7, today);
      const live = bookings.filter(b => b.status !== 'cancelled' && b.status !== 'expired');
      const current = await Promise.all(roomTypes.filter(t => t.charge === 'paid').map(async t => ({ roomType: t.id, rate: await core.rateOn(store, t.id, date) })));
      return { temple, date, today, module, facilities, roomTypes, grid, rates, blocks: blocks.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)), currentRates: current,
        arrivals: live.filter(b => b.checkIn === date), inHouse: bookings.filter(b => b.status === 'checked_in'), departures: live.filter(b => b.checkOut === date && b.status !== 'checked_out'),
        recent: bookings.sort((a, b) => b.bookedAt.localeCompare(a.bookedAt)).slice(0, 25), personId: op.actor.personId,
        // Which pending blocks this person decides (same-person rule): escalated ones for the EO, the rest for the supervisor.
        decidesBlock: Object.fromEntries(blocks.filter(b => b.status === 'pending').map(b => [b.id, !op.actor.assignment?.eoFinal || decidesHere(op.actor.assignment, b)])),
        can: { configure: can(op, P.configure, place), book: can(op, P.booking.write, place), checkIn: can(op, P.booking.checkIn, place), checkOut: can(op, P.booking.checkOut, place),
          proposeRate: can(op, op.actor.assignment?.eoFinal ? 'hospitality.rate.propose' : P.rates.propose, place), decideRate: can(op, P.rates.approve, place, readAs(op)), approveBlock: can(op, P.booking.blockApprove, place, readAs(op)),
          guestDetails: P.booking.read.some(p => can(op, p, place)) } };
    },
    // Price of a stay before booking (nightly approved rates; a paid night without an approved rate cannot be sold).
    async quote(session: string, query: { roomType?: string | null; checkIn?: string | null; checkOut?: string | null; rooms?: string | null }) {
      const op = await operation(session, 'accommodation.quote.read');
      const roomType = query.roomType && uuidPattern.test(query.roomType) ? await store.get('roomTypes', query.roomType) : null;
      await require(op, [P.booking.write, ...P.booking.read], roomType ? placeOf(roomType) : null, query.roomType?.slice(0, 64));
      const rooms = Number(query.rooms ?? 1);
      if (!validDay(query.checkIn) || !validDay(query.checkOut) || query.checkOut <= query.checkIn || !Number.isInteger(rooms) || rooms < 1) return { roomType: roomType!, nights: [], totalMinor: 0, missingRate: false };
      const nights = nightsOf(query.checkIn, query.checkOut).slice(0, policy.accommodation.maxNights);
      const rated = await Promise.all(nights.map(async date => ({ date, rate: roomType!.charge === 'paid' ? await core.rateOn(store, roomType!.id, date) : null })));
      return { roomType: roomType!, rooms, nights: rated.map(n => ({ date: n.date, amountMinor: (n.rate?.amountMinor ?? 0) * rooms })),
        totalMinor: rated.reduce((s, n) => s + (n.rate?.amountMinor ?? 0) * rooms, 0), missingRate: roomType!.charge === 'paid' && rated.some(n => !n.rate) };
    },

    // ---- Booking (front desk: room.booking.write), idempotent by request key. ----
    async book(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.create');
      const { temple, place } = await ownTemple(op, [P.booking.write]);
      return bookAs(op, temple, place, body);
    },
    // Pre-GCP batch 6 (M06-01): a devotee's own booking from the public page (src/public-stays.ts authorizes it and supplies an anonymous
    // public actor). Same inventory, rates, limits and payment path as the front desk; a paid stay is always paid online.
    bookPublic: (op: Operation, temple: TempleRecord, body: Record<string, unknown>) => bookAs(op, temple, { id: temple.id, jurisdiction: temple.jurisdiction }, body, true),
  };
  async function bookAs(op: Operation, temple: TempleRecord, place: { id: string; jurisdiction?: string }, body: Record<string, unknown>, pub = false) {
      const event = (o: Operation, outcome: Parameters<typeof core.event>[1], pl: Parameters<typeof core.event>[2], record?: string, detail?: Parameters<typeof core.event>[4]) =>
        ({ ...core.event(o, outcome, pl, record, detail), ...(pub ? { actorType: 'anonymous' as const } : {}) });
      const roomType = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const today = istDay(op.at);
      const checkIn = validDay(body.checkIn) ? body.checkIn : null, checkOut = validDay(body.checkOut) ? body.checkOut : null;
      const rooms = Number(body.rooms ?? 1), guests = Number(body.guests);
      const guestRaw = body.guest && typeof body.guest === 'object' && !Array.isArray(body.guest) ? body.guest as Record<string, unknown> : {};
      const name = text(guestRaw.name, 2, 80);
      const phone = typeof guestRaw.phone === 'string' ? guestRaw.phone.replace(/[\s-]/g, '') : '';
      const A0 = policy.accommodation; const CL = pub ? { maxNights: A0.maxNights, maxRooms: A0.maxRoomsPerBooking } : await activeChannelLimits(store, temple.id, { maxNights: A0.maxNights, maxRooms: A0.maxRoomsPerBooking });
      const A = { ...A0, maxNights: CL.maxNights, maxRoomsPerBooking: CL.maxRooms };
      const invalid = !requestKey ? 'request_key_required' : !roomType || roomType.institution !== temple.id || roomType.status !== 'active' ? 'room_type_not_found'
        : !checkIn || !checkOut || checkOut <= checkIn ? 'invalid_dates' : checkIn < today ? 'arrival_in_past' : daysBetween(today, checkIn) > A.advanceDays ? 'beyond_booking_window'
        : daysBetween(checkIn, checkOut) > A.maxNights ? 'too_many_nights' : !Number.isInteger(rooms) || rooms < 1 || rooms > A.maxRoomsPerBooking ? 'invalid_rooms'
        : !Number.isInteger(guests) || guests < 1 || guests > rooms * roomType.maxGuests ? 'guests_exceed_capacity' : !name ? 'guest_name_required' : !phonePattern.test(phone) ? 'invalid_guest_phone' : null;
      if (invalid) return refuse(op, invalid, invalid === 'room_type_not_found' ? 404 : 400, place, undefined, { field: invalid, ...(checkIn ? { checkIn } : {}), ...(checkOut ? { checkOut } : {}) });
      const nights = nightsOf(checkIn!, checkOut!);
      const station = op.actor.assignment?.station;
      const rawPayment = body.payment && typeof body.payment === 'object' && !Array.isArray(body.payment) ? body.payment as Record<string, unknown> : {};
      const print = fingerprint({ roomType: roomType!.id, checkIn, checkOut, rooms, guests, name, phone, arrival: String(body.arrivalTime ?? ''), mode: String(rawPayment.mode ?? ''), reference: String(rawPayment.reference ?? '').trim() });
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'accommodation');
        const now = tx.now(), at = now.toISOString();
        // A retry of the same request returns the booking it made (even if rates or availability changed since); other content is refused.
        const [existing] = await tx.find('bookings', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.bookedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true, amountMinor: existing.amountMinor }));
          return { booking: existing, replayed: true };
        }
        await refuseIfClosed(tx, temple.id, roomType!.id, checkIn!, checkOut!);
        const nightlyRates = [] as RoomBooking['nightlyRates'];
        if (roomType!.charge === 'paid') for (const date of nights) {
          const rate = await core.rateOn(tx, roomType!.id, date);
          if (!rate) throw new Refusal('rate_not_approved', 409, { date });
          nightlyRates.push({ date, amountMinor: rate.amountMinor * rooms, rateId: rate.id });
        }
        const fullMinor = nightlyRates.reduce((s, n) => s + n.amountMinor, 0);
        // Phase 5: a complimentary or concession stay is made only from an approved request (src/stay-governance.ts) that names this exact stay; its value is reported apart and never collected.
        let comp: RoomBooking['complimentary'] | undefined;
        const compId = !pub && typeof body.complimentary === 'string' && uuidPattern.test(body.complimentary) ? body.complimentary : null;
        if (!pub && body.complimentary !== undefined && !compId) throw new Refusal('complimentary_not_approved', 409);
        if (compId) {
          const ch = await tx.get('stayChanges', compId);
          if (!ch || ch.institution !== temple.id || ch.kind !== 'complimentary' || ch.status !== 'approved') throw new Refusal('complimentary_not_approved', 409);
          const q = ch.payload as Record<string, unknown>;
          if (q.roomType !== roomType!.id || q.checkIn !== checkIn || q.checkOut !== checkOut || q.rooms !== rooms || q.guests !== guests || q.guestName !== name || q.guestPhone !== phone) throw new Refusal('complimentary_mismatch', 409);
          comp = { changeId: ch.id, valueMinor: Number(q.valueMinor), kind: q.concession === 'concession' ? 'concession' : 'free' };
          if (comp.valueMinor > fullMinor) throw new Refusal('complimentary_mismatch', 409);
        }
        const amountMinor = fullMinor - (comp?.valueMinor ?? 0);
        // Online: the stay is held while the provider collects; offline: recorded at the counter now.
        const online = pub ? amountMinor > 0 : rawPayment.mode === 'online';
        if (online && !options.onlinePayments) throw new Refusal('online_payment_not_enabled', 409);
        if (online && !amountMinor) throw new Refusal('payment_not_expected', 400);
        const payment = online ? null : core.parsePayment(pub ? {} : body, A.paymentModes, amountMinor);
        if (payment && 'invalid' in payment) throw new Refusal(payment.invalid, payment.invalid === 'charge_changed' ? 409 : 400, { field: payment.invalid, amountMinor });
        const fresh = (await tx.get('roomTypes', roomType!.id))!;
        // Same-day arrival: only rooms that can be checked into today can be sold for tonight (dirty, in inspection, not yet released,
        // under maintenance or still occupied rooms cannot). Read in this transaction; every change that lowers it bumps the room type's
        // version (bookings, check-out releases, out-of-service, faults, registrations), which adjustNights below writes at the version read.
        if (checkIn === istDay(now) && (await tx.get('facilities', roomType!.facilityId))?.dayModel?.mode !== 'rolling') {
          const night = await tx.get('nights', nightKey(fresh.id, checkIn));
          const notReady = await unreadyTonight(tx, fresh, checkIn);
          const available = Math.max(fresh.units - (night?.booked ?? 0) - (night?.blocked ?? 0) - notReady, 0);
          // rooms_not_ready when only readiness stands in the way (the counters alone would allow it); otherwise the usual no_availability.
          const counterAvailable = Math.max(fresh.units - (night?.booked ?? 0) - (night?.blocked ?? 0), 0);
          if (notReady && rooms > available) throw new Refusal(rooms <= counterAvailable ? 'rooms_not_ready' : 'no_availability', 409, { date: checkIn, available, requested: rooms, notReady });
        }
        const facilityRec = await tx.get('facilities', roomType!.facilityId);
        let rolling: RoomBooking['rolling'] | undefined;
        if (facilityRec?.dayModel?.mode === 'rolling') {
          const arrivalTime = typeof body.arrivalTime === 'string' && body.arrivalTime ? body.arrivalTime : facilityRec.dayModel.checkInTime;
          if (!hhmmOk.test(arrivalTime)) throw new Refusal('invalid_arrival_time', 400, { field: 'arrivalTime' });
          const startMs = Math.max(rollingStart(checkIn!, arrivalTime), checkIn === istDay(now) ? now.getTime() : 0), endMs = rollingStart(checkIn!, arrivalTime) + nights.length * 86400000;
          if (endMs <= startMs) throw new Refusal('invalid_arrival_time', 400, { field: 'arrivalTime' });
          await rollingFits(tx, fresh, startMs, endMs, facilityRec.dayModel.turnaroundMinutes, rooms);
          rolling = { startAt: new Date(startMs).toISOString(), endAt: new Date(endMs).toISOString(), turnaroundMinutes: facilityRec.dayModel.turnaroundMinutes, arrivalTime };
          // Serializes the room type like the counters do, without touching any night.
          await adjustNights(tx, fresh, [], 'booked', rooms);
        } else await adjustNights(tx, fresh, nights, 'booked', rooms);
        const series = 'ACM-' + today.slice(0, 4);
        const seq = await tx.nextNumber(temple.id, series).catch(error => { throw (error as Error)?.message === 'receipt_series_exhausted' ? new Refusal('receipt_series_exhausted', 409, { series }) : error; });
        const booking: RoomBooking = {
          id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, templeName: temple.name, series, seq,
          number: `${temple.registryCode}/${series}/${String(seq).padStart(6, '0')}`, requestKey: requestKey!, fingerprint: print,
          facilityId: roomType!.facilityId, facilityName: (await tx.get('facilities', roomType!.facilityId))?.name ?? '', roomTypeId: roomType!.id, roomTypeName: roomType!.name,
          checkIn: checkIn!, checkOut: checkOut!, nights, rooms, guests, guest: { name: name!, phone }, guestDisplay: maskName(name!) + ' · ' + maskPhone(phone),
          charge: roomType!.charge, nightlyRates, amountMinor, ...(payment ? { payment } : {}), status: online ? 'awaiting_payment' : 'confirmed', ...(station ? { counter: station } : {}),
          bookedBy: op.actor.personId, bookedAt: at, businessDay: today, history: [history(op, at, 'booked', { rooms, nights: nights.length })], version: 1,
          policy: { version: policy.version, source: policy.source }, ...synthetic(op),
          cancelPolicy: await activeCancelPolicy(tx, temple.id, today), verifyRef: newVerifyRef(), ...(comp ? { complimentary: comp } : {}), ...(rolling ? { rolling } : {}),
        };
        if (payment) booking.receipts = [await issueStayReceipt(tx, booking, { kind: 'payment', amountMinor, mode: payment.mode, by: op.actor.personId, at, ...(payment.reference ? { reference: redactText(payment.reference) } : {}) })];
        if (online) {
          const order = await openOrder(tx, { kind: 'booking', id: booking.id, number: booking.number, institution: booking.institution, jurisdiction: booking.jurisdiction,
            amountMinor, synthetic: booking.synthetic }, op.actor.personId, policy.payments.orderMinutes);
          booking.payment = { mode: 'online', source: 'provider', orderId: order.id, amountMinor };
          booking.paymentExpiresAt = order.expiresAt;
        }
        if (await tx.insert('bookings', booking) === 'duplicate') throw new Retry();
        if (comp && !await tx.update('stayChanges', comp.changeId, { status: 'approved' }, { status: 'used' })) throw new Refusal('complimentary_not_approved', 409);
        if (payment) await postPayment(tx, 'accommodation', booking, amountMinor, payment.mode, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, booking.id, { number: booking.number, series, seq, roomType: roomType!.id, facility: roomType!.facilityId, checkIn: checkIn!, checkOut: checkOut!,
          nights: nights.length, rooms, guests, charge: roomType!.charge, amountMinor, rateIds: [...new Set(nightlyRates.map(n => n.rateId))], ...(comp ? { complimentary: comp.changeId, complimentaryValueMinor: comp.valueMinor } : {}),
          ...(payment ? { paymentMode: payment.mode, paymentSource: payment.source, ...(payment.reference ? { paymentReference: redactText(payment.reference) } : {}) } : {}),
          ...(online ? { paymentMode: 'online', paymentSource: 'provider', paymentOrder: booking.payment!.mode === 'online' ? booking.payment!.orderId : '' } : {}),
          ...(station ? { counter: station } : {}), shift: shiftOf(op.actor.assignment?.shift, now), businessDay: today, policy: policy.version }));
        return { booking, replayed: false };
      });
  }
  const verifyCalls = new Map<string, number[]>();
  const full = {
    ...api,
    // Public check of a booking by the private reference printed on the receipt: temple, number, dates and status only; no guest, amount or phone. Rate limited.
    async verifyPublic(ref: string, address: string) {
      const at = new Date(), now = at.getTime(), who = createHash('sha256').update(address || 'unknown').digest('hex').slice(0, 16);
      const sys = (outcome: 'allowed' | 'denied', reason?: string, b?: RoomBooking) => ({ actor: 'public', actorType: 'anonymous' as const, action: 'accommodation.booking.verify', outcome, ...(reason ? { reason } : {}),
        ...(b ? { institution: b.institution, jurisdiction: b.jurisdiction, record: b.id } : {}), correlation: randomUUID(), policyVersion: 'accommodation-1', at,
        detail: { channel: 'public-web', referenceDigest: createHash('sha256').update(ref.slice(0, 64)).digest('hex').slice(0, 16) } });
      const recent = (verifyCalls.get(who) ?? []).filter(t => now - t < 60_000);
      if (recent.length >= 20) { verifyCalls.set(who, recent); await store.record(sys('denied', 'rate_limited') as never); return { limited: true as const }; }
      recent.push(now); verifyCalls.set(who, recent);
      if (verifyCalls.size > 20000) for (const [k, v] of verifyCalls) if (!v.some(t => now - t < 60_000)) verifyCalls.delete(k);
      const b = /^[A-Za-z0-9_-]{24}$/.test(ref) ? (await store.find('bookings', { verifyRef: ref }, 1))[0] : undefined;
      await store.record(sys(b ? 'allowed' : 'denied', b ? undefined : 'not_verified', b) as never);
      if (!b) return { valid: false as const };
      const status = b.status === 'cancelled' ? 'cancelled' as const : b.status === 'expired' ? 'expired' as const : b.status === 'checked_out' ? 'completed' as const : b.status === 'awaiting_payment' ? 'unpaid' as const : 'valid' as const;
      return { valid: true as const, temple: b.templeName, number: b.number, checkIn: b.checkIn, checkOut: b.checkOut, status, synthetic: !!b.synthetic,
        receipts: (b.receipts ?? []).map(r => ({ number: r.number, kind: r.kind, valid: true as const })) };
    },
    async booking(session: string, id: string) {
      const op = await operation(session, 'accommodation.booking.read');
      const { booking, place } = await bookingIn(op, id, readPermissions, readAs(op));
      const guestDetails = P.booking.read.some(p => can(op, p, place));
      await store.record(event(op, 'allowed', place, booking.id, { number: booking.number, guestDetails }));
      const today = istDay(op.at);
      // Phase 5: what cancelling now would refund (by the booking's own policy version), kinds of room it could move to at the same price, and the changes this person may make.
      const refund = refundFor(booking.cancelPolicy?.rules ?? defaultCancelRules, 'cancel', today, booking.checkIn, booking.payment ? booking.amountMinor : 0, 0);
      const live = booking.status === 'confirmed' || booking.status === 'checked_in';
      let moveTargets: { id: string; name: string; facility: string }[] = [];
      if (booking.status === 'confirmed' && can(op, P.booking.write, place)) {
        const oldFull = booking.nightlyRates.reduce((s, n) => s + n.amountMinor, 0);
        const facilities = await store.find('facilities', { institution: booking.institution }, 500);
        for (const t of await store.find('roomTypes', { institution: booking.institution, status: 'active' }, 500)) {
          if (t.id === booking.roomTypeId || booking.guests > booking.rooms * t.maxGuests) continue;
          let total = 0, priced = true;
          for (const d of booking.nights) { const r = await core.rateOn(store, t.id, d); if (t.charge === 'paid' && !r) { priced = false; break; } if (r && t.charge === 'paid') total += r.amountMinor * booking.rooms; }
          if (priced && total === oldFull) moveTargets.push({ id: t.id, name: t.name, facility: facilities.find(f => f.id === t.facilityId)?.name ?? '' });
        }
      }
      const depositSetting = await activeDeposit(store, booking.institution);
      return { booking: guestDetails ? booking : { ...booking, guest: { name: booking.guestDisplay, phone: '' } }, guestDetails, today, depositSetting,
        refund: { percent: refund.percent, refundMinor: refund.refundMinor, rule: refund.rule, policyVersion: booking.cancelPolicy?.version ?? 0 }, moveTargets,
        can: { checkIn: booking.status === 'confirmed' && can(op, P.booking.checkIn, place) && today >= booking.checkIn && today < booking.checkOut,
          checkOut: booking.status === 'checked_in' && can(op, P.booking.checkOut, place), cancel: booking.status === 'confirmed' && can(op, P.booking.write, place),
          depositCollect: depositSetting.enabled && !booking.deposit && live && can(op, P.booking.write, place),
          depositDeduct: booking.deposit?.status === 'held' && can(op, P.booking.write, place),
          depositDecide: !!booking.deposit?.deductions.some(x => x.status === 'pending' || x.status === 'disputed') && (can(op, P.configure, place) || eoSeatAt(op, booking.institution)),
          depositReturn: !!booking.deposit && booking.deposit.status === 'held' && (booking.status === 'checked_out' || booking.status === 'cancelled') && can(op, P.booking.write, place),
          reschedule: booking.status === 'confirmed' && !booking.complimentary && can(op, P.booking.write, place),
          extend: live && !booking.complimentary && can(op, P.booking.write, place), move: booking.status === 'confirmed' && can(op, P.booking.write, place) && moveTargets.length > 0,
          reassign: booking.status === 'checked_in' && !!booking.roomIds?.length && can(op, P.booking.checkIn, place),
          templeCancel: booking.status === 'confirmed' && can(op, P.configure, place), interrupt: booking.status === 'checked_in' && can(op, P.configure, place) } };
    },
    // Lookup by booking number, or by the last 4+ digits of the guest phone (front-desk roles only; the query itself is not recorded).
    async lookup(session: string, q: string) {
      const op = await operation(session, 'accommodation.booking.lookup');
      const { temple, place } = await ownTemple(op, P.booking.read);
      const query = q.trim().slice(0, 40);
      const digits = query.replace(/\D/g, '');
      const all = await store.find('bookings', { institution: temple.id }, 20000);
      const found = query.includes('/') ? all.filter(b => b.number === query || b.number === temple.registryCode + '/' + query) : digits.length >= 4 && digits === query.replace(/[\s+-]/g, '') ? all.filter(b => b.guest.phone.endsWith(digits)) : [];
      await store.record(event(op, 'allowed', place, temple.id, { queryKind: query.includes('/') ? 'number' : 'phone_suffix', matches: found.length }));
      return { query, results: found.sort((a, b) => b.checkIn.localeCompare(a.checkIn)).slice(0, 50) };
    },

    async checkIn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.checkin');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.checkIn]);
      const labels = typeof body.roomLabels === 'string' ? body.roomLabels.split(',').map(s => s.trim()).filter(Boolean) : [];
      if (labels.length > booking.rooms || labels.some(l => !/^[A-Za-z0-9 ./-]{1,16}$/.test(l))) return refuse(op, 'invalid_room_labels', 400, place, booking.id);
      if (booking.status === 'awaiting_payment') return refuse(op, 'payment_pending', 409, place, booking.id);
      return transition(op, booking, place, 'confirmed', 'checked_in', 'checked_in', async (tx, b, today, at) => {
        if (today < b.checkIn) throw new Refusal('too_early_for_checkin', 409, { checkIn: b.checkIn, today });
        if (today >= b.checkOut) throw new Refusal('stay_dates_passed', 409, { checkOut: b.checkOut, today });
        await hooks.requireGuestId?.(tx, b);
        // Registered rooms: the stay takes ready rooms (housekeeping); otherwise the typed room numbers are recorded as before.
        const rooms = await occupyRooms(tx, b, labels, op.actor.personId, at);
        const roomLabels = rooms ? rooms.labels : labels;
        return { set: { checkedIn: { at, by: op.actor.personId, roomLabels }, ...(rooms ? { roomIds: rooms.roomIds } : {}) },
          detail: { rooms: b.rooms, roomLabels: roomLabels.length, housekeeping: !!rooms, businessDay: today } };
      });
    },
    // Check-out: an early departure releases the nights from today on; a late one is recorded as late (no change to inventory).
    async checkOut(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.checkout');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.checkOut]);
      return transition(op, booking, place, 'checked_in', 'checked_out', 'checked_out', async (tx, b, today, at) => {
        const released = b.nights.filter(d => d >= today);
        if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
        const early = released.length > 0, late = today > b.checkOut;
        const tasks = await turnover(tx, b, op.actor.personId, at);
        return { set: { checkedOut: { at, by: op.actor.personId, early, late, released }, ...endRolling(b, at) }, detail: { early, late, releasedNights: released.length, turnoverTasks: tasks, businessDay: today } };
      }, ['suspended']);
    },
    // Cancellation of a confirmed booking (front desk). Before the IST arrival date: full refund due; from that date: no-show, nothing refunded.
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.cancel');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      const done = await transition(op, booking, place, 'confirmed', 'cancelled', 'cancelled', async (tx, b, today, at) => {
        const released = b.nights.filter(d => d >= today);
        if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
        const kind = today < b.checkIn ? 'cancelled' as const : 'no_show' as const;
        // Phase 5: the refund follows the policy version the booking was made under (never a later, harsher one).
        const rules = b.cancelPolicy?.rules ?? defaultCancelRules;
        const rf = refundFor(rules, 'cancel', today, b.checkIn, b.payment ? b.amountMinor : 0, 0);
        const refundDueMinor = b.payment ? rf.refundMinor : 0;
        if (refundDueMinor) await postRefundDue(tx, 'accommodation', b, refundDueMinor, op.actor.personId, tx.now());
        return { set: { cancelled: { at, by: op.actor.personId, reason: reason!, kind, refundDueMinor, released, policyVersion: b.cancelPolicy?.version ?? 0, refundPercent: rf.percent } },
          detail: { kind, refundDueMinor, releasedNights: released.length, amountMinor: b.amountMinor, reason: redactText(reason!), businessDay: today, policyVersion: b.cancelPolicy?.version ?? 0, refundPercent: rf.percent, rule: rf.rule } };
      }, ['suspended']);
      if (!done.replayed && done.booking.cancelled?.refundDueMinor && done.booking.payment?.mode === 'online') await hooks.onCancelled?.(done.booking);
      return done;
    },

    // ---- Phase 5 (Red Team): refund preview, temple-side cancellation, extension, move to another kind of room, room reassignment. ----
    // What cancelling now would refund, by this booking's own policy version. Nothing changes.
    async cancelPreview(session: string, id: string) {
      const op = await operation(session, 'accommodation.booking.cancel.preview');
      const { booking, place } = await bookingIn(op, id, [P.booking.write, ...P.booking.read]);
      const today = istDay(op.at);
      const rules = booking.cancelPolicy?.rules ?? defaultCancelRules;
      const rf = refundFor(rules, 'cancel', today, booking.checkIn, booking.payment ? booking.amountMinor : 0, 0);
      await store.record(event(op, 'allowed', place, booking.id, { number: booking.number, preview: true, refundMinor: rf.refundMinor }));
      return { number: booking.number, status: booking.status, paidMinor: booking.payment ? booking.amountMinor : 0, refundMinor: rf.refundMinor, percent: rf.percent, rule: rf.rule,
        policyVersion: booking.cancelPolicy?.version ?? 0, today };
    },
    // The temple cancels a booking that has not started (closure, repair, festival). Always a full refund of what was paid; the front desk cannot do this alone.
    async templeCancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.temple_cancel');
      const { booking, place } = await bookingIn(op, body.booking, [P.configure]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      const done = await transition(op, booking, place, 'confirmed', 'cancelled', 'temple_cancelled', async (tx, b, today, at) => {
        const released = b.nights.filter(d => d >= today);
        if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
        const rf = refundFor(b.cancelPolicy?.rules ?? defaultCancelRules, 'temple_before', today, b.checkIn, b.payment ? b.amountMinor : 0, 0);
        const refundDueMinor = b.payment ? rf.refundMinor : 0;
        if (refundDueMinor) await postRefundDue(tx, 'accommodation', b, refundDueMinor, op.actor.personId, tx.now());
        return { set: { cancelled: { at, by: op.actor.personId, reason: reason!, kind: 'temple' as const, refundDueMinor, released, policyVersion: b.cancelPolicy?.version ?? 0, refundPercent: 100 } },
          detail: { kind: 'temple', refundDueMinor, releasedNights: released.length, amountMinor: b.amountMinor, reason: redactText(reason!), businessDay: today } };
      }, ['suspended']);
      if (!done.replayed && done.booking.cancelled?.refundDueMinor && done.booking.payment?.mode === 'online') await hooks.onCancelled?.(done.booking);
      return done;
    },
    // The temple ends a stay that has started (emergency): the guest leaves today, the unused nights are refunded, the rooms go to cleaning.
    async interruptStay(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.interrupt');
      const { booking, place } = await bookingIn(op, body.booking, [P.configure]);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      return transition(op, booking, place, 'checked_in', 'checked_out', 'interrupted_by_temple', async (tx, b, today, at) => {
        const released = b.nights.filter(d => d >= today);
        if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
        const share = b.nights.length ? released.length / b.nights.length : 0;
        const rf = refundFor(b.cancelPolicy?.rules ?? defaultCancelRules, 'temple_interrupt', today, b.checkIn, b.payment ? b.amountMinor : 0, share);
        const refundDueMinor = b.payment ? rf.refundMinor : 0;
        if (refundDueMinor) await postRefundDue(tx, 'accommodation', b, refundDueMinor, op.actor.personId, tx.now());
        const tasks = await turnover(tx, b, op.actor.personId, at);
        return { set: { ...endRolling(b, at), checkedOut: { at, by: op.actor.personId, early: released.length > 0, late: false, released }, cancelled: { at, by: op.actor.personId, reason: reason!, kind: 'interrupted' as const, refundDueMinor, released, policyVersion: b.cancelPolicy?.version ?? 0, refundPercent: rf.percent } },
          detail: { kind: 'interrupted', refundDueMinor, releasedNights: released.length, turnoverTasks: tasks, reason: redactText(reason!), businessDay: today } };
      }, ['suspended']);
    },
    // Extension: later check-out, availability and an approved rate checked for every added night inside one transaction; the added amount is its own payment.
    async extend(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.extend');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      const newOut = validDay(body.checkOut) ? body.checkOut : null;
      const A = { ...policy.accommodation, maxNights: (await activeChannelLimits(store, booking.institution, { maxNights: policy.accommodation.maxNights, maxRooms: policy.accommodation.maxRoomsPerBooking })).maxNights };
      if (!newOut || newOut <= booking.checkIn) return refuse(op, 'invalid_dates', 400, place, booking.id);
      if (booking.status !== 'confirmed' && booking.status !== 'checked_in') return refuse(op, 'invalid_booking_state', 409, place, booking.id, { status: booking.status });
      if (booking.complimentary) return refuse(op, 'complimentary_extension_needs_approval', 409, place, booking.id);
      if (daysBetween(booking.checkIn, newOut) > A.maxNights) return refuse(op, 'too_many_nights', 400, place, booking.id, { field: 'checkOut' });
      return guarded(op, place, booking.id, async tx => {
        await activeIn(tx, booking.institution, 'accommodation');
        const cur = (await tx.get('bookings', booking.id))!;
        if (cur.checkOut === newOut && cur.extensions?.at(-1)?.by === op.actor.personId) return { booking: cur, replayed: true };
        if (cur.status !== 'confirmed' && cur.status !== 'checked_in') throw new Refusal('invalid_booking_state', 409, { status: cur.status });
        if (newOut <= cur.checkOut) throw new Refusal('invalid_dates', 400, { field: 'checkOut' });
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        if (cur.status === 'checked_in' && today >= newOut) throw new Refusal('invalid_dates', 400, { field: 'checkOut' });
        await refuseIfClosed(tx, cur.institution, cur.roomTypeId, cur.checkOut, newOut);
        const added = nightsOf(cur.checkOut, newOut);
        const rt = (await tx.get('roomTypes', cur.roomTypeId))!;
        const rates: RoomBooking['nightlyRates'] = [];
        if (cur.charge === 'paid') for (const date of added) { const rate = await core.rateOn(tx, rt.id, date); if (!rate) throw new Refusal('rate_not_approved', 409, { date }); rates.push({ date, amountMinor: rate.amountMinor * cur.rooms, rateId: rate.id }); }
        const addedMinor = rates.reduce((s, n) => s + n.amountMinor, 0);
        const payment = core.parsePayment(body, A.paymentModes, addedMinor);
        if (payment && 'invalid' in payment) throw new Refusal(payment.invalid, payment.invalid === 'charge_changed' ? 409 : 400, { field: payment.invalid, amountMinor: addedMinor });
        let rollingNext: { rolling: NonNullable<RoomBooking['rolling']> } | Record<string, never> = {};
        if (cur.rolling) {
          const endMs = Date.parse(cur.rolling.endAt) + added.length * 86400000;
          await rollingFits(tx, rt, Date.parse(cur.rolling.startAt), endMs, cur.rolling.turnaroundMinutes, cur.rooms, cur.id);
          rollingNext = { rolling: { ...cur.rolling, endAt: new Date(endMs).toISOString() } };
          await adjustNights(tx, rt, [], 'booked', cur.rooms);
        } else await adjustNights(tx, rt, added, 'booked', cur.rooms);
        const extReceipt = payment && addedMinor ? await issueStayReceipt(tx, cur, { kind: 'extension', amountMinor: addedMinor, mode: payment.mode, by: op.actor.personId, at, ...(payment.reference ? { reference: redactText(payment.reference) } : {}) }) : null;
        const extension = { at, by: op.actor.personId, from: cur.checkOut, to: newOut, addedNights: added, addedMinor, ...(payment ? { payment } : {}) };
        const next = { checkOut: newOut, nights: [...cur.nights, ...added], nightlyRates: [...cur.nightlyRates, ...rates], amountMinor: cur.amountMinor + addedMinor, extensions: [...(cur.extensions ?? []), extension], ...rollingNext, ...(extReceipt ? { receipts: [...(cur.receipts ?? []), extReceipt] } : {}),
          version: cur.version + 1, history: [...cur.history, history(op, at, 'extended', { to: newOut, nights: added.length })] };
        if (!await tx.update('bookings', cur.id, { version: cur.version }, next)) throw new Retry();
        if (payment && addedMinor) await postPayment(tx, 'accommodation', { ...cur, id: cur.id + ':ext' + ((cur.extensions?.length ?? 0) + 1) }, addedMinor, payment.mode, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, extended: true, from: cur.checkOut, to: newOut, addedNights: added.length, addedMinor, ...(payment ? { paymentMode: payment.mode } : {}), businessDay: today }));
        return { booking: { ...cur, ...next } as RoomBooking, replayed: false };
      });
    },
    // Before check-in only: another kind of room for the same stay at the same total price (a different price means cancel and book again). Both counters change in one transaction.
    async moveKind(session: string, body: Record<string, unknown>, permissions: string[] = [P.booking.write]) {
      const op = await operation(session, 'accommodation.booking.move');
      const { booking, place } = await bookingIn(op, body.booking, permissions);
      const target = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const reason = text(body.reason, 5, 250);
      if (!target || target.institution !== booking.institution || target.status !== 'active') return refuse(op, 'room_type_not_found', 404, place, booking.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      if (booking.guests > booking.rooms * target.maxGuests) return refuse(op, 'guests_exceed_capacity', 400, place, booking.id);
      return transition(op, booking, place, 'confirmed', 'confirmed', 'moved_kind:' + target.id, async (tx, b, today, at) => {
        if (b.roomTypeId === target.id) throw new Refusal('same_room_type', 409);
        await refuseIfClosed(tx, b.institution, target.id, b.checkIn, b.checkOut);
        const rates: RoomBooking['nightlyRates'] = [];
        if (b.charge === 'paid' || target.charge === 'paid') for (const date of b.nights) { const rate = await core.rateOn(tx, target.id, date); if (target.charge === 'paid' && !rate) throw new Refusal('rate_not_approved', 409, { date }); if (rate) rates.push({ date, amountMinor: rate.amountMinor * b.rooms, rateId: rate.id }); }
        const total = target.charge === 'paid' ? rates.reduce((s, n) => s + n.amountMinor, 0) : 0;
        const oldFull = b.nightlyRates.reduce((s, n) => s + n.amountMinor, 0);
        if (total !== oldFull) throw new Refusal('price_differs', 409, { oldMinor: oldFull, newMinor: total });
        const future = b.nights.filter(d => d >= today);
        const targetFacility = await tx.get('facilities', target.facilityId);
        if (b.rolling) {
          if (targetFacility?.dayModel?.mode !== 'rolling') throw new Refusal('day_model_differs', 409);
          await rollingFits(tx, (await tx.get('roomTypes', target.id))!, Date.parse(b.rolling.startAt), Date.parse(b.rolling.endAt), targetFacility.dayModel.turnaroundMinutes, b.rooms);
          await adjustNights(tx, (await tx.get('roomTypes', target.id))!, [], 'booked', b.rooms);
          await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, [], 'booked', -b.rooms);
        } else {
          if (targetFacility?.dayModel?.mode === 'rolling') throw new Refusal('day_model_differs', 409);
          await adjustNights(tx, (await tx.get('roomTypes', target.id))!, future, 'booked', b.rooms);
          await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, future, 'booked', -b.rooms);
        }
        const facility = await tx.get('facilities', target.facilityId);
        return { set: { roomTypeId: target.id, roomTypeName: target.name, facilityId: target.facilityId, facilityName: facility?.name ?? '', nightlyRates: rates.length ? rates : b.nightlyRates, charge: target.charge },
          detail: { from: b.roomTypeId, to: target.id, reason: redactText(reason!), businessDay: today } };
      });
    },
    // During the stay: move one room of the stay to another ready room of the same kind. The old room goes to cleaning; the new one is taken in the same transaction.
    async reassignRoom(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.reassign_room');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.checkIn]);
      const from = typeof body.from === 'string' ? body.from.trim() : '', to = typeof body.to === 'string' ? body.to.trim() : '';
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      if (!from || !to || from === to) return refuse(op, 'invalid_room_labels', 400, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        await activeIn(tx, booking.institution, 'accommodation');
        const cur = (await tx.get('bookings', booking.id))!;
        if (cur.status !== 'checked_in' || !cur.roomIds?.length) throw new Refusal('invalid_booking_state', 409, { status: cur.status });
        const rooms = await tx.find('rooms', { roomTypeId: cur.roomTypeId });
        const old = rooms.find(r => r.label === from && cur.roomIds!.includes(r.id) && r.status === 'occupied' && r.bookingId === cur.id);
        const dest = rooms.find(r => r.label === to);
        if (!old) throw new Refusal('room_not_in_stay', 409, { room: from });
        if (!dest) throw new Refusal('room_not_found', 409, { room: to });
        if (dest.status !== 'ready' || dest.sanitationHold) throw new Refusal('room_not_ready', 409, { status: dest.sanitationHold ? 'sanitation_hold' : dest.status });
        const now = tx.now(), at = now.toISOString();
        const hist = (r: typeof old, action: string) => [...r.history, { at, by: op.actor.personId, action, detail: { booking: cur.number } }];
        if (!await tx.update('rooms', dest.id, { version: dest.version, status: 'ready' }, { status: 'occupied', bookingId: cur.id, version: dest.version + 1, history: hist(dest, 'occupied') })) throw new Retry();
        if (!await tx.update('rooms', old.id, { version: old.version, status: 'occupied' }, { status: 'dirty', version: old.version + 1, history: hist(old, 'vacated') }, ['bookingId'])) throw new Retry();
        await tx.insert('tasks', { id: randomUUID(), institution: old.institution, ...(old.jurisdiction ? { jurisdiction: old.jurisdiction } : {}), roomId: old.id, roomLabel: old.label, kind: 'turnover', sourceKey: 'turnover|' + cur.id + '|' + old.id + '|move' + ((cur.roomMoves?.length ?? 0) + 1),
          bookingId: cur.id, status: 'open', version: 1, createdBy: op.actor.personId, createdAt: at, updatedAt: at, history: [{ at, by: op.actor.personId, action: 'created', detail: { booking: cur.number } }], ...(old.synthetic ? { synthetic: true } : {}) });
        const roomIds = cur.roomIds.map(id => id === old.id ? dest.id : id);
        const labels = (cur.checkedIn?.roomLabels ?? []).map(l => l === old.label ? dest.label : l);
        const next = { roomIds, checkedIn: { ...cur.checkedIn!, roomLabels: labels }, roomMoves: [...(cur.roomMoves ?? []), { at, by: op.actor.personId, from: old.label, to: dest.label, reason: reason! }], version: cur.version + 1,
          history: [...cur.history, history(op, at, 'room_moved', { from: old.label, to: dest.label })] };
        if (!await tx.update('bookings', cur.id, { version: cur.version, status: 'checked_in' }, next)) throw new Retry();
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, from: old.label, to: dest.label, reason: redactText(reason!) }));
        return { booking: { ...cur, ...next } as RoomBooking, replayed: false };
      });
    },

    // ---- Room blocks: requested by the configurer, decided by an independent room.block.approve holder (authority instrument). ----
    async requestBlock(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.block.request');
      const roomType = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const place = roomType ? placeOf(roomType) : null;
      await require(op, [P.configure], place, typeof body.roomType === 'string' ? body.roomType.slice(0, 64) : undefined);
      const from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
      const units = Number(body.units), reason = text(body.reason, 5, 250);
      const invalid = !from || !to || to <= from || from < istDay(op.at) || daysBetween(from, to) > 31 ? 'invalid_dates' : !Number.isInteger(units) || units < 1 || units > roomType!.units ? 'invalid_units' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place!, roomType!.id, { field: invalid });
      const block: RoomBlock = { id: randomUUID(), institution: roomType!.institution, jurisdiction: roomType!.jurisdiction, roomTypeId: roomType!.id, roomTypeName: roomType!.name,
        from: from!, to: to!, nights: nightsOf(from!, to!), units, reason: reason!, status: 'pending', requestedBy: op.actor.personId, requestedAt: op.at.toISOString(), ...synthetic(op),
        ...withEscalation(op.actor, 'room.block.approve', op.at.toISOString()) };
      return guarded(op, place!, block.id, async tx => {
        await activeIn(tx, block.institution, 'accommodation', ['suspended']);
        await tx.insert('blocks', block);
        await tx.append(event(op, 'allowed', place!, block.id, { roomType: block.roomTypeId, from: block.from, to: block.to, units, reason: redactText(reason!),
          ...(block.escalation ? { escalatedTo: block.escalation.to, escalation: block.escalation.reason } : {}) }));
        return block;
      });
    },
    async decideBlock(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.block.decide');
      const block = typeof body.block === 'string' && uuidPattern.test(body.block) ? await store.get('blocks', body.block) : null;
      const place = block ? placeOf(block) : null;
      const permission = P.booking.blockApprove, extra = { initiatorPersonId: block?.requestedBy, amountMinor: 0 };
      if (block && block.requestedBy === op.actor.personId && can(op, permission, place!, { ...extra, initiatorPersonId: block.requestedBy + ':other' })) return refuse(op, 'self_review_refused', 403, place!, block.id);
      await require(op, [permission], place, block?.id, extra);
      // Same-person rule: an escalated block is the EO's to decide, the others the supervisor's (src/escalation.ts).
      const escalated = op.actor.assignment?.eoFinal ? escalationRefusal(op.actor.assignment, block!) : null;
      if (escalated) return refuse(op, escalated, 403, place!, block!.id);
      const authority = core.decide(op, permission, place!, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place!, block!.id);
      return guarded(op, place!, block!.id, async tx => {
        await activeIn(tx, block!.institution, 'accommodation', ['suspended']);
        const at = tx.now().toISOString(), today = istDay(tx.now());
        if (decision === 'approve') {
          if (block!.from < today) throw new Refusal('invalid_dates', 409);
          await adjustNights(tx, (await tx.get('roomTypes', block!.roomTypeId))!, block!.nights, 'blocked', block!.units);
        }
        const set = { status: decision === 'approve' ? 'active' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason!, authorityReference: authority?.authorityReference ?? '' };
        if (!await tx.update('blocks', block!.id, { status: 'pending' }, set)) throw new Refusal('block_already_decided', 409);
        await tx.append({ ...event(op, 'allowed', place!, block!.id, { roomType: block!.roomTypeId, units: block!.units, nights: block!.nights.length, requestedBy: block!.requestedBy, decision,
          authorityReference: redactText(set.authorityReference), decisionReason: redactText(reason!) }), action: 'accommodation.block.' + decision });
        return { ...block!, ...set };
      });
    },
    async releaseBlock(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.block.release');
      const block = typeof body.block === 'string' && uuidPattern.test(body.block) ? await store.get('blocks', body.block) : null;
      const place = block ? placeOf(block) : null;
      await require(op, [P.configure, P.booking.blockApprove], place, block?.id, readAs(op));
      return guarded(op, place!, block!.id, async tx => {
        await activeIn(tx, block!.institution, 'accommodation', ['suspended']);
        const at = tx.now().toISOString(), today = istDay(tx.now());
        if (!await tx.update('blocks', block!.id, { status: 'active' }, { status: 'released', releasedBy: op.actor.personId, releasedAt: at })) throw new Refusal('block_not_active', 409);
        const nights = block!.nights.filter(d => d >= today);
        if (nights.length) await adjustNights(tx, (await tx.get('roomTypes', block!.roomTypeId))!, nights, 'blocked', -block!.units);
        await tx.append(event(op, 'allowed', place!, block!.id, { roomType: block!.roomTypeId, units: block!.units, releasedNights: nights.length }));
        return { ...block!, status: 'released' as const };
      });
    },



    // A copy of a receipt for the guest. Counted and recorded; it posts nothing and adds no revenue. Whoever may read the booking may print.
    async receiptCopy(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.receipt.copy');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      const number = typeof body.receipt === 'string' ? body.receipt : '';
      if (!(booking.receipts ?? []).some(r => r.number === number)) return refuse(op, 'receipt_not_found', 404, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        const cur = (await tx.get('bookings', booking.id))!;
        const at = tx.now().toISOString();
        const receipts = (cur.receipts ?? []).map(r => r.number === number ? { ...r, copies: r.copies + 1, lastCopyAt: at } : r);
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { receipts, version: cur.version + 1 })) throw new Retry();
        const receipt = receipts.find(r => r.number === number)!;
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, receiptCopy: receipt.number, copy: receipt.copies, journalPosted: false }));
        return { receipt, copy: receipt.copies, booking: cur.number };
      });
    },

    // ---- Optional guest deposit (off until the EO and DC switch it on): collect, deductions the EO approves, a guest's dispute, one return. ----
    async depositCollect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.collect');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      return guarded(op, place, booking.id, async tx => {
        await activeIn(tx, booking.institution, 'accommodation');
        const setting = await activeDeposit(tx, booking.institution);
        if (!setting.enabled) throw new Refusal('deposits_not_enabled', 409);
        const cur = (await tx.get('bookings', booking.id))!;
        if (cur.deposit) { if (cur.deposit.collectedBy === op.actor.personId && cur.deposit.status === 'held') return { booking: cur, replayed: true }; throw new Refusal('deposit_exists', 409); }
        if (cur.status !== 'confirmed' && cur.status !== 'checked_in') throw new Refusal('invalid_booking_state', 409, { status: cur.status });
        const amountMinor = setting.amountMinor * cur.rooms;
        const pay = core.parsePayment(body, policy.accommodation.paymentModes, amountMinor);
        if (!pay || 'invalid' in pay) throw new Refusal(pay ? pay.invalid : 'payment_required', 400, { field: pay ? pay.invalid : 'payment' });
        const now = tx.now(), at = now.toISOString();
        const receipt = await issueStayReceipt(tx, cur, { kind: 'deposit', amountMinor, mode: pay.mode, by: op.actor.personId, at, ...(pay.reference ? { reference: redactText(pay.reference) } : {}) });
        const deposit: NonNullable<RoomBooking['deposit']> = { amountMinor, mode: pay.mode, collectedAt: at, collectedBy: op.actor.personId, status: 'held', deductedMinor: 0, returnedMinor: 0, deductions: [] };
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { deposit, receipts: [...(cur.receipts ?? []), receipt], version: cur.version + 1, history: [...cur.history, history(op, at, 'deposit_collected', { amountMinor })] })) throw new Retry();
        await postDepositHeld(tx, cur, amountMinor, pay.mode, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, deposit: 'collected', amountMinor, paymentMode: pay.mode, receipt: receipt.number }));
        return { booking: { ...cur, deposit } as RoomBooking, replayed: false };
      });
    },
    async depositDeduct(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.deduct');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      const reason = text(body.reason, 5, 250), amountMinor = Math.round(Number(body.amountRupees) * 100);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      if (!Number.isInteger(amountMinor) || amountMinor < 1) return refuse(op, 'invalid_amount', 400, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        const cur = (await tx.get('bookings', booking.id))!;
        const d = cur.deposit;
        if (!d || d.status !== 'held') throw new Refusal(d ? 'deposit_not_open' : 'no_deposit', 409);
        const pending = d.deductions.filter(x => x.status === 'pending').reduce((x, y) => x + y.amountMinor, 0);
        if (amountMinor + d.deductedMinor + pending > d.amountMinor) throw new Refusal('deduction_exceeds_deposit', 409, { held: d.amountMinor - d.deductedMinor - pending });
        const at = tx.now().toISOString(), id = randomUUID();
        const next = { ...d, deductions: [...d.deductions, { id, amountMinor, reason, askedBy: op.actor.personId, askedAt: at, status: 'pending' as const }] };
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { deposit: next, version: cur.version + 1, history: [...cur.history, history(op, at, 'deposit_deduction_asked', { amountMinor })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, deposit: 'deduction_asked', amountMinor, decisionReason: redactText(reason) }));
        return { booking: { ...cur, deposit: next } as RoomBooking, deduction: id };
      });
    },
    // The EO decides a deduction (never the one who asked). A guest's dispute holds the deposit until the EO has decided.
    async depositDecide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.decide');
      // The administrator or the Executive Officer decides what part of a deposit is kept; never the person who asked.
      const { booking, place } = await bookingIn(op, body.booking, readPermissions);
      if (!can(op, P.configure, place) && !eoSeatAt(op, booking.institution)) return refuse(op, 'permission_denied', 403, place, booking.id);
      const decision = body.decision === 'approve' || body.decision === 'reject' || body.decision === 'dispute' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        const cur = (await tx.get('bookings', booking.id))!;
        const d = cur.deposit, ded = d?.deductions.find(x => x.id === body.deduction);
        if (!d || !ded) throw new Refusal('deduction_not_found', 404);
        if (decision !== 'dispute' && ded.askedBy === op.actor.personId) throw new Refusal('self_review_refused', 403);
        if (ded.status !== 'pending' && !(ded.status === 'disputed' && decision !== 'dispute')) throw new Refusal('deduction_already_decided', 409);
        const now = tx.now(), at = now.toISOString();
        const status = decision === 'approve' ? 'approved' as const : decision === 'reject' ? 'rejected' as const : 'disputed' as const;
        const deductions = d.deductions.map(x => x.id === ded.id ? { ...x, status, decidedBy: op.actor.personId, decidedAt: at, decisionReason: reason } : x);
        const deductedMinor = d.deductedMinor + (status === 'approved' ? ded.amountMinor : 0);
        const next = { ...d, deductions, deductedMinor, status: deductions.some(x => x.status === 'disputed') ? 'disputed' as const : d.status === 'returned' ? 'returned' as const : 'held' as const };
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { deposit: next, version: cur.version + 1, history: [...cur.history, history(op, at, 'deposit_deduction_' + status, { amountMinor: ded.amountMinor })] })) throw new Retry();
        if (status === 'approved') await postDepositDeduction(tx, cur, ded.id, ded.amountMinor, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, deposit: 'deduction_' + status, amountMinor: ded.amountMinor, decisionReason: redactText(reason) }));
        return { booking: { ...cur, deposit: next } as RoomBooking };
      });
    },
    // One return of what is left, after the stay has ended; refused while a deduction waits or is disputed, and refused a second time.
    async depositReturn(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.return');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      return guarded(op, place, booking.id, async tx => {
        const cur = (await tx.get('bookings', booking.id))!;
        const d = cur.deposit;
        if (!d) throw new Refusal('no_deposit', 409);
        if (d.status === 'returned') throw new Refusal('deposit_already_returned', 409);
        if (d.status === 'disputed' || d.deductions.some(x => x.status === 'pending' || x.status === 'disputed')) throw new Refusal('deduction_unresolved', 409);
        if (cur.status !== 'checked_out' && cur.status !== 'cancelled') throw new Refusal('stay_not_ended', 409, { status: cur.status });
        const back = d.amountMinor - d.deductedMinor;
        const pay = typeof body.mode === 'string' ? body.mode : d.mode;
        const now = tx.now(), at = now.toISOString();
        const next = { ...d, status: 'returned' as const, returnedMinor: back, returnedAt: at, returnedBy: op.actor.personId };
        const receipt = back > 0 ? await issueStayReceipt(tx, cur, { kind: 'deposit_return', amountMinor: back, mode: pay, by: op.actor.personId, at }) : null;
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { deposit: next, ...(receipt ? { receipts: [...(cur.receipts ?? []), receipt] } : {}), version: cur.version + 1, history: [...cur.history, history(op, at, 'deposit_returned', { amountMinor: back })] })) throw new Retry();
        if (back > 0) await postDepositReturned(tx, cur, back, pay === 'cash' ? 'cash' : d.mode, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, deposit: 'returned', amountMinor: back, deductedMinor: d.deductedMinor }));
        return { booking: { ...cur, deposit: next } as RoomBooking };
      });
    },

    // Before check-in: the same stay on other dates (same kind and number of rooms). The old nights are freed and the new ones taken in one transaction; the total must stay the same (a different price means cancel and book again).
    async reschedule(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.booking.reschedule');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.write]);
      const checkIn = validDay(body.checkIn) ? body.checkIn : null, checkOut = validDay(body.checkOut) ? body.checkOut : null;
      const reason = text(body.reason, 5, 250);
      if (!checkIn || !checkOut || checkOut <= checkIn) return refuse(op, 'invalid_dates', 400, place, booking.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, booking.id);
      if (booking.complimentary) return refuse(op, 'complimentary_extension_needs_approval', 409, place, booking.id);
      if (checkIn === booking.checkIn && checkOut === booking.checkOut) return refuse(op, 'dates_unchanged', 409, place, booking.id);
      const A = { ...policy.accommodation, maxNights: (await activeChannelLimits(store, booking.institution, { maxNights: policy.accommodation.maxNights, maxRooms: policy.accommodation.maxRoomsPerBooking })).maxNights };
      return transition(op, booking, place, 'confirmed', 'confirmed', 'rescheduled:' + checkIn + ':' + checkOut, async (tx, b, today, at) => {
        if (checkIn < today) throw new Refusal('arrival_in_past', 400);
        if (daysBetween(today, checkIn) > A.advanceDays) throw new Refusal('beyond_booking_window', 400);
        if (daysBetween(checkIn, checkOut) > A.maxNights) throw new Refusal('too_many_nights', 400);
        const rt = (await tx.get('roomTypes', b.roomTypeId))!;
        if (rt.status !== 'active') throw new Refusal('room_type_not_found', 404);
        await refuseIfClosed(tx, b.institution, rt.id, checkIn, checkOut);
        const nights = nightsOf(checkIn, checkOut);
        const rates: RoomBooking['nightlyRates'] = [];
        if (b.charge === 'paid') for (const date of nights) { const rate = await core.rateOn(tx, rt.id, date); if (!rate) throw new Refusal('rate_not_approved', 409, { date }); rates.push({ date, amountMinor: rate.amountMinor * b.rooms, rateId: rate.id }); }
        const oldFull = b.nightlyRates.reduce((x, n) => x + n.amountMinor, 0), newFull = rates.reduce((x, n) => x + n.amountMinor, 0);
        if (newFull !== oldFull) throw new Refusal('price_differs', 409, { oldMinor: oldFull, newMinor: newFull });
        let rolling: RoomBooking['rolling'] | undefined;
        if (b.rolling) {
          const startMs = Math.max(rollingStart(checkIn, b.rolling.arrivalTime), checkIn === today ? tx.now().getTime() : 0), endMs = rollingStart(checkIn, b.rolling.arrivalTime) + nights.length * 86400000;
          await rollingFits(tx, rt, startMs, endMs, b.rolling.turnaroundMinutes, b.rooms, b.id);
          rolling = { ...b.rolling, startAt: new Date(startMs).toISOString(), endAt: new Date(endMs).toISOString() };
          await adjustNights(tx, rt, [], 'booked', b.rooms);
        } else {
          // Free the old nights first, then take the new ones; either refusal rolls the whole change back.
          const oldFuture = b.nights.filter(d => d >= today);
          if (oldFuture.length) await adjustNights(tx, rt, oldFuture, 'booked', -b.rooms);
          const fresh = (await tx.get('roomTypes', rt.id))!;
          await adjustNights(tx, fresh, nights, 'booked', b.rooms);
        }
        return { set: { checkIn, checkOut, nights, nightlyRates: rates, ...(rolling ? { rolling } : {}), rescheduled: [...(b.rescheduled ?? []), { at, by: op.actor.personId, from: { checkIn: b.checkIn, checkOut: b.checkOut }, reason: reason! }] },
          detail: { from: b.checkIn + '/' + b.checkOut, to: checkIn + '/' + checkOut, reason: redactText(reason!), businessDay: today } };
      });
    },
    // ---- Closures: the cases a closure leaves, resolved one at a time by an authorised person (nothing is cancelled automatically). ----
    async closureView(session: string, changeId: unknown) {
      const op = await operation(session, 'accommodation.closure.read');
      const change = typeof changeId === 'string' && uuidPattern.test(changeId) ? await store.get('stayChanges', changeId) : null;
      if (!change || change.kind !== 'closure') return refuse(op, 'change_not_found', 404);
      const place = { id: change.institution, jurisdiction: change.jurisdiction };
      await require(op, [...readPermissions], place, change.id);
      const bookings = await store.find('bookings', { institution: change.institution }, 20000);
      const affected = closureAffected(change as StayChangeRow, bookings);
      const types = await store.find('roomTypes', { institution: change.institution, status: 'active' }, 500);
      const closedIds = change.payload.roomTypes as string[];
      const open = await activeClosures(store, change.institution);
      const from = String(change.payload.from), to = String(change.payload.to);
      const cases = await Promise.all(affected.map(async b => {
        const alternatives: { id: string; name: string; facility: string; sameTotal: boolean; priceMinor: number | null }[] = [];
        if (b.status === 'confirmed') for (const t of types) {
          if (closedIds.includes(t.id) || t.maxGuests * b.rooms < b.guests || t.id === b.roomTypeId || open.some(c => closureCovers(c, t.id, b.checkIn, b.checkOut))) continue;
          const grid = await availability(b.institution, [t], b.checkIn, daysBetween(b.checkIn, b.checkOut), istDay(op.at));
          if (grid[0].nights.some(n => n.available < b.rooms)) continue;
          let total: number | null = 0;
          if (t.charge === 'paid') for (const n of b.nights) { const r = await core.rateOn(store, t.id, n); if (!r) { total = null; break; } total += r.amountMinor * b.rooms; } 
          const old = b.nightlyRates.reduce((x, n) => x + n.amountMinor, 0);
          alternatives.push({ id: t.id, name: t.name, facility: (await store.get('facilities', t.facilityId))?.name ?? '', sameTotal: total === old, priceMinor: total });
        }
        const paid = b.payment ? b.amountMinor : 0;
        const unusedShare = b.status === 'checked_in' && b.nights.length ? b.nights.filter(d => d >= istDay(op.at)).length / b.nights.length : 1;
        return { ...closureCaseLine(b), alternatives, refundIfCancelledMinor: b.status === 'checked_in' ? Math.floor(paid * unusedShare) : paid };
      }));
      return { change: { id: change.id, status: change.status, from, to, facility: change.payload.facilityName, roomTypes: change.payload.roomTypeNames, reason: change.reason, reopened: change.payload.reopened ?? null },
        cases, summary: { open: cases.length, refundMinor: cases.reduce((s, c) => s + c.refundIfCancelledMinor, 0), notified: cases.filter(c => c.notified).length } };
    },
    // action: reassign (another kind of room at the same total), cancel (temple cancels, full refund of what was paid; an unpaid hold is simply released), interrupt (a guest already in the house leaves; unused nights refunded).
    async closureResolve(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.closure.resolve');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('stayChanges', body.change) : null;
      if (!change || change.kind !== 'closure') return refuse(op, 'change_not_found', 404);
      const place = { id: change.institution, jurisdiction: change.jurisdiction };
      const { booking } = await bookingIn(op, body.booking, [P.configure]);
      if (change.status !== 'approved' || change.payload.reopened) return refuse(op, 'closure_not_active', 409, place, change.id);
      if (!closureAffected(change as StayChangeRow, [booking]).length) return refuse(op, 'not_affected', 409, place, booking.id);
      const note = text(body.reason, 5, 200) ?? 'Resolved';
      const reason = `Closure of ${String(change.payload.facilityName)} ${String(change.payload.from)} to ${String(change.payload.to)}: ${note}`.slice(0, 250);
      if (body.action === 'reassign') return full.moveKind(session, { booking: booking.id, roomType: body.roomType, reason }, [P.configure]);
      if (body.action === 'interrupt') return full.interruptStay(session, { booking: booking.id, reason });
      if (body.action === 'cancel') {
        if (booking.status === 'confirmed') return full.templeCancel(session, { booking: booking.id, reason });
        if (booking.status === 'awaiting_payment') return transition(op, booking, placeOf(booking), 'awaiting_payment', 'cancelled', 'temple_cancelled', async (tx, b, today, at) => {
          const released = b.nights.filter(d => d >= today);
          if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
          return { set: { cancelled: { at, by: op.actor.personId, reason, kind: 'temple' as const, refundDueMinor: 0, released, policyVersion: b.cancelPolicy?.version ?? 0, refundPercent: 0 } }, detail: { kind: 'temple', unpaidHold: true, releasedNights: released.length, businessDay: today } };
        });
        return refuse(op, 'use_interrupt_for_guest_in_house', 409, place, booking.id);
      }
      return refuse(op, 'invalid_action', 400, place, booking.id);
    },
    // Tells the guests of affected stays (a simulated SMS: the text is in the evidence trail, the phone never is). One booking, or every affected one not yet told.
    async closureNotify(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.closure.notify');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('stayChanges', body.change) : null;
      if (!change || change.kind !== 'closure') return refuse(op, 'change_not_found', 404);
      const place = { id: change.institution, jurisdiction: change.jurisdiction };
      if (!eoSeatAt(op, change.institution)) await require(op, [P.configure], place, change.id);
      if (change.status !== 'approved') return refuse(op, 'closure_not_active', 409, place, change.id);
      const one = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const todo = closureAffected(change as StayChangeRow, await store.find('bookings', { institution: change.institution }, 20000)).filter(b => (!one || b.id === one) && !b.history.some(h => h.action === 'closure_notified'));
      const text1 = `${change.payload.facilityName} is closed from ${change.payload.from} to ${change.payload.to}. We will contact you about your stay`;
      const ids: string[] = [];
      for (const b of todo) await guarded(op, place, b.id, async tx => {
        const cur = (await tx.get('bookings', b.id))!;
        if (cur.history.some(h => h.action === 'closure_notified')) return null;
        const at = tx.now().toISOString();
        if (!await tx.update('bookings', cur.id, { version: cur.version }, { version: cur.version + 1, history: [...cur.history, history(op, at, 'closure_notified', { change: change.id })] })) throw new Retry();
        await tx.append(event(op, 'allowed', place, cur.id, { number: cur.number, closureNotice: change.id, channel: 'sms-simulated', message: redactText(`${text1} (booking ${cur.number}).`) }));
        ids.push(cur.id); return null;
      });
      return { notified: ids.length, bookings: ids };
    },
    // The closure ends: sales resume. Only the Executive Officer; the unresolved stays stay as they are.
    async closureReopen(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.closure.reopen');
      const change = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('stayChanges', body.change) : null;
      if (!change || change.kind !== 'closure') return refuse(op, 'change_not_found', 404);
      const place = { id: change.institution, jurisdiction: change.jurisdiction };
      if (!eoSeatAt(op, change.institution)) return refuse(op, 'permission_denied', 403, place, change.id);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, change.id);
      return guarded(op, place, change.id, async tx => {
        const cur = (await tx.get('stayChanges', change.id))!;
        if (cur.status !== 'approved' || cur.payload.reopened) throw new Refusal('closure_not_active', 409);
        const at = tx.now().toISOString();
        if (!await tx.update('stayChanges', cur.id, { status: 'approved' }, { payload: { ...cur.payload, reopened: { at, by: op.actor.personId, reason } }, history: [...cur.history, { at, by: op.actor.personId, action: 'reopened' }] })) throw new Refusal('closure_not_active', 409);
        await tx.append(event(op, 'allowed', place, cur.id, { closure: cur.id, reopened: true, decisionReason: redactText(reason) }));
        return { change: cur.id, reopened: true };
      });
    },
    // ---- Public read: availability of one temple's active room types by public registry code (no booking data, no guest data). ----
    async publicAvailability(code: string, from?: string | null, temple?: { id: string; name: string; registryCode: string } | null) {
      if (!temple) return null;
      if ((await core.moduleOf(temple.id, 'accommodation')).state !== 'active') return null;
      const start = validDay(from) && from >= istDay(core.clock()) ? from : istDay(core.clock());
      const types = (await store.find('roomTypes', { institution: temple.id, status: 'active' }, 500));
      const facilities = await store.find('facilities', { institution: temple.id }, 500);
      const grid = await availability(temple.id, types, start, 7, istDay(core.clock()));
      return { temple: { name: temple.name, registryCode: code }, from: start, roomTypes: await Promise.all(grid.map(async g => ({
        id: g.roomType.id, name: g.roomType.name, facility: facilities.find(f => f.id === g.roomType.facilityId)?.name ?? '', maxGuests: g.roomType.maxGuests, charge: g.roomType.charge, climate: g.roomType.climate ?? null, sold: g.roomType.sold ?? 'room', accessible: !!g.roomType.accessible, amenities: g.roomType.amenities ?? null,
        rateMinor: g.roomType.charge === 'paid' ? (await core.rateOn(store, g.roomType.id, start))?.amountMinor ?? null : 0,
        nights: g.nights.map(n => ({ date: n.date, available: n.available })) }))) };
    },
  };
  return full;
}
export type Accommodation = ReturnType<typeof makeAccommodation>;
