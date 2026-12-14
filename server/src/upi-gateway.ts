// UPI gateway adapters (shared UPI layer, step 1). A gateway is reached only with ONE temple's own merchant credentials: each temple is its own
// merchant and settles into its own bank account (decided by the owner, 2026-12-14: the law does not allow central collection). Nothing here
// holds money or picks a temple: src/upi-payments.ts resolves the temple's merchant and calls the adapter.
//
// Only Razorpay is implemented, against its documented REST API (orders, single-use UPI QR codes, refunds) and webhook format (HMAC-SHA256 hex of
// the raw body with the merchant's webhook secret in X-Razorpay-Signature, unique X-Razorpay-Event-Id). The gateway is not chosen: this is the
// first adapter, written so a second (Cashfree, PhonePe, a bank) is another implementation of UpiGateway. The base URL is configurable so the
// local fake (dev/fake-razorpay.ts) can stand in for development and CI; no live key is used anywhere in this build.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

// One temple's merchant account at a gateway. Secrets come from the deployment's secret store, never from a request or the database.
export type UpiMerchant = { institution: string; registryCode: string; provider: 'razorpay'; keyId: string; keySecret: string; webhookSecret: string; baseUrl?: string };

// What MyPrayer puts on a gateway object so a signed webhook names the MyPrayer order it pays (notes are echoed back by the gateway).
export type UpiNotes = { mp_order: string; mp_kind: UpiOrderKind; mp_temple: string };
export type UpiOrderKind = 'ticketing' | 'hospitality' | 'collect';

export type UpiQr = { qrId: string; imageUrl: string; amountMinor: number; closeBy: string; status: 'active' | 'closed' };
export type UpiPayment = { paymentId: string; amountMinor: number; currency: string; status: 'captured' | 'authorized' | 'failed' | 'refunded' | 'created'; method?: string; notes: Partial<UpiNotes> };
export type UpiRefund = { refundId: string; amountMinor: number; status: 'processed' | 'pending' | 'failed'; receipt?: string };

// A verified webhook, reduced to what MyPrayer acts on. Anything else is 'ignored' (recorded, never applied).
export type UpiWebhook =
  | { kind: 'credited'; eventId: string; payment: UpiPayment; notes: Partial<UpiNotes>; source: 'qr' | 'order'; sourceId: string }
  | { kind: 'payment_failed'; eventId: string; paymentId: string; amountMinor: number; notes: Partial<UpiNotes> }
  | { kind: 'refund'; eventId: string; refundId: string; paymentId: string; amountMinor: number; status: UpiRefund['status']; receipt?: string }
  | { kind: 'ignored'; eventId: string; event: string };

export class GatewayError extends Error {
  readonly code: string; readonly status?: number; readonly detail?: string;
  // detail: the gateway's own error description (no secrets), kept for evidence and diagnosis.
  constructor(code: string, status?: number, detail?: string) { super(code); this.code = code; this.status = status; this.detail = detail; }
}

export interface UpiGateway {
  readonly provider: UpiMerchant['provider'];
  // A single-use, fixed-amount UPI QR code for one MyPrayer order (counter screen or devotee page).
  createQr(m: UpiMerchant, r: { amountMinor: number; closeBy: Date; description: string; notes: UpiNotes }): Promise<UpiQr>;
  closeQr(m: UpiMerchant, qrId: string): Promise<void>;
  qrPayments(m: UpiMerchant, qrId: string): Promise<UpiPayment[]>;
  // Refund with our own idempotency key as the gateway receipt; looks for an earlier refund with that receipt first.
  refund(m: UpiMerchant, r: { paymentId: string; amountMinor: number; key: string }): Promise<UpiRefund>;
  verifyWebhook(m: UpiMerchant, raw: string, headers: Record<string, string | string[] | undefined>): UpiWebhook | { invalid: 'signature_invalid' | 'invalid_webhook' };
  // The QR picture for the counter or devotee screen, fetched by the server (pages only load images from MyPrayer itself).
  qrImage(imageUrl: string): Promise<{ type: string; body: Buffer }>;
}
// Only the gateway's own image hosts, over https (the URL comes from the gateway, never from a user).
const imageHost = (u: URL) => u.protocol === 'https:' && (u.hostname === 'rzp.io' || u.hostname === 'razorpay.com' || u.hostname.endsWith('.razorpay.com'));

