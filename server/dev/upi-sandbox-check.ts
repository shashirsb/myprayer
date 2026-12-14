// Live check of the Razorpay adapter against the Razorpay TEST environment (no money moves). Run where api.razorpay.com is reachable:
//   RAZORPAY_TEST_KEY_ID=rzp_test_... RAZORPAY_TEST_KEY_SECRET=... node dev/upi-sandbox-check.ts
// It creates one single-use fixed-amount UPI QR for Rs 1, reads its payments, and closes it. QR codes are an on-demand Razorpay feature: if the
// create call is refused, ask Razorpay support to enable UPI QR codes on the test account. Webhooks need a public HTTPS URL and are not checked here.
import { razorpayGateway } from '../src/upi-gateway.ts';
import type { UpiMerchant } from '../src/upi-gateway.ts';

const keyId = process.env.RAZORPAY_TEST_KEY_ID ?? '', keySecret = process.env.RAZORPAY_TEST_KEY_SECRET ?? '';
if (!keyId.startsWith('rzp_test_') || !keySecret) { console.error('Set RAZORPAY_TEST_KEY_ID (rzp_test_...) and RAZORPAY_TEST_KEY_SECRET. Live keys are refused.'); process.exit(2); }
const m: UpiMerchant = { institution: 'sandbox', registryCode: 'TR-SANDBOX-000001', provider: 'razorpay', keyId, keySecret, webhookSecret: 'unused' };
const g = razorpayGateway();
const step = async <T>(name: string, f: () => Promise<T>) => {
  try { const v = await f(); console.log('ok   ' + name); return v; }
  catch (e) { console.log('FAIL ' + name + ': ' + ((e as { code?: string }).code ?? (e as Error).message) + ((e as { status?: number }).status ? ' (HTTP ' + (e as { status?: number }).status + ')' : '') + ((e as { detail?: string }).detail ? ': ' + (e as { detail?: string }).detail : '')); process.exit(1); }
};
const qr = await step('create single-use UPI QR for 100 paise', () => g.createQr(m, { amountMinor: 100, closeBy: new Date(Date.now() + 10 * 60_000), description: 'MyPrayer sandbox check',
  notes: { mp_order: '00000000-0000-4000-8000-000000000000', mp_kind: 'ticketing', mp_temple: m.registryCode } }));
console.log('     QR ' + qr.qrId + ' image ' + qr.imageUrl + ' closes ' + qr.closeBy);
const payments = await step('list payments of the QR', () => g.qrPayments(m, qr.qrId));
console.log('     payments so far: ' + payments.length);
await step('close the QR', () => g.closeQr(m, qr.qrId));
console.log('Sandbox check passed.');
