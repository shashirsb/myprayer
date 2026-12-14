// Shared UPI layer, step 1: dynamic UPI QR for an open MyPrayer payment order, the gateway webhook, a status poll for missed webhooks and
// gateway refunds. It sits in front of the two payment cores that already exist and changes neither:
//
//   counter / devotee page ─► startQr(order) ─► temple's own merchant (src/upi-gateway.ts) ─► single-use fixed-amount UPI QR (notes: order, kind, temple)
//   gateway ─► POST /v1/upi/razorpay/webhook/{registry code} ─► verified with THAT temple's webhook secret ─► notes must name that temple and an
//              order linked to that QR ─► the order's own core applies the capture: ticketing (src/bookings.ts applyVerified) or accommodation and
//              prasada (src/hospitality-payments.ts applyVerified): amount, expiry, holds, receipts, ledger, late capture, evidence all as before.
//   sweep ─► pollOpen() asks the gateway for payments of open QR codes (a webhook that never arrived) and applies them the same way.
//
// One temple, one merchant, one bank account (owner's decision, 2026-12-14: collection cannot be centralized by law). A temple with no merchant
// configured cannot start UPI; a webhook for another temple's registry code is verified with that other temple's secret and is refused if its
// notes name a different temple. Idempotency: the capture is applied under the event id rzp_<payment id> with a canonical body, so the webhook,
// a webhook retry and the poll converge on one application (a replay), never a second capture.
//
// Production: refused (upi_not_activated) until the UPI rules are decided and signed off by the department (gateway, merchant onboarding, MDR,
// refund rules). Merchant credentials here come from a development-only file; production would read them from the secret store.
import { readFileSync } from 'node:fs';
import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import type { EvidenceInput } from './evidence.ts';
import type { RefundProvider, RefundRequest, RefundResult } from './refund-provider.ts';
import { policyVersion } from './roles.ts';
import { GatewayError } from './upi-gateway.ts';
import type { UpiGateway, UpiMerchant, UpiOrderKind, UpiPayment } from './upi-gateway.ts';

export type UpiLink = {
  orderId: string; kind: UpiOrderKind; institution: string; jurisdiction?: string; registryCode: string; provider: UpiMerchant['provider'];
  qrId: string; imageUrl: string; amountMinor: number; closeBy: string; createdAt: string; createdBy: string;
  status: 'open' | 'paid'; paymentId?: string; paidAt?: string; outcome?: string; synthetic?: boolean;
};
export interface UpiLinkStore {
  get(orderId: string): Promise<UpiLink | null>;
  insert(link: UpiLink): Promise<'saved' | 'exists'>;
  markPaid(orderId: string, set: { paymentId: string; paidAt: string; outcome: string }): Promise<boolean>;
  open(limit: number): Promise<UpiLink[]>;
}
// Resolved at each use (a temple's approved set-up can change at any time); secrets are read from the vault, never the database.
export interface UpiMerchants { forTemple(institution: string): Promise<UpiMerchant | null>; byCode(registryCode: string): Promise<UpiMerchant | null> }

// The order a QR is drawn for, as each core holds it (read-only here).
type OrderView = { id: string; institution: string; jurisdiction?: string; amountMinor: number; status: string; expiresAt: string; synthetic?: boolean };
type Applied = { status: number; body: { outcome?: string; reason?: string; replayed?: boolean; error?: string } };
export type UpiTargets = {
  ticketing?: { order(id: string): Promise<OrderView | null>; registryCode(institution: string): Promise<string | null>; service(id: string): Promise<string>;
    applyVerified(raw: string, e: { eventId: string; orderId: string; temple: string; amountMinor: number; currency: string; status: 'captured' | 'failed' }, source?: string): Promise<Applied> };
  hospitality?: { order(id: string): Promise<OrderView & { number?: string } | null>;
    applyVerified(raw: string, e: { eventId: string; orderId: string; amountMinor: number; status: 'captured' | 'failed'; providerRef?: string }): Promise<Applied> };
  // A counter or online collection for any other module (src/upi-collect.ts): the paid QR becomes a verified payment reference.
  collect?: { order(id: string): Promise<OrderView & { number?: string } | null>;
    applyVerified(e: { eventId: string; orderId: string; amountMinor: number; paymentId: string }): Promise<Applied> };
};
export class UpiRefusal extends Error {
  readonly status: number;
  constructor(code: string, status: number) { super(code); this.status = status; }
}

