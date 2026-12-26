// Online payments for paid bookings and prasada coupons (workstream 3). Same provider pattern as e-ticketing (src/bookings.ts): an order is
// opened for the frozen amount, the provider posts an HMAC-signed callback over the raw body (x-myprayer-signature), and only a verified
// capture for a pending, unexpired order with the exact amount confirms the booking or coupon. Everything else is recorded, never applied.
//
// Inventory: the rooms or places are held from initiation (booking 'awaiting_payment', coupon 'awaiting_payment') and released exactly once
// when the order fails or expires (sweep). A capture arriving after the release is recorded as a late capture (refundable, never income) and
// refunded through the refund provider. Cancellation of an online-paid booking or coupon refunds through the provider (idempotent key per
// order); a declined or lost refund leaves the order 'refund_failed' with an accounts exception and can be retried by finance.
//
// Only the local test provider exists here (development simulator + local refund provider). A live provider needs an approved configuration
// and credentials (HX-7); until then online payment is off outside development. No real charge is ever initiated.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import { adjustNights, holdNights, issueStayReceipt } from './accommodation.ts';
import { redactText } from './evidence.ts';
import type { EvidenceInput } from './evidence.ts';
import { Refusal, Retry, hospitalityCore, text, uuidPattern } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import { postLateCapture, postPayment, postRefundPaid } from './hospitality-accounts.ts';
import type { Coupon, HospitalityStore, HospitalityTx, PaymentOrder, RoomBooking } from './hospitality-store.ts';
import type { RefundProvider } from './refund-provider.ts';
import type { Workforce } from './assets.ts';
import { policyVersion } from './roles.ts';
import { istDay } from './settlement.ts';
import { refundsEndWithEo, independentCheckers } from './workflow-verification.ts';
import { counterChecks } from './verification-rules.ts';

const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest();
export const signHospitalityCallback = (secret: string, raw: string) => hmac(secret, raw).toString('hex');
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const eventIdPattern = /^[A-Za-z0-9_-]{8,80}$/;
export type PaymentsOptions = HospitalityOptions & { paymentSecret: string; refunds: RefundProvider; online: boolean; simulator?: boolean; workforce?: Workforce };

