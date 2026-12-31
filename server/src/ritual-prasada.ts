// Phase 8 (Red Team): a structured prasada entitlement for a seva booking (replaces the free-text seva reference of Phase 6 for ritual bookings).
//
//   pending ──► available (after the ritual was performed for the booking, or by an Executive Officer exception) ──► partially collected ──► collected
//   cancelled (booking refunded, rescheduled away, devotee absent, ritual not performed); a batch that is suspect or withdrawn gives the quantity back
//
// Rules (ChatGPT decisions DD-112 onward, provisional pilot): ONE entitlement for each booking (the booking id is its key); the quantity is the one the
// temple grants, never more than the prasada offering allows per reservation; it can be collected only after the ritual was performed for that booking
// (in person or by proxy) unless an Executive Officer approves an earlier release with a reason; a collected quantity cannot be collected again;
// the entitlement is part of the seva price, so it adds NO income (the coupon is free of charge). Collecting goes through the normal prasada coupon
// (src/prasada.ts), which claims quantity from the entitlement inside the same transaction.
import { createHash } from 'node:crypto';
import type { FundAccess } from './fund-core.ts';
import { Refusal, Retry, hospitalityCore, keyPattern, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { HospitalityStore, HospitalityTx, RitualPrasadaEntitlement } from './hospitality-store.ts';
import type { RitualBookingLink } from './rituals.ts';
import { ritualsPolicy } from './rituals-policy.ts';

const P = ritualsPolicy.permissions;
export type EntitlementState = 'pending' | 'available' | 'partially_collected' | 'collected' | 'cancelled';
const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
export type RitualPrasadaOptions = HospitalityOptions & { bookings?: RitualBookingLink };

// What the entitlement is now, from its stored fields (collected = every claimed quantity served is checked by the coupon store, not here).
export function stateOf(e: Pick<RitualPrasadaEntitlement, 'state' | 'quantity' | 'claimedQty' | 'servedQty'>): EntitlementState {
  if (e.state === 'cancelled') return 'cancelled';
  if (e.state === 'pending') return 'pending';
  if (e.servedQty >= e.quantity) return 'collected';
  return e.claimedQty > 0 || e.servedQty > 0 ? 'partially_collected' : 'available';
}

export function makeRitualPrasada(store: HospitalityStore, access: FundAccess, options: RitualPrasadaOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, activeIn } = core;
  const keyOf = (b: Record<string, unknown>) => typeof b.requestKey === 'string' && keyPattern.test(b.requestKey) ? b.requestKey : null;
  const entry = (by: string, at: string, action: string, detail?: Record<string, string | number | boolean>) => ({ at, by, action, ...(detail ? { detail } : {}) });
  const view = (e: RitualPrasadaEntitlement) => ({ ...e, displayState: stateOf(e), remaining: Math.max(e.quantity - e.claimedQty, 0) });
  async function loadOccurrence(id: unknown) { return typeof id === 'string' && uuidPattern.test(id) ? await store.get('ritualOccurrences', id) : null; }
  const facts = (e: RitualPrasadaEntitlement) => ({ entitlement: e.number, booking: e.id, occurrence: e.occurrenceId, state: stateOf(e) });
  const isOfficer = (op: Awaited<ReturnType<typeof operation>>) => op.actor.assignment?.role === 'executive-officer';

  return {
    // ---- 1. Grant: the ritual lead links one prasada quantity to one booking of an occurrence. ----
    async grant(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.prasada.grant');
      const o = await loadOccurrence(body.occurrence);
      const place = o ? placeOf(o) : undefined;
      await require(op, [P.schedule], place ?? null, typeof body.occurrence === 'string' ? body.occurrence.slice(0, 64) : undefined);
      const requestKey = keyOf(body);
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const offeringId = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? body.offering : null;
      const quantity = typeof body.quantity === 'number' && Number.isInteger(body.quantity) ? body.quantity : typeof body.quantity === 'string' && /^\d{1,2}$/.test(body.quantity) ? Number(body.quantity) : NaN;
      const bad = !requestKey ? 'request_key_required' : !bookingId ? 'invalid_booking' : !offeringId ? 'invalid_offering' : !(quantity >= 1 && quantity <= 50) ? 'invalid_quantity' : null;
      if (bad) return refuse(op, bad, 400, place, o?.id, { field: bad });
      if (!o || !place) return refuse(op, 'occurrence_not_found', 404, undefined, undefined);
      if (!o.slotId || !options.bookings) return refuse(op, 'no_bookings_on_occurrence', 409, place, o.id, { occurrence: o.number });
      const mine = (await options.bookings.bookingsOf({ slotId: o.slotId, institution: o.institution })).find(b => b.bookingId === bookingId);
      if (!mine) return refuse(op, 'booking_not_on_occurrence', 409, place, o.id, { occurrence: o.number, booking: bookingId ?? '' });
      const print = fingerprint({ bookingId, offeringId, quantity, o: o.id });
      return guarded(op, place, o.id, async tx => {
        await activeIn(tx, o.institution, 'rituals');
        const existing = await tx.get('ritualPrasadaEntitlements', bookingId!);
        if (existing) {
          if (existing.fingerprint === print && existing.requestKey === requestKey) return { entitlement: view(existing), replayed: true };
          throw new Refusal('entitlement_already_granted', 409, facts(existing));
        }
        const offering = await tx.get('offerings', offeringId!);
        if (!offering || offering.institution !== o.institution) throw new Refusal('offering_not_found', 404, { offering: offeringId! });
        if (offering.serviceClass !== 'seva_linked' || offering.status !== 'active') throw new Refusal('offering_not_seva_linked', 409, { offering: offering.name });
        if (quantity > offering.perReservationLimit) throw new Refusal('quantity_limit_exceeded', 409, { limit: offering.perReservationLimit, requested: quantity, offering: offering.name });
        const seq = await tx.nextNumber(o.institution, 'RPE');
        const number = `${o.number.split('/')[0]}/RPE/${String(seq).padStart(6, '0')}`;
        const iso = op.at.toISOString();
        const doc: RitualPrasadaEntitlement = { id: bookingId!, institution: o.institution, ...(o.jurisdiction ? { jurisdiction: o.jurisdiction } : {}), number, seq, requestKey: requestKey!, fingerprint: print,
          occurrenceId: o.id, occurrenceNumber: o.number, orderId: mine.orderId, offeringId: offeringId!, offeringName: offering.name, quantity, claimedQty: 0, servedQty: 0, couponIds: [],
          state: 'pending', grantedBy: op.actor.personId, grantedAt: iso, history: [entry(op.actor.personId, iso, 'granted', { quantity, number })], version: 1, ...(op.actor.synthetic ? { synthetic: true as const } : {}) };
        if (await tx.insert('ritualPrasadaEntitlements', doc) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place, o.id, { ...facts(doc), quantity, offering: offering.name }));
        return { entitlement: view(doc), replayed: false };
      });
    },

    // ---- 2. Release: available after the ritual was performed for this booking, or earlier by an Executive Officer exception. ----
    async release(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.prasada.release');
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const e0 = bookingId ? await store.get('ritualPrasadaEntitlements', bookingId) : null;
      const o = e0 ? await store.get('ritualOccurrences', e0.occurrenceId) : null;
      const place = o ? placeOf(o) : undefined;
      const early = body.basis === 'exception';
      await require(op, early ? [...P.read] : [P.schedule, P.fulfil], place ?? null, bookingId?.slice(0, 64));
      const requestKey = keyOf(body);
      const reason = early ? text(body.reason, 5, 250) : body.reason === undefined || body.reason === '' ? undefined : text(body.reason, 3, 250);
      const bad = !requestKey ? 'request_key_required' : !e0 ? 'entitlement_not_found' : reason === null || (early && !reason) ? 'reason_required' : null;
      if (bad) return refuse(op, bad, bad === 'entitlement_not_found' ? 404 : 400, place, o?.id, { field: bad });
      if (early && !isOfficer(op)) return refuse(op, 'executive_officer_only', 403, place, o?.id, facts(e0!));
      return guarded(op, place!, o!.id, async tx => {
        await activeIn(tx, e0!.institution, 'rituals');
        const e = (await tx.get('ritualPrasadaEntitlements', bookingId!))!;
        if (e.state === 'available' && e.history.some(h => h.action === 'released' && h.detail?.requestKey === requestKey)) return { entitlement: view(e), replayed: true };
        if (e.state === 'cancelled') throw new Refusal('entitlement_cancelled', 409, facts(e));
        if (e.state === 'available') throw new Refusal('entitlement_already_released', 409, facts(e));
        const outcome = await tx.get('ritualBookingOutcomes', bookingId!);
        const iso = op.at.toISOString();
        if (!early) {
          if (!outcome) throw new Refusal('ritual_not_performed_for_booking', 409, facts(e));
          if (outcome.outcome !== 'fulfilled_in_person' && outcome.outcome !== 'fulfilled_proxy') throw new Refusal('booking_not_performed', 409, { ...facts(e), outcome: outcome.outcome });
        } else if (outcome && (outcome.outcome === 'absent' || outcome.outcome === 'unfulfilled')) throw new Refusal('booking_not_performed', 409, { ...facts(e), outcome: outcome.outcome });
        const set: Partial<RitualPrasadaEntitlement> = { state: 'available', release: { at: iso, by: op.actor.personId, basis: early ? 'exception' : outcome!.outcome === 'fulfilled_proxy' ? 'performed_proxy' : 'performed', ...(reason ? { reason } : {}) },
          version: e.version + 1, history: [...e.history, entry(op.actor.personId, iso, 'released', { requestKey: requestKey!, basis: early ? 'exception' : 'performed', ...(reason ? { reason } : {}) })] };
        if (!await tx.update('ritualPrasadaEntitlements', e.id, { version: e.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, o!.id, { ...facts(e), released: true, basis: early ? 'exception' : 'performed', ...(reason ? { reason } : {}) }));
        return { entitlement: view({ ...e, ...set } as RitualPrasadaEntitlement), replayed: false };
      });
    },

    // ---- 3. Cancel: refunded, moved to another day, devotee absent or ritual not performed. Anything already claimed stays on its coupon. ----
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.prasada.cancel');
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const e0 = bookingId ? await store.get('ritualPrasadaEntitlements', bookingId) : null;
      const o = e0 ? await store.get('ritualOccurrences', e0.occurrenceId) : null;
      const place = o ? placeOf(o) : undefined;
      await require(op, [P.schedule], place ?? null, bookingId?.slice(0, 64));
      const requestKey = keyOf(body);
      const cause = (['refunded', 'rescheduled', 'absent', 'not_performed', 'other'] as const).find(c => c === body.cause);
      const reason = text(body.reason, 5, 250);
      const bad = !requestKey ? 'request_key_required' : !e0 ? 'entitlement_not_found' : !cause ? 'invalid_cause' : !reason ? 'reason_required' : null;
      if (bad) return refuse(op, bad, bad === 'entitlement_not_found' ? 404 : 400, place, o?.id, { field: bad });
      return guarded(op, place!, o!.id, async tx => {
        const e = (await tx.get('ritualPrasadaEntitlements', bookingId!))!;
        if (e.state === 'cancelled') {
          if (e.history.some(h => h.action === 'cancelled' && h.detail?.requestKey === requestKey)) return { entitlement: view(e), replayed: true };
          throw new Refusal('entitlement_cancelled', 409, facts(e));
        }
        if (e.servedQty > 0) throw new Refusal('entitlement_already_collected', 409, facts(e));
        if (e.claimedQty > 0) throw new Refusal('coupon_open_cancel_it_first', 409, { ...facts(e), claimed: e.claimedQty });
        const iso = op.at.toISOString();
        const set: Partial<RitualPrasadaEntitlement> = { state: 'cancelled', cancelled: { at: iso, by: op.actor.personId, cause: cause!, reason: reason! }, version: e.version + 1,
          history: [...e.history, entry(op.actor.personId, iso, 'cancelled', { requestKey: requestKey!, cause: cause!, reason: reason! })] };
        if (!await tx.update('ritualPrasadaEntitlements', e.id, { version: e.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, o!.id, { ...facts(e), cancelled: true, cause: cause!, reason: reason! }));
        return { entitlement: view({ ...e, ...set } as RitualPrasadaEntitlement), replayed: false };
      });
    },

    // Called by the route that cancels a ritual (already authorised there): every packet still waiting for that ritual goes back, whoever cancelled it. Released ones are not taken back.
    async cancelPendingOf(session: string, occurrenceId: string, cause: 'not_performed' | 'refunded' | 'other', reason: string) {
      const op = await operation(session, 'ritual.prasada.cancel');
      const o = await loadOccurrence(occurrenceId);
      if (!o) return { cancelled: 0 };
      const place = placeOf(o);
      const all = await store.find('ritualPrasadaEntitlements', { institution: o.institution, occurrenceId: o.id });
      let cancelled = 0;
      for (const e0 of all.filter(e => stateOf(e) === 'pending')) {
        await guarded(op, place, o.id, async tx => {
          const e = (await tx.get('ritualPrasadaEntitlements', e0.id))!;
          if (stateOf(e) !== 'pending' || e.servedQty > 0 || e.claimedQty > 0) return { skipped: true };
          const iso = op.at.toISOString();
          const set: Partial<RitualPrasadaEntitlement> = { state: 'cancelled', cancelled: { at: iso, by: op.actor.personId, cause, reason }, version: e.version + 1,
            history: [...e.history, entry(op.actor.personId, iso, 'cancelled', { cause, reason })] };
          if (!await tx.update('ritualPrasadaEntitlements', e.id, { version: e.version }, set)) throw new Retry();
          await tx.append(event(op, 'allowed', place, o.id, { ...facts(e), cancelled: true, cause, reason }));
          cancelled++;
          return { skipped: false };
        });
      }
      return { cancelled };
    },

    // ---- 4. Move to another occurrence (devotee agreed to another day): only while nothing was claimed; goes back to pending. ----
    async move(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ritual.prasada.move');
      const bookingId = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? body.booking : null;
      const e0 = bookingId ? await store.get('ritualPrasadaEntitlements', bookingId) : null;
      const to = await loadOccurrence(body.occurrence);
      const place = to ? placeOf(to) : undefined;
      await require(op, [P.schedule], place ?? null, bookingId?.slice(0, 64));
      const requestKey = keyOf(body);
      const bad = !requestKey ? 'request_key_required' : !e0 ? 'entitlement_not_found' : !to || to.institution !== e0.institution ? 'occurrence_not_found' : null;
      if (bad) return refuse(op, bad, bad.endsWith('not_found') ? 404 : 400, place, to?.id, { field: bad });
      return guarded(op, place!, to!.id, async tx => {
        const e = (await tx.get('ritualPrasadaEntitlements', bookingId!))!;
        if (e.occurrenceId === to!.id) return { entitlement: view(e), replayed: true };
        if (e.state === 'cancelled' || e.claimedQty > 0 || e.servedQty > 0) throw new Refusal('entitlement_cannot_move', 409, facts(e));
        const iso = op.at.toISOString();
        const set: Partial<RitualPrasadaEntitlement> = { occurrenceId: to!.id, occurrenceNumber: to!.number, state: 'pending', release: undefined, version: e.version + 1,
          history: [...e.history, entry(op.actor.personId, iso, 'moved', { requestKey: requestKey!, from: e.occurrenceNumber, to: to!.number })] };
        if (!await tx.update('ritualPrasadaEntitlements', e.id, { version: e.version }, set, ['release'])) throw new Retry();
        await tx.append(event(op, 'allowed', place!, to!.id, { ...facts(e), moved: true, from: e.occurrenceNumber, to: to!.number }));
        return { entitlement: view({ ...e, ...set, release: undefined } as RitualPrasadaEntitlement), replayed: false };
      });
    },

    // ---- 5. What each booking of an occurrence is entitled to (no devotee details). ----
    async ofOccurrence(session: string, occurrenceId: string) {
      const op = await operation(session, 'ritual.prasada.read');
      const o = await loadOccurrence(occurrenceId);
      const place = o ? placeOf(o) : undefined;
      if (o && place && !can(op, P.schedule, place) && can(op, P.fulfil, place) && o.priestId !== op.actor.personId) return refuse(op, 'not_assigned_priest', 409, place, o.id, { occurrence: o.number });
      await require(op, [P.schedule, P.fulfil, ...P.read], place ?? null, occurrenceId.slice(0, 64));
      if (!o) return refuse(op, 'occurrence_not_found', 404, undefined, undefined);
      const all = (await store.find('ritualPrasadaEntitlements', { institution: o.institution, occurrenceId: o.id })).sort((a, b) => a.seq - b.seq);
      const count = (s: EntitlementState) => all.filter(e => stateOf(e) === s).length;
      return { occurrence: { id: o.id, number: o.number }, entitlements: all.map(view), counts: { pending: count('pending'), available: count('available'), partially_collected: count('partially_collected'), collected: count('collected'), cancelled: count('cancelled') } };
    },
  };
}

