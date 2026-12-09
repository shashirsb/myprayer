// JSON endpoints for module 10 devotee support (pre-GCP batch 5: M10-01 … M10-04). Filled in with src/grievance-support.ts.
import type { HospitalityServices } from './hospitality-services.ts';
import { receiptVerifyPath } from './estate-revenue.ts';
import { escapeHtml } from './drawer.ts';
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Record<string, unknown>) => Promise<Reply>;
export const supportRoutes: Record<string, Handler> = {};
export async function supportReads(_h: HospitalityServices, _session: string, _path: string, _q: URLSearchParams): Promise<object | null> { return null; }
export const supportPublicPath = (_path: string) => false;
export async function supportPublicPost(_h: HospitalityServices, _path: string, _body: Record<string, unknown>, _ctx: { address: string }): Promise<Reply> { return { status: 404, body: { error: 'not_found' } }; }
const e = escapeHtml;
const shell = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title>`
  + `<link rel="stylesheet" href="/public/grievance.css"></head><body><main><h1>${e(title)}</h1>${body}</main></body></html>`;
// Public pages: rent receipt verification (M09-03).
export async function batch5PublicPage(h: HospitalityServices, path: string, q: URLSearchParams): Promise<{ status: number; type: string; body: string } | null> {
  if (path === receiptVerifyPath) {
    const v = await h.estateRevenue.verifyPublic({ r: q.get('r'), t: q.get('t') });
    const body = v.valid
      ? `<p data-receipt-verified="${e(v.receipt)}" role="status"><strong>Genuine receipt.</strong> This rent receipt is in the temple's records.</p><dl><dt>Temple</dt><dd>${e(v.temple)}</dd><dt>Receipt</dt><dd>${e(v.receipt)}</dd>`
        + `<dt>Amount</dt><dd>${e(v.amount)}</dd><dt>Period</dt><dd>${e(v.period)}</dd><dt>Received on</dt><dd>${e(v.receivedOn)}</dd><dt>How</dt><dd>${e(v.mode)}</dd></dl>${v.synthetic ? '<p><strong>Synthetic demo record: not a real receipt.</strong></p>' : ''}`
      : `<p data-receipt-verified="no" role="status"><strong>Not verified.</strong> No receipt with this number and code is in the temple's records. Please contact the temple office.</p>`;
    return { status: v.valid ? 200 : 404, type: 'text/html; charset=utf-8', body: shell('Rent receipt verification', body) };
  }
  if (path === '/v1/public/estate/receipts/verify') {
    const v = await h.estateRevenue.verifyPublic({ r: q.get('r'), t: q.get('t') });
    return { status: v.valid ? 200 : 404, type: 'application/json; charset=utf-8', body: JSON.stringify(v) };
  }
  return null;
}
