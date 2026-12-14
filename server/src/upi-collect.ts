// UPI for every other module that takes money (shared UPI layer, step 4).
//
// Ticketing and online room/meal orders have their own payment orders (src/upi-payments.ts kinds 'ticketing' and 'hospitality'). Every other
// place where the temple takes money records a payment mode and, for UPI, a payment reference typed by staff: donations, front-desk rooms and
// meal coupons, room deposits, amenity fees, lease receipts, hall payments, goshala sponsorships and festival counter sales. This file turns
// that typed reference into a verified one:
//
//   staff picks UPI on the form ─► "Show UPI QR" ─► collection (this temple, this amount) ─► QR on the temple's own merchant (kind 'collect')
//   devotee pays ─► webhook / poll / Check payment ─► collection paid, reference UPI-<gateway payment id>
//   staff submits the form ─► guard(): the reference must be a paid, unused collection of THIS temple ─► claimed for that record
//   the module records the payment as before and refuses if the collection's amount is not the charge (upiAmountCheck)
//
// A temple with no approved UPI set-up keeps today's behaviour (reference typed by staff); once its set-up is active, UPI at these counters is
// accepted only with a payment the gateway confirmed. Production: refused like the rest of the UPI layer (upi_not_activated).
import { randomUUID } from 'node:crypto';
import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import type { EvidenceInput } from './evidence.ts';
import { policyVersion } from './roles.ts';

export type UpiCollection = {
  id: string; number: string; institution: string; jurisdiction?: string; purpose: string; amountMinor: number;
  createdBy: string; createdAt: string; expiresAt: string;
  status: 'open' | 'paid' | 'claimed'; paymentId?: string; reference?: string; paidAt?: string;
  claim?: { key: string; path: string; by: string; at: string }; synthetic?: boolean;
  // An online payment for a record of another module (an online-giving payment request): paid → that module settles it (onPaid).
  target?: string;
};
export interface UpiCollectionStore {
  get(id: string): Promise<UpiCollection | null>;
  byReference(reference: string): Promise<UpiCollection | null>;
  byTarget(target: string): Promise<UpiCollection | null>;
  insert(c: UpiCollection): Promise<'saved' | 'exists'>;
  markPaid(id: string, set: { paymentId: string; reference: string; paidAt: string }): Promise<boolean>;
  claim(id: string, claim: NonNullable<UpiCollection['claim']>): Promise<boolean>;
  release(id: string, key: string): Promise<void>;
}

// What the staff member is taking money for (shown on the QR description and in evidence; the guard does not depend on it).
export const collectPurposes: Record<string, string> = {
  donation: 'Donation', 'room-booking': 'Room booking', 'meal-coupon': 'Meal coupon', 'room-deposit': 'Room deposit', 'amenity-fee': 'Amenity fee',
  'lease-receipt': 'Lease or licence payment', 'hall-payment': 'Hall booking payment', sponsorship: 'Sponsorship', 'festival-sale': 'Festival counter sale',
  'online-donation': 'Online donation', other: 'Temple payment',
};
// The counter endpoints whose UPI payments must be gateway-verified once the temple's UPI set-up is active.
export const collectPaths: Record<string, string> = {
  '/v1/funds/donations': 'donation',
  '/v1/accommodation/bookings': 'room-booking',
  '/v1/prasada/coupons': 'meal-coupon',
  '/v1/accommodation/deposits/collect': 'room-deposit',
  '/v1/amenities/deposits': 'amenity-fee', '/v1/amenities/visits': 'amenity-fee', '/v1/amenities/tonsure': 'amenity-fee', '/v1/amenities/tonsure/check-in': 'amenity-fee',
  '/v1/amenities/parking': 'amenity-fee', '/v1/amenities/services/bookings': 'amenity-fee', '/v1/amenities/services/bookings/complete': 'amenity-fee',
  '/v1/estate/receipts': 'lease-receipt', '/v1/estate/deposits/receive': 'lease-receipt', '/v1/estate/charges/pay': 'lease-receipt',
  '/v1/institutional/programmes/payments': 'hall-payment',
  '/v1/institutional/sponsorships': 'sponsorship',
  '/v1/festival/sales': 'festival-sale',
};
const COLLECT_MS = 30 * 60_000, MAX_MINOR = 10_00_000_00;   // a counter QR stays open 30 minutes; at most Rs 10 lakh in one payment
export const upiReference = (paymentId: string) => 'UPI-' + paymentId.replace(/^pay_/, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);

