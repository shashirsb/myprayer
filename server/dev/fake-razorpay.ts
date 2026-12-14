// Development and CI stand-in for the Razorpay REST API and webhooks (no network, no money). It answers the calls src/upi-gateway.ts makes
// (QR codes, QR payments, refunds) as an in-process fetch, keeps one ledger per merchant key, and builds webhooks exactly as the gateway signs
// them (HMAC-SHA256 hex of the raw body with the merchant's webhook secret, unique X-Razorpay-Event-Id). Scripted faults: refund response lost
// after the refund was made, gateway down. It is not a conformance claim: the real sandbox check is dev/upi-sandbox-check.ts.
import { randomBytes } from 'node:crypto';
import { signRazorpayWebhook } from '../src/upi-gateway.ts';
import { qrSvg } from '../src/qr-image.ts';
import type { UpiMerchant } from '../src/upi-gateway.ts';

const id = (prefix: string) => prefix + '_' + randomBytes(7).toString('base64url').replace(/[^A-Za-z0-9]/g, 'x').slice(0, 14);
type Qr = { id: string; key: string; amount: number; notes: Record<string, string>; close_by: number; status: 'active' | 'closed'; payments: string[] };
type Payment = { id: string; key: string; amount: number; currency: 'INR'; status: 'captured' | 'failed'; method: 'upi'; notes: Record<string, string>; qr?: string };
type Refund = { id: string; payment_id: string; amount: number; receipt?: string; status: 'processed' };

