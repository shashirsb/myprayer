// M06-03 (pre-GCP batch 6): accommodation and meal operations around the existing modules (DS-10, DS-11).
//
//  - Caution deposit and linen per room booking (DS-10): taken by the desk at check-in (room.checkin), linen sets issued with it; at
//    check-out the desk records linen returned and any damage (room.checkout). No deduction: refunded in full at once. A deduction (lost
//    linen at the DS-10 rate plus damage) waits for an accommodation supervisor (room.charge.dispute) other than the person who recorded
//    it, who approves it (the rest is refunded) or rejects it (all refunded). Money movements are recorded on the deposit and evidenced;
//    their journal posting waits for the departmental account heads (FX-1, as for every hospitality posting).
//  - Arrivals (late arrival and no-show): today's and overdue arrivals for the desk; a devotee may tell the temple they will arrive late
//    from the public stay page (src/public-stays.ts lateNotice); an overdue arrival becomes a no-show only through the existing
//    cancellation (src/accommodation.ts cancel: on or after the arrival date it is a no-show and nothing is refunded, HX-2).
//  - Meal demand for a day: per service slot the places, coupons reserved and served, the production plan, expected room guests and the
//    annadana sponsorships confirmed for that day (DS-11; src/online-giving.ts sponsor).
//  - Dispatch of prepared portions to a distribution point by the kitchen (meal.stock.record), acknowledged by a different person who
//    serves there (meal.fulfil or ticket.issue at a prasada counter); a difference between sent and received is flagged (DS-11 dispatchAckRequired, dispatchMaxPortions).
import { randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { devoteeCore } from './devotee-core.ts';
import type { DevoteeOptions } from './devotee-core.ts';
import type { MealDispatch, RoomDeposit } from './devotee-store.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import { Refusal, keyPattern, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityStore, RoomBooking } from './hospitality-store.ts';
import { istDay } from './settlement.ts';
import { upiAmountCheck } from './upi-collect.ts';

const refPattern = /^[A-Za-z0-9/-]{4,40}$/;
const pointPattern = /^[A-Za-z0-9][A-Za-z0-9 .,'()/-]{1,59}$/;
// Display only: when an arrival counts as late on its arrival day (IST). The no-show itself is decided by the desk (HX-2).
export const lateAfter = '18:00';

export function makeStayOperations(store: HospitalityStore, access: FundAccess, options: DevoteeOptions) {
  const dc = devoteeCore(store, access, options);
  const { operation, event, refuse, require, guarded, can, placeOf, synthetic, activeIn, policy } = dc;
  const P = policy.permissions;
  const settingsOf = async (institution: string) => { const s = await dc.templeSettings(institution); if (options.production && !s.productionReady) throw new Refusal('devotee_rules_pending', 409, { rules: 'DS-10,DS-11' }); return s; };
  async function bookingIn(op: Operation, id: unknown, permissions: string[]) {
    const booking = typeof id === 'string' && uuidPattern.test(id) ? await store.get('bookings', id) : null;
    await require(op, permissions, booking ? placeOf(booking) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { booking: booking!, place: placeOf(booking!) };
  }
  const depositView = (d: RoomDeposit) => ({ id: d.id, booking: d.bookingId, bookingNumber: d.bookingNumber, amountMinor: d.amountMinor, mode: d.mode, status: d.status, linenIssued: d.linenIssued,
    collectedBy: d.collectedBy, collectedAt: d.collectedAt, checkout: d.checkout ?? null, decision: d.decision ?? null, refundMinor: d.refundMinor ?? null, retainedMinor: d.retainedMinor ?? null });
  const dispatchView = (d: MealDispatch) => ({ id: d.id, number: d.number, slot: d.slotId, offering: d.offeringName, date: d.date, point: d.point, portions: d.portions, status: d.status,
    dispatchedBy: d.dispatchedBy, dispatchedAt: d.dispatchedAt, ack: d.ack ?? null });

  return {
    // ---- Deposits and linen (DS-10) ----
    async collectDeposit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.collect');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.checkIn]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const mode = body.mode === 'cash' || body.mode === 'upi' ? body.mode : null;
      const reference = typeof body.reference === 'string' && body.reference.trim() ? body.reference.trim() : undefined;
      const invalid = !requestKey ? 'request_key_required' : !mode ? 'payment_mode_required' : mode === 'upi' && !(reference && refPattern.test(reference)) ? 'payment_reference_required'
        : mode === 'cash' && reference ? 'reference_not_expected_for_cash' : null;
      if (invalid) return refuse(op, invalid, 400, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        await activeIn(tx, booking.institution, 'accommodation', ['suspended']);
        const s = await settingsOf(booking.institution);
        const current = (await tx.get('bookings', booking.id))!;
        const [existing] = await tx.find('roomDeposits', { bookingId: current.id });
        if (existing) {
          if (existing.requestKey === requestKey) { await tx.append(event(op, 'allowed', place, existing.id, { number: current.number, replayed: true })); return { deposit: depositView(existing), replayed: true }; }
          throw new Refusal('deposit_already_taken', 409, { number: current.number });
        }
        if (current.status !== 'confirmed' && current.status !== 'checked_in') throw new Refusal('booking_not_open', 409, { number: current.number, status: current.status });
        const amountMinor = s.settings.roomDepositRupees * 100 * current.rooms;
        if (!amountMinor) throw new Refusal('deposit_not_required', 409, { rule: 'DS-10' });
        if (upiAmountCheck(body, amountMinor)) throw new Refusal('upi_amount_mismatch', 409, { number: current.number, amountMinor });
        const d: RoomDeposit = { id: randomUUID(), institution: current.institution, ...(current.jurisdiction ? { jurisdiction: current.jurisdiction } : {}), bookingId: current.id, bookingNumber: current.number,
          requestKey: requestKey!, amountMinor, mode: mode!, ...(reference ? { reference } : {}), collectedBy: op.actor.personId, collectedAt: tx.now().toISOString(),
          linenIssued: s.settings.linenSetsPerRoom * current.rooms, status: 'held', version: 1, policy: { version: s.policy.version, source: s.policy.source }, ...synthetic(op) };
        if (await tx.insert('roomDeposits', d) === 'duplicate') throw new Refusal('deposit_already_taken', 409, { number: current.number });
        await tx.append(event(op, 'allowed', place, d.id, { number: current.number, amountMinor, paymentMode: mode!, linenIssued: d.linenIssued, rule: 'DS-10', policySource: s.policy.source }));
        return { deposit: depositView(d), replayed: false };
      });
    },
    // At check-out: linen returned and damage. A deduction waits for an independent supervisor (DS-10 depositDeductionApproval).
    async checkoutDeposit(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.checkout');
      const { booking, place } = await bookingIn(op, body.booking, [P.booking.checkOut]);
      const returned = Number(body.linenReturned), damage = body.damage === undefined || body.damage === '' ? 0 : Number(body.damage);
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 200);
      if (!Number.isInteger(returned) || returned < 0) return refuse(op, 'invalid_linen_count', 400, place, booking.id);
      if (!Number.isFinite(damage) || damage < 0 || Math.round(damage * 100) !== damage * 100) return refuse(op, 'invalid_amount', 400, place, booking.id);
      if (damage > 0 && !note) return refuse(op, 'damage_note_required', 400, place, booking.id);
      return guarded(op, place, booking.id, async tx => {
        const s = await settingsOf(booking.institution);
        const [d] = await tx.find('roomDeposits', { bookingId: booking.id });
        if (!d) throw new Refusal('deposit_not_found', 404, { number: booking.number });
        if (d.status !== 'held') throw new Refusal('deposit_already_settled', 409, { number: booking.number, status: d.status });
        if (returned > d.linenIssued) throw new Refusal('invalid_linen_count', 400, { issued: d.linenIssued });
        const linenLostMinor = (d.linenIssued - returned) * s.settings.linenLossRupees * 100;
        const damageMinor = Math.round(damage * 100);
        const deduction = Math.min(linenLostMinor + damageMinor, d.amountMinor);
        const at = tx.now().toISOString();
        const checkout = { by: op.actor.personId, at, linenReturned: returned, linenLostMinor, damageMinor, ...(note ? { note: redactText(note) } : {}) };
        const pending = deduction > 0 && s.settings.depositDeductionApproval;
        const set: Partial<RoomDeposit> = pending ? { status: 'deduction_pending', checkout } : { status: deduction ? 'settled' : 'refunded', checkout, refundMinor: d.amountMinor - deduction, retainedMinor: deduction, settledAt: at };
        if (!await tx.update('roomDeposits', d.id, { version: d.version, status: 'held' }, { ...set, version: d.version + 1 })) throw new Refusal('concurrent_change_retry', 409);
        await tx.append(event(op, 'allowed', place, d.id, { number: d.bookingNumber, linenIssued: d.linenIssued, linenReturned: returned, linenLostMinor, damageMinor, deductionMinor: deduction,
          awaitingApproval: pending, refundMinor: pending ? 0 : d.amountMinor - deduction }));
        return { deposit: depositView({ ...d, ...set } as RoomDeposit) };
      });
    },
    async decideDeduction(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'accommodation.deposit.decide');
      const d0 = typeof body.deposit === 'string' && uuidPattern.test(body.deposit) ? await store.get('roomDeposits', body.deposit) : null;
      await require(op, ['room.charge.dispute'], d0 ? placeOf(d0) : null, typeof body.deposit === 'string' ? body.deposit.slice(0, 64) : undefined);
      const place = placeOf(d0!);
      const outcome = body.decision === 'approve' ? 'approved' as const : body.decision === 'reject' ? 'rejected' as const : null;
      const note = text(body.note, 5, 200);
      if (!outcome || !note) return refuse(op, !outcome ? 'invalid_decision' : 'note_required', 400, place, d0!.id);
      if (d0!.checkout?.by === op.actor.personId || d0!.collectedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, d0!.id, { number: d0!.bookingNumber });
      return guarded(op, place, d0!.id, async tx => {
        const d = (await tx.get('roomDeposits', d0!.id))!;
        if (d.status !== 'deduction_pending') throw new Refusal('deposit_not_pending', 409, { status: d.status });
        const deduction = outcome === 'approved' ? Math.min(d.checkout!.linenLostMinor + d.checkout!.damageMinor, d.amountMinor) : 0;
        const at = tx.now().toISOString();
        const set: Partial<RoomDeposit> = { status: deduction ? 'settled' : 'refunded', decision: { by: op.actor.personId, at, outcome, note: redactText(note!) }, refundMinor: d.amountMinor - deduction, retainedMinor: deduction, settledAt: at };
        if (!await tx.update('roomDeposits', d.id, { version: d.version, status: 'deduction_pending' }, { ...set, version: d.version + 1 })) throw new Refusal('concurrent_change_retry', 409);
        await tx.append(event(op, 'allowed', place, d.id, { number: d.bookingNumber, outcome, retainedMinor: deduction, refundMinor: d.amountMinor - deduction, recordedBy: d.checkout!.by }));
        return { deposit: depositView({ ...d, ...set } as RoomDeposit) };
      });
    },
    // ---- Desk board: arrivals (late, overdue) and deposits ----
    async deskBoard(session: string) {
      const op = await operation(session, 'accommodation.operations.board');
      // The deduction decider (room.charge.dispute: the supervisor, and the EO of an EO-final one-line temple) reads this board without holding a desk power.
      const { place } = await dc.ownTemple(op, [...P.booking.read, 'room.charge.dispute'], true);
      const now = dc.clock(), today = istDay(now);
      const hhmm = new Date(now.getTime() + 330 * 60_000).toISOString().slice(11, 16);
      const bookings = (await store.find('bookings', { institution: place.id, status: 'confirmed' }, 5000)).filter(b => b.checkIn <= today);
      const markers = await store.find('publicStays', { institution: place.id, kind: 'booking' }, 5000);
      const arrivals = bookings.map(b => {
        const late = markers.find(m => m.targetId === b.id)?.lateArrival;
        const state = b.checkIn < today ? 'overdue' as const : late ? 'late_notified' as const : hhmm >= lateAfter ? 'late' as const : 'expected' as const;
        return { id: b.id, number: b.number, roomType: b.roomTypeName, checkIn: b.checkIn, checkOut: b.checkOut, rooms: b.rooms, guests: b.guests, state, lateBy: late?.by ?? null };
      }).sort((a, b) => a.checkIn.localeCompare(b.checkIn) || a.number.localeCompare(b.number));
      const deposits = (await store.find('roomDeposits', { institution: place.id }, 5000)).sort((a, b) => b.collectedAt.localeCompare(a.collectedAt)).slice(0, 200);
      const s = await dc.templeSettings(place.id);
      await store.record(event(op, 'allowed', place, undefined, { arrivals: arrivals.length, deposits: deposits.length }));
      const me = op.actor.personId, mayDecide = can(op, 'room.charge.dispute', place);
      // What this person may decide now: a deduction the person who collected the deposit or checked the room out does not decide (same-person rule).
      const decidable = mayDecide ? deposits.filter(d => d.status === 'deduction_pending' && d.checkout?.by !== me && d.collectedBy !== me).map(d => d.id) : [];
      return { day: today, personId: me, decidable, arrivals, deposits: deposits.map(depositView), sources: s.sources,
        rules: { depositRupees: s.settings.roomDepositRupees, linenSetsPerRoom: s.settings.linenSetsPerRoom, linenLossRupees: s.settings.linenLossRupees, approval: s.settings.depositDeductionApproval },
        can: { collect: can(op, P.booking.checkIn, place), checkout: can(op, P.booking.checkOut, place), decide: can(op, 'room.charge.dispute', place), cancel: can(op, P.booking.write, place) } };
    },
    // ---- Meal demand and dispatch (DS-11) ----
    async mealBoard(session: string, query: { day?: string | null }) {
      const op = await operation(session, 'prasada.operations.board');
      const { place } = await dc.ownTemple(op, [...P.kitchen.read, ...P.coupon.issue], true);   // kitchen, and the serving or prasada counters that acknowledge
      const today = istDay(dc.clock());
      const day = validDay(query.day) ? query.day! : today;
      const [slots, coupons, plans, stays, sponsorships, dispatches] = await Promise.all([store.find('slots', { institution: place.id, date: day }, 500), store.find('coupons', { institution: place.id, date: day }, 20000),
        store.find('plans', { institution: place.id, date: day }, 500), store.find('bookings', { institution: place.id }, 20000), store.find('sponsorships', { institution: place.id, kind: 'annadana', on: day }, 50),
        store.find('mealDispatches', { institution: place.id, date: day }, 2000)]);
      const live = (c: { status: string }) => !['cancelled', 'expired'].includes(c.status);
      const guests = stays.filter((b: RoomBooking) => (b.status === 'confirmed' || b.status === 'checked_in') && b.nights.includes(day)).reduce((n, b) => n + b.guests, 0);
      const rows = slots.map(s => {
        const cs = coupons.filter(c => c.slotId === s.id && live(c));
        const plan = plans.find(p => p.slotId === s.id);
        const sent = dispatches.filter(d => d.slotId === s.id);
        return { slot: s.id, offering: s.offeringName, window: s.start + '–' + s.end, capacity: s.capacity, reserved: cs.reduce((n, c) => n + c.quantity, 0), served: s.fulfilled,
          planned: plan?.plannedQty ?? null, dispatched: sent.reduce((n, d) => n + d.portions, 0), received: sent.reduce((n, d) => n + (d.ack?.received ?? 0), 0) };
      }).sort((a, b) => a.window.localeCompare(b.window));
      const s = await dc.templeSettings(place.id);
      await store.record(event(op, 'allowed', place, undefined, { day, slots: rows.length }));
      return { day, slots: rows, roomGuests: guests, sponsorships: sponsorships.filter(x => x.status === 'confirmed').map(x => ({ number: x.number, donor: x.donorMasked, amountMinor: x.amountMinor })),
        dispatches: dispatches.sort((a, b) => b.dispatchedAt.localeCompare(a.dispatchedAt)).map(dispatchView), sources: s.sources,
        rules: { sponsorMinRupees: s.settings.mealSponsorMinRupees, ackRequired: s.settings.dispatchAckRequired, maxPortions: s.settings.dispatchMaxPortions },
        can: { dispatch: P.kitchen.plan.some(x => can(op, x, place)), acknowledge: P.coupon.issue.some(x => can(op, x, place)) } };
    },
    async dispatch(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.dispatch.send');
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      await require(op, [P.kitchen.stock], slot ? placeOf(slot) : null, typeof body.slot === 'string' ? body.slot.slice(0, 64) : undefined);
      const place = placeOf(slot!);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const portions = Number(body.portions);
      const point = typeof body.point === 'string' && pointPattern.test(body.point.trim()) ? body.point.trim() : null;
      const s = await dc.templeSettings(slot!.institution);
      const invalid = !requestKey ? 'request_key_required' : !point ? 'point_required' : !Number.isInteger(portions) || portions < 1 || portions > s.settings.dispatchMaxPortions ? 'invalid_portions' : null;
      if (invalid) return refuse(op, invalid, 400, place, slot!.id);
      return guarded(op, place, slot!.id, async tx => {
        await activeIn(tx, slot!.institution, 'prasada', ['suspended']);
        await settingsOf(slot!.institution);
        const [existing] = await tx.find('mealDispatches', { institution: slot!.institution, requestKey: requestKey! });
        if (existing) { await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true })); return { dispatch: dispatchView(existing), replayed: true }; }
        const temple = await options.registry.temple(slot!.institution);
        const seq = await tx.nextNumber(`${slot!.institution}:dispatch`, 'MDS');
        const d: MealDispatch = { id: randomUUID(), institution: slot!.institution, ...(slot!.jurisdiction ? { jurisdiction: slot!.jurisdiction } : {}), number: `${temple?.registryCode ?? slot!.institution}/MDS/${String(seq).padStart(6, '0')}`,
          seq, requestKey: requestKey!, slotId: slot!.id, offeringName: slot!.offeringName, date: slot!.date, point: redactText(point!), portions, dispatchedBy: op.actor.personId,
          dispatchedAt: tx.now().toISOString(), status: s.settings.dispatchAckRequired ? 'sent' : 'received', version: 1, ...synthetic(op) };
        if (await tx.insert('mealDispatches', d) === 'duplicate') throw new Refusal('concurrent_change_retry', 409);
        await tx.append(event(op, 'allowed', place, d.id, { number: d.number, portions, point: d.point, offering: d.offeringName, ackRequired: s.settings.dispatchAckRequired }));
        return { dispatch: dispatchView(d), replayed: false };
      });
    },
    async acknowledge(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.dispatch.acknowledge');
      const d0 = typeof body.dispatch === 'string' && uuidPattern.test(body.dispatch) ? await store.get('mealDispatches', body.dispatch) : null;
      await require(op, P.coupon.issue, d0 ? placeOf(d0) : null, typeof body.dispatch === 'string' ? body.dispatch.slice(0, 64) : undefined);
      const place = placeOf(d0!);
      const received = Number(body.received);
      const note = body.note === undefined || body.note === '' ? undefined : text(body.note, 5, 200);
      if (!Number.isInteger(received) || received < 0) return refuse(op, 'invalid_portions', 400, place, d0!.id);
      if (received !== d0!.portions && !note) return refuse(op, 'difference_note_required', 400, place, d0!.id, { number: d0!.number });
      if (d0!.dispatchedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, d0!.id, { number: d0!.number });
      return guarded(op, place, d0!.id, async tx => {
        const d = (await tx.get('mealDispatches', d0!.id))!;
        if (d.status !== 'sent') throw new Refusal('dispatch_already_acknowledged', 409, { number: d.number, status: d.status });
        const status = received === d.portions ? 'received' as const : 'discrepancy' as const;
        const ack = { by: op.actor.personId, at: tx.now().toISOString(), received, ...(note ? { note: redactText(note) } : {}) };
        if (!await tx.update('mealDispatches', d.id, { version: d.version, status: 'sent' }, { status, ack, version: d.version + 1 })) throw new Refusal('concurrent_change_retry', 409);
        await tx.append(event(op, 'allowed', place, d.id, { number: d.number, portions: d.portions, received, difference: received - d.portions, flagged: status === 'discrepancy' }));
        return { dispatch: dispatchView({ ...d, status, ack }) };
      });
    },
  };
}
export type StayOperations = ReturnType<typeof makeStayOperations>;