// Open an online order inside the booking or coupon transaction (called by accommodation.book and prasada.issue).
export async function openOrder(tx: HospitalityTx, target: { kind: 'booking' | 'coupon'; id: string; number: string; institution: string; jurisdiction?: string; amountMinor: number; synthetic?: boolean },
  by: string, minutes: number): Promise<PaymentOrder> {
  const now = tx.now(), at = now.toISOString();
  const order: PaymentOrder = { id: randomUUID(), institution: target.institution, ...(target.jurisdiction ? { jurisdiction: target.jurisdiction } : {}), target: target.kind, targetId: target.id,
    number: target.number, module: target.kind === 'booking' ? 'accommodation' : 'prasada', amountMinor: target.amountMinor, currency: 'INR', status: 'pending', createdBy: by, createdAt: at,
    expiresAt: new Date(now.getTime() + minutes * 60_000).toISOString(), updatedAt: at, version: 1, history: [{ at, by, action: 'opened' }], ...(target.synthetic ? { synthetic: true } : {}) };
  if (await tx.insert('payments', order) === 'duplicate') throw new Refusal('payment_already_open', 409);
  return order;
}
// The other lines of a multi-item order (they share one payment, held by the lead line).
async function basketSiblings(tx: HospitalityTx, lead: Coupon) {
  return (await tx.find('coupons', { institution: lead.institution })).filter(x => x.basket?.orderId === lead.basket?.orderId && x.id !== lead.id);
}
// Release what an unpaid booking or coupon holds (failed or expired order). Exactly once: conditional on 'awaiting_payment'.
async function releaseTarget(tx: HospitalityTx, order: PaymentOrder, reason: string, at: string) {
  if (order.target === 'booking') {
    const b = await tx.get('bookings', order.targetId);
    if (!b || b.status !== 'awaiting_payment') return null;
    const today = istDay(tx.now());
    const released = b.nights.filter(d => d >= today);
    if (released.length) await adjustNights(tx, (await tx.get('roomTypes', b.roomTypeId))!, holdNights(b, released), 'booked', -b.rooms);
    const set: Partial<RoomBooking> = { status: 'expired', expired: { at, released, reason }, version: b.version + 1,
      history: [...b.history, { at, by: 'payment:provider', action: 'expired', detail: { reason } }] };
    if (!await tx.update('bookings', b.id, { version: b.version, status: 'awaiting_payment' }, set)) throw new Retry();
    return { released: released.length };
  }
  const c = await tx.get('coupons', order.targetId);
  if (!c || c.status !== 'awaiting_payment') return null;
  // A basket (several items, one payment): the other lines of the same order are released together with the lead line.
  let extra = 0;
  if (c.basket) for (const sib of await basketSiblings(tx, c)) {
    if (sib.status !== 'awaiting_payment') continue;
    const sl = (await tx.get('slots', sib.slotId))!;
    if (!await tx.update('slots', sl.id, { version: sl.version }, { allocated: sl.allocated - sib.quantity, version: sl.version + 1 })) throw new Retry();
    if (!await tx.update('coupons', sib.id, { version: sib.version, status: 'awaiting_payment' }, { status: 'expired', expired: { at, releasedQuantity: sib.quantity, reason }, version: sib.version + 1,
      history: [...sib.history, { at, by: 'payment:provider', action: 'expired', detail: { reason } }] })) throw new Retry();
    extra += sib.quantity;
  }
  const slot = (await tx.get('slots', c.slotId))!;
  if (!await tx.update('slots', slot.id, { version: slot.version }, { allocated: slot.allocated - c.quantity, version: slot.version + 1 })) throw new Retry();
  const set: Partial<Coupon> = { status: 'expired', expired: { at, releasedQuantity: c.quantity, reason }, version: c.version + 1,
    history: [...c.history, { at, by: 'payment:provider', action: 'expired', detail: { reason } }] };
  if (!await tx.update('coupons', c.id, { version: c.version, status: 'awaiting_payment' }, set)) throw new Retry();
  return { released: c.quantity + extra };
}