export function fakeRazorpay(clock: () => Date = () => new Date()) {
  const qrs = new Map<string, Qr>(), payments = new Map<string, Payment>(), refunds = new Map<string, Refund>();
  const faults: ('down' | 'refund_lost')[] = [];
  const calls: string[] = [];
  const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const error = (status: number, description: string) => json(status, { error: { code: 'BAD_REQUEST_ERROR', description } });

  async function handle(url: URL, init: RequestInit): Promise<Response> {
    const auth = new Headers(init.headers).get('authorization') ?? '';
    const key = Buffer.from(auth.replace(/^Basic /, ''), 'base64').toString().split(':')[0];
    const method = init.method ?? 'GET';
    calls.push(method + ' ' + url.pathname);
    if (faults[0] === 'down') { faults.shift(); throw new TypeError('fetch failed'); }
    // The QR picture: a synthetic UPI intent that names no real payee (scanning it pays nobody).
    if (url.hostname === 'rzp.io' && method === 'GET') {
      const qr = qrs.get('qr_' + url.pathname.replace(/^\/i\//, ''));
      if (!qr) return new Response('not found', { status: 404 });
      const svg = qrSvg('upi://pay?pa=synthetic-test@invalid&pn=SYNTHETIC%20TEST%20ONLY&am=' + (qr.amount / 100).toFixed(2) + '&cu=INR&tn=' + qr.id, 'Synthetic test QR');
      return new Response(svg, { status: 200, headers: { 'content-type': 'image/svg+xml' } });
    }
    if (!key.startsWith('rzp_test_')) return error(401, 'The api key provided is invalid');
    const body = init.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    let m: RegExpMatchArray | null;
    if (method === 'POST' && url.pathname === '/v1/payments/qr_codes') {
      if (body.type !== 'upi_qr' || body.usage !== 'single_use' || body.fixed_amount !== true || typeof body.payment_amount !== 'number' || body.payment_amount < 1) return error(400, 'invalid qr request');
      const now = Math.floor(clock().getTime() / 1000), closeBy = Number(body.close_by);
      if (!(closeBy >= now + 120)) return error(400, 'close_by should be at least 2 minutes after current time');
      const qr: Qr = { id: id('qr'), key, amount: body.payment_amount, notes: body.notes as Record<string, string>, close_by: Math.min(closeBy, now + 7200), status: 'active', payments: [] };
      qrs.set(qr.id, qr);
      return json(200, { id: qr.id, entity: 'qr_code', usage: 'single_use', type: 'upi_qr', image_url: 'https://rzp.io/i/' + qr.id.slice(3), payment_amount: qr.amount,
        fixed_amount: true, status: 'active', close_by: qr.close_by, notes: qr.notes, payments_amount_received: 0, payments_count_received: 0 });
    }
    if ((m = url.pathname.match(/^\/v1\/payments\/qr_codes\/([^/]+)\/close$/)) && method === 'POST') {
      const qr = qrs.get(m[1]);
      if (!qr || qr.key !== key) return error(400, 'The id provided does not exist');
      qr.status = 'closed';
      return json(200, { id: qr.id, entity: 'qr_code', status: 'closed' });
    }
    if ((m = url.pathname.match(/^\/v1\/payments\/qr_codes\/([^/]+)\/payments$/)) && method === 'GET') {
      const qr = qrs.get(m[1]);
      if (!qr || qr.key !== key) return error(400, 'The id provided does not exist');
      const items = qr.payments.map(p => payments.get(p)!).map(p => ({ id: p.id, entity: 'payment', amount: p.amount, currency: p.currency, status: p.status, method: p.method, notes: p.notes }));
      return json(200, { entity: 'collection', count: items.length, items });
    }
    if ((m = url.pathname.match(/^\/v1\/payments\/([^/]+)\/refunds$/)) && method === 'GET') {
      const items = [...refunds.values()].filter(r => r.payment_id === m![1] && payments.get(r.payment_id)?.key === key).map(r => ({ entity: 'refund', currency: 'INR', ...r }));
      return json(200, { entity: 'collection', count: items.length, items });
    }
    if ((m = url.pathname.match(/^\/v1\/payments\/([^/]+)\/refund$/)) && method === 'POST') {
      const p = payments.get(m[1]);
      if (!p || p.key !== key || p.status !== 'captured') return error(400, 'The payment id provided does not exist or is not captured');
      const receipt = typeof body.receipt === 'string' ? body.receipt : undefined;
      if (receipt && [...refunds.values()].some(r => r.payment_id === p.id && r.receipt === receipt)) return error(400, 'Duplicate receipt found for this refund request');
      const already = [...refunds.values()].filter(r => r.payment_id === p.id).reduce((t, r) => t + r.amount, 0);
      const amount = typeof body.amount === 'number' ? body.amount : p.amount - already;
      if (amount < 1 || already + amount > p.amount) return error(400, 'The refund amount provided is greater than amount captured');
      const refund: Refund = { id: id('rfnd'), payment_id: p.id, amount, ...(receipt ? { receipt } : {}), status: 'processed' };
      refunds.set(refund.id, refund);
      if (faults[0] === 'refund_lost') { faults.shift(); throw new TypeError('fetch failed'); }
      return json(200, { entity: 'refund', currency: 'INR', ...refund });
    }
    return error(404, 'not found');
  }

  return {
    qrs, payments, refunds, calls,
    fault(f: 'down' | 'refund_lost') { faults.push(f); },
    fetch: (async (input: string | URL | Request, init: RequestInit = {}) => handle(new URL(input instanceof Request ? input.url : String(input)), init)) as typeof fetch,
    // The devotee pays a QR with a UPI app: the gateway records the payment and (unless told not to) emits the webhook to deliver.
    pay(merchant: UpiMerchant, qrId: string, opts: { amount?: number; outcome?: 'captured' | 'failed' } = {}) {
      const qr = qrs.get(qrId);
      if (!qr || qr.key !== merchant.keyId) throw new Error('unknown qr');
      const p: Payment = { id: id('pay'), key: qr.key, amount: opts.amount ?? qr.amount, currency: 'INR', status: opts.outcome ?? 'captured', method: 'upi', notes: {}, qr: qr.id };
      payments.set(p.id, p);
      qr.payments.push(p.id);
      if (p.status === 'captured') { qr.status = 'closed'; }
      const entity = { id: p.id, entity: 'payment', amount: p.amount, currency: 'INR', status: p.status, method: 'upi', vpa: 'success@razorpay', captured: p.status === 'captured', notes: p.notes };
      const event = p.status === 'captured'
        ? { entity: 'event', account_id: 'acc_FAKE', event: 'qr_code.credited', contains: ['payment', 'qr_code'], created_at: Math.floor(clock().getTime() / 1000),
          payload: { payment: { entity }, qr_code: { entity: { id: qr.id, entity: 'qr_code', status: qr.status, payment_amount: qr.amount, fixed_amount: true, notes: qr.notes } } } }
        : { entity: 'event', account_id: 'acc_FAKE', event: 'payment.failed', contains: ['payment'], created_at: Math.floor(clock().getTime() / 1000), payload: { payment: { entity } } };
      return { payment: p, ...webhook(merchant, event) };
    },
    webhook,
  };
  function webhook(merchant: UpiMerchant, event: object, eventId = id('evt').replace('evt_', 'E')) {
    const raw = JSON.stringify(event);
    return { raw, headers: { 'x-razorpay-signature': signRazorpayWebhook(merchant.webhookSecret, raw), 'x-razorpay-event-id': eventId, 'content-type': 'application/json' } as Record<string, string> };
  }
}
export type FakeRazorpay = ReturnType<typeof fakeRazorpay>;
