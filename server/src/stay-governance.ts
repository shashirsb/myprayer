// Accommodation governance (Red Team Phase 5, ChatGPT 2026-12-24). One small engine for the four things that must be approved before they change
// how stays work: a kind of room offered on the temple website (online), a versioned cancellation and refund policy (cancel_policy), the limits
// inside which the EO alone may approve a free or concession stay (comp_limits), and one complimentary stay (complimentary).
// The line is the module's usual one: the Accommodation administrator (or the EO) asks, the EO approves, the District Commissioner approves.
// An EO's own ask skips his step and goes to the DC, never to himself. A complimentary stay inside the limits is decided by the EO alone, unless
// the EO raised it. Nothing here moves money: the booking made from an approved complimentary stay carries a charge of zero and a separate value.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, addDays, daysBetween, hospitalityCore, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { defaultCancelRules } from './hospitality-store.ts';
import type { CancelRules, HospitalityStore, HospitalityTx, RoomType, StayChange, StayChangeKind } from './hospitality-store.ts';
import { grantedPermissions, placeSeatsFor } from './roles.ts';
import type { Assignment } from './roles.ts';
import { istDay } from './settlement.ts';
import { activeTariffRoute } from './tariff-route.ts';
export { activeTariffRoute } from './tariff-route.ts';

export const stayProposerRoles = ['accommodation-administrator', 'accommodation-supervisor', 'executive-officer'];
// Phase 6: the same ask, EO and DC route for putting a paid prasada item online; the prasada administrator (and the kitchen lead who runs it) may ask.
export const mealProposerRoles = ['prasada-administrator', 'module-supervisor', 'kitchen-lead', 'executive-officer'];
// Phase 8: the same ask, EO and DC route for putting a deity home booking online; the ritual lead (and the EO) may ask.
export const ritualProposerRoles = ['rituals-administrator', 'ritual-lead', 'executive-officer'];
export const stayDeciderRole = 'executive-officer';
export const defaultCompLimits = { maxNights: 3, maxValueMinor: 200_000 };
export type CompLimits = typeof defaultCompLimits;
const kinds: StayChangeKind[] = ['online', 'online_meal', 'cancel_policy', 'comp_limits', 'complimentary', 'closure', 'deposits', 'channel_limits', 'meal_tariff', 'tariff_route', 'online_deity'];
const mealKinds: StayChangeKind[] = ['online_meal', 'meal_tariff', 'tariff_route'];
const readPermissions = ['room.booking.read', 'room.booking.write', 'slot.configure', 'tariff.propose', 'tariff.approve', 'temple.operations.read', 'registry.approve'];

