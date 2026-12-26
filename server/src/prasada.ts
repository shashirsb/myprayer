// Food / prasada service (module 6, docs/modules/accommodation-prasada.md): temple staff configure offerings (prasada or meal, free or paid
// with tariff-style rates, per-coupon limit) and service slots (IST date and window, capacity from the recorded stock); counter staff issue
// numbered coupons (reservation or allocation), and serving staff fulfil them at the counter. Each temple's data is its own (temple ID); the
// module must be active for the temple (two-person Ministry decision).
//
// Capacity: a slot's allocated count lives in the slot record and is written only at the version read, so concurrent coupons for the last
// places cannot both succeed. Fulfilment is idempotent by request key, never exceeds the coupon's remaining quantity, and a fully served
// coupon is refused (`already_fulfilled`). Cancellation releases the unfulfilled quantity once. Every issue, fulfilment and cancellation is
// kept in the coupon's history and on the evidence chain, allowed or refused.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './evidence.ts';
import { Refusal, Retry, addDays, codePattern, daysBetween, hospitalityCore, istInstant, keyPattern, text, timePattern, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { TempleRecord } from './registry.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import type { Coupon, HistoryEntry, HospitalityStore, Offering, ServiceSlot } from './hospitality-store.ts';
import { istDay, shiftOf } from './settlement.ts';
import { postPayment, postRefundDue } from './hospitality-accounts.ts';
import { openOrder } from './hospitality-payments.ts';
import { drawFromBatches } from './kitchen.ts';
import { foodStanding } from './food-compliance.ts';

const fingerprint = (value: object) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export type PrasadaHooks = { onCancelled?: (coupon: Coupon) => Promise<unknown> };

export function makePrasada(store: HospitalityStore, access: FundAccess, options: HospitalityOptions, hooks: PrasadaHooks = {}) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, readAs, activeIn, placeOf, synthetic, policy } = core;
  const P = policy.permissions;
  const readPermissions = ['meal.shift.read', P.coupon.fulfil, P.stock, ...P.coupon.issue, P.configure, P.rates.propose, P.rates.approve, 'temple.operations.read'];
  const history = (op: Operation, at: string, action: string, detail?: HistoryEntry['detail']): HistoryEntry => ({ at, by: op.actor.personId, action, ...(detail ? { detail } : {}) });
  const ended = (slot: ServiceSlot, now: Date) => now >= istInstant(slot.date, slot.end);
  async function couponIn(op: Operation, ref: unknown, permissions: string[], extra?: Record<string, unknown>) {
    const value = typeof ref === 'string' ? ref.trim() : '';
    const institution = op.actor.assignment?.institution;
    const coupon = uuidPattern.test(value) ? await store.get('coupons', value)
      : value.includes('/') && institution ? (await store.find('coupons', { institution, number: value.slice(0, 64) }, 1))[0] ?? null : null;
    await require(op, permissions, coupon ? placeOf(coupon) : null, value.slice(0, 64) || undefined, extra);
    return { coupon: coupon!, place: placeOf(coupon!) };
  }

  const api = {
    core,

    // ---- Configuration: offerings (slot.configure), service slots (slot.configure or meal.stock.record), stock/capacity (meal.stock.record). ----
    async createOffering(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.offering.create');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const code = typeof body.code === 'string' && codePattern.test(body.code.trim().toUpperCase()) ? body.code.trim().toUpperCase() : null;
      const name = text(body.name, 3, 80), unit = text(body.unit, 2, 20);
      const kind = body.kind === 'prasada' || body.kind === 'meal' ? body.kind : null;
      const charge = body.charge === 'free' || body.charge === 'paid' ? body.charge : null;
      const limit = Number(body.perReservationLimit);
      const nameKn = body.nameKn === undefined || body.nameKn === '' ? undefined : text(body.nameKn, 2, 80);
      const packageSize = body.packageSize === undefined || body.packageSize === '' ? undefined : text(body.packageSize, 2, 40);
      const dailyLimit = body.dailyLimit === undefined || body.dailyLimit === '' ? undefined : Number(body.dailyLimit);
      const classes = ['free_annadanam', 'free_prasada', 'sponsored_annadanam', 'paid_prasada', 'seva_linked', 'complimentary'] as const;
      const serviceClass = body.serviceClass === undefined || body.serviceClass === '' ? (charge === 'paid' ? 'paid_prasada' : kind === 'meal' ? 'free_annadanam' : 'free_prasada') : classes.find(c => c === body.serviceClass);
      // A class must agree with what the item is: paid and complimentary items are priced; the others are free; Annadanam classes are meals.
      const classFits = !serviceClass ? false : serviceClass === 'paid_prasada' ? charge === 'paid' && kind === 'prasada' : serviceClass === 'complimentary' ? charge === 'paid'
        : charge === 'free' && (serviceClass === 'free_annadanam' || serviceClass === 'sponsored_annadanam' ? kind === 'meal' : kind === 'prasada');
      const invalid = nameKn === null ? 'invalid_name_kn' : packageSize === null ? 'invalid_package_size' : dailyLimit !== undefined && (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 1_000_000) ? 'invalid_daily_limit'
        : !classFits ? 'invalid_service_class' : !code ? 'invalid_code' : !name ? 'invalid_name' : !kind ? 'invalid_kind' : !unit ? 'invalid_unit' : !charge ? 'invalid_charge'
        : !Number.isInteger(limit) || limit < 1 || limit > policy.prasada.maxPerCoupon ? 'invalid_limit' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const offering: Offering = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, code: code!, name: name!, kind: kind!, unit: unit!, charge: charge!,
        perReservationLimit: limit, status: 'active', ...(body.labRequired === true || body.labRequired === 'on' ? { labRequired: true } : {}), ...(nameKn ? { nameKn } : {}), ...(packageSize ? { packageSize } : {}), ...(dailyLimit ? { dailyLimit } : {}), serviceClass: serviceClass!, createdBy: op.actor.personId, createdAt: op.at.toISOString(), ...synthetic(op) };
      return guarded(op, place, offering.id, async tx => {
        await activeIn(tx, temple.id, 'prasada', ['not_requested', 'suspended']);
        if (await tx.insert('offerings', offering) === 'duplicate') throw new Refusal('code_taken', 409);
        await tx.append(event(op, 'allowed', place, offering.id, { code: offering.code, kind: kind!, charge: charge!, perReservationLimit: limit, serviceClass: serviceClass!, ...(dailyLimit ? { dailyLimit } : {}) }));
        return offering;
      });
    },
    async createSlot(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.slot.create');
      const { temple, place } = await ownTemple(op, [P.configure, P.stock]);
      const offering = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
      const date = validDay(body.date) ? body.date : null;
      const start = typeof body.start === 'string' && timePattern.test(body.start) ? body.start : null, end = typeof body.end === 'string' && timePattern.test(body.end) ? body.end : null;
      const capacity = Number(body.capacity);
      const entry = body.entry === undefined || body.entry === '' ? (offering?.serviceClass === 'free_annadanam' ? 'open' : 'coupon') : body.entry === 'open' || body.entry === 'token' || body.entry === 'coupon' ? body.entry : null;
      const sitting = body.session === undefined || body.session === '' ? undefined : text(body.session, 2, 30);
      const expected = body.expectedDevotees === undefined || body.expectedDevotees === '' ? undefined : Number(body.expectedDevotees);
      const invalid = entry === null || (entry === 'open' && offering?.charge === 'paid') ? 'invalid_entry' : sitting === null ? 'invalid_session' : expected !== undefined && (!Number.isInteger(expected) || expected < 1 || expected > 1_000_000) ? 'invalid_expected'
        : !offering || offering.institution !== temple.id || offering.status !== 'active' ? 'offering_not_found' : !date || date < istDay(op.at) || daysBetween(istDay(op.at), date) > policy.prasada.advanceDays ? 'invalid_date'
        : !start || !end || end <= start ? 'invalid_window' : !Number.isInteger(capacity) || capacity < 1 || capacity > 100_000 ? 'invalid_capacity' : null;
      if (invalid) return refuse(op, invalid, 400, place, undefined, { field: invalid });
      const at = op.at.toISOString();
      const slot: ServiceSlot = { id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, offeringId: offering!.id, offeringName: offering!.name, date: date!, start: start!, end: end!,
        capacity, allocated: 0, fulfilled: 0, version: 1, status: 'open', createdBy: op.actor.personId, createdAt: at, history: [history(op, at, 'created', { capacity })],
        entry: entry as 'open' | 'token' | 'coupon', ...(sitting ? { session: sitting } : {}), ...(expected ? { expectedDevotees: expected } : {}), ...synthetic(op) };
      return guarded(op, place, slot.id, async tx => {
        await activeIn(tx, temple.id, 'prasada', ['not_requested', 'suspended']);
        if (offering!.dailyLimit) {
          const same = (await tx.find('slots', { institution: temple.id, offeringId: offering!.id, date: date! })).reduce((n, x) => n + x.capacity, 0);
          if (same + capacity > offering!.dailyLimit) throw new Refusal('daily_limit_exceeded', 409, { dailyLimit: offering!.dailyLimit, alreadyPlanned: same, requested: capacity });
        }
        if (await tx.insert('slots', slot) === 'duplicate') throw new Refusal('slot_exists', 409);
        await tx.append(event(op, 'allowed', place, slot.id, { offering: offering!.id, date: date!, start: start!, end: end!, capacity }));
        return slot;
      });
    },
    // Recorded stock sets the slot's capacity (never below what is already allocated); closing a slot stops new coupons.
    async recordStock(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.stock.record');
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const place = slot ? placeOf(slot) : null;
      await require(op, [P.stock, P.configure], place, typeof body.slot === 'string' ? body.slot.slice(0, 64) : undefined);
      const capacity = body.capacity === undefined || body.capacity === '' ? slot!.capacity : Number(body.capacity);
      const status = body.status === 'closed' ? 'closed' as const : body.status === 'open' ? 'open' as const : slot!.status;
      const reason = text(body.reason, 5, 250);
      const invalid = !Number.isInteger(capacity) || capacity < 0 || capacity > 100_000 ? 'invalid_capacity' : !reason ? 'reason_required' : capacity === slot!.capacity && status === slot!.status ? 'no_change' : null;
      if (invalid) return refuse(op, invalid, 400, place!, slot!.id, { field: invalid });
      return guarded(op, place!, slot!.id, async tx => {
        await activeIn(tx, slot!.institution, 'prasada', ['not_requested', 'suspended']);
        const fresh = (await tx.get('slots', slot!.id))!;
        if (capacity < fresh.allocated) throw new Refusal('capacity_below_allocated', 409, { allocated: fresh.allocated });
        const at = tx.now().toISOString();
        const set = { capacity, status, version: fresh.version + 1, history: [...fresh.history, history(op, at, 'stock_recorded', { from: fresh.capacity, capacity, status, reason: redactText(reason!) })] };
        if (!await tx.update('slots', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { fromCapacity: fresh.capacity, capacity, status, allocated: fresh.allocated, reason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },

    // ---- Anonymous headcount (Phase 6): free meals and free prasada at an open sitting need no coupon and no name. The counter records how many were
    // served; the count draws from released batches when the kitchen planned the sitting (so nothing unproduced is served) and is otherwise just a tally.
    // Idempotent by request key; more than the plan is allowed (demand rises) but is recorded as above plan. ----
    async headcount(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.headcount.record');
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const place = slot ? placeOf(slot) : null;
      await require(op, [P.coupon.fulfil], place, typeof body.slot === 'string' ? body.slot.slice(0, 64) : undefined);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const count = Number(body.count);
      const invalid = !requestKey ? 'request_key_required' : !Number.isInteger(count) || count < 1 || count > 5000 ? 'invalid_count' : null;
      if (invalid) return refuse(op, invalid, 400, place!, slot!.id, { field: invalid });
      const station = op.actor.assignment?.station;
      return guarded(op, place!, slot!.id, async tx => {
        await activeIn(tx, slot!.institution, 'prasada');
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const fresh = (await tx.get('slots', slot!.id))!;
        const earlier = (fresh.headcount ?? []).find(h => h.requestKey === requestKey);
        if (earlier) {
          if (earlier.count !== count || earlier.by !== op.actor.personId) throw new Refusal('request_key_reused', 409);
          await tx.append(event(op, 'allowed', place!, fresh.id, { replayed: true, count, fulfilled: fresh.fulfilled }));
          return { slot: fresh, replayed: true };
        }
        if (fresh.entry !== 'open') throw new Refusal('headcount_not_allowed', 409, { entry: fresh.entry ?? 'coupon' });
        if (fresh.status !== 'open') throw new Refusal('slot_closed', 409);
        if ((await tx.find('plans', { slotId: fresh.id, status: 'closed' })).length) throw new Refusal('slot_closed', 409);
        if (fresh.date !== today) throw new Refusal('outside_service_date', 409, { date: fresh.date, today });
        if (ended(fresh, now)) throw new Refusal('service_window_passed', 409, { date: fresh.date, end: fresh.end });
        const batches = await drawFromBatches(tx, fresh.id, count, now);
        const entry = { id: randomUUID(), requestKey: requestKey!, count, at, by: op.actor.personId, ...(station ? { counter: station } : {}), ...(batches ? { batches } : {}) };
        const set = { fulfilled: fresh.fulfilled + count, headcount: [...(fresh.headcount ?? []), entry], version: fresh.version + 1, history: [...fresh.history, history(op, at, 'headcount', { count })] };
        if (!await tx.update('slots', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { count, fulfilled: set.fulfilled, planned: fresh.capacity, abovePlan: set.fulfilled > fresh.capacity, ...(batches ? { batches: batches.map(b => b.batchCode) } : {}), businessDay: today }));
        return { slot: { ...fresh, ...set } as ServiceSlot, replayed: false };
      });
    },

    // ---- Shelf life (Phase 6): per item, proposed with an approved reference, approved by a different tariff approver. No duration is assumed. ----
    async proposeShelfLife(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.shelf_life.propose');
      const { temple, place } = await ownTemple(op, [P.configure]);
      const offering = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
      const hours = Number(body.hours), reference = text(body.reference, 5, 200);
      const invalid = !offering || offering.institution !== temple.id ? 'offering_not_found' : !Number.isInteger(hours) || hours < 1 || hours > 24 * 365 ? 'invalid_hours' : !reference ? 'reference_required' : null;
      if (invalid) return refuse(op, invalid, invalid === 'offering_not_found' ? 404 : 400, place, undefined, { field: invalid });
      return guarded(op, place, offering!.id, async tx => {
        await activeIn(tx, temple.id, 'prasada', ['not_requested', 'suspended']);
        const set = { shelfLife: { hours, reference: redactText(reference!), status: 'proposed' as const, proposedBy: op.actor.personId, proposedAt: tx.now().toISOString() } };
        if (!await tx.update('offerings', offering!.id, {}, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, offering!.id, { hours, reference: redactText(reference!) }));
        return { ...offering!, ...set };
      });
    },
    async decideShelfLife(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.shelf_life.decide');
      const offering = typeof body.offering === 'string' && uuidPattern.test(body.offering) ? await store.get('offerings', body.offering) : null;
      const place = offering ? placeOf(offering) : null;
      const extra = { initiatorPersonId: offering?.shelfLife?.proposedBy, amountMinor: 0 };
      if (offering?.shelfLife?.proposedBy === op.actor.personId && can(op, P.rates.approve, place!, { ...extra, initiatorPersonId: offering.shelfLife.proposedBy + ':other' })) return refuse(op, 'self_approval_refused', 403, place!, offering.id);
      await require(op, [P.rates.approve], place, typeof body.offering === 'string' ? body.offering.slice(0, 64) : undefined, extra);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null, reason = text(body.reason, 5, 250);
      const current = offering!.shelfLife;
      const invalid = !decision ? 'invalid_decision' : !reason ? 'reason_required' : current?.status !== 'proposed' ? 'nothing_to_decide' : current.proposedBy === op.actor.personId ? 'self_approval_refused' : null;
      if (invalid) return refuse(op, invalid, 409, place!, offering!.id, { field: invalid });
      return guarded(op, place!, offering!.id, async tx => {
        const set = { shelfLife: { ...current!, status: decision === 'approve' ? 'approved' as const : 'rejected' as const, decidedBy: op.actor.personId, decidedAt: tx.now().toISOString(), decisionReason: redactText(reason!) } };
        if (!await tx.update('offerings', offering!.id, {}, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, offering!.id, { decision: decision!, hours: current!.hours }));
        return { ...offering!, ...set };
      });
    },

    async overview(session: string, day?: string | null) {
      const op = await operation(session, 'prasada.overview.read');
      const { temple, place } = await ownTemple(op, readPermissions, true);
      const today = istDay(op.at);
      const date = validDay(day) ? day : today;
      const [offerings, slots, coupons, rates, module] = await Promise.all([store.find('offerings', { institution: temple.id }, 500), store.find('slots', { institution: temple.id, date }, 500),
        store.find('coupons', { institution: temple.id, date }, 5000), core.ratesFor(temple.id, 'prasada', op, place), core.moduleOf(temple.id, 'prasada')]);
      const prices = await Promise.all(offerings.filter(o => o.charge === 'paid').map(async o => ({ offering: o.id, rate: await core.rateOn(store, o.id, date) })));
      const closedPlans = await store.find('plans', { institution: temple.id, date, status: 'closed' });
      const closedSlots = new Set(closedPlans.map(plan => plan.slotId));
      const visibleSlots = slots.map(slot => closedSlots.has(slot.id) ? { ...slot, status: 'closed' as const } : slot);
      return { temple, date, today, module, offerings, slots: visibleSlots.sort((a, b) => a.start.localeCompare(b.start)), coupons: coupons.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)), rates, prices,
        personId: op.actor.personId, station: op.actor.assignment?.station,
        can: { configure: can(op, P.configure, place), stock: can(op, P.stock, place), issue: P.coupon.issue.some(p => can(op, p, place)), fulfil: can(op, P.coupon.fulfil, place),
          proposeRate: can(op, op.actor.assignment?.eoFinal ? 'hospitality.rate.propose' : P.rates.propose, place), decideRate: can(op, P.rates.approve, place, readAs(op)) } };
    },

    // ---- Coupon issue (reservation or allocation), idempotent by request key. ----
    async issue(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.coupon.issue');
      const { temple, place } = await ownTemple(op, P.coupon.issue);
      return issueAs(op, temple, place, body);
    },
    // Pre-GCP batch 6 (M06-01): a devotee's own meal or prasada coupon from the public page (src/public-stays.ts authorizes it and supplies an
    // anonymous public actor). Same slots, limits and rates; a paid coupon is always paid online.
    issuePublic: (op: Operation, temple: TempleRecord, body: Record<string, unknown>) => issueAs(op, temple, { id: temple.id, jurisdiction: temple.jurisdiction }, body, true),
  };
  async function issueAs(op: Operation, temple: TempleRecord, place: { id: string; jurisdiction?: string }, body: Record<string, unknown>, pub = false) {
      const event = (o: Operation, outcome: Parameters<typeof core.event>[1], pl: Parameters<typeof core.event>[2], record?: string, detail?: Parameters<typeof core.event>[4]) =>
        ({ ...core.event(o, outcome, pl, record, detail), ...(pub ? { actorType: 'anonymous' as const } : {}) });
      const slot = typeof body.slot === 'string' && uuidPattern.test(body.slot) ? await store.get('slots', body.slot) : null;
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      const quantity = Number(body.quantity);
      const invalid = !requestKey ? 'request_key_required' : !slot || slot.institution !== temple.id ? 'slot_not_found' : !Number.isInteger(quantity) || quantity < 1 ? 'invalid_quantity' : null;
      if (invalid) return refuse(op, invalid, invalid === 'slot_not_found' ? 404 : 400, place, undefined, { field: invalid });
      const rawPayment = body.payment && typeof body.payment === 'object' && !Array.isArray(body.payment) ? body.payment as Record<string, unknown> : {};
      const print = fingerprint({ slot: slot!.id, quantity, mode: String(rawPayment.mode ?? ''), reference: String(rawPayment.reference ?? '').trim() });
      const station = op.actor.assignment?.station;
      return guarded(op, place, requestKey!, async tx => {
        await activeIn(tx, temple.id, 'prasada');
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const [existing] = await tx.find('coupons', { institution: temple.id, requestKey });
        if (existing) {
          if (existing.fingerprint !== print || existing.issuedBy !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: existing.number });
          await tx.append(event(op, 'allowed', place, existing.id, { number: existing.number, replayed: true, quantity: existing.quantity }));
          return { coupon: existing, replayed: true };
        }
        const fresh = (await tx.get('slots', slot!.id))!;
        const offering = (await tx.get('offerings', fresh.offeringId))!;
        const limit = Math.min(offering.perReservationLimit, policy.prasada.maxPerCoupon);
        if (fresh.status !== 'open' || offering.status !== 'active') throw new Refusal('slot_closed', 409);
        if ((await tx.find('plans', { slotId: fresh.id, status: 'closed' })).length) throw new Refusal('slot_closed', 409);
        if (fresh.date < today || ended(fresh, now)) throw new Refusal('service_window_passed', 409, { date: fresh.date, end: fresh.end });
        if (daysBetween(today, fresh.date) > policy.prasada.advanceDays) throw new Refusal('beyond_booking_window', 409);
        if (quantity > limit) throw new Refusal('quantity_limit_exceeded', 409, { limit, requested: quantity });
        if (fresh.allocated + quantity > fresh.capacity) throw new Refusal('no_availability', 409, { available: Math.max(fresh.capacity - fresh.allocated, 0), requested: quantity });
        // Food compliance rule (per temple, set by the approver): an expired, missing or unverified registration may stop paid prasada or all food service.
        const food = await foodStanding(tx, temple.id, today);
        if (offering.charge === 'paid' ? food.blocks.paid : food.blocks.all) throw new Refusal('food_registration_required', 409, { standing: food.status });
        const rate = offering.charge === 'paid' ? await core.rateOn(tx, offering.id, fresh.date) : null;
        if (offering.charge === 'paid' && !rate) throw new Refusal('rate_not_approved', 409, { date: fresh.date });
        const unitAmountMinor = rate?.amountMinor ?? 0, amountMinor = unitAmountMinor * quantity;
        // Online: the places are held while the provider collects (released if the order expires); offline: recorded at the counter now.
        const online = pub ? amountMinor > 0 : rawPayment.mode === 'online';
        if (online && !options.onlinePayments) throw new Refusal('online_payment_not_enabled', 409);
        if (online && !amountMinor) throw new Refusal('payment_not_expected', 400);
        const payment = online ? null : core.parsePayment(pub ? {} : body, policy.prasada.paymentModes, amountMinor);
        if (payment && 'invalid' in payment) throw new Refusal(payment.invalid, payment.invalid === 'charge_changed' ? 409 : 400, { field: payment.invalid, amountMinor });
        if (!await tx.update('slots', fresh.id, { version: fresh.version }, { allocated: fresh.allocated + quantity, version: fresh.version + 1 })) throw new Retry();
        const series = 'PRS-' + today.slice(0, 4);
        const seq = await tx.nextNumber(temple.id, series);
        const coupon: Coupon = {
          id: randomUUID(), institution: temple.id, jurisdiction: temple.jurisdiction, registryCode: temple.registryCode, templeName: temple.name, series, seq,
          number: `${temple.registryCode}/${series}/${String(seq).padStart(6, '0')}`, requestKey: requestKey!, fingerprint: print, slotId: fresh.id, offeringId: offering.id,
          offeringName: offering.name, kind: offering.kind, unit: offering.unit, date: fresh.date, window: fresh.start + '–' + fresh.end, quantity, fulfilledQuantity: 0,
          charge: offering.charge, unitAmountMinor, amountMinor, ...(rate ? { rateId: rate.id } : {}), ...(payment ? { payment } : {}), status: online ? 'awaiting_payment' : 'reserved', ...(station ? { counter: station } : {}), ...(offering.charge === 'paid' && food.number ? { fssaiNumber: food.number } : {}),
          issuedBy: op.actor.personId, issuedRole: op.actor.assignment?.role ?? '', issuedAt: at, businessDay: today, fulfilments: [], history: [history(op, at, 'issued', { quantity })],
          version: 1, policy: { version: policy.version, source: policy.source }, ...synthetic(op),
        };
        if (online) {
          const order = await openOrder(tx, { kind: 'coupon', id: coupon.id, number: coupon.number, institution: coupon.institution, jurisdiction: coupon.jurisdiction,
            amountMinor, synthetic: coupon.synthetic }, op.actor.personId, policy.payments.orderMinutes);
          coupon.payment = { mode: 'online', source: 'provider', orderId: order.id, amountMinor };
          coupon.paymentExpiresAt = order.expiresAt;
        }
        if (await tx.insert('coupons', coupon) === 'duplicate') throw new Retry();
        if (payment) await postPayment(tx, 'prasada', coupon, amountMinor, payment.mode, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, coupon.id, { number: coupon.number, series, seq, slot: fresh.id, offering: offering.id, kind: offering.kind, date: fresh.date, quantity,
          charge: offering.charge, amountMinor, ...(rate ? { rateId: rate.id } : {}), allocatedAfter: fresh.allocated + quantity, capacity: fresh.capacity,
          ...(payment ? { paymentMode: payment.mode, paymentSource: payment.source, ...(payment.reference ? { paymentReference: redactText(payment.reference) } : {}) } : {}),
          ...(coupon.payment?.mode === 'online' ? { paymentMode: 'online', paymentSource: 'provider', paymentOrder: coupon.payment.orderId } : {}),
          ...(station ? { counter: station } : {}), shift: shiftOf(op.actor.assignment?.shift, now), businessDay: today, policy: policy.version }));
        return { coupon, replayed: false };
      });
  }
  return {
    ...api,
    async coupon(session: string, ref: string) {
      const op = await operation(session, 'prasada.coupon.read');
      const { coupon, place } = await couponIn(op, ref, readPermissions, readAs(op));
      await store.record(event(op, 'allowed', place, coupon.id, { number: coupon.number }));
      const now = op.at, today = istDay(now);
      const slot = await store.get('slots', coupon.slotId);
      const open = coupon.status === 'reserved' || coupon.status === 'partially_fulfilled';
      return { coupon, slot, today, can: { fulfil: open && today === coupon.date && can(op, P.coupon.fulfil, place), cancel: open && P.coupon.cancel.some(p => can(op, p, place)) } };
    },

    // ---- Counter fulfilment (meal.fulfil): on the service date, never more than the remaining quantity, idempotent by request key. ----
    async fulfil(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.coupon.fulfil');
      const { coupon, place } = await couponIn(op, body.coupon, [P.coupon.fulfil]);
      const requestKey = typeof body.requestKey === 'string' && keyPattern.test(body.requestKey) ? body.requestKey : null;
      // An empty quantity means "everything still unserved", resolved inside the transaction so a fully served coupon is refused as such.
      const asked = body.quantity === undefined || body.quantity === null || body.quantity === '' ? null : Number(body.quantity);
      if (!requestKey) return refuse(op, 'request_key_required', 400, place, coupon.id);
      if (asked !== null && (!Number.isInteger(asked) || asked < 1)) return refuse(op, 'invalid_quantity', 400, place, coupon.id, { number: coupon.number });
      const station = op.actor.assignment?.station;
      return guarded(op, place, coupon.id, async tx => {
        await activeIn(tx, coupon.institution, 'prasada');
        const now = tx.now(), at = now.toISOString(), today = istDay(now);
        const current = (await tx.get('coupons', coupon.id))!;
        const previous = current.fulfilments.find(f => f.requestKey === requestKey);
        if (previous) {
          if ((asked !== null && previous.quantity !== asked) || previous.by !== op.actor.personId) throw new Refusal('request_key_reused', 409, { number: current.number });
          await tx.append(event(op, 'allowed', place, current.id, { number: current.number, replayed: true, quantity: previous.quantity, fulfilledQuantity: current.fulfilledQuantity }));
          return { coupon: current, replayed: true };
        }
        if (current.status === 'fulfilled') throw new Refusal('already_fulfilled', 409, { number: current.number, fulfilledQuantity: current.fulfilledQuantity });
        if (current.status === 'cancelled') throw new Refusal('coupon_cancelled', 409, { number: current.number });
        if (current.status === 'awaiting_payment') throw new Refusal('payment_pending', 409, { number: current.number });
        if (current.status === 'expired') throw new Refusal('payment_expired', 409, { number: current.number });
        if (policy.prasada.fulfilOnServiceDateOnly && today !== current.date) throw new Refusal('outside_service_date', 409, { number: current.number, date: current.date, today });
        const remaining = current.quantity - current.fulfilledQuantity;
        const quantity = asked ?? remaining;
        if (quantity > remaining) throw new Refusal('quantity_exceeds_remaining', 409, { number: current.number, remaining, requested: quantity });
        // When the kitchen plans this slot, the served quantity is drawn from unexpired production batches (earliest best-before first).
        const batches = await drawFromBatches(tx, current.slotId, quantity, now);
        const slot = (await tx.get('slots', current.slotId))!;
        if (!await tx.update('slots', slot.id, { version: slot.version }, { fulfilled: slot.fulfilled + quantity, version: slot.version + 1 })) throw new Retry();
        const fulfilledQuantity = current.fulfilledQuantity + quantity;
        const status = fulfilledQuantity === current.quantity ? 'fulfilled' as const : 'partially_fulfilled' as const;
        const entry = { id: randomUUID(), requestKey: requestKey!, quantity, at, by: op.actor.personId, ...(station ? { counter: station } : {}), ...(batches ? { batches } : {}) };
        const set = { fulfilledQuantity, status, version: current.version + 1, fulfilments: [...current.fulfilments, entry], history: [...current.history, history(op, at, 'fulfilled', { quantity, fulfilledQuantity })] };
        if (!await tx.update('coupons', current.id, { version: current.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, current.id, { number: current.number, quantity, fulfilledQuantity, remaining: current.quantity - fulfilledQuantity, status, slot: slot.id,
          ...(batches ? { batches: batches.map(b => b.batchCode) } : {}),
          ...(station ? { counter: station } : {}), businessDay: today }));
        return { coupon: { ...current, ...set } as Coupon, replayed: false };
      });
    },
    // Cancellation releases the unfulfilled quantity; for a paid coupon before the window ends, that quantity is refunded (refund due recorded).
    async cancel(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'prasada.coupon.cancel');
      const { coupon, place } = await couponIn(op, body.coupon, P.coupon.cancel);
      const reason = text(body.reason, 5, 250);
      if (!reason) return refuse(op, 'reason_required', 400, place, coupon.id);
      const done = await guarded(op, place, coupon.id, async tx => {
        await activeIn(tx, coupon.institution, 'prasada', ['suspended']);
        const now = tx.now(), at = now.toISOString();
        const current = (await tx.get('coupons', coupon.id))!;
        const last = current.history.at(-1);
        if (current.status === 'cancelled' && last?.action === 'cancelled' && last.by === op.actor.personId) {
          await tx.append(event(op, 'allowed', place, current.id, { number: current.number, replayed: true, status: current.status }));
          return { coupon: current, replayed: true };
        }
        if (current.status === 'awaiting_payment') throw new Refusal('payment_pending', 409, { number: current.number });
        if (current.status !== 'reserved' && current.status !== 'partially_fulfilled') throw new Refusal(current.status === 'fulfilled' ? 'already_fulfilled' : current.status === 'expired' ? 'payment_expired' : 'coupon_cancelled', 409, { number: current.number });
        const slot = (await tx.get('slots', current.slotId))!;
        const released = current.quantity - current.fulfilledQuantity;
        if (!await tx.update('slots', slot.id, { version: slot.version }, { allocated: slot.allocated - released, version: slot.version + 1 })) throw new Retry();
        const refundDueMinor = current.payment && !ended(slot, now) ? released * current.unitAmountMinor : 0;
        const set = { status: 'cancelled' as const, version: current.version + 1, cancelled: { at, by: op.actor.personId, reason: reason!, releasedQuantity: released, refundDueMinor },
          history: [...current.history, history(op, at, 'cancelled', { releasedQuantity: released, refundDueMinor })] };
        if (!await tx.update('coupons', current.id, { version: current.version }, set)) throw new Retry();
        if (refundDueMinor) await postRefundDue(tx, 'prasada', current, refundDueMinor, op.actor.personId, now);
        await tx.append(event(op, 'allowed', place, current.id, { number: current.number, releasedQuantity: released, refundDueMinor, fulfilledQuantity: current.fulfilledQuantity, slot: slot.id,
          reason: redactText(reason!), businessDay: istDay(now) }));
        return { coupon: { ...current, ...set } as Coupon, replayed: false };
      });
      if (!done.replayed && done.coupon.cancelled?.refundDueMinor && done.coupon.payment?.mode === 'online') await hooks.onCancelled?.(done.coupon);
      return done;
    },

    // ---- Public read: one temple's open slots for a date with remaining places (no coupon data). ----
    async publicAvailability(code: string, day: string | null | undefined, temple: { id: string; name: string } | null) {
      if (!temple || (await core.moduleOf(temple.id, 'prasada')).state !== 'active') return null;
      const today = istDay(core.clock());
      const date = validDay(day) && day >= today && day <= addDays(today, policy.prasada.advanceDays) ? day : today;
      const [slots, offerings] = await Promise.all([store.find('slots', { institution: temple.id, date, status: 'open' }, 500), store.find('offerings', { institution: temple.id, status: 'active' }, 500)]);
      return { temple: { name: temple.name, registryCode: code }, date, slots: (await Promise.all(slots.filter(s => offerings.some(o => o.id === s.offeringId)).map(async s => {
        const o = offerings.find(x => x.id === s.offeringId)!;
        return { slot: s.id, offering: o.name, kind: o.kind, unit: o.unit, charge: o.charge, priceMinor: o.charge === 'paid' ? (await core.rateOn(store, o.id, date))?.amountMinor ?? null : 0,
          window: s.start + '–' + s.end, remaining: Math.max(s.capacity - s.allocated, 0), perCouponLimit: Math.min(o.perReservationLimit, policy.prasada.maxPerCoupon) };
      }))).sort((a, b) => a.window.localeCompare(b.window)) };
    },
  };
}
export type Prasada = ReturnType<typeof makePrasada>;

// Lineage for an auditor: every event (allowed and refused) of one booking or coupon by its number, plus the rate revision it was priced
// from (proposal and approval), from the evidence chain alone.
export function traceHospitality(events: { action: string; record?: string; seq: number; detail?: Record<string, unknown> }[], ref: string) {
  const wanted = ref.trim();
  if (!wanted) return null;
  const roots = events.filter(e => e.detail?.number === wanted && /^(accommodation|prasada)\./.test(e.action));
  if (!roots.length) return null;
  const ids = new Set(roots.map(e => e.record).filter((x): x is string => !!x));
  for (const e of roots) {
    const rates = [...(Array.isArray(e.detail?.rateIds) ? e.detail!.rateIds as string[] : []), ...(typeof e.detail?.rateId === 'string' ? [e.detail.rateId] : [])];
    for (const r of rates) ids.add(r);
  }
  const trail = events.filter(e => e.record && ids.has(e.record)).sort((a, b) => a.seq - b.seq);
  return { ref: wanted, kind: roots[0].action.startsWith('accommodation.') ? 'booking' as const : 'coupon' as const, events: trail };
}
