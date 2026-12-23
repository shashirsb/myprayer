// Booking confirmation, synthetic payment callbacks and ticket/receipt issuance (one document serves as ticket and receipt).
// Payment is a local simulator only: no real provider, gate redemption, printing or refunds here (docs/modules/bookings.md).
//
// Flow: counter staff open a payment order for an active hold (amount = the hold's frozen total). The payment provider (here the
// local simulator) posts an authenticated callback. A captured callback for a pending order converts the hold in one transaction:
// module and definition fences, hold active and unexpired at a fresh clock, places moved from held to booked exactly once, booking,
// tenant-scoped receipt number, signed QR, order marked paid, payment event and evidence. Anything else is recorded, never applied.
import { sellsAt, type DeviceStore } from './devices.ts';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { EvidenceInput } from './evidence.ts';
import type { RegistryStore } from './registry.ts';
import { tenantEvent } from './registry.ts';
import { grantedPermissions, policyVersion, roleDecision } from './roles.ts';
import type { Hold, PriceSnapshot, SlotStore } from './slots.ts';
import { localDay } from './ticketing.ts';
import { istDay, shiftOf } from './settlement.ts';
import type { LedgerEntry } from './settlement.ts';

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'captured_unfulfilled' | 'refunding' | 'refunded';
export type Order = {
  id: string; institution: string; jurisdiction?: string; holdId: string; slotId: string; itemId: string;
  amountMinor: number; currency: 'INR'; status: OrderStatus; createdBy: string; createdAt: string; expiresAt: string; updatedAt: string;
  bookingId?: string; receiptId?: string; reason?: string;
  // Attribution for settlement: the counter, shift and service of the cashier who opened the order.
  counter?: string; shift?: string; service?: string; refundId?: string;
  // SH-03 / M11-01: the devotee asked for SMS updates on this seva (consent recorded at the counter; the number lives only in the consent record).
  notice?: { consentKey: string; phoneMasked: string };
  // M04-02: tender taken at the counter; cash goes into the cashier's open till (src/counter-tills.ts).
  tender?: 'cash' | 'upi' | 'card'; till?: string;
  // M03-01 (pre-GCP batch 6): an online or assisted booking's order (src/public-tickets.ts); absent = a counter order.
  channel?: 'online' | 'assisted';
};
export type CallbackOutcome = 'booked' | 'failed_recorded' | 'duplicate_capture' | 'late_unfulfilled' | 'rejected' | 'ignored';
export type PaymentEvent = {
  eventId: string; digest: string; orderId?: string; institution?: string; status?: 'captured' | 'failed'; amountMinor?: number;
  outcome: CallbackOutcome; reason?: string; receivedAt: string; bookingId?: string; receiptNumber?: string;
};
export type Booking = {
  id: string; institution: string; jurisdiction?: string; orderId: string; holdId: string; slotId: string; itemId: string; quantity: number;
  unit: PriceSnapshot; totalMinor: number; slot: Hold['slot']; offering: Hold['offering']; status: 'confirmed'; confirmedAt: string;
  // Sankalpa details given at booking (src/sankalpa.ts); never changed afterwards.
  sankalpa?: Hold['sankalpa'];
};
// Decimal strings keep BSON int64 serials exact in JSON receipts.
export type TicketRange = { offeringId: string; code: string; first: string };
export function admissionTicketNumber(receipt: Pick<Receipt, 'ticketRange' | 'registryCode' | 'number'>, position: number) {
  const range = receipt.ticketRange;
  if (!range) return receipt.number + '-' + position;
  const serial = BigInt(range.first) + BigInt(position - 1);
  return `${receipt.registryCode}/${range.code}/${serial.toString().padStart(11, '0')}`;
}
export type Receipt = {
  ticketRange?: TicketRange;
  id: string; institution: string; jurisdiction?: string; bookingId: string; orderId: string; registryCode: string; templeName: string;
  series: string; seq: number; number: string; qr: string; issuedAt: string;
  quantity: number; unitAmountMinor: number; totalMinor: number; offeringName: string; kind: string; slot: Hold['slot'];
  status?: 'refunded'; refundedAt?: string;
  // From the hold's offering snapshot: one image must be attached before tickets are issued (src/receipt-images.ts).
  imageRequired?: boolean;
  // The attached receipt image (metadata only; the cleaned bytes are stored separately and served only to authorized staff of the temple).
  image?: ReceiptImage;
  // M03-01 (pre-GCP batch 6): free entitlement places inside `quantity` (from the hold), printed on the ticket and checked at the gate per DS-2.
  free?: { category: string; count: number }[];
  // M03-01: issued from an online booking (src/public-tickets.ts) rather than at a counter.
  channel?: 'online' | 'assisted';
  // Sankalpa details given at booking, copied from the hold; printed on the seva ticket and listed for the priest.
  sankalpa?: Hold['sankalpa'];
};
// `key`: the durable, opaque object key in private object storage (src/object-store.ts). No image bytes are ever stored in MongoDB.
export type ReceiptImage = { key: string; version: number; contentType: 'image/jpeg'; size: number; width: number; height: number; sha256: string;
  attachedBy: string; attachedAt: string };

