// JSON endpoints for module 10 devotee support (pre-GCP batch 5: M10-01 … M10-04). Filled in with src/grievance-support.ts.
import type { HospitalityServices } from './hospitality-services.ts';
import { receiptVerifyPath } from './estate-revenue.ts';
import { escapeHtml } from './drawer.ts';
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Record<string, unknown>) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const made = (r: { replayed?: boolean }, drawerUrl: string, body: Record<string, unknown>) => ok(r.replayed === false ? 201 : 200, { ...body, drawerUrl });
export const supportUrl = '/temple/grievances/support';
export const supportRecordUrl = (id: string) => supportUrl + '/' + encodeURIComponent(id);
const caseUrl = (id: string) => '/temple/grievances/cases/' + encodeURIComponent(id);
const id = (x: unknown) => (x as { id: string }).id;

// Staff actions (session). Each service call authorizes on the record's own temple and writes its evidence.
export const supportRoutes: Record<string, Handler> = {
  // M10-01 lost property and persons
  '/v1/grievances/support/found-items': async (h, s, b) => { const r = await h.support.recordFoundItem(s, b); return made(r, supportRecordUrl(id(r.item)), r); },
  '/v1/grievances/support/found-items/claim': async (h, s, b) => { const r = await h.support.claimItem(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.item.id) }); },
  '/v1/grievances/support/found-items/release': async (h, s, b) => { const r = await h.support.releaseItem(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.item.id) }); },
  '/v1/grievances/support/found-items/dispose': async (h, s, b) => { const r = await h.support.disposeItem(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.item.id) }); },
  '/v1/grievances/support/lost-reports': async (h, s, b) => { const r = await h.support.recordLostReport(s, b); return made(r, supportRecordUrl(id(r.report)), r); },
  '/v1/grievances/support/lost-reports/match': async (h, s, b) => { const r = await h.support.matchLostReport(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.report.id) }); },
  '/v1/grievances/support/missing': async (h, s, b) => { const r = await h.support.reportMissing(s, b); return made(r, supportRecordUrl(id(r.report)), r); },
  '/v1/grievances/support/missing/found': async (h, s, b) => { const r = await h.support.missingFound(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.report.id) }); },
  '/v1/grievances/support/missing/reunite': async (h, s, b) => { const r = await h.support.reunite(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.report.id) }); },
  '/v1/grievances/support/missing/close': async (h, s, b) => { const r = await h.support.closeMissing(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.report.id) }); },
  // M10-02 attachments, appeals, exports, abuse controls
  '/v1/grievances/support/attachments': async (h, s, b) => { const r = await h.support.attachForDevotee(s, b); return made(r, caseUrl(String(b.case)), r); },
  '/v1/grievances/support/appeals': async (h, s, b) => { const r = await h.support.appealForDevotee(s, b); return made(r, caseUrl(r.case.id), r); },
  '/v1/grievances/support/exports': async (h, s, b) => { const r = await h.support.requestExport(s, b); return made(r, supportRecordUrl(id(r.export)), r); },
  '/v1/grievances/support/exports/decide': async (h, s, b) => { const r = await h.support.decideExport(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.export.id) }); },
  '/v1/grievances/support/blocks': async (h, s, b) => { const r = await h.support.proposeBlock(s, b); return made(r, supportRecordUrl(id(r.block)), r); },
  '/v1/grievances/support/blocks/decide': async (h, s, b) => { const r = await h.support.decideBlock(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.block.id) }); },
  // M10-03/04 helpline callbacks and assisted recovery
  '/v1/grievances/support/callbacks/close': async (h, s, b) => { const r = await h.support.closeCallback(s, b); return ok(200, { ...r, drawerUrl: supportRecordUrl(r.callback.id) }); },
  '/v1/grievances/support/recovery': async (h, s, b) => ok(200, { ...await h.support.assistedRecovery(s, b), drawerUrl: caseUrl(String(b.case)) }),
  '/v1/grievances/support/recovery/verify': async (h, s, b) => ok(200, { ...await h.support.assistedRecoveryVerify(s, b), drawerUrl: caseUrl(String(b.case)) }),
};

export type FileReply = { __file: { name: string; contentType: string; content: Buffer } };
export async function supportReads(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<object | FileReply | null> {
  if (path === '/v1/grievances/support') return h.support.overview(session);
  if (path === '/v1/grievances/support/record') return h.support.record(session, q.get('id') ?? '');
  if (path === '/v1/grievances/support/case') return h.support.forCase(session, q.get('id') ?? '');
  if (path === '/v1/grievances/support/callback-number') return h.support.callbackNumber(session, q.get('id') ?? '');
  if (path === '/v1/grievances/support/attachment') return { __file: await h.support.attachmentContent(session, q.get('id') ?? '') };
  if (path === '/v1/grievances/support/export') return { __file: await h.support.exportFile(session, q.get('id') ?? '') };
  return null;
}

// Public (anonymous) devotee support: /v1/public/temples/<code>/grievances/{attachments,appeal,feedback,code,code/verify,ivr}.
const publicPattern = /^\/v1\/public\/temples\/([^/]+)\/grievances\/(attachments|appeal|feedback|code|code\/verify|ivr)$/;
export const supportPublicPath = (path: string) => publicPattern.test(path);
export async function supportPublicPost(h: HospitalityServices, path: string, body: Record<string, unknown>, _ctx: { address: string }): Promise<Reply> {
  const [, rawCode, what] = publicPattern.exec(path)!;
  const code = decodeURIComponent(rawCode);
  if (what === 'attachments') { const r = await h.support.attachPublic(code, body); return ok(r.replayed ? 200 : 201, r); }
  if (what === 'appeal') { const r = await h.support.appealPublic(code, body); return ok(r.replayed ? 200 : 201, r); }
  if (what === 'feedback') return ok(201, await h.support.feedbackPublic(code, body));
  if (what === 'code') return ok(200, await h.support.requestCode(code, body));
  if (what === 'code/verify') return ok(200, await h.support.verifyCode(code, body) as Record<string, unknown>);
  return ok(200, await h.support.ivr(code, body));
}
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