const header = (h: Record<string, string | string[] | undefined>, name: string) => { const v = h[name]; return typeof v === 'string' ? v : undefined; };
const obj = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
const str = (v: unknown, max = 128) => typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;
const int = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
// A gateway receipt is at most 40 characters; our keys can be longer, so a long key is replaced by a stable digest of it.
export const receiptFor = (key: string) => key.length <= 40 && /^[A-Za-z0-9|_:-]+$/.test(key) ? key : 'mp_' + createHash('sha256').update(key).digest('hex').slice(0, 37);
export const signRazorpayWebhook = (secret: string, raw: string) => createHmac('sha256', secret).update(raw).digest('hex');

function notesOf(v: unknown): Partial<UpiNotes> {
  const n = obj(v) ?? {};
  const kind = n.mp_kind === 'ticketing' || n.mp_kind === 'hospitality' || n.mp_kind === 'collect' ? n.mp_kind : undefined;
  return { ...(str(n.mp_order, 64) ? { mp_order: n.mp_order as string } : {}), ...(kind ? { mp_kind: kind } : {}), ...(str(n.mp_temple, 64) ? { mp_temple: n.mp_temple as string } : {}) };
}
function paymentOf(v: unknown): UpiPayment | null {
  const p = obj(v);
  const paymentId = str(p?.id, 64), amountMinor = int(p?.amount), currency = str(p?.currency, 3);
  const status = p?.status === 'captured' || p?.status === 'authorized' || p?.status === 'failed' || p?.status === 'refunded' || p?.status === 'created' ? p.status : null;
  if (!p || !paymentId || amountMinor === undefined || !currency || !status) return null;
  return { paymentId, amountMinor, currency, status, ...(str(p.method, 32) ? { method: p.method as string } : {}), notes: notesOf(p.notes) };
}