// The cancellation policy in force on an IST day: the newest approved version that has started; the built-in pilot default before any is approved.
export async function activeCancelPolicy(reader: Pick<HospitalityTx, 'find'>, institution: string, day: string) {
  const approved = (await reader.find('stayChanges', { institution, kind: 'cancel_policy', status: 'approved' })).filter(c => (c.effectiveFrom ?? '') <= day)
    .sort((a, b) => (b.effectiveFrom ?? '').localeCompare(a.effectiveFrom ?? '') || (b.version ?? 0) - (a.version ?? 0));
  const top = approved[0];
  return top ? { changeId: top.id as string | null, version: top.version ?? 1, rules: top.payload.rules as CancelRules } : { changeId: null as string | null, version: 0, rules: defaultCancelRules };
}
// Whether guest deposits are on at this temple, and the amount per room: the newest approved 'deposits' change; off until one is approved.
export async function activeDeposit(reader: Pick<HospitalityTx, 'find'>, institution: string): Promise<{ enabled: boolean; amountMinor: number; changeId: string | null }> {
  const approved = (await reader.find('stayChanges', { institution, kind: 'deposits', status: 'approved' })).sort((a, b) => (b.dc?.at ?? b.eo?.at ?? '').localeCompare(a.dc?.at ?? a.eo?.at ?? ''));
  return approved[0] ? { enabled: approved[0].payload.enabled === true, amountMinor: Number(approved[0].payload.amountMinor ?? 0), changeId: approved[0].id } : { enabled: false, amountMinor: 0, changeId: null };
}
// The most nights and rooms one booking can have at the front desk of this temple: the newest approved 'channel_limits' change, else the provisional defaults. (Devotees booking online have the department's own, smaller limits.)
export async function activeChannelLimits(reader: Pick<HospitalityTx, 'find'>, institution: string, defaults: { maxNights: number; maxRooms: number }): Promise<{ maxNights: number; maxRooms: number; changeId: string | null }> {
  const approved = (await reader.find('stayChanges', { institution, kind: 'channel_limits', status: 'approved' })).sort((a, b) => (b.dc?.at ?? '').localeCompare(a.dc?.at ?? ''));
  return approved[0] ? { maxNights: Number(approved[0].payload.maxNights), maxRooms: Number(approved[0].payload.maxRooms), changeId: approved[0].id } : { ...defaults, changeId: null };
}
export async function activeCompLimits(reader: Pick<HospitalityTx, 'find'>, institution: string): Promise<CompLimits> {
  const approved = (await reader.find('stayChanges', { institution, kind: 'comp_limits', status: 'approved' })).sort((a, b) => (b.dc?.at ?? '').localeCompare(a.dc?.at ?? ''));
  return approved[0] ? approved[0].payload as CompLimits : defaultCompLimits;
}
// What a cancellation refunds, by the booking's own policy snapshot (never the current one). Percent is of the amount paid.
export function refundFor(rules: CancelRules, kind: 'cancel' | 'temple_before' | 'temple_interrupt', today: string, checkIn: string, paidMinor: number, unusedShare: number) {
  if (kind === 'temple_before') return { percent: 100, refundMinor: paidMinor, rule: 'The temple cancelled before arrival: full refund' };
  if (kind === 'temple_interrupt') { const refundMinor = Math.floor(paidMinor * unusedShare); return { percent: Math.round(unusedShare * 100), refundMinor, rule: 'The temple ended the stay early: unused nights refunded' }; }
  const lead = daysBetween(today, checkIn);
  if (lead > 0) {
    if (rules.ladderEnabled && rules.ladder.length) { const step = [...rules.ladder].sort((a, b) => b.minDaysBefore - a.minDaysBefore).find(l => lead >= l.minDaysBefore); const pct = step?.refundPercent ?? 0;
      return { percent: pct, refundMinor: Math.floor(paidMinor * pct / 100), rule: `Cancelled ${lead} day(s) before arrival: ${pct}% by the refund ladder` }; }
    const full = rules.beforeArrivalDay === 'full'; return { percent: full ? 100 : 0, refundMinor: full ? paidMinor : 0, rule: full ? 'Cancelled before the arrival day: full refund' : 'Cancelled before the arrival day: no refund' };
  }
  if (lead === 0) { const full = rules.arrivalDay === 'full'; return { percent: full ? 100 : 0, refundMinor: full ? paidMinor : 0, rule: full ? 'Cancelled on the arrival day: full refund' : 'Cancelled on the arrival day: no refund' }; }
  const full = rules.noShow === 'full'; return { percent: full ? 100 : 0, refundMinor: full ? paidMinor : 0, rule: full ? 'No-show: full refund' : 'No-show: no refund' };
}
const validRules = (raw: unknown): CancelRules | null => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const fn = (v: unknown) => v === 'full' || v === 'none' ? v : null;
  const b = fn(r.beforeArrivalDay), a = fn(r.arrivalDay), n = fn(r.noShow);
  const ed = r.earlyDeparture === 'none' || r.earlyDeparture === 'unused' ? r.earlyDeparture : null;
  const ladderEnabled = r.ladderEnabled === true;
  const ladderRaw = Array.isArray(r.ladder) ? r.ladder : [];
  if (!b || !a || !n || !ed || ladderRaw.length > 6) return null;
  const ladder: { minDaysBefore: number; refundPercent: number }[] = [];
  for (const l of ladderRaw) { const x = l as Record<string, unknown>; const d = Number(x.minDaysBefore), p = Number(x.refundPercent);
    if (!Number.isInteger(d) || d < 1 || d > 365 || !Number.isInteger(p) || p < 0 || p > 100) return null; ladder.push({ minDaysBefore: d, refundPercent: p }); }
  if (ladderEnabled && !ladder.length) return null;
  return { beforeArrivalDay: b, arrivalDay: a, noShow: n, templeBeforeCheckIn: 'full', templeInterrupt: 'unused', earlyDeparture: ed, ladderEnabled, ladder };
};