// Used by each module: when the payment was verified by the guard, the collection's amount must be exactly the charge.
export function upiAmountCheck(body: Record<string, unknown>, amountMinor: number): string | null {
  return typeof body.upiAmountMinor === 'number' && body.upiAmountMinor !== amountMinor ? 'upi_amount_mismatch' : null;
}

export class UpiCollectRefusal extends Error {
  readonly status: number;
  constructor(code: string, status: number) { super(code); this.status = status; }
}

export function memoryUpiCollections(): UpiCollectionStore & { items: Map<string, UpiCollection> } {
  const items = new Map<string, UpiCollection>();
  const copy = (c?: UpiCollection) => c ? structuredClone(c) : null;
  return {
    items,
    async get(id) { return copy(items.get(id)); },
    async byReference(ref) { return copy([...items.values()].find(c => c.reference === ref)); },
    async byTarget(t) { return copy([...items.values()].filter(c => c.target === t).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]); },
    async insert(c) { if (items.has(c.id)) return 'exists'; items.set(c.id, structuredClone(c)); return 'saved'; },
    async markPaid(id, set) { const c = items.get(id); if (!c || c.status !== 'open') return false; items.set(id, { ...c, ...set, status: 'paid' }); return true; },
    async claim(id, claim) {
      const c = items.get(id);
      if (!c || !(c.status === 'paid' || (c.status === 'claimed' && c.claim?.key === claim.key))) return false;
      items.set(id, { ...c, status: 'claimed', claim: c.claim?.key === claim.key ? c.claim : claim }); return true;
    },
    async release(id, key) { const c = items.get(id); if (c?.status === 'claimed' && c.claim?.key === key) { const { claim: _, ...rest } = c; items.set(id, { ...rest, status: 'paid' }); } },
  };
}
export async function mongoUpiCollections(db: Db): Promise<UpiCollectionStore> {
  const c = db.collection<UpiCollection>('upi_collections');
  await Promise.all([c.createIndex({ id: 1 }, { unique: true }), c.createIndex({ reference: 1 }, { unique: true, sparse: true }), c.createIndex({ target: 1, createdAt: -1 }, { sparse: true })]);
  const hidden = { projection: { _id: 0 } };
  return {
    get: id => c.findOne({ id }, hidden),
    byReference: reference => c.findOne({ reference }, hidden),
    byTarget: target => c.findOne({ target }, { ...hidden, sort: { createdAt: -1 } }),
    async insert(doc) {
      try { await c.insertOne({ ...doc }, { forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return 'exists'; throw error; }
    },
    async markPaid(id, set) { return (await c.updateOne({ id, status: 'open' }, { $set: { ...set, status: 'paid' } })).modifiedCount === 1; },
    async claim(id, claim) {
      if ((await c.updateOne({ id, status: 'paid' }, { $set: { status: 'claimed', claim } })).modifiedCount === 1) return true;
      return !!await c.findOne({ id, status: 'claimed', 'claim.key': claim.key });
    },
    async release(id, key) { await c.updateOne({ id, status: 'claimed', 'claim.key': key }, { $set: { status: 'paid' }, $unset: { claim: '' } }); },
  };
}

type Actor = { personId: string; institution: string; jurisdiction?: string; synthetic?: boolean };
type UpiPort = {
  enabled: boolean; simulator: boolean;
  available(institution: string): Promise<boolean>;
  startQr(r: { kind: 'collect'; orderId: string; by: string; synthetic?: boolean }): Promise<{ status: string; closeBy: string; amountMinor: number }>;
  checkOne(orderId: string): Promise<{ status: string; error?: string }>;
  simulate(orderId: string): Promise<{ status: string }>;
  qrImage(orderId: string): Promise<{ type: string; body: Buffer } | null>;
};

export function makeUpiCollect(o: { store: UpiCollectionStore; upi: () => UpiPort | undefined; record(e: EvidenceInput): Promise<void>; clock?: () => Date }) {
  const clock = o.clock ?? (() => new Date());
  const ev = (action: string, outcome: EvidenceInput['outcome'], c: { institution: string; jurisdiction?: string }, record: string | undefined, detail: EvidenceInput['detail'], actor: string, reason?: string): EvidenceInput =>
    ({ actor, actorType: actor.startsWith('payment:') ? 'service' : actor.startsWith('public:') ? 'anonymous' : 'person', action, outcome, at: clock(), policyVersion, institution: c.institution, jurisdiction: c.jurisdiction, record, detail, ...(reason ? { reason } : {}) });
  const refuse = async (code: string, status: number, e: EvidenceInput): Promise<never> => { await o.record({ ...e, outcome: 'denied', reason: code }); throw new UpiCollectRefusal(code, status); };
  const view = (c: UpiCollection) => ({ id: c.id, number: c.number, purpose: c.purpose, purposeLabel: collectPurposes[c.purpose] ?? 'Temple payment', amountMinor: c.amountMinor,
    status: c.status === 'open' && Date.parse(c.expiresAt) <= clock().getTime() ? 'expired' : c.status, expiresAt: c.expiresAt, ...(c.reference ? { reference: c.reference, paidAt: c.paidAt } : {}) });
  async function own(actor: Actor, id: unknown) {
    const c = typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) ? await o.store.get(id) : null;
    if (!c || c.institution !== actor.institution) throw new UpiCollectRefusal('collection_not_found', 404);
    return c;
  }
  const port = () => { const u = o.upi(); if (!u?.enabled) throw new UpiCollectRefusal('not_found', 404); return u; };
  const handlers = new Map<string, (c: UpiCollection) => Promise<void>>();

  return {
    // The gateway side (src/upi-payments.ts target 'collect').
    target: {
      async order(id: string) {
        const c = await o.store.get(id);
        if (!c) return null;
        return { id: c.id, number: c.number, institution: c.institution, ...(c.jurisdiction ? { jurisdiction: c.jurisdiction } : {}), amountMinor: c.amountMinor,
          status: c.status === 'open' && Date.parse(c.expiresAt) > clock().getTime() ? 'pending' : c.status, expiresAt: c.expiresAt, ...(c.synthetic ? { synthetic: true } : {}) };
      },
      async applyVerified(e: { eventId: string; orderId: string; amountMinor: number; paymentId: string }) {
        const c = await o.store.get(e.orderId);
        if (!c) return { status: 404, body: { error: 'collection_not_found' } };
        if (c.status !== 'open') return { status: 200, body: { outcome: 'already_paid', replayed: true } };
        // A late payment (after the 30 minutes) is still the devotee's money in the temple's account: it is recorded as paid and shown to staff.
        if (e.amountMinor !== c.amountMinor) {
          await o.record(ev('upi.collect.paid', 'denied', c, c.id, { amountMinor: e.amountMinor, expectedMinor: c.amountMinor }, 'payment:razorpay', 'amount_mismatch'));
          return { status: 409, body: { error: 'amount_mismatch' } };
        }
        const reference = upiReference(e.paymentId);
        if (!await o.store.markPaid(c.id, { paymentId: e.paymentId, reference, paidAt: clock().toISOString() })) return { status: 200, body: { outcome: 'already_paid', replayed: true } };
        await o.record(ev('upi.collect.paid', 'allowed', c, c.id, { number: c.number, purpose: c.purpose, amountMinor: c.amountMinor, reference }, 'payment:razorpay'));
        const settle = c.target ? handlers.get(c.purpose) : undefined;
        if (settle) {
          const paid = (await o.store.get(c.id))!;
          // Claimed for its own record first, so the same payment can never also be recorded at a counter.
          await o.store.claim(c.id, { key: 'target|' + c.target, path: 'online:' + c.purpose, by: 'payment:razorpay', at: clock().toISOString() });
          await settle(paid);
        }
        return { status: 200, body: { outcome: 'paid' } };
      },
    },

    // Another module settles its own record when a payment for it arrives (online giving).
    onPaid(purpose: string, settle: (c: UpiCollection) => Promise<void>) { handlers.set(purpose, settle); },
    // An online payment for one record of another module (no staff member): one open QR per record at a time, shown again while open.
    async startFor(r: { institution: string; jurisdiction?: string; purpose: string; target: string; amountMinor: number; expiresAt: string; synthetic?: boolean; by: string }) {
      const u = port();
      const existing = await o.store.byTarget(r.target);
      if (existing && existing.status !== 'open') return view(existing);
      if (existing && Date.parse(existing.expiresAt) > clock().getTime()) return view(existing);
      if (!await u.available(r.institution)) throw new UpiCollectRefusal('upi_not_set_up', 409);
      const now = clock(), id = randomUUID();
      const expiresAt = new Date(Math.min(Date.parse(r.expiresAt), now.getTime() + COLLECT_MS)).toISOString();
      const c: UpiCollection = { id, number: 'UPC-' + id.slice(0, 8).toUpperCase(), institution: r.institution, ...(r.jurisdiction ? { jurisdiction: r.jurisdiction } : {}), purpose: r.purpose,
        amountMinor: r.amountMinor, createdBy: r.by, createdAt: now.toISOString(), expiresAt, status: 'open', target: r.target, ...(r.synthetic ? { synthetic: true } : {}) };
      await o.store.insert(c);
      try { await u.startQr({ kind: 'collect', orderId: id, by: r.by, ...(c.synthetic ? { synthetic: true } : {}) }); }
      catch (error) { throw new UpiCollectRefusal(error instanceof Error ? error.message : 'gateway_error', 409); }
      await o.record(ev('upi.collect.start', 'allowed', c, id, { number: c.number, purpose: r.purpose, amountMinor: r.amountMinor, online: true }, r.by));
      return view(c);
    },
    // The record's latest collection, asked of the gateway when still open (the devotee's Refresh status).
    async forTarget(target: string) {
      const c = await o.store.byTarget(target);
      if (!c) return null;
      if (c.status === 'open' && o.upi()?.enabled) await o.upi()!.checkOne(c.id).catch(() => undefined);
      return view((await o.store.get(c.id))!);
    },
    async targetImage(target: string) {
      const c = await o.store.byTarget(target);
      return c?.status === 'open' ? port().qrImage(c.id) : null;
    },

    async ready(actor: Actor) {
      const u = o.upi();
      return { available: !!u?.enabled && await u.available(actor.institution), simulator: !!u?.simulator, forms: Object.keys(collectPaths) };
    },
    // Staff at the counter: a QR for exactly this amount on the temple's own merchant.
    async start(actor: Actor, body: Record<string, unknown>) {
      const u = port();
      const purpose = typeof body.for === 'string' && Object.hasOwn(collectPaths, body.for) ? collectPaths[body.for]
        : typeof body.purpose === 'string' && Object.hasOwn(collectPurposes, body.purpose) ? body.purpose : 'other';
      const raw = typeof body.amount === 'string' || typeof body.amount === 'number' ? String(body.amount).trim() : '';
      const amountMinor = /^\d{1,7}(\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : NaN;
      const base = ev('upi.collect.start', 'allowed', actor, undefined, { purpose }, actor.personId);
      if (!(amountMinor >= 100 && amountMinor <= MAX_MINOR)) return refuse('invalid_amount', 400, base);
      if (!await u.available(actor.institution)) return refuse('upi_merchant_not_configured', 409, base);
      const now = clock(), id = randomUUID();
      const c: UpiCollection = { id, number: 'UPC-' + id.slice(0, 8).toUpperCase(), institution: actor.institution, ...(actor.jurisdiction ? { jurisdiction: actor.jurisdiction } : {}), purpose,
        amountMinor, createdBy: actor.personId, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + COLLECT_MS).toISOString(), status: 'open',
        ...(actor.synthetic || actor.institution.startsWith('syn-') ? { synthetic: true } : {}) };
      await o.store.insert(c);
      await u.startQr({ kind: 'collect', orderId: id, by: actor.personId, ...(c.synthetic ? { synthetic: true } : {}) });
      await o.record({ ...base, record: id, detail: { number: c.number, purpose, amountMinor } });
      return view(c);
    },
    async check(actor: Actor, body: Record<string, unknown>) {
      const c = await own(actor, body.collection);
      if (c.status === 'open') await port().checkOne(c.id);
      return view((await o.store.get(c.id))!);
    },
    async simulate(actor: Actor, body: Record<string, unknown>) {
      const u = port();
      if (!u.simulator) throw new UpiCollectRefusal('not_found', 404);
      const c = await own(actor, body.collection);
      if (c.status === 'open') await u.simulate(c.id);
      return view((await o.store.get(c.id))!);
    },
    async qrImage(actor: Actor, id: string) {
      const c = await own(actor, id);
      return c.status === 'open' ? port().qrImage(c.id) : null;
    },
    view: async (actor: Actor, id: string) => view(await own(actor, id)),

    // Before a guarded counter endpoint runs: verify and claim the UPI payment named by the form's reference. Returns a release for failure.
    async guard(actor: Actor, path: string, body: Record<string, unknown>) {
      delete body.upiAmountMinor;
      const pay = body.payment && typeof body.payment === 'object' && !Array.isArray(body.payment) ? body.payment as Record<string, unknown> : null;
      const mode = pay?.mode ?? body.mode;
      if (mode !== 'upi' || !Object.hasOwn(collectPaths, path)) return null;
      const u = o.upi();
      if (!u?.enabled || !await u.available(actor.institution)) return null;
      const ref = typeof (pay?.reference ?? body.reference) === 'string' ? String(pay?.reference ?? body.reference).trim() : '';
      const base = ev('upi.collect.claim', 'allowed', actor, undefined, { path, purpose: collectPaths[path] }, actor.personId);
      if (!ref) return refuse('upi_payment_required', 400, base);
      const c = await o.store.byReference(ref);
      if (!c || c.institution !== actor.institution) return refuse('upi_payment_not_found', 400, { ...base, detail: { path } });
      const key = path + '|' + (typeof body.requestKey === 'string' && body.requestKey ? body.requestKey.slice(0, 80) : randomUUID());
      if (!await o.store.claim(c.id, { key, path, by: actor.personId, at: clock().toISOString() })) return refuse('upi_payment_already_used', 409, { ...base, record: c.id });
      body.upiAmountMinor = c.amountMinor;
      if (body.mode === 'upi' && path === '/v1/festival/sales') body.reference = ref;
      await o.record({ ...base, record: c.id, detail: { path, purpose: collectPaths[path], number: c.number, amountMinor: c.amountMinor, reference: c.reference ?? '' } });
      return { collection: c.id, release: () => o.store.release(c.id, key) };
    },
  };
}
export type UpiCollect = ReturnType<typeof makeUpiCollect>;