export function razorpayGateway(options: { fetch?: typeof fetch; timeoutMs?: number } = {}): UpiGateway {
  const doFetch = options.fetch ?? fetch;
  async function call(m: UpiMerchant, method: 'GET' | 'POST', path: string, body?: object): Promise<Record<string, unknown>> {
    const base = new URL(m.baseUrl ?? 'https://api.razorpay.com/');
    if (base.protocol !== 'https:' && !(base.protocol === 'http:' && (base.hostname === '127.0.0.1' || base.hostname === 'localhost'))) throw new GatewayError('gateway_url_not_https');
    let response: Response;
    try {
      response = await doFetch(new URL(path, base), { method, redirect: 'error', signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        headers: { authorization: 'Basic ' + Buffer.from(m.keyId + ':' + m.keySecret).toString('base64'), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
    } catch { throw new GatewayError('gateway_unreachable'); }
    let result: unknown = null;
    try { result = await response.json(); } catch { /* checked below */ }
    if (response.status === 401) throw new GatewayError('gateway_auth_failed', 401);
    if (!response.ok) {
      const description = str(obj(obj(result)?.error)?.description, 200) ?? '';
      throw new GatewayError(/duplicate receipt/i.test(description) ? 'duplicate_receipt' : 'gateway_error', response.status, description || undefined);
    }
    const value = obj(result);
    if (!value) throw new GatewayError('gateway_invalid_response');
    return value;
  }
  const refundOf = (v: unknown): UpiRefund | null => {
    const r = obj(v);
    const refundId = str(r?.id, 64), amountMinor = int(r?.amount);
    const status = r?.status === 'processed' || r?.status === 'pending' || r?.status === 'failed' ? r.status : null;
    return r && refundId && amountMinor !== undefined && status ? { refundId, amountMinor, status, ...(str(r.receipt, 40) ? { receipt: r.receipt as string } : {}) } : null;
  };

  return {
    provider: 'razorpay',
    async qrImage(imageUrl) {
      let u: URL;
      try { u = new URL(imageUrl); } catch { throw new GatewayError('gateway_image_url_invalid'); }
      if (!imageHost(u)) throw new GatewayError('gateway_image_url_invalid');
      let response: Response;
      try { response = await doFetch(u, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) }); }
      catch { throw new GatewayError('gateway_unreachable'); }
      if (response.url && !imageHost(new URL(response.url))) throw new GatewayError('gateway_image_url_invalid');
      const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
      if (!response.ok || !['image/png', 'image/jpeg', 'image/svg+xml'].includes(type)) throw new GatewayError('gateway_image_unavailable', response.status);
      const body = Buffer.from(await response.arrayBuffer());
      if (body.length > 1_000_000) throw new GatewayError('gateway_image_unavailable');
      return { type, body };
    },
    async createQr(m, r) {
      // Razorpay: single_use needs fixed_amount; close_by at least 2 minutes ahead (capped at 2 hours by the gateway).
      const closeBy = Math.floor(r.closeBy.getTime() / 1000);
      const q = await call(m, 'POST', '/v1/payments/qr_codes', { type: 'upi_qr', name: r.description.slice(0, 60), usage: 'single_use', fixed_amount: true,
        payment_amount: r.amountMinor, description: r.description.slice(0, 120), close_by: closeBy, notes: r.notes });
      const qrId = str(q.id, 64), imageUrl = str(q.image_url, 512);
      if (!qrId || !imageUrl || int(q.payment_amount) !== r.amountMinor) throw new GatewayError('gateway_invalid_response');
      return { qrId, imageUrl, amountMinor: r.amountMinor, closeBy: new Date((int(q.close_by) ?? closeBy) * 1000).toISOString(), status: q.status === 'closed' ? 'closed' : 'active' };
    },
    async closeQr(m, qrId) {
      await call(m, 'POST', '/v1/payments/qr_codes/' + encodeURIComponent(qrId) + '/close');
    },
    async qrPayments(m, qrId) {
      const list = await call(m, 'GET', '/v1/payments/qr_codes/' + encodeURIComponent(qrId) + '/payments');
      return (Array.isArray(list.items) ? list.items : []).map(paymentOf).filter((p): p is UpiPayment => !!p);
    },
    async refund(m, r) {
      const receipt = receiptFor(r.key);
      const earlier = async () => {
        const list = await call(m, 'GET', '/v1/payments/' + encodeURIComponent(r.paymentId) + '/refunds');
        return (Array.isArray(list.items) ? list.items : []).map(refundOf).find(x => x?.receipt === receipt) ?? null;
      };
      const before = await earlier();
      if (before) return before;   // idempotent replay: never refunded twice
      try {
        const created = refundOf(await call(m, 'POST', '/v1/payments/' + encodeURIComponent(r.paymentId) + '/refund', { amount: r.amountMinor, speed: 'normal', receipt, notes: { mp_refund: receipt } }));
        if (!created) throw new GatewayError('gateway_invalid_response');
        return created;
      } catch (error) {
        // A refund that went through while its response was lost: the receipt is taken, so fetch it.
        if (error instanceof GatewayError && error.code === 'duplicate_receipt') { const again = await earlier(); if (again) return again; }
        throw error;
      }
    },
    verifyWebhook(m, raw, headers) {
      const given = header(headers, 'x-razorpay-signature') ?? '';
      const expected = Buffer.from(signRazorpayWebhook(m.webhookSecret, raw), 'hex');
      const got = /^[0-9a-f]{64}$/.test(given) ? Buffer.from(given, 'hex') : Buffer.alloc(0);
      if (got.length !== expected.length || !timingSafeEqual(got, expected)) return { invalid: 'signature_invalid' };
      const eventHeader = header(headers, 'x-razorpay-event-id');
      let body: Record<string, unknown> | null = null;
      try { body = obj(JSON.parse(raw)); } catch { /* invalid below */ }
      const event = str(body?.event, 64);
      if (!body || !event || !eventHeader || !/^[A-Za-z0-9_-]{6,56}$/.test(eventHeader)) return { invalid: 'invalid_webhook' };
      const eventId = 'rzp_' + eventHeader;
      const payload = obj(body.payload) ?? {};
      const payment = paymentOf(obj(payload.payment)?.entity);
      if (event === 'qr_code.credited') {
        const qr = obj(obj(payload.qr_code)?.entity);
        const qrId = str(qr?.id, 64);
        if (!payment || !qrId) return { invalid: 'invalid_webhook' };
        return { kind: 'credited', eventId, payment, notes: notesOf(qr!.notes), source: 'qr', sourceId: qrId };
      }
      if (event === 'order.paid') {
        const order = obj(obj(payload.order)?.entity);
        const orderId = str(order?.id, 64);
        if (!payment || !orderId) return { invalid: 'invalid_webhook' };
        return { kind: 'credited', eventId, payment, notes: notesOf(order!.notes), source: 'order', sourceId: orderId };
      }
      if (event === 'payment.failed') {
        if (!payment) return { invalid: 'invalid_webhook' };
        return { kind: 'payment_failed', eventId, paymentId: payment.paymentId, amountMinor: payment.amountMinor, notes: payment.notes };
      }
      if (event === 'refund.processed' || event === 'refund.failed') {
        const refund = refundOf(obj(obj(payload.refund)?.entity));
        const paymentId = str(obj(obj(payload.refund)?.entity)?.payment_id, 64);
        if (!refund || !paymentId) return { invalid: 'invalid_webhook' };
        return { kind: 'refund', eventId, refundId: refund.refundId, paymentId, amountMinor: refund.amountMinor, status: refund.status, ...(refund.receipt ? { receipt: refund.receipt } : {}) };
      }
      return { kind: 'ignored', eventId, event };
    },
  };
}