export function makeStayGovernance(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, guarded, activeIn } = core;
  const seatsWith = (op: Operation, institution: string, roles: string[]) =>
    op.actor.assignment ? placeSeatsFor(op.actor.assignment).filter((x: Assignment) => x.institution === institution && roles.includes(x.role)) : [];
  // The Executive Officer's own seat decides. An acting seat handed over by the officer decides only while it holds the room-approval power (core.decide honours its end date, the order's
  // amount cap, the module limit and independence); an acting seat for some other power never counts, even though it copies the officer's role name.
  const decidesAsEo = (op: Operation, institution: string, jurisdiction: string, initiatorPersonId: string | undefined, amountMinor: number) => {
    const seats = seatsWith(op, institution, [stayDeciderRole]);
    if (seats.some((x: Assignment) => !x.delegation)) return true;
    return seats.length > 0 && !!core.decide(op, 'room.block.approve', { id: institution, jurisdiction }, { initiatorPersonId, amountMinor });
  };
  const entry = (op: Operation, at: string, action: string) => ({ at, by: op.actor.personId, action });
  const view = (c: StayChange) => { const { ...rest } = c; return rest; };

  async function priceOf(tx: Pick<HospitalityTx, 'find'>, roomType: RoomType, checkIn: string, checkOut: string, rooms: number) {
    let total = 0;
    for (let d = checkIn; d < checkOut; d = addDays(d, 1)) { const rate = await core.rateOn(tx, roomType.id, d); if (!rate) return null; total += rate.amountMinor * rooms; }
    return total;
  }

  return {
    // The Online stays, Cancellation policy and Complimentary page: everything with its state, and what this person may do.
    async view(session: string) {
      const op = await operation(session, 'stay.governance.read');
      const { temple } = await core.ownTemple(op, readPermissions, true);
      const changes = (await store.find('stayChanges', { institution: temple.id }, 500)).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
      const roomTypes = await store.find('roomTypes', { institution: temple.id }, 500);
      const facilities = await store.find('facilities', { institution: temple.id }, 500);
      const today = istDay(op.at);
      const policy = await activeCancelPolicy(store, temple.id, today);
      const limits = await activeCompLimits(store, temple.id);
      const isEo = decidesAsEo(op, temple.id, temple.jurisdiction, undefined, 0);
      const a = op.actor.assignment, dc = !!a && grantedPermissions(a).includes('registry.approve');
      const deposit = await activeDeposit(store, temple.id);
      const channel = await activeChannelLimits(store, temple.id, { maxNights: core.policy.accommodation.maxNights, maxRooms: core.policy.accommodation.maxRoomsPerBooking });
      return { temple: { id: temple.id, name: temple.name }, personId: op.actor.personId, today, changes: changes.map(view), tariffRoute: await activeTariffRoute(store, temple.id), policy, limits, deposit, channelLimits: { counter: { maxNights: channel.maxNights, maxRooms: channel.maxRooms, advanceDays: core.policy.accommodation.advanceDays } },
        facilities: facilities.filter(f => f.status === 'active').map(f => ({ id: f.id, name: f.name })),
        roomTypes: roomTypes.filter(r => r.status === 'active').map(r => ({ id: r.id, name: r.name, facility: facilities.find(f => f.id === r.facilityId)?.name ?? '', online: r.online ?? { enabled: false }, charge: r.charge, maxGuests: r.maxGuests })),
        can: { propose: seatsWith(op, temple.id, stayProposerRoles).length > 0, proposeMeal: seatsWith(op, temple.id, mealProposerRoles).length > 0, eo: isEo, dc } };
    },

    // For the District Commissioner: changes the EO approved that wait for the DC, in this person's jurisdiction, never their own asks.
    async dcQueue(session: string) {
      const op = await operation(session, 'stay.governance.read');
      const waiting = await store.find('stayChanges', { status: 'eo_approved' }, 500);
      const out: (ReturnType<typeof view> & { templeName: string; subjectName: string })[] = [];
      for (const c of waiting) {
        const temple = await options.registry?.temple?.(c.institution);
        if (!temple) { console.error('dc_stay_queue_skip', c.id, 'temple_not_found', c.institution); continue; }
        if (!core.decide(op, 'registry.approve', { id: temple.stateScope, jurisdiction: temple.jurisdiction }, { initiatorPersonId: c.proposedBy, amountMinor: 0 })) { console.error('dc_stay_queue_skip', c.id, 'not_decider', temple.stateScope, temple.jurisdiction, 'actor', op.actor.personId, JSON.stringify({ role: op.actor.assignment?.role, inst: op.actor.assignment?.institution, perms: (op.actor.assignment ? grantedPermissions(op.actor.assignment) : []).filter(x => /registry/.test(x)) })); continue; }
        const meal = c.kind === 'online_meal' || c.kind === 'meal_tariff' ? await store.get('offerings', c.subject) : null;
        const deity = c.kind === 'online_deity' ? await store.get('deityHomeDeities', c.subject) : null;
        const rt = c.kind === 'online' || c.kind === 'complimentary' ? await store.get('roomTypes', c.kind === 'online' ? c.subject : String(c.payload.roomType ?? '')) : null;
        out.push({ ...view(c), templeName: temple.name, subjectName: meal?.name ?? deity?.name ?? rt?.name ?? '' });
      }
      return out;
    },

    // Ask for a change. Every kind starts off or unchanged; nothing applies until it is approved.
    async propose(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stay.governance.propose');
      const { temple, place } = await core.ownTemple(op, readPermissions, true);
      const kind = kinds.find(k => k === body.kind);
      const seats = seatsWith(op, temple.id, kind === 'online_deity' ? ritualProposerRoles : kind && mealKinds.includes(kind) ? mealProposerRoles : stayProposerRoles);
      if (!seats.length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const reason = text(body.reason, 5, 250);
      if (!kind) return refuse(op, 'invalid_kind', 400, place, temple.id);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, temple.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, temple.id);
      const own = seats.some(s => s.role === stayDeciderRole);
      const today = istDay(op.at), at = op.at.toISOString(), by = op.actor.personId;
      let subject = '', payload: Record<string, unknown> = {}, effectiveFrom: string | undefined, needsDc = true;
      if (kind === 'tariff_route') {
        const route = body.route === 'eo_then_dc' || body.route === 'eo_final' ? body.route : null;
        if (!route) return refuse(op, 'invalid_setting', 400, place, temple.id);
        if (route === await activeTariffRoute(store, temple.id)) return refuse(op, 'setting_unchanged', 409, place, temple.id);
        subject = 'tariff_route:prasada'; payload = { module: 'prasada', route };
      } else if (kind === 'meal_tariff') {
        const o = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
        if (!o || o.institution !== temple.id || o.status !== 'active') return refuse(op, 'offering_not_found', 404, place, temple.id);
        if (o.charge !== 'paid') return refuse(op, 'free_target_has_no_rate', 400, place, o.id);
        if (await activeTariffRoute(store, temple.id) !== 'eo_then_dc') return refuse(op, 'tariff_route_is_eo_final', 409, place, o.id);
        const amountMinor = Math.round(Number(body.amount) * 100), effective = validDay(body.effectiveFrom) ? body.effectiveFrom : null, reference = text(body.reference, 3, 60);
        const bad = !Number.isFinite(amountMinor) || amountMinor <= 0 || amountMinor > 10_000_000 ? 'invalid_amount' : !effective || effective < today ? 'invalid_effective_date' : !reference ? 'reference_required' : null;
        if (bad) return refuse(op, bad, 400, place, o.id, { field: bad });
        effectiveFrom = effective!; subject = o.id; payload = { offering: o.id, offeringName: o.name, amountMinor, reference };
      } else if (kind === 'online_meal') {
        const o = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
        if (!o || o.institution !== temple.id || o.status !== 'active') return refuse(op, 'offering_not_found', 404, place, temple.id);
        // Only paid prasada goes online (free Annadanam and free prasada never depend on Online Booking).
        if (o.charge !== 'paid') return refuse(op, 'only_paid_items_online', 409, place, o.id);
        const enable = body.enable === true || body.enable === 'true' || body.enable === 'yes' ? true : body.enable === false || body.enable === 'false' || body.enable === 'no' ? false : null;
        if (enable === null) return refuse(op, 'invalid_setting', 400, place, o.id);
        const on = !!o.online?.enabled && !o.online.suspended;
        if (enable === on && !(enable && o.online?.suspended)) return refuse(op, 'setting_unchanged', 409, place, o.id);
        subject = o.id; payload = { enable, resume: enable && !!o.online?.suspended };
      } else if (kind === 'online_deity') {
        const d = typeof body.deity === 'string' && uuidPattern.test(body.deity) ? await store.get('deityHomeDeities', body.deity) : null;
        if (!d || d.institution !== temple.id || d.status !== 'active') return refuse(op, 'deity_not_found', 404, place, temple.id);
        if (d.rateMinor === undefined) return refuse(op, 'deity_rate_not_approved', 409, place, d.id);
        const enable = body.enable === true || body.enable === 'true' || body.enable === 'yes' ? true : body.enable === false || body.enable === 'false' || body.enable === 'no' ? false : null;
        if (enable === null) return refuse(op, 'invalid_setting', 400, place, d.id);
        const on = !!d.online?.enabled && !d.online.suspended;
        if (enable === on && !(enable && d.online?.suspended)) return refuse(op, 'setting_unchanged', 409, place, d.id);
        subject = d.id; payload = { enable, resume: enable && !!d.online?.suspended, deityName: d.name };
      } else if (kind === 'online') {
        const rt = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
        if (!rt || rt.institution !== temple.id || rt.status !== 'active') return refuse(op, 'room_type_not_found', 404, place, temple.id);
        const enable = body.enable === true || body.enable === 'true' || body.enable === 'yes' ? true : body.enable === false || body.enable === 'false' || body.enable === 'no' ? false : null;
        if (enable === null) return refuse(op, 'invalid_setting', 400, place, rt.id);
        const on = !!rt.online?.enabled && !rt.online.suspended;
        if (enable === on && !(enable && rt.online?.suspended)) return refuse(op, 'setting_unchanged', 409, place, rt.id);
        subject = rt.id; payload = { enable, resume: enable && !!rt.online?.suspended };
      } else if (kind === 'cancel_policy') {
        const rules = validRules(body.rules);
        effectiveFrom = validDay(body.effectiveFrom) ? body.effectiveFrom : undefined;
        if (!rules) return refuse(op, 'invalid_rules', 400, place, temple.id);
        if (!effectiveFrom || effectiveFrom < today) return refuse(op, 'invalid_effective_date', 400, place, temple.id);
        subject = 'policy'; payload = { rules };
      } else if (kind === 'comp_limits') {
        const maxNights = Number(body.maxNights), maxValueMinor = Math.round(Number(body.maxValueRupees) * 100);
        if (!Number.isInteger(maxNights) || maxNights < 1 || maxNights > 30 || !Number.isInteger(maxValueMinor) || maxValueMinor < 0 || maxValueMinor > 10_000_000) return refuse(op, 'invalid_limits', 400, place, temple.id);
        subject = 'limits'; payload = { maxNights, maxValueMinor };
      } else if (kind === 'channel_limits') {
        const maxNights = Number(body.maxNights), maxRooms = Number(body.maxRooms), cur = await activeChannelLimits(store, temple.id, { maxNights: core.policy.accommodation.maxNights, maxRooms: core.policy.accommodation.maxRoomsPerBooking });
        if (!Number.isInteger(maxNights) || maxNights < 1 || maxNights > 30 || !Number.isInteger(maxRooms) || maxRooms < 1 || maxRooms > 20) return refuse(op, 'invalid_limits', 400, place, temple.id);
        if (maxNights === cur.maxNights && maxRooms === cur.maxRooms) return refuse(op, 'setting_unchanged', 409, place, temple.id);
        subject = 'channel'; payload = { maxNights, maxRooms };
      } else if (kind === 'deposits') {
        const enabled = body.enabled === true || body.enabled === 'true' || body.enabled === 'yes' ? true : body.enabled === false || body.enabled === 'false' || body.enabled === 'no' ? false : null;
        const amountMinor = Math.round(Number(body.amountRupees ?? 0) * 100);
        if (enabled === null) return refuse(op, 'invalid_setting', 400, place, temple.id);
        if (enabled && (!Number.isInteger(amountMinor) || amountMinor < 100 || amountMinor > 5_000_000)) return refuse(op, 'invalid_deposit_amount', 400, place, temple.id);
        const now = await activeDeposit(store, temple.id);
        if (enabled === now.enabled && (!enabled || amountMinor === now.amountMinor)) return refuse(op, 'setting_unchanged', 409, place, temple.id);
        subject = 'deposits'; payload = { enabled, amountMinor: enabled ? amountMinor : 0 };
      } else if (kind === 'closure') {
        // An emergency or planned closure of a guest house or some of its kinds of room for a stretch of days: asked, EO decides (DC when the EO asked); then affected stays are resolved one by one.
        const facility = typeof body.facility === 'string' && uuidPattern.test(body.facility) ? await store.get('facilities', body.facility) : null;
        if (!facility || facility.institution !== temple.id) return refuse(op, 'facility_not_found', 404, place, temple.id);
        const all = (await store.find('roomTypes', { institution: temple.id, facilityId: facility.id }, 500)).filter(r => r.status === 'active');
        const asked = Array.isArray(body.roomTypes) ? body.roomTypes.filter((x): x is string => typeof x === 'string' && uuidPattern.test(x)) : [];
        const chosen = asked.length ? all.filter(r => asked.includes(r.id)) : all;
        const from = validDay(body.from) ? body.from : null, to = validDay(body.to) ? body.to : null;
        if (!chosen.length || (asked.length && chosen.length !== new Set(asked).size)) return refuse(op, 'room_type_not_found', 404, place, facility.id);
        if (!from || !to || to <= from || from < today || daysBetween(from, to) > 365) return refuse(op, 'invalid_dates', 400, place, facility.id);
        needsDc = own;
        subject = 'closure:' + randomUUID().slice(0, 8);
        payload = { facility: facility.id, facilityName: facility.name, roomTypes: chosen.map(r => r.id), roomTypeNames: chosen.map(r => r.name), from, to, whole: chosen.length === all.length };
      } else {
        const rt = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
        if (!rt || rt.institution !== temple.id || rt.status !== 'active') return refuse(op, 'room_type_not_found', 404, place, temple.id);
        const checkIn = validDay(body.checkIn) ? body.checkIn : null, checkOut = validDay(body.checkOut) ? body.checkOut : null;
        const rooms = Number(body.rooms ?? 1), guests = Number(body.guests);
        const guestName = text(body.guestName, 2, 80), beneficiary = text(body.beneficiary, 3, 120);
        const phone = typeof body.guestPhone === 'string' ? body.guestPhone.replace(/[\s-]/g, '') : '';
        const concession = body.concessionKind === 'concession' ? 'concession' as const : 'free' as const;
        const percent = concession === 'concession' ? Number(body.concessionPercent) : 100;
        const bad = !checkIn || !checkOut || checkOut <= checkIn || checkIn < today ? 'invalid_dates' : !Number.isInteger(rooms) || rooms < 1 || rooms > 4 ? 'invalid_rooms'
          : !Number.isInteger(guests) || guests < 1 || guests > rooms * rt.maxGuests ? 'guests_exceed_capacity' : !guestName ? 'guest_name_required' : !/^\+?\d{10,13}$/.test(phone) ? 'invalid_guest_phone'
          : !beneficiary ? 'beneficiary_required' : !Number.isInteger(percent) || percent < 1 || percent > 100 ? 'invalid_concession_percent' : null;
        if (bad) return refuse(op, bad, 400, place, rt.id, { field: bad });
        const full = await priceOf(store, rt, checkIn!, checkOut!, rooms);
        if (full === null) return refuse(op, 'rate_not_approved', 409, place, rt.id);
        const valueMinor = Math.floor(full * percent / 100), nights = daysBetween(checkIn!, checkOut!);
        const limits = await activeCompLimits(store, temple.id);
        needsDc = own || nights > limits.maxNights || valueMinor > limits.maxValueMinor;
        subject = 'stay:' + randomUUID().slice(0, 8);
        payload = { roomType: rt.id, roomTypeName: rt.name, rooms, guests, checkIn, checkOut, nights, guestName, guestPhone: phone, beneficiary, concession, percent, fullMinor: full, valueMinor };
      }
      return guarded(op, place, subject, async tx => {
        await activeIn(tx, temple.id, kind === 'online_deity' ? 'rituals' : mealKinds.includes(kind) ? 'prasada' : 'accommodation', ['suspended']);
        const open = (await tx.find('stayChanges', { institution: temple.id, kind, subject })).find(c => c.status === 'proposed' || c.status === 'eo_approved');
        if (open && kind !== 'complimentary' && kind !== 'closure') throw new Refusal('change_pending', 409);
        const [again] = await tx.find('stayChanges', { institution: temple.id, requestKey });
        if (again) { if (again.proposedBy !== by || again.kind !== kind) throw new Refusal('request_key_reused', 409); return { change: view(again), replayed: true }; }
        let version: number | undefined;
        if (kind === 'cancel_policy') version = (await tx.find('stayChanges', { institution: temple.id, kind, subject })).reduce((m, c) => Math.max(m, c.version ?? 0), 0) + 1;
        const change: StayChange = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, kind, subject, requestKey, payload, status: own ? 'eo_approved' : 'proposed', proposedBy: by, proposedAt: at,
          reason, needsDc, ...(own ? { ownByEo: true as const, eo: { by, at, reason: 'Asked by the Executive Officer' } } : {}), ...(effectiveFrom ? { effectiveFrom } : {}), ...(version ? { version } : {}),
          history: [entry(op, at, 'proposed')], ...(op.actor.synthetic ? { synthetic: true } : {}) };
        if (await tx.insert('stayChanges', change) === 'duplicate') throw new Refusal('request_key_reused', 409);
        await tx.append(event(op, 'allowed', place, change.id, { kind, subject, proposedBy: by, own, needsDc, ...(kind === 'closure' ? { facility: payload.facility as string, from: payload.from as string, to: payload.to as string } : {}), ...(kind === 'complimentary' ? { valueMinor: payload.valueMinor as number, nights: payload.nights as number } : {}), decisionReason: redactText(reason), next: own ? 'district-commissioner' : 'executive-officer' }));
        return { change: view(change), replayed: false, next: own ? 'district-commissioner' : 'executive-officer' };
      });
    },

    // The EO decides first (never his own ask); the District Commissioner decides second where the change needs it.
    async decide(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stay.governance.decide');
      const found = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('stayChanges', body.change) : null;
      const temple = found ? await options.registry?.temple?.(found.institution) : null;
      if (!found || !temple) return refuse(op, 'change_not_found', 404);
      const place = { id: temple.id, jurisdiction: temple.jurisdiction };
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
      const reason = text(body.reason, 5, 250);
      const stage: 'eo' | 'dc' = found.status === 'proposed' ? 'eo' : 'dc';
      if (found.status !== 'proposed' && found.status !== 'eo_approved') return refuse(op, 'change_already_decided', 409, place, found.id);
      if (stage === 'eo') {
        if (op.actor.assignment?.institution !== temple.id || !decidesAsEo(op, temple.id, temple.jurisdiction, found.proposedBy, Number((found.payload as Record<string, unknown>).valueMinor ?? 0))) return refuse(op, 'permission_denied', 403, place, found.id);
        if (found.proposedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, found.id);
      } else {
        const ministry = { id: temple.stateScope, jurisdiction: temple.jurisdiction };
        if (!core.decide(op, 'registry.approve', ministry, { initiatorPersonId: found.proposedBy, amountMinor: 0 })) {
          const self = found.proposedBy === op.actor.personId && core.decide(op, 'registry.approve', ministry, { initiatorPersonId: found.proposedBy + ':other', amountMinor: 0 });
          return refuse(op, self ? 'self_review_refused' : 'permission_denied', 403, place, found.id);
        }
      }
      if (!decision || !reason) return refuse(op, 'invalid_decision', 400, place, found.id);
      // A price on the governed route carries an approval or departmental order reference at the District Commissioner's step (and the Executive Officer may add one).
      const reference = text(body.reference, 3, 60);
      if (found.kind === 'meal_tariff' && stage === 'dc' && decision === 'approve' && !reference) return refuse(op, 'reference_required', 400, place, found.id);
      const at = op.at.toISOString(), by = op.actor.personId;
      return guarded(op, place, found.id, async tx => {
        await activeIn(tx, temple.id, found.kind === 'online_deity' ? 'rituals' : mealKinds.includes(found.kind) ? 'prasada' : 'accommodation', ['suspended']);
        const cur = await tx.get('stayChanges', found.id);
        if (!cur || cur.status !== found.status) throw new Refusal('change_already_decided', 409);
        const history = [...cur.history, entry(op, at, `${stage}_${decision}`)];
        let set: Partial<StayChange>;
        let final = false;
        if (decision === 'reject') set = { status: 'rejected', rejected: { by, at, reason, stage }, history };
        else if (stage === 'eo') { final = !cur.needsDc; set = { status: final ? 'approved' : 'eo_approved', eo: { by, at, reason, ...(reference ? { reference } : {}) }, history }; }
        else { final = true; set = { status: 'approved', dc: { by, at, reason, ...(reference ? { reference } : {}) }, history }; }
        if (!await tx.update('stayChanges', cur.id, { status: cur.status }, set)) throw new Refusal('change_already_decided', 409);
        if (final && cur.kind === 'online') {
          const rt = (await tx.get('roomTypes', cur.subject))!;
          if (!await tx.update('roomTypes', rt.id, { version: rt.version }, { version: rt.version + 1, online: { enabled: cur.payload.enable === true, decidedAt: at } })) throw new Refusal('concurrent_change', 409);
        }
        if (final && cur.kind === 'online_deity') {
          const d = (await tx.get('deityHomeDeities', cur.subject))!;
          if (!await tx.update('deityHomeDeities', d.id, { version: d.version }, { version: d.version + 1, online: { enabled: cur.payload.enable === true, decidedAt: at } })) throw new Refusal('concurrent_change', 409);
        }
        if (final && cur.kind === 'online_meal') {
          const o = (await tx.get('offerings', cur.subject))!;
          if (!await tx.update('offerings', o.id, {}, { online: { enabled: cur.payload.enable === true, decidedAt: at } })) throw new Refusal('concurrent_change', 409);
        }
        if (final && cur.kind === 'meal_tariff') {
          // The approved price joins the same rate history as every other price: it keeps who proposed, who reviewed, who approved and the reference.
          const o = (await tx.get('offerings', cur.subject))!;
          if (await tx.insert('rates', { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, module: 'prasada', target: o.id, targetName: o.name, amountMinor: Number(cur.payload.amountMinor),
            effectiveFrom: cur.effectiveFrom!, reason: cur.reason, status: 'approved', via: 'governance', proposedBy: cur.proposedBy, proposedAt: cur.proposedAt, decidedBy: by, decidedAt: at,
            decisionReason: reason, authorityReference: reference ?? String(cur.payload.reference ?? ''), ...(cur.synthetic ? { synthetic: true } : {}) }) === 'duplicate') throw new Refusal('rate_already_pending', 409);
        }
        if (final && cur.kind === 'cancel_policy') {
          for (const old of (await tx.find('stayChanges', { institution: temple.id, kind: 'cancel_policy', status: 'approved' })).filter(o => o.id !== cur.id && o.effectiveFrom === cur.effectiveFrom))
            await tx.update('stayChanges', old.id, { status: 'approved' }, { status: 'superseded' });
        }
        await tx.append(event(op, 'allowed', place, found.id, { kind: cur.kind, subject: cur.subject, stage, decision, proposedBy: cur.proposedBy, final, decisionReason: redactText(reason) }));
        return { change: view({ ...cur, ...set } as StayChange), stage, decision, final, next: !final && decision === 'approve' ? 'district-commissioner' : null };
      });
    },

    async withdraw(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stay.governance.withdraw');
      const found = typeof body.change === 'string' && uuidPattern.test(body.change) ? await store.get('stayChanges', body.change) : null;
      if (!found) return refuse(op, 'change_not_found', 404);
      const place = { id: found.institution, jurisdiction: found.jurisdiction };
      if (found.proposedBy !== op.actor.personId) return refuse(op, 'permission_denied', 403, place, found.id);
      const at = op.at.toISOString();
      return guarded(op, place, found.id, async tx => {
        if (!await tx.update('stayChanges', found.id, { status: found.status }, { status: 'withdrawn', history: [...found.history, entry(op, at, 'withdrawn')] }) || (found.status !== 'proposed' && found.status !== 'eo_approved')) throw new Refusal('change_already_decided', 409);
        await tx.append(event(op, 'allowed', place, found.id, { kind: found.kind, withdrawn: true }));
        return { change: found.id };
      });
    },

    // The EO stops online booking of one kind of room at once (the DC reads it in the trail). Starting again is a new ask decided by the DC.
    async suspendOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'stay.online.suspend');
      const { temple, place } = await core.ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [stayDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const rt = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const reason = text(body.reason, 5, 250);
      if (!rt || rt.institution !== temple.id) return refuse(op, 'room_type_not_found', 404, place, temple.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, rt.id);
      const at = op.at.toISOString();
      return guarded(op, place, rt.id, async tx => {
        const cur = (await tx.get('roomTypes', rt.id))!;
        if (!cur.online?.enabled || cur.online.suspended) throw new Refusal('not_online', 409);
        if (!await tx.update('roomTypes', cur.id, { version: cur.version }, { version: cur.version + 1, online: { ...cur.online, suspended: { at, by: op.actor.personId, reason } } })) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, cur.id, { roomType: cur.id, suspended: true, decisionReason: redactText(reason) }));
        return { roomType: cur.id, status: 'suspended' };
      });
    },

    // The EO stops online booking of one deity at once; resuming is a new ask decided by the DC (Phase 8).
    async suspendDeityOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'deity.online.suspend');
      const { temple, place } = await core.ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [stayDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const d = typeof body.deity === 'string' && uuidPattern.test(body.deity) ? await store.get('deityHomeDeities', body.deity) : null;
      const reason = text(body.reason, 5, 250);
      if (!d || d.institution !== temple.id) return refuse(op, 'deity_not_found', 404, place, temple.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, d.id);
      const at = op.at.toISOString();
      return guarded(op, place, d.id, async tx => {
        const cur = (await tx.get('deityHomeDeities', d.id))!;
        if (!cur.online?.enabled || cur.online.suspended) throw new Refusal('not_online', 409);
        if (!await tx.update('deityHomeDeities', cur.id, { version: cur.version }, { version: cur.version + 1, online: { ...cur.online, suspended: { at, by: op.actor.personId, reason } } })) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, cur.id, { deity: cur.id, suspended: true, decisionReason: redactText(reason) }));
        return { deity: cur.id, status: 'suspended' };
      });
    },
    // The EO stops online sale of one prasada item at once; resuming is a new ask decided by the DC (Phase 6).
    async suspendMealOnline(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'meal.online.suspend');
      const { temple, place } = await core.ownTemple(op, readPermissions, true);
      if (!seatsWith(op, temple.id, [stayDeciderRole]).length) return refuse(op, 'permission_denied', 403, place, temple.id);
      const o = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
      const reason = text(body.reason, 5, 250);
      if (!o || o.institution !== temple.id) return refuse(op, 'offering_not_found', 404, place, temple.id);
      if (!reason) return refuse(op, 'reason_required', 400, place, o.id);
      const at = op.at.toISOString();
      return guarded(op, place, o.id, async tx => {
        const cur = (await tx.get('offerings', o.id))!;
        if (!cur.online?.enabled || cur.online.suspended) throw new Refusal('not_online', 409);
        if (!await tx.update('offerings', cur.id, {}, { online: { ...cur.online, suspended: { at, by: op.actor.personId, reason } } })) throw new Refusal('concurrent_change', 409);
        await tx.append(event(op, 'allowed', place, cur.id, { offering: cur.id, suspended: true, decisionReason: redactText(reason) }));
        return { offering: cur.id, status: 'suspended' };
      });
    },
    // Kinds of room a devotee may book online right now (module and temple switch are checked by the caller).
    async onlineRoomTypes(institution: string) {
      return (await store.find('roomTypes', { institution, status: 'active' }, 500)).filter(r => r.online?.enabled && !r.online.suspended).map(r => r.id);
    },
    activeCancelPolicy: (institution: string, day: string) => activeCancelPolicy(store, institution, day),
    activeCompLimits: (institution: string) => activeCompLimits(store, institution),
    activeDeposit: (institution: string) => activeDeposit(store, institution),
    activeChannelLimits: (institution: string, defaults: { maxNights: number; maxRooms: number }) => activeChannelLimits(store, institution, defaults),
    fingerprint: (v: object) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24),
  };
}
export type StayGovernance = ReturnType<typeof makeStayGovernance>;
