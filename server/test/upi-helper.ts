// Tests at temple A (which has a synthetic UPI set-up in the demo): take a UPI payment the way a counter does (src/upi-collect.ts):
// a QR for the amount, the test gateway pays it, and the verified reference comes back for the form.
import assert from 'node:assert/strict';

type H = { request(url: string, cookie?: string, body?: object): Promise<{ status: number; text: string; json(): any }> };
export async function upiPaid(h: H, session: string, rupees: string | number, purpose = 'other'): Promise<string> {
  const started = await h.request('/v1/upi/collect', session, { amount: String(rupees), purpose });
  assert.equal(started.status, 201, started.text);
  const paid = await h.request('/v1/upi/collect/simulate', session, { collection: started.json().collection.id });
  assert.equal(paid.json().collection?.status, 'paid', paid.text);
  return paid.json().collection.reference as string;
}