// Used by src/prasada.ts inside its own transaction: find the structured entitlement a seva-linked coupon refers to (by its number or booking id).
export async function entitlementByReference(tx: HospitalityTx, institution: string, reference: string) {
  const byId = uuidPattern.test(reference) ? await tx.get('ritualPrasadaEntitlements', reference) : null;
  const found = byId ?? (await tx.find('ritualPrasadaEntitlements', { institution, number: reference }))[0] ?? null;
  return found && found.institution === institution ? found : null;
}
// Quantity the coupon holds against its entitlement changes: +claim when a coupon is issued, -claim when it is cancelled or its service closed, +served when handed over.
// A claim never goes above the granted quantity: that is what stops a second coupon or a second collection for the same booking.
export async function adjustClaim(tx: HospitalityTx, coupon: { id: string; entitlement?: { entitlementId?: string } }, delta: { claim?: number; served?: number }) {
  const id = coupon.entitlement?.entitlementId;
  if (!id) return;
  const e = await tx.get('ritualPrasadaEntitlements', id);
  if (!e) return;
  const claimedQty = e.claimedQty + (delta.claim ?? 0), servedQty = e.servedQty + (delta.served ?? 0);
  if (claimedQty > e.quantity || claimedQty < 0) throw new Refusal('entitlement_quantity_exceeded', 409, { entitlement: e.number, quantity: e.quantity, claimed: e.claimedQty });
  const couponIds = (delta.claim ?? 0) > 0 && !e.couponIds.includes(coupon.id) ? [...e.couponIds, coupon.id] : e.couponIds;
  if (!await tx.update('ritualPrasadaEntitlements', e.id, { version: e.version }, { claimedQty, servedQty, couponIds, version: e.version + 1 })) throw new Retry();
}