// One unit of work. Conditional writes return false when their condition does not hold; any thrown error rolls everything back.
export interface BookingTx {
  now(): Date;   // a fresh clock read inside the transaction (re-read on every retry)
  paymentEvent(eventId: string): Promise<PaymentEvent | null>;
  order(id: string): Promise<Order | null>;
  hold(id: string): Promise<Hold | null>;
  fenceActive(institution: string, kind: string): Promise<boolean>;
  fenceDefinition(id: string): Promise<boolean>;
  convertHold(holdId: string, now: string): Promise<boolean>;   // active and expiresAt > now -> converted
  moveCapacity(slotId: string, quantity: number): Promise<boolean>;   // held >= quantity -> held -= q, booked += q
  setOrder(id: string, from: OrderStatus[], patch: Partial<Order>): Promise<boolean>;
  nextNumber(institution: string, series: string): Promise<number>;
  reserveTickets(institution: string, offeringId: string, initialCode: string, quantity: number): Promise<TicketRange>;
  insertBooking(booking: Booking): Promise<void>;
  insertReceipt(receipt: Receipt): Promise<void>;
  insertPaymentEvent(event: PaymentEvent): Promise<void>;
  insertLedger(entry: LedgerEntry): Promise<void>;
  append(event: EvidenceInput): Promise<void>;
}
export interface BookingStore {
  transact<T>(run: (tx: BookingTx) => Promise<T>): Promise<T>;
  createOrder(order: Order, event: EvidenceInput): Promise<'saved' | 'exists'>;
  order(id: string): Promise<Order | null>;
  orderForHold(holdId: string): Promise<Order | null>;
  // Orders of one slot (calendar cancellations find the paid bookings of a cancelled ritual's slot; module 11).
  recentPaid?(institution:string, counter:string, person:string, since:string): Promise<Order[]>;
  ordersForSlot?(slotId: string): Promise<Order[]>;
  // CR-2: the number of people on each order's booking (orders without a booking are left out), for the cashier's sales summary.
  quantities?(orderIds: string[]): Promise<Record<string, number>>;
  booking(id: string): Promise<Booking | null>;
  receipt(id: string): Promise<Receipt | null>;
  receiptForBooking(bookingId: string): Promise<Receipt | null>;
  receipts(institution: string): Promise<Receipt[]>;
  // Reports & Analytics (src/reports.ts): receipts issued between two instants (UTC ISO, inclusive), oldest first, at most `limit`.
  receiptsBetween?(institution: string, from: string, to: string, limit: number): Promise<Receipt[]>;
  paymentEvents(orderId: string): Promise<PaymentEvent[]>;
  record(event: EvidenceInput): Promise<void>;
}

class Retry extends Error {}
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const eventIdPattern = /^[A-Za-z0-9_-]{8,64}$/;
const registryCodePattern = /^TR-[A-Z0-9-]+-\d{6}$/;
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
const b64url = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest();
const sameMac = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
export const signCallback = (secret: string, raw: string) => hmac(secret, raw).toString('hex');
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };

export function makeBookings(store: BookingStore, slots: Pick<SlotStore, 'hold' | 'slot'>, registry: Pick<RegistryStore, 'temple' | 'byCode'>,
  access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>, options: { devices?: DeviceStore; clock?: () => Date; qrSecret: string; paymentSecret: string; simulator?: boolean;
    notices?: { recordConsentNow(c: { institution: string; jurisdiction?: string; phone: string; purposes: 'service-updates'[]; by: string; at: string; source: string; synthetic?: boolean }): Promise<string> };
    // M04-02: the cashier's open till at this counter (cash is taken only into an open till of the cashier at that counter).
    tills?: { cashTill(institution: string, counter: string, personId: string, at: Date): Promise<import('./counter-tills.ts').CashCheck> } }) {
  const clock = options.clock ?? (() => new Date());
  if (options.qrSecret.length < 32 || options.paymentSecret.length < 32) throw new Error('Booking secrets must be at least 32 characters');
  async function operation(session: string, action: string): Promise<Operation> {
    return { actor: await access.activeActor(session), at: clock(), action, correlation: randomUUID() };
  }
  const event = (op: Operation, outcome: EvidenceInput['outcome'], place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): EvidenceInput =>
    tenantEvent(op.actor, { action: op.action, outcome, record, correlation: op.correlation, at: op.at, policyVersion, detail }, place);
  async function refuse(op: Operation, reason: string, status: number, place?: { id?: string; jurisdiction?: string }, record?: string, detail?: EvidenceInput['detail']): Promise<never> {
    await store.record({ ...event(op, 'denied', place, record, { assignmentInstitution: op.actor.assignment?.institution, ...detail }), reason });
    throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
  }
  async function own<T extends { institution: string; jurisdiction?: string }>(op: Operation, permission: string, record: T | null, ref?: string) {
    const { assignment, personId } = op.actor;
    const resource = record && { institution: record.institution, jurisdiction: record.jurisdiction, ...(assignment?.station ? { station: assignment.station } : {}) };
    if (record && assignment && roleDecision(assignment, permission, resource!, personId, op.at)) return record;
    const reason = !assignment ? 'assignment_required' : !grantedPermissions(assignment).includes(permission) ? 'permission_denied' : record ? 'temple_scope_mismatch' : 'permission_denied';
    return refuse(op, reason, 403, record ? { id: record.institution, jurisdiction: record.jurisdiction } : undefined, record ? ref : undefined);
  }
  // QR token: MPQ1.<payload>.<mac>, payload = {t: registry code, n: receipt number, r: receipt id}, mac = HMAC-SHA256 with the QR key.
  const qrFor = (code: string, number: string, id: string) => {
    const body = 'MPQ1.' + b64url(JSON.stringify({ t: code, n: number, r: id }));
    return body + '.' + b64url(hmac(options.qrSecret, body));
  };
  const callbackEvidence = (detail: EvidenceInput['detail'], outcome: EvidenceInput['outcome'], at: Date, institution?: string, jurisdiction?: string, record?: string, reason?: string): EvidenceInput => ({
    actor: 'payment:simulator', action: 'payment.callback', outcome, at, policyVersion, institution, jurisdiction, record, reason, detail,
  });
  const publicReceipt = (receipt: Receipt) => ({
    number: receipt.number, temple: { registryCode: receipt.registryCode, name: receipt.templeName }, offering: receipt.offeringName, kind: receipt.kind,
    date: receipt.slot.date, start: receipt.slot.start, end: receipt.slot.end, quantity: receipt.quantity, totalMinor: receipt.totalMinor, issuedAt: receipt.issuedAt, status: receipt.status ?? 'confirmed',
  });

  async function apply(raw: string, event: { eventId: string; orderId: string; temple: string; amountMinor: number; currency: string; status: 'captured' | 'failed' }, source = 'payment:simulator') {
    const digest = sha(raw);
    const ev = (...a: Parameters<typeof callbackEvidence>): EvidenceInput => ({ ...callbackEvidence(...a), actor: source });
    const temple = await registry.byCode(event.temple);
    for (let attempt = 0; ; attempt++) {
      try {
        return await store.transact(async tx => {
          const now = tx.now();
          const at = now.toISOString();
          const earlier = await tx.paymentEvent(event.eventId);
          if (earlier) return { replay: true as const, earlier, sameDigest: earlier.digest === digest };
          const order = await tx.order(event.orderId);
          const base = { eventId: event.eventId, digest, orderId: event.orderId, status: event.status, amountMinor: event.amountMinor, receivedAt: at };
          const detail = { eventIdDigest: sha(event.eventId).slice(0, 16), callbackStatus: event.status, amountMinor: event.amountMinor };
          // Binding: the order must exist, belong to the temple the event names, and match amount and currency exactly.
          const binding = !order ? 'order_not_found' : temple?.id !== order.institution ? 'tenant_mismatch'
            : event.amountMinor !== order.amountMinor || event.currency !== order.currency ? 'amount_mismatch' : null;
          if (binding || !order) {
            const record: PaymentEvent = { ...base, institution: order?.institution, outcome: 'rejected', reason: binding! };
            await tx.insertPaymentEvent(record);
            await tx.append(ev({ ...detail, ...(order ? { orderAmountMinor: order.amountMinor, claimedTemple: event.temple } : {}) }, 'denied', now, order?.institution, order?.jurisdiction, order?.id, binding!));
            return { replay: false as const, record };
          }
          const finish = async (record: PaymentEvent, outcome: EvidenceInput['outcome'], extra: EvidenceInput['detail'] = {}) => {
            await tx.insertPaymentEvent(record);
            await tx.append(ev({ ...detail, outcome: record.outcome, ...extra }, outcome, now, order.institution, order.jurisdiction, order.id, record.reason));
            return { replay: false as const, record };
          };
          if (event.status === 'failed') {
            if (order.status !== 'pending') return finish({ ...base, institution: order.institution, outcome: 'ignored', reason: 'order_already_' + order.status }, 'denied');
            if (!await tx.setOrder(order.id, ['pending'], { status: 'failed', updatedAt: at, reason: 'payment_failed' })) throw new Retry();
            return finish({ ...base, institution: order.institution, outcome: 'failed_recorded', reason: 'payment_failed' }, 'allowed');
          }
          if (order.status === 'paid' || order.status === 'captured_unfulfilled') {
            return finish({ ...base, institution: order.institution, outcome: 'duplicate_capture', reason: 'order_already_' + order.status, bookingId: order.bookingId }, 'denied');
          }
          // Conversion: the hold must still be active and unexpired at this fresh clock, the module active with the kind enabled and,
          // for a statewide instance, the definition still published. Expired or released places are never brought back.
          const hold = await tx.hold(order.holdId);
          const late = !hold ? 'hold_missing' : hold.status !== 'active' ? 'hold_' + hold.status : hold.expiresAt <= at ? 'hold_expired'
            : !await tx.fenceActive(hold.institution, hold.offering.kind) ? 'module_closed'
            : hold.offering.definitionId && hold.offering.source === 'statewide' && !await tx.fenceDefinition(hold.offering.definitionId) ? 'definition_closed'
            : !await tx.convertHold(hold.id, at) ? 'hold_expired' : null;
          // Every captured payment is a collection in the settlement ledger, fulfilled or not (an unfulfilled one awaits a refund).
          const collection = (fulfilment: LedgerEntry['fulfilment'], receiptNumber?: string): LedgerEntry => ({ id: randomUUID(), institution: order.institution,
            jurisdiction: order.jurisdiction, kind: 'collection', amountMinor: order.amountMinor, currency: 'INR', orderId: order.id, ...(receiptNumber ? { receiptNumber } : {}),
            fulfilment, counter: order.counter ?? 'unassigned', cashier: order.createdBy, shift: order.shift ?? shiftOf(undefined, now), service: order.service ?? (hold?.offering.name ?? ''),
            businessDay: istDay(now), at, source: source, ...(order.tender ? { tender: order.tender } : {}), ...(order.till ? { till: order.till } : {}) });
          if (late || !hold) {
            if (!await tx.setOrder(order.id, ['pending', 'failed'], { status: 'captured_unfulfilled', updatedAt: at, reason: late! })) throw new Retry();
            await tx.insertLedger(collection('unfulfilled'));
            return finish({ ...base, institution: order.institution, outcome: 'late_unfulfilled', reason: late! }, 'denied');
          }
          if (!await tx.moveCapacity(hold.slotId, hold.quantity)) throw new Error('slot_held_invariant');
          const bookingId = randomUUID(), receiptId = randomUUID();
          const series = 'TKT-' + localDay(now).slice(0, 4);
          const seq = await tx.nextNumber(order.institution, series);
          const registryCode = temple!.registryCode;
          const number = `${registryCode}/${series}/${String(seq).padStart(6, '0')}`;
          // The first receipt is unique within the temple. Its year and sequence give the offering a short permanent code.
          const initialCode = (hold.offering.kind === 'darshan' ? 'D' : 'S') + series.slice(4) + '-' + seq;
          const ticketRange = await tx.reserveTickets(order.institution, hold.itemId, initialCode, hold.quantity);
          await tx.insertBooking({ id: bookingId, institution: hold.institution, jurisdiction: hold.jurisdiction, orderId: order.id, holdId: hold.id, slotId: hold.slotId,
            itemId: hold.itemId, quantity: hold.quantity, unit: hold.unit, totalMinor: hold.totalMinor, slot: hold.slot, offering: hold.offering, status: 'confirmed', confirmedAt: at, ...(hold.sankalpa ? { sankalpa: hold.sankalpa } : {}) });
          await tx.insertReceipt({ id: receiptId, institution: hold.institution, jurisdiction: hold.jurisdiction, bookingId, orderId: order.id, registryCode, templeName: temple!.name,
            series, seq, number, ticketRange, qr: qrFor(registryCode, number, receiptId), issuedAt: at, quantity: hold.quantity, unitAmountMinor: hold.unit.amountMinor,
            totalMinor: hold.totalMinor, offeringName: hold.offering.name, kind: hold.offering.kind, slot: hold.slot, ...(hold.offering.imageRequired ? { imageRequired: true } : {}),
            ...(hold.free?.length ? { free: hold.free } : {}), ...(order.channel ? { channel: order.channel } : {}), ...(hold.sankalpa ? { sankalpa: hold.sankalpa } : {}) });
          if (!await tx.setOrder(order.id, ['pending', 'failed'], { status: 'paid', updatedAt: at, bookingId, receiptId, reason: undefined })) throw new Retry();
          await tx.insertLedger(collection('booked', number));
          await tx.append({ actor: source, action: 'ticketing.receipt.issue', outcome: 'allowed', at: now, policyVersion, institution: hold.institution,
            jurisdiction: hold.jurisdiction, record: receiptId, detail: { number, series, seq, bookingId, orderId: order.id, holdId: hold.id, quantity: hold.quantity,
              totalMinor: hold.totalMinor, tariffId: hold.unit.tariffId } });
          return finish({ ...base, institution: order.institution, outcome: 'booked', bookingId, receiptNumber: number }, 'allowed', { bookingId, receiptNumber: number });
        });
      } catch (error) {
        if (!(error instanceof Retry) || attempt >= 3) throw error;
      }
    }
  }

  return {
    async counterCash(session: string) {
      const { assignment, personId } = await access.activeActor(session);
      if (assignment?.station && grantedPermissions(assignment).includes('ticket.issue') && options.tills)
        return options.tills.cashTill(assignment.institution, assignment.station, personId, clock()).catch(() => null);
    },
    simulatorEnabled: !!options.simulator,

    async createOrder(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'ticketing.order.create');
      const holdId = typeof body.hold === 'string' && idPattern.test(body.hold) ? body.hold : undefined;
      const hold = await own(op, 'ticket.issue', holdId ? await slots.hold(holdId) : null, holdId);
      const place = { id: hold.institution, jurisdiction: hold.jurisdiction };
      const existing = await store.orderForHold(hold.id);
      if (existing) {
        await store.record(event(op, 'allowed', place, existing.id, { holdId: hold.id, replay: true, status: existing.status }));
        return existing;
      }
      if (hold.status !== 'active' || hold.expiresAt <= op.at.toISOString()) return refuse(op, 'hold_not_active', 409, place, hold.id, { holdStatus: hold.status });
      // M11-01 (SH-03): a devotee number only with the devotee's explicit yes, and only where SMS delivery exists.
      const phone = body.phone === undefined || body.phone === '' ? undefined : typeof body.phone === 'string' && /^[6-9]\d{9}$/.test(body.phone.trim()) ? body.phone.trim() : null;
      const noticeInvalid = phone === undefined ? null : phone === null ? 'invalid_phone' : body.noticeConsent !== true ? 'notice_consent_required' : !options.notices ? 'notices_not_available' : null;
      if (noticeInvalid) return refuse(op, noticeInvalid, noticeInvalid === 'notices_not_available' ? 409 : 400, place, hold.id, { field: noticeInvalid });
      // M04-02: tender. Cash goes into the cashier's open till at this counter; the counter_till policy decides whether cash without one is
      // refused (batch 3). UPI and card need none.
      const tender = body.tender === undefined || body.tender === '' ? undefined : body.tender === 'cash' || body.tender === 'upi' || body.tender === 'card' ? body.tender : null;
      if (tender === null) return refuse(op, 'invalid_tender', 400, place, hold.id);
      const counterId = op.actor.assignment?.station ?? 'unassigned';
      if (options.devices && !sellsAt(await options.devices.counter(hold.institution, counterId), hold.itemId))
        return refuse(op, 'counter_ticket_unavailable', 409, place, hold.id, { counter: counterId });
      const cash = tender === 'cash' && options.tills ? await options.tills.cashTill(hold.institution, counterId, op.actor.personId, op.at) : undefined;
      if (cash?.required && !cash.till) return refuse(op, 'till_not_open', 409, place, hold.id, { counter: counterId });
      const till = cash?.till ?? undefined;
      const at = op.at.toISOString();
      const consentKey = phone ? await options.notices!.recordConsentNow({ institution: hold.institution, jurisdiction: hold.jurisdiction, phone, purposes: ['service-updates'], by: op.actor.personId, at,
        source: 'seva counter ' + (op.actor.assignment?.station ?? 'unassigned'), ...(op.actor.synthetic ? { synthetic: true } : {}) }) : undefined;
      const order: Order = { id: randomUUID(), institution: hold.institution, jurisdiction: hold.jurisdiction, holdId: hold.id, slotId: hold.slotId, itemId: hold.itemId,
        amountMinor: hold.totalMinor, currency: 'INR', status: 'pending', createdBy: op.actor.personId, createdAt: at, expiresAt: hold.expiresAt, updatedAt: at,
        counter: op.actor.assignment?.station ?? 'unassigned', shift: shiftOf(op.actor.assignment?.shift, op.at), service: hold.offering.name, ...(consentKey ? { notice: { consentKey, phoneMasked: phone!.slice(0, 2) + '••••••' + phone!.slice(-2) } } : {}),
        ...(tender ? { tender } : {}), ...(till ? { till } : {}) };
      const audit = event(op, 'allowed', place, order.id, { holdId: hold.id, amountMinor: order.amountMinor, expiresAt: order.expiresAt, ...(consentKey ? { smsConsent: true } : {}),
        ...(tender ? { tender } : {}), ...(till ? { till } : {}) });
      if (await store.createOrder(order, audit) === 'exists') return (await store.orderForHold(hold.id))!;
      return order;
    },

    // Authenticated provider callback (server to server; no staff session). The body is verified byte for byte before it is parsed.
    async callback(raw: string, signature: string | undefined) {
      const now = clock();
      const expected = hmac(options.paymentSecret, raw);
      const given = typeof signature === 'string' && /^[0-9a-f]{64}$/.test(signature) ? Buffer.from(signature, 'hex') : Buffer.alloc(0);
      if (!sameMac(expected, given)) {
        await store.record(callbackEvidence({ bodyDigest: sha(raw).slice(0, 16) }, 'denied', now, undefined, undefined, undefined, 'signature_invalid'));
        return { status: 401, body: { error: 'signature_invalid' } };
      }
      let parsed: Record<string, unknown> = {};
      try { const value = JSON.parse(raw); if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value; } catch { /* rejected below */ }
      const { eventId, orderId, temple, amountMinor, currency, status } = parsed;
      if (typeof eventId !== 'string' || !eventIdPattern.test(eventId) || typeof orderId !== 'string' || !idPattern.test(orderId) || typeof temple !== 'string'
        || !registryCodePattern.test(temple) || typeof amountMinor !== 'number' || !Number.isInteger(amountMinor) || amountMinor < 0 || amountMinor > 1e10
        || currency !== 'INR' && currency !== 'USD' || (status !== 'captured' && status !== 'failed')) {
        await store.record(callbackEvidence({ bodyDigest: sha(raw).slice(0, 16) }, 'denied', now, undefined, undefined, undefined, 'invalid_callback'));
        return { status: 400, body: { error: 'invalid_callback' } };
      }
      return this.applyVerified(raw, { eventId, orderId, temple, amountMinor, currency, status });
    },
    // A provider event whose authenticity the caller has already established (the HMAC callback above, or a UPI gateway webhook verified
    // with the temple's own merchant secret in src/upi-payments.ts). The same conversion, replay and evidence rules apply; `source` names the
    // provider in the evidence.
    async applyVerified(raw: string, e: { eventId: string; orderId: string; temple: string; amountMinor: number; currency: string; status: 'captured' | 'failed' }, source = 'payment:simulator'):
      Promise<{ status: number; body: { outcome?: CallbackOutcome; reason?: string; replayed?: boolean; error?: string } }> {
      const now = clock();
      const { eventId } = e;
      const result = await apply(raw, e, source);
      if (result.replay) {
        const order = result.earlier.orderId ? await store.order(result.earlier.orderId) : null;
        if (!result.sameDigest) {
          await store.record({ ...callbackEvidence({ eventIdDigest: sha(eventId).slice(0, 16) }, 'denied', now, order?.institution, order?.jurisdiction, order?.id, 'event_id_reused'), actor: source });
          return { status: 409, body: { error: 'event_id_reused' } };
        }
        await store.record({ ...callbackEvidence({ eventIdDigest: sha(eventId).slice(0, 16), replay: true, outcome: result.earlier.outcome }, 'allowed', now, order?.institution, order?.jurisdiction, order?.id), actor: source });
        return { status: 200, body: { outcome: result.earlier.outcome, reason: result.earlier.reason, replayed: true } };
      }
      return { status: 200, body: { outcome: result.record.outcome, reason: result.record.reason, replayed: false } };
    },

    // Development-only local simulator: builds and signs a callback for an order of the caller's own temple, then delivers it.
    async simulate(session: string, body: Record<string, unknown>) {
      if (!options.simulator) throw new AccessError(404, 'not_found');
      const op = await operation(session, 'payment.simulator.pay');
      const orderId = typeof body.order === 'string' && idPattern.test(body.order) ? body.order : undefined;
      const order = await own(op, 'ticket.issue', orderId ? await store.order(orderId) : null, orderId);
      const temple = await registry.temple(order.institution);
      const payload = JSON.stringify({
        eventId: typeof body.eventId === 'string' && eventIdPattern.test(body.eventId) ? body.eventId : 'sim_' + randomUUID().replaceAll('-', ''),
        orderId: order.id, temple: temple!.registryCode, amountMinor: typeof body.amountMinor === 'number' ? body.amountMinor : order.amountMinor,
        currency: 'INR', status: body.outcome === 'failed' ? 'failed' : 'captured', occurredAt: op.at.toISOString(),
      });
      return this.callback(payload, signCallback(options.paymentSecret, payload));
    },

    // Cash taken at the counter: the cashier presses Received for an order made as cash. No gateway is involved, so this works without the
    // development simulator. It goes through the same conversion as any captured payment (receipt, ledger line, till), is idempotent per
    // order (one fixed event id: a second press replays the first), and the evidence names the cashier who pressed it.
    async cashReceived(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'payment.cash.received');
      const orderId = typeof body.order === 'string' && idPattern.test(body.order) ? body.order : undefined;
      const order = await own(op, 'ticket.issue', orderId ? await store.order(orderId) : null, orderId);
      const place = { id: order.institution, jurisdiction: order.jurisdiction };
      if (order.tender !== 'cash') return refuse(op, 'not_a_cash_order', 409, place, order.id, { tender: order.tender ?? 'none' });
      const temple = await registry.temple(order.institution);
      const payload = JSON.stringify({ eventId: 'cash_' + order.id.replaceAll('-', ''), orderId: order.id, temple: temple!.registryCode,
        amountMinor: order.amountMinor, currency: 'INR', status: 'captured' });   // no timestamp: a second press has the same digest and replays
      return this.applyVerified(payload, { eventId: 'cash_' + order.id.replaceAll('-', ''), orderId: order.id, temple: temple!.registryCode,
        amountMinor: order.amountMinor, currency: 'INR', status: 'captured' }, 'cashier:' + op.actor.personId);
    },

    // M03-01 (pre-GCP batch 6): the local simulator for an online booking's order (no staff session: the devotee's own page). Development only,
    // exactly as `simulate`: the payload is signed with the provider secret and goes through the same authenticated callback.
    async simulateOnline(orderId: string, outcome: 'captured' | 'failed') {
      if (!options.simulator) throw new AccessError(404, 'not_found');
      const order = idPattern.test(orderId) ? await store.order(orderId) : null;
      if (!order || !order.channel) throw new AccessError(404, 'not_found');
      const temple = await registry.temple(order.institution);
      const payload = JSON.stringify({ eventId: 'sim_' + randomUUID().replaceAll('-', ''), orderId: order.id, temple: temple!.registryCode, amountMinor: order.amountMinor,
        currency: 'INR', status: outcome, occurredAt: clock().toISOString() });
      return this.callback(payload, signCallback(options.paymentSecret, payload));
    },
    // M03-01 / DS-2: an order of amount zero (free entitlement places only) is confirmed without a payment, through the same conversion
    // (fences, hold active and unexpired at a fresh clock, places moved once, numbered receipt, evidence). Idempotent by order.
    async confirmFree(orderId: string, by: string) {
      const order = idPattern.test(orderId) ? await store.order(orderId) : null;
      if (!order || order.amountMinor !== 0) throw new AccessError(409, 'order_not_free');
      const temple = await registry.temple(order.institution);
      const eventId = 'free_' + order.id.replaceAll('-', '');
      const raw = JSON.stringify({ eventId, orderId: order.id, temple: temple!.registryCode, amountMinor: 0, currency: 'INR', status: 'captured', by });
      const result = await apply(raw, { eventId, orderId: order.id, temple: temple!.registryCode, amountMinor: 0, currency: 'INR', status: 'captured' }, 'entitlement:free');
      return result.replay ? { outcome: result.earlier.outcome, replayed: true } : { outcome: result.record.outcome, reason: result.record.reason, replayed: false };
    },
    // M03-01: create an order for an online or assisted booking's hold (the caller, src/public-tickets.ts, has authorized and fenced it).
    async createChannelOrder(hold: Hold, channel: 'online' | 'assisted', by: string, event: EvidenceInput, extra: Partial<Order> = {}) {
      const existing = await store.orderForHold(hold.id);
      if (existing) return existing;
      const at = clock().toISOString();
      const order: Order = { id: randomUUID(), institution: hold.institution, jurisdiction: hold.jurisdiction, holdId: hold.id, slotId: hold.slotId, itemId: hold.itemId,
        amountMinor: hold.totalMinor, currency: 'INR', status: 'pending', createdBy: by, createdAt: at, expiresAt: hold.expiresAt, updatedAt: at,
        counter: channel === 'online' ? 'online' : (extra.counter ?? 'assisted'), shift: shiftOf(undefined, clock()), service: hold.offering.name, channel, ...extra };
      if (await store.createOrder(order, { ...event, record: order.id }) === 'exists') return (await store.orderForHold(hold.id))!;
      return order;
    },
    order: (id: string) => idPattern.test(id) ? store.order(id) : Promise.resolve(null),
    receipt: (id: string) => idPattern.test(id) ? store.receipt(id) : Promise.resolve(null),

    // The hold behind one of the caller's own orders (for the simulator's drawer link).
    async holdForOrder(session: string, orderId: string) {
      const op = await operation(session, 'ticketing.order.read');
      const order = idPattern.test(orderId) ? await store.order(orderId) : null;
      const { assignment, personId } = op.actor;
      return order && assignment && roleDecision(assignment, 'ticket.lookup', { institution: order.institution, jurisdiction: order.jurisdiction,
        ...(assignment.station ? { station: assignment.station } : {}) }, personId, op.at) ? order.holdId : null;
    },

    // The priest's list for one day (sankalpa.read): every paid, not refunded sale of that day whose offering asked for sankalpa details.
    // Reading it is audited. The details never appear in the gate scan, the Ministry reports or the public ticket check.
    async sankalpaList(session: string, date: string) {
      const op = await operation(session, 'ticketing.sankalpa.list');
      const { assignment, personId } = op.actor;
      const place = assignment && { id: assignment.institution, jurisdiction: assignment.jurisdiction };
      if (!assignment || !roleDecision(assignment, 'sankalpa.read', { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, personId, op.at)) {
        return refuse(op, !assignment ? 'assignment_required' : 'permission_denied', 403, place);
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return refuse(op, 'invalid_date', 400, place);
      const rows = (await store.receipts(assignment.institution)).filter(r => r.slot.date === date && r.sankalpa && r.status !== 'refunded')
        .sort((a, b) => a.offeringName.localeCompare(b.offeringName) || a.number.localeCompare(b.number))
        .map(r => ({ receipt: r.number, offering: r.offeringName, kind: r.kind, quantity: r.quantity, slot: r.slot, sankalpa: r.sankalpa! }));
      await store.record(event(op, 'allowed', place, undefined, { date, count: rows.length }));
      return { date, rows, temple: assignment.institution };
    },

    // Retrieve only this cashier’s recent sales at this station. Never show the expected till balance.
    async recentPaid(session:string) {
      const op = await operation(session,'ticketing.sales.recent');
      const {assignment:a,personId}=op.actor;
      if (!a?.station || !store.recentPaid || !['ticket.lookup','ticket.issue'].every(permission =>
        roleDecision(a,permission,{institution:a.institution,jurisdiction:a.jurisdiction,station:a.station},personId,op.at))) return [];
      const since=new Date(istDay(op.at)+'T00:00:00+05:30').toISOString();
      const rows=await store.recentPaid(a.institution,a.station,personId,since);
      return rows.filter(r=>r.institution===a.institution && (!a.jurisdiction || a.jurisdiction===r.jurisdiction) &&
        r.counter===a.station && r.createdBy===personId && r.status==='paid' && !r.channel &&
        r.createdAt>=since && r.createdAt<=op.at.toISOString()).map(r=>({
          id:r.holdId,service:r.service ?? 'Ticket',amount:r.amountMinor,at:r.createdAt
        }));
    },
    // ---- Staff views (own temple) ----
    async holdView(session: string, holdId: string) {
      const op = await operation(session, 'ticketing.hold.read');
      const hold = await own(op, 'ticket.lookup', idPattern.test(holdId) ? await slots.hold(holdId) : null, holdId);
      const order = await store.orderForHold(hold.id);
      const receipt = order?.bookingId ? await store.receiptForBooking(order.bookingId) : null;
      const a = op.actor.assignment;
      const cash = !order && hold.status === 'active' && hold.expiresAt > op.at.toISOString() && a?.station &&
        grantedPermissions(a).includes('ticket.issue') && options.tills
        ? await options.tills.cashTill(hold.institution, a.station, op.actor.personId, op.at).catch(() => null) : undefined;
      return { hold, order, receipt, cash, expired: hold.status === 'expired' || (hold.status === 'active' && hold.expiresAt <= op.at.toISOString()), events: order ? await store.paymentEvents(order.id) : [] };
    },
    async receiptView(session: string, receiptId: string) {
      const op = await operation(session, 'ticketing.receipt.read');
      return own(op, 'ticket.lookup', idPattern.test(receiptId) ? await store.receipt(receiptId) : null, receiptId);
    },

    // ---- Public verification: only safe receipt fields. `code` (optional) is the temple the verifier is at. ----
    async verify(token: unknown, code?: string) {
      const invalid = { valid: false as const };
      if (typeof token !== 'string' || token.length > 600) return invalid;
      const parts = token.split('.');
      if (parts.length !== 3 || parts[0] !== 'MPQ1') return invalid;
      const body = parts[0] + '.' + parts[1];
      if (!sameMac(hmac(options.qrSecret, body), Buffer.from(parts[2], 'base64url'))) return invalid;
      let payload: { t?: unknown; n?: unknown; r?: unknown } = {};
      try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return invalid; }
      if (typeof payload.t !== 'string' || typeof payload.n !== 'string' || typeof payload.r !== 'string' || !idPattern.test(payload.r)) return invalid;
      if (code !== undefined && payload.t !== code) return invalid;
      const temple = await registry.byCode(payload.t);
      const receipt = await store.receipt(payload.r);
      if (!temple || !receipt || receipt.institution !== temple.id || receipt.number !== payload.n || receipt.qr !== token) return invalid;
      return { valid: true as const, receipt: publicReceipt(receipt) };
    },
  };
}