export function makeHospitalityPayments(store: HospitalityStore, access: FundAccess, options: PaymentsOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, guarded, placeOf } = core;
  const P = core.policy.permissions;
  const providerEvent = (action: string, outcome: EvidenceInput['outcome'], order: PaymentOrder | null, detail: EvidenceInput['detail'], reason?: string): EvidenceInput => ({
    actor: 'payment:provider', actorType: 'service', action, outcome, at: core.clock(), policyVersion, institution: order?.institution, jurisdiction: order?.jurisdiction,
    record: order?.id, correlation: randomUUID(), detail, ...(reason ? { reason } : {}) });
  const sourceOf = async (order: PaymentOrder) => order.target === 'booking' ? await store.get('bookings', order.targetId) : await store.get('coupons', order.targetId);

  // Every refund waits for two approvals (Shashi, 2026-12-14): finance check, then the Executive Officer.
  // Applies at every temple with an Executive Officer (refundsEndWithEo), whichever template it uses. With nobody but the requester or the EO able to
  // check, the first level passes straight to the EO (same-person rule), recorded on the approval.
  const twoLevel = async (institution: string) => !!options.workforce &&
    refundsEndWithEo(await options.workforce(institution) as never, institution);
  const refundRule = counterChecks.find(c => c.kind === 'refunds')!;
  const passUp = async (order: PaymentOrder, by: string, at: string) => !options.workforce ||
    (await independentCheckers(refundRule, order.institution, order.jurisdiction, by, options.workforce, new Date(at))).length
    ? {} : { check: { by: 'escalation:no_independent_checker', at } };
  async function holdForApproval(order: PaymentOrder, kind: 'cancellation' | 'late_capture', amountMinor: number, by: string) {
    return store.transact(async tx => {
      const fresh = (await tx.get('payments', order.id))!;
      if (fresh.approval && !fresh.approval.decided) return fresh;
      const at = tx.now().toISOString();
      const approval = { kind, amountMinor, requestedBy: by, requestedAt: at, returnTo: kind === 'late_capture' ? 'captured_late' as const : 'captured' as const, ...await passUp(fresh, by, at) };
      const set = { approval, status: 'refund_pending' as const, version: fresh.version + 1, updatedAt: at, history: [...fresh.history, { at, by, action: 'refund_awaiting_approval' }] };
      if (!await tx.update('payments', fresh.id, { version: fresh.version }, set)) throw new Retry();
      await tx.append(providerEvent('hospitality.payment.refund.hold', 'allowed', fresh, { number: fresh.number, amountMinor, kind, levels: 2 }));
      return { ...fresh, ...set } as PaymentOrder;
    });
  }
  // Refund through the provider (idempotent by key), then record the result. Never twice: the key is per order.
  async function refundOrder(order: PaymentOrder, amountMinor: number, by: string, kind: 'cancellation' | 'late_capture') {
    const key = (kind === 'late_capture' ? 'late|' : 'refund|') + order.id;
    let result: Awaited<ReturnType<RefundProvider['refund']>> | { status: 'error'; error: string };
    try { result = await options.refunds.refund({ key, orderId: order.id, institution: order.institution, amountMinor, currency: 'INR' }); }
    catch (error) { result = { status: 'error', error: String((error as Error).message ?? error).slice(0, 80) }; }
    return store.transact(async tx => {
      const fresh = (await tx.get('payments', order.id))!;
      if (fresh.refund?.status === 'refunded') return fresh;
      const at = tx.now();
      const ok = result.status === 'refunded';
      const refund = { key, amountMinor, status: ok ? 'refunded' as const : 'failed' as const, ...(ok ? { providerRef: (result as { providerRef: string }).providerRef } : { error: 'error' in result ? result.error : 'declined' }),
        requestedBy: by, at: at.toISOString() };
      const set = { refund, status: ok ? 'refunded' as const : 'refund_failed' as const, version: fresh.version + 1, updatedAt: refund.at,
        history: [...fresh.history, { at: refund.at, by, action: ok ? 'refunded' : 'refund_failed' }] };
      if (!await tx.update('payments', fresh.id, { version: fresh.version }, set)) throw new Retry();
      const src = { id: fresh.targetId, number: fresh.number, institution: fresh.institution, jurisdiction: fresh.jurisdiction, synthetic: fresh.synthetic };
      if (ok) await postRefundPaid(tx, fresh.module, src, amountMinor, 'provider', by, at);
      if (ok && fresh.target === 'booking') {
        const b = await tx.get('bookings', fresh.targetId);
        if (b && !(b.receipts ?? []).some(r => r.kind === 'refund')) {
          const receipt = await issueStayReceipt(tx, b, { kind: 'refund', amountMinor, mode: 'online', by, at: refund.at, reference: (result as { providerRef: string }).providerRef });
          if (!await tx.update('bookings', b.id, { version: b.version }, { receipts: [...(b.receipts ?? []), receipt], version: b.version + 1 })) throw new Retry();
        }
      }
      else await tx.insert('exceptions', { id: randomUUID(), institution: fresh.institution, jurisdiction: fresh.jurisdiction, kind: kind === 'late_capture' ? 'late_capture' : 'refund_failed',
        sourceId: fresh.id, amountMinor, status: 'open', pending: true, raisedAt: refund.at, raisedBy: by, detail: 'Provider refund did not complete', ...(fresh.synthetic ? { synthetic: true } : {}) });
      await tx.append(providerEvent('hospitality.payment.refund', ok ? 'allowed' : 'denied', fresh, { number: fresh.number, amountMinor, kind, ...(ok ? {} : { error: 'error' in refund ? refund.error : '' }) },
        ok ? undefined : 'refund_not_completed'));
      return { ...fresh, ...set } as PaymentOrder;
    });
  }

  // Apply one verified provider event in one transaction.
  async function apply(raw: string, e: { eventId: string; orderId: string; amountMinor: number; status: 'captured' | 'failed'; providerRef?: string }) {
    return store.transact(async tx => {
      const digest = sha(raw);
      const earlier = await tx.get('paymentEvents', e.eventId);
      if (earlier) return { replay: true as const, earlier, sameDigest: earlier.digest === digest };
      const now = tx.now(), at = now.toISOString();
      const order = uuidPattern.test(e.orderId) ? await tx.get('payments', e.orderId) : null;
      const record = { eventId: e.eventId, digest, orderId: order?.id, institution: order?.institution, status: e.status, amountMinor: e.amountMinor, receivedAt: at } as const;
      const finish = async (outcome: 'applied' | 'failed_recorded' | 'late_capture' | 'duplicate' | 'rejected', reason?: string, detail: Record<string, string | number | boolean> = {}) => {
        await tx.insert('paymentEvents', { ...record, outcome, ...(reason ? { reason } : {}) });
        await tx.append(providerEvent('hospitality.payment.callback', outcome === 'rejected' ? 'denied' : 'allowed', order,
          { eventIdDigest: sha(e.eventId).slice(0, 16), callbackStatus: e.status, amountMinor: e.amountMinor, outcome, ...(order ? { number: order.number } : {}), ...detail }, reason));
        return { replay: false as const, outcome, reason, order };
      };
      if (!order) return finish('rejected', 'order_not_found');
      if (e.amountMinor !== order.amountMinor) return finish('rejected', 'amount_mismatch', { orderAmountMinor: order.amountMinor });
      const src = { id: order.targetId, number: order.number, institution: order.institution, jurisdiction: order.jurisdiction, synthetic: order.synthetic };
      if (order.status === 'pending' && now.getTime() >= Date.parse(order.expiresAt)) {
        // Expired but not yet swept: release first, then treat the event as for an expired order.
        await releaseTarget(tx, order, 'payment_expired', at);
        if (!await tx.update('payments', order.id, { version: order.version }, { status: 'expired', version: order.version + 1, updatedAt: at, history: [...order.history, { at, by: 'payment:provider', action: 'expired' }] })) throw new Retry();
        order.status = 'expired'; order.version++;
      }
      if (e.status === 'failed') {
        if (order.status !== 'pending') return finish('duplicate', 'order_not_pending', { orderStatus: order.status });
        const released = await releaseTarget(tx, order, 'payment_failed', at);
        if (!await tx.update('payments', order.id, { version: order.version }, { status: 'failed', reason: 'payment_failed', version: order.version + 1, updatedAt: at,
          history: [...order.history, { at, by: 'payment:provider', action: 'failed' }] })) throw new Retry();
        return finish('failed_recorded', undefined, { released: released?.released ?? 0 });
      }
      if (order.status === 'pending') {
        const capture = { capturedAt: at, ...(e.providerRef ? { providerRef: e.providerRef } : {}) };
        if (order.target === 'booking') {
          const b = (await tx.get('bookings', order.targetId))!;
          const receipt = await issueStayReceipt(tx, b, { kind: 'payment', amountMinor: order.amountMinor, mode: 'online', by: 'payment:provider', at, ...(e.providerRef ? { reference: e.providerRef } : {}) });
          const set: Partial<RoomBooking> = { status: 'confirmed', payment: { mode: 'online', source: 'provider', orderId: order.id, amountMinor: order.amountMinor, ...capture }, receipts: [...(b.receipts ?? []), receipt], version: b.version + 1,
            history: [...b.history, { at, by: 'payment:provider', action: 'paid_online' }] };
          if (!await tx.update('bookings', b.id, { version: b.version, status: 'awaiting_payment' }, set, ['paymentExpiresAt'])) throw new Retry();
        } else {
          const c = (await tx.get('coupons', order.targetId))!;
          const set: Partial<Coupon> = { status: 'reserved', payment: { mode: 'online', source: 'provider', orderId: order.id, amountMinor: order.amountMinor, ...capture }, version: c.version + 1,
            history: [...c.history, { at, by: 'payment:provider', action: 'paid_online' }] };
          if (c.basket) set.payment = { mode: 'online', source: 'provider', orderId: order.id, amountMinor: c.amountMinor, ...capture };
          if (!await tx.update('coupons', c.id, { version: c.version, status: 'awaiting_payment' }, set, ['paymentExpiresAt'])) throw new Retry();
          if (c.basket) for (const sib of await basketSiblings(tx, c)) {
            if (sib.status !== 'awaiting_payment') continue;
            if (!await tx.update('coupons', sib.id, { version: sib.version, status: 'awaiting_payment' }, { status: 'reserved', payment: { mode: 'online', source: 'provider', orderId: order.id, amountMinor: sib.amountMinor, ...capture }, version: sib.version + 1,
              history: [...sib.history, { at, by: 'payment:provider', action: 'paid_online' }] }, ['paymentExpiresAt'])) throw new Retry();
          }
        }
        if (!await tx.update('payments', order.id, { version: order.version }, { status: 'captured', ...capture, version: order.version + 1, updatedAt: at,
          history: [...order.history, { at, by: 'payment:provider', action: 'captured' }] })) throw new Retry();
        await postPayment(tx, order.module, src, order.amountMinor, 'online', 'payment:provider', now);
        return finish('applied');
      }
      if (order.status === 'expired' || order.status === 'failed') {
        if (!await tx.update('payments', order.id, { version: order.version }, { status: 'captured_late', capturedAt: at, ...(e.providerRef ? { providerRef: e.providerRef } : {}),
          version: order.version + 1, updatedAt: at, history: [...order.history, { at, by: 'payment:provider', action: 'captured_late' }] })) throw new Retry();
        await postLateCapture(tx, order.module, src, order.amountMinor, now);
        return finish('late_capture', 'order_' + order.status);
      }
      return finish('duplicate', 'order_already_' + order.status);
    });
  }

  return {
    onlineEnabled: options.online,
    simulatorEnabled: !!options.simulator,
    async callback(raw: string, signature: string | undefined) {
      const expected = hmac(options.paymentSecret, raw);
      const given = typeof signature === 'string' && /^[0-9a-f]{64}$/.test(signature) ? Buffer.from(signature, 'hex') : Buffer.alloc(0);
      if (given.length !== expected.length || !timingSafeEqual(expected, given)) {
        await store.record(providerEvent('hospitality.payment.callback', 'denied', null, { bodyDigest: sha(raw).slice(0, 16) }, 'signature_invalid'));
        return { status: 401, body: { error: 'signature_invalid' } };
      }
      let p: Record<string, unknown> = {};
      try { const v = JSON.parse(raw); if (v && typeof v === 'object' && !Array.isArray(v)) p = v; } catch { /* rejected below */ }
      if (typeof p.eventId !== 'string' || !eventIdPattern.test(p.eventId) || typeof p.orderId !== 'string' || typeof p.amountMinor !== 'number' || !Number.isInteger(p.amountMinor)
        || p.amountMinor < 0 || (p.status !== 'captured' && p.status !== 'failed') || p.currency !== 'INR') {
        await store.record(providerEvent('hospitality.payment.callback', 'denied', null, { bodyDigest: sha(raw).slice(0, 16) }, 'invalid_callback'));
        return { status: 400, body: { error: 'invalid_callback' } };
      }
      const providerRef = typeof p.providerRef === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(p.providerRef) ? p.providerRef : undefined;
      return this.applyVerified(raw, { eventId: p.eventId, orderId: p.orderId, amountMinor: p.amountMinor, status: p.status, providerRef });
    },
    // A provider event whose authenticity the caller has already established (the HMAC callback above, or a UPI gateway webhook verified with
    // the temple's own merchant secret in src/upi-payments.ts). Same rules: replay by event id, amount and expiry checks, late capture refunded.
    async applyVerified(raw: string, e: { eventId: string; orderId: string; amountMinor: number; status: 'captured' | 'failed'; providerRef?: string }) {
      const p = e;
      const result = await apply(raw, e);
      if (result.replay) {
        if (!result.sameDigest) {
          await store.record(providerEvent('hospitality.payment.callback', 'denied', null, { eventIdDigest: sha(p.eventId).slice(0, 16) }, 'event_id_reused'));
          return { status: 409, body: { error: 'event_id_reused' } };
        }
        // The replay is evidenced under the order's temple (per-temple reconciliation of the mart counts it there).
        const order = result.earlier.orderId ? await store.get('payments', result.earlier.orderId) : null;
        await store.record(providerEvent('hospitality.payment.callback', 'allowed', order, { eventIdDigest: sha(p.eventId).slice(0, 16), replay: true, outcome: result.earlier.outcome }));
        return { status: 200, body: { outcome: result.earlier.outcome, replayed: true } };
      }
      // A late capture is refunded at once (the booking or coupon was already released).
      if (result.outcome === 'late_capture' && result.order && await twoLevel(result.order.institution)) await holdForApproval((await store.get('payments', result.order.id))!, 'late_capture', result.order.amountMinor, 'payment:provider');
      else if (result.outcome === 'late_capture' && result.order) await refundOrder((await store.get('payments', result.order.id))!, result.order.amountMinor, 'payment:provider', 'late_capture');
      return { status: 200, body: { outcome: result.outcome, ...(result.reason ? { reason: result.reason } : {}), replayed: false } };
    },
    // Expire pending orders whose time is up, releasing their rooms or places (sweep; also safe to run concurrently).
    async expireDue() {
      const now = core.clock().toISOString();
      const due = (await store.find('payments', { status: 'pending' }, 5000)).filter(o => o.expiresAt <= now);
      let expired = 0;
      for (const order of due) {
        const done = await store.transact(async tx => {
          const fresh = await tx.get('payments', order.id);
          if (!fresh || fresh.status !== 'pending' || fresh.expiresAt > tx.now().toISOString()) return false;
          const at = tx.now().toISOString();
          const released = await releaseTarget(tx, fresh, 'payment_expired', at);
          if (!await tx.update('payments', fresh.id, { version: fresh.version }, { status: 'expired', version: fresh.version + 1, updatedAt: at, history: [...fresh.history, { at, by: 'system:payment-sweep', action: 'expired' }] })) throw new Retry();
          await tx.append({ ...providerEvent('hospitality.payment.expire', 'allowed', fresh, { number: fresh.number, released: released?.released ?? 0 }), actor: 'system:payment-sweep' });
          return true;
        }).catch(error => { if (error instanceof Retry) return false; throw error; });
        if (done) expired++;
      }
      return { expired };
    },
    // Called after an online-paid booking or coupon is cancelled with a refund due.
    async refundCancelled(target: RoomBooking | Coupon) {
      if (target.payment?.mode !== 'online' || !target.cancelled?.refundDueMinor) return null;
      const order = await store.get('payments', target.payment.orderId);
      if (!order || order.refund?.status === 'refunded') return order;
      if (await twoLevel(order.institution)) {
        if (order.status !== 'captured') return order;
        return holdForApproval(order, 'cancellation', target.cancelled.refundDueMinor, target.cancelled.by);
      }
      await store.transact(async tx => {
        const fresh = (await tx.get('payments', order.id))!;
        if (fresh.status !== 'captured') return;
        if (!await tx.update('payments', fresh.id, { version: fresh.version }, { status: 'refund_pending', version: fresh.version + 1, updatedAt: tx.now().toISOString() })) throw new Retry();
      });
      return refundOrder((await store.get('payments', order.id))!, target.cancelled.refundDueMinor, target.cancelled.by, 'cancellation');
    },
    // Level 1: a finance check by someone other than the person whose action caused the refund.
    async checkRefund(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.payment.refund.check');
      const order = typeof body.order === 'string' && uuidPattern.test(body.order) ? await store.get('payments', body.order) : null;
      const place = order ? placeOf(order) : null;
      await require(op, ['verify.refunds'], place, typeof body.order === 'string' ? body.order.slice(0, 64) : undefined);
      const a = order!.approval;
      if (!a || a.decided || a.check) return refuse(op, 'refund_not_awaiting_check', 409, place!, order!.id);
      if (a.requestedBy === op.actor.personId) return refuse(op, 'independent_checker_required', 403, place!, order!.id);
      return store.transact(async tx => {
        const fresh = (await tx.get('payments', order!.id))!;
        const at = tx.now().toISOString();
        if (!fresh.approval || fresh.approval.check || fresh.approval.decided) throw new Refusal('refund_not_awaiting_check', 409);
        const set = { approval: { ...fresh.approval, check: { by: op.actor.personId, at } }, version: fresh.version + 1, updatedAt: at,
          history: [...fresh.history, { at, by: op.actor.personId, action: 'refund_checked' }] };
        if (!await tx.update('payments', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, amountMinor: fresh.approval.amountMinor, level: 1 }));
        return { ...fresh, ...set } as PaymentOrder;
      });
    },
    // Level 2: the Executive Officer's final decision (refund.approve, at every temple), never the requester or the checker.
    async decideRefund(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.payment.refund.decide');
      const order = typeof body.order === 'string' && uuidPattern.test(body.order) ? await store.get('payments', body.order) : null;
      const place = order ? placeOf(order) : null;
      const a = order?.approval;
      await require(op, ['refund.approve'], place, typeof body.order === 'string' ? body.order.slice(0, 64) : undefined,
        a ? { initiatorPersonId: a.requestedBy, amountMinor: a.amountMinor } : undefined);
      if (!a || a.decided) return refuse(op, 'refund_not_pending', 409, place!, order!.id);
      if (!a.check) return refuse(op, 'workflow_verification_required', 409, place!, order!.id);
      if (a.requestedBy === op.actor.personId || a.check.by === op.actor.personId) return refuse(op, 'independent_approver_required', 403, place!, order!.id);
      const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision as 'approve' | 'reject' : null;
      if (!decision) return refuse(op, 'invalid_decision', 400, place!, order!.id);
      const reason = text(body.reason, decision === 'reject' ? 5 : 0, 250) ?? (decision === 'approve' ? '' : null);
      if (reason === null) return refuse(op, 'reason_required', 400, place!, order!.id);
      const decided = await store.transact(async tx => {
        const fresh = (await tx.get('payments', order!.id))!;
        const at = tx.now().toISOString();
        if (!fresh.approval?.check || fresh.approval.decided) throw new Refusal('refund_not_pending', 409);
        const set = { approval: { ...fresh.approval, decided: { by: op.actor.personId, at, decision, reason } }, version: fresh.version + 1, updatedAt: at,
          ...(decision === 'reject' ? { status: fresh.approval.returnTo } : {}),
          history: [...fresh.history, { at, by: op.actor.personId, action: decision === 'approve' ? 'refund_approved' : 'refund_rejected' }] };
        if (!await tx.update('payments', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place!, fresh.id, { number: fresh.number, amountMinor: fresh.approval.amountMinor, level: 2, decision }));
        return { ...fresh, ...set } as PaymentOrder;
      });
      return decision === 'approve' ? refundOrder(decided, a.amountMinor, op.actor.personId, a.kind) : decided;
    },
    // Finance retries a refund that the provider declined or lost (same idempotency key: never paid twice).
    async retryRefund(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'hospitality.payment.refund.retry');
      const order = typeof body.order === 'string' && uuidPattern.test(body.order) ? await store.get('payments', body.order) : null;
      const place = order ? placeOf(order) : null;
      await require(op, [P.accounts.record], place, typeof body.order === 'string' ? body.order.slice(0, 64) : undefined);
      if (order!.status !== 'refund_failed' || !order!.refund) return refuse(op, 'refund_not_retryable', 409, place!, order!.id);
      await store.record(event(op, 'allowed', place!, order!.id, { number: order!.number, amountMinor: order!.refund.amountMinor }));
      const done = await refundOrder(order!, order!.refund.amountMinor, op.actor.personId, order!.refund.key.startsWith('late|') ? 'late_capture' : 'cancellation');
      if (done.status === 'refunded') {
        const open = await store.find('exceptions', { sourceId: order!.id, status: 'open' }, 5);
        for (const ex of open) await store.transact(async tx => { await tx.update('exceptions', ex.id, { status: 'open' }, { status: 'resolved', resolvedBy: op.actor.personId,
          resolvedAt: tx.now().toISOString(), resolution: 'Refund completed on retry' }, ['pending']); });
      }
      return done;
    },
    async order(session: string, id: string) {
      const op = await operation(session, 'hospitality.payment.read');
      const order = uuidPattern.test(id) ? await store.get('payments', id) : null;
      const place = order ? placeOf(order) : null;
      await require(op, [P.booking.write, ...P.coupon.issue, P.accounts.record], place, id.slice(0, 64), core.readAs(op));
      return order!;
    },
    // Development only: the local test provider's checkout, which signs a callback for an order of the caller's own temple and delivers it.
    async simulate(session: string, body: Record<string, unknown>) {
      if (!options.simulator) throw new AccessError(404, 'not_found');
      const op: Operation = await operation(session, 'hospitality.payment.simulate');
      const order = typeof body.order === 'string' && uuidPattern.test(body.order) ? await store.get('payments', body.order) : null;
      const place: Place | null = order ? placeOf(order) : null;
      await require(op, order?.target === 'coupon' ? P.coupon.issue : [P.booking.write], place, typeof body.order === 'string' ? body.order.slice(0, 64) : undefined);
      const payload = JSON.stringify({ eventId: typeof body.eventId === 'string' && eventIdPattern.test(body.eventId) ? body.eventId : 'hsim_' + randomUUID().replaceAll('-', ''),
        orderId: order!.id, amountMinor: typeof body.amountMinor === 'number' ? body.amountMinor : order!.amountMinor, currency: 'INR',
        status: body.outcome === 'failed' ? 'failed' : 'captured', providerRef: 'synpay_' + randomUUID().replaceAll('-', '').slice(0, 16), occurredAt: op.at.toISOString() });
      await store.record(event(op, 'allowed', place!, order!.id, { number: order!.number, outcome: body.outcome === 'failed' ? 'failed' : 'captured', simulator: true, target: redactText(order!.target) }));
      return this.callback(payload, signHospitalityCallback(options.paymentSecret, payload));
    },
    // Development only (pre-GCP batch 6, M06-01): the public page's simulated checkout for an order the devotee holds (the caller has already
    // matched the booking id and mobile number); signs and delivers a synthetic callback exactly like simulate().
    async simulateOrder(orderId: string, outcome: 'captured' | 'failed') {
      if (!options.simulator) throw new AccessError(404, 'not_found');
      const order = await store.get('payments', orderId);
      if (!order) throw new AccessError(404, 'not_found');
      const payload = JSON.stringify({ eventId: 'hsim_' + randomUUID().replaceAll('-', ''), orderId: order.id, amountMinor: order.amountMinor, currency: 'INR', status: outcome,
        providerRef: 'synpay_' + randomUUID().replaceAll('-', '').slice(0, 16), occurredAt: (options.clock ?? (() => new Date()))().toISOString() });
      return this.callback(payload, signHospitalityCallback(options.paymentSecret, payload));
    },
    sourceOf,
  };
}
export type HospitalityPayments = ReturnType<typeof makeHospitalityPayments>;