export function memoryUpiLinks(): UpiLinkStore & { links: Map<string, UpiLink> } {
  const links = new Map<string, UpiLink>();
  return {
    links,
    async get(id) { const l = links.get(id); return l ? { ...l } : null; },
    async insert(link) { if (links.has(link.orderId)) return 'exists'; links.set(link.orderId, { ...link }); return 'saved'; },
    async markPaid(id, set) { const l = links.get(id); if (!l || l.status !== 'open') return false; links.set(id, { ...l, ...set, status: 'paid' }); return true; },
    async open(limit) { return [...links.values()].filter(l => l.status === 'open').slice(0, limit).map(l => ({ ...l })); },
  };
}
export async function mongoUpiLinks(db: Db): Promise<UpiLinkStore> {
  const c = db.collection<UpiLink>('upi_links');
  await Promise.all([c.createIndex({ orderId: 1 }, { unique: true }), c.createIndex({ qrId: 1 }, { unique: true }), c.createIndex({ status: 1, closeBy: 1 })]);
  const hidden = { projection: { _id: 0 } };
  return {
    get: id => c.findOne({ orderId: id }, hidden),
    async insert(link) {
      try { await c.insertOne({ ...link }, { forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return 'exists'; throw error; }
    },
    async markPaid(id, set) { return (await c.updateOne({ orderId: id, status: 'open' }, { $set: { ...set, status: 'paid' } })).modifiedCount === 1; },
    open: limit => c.find({ status: 'open' }, hidden).sort({ closeBy: 1 }).limit(limit).toArray(),
  };
}

// Development only: merchant test credentials per temple from a JSON file (array of UpiMerchant without institution resolution needs).
export function merchantsFromFile(path: string, production: boolean): UpiMerchants {
  if (production) throw new Error('UPI merchant file is development-only');
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(raw)) throw new Error('UPI merchant file must be an array');
  return staticMerchants(raw.map(m => {
    const v = m as Record<string, unknown>;
    for (const k of ['institution', 'registryCode', 'keyId', 'keySecret', 'webhookSecret']) if (typeof v[k] !== 'string' || !(v[k] as string)) throw new Error('UPI merchant ' + k + ' missing');
    if (v.provider !== 'razorpay') throw new Error('Unsupported UPI provider');
    if (!(v.keyId as string).startsWith('rzp_test_')) throw new Error('Only Razorpay TEST keys are accepted in this build');
    return v as unknown as UpiMerchant;
  }));
}
export function staticMerchants(list: UpiMerchant[]): UpiMerchants {
  const byInstitution = new Map(list.map(m => [m.institution, m])), byCode = new Map(list.map(m => [m.registryCode, m]));
  if (byInstitution.size !== list.length || byCode.size !== list.length) throw new Error('One merchant per temple');
  return { forTemple: async i => byInstitution.get(i) ?? null, byCode: async c => byCode.get(c) ?? null };
}

const MIN_QR_MS = 3 * 60_000, MAX_QR_MS = 2 * 60 * 60_000;   // gateway: close_by at least 2 minutes ahead, at most 2 hours

export function makeUpiPayments(o: { gateway: UpiGateway; merchants: UpiMerchants; links: UpiLinkStore; targets: UpiTargets; record(e: EvidenceInput): Promise<void>;
  clock?: () => Date; production?: boolean;
  // Development only: pays an open QR on the test stand-in gateway and returns the signed webhook it would send (dev/demo.ts).
  simulatePay?: (link: UpiLink, merchant: UpiMerchant) => Promise<{ raw: string; headers: Record<string, string> }> }) {
  const clock = o.clock ?? (() => new Date());
  const source = 'payment:' + o.gateway.provider;
  const ev = (action: string, outcome: EvidenceInput['outcome'], place: { institution?: string; jurisdiction?: string } | null, record: string | undefined,
    detail: EvidenceInput['detail'], reason?: string, actor = source): EvidenceInput => ({
    actor, actorType: actor === source ? 'service' : 'person', action, outcome, at: clock(), policyVersion, institution: place?.institution, jurisdiction: place?.jurisdiction,
    record, detail, ...(reason ? { reason } : {}) });
  async function refuse(code: string, status: number, e: EvidenceInput): Promise<never> {
    await o.record({ ...e, outcome: 'denied', reason: code });
    throw new UpiRefusal(code, status);
  }
  async function orderOf(kind: UpiOrderKind, id: string): Promise<OrderView | null> {
    const t = kind === 'ticketing' ? o.targets.ticketing : kind === 'collect' ? o.targets.collect : o.targets.hospitality;
    return t ? t.order(id) : null;
  }
  // Canonical body for one captured payment: the webhook, its retries and the poll all apply exactly this, under one event id.
  const canonical = (p: UpiPayment, orderId: string) => JSON.stringify({ provider: o.gateway.provider, paymentId: p.paymentId, orderId, amountMinor: p.amountMinor, currency: p.currency, status: 'captured' });

  async function applyCapture(link: UpiLink, p: UpiPayment, via: 'webhook' | 'poll'): Promise<Applied> {
    const eventId = 'rzp_' + p.paymentId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 56);
    const raw = canonical(p, link.orderId);
    const result = link.kind === 'ticketing'
      ? await o.targets.ticketing!.applyVerified(raw, { eventId, orderId: link.orderId, temple: link.registryCode, amountMinor: p.amountMinor, currency: p.currency, status: 'captured' }, source)
      : link.kind === 'collect' ? await o.targets.collect!.applyVerified({ eventId, orderId: link.orderId, amountMinor: p.amountMinor, paymentId: p.paymentId })
      : await o.targets.hospitality!.applyVerified(raw, { eventId, orderId: link.orderId, amountMinor: p.amountMinor, status: 'captured', providerRef: p.paymentId.slice(0, 64) });
    const outcome = String(result.body.outcome ?? result.body.error ?? result.status);
    await o.links.markPaid(link.orderId, { paymentId: p.paymentId, paidAt: clock().toISOString(), outcome });
    await o.record(ev('upi.payment.apply', result.status < 300 ? 'allowed' : 'denied', link, link.orderId,
      { kind: link.kind, via, amountMinor: p.amountMinor, outcome, replayed: !!result.body.replayed }, result.status < 300 ? undefined : outcome));
    return result;
  }

  return {
    enabled: !o.production,
    // Start (or show again) the UPI QR for one open order. The caller has authorized the staff member or devotee for this order.
    async startQr(r: { kind: UpiOrderKind; orderId: string; by: string; synthetic?: boolean }) {
      const base = ev('upi.qr.start', 'allowed', null, r.orderId, { kind: r.kind }, undefined, r.by);
      if (o.production) return refuse('upi_not_activated', 409, base);
      const order = await orderOf(r.kind, r.orderId);
      if (!order) return refuse('order_not_found', 404, base);
      const place = { institution: order.institution, jurisdiction: order.jurisdiction };
      const placed = { ...base, institution: order.institution, jurisdiction: order.jurisdiction };
      const existing = await o.links.get(order.id);
      if (existing) {
        await o.record({ ...placed, detail: { kind: r.kind, qr: existing.qrId, replay: true, status: existing.status } });
        return existing;
      }
      if (order.status !== 'pending') return refuse('order_not_pending', 409, placed);
      if (!(order.amountMinor > 0)) return refuse('order_not_payable', 409, placed);
      const merchant = await o.merchants.forTemple(order.institution);
      if (!merchant) return refuse('upi_merchant_not_configured', 409, placed);
      const now = clock();
      const closeBy = new Date(Math.min(Date.parse(order.expiresAt), now.getTime() + MAX_QR_MS));
      if (closeBy.getTime() - now.getTime() < MIN_QR_MS) return refuse('order_expiring', 409, placed);
      const registryCode = merchant.registryCode;
      const description = r.kind === 'ticketing' ? 'Temple ticket ' + (await o.targets.ticketing!.service(order.id))
        : r.kind === 'collect' ? 'Temple payment ' + ((order as { number?: string }).number ?? '') : 'Temple booking ' + ((order as { number?: string }).number ?? '');
      let qr;
      try { qr = await o.gateway.createQr(merchant, { amountMinor: order.amountMinor, closeBy, description, notes: { mp_order: order.id, mp_kind: r.kind, mp_temple: registryCode } }); }
      catch (error) { return refuse(error instanceof GatewayError ? error.code : 'gateway_error', 502, placed); }
      const link: UpiLink = { orderId: order.id, kind: r.kind, institution: order.institution, ...(order.jurisdiction ? { jurisdiction: order.jurisdiction } : {}), registryCode,
        provider: merchant.provider, qrId: qr.qrId, imageUrl: qr.imageUrl, amountMinor: order.amountMinor, closeBy: qr.closeBy, createdAt: now.toISOString(), createdBy: r.by,
        status: 'open', ...(order.synthetic || r.synthetic ? { synthetic: true } : {}) };
      if (await o.links.insert(link) === 'exists') {
        // Lost a race with another start for the same order: keep the first QR, close ours.
        await o.gateway.closeQr(merchant, qr.qrId).catch(() => undefined);
        return (await o.links.get(order.id))!;
      }
      await o.record(ev('upi.qr.start', 'allowed', place, order.id, { kind: r.kind, qr: qr.qrId, amountMinor: order.amountMinor, closeBy: qr.closeBy }, undefined, r.by));
      return link;
    },
    link: (orderId: string) => o.links.get(orderId),
    // The QR picture of an open link (the caller has already checked the order belongs to the person's temple).
    async qrImage(orderId: string) {
      const link = await o.links.get(orderId);
      if (!link || link.status !== 'open') return null;
      return o.gateway.qrImage(link.imageUrl).catch(() => null);
    },
    // Ask the gateway now whether this one QR was paid (the counter's "Check payment"; webhooks and the sweep do the same).
    async checkOne(orderId: string) {
      const link = await o.links.get(orderId);
      if (!link || link.status !== 'open') return { status: link?.status ?? 'none' };
      const merchant = await o.merchants.forTemple(link.institution);
      if (!merchant) return { status: 'open' };
      let payments: UpiPayment[];
      try { payments = await o.gateway.qrPayments(merchant, link.qrId); } catch { return { status: 'open', error: 'gateway_unreachable' }; }
      const paid = payments.find(p => p.status === 'captured');
      if (!paid) return { status: 'open' };
      await applyCapture(link, paid, 'poll');
      return { status: 'paid' };
    },
    simulator: !!o.simulatePay && !o.production,
    // Development only: "the devotee pays" on the stand-in gateway; the payment then arrives through the normal signed webhook.
    async simulate(orderId: string) {
      if (!o.simulatePay || o.production) return { status: 'not_available' };
      const link = await o.links.get(orderId);
      if (!link || link.status !== 'open') return { status: link?.status ?? 'none' };
      const merchant = await o.merchants.forTemple(link.institution);
      if (!merchant) return { status: 'open' };
      const w = await o.simulatePay(link, merchant);
      const r = await this.webhook(link.registryCode, w.raw, w.headers);
      return { status: r.status === 200 ? 'paid' : 'open' };
    },
    // Whether this temple can take UPI now (an approved set-up exists).
    async available(institution: string) { return !o.production && !!await o.merchants.forTemple(institution); },

    // Gateway webhook for one temple (server to server). Always answers 2xx for an authentic event it has recorded, so the gateway stops retrying.
    async webhook(registryCode: string, raw: string, headers: Record<string, string | string[] | undefined>): Promise<{ status: number; body: Record<string, unknown> }> {
      if (o.production) return { status: 404, body: { error: 'not_found' } };
      const merchant = await o.merchants.byCode(registryCode);
      if (!merchant) { await o.record(ev('upi.webhook', 'denied', null, undefined, { registryCode: registryCode.slice(0, 40) }, 'merchant_not_found')); return { status: 404, body: { error: 'not_found' } }; }
      const place = { institution: merchant.institution };
      const v = o.gateway.verifyWebhook(merchant, raw, headers);
      if ('invalid' in v) { await o.record(ev('upi.webhook', 'denied', place, undefined, { bytes: raw.length }, v.invalid)); return { status: v.invalid === 'signature_invalid' ? 401 : 400, body: { error: v.invalid } }; }
      if (v.kind === 'ignored') { await o.record(ev('upi.webhook', 'allowed', place, undefined, { event: v.event, ignored: true })); return { status: 200, body: { outcome: 'ignored' } }; }
      if (v.kind === 'refund') {
        await o.record(ev('upi.refund.webhook', v.status === 'failed' ? 'denied' : 'allowed', place, v.paymentId, { refund: v.refundId, amountMinor: v.amountMinor, status: v.status },
          v.status === 'failed' ? 'gateway_refund_failed' : undefined));
        return { status: 200, body: { outcome: 'refund_' + v.status } };
      }
      if (v.kind === 'payment_failed') {
        // One failed UPI attempt does not end the order: the devotee can pay again until the QR closes; expiry releases the hold as before.
        await o.record(ev('upi.payment.failed', 'allowed', place, v.notes.mp_order, { amountMinor: v.amountMinor }));
        return { status: 200, body: { outcome: 'failure_recorded' } };
      }
      const orderId = v.notes.mp_order;
      if (v.notes.mp_temple !== registryCode || !orderId) {
        await o.record(ev('upi.webhook', 'denied', place, orderId, { source: v.source }, 'temple_mismatch'));
        return { status: 200, body: { outcome: 'rejected', reason: 'temple_mismatch' } };
      }
      const link = await o.links.get(orderId);
      if (!link || link.institution !== merchant.institution || (v.source === 'qr' && link.qrId !== v.sourceId) || link.kind !== v.notes.mp_kind) {
        await o.record(ev('upi.webhook', 'denied', place, orderId, { source: v.source }, 'link_mismatch'));
        return { status: 200, body: { outcome: 'rejected', reason: 'link_mismatch' } };
      }
      if (v.payment.status !== 'captured') { await o.record(ev('upi.webhook', 'allowed', place, orderId, { paymentStatus: v.payment.status, ignored: true })); return { status: 200, body: { outcome: 'not_captured' } }; }
      const result = await applyCapture(link, v.payment, 'webhook');
      return { status: 200, body: { outcome: result.body.outcome ?? result.body.error, replayed: !!result.body.replayed } };
    },

    // Sweep: ask the gateway about open QR codes whose webhook has not arrived, and apply captured payments the same way.
    async pollOpen(limit = 200) {
      let applied = 0, checked = 0, errors = 0;
      for (const link of await o.links.open(limit)) {
        const merchant = await o.merchants.forTemple(link.institution);
        if (!merchant) continue;
        checked++;
        let payments: UpiPayment[];
        try { payments = await o.gateway.qrPayments(merchant, link.qrId); } catch { errors++; continue; }
        const paid = payments.find(p => p.status === 'captured');
        if (paid) { await applyCapture(link, paid, 'poll'); applied++; }
      }
      return { checked, applied, errors };
    },

    // Refunds through the gateway for orders paid by UPI here; anything else goes to the fallback provider (the existing local provider).
    refundProvider(fallback: RefundProvider): RefundProvider {
      return {
        async refund(req: RefundRequest): Promise<RefundResult> {
          const link = await o.links.get(req.orderId);
          if (!link?.paymentId) return fallback.refund(req);
          const merchant = await o.merchants.forTemple(link.institution);
          if (!merchant || link.institution !== req.institution) return { status: 'declined', error: 'upi_merchant_not_configured' };
          let r;
          try { r = await o.gateway.refund(merchant, { paymentId: link.paymentId, amountMinor: req.amountMinor, key: req.key }); }
          catch (error) {
            // Unknown outcome (timeout): thrown, so the caller records refund_failed and a retry with the same key finds the gateway's refund.
            if (error instanceof GatewayError && (error.status ?? 0) >= 400 && (error.status ?? 0) < 500) return { status: 'declined', error: error.code };
            throw error;
          }
          await o.record(ev('upi.refund', r.status === 'failed' ? 'denied' : 'allowed', link, link.orderId, { refund: r.refundId, amountMinor: r.amountMinor, status: r.status }));
          // 'pending' is accepted by the gateway and settles to the devotee's account later; a later refund.failed webhook is evidenced.
          return r.status === 'failed' ? { status: 'declined', error: 'gateway_refund_failed' } : { status: 'refunded', providerRef: r.refundId };
        },
      };
    },
  };
}
export type UpiPayments = ReturnType<typeof makeUpiPayments>;
