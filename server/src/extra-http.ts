// Routes added in pre-GCP batch 7, kept in one table so the shared router (src/http.ts) carries only small hooks: JSON writes (merged into the
// hospitality route table), JSON reads, temple and Ministry pages, and public pages. Every service authorizes; this file only maps paths.
import { assetLifecyclePage, lifecycleAssetUrl, lifecycleDisposalUrl, lifecycleSpareUrl, lifecycleTagUrl, lifecycleTransferUrl, lifecycleUrl, lifecycleValuationUrl, publicTagPage } from './assets-lifecycle-pages.ts';
import { workOrderUrl } from './assets-pages.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { qrSvg } from './qr-image.ts';
import { tagPublicUrl } from './assets-lifecycle-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
export type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;

export const extraRoutes: Record<string, Handler> = {
  // M08-01 valuation, depreciation, disposal and transfers.
  '/v1/assets/valuations': async (h, s, b) => { const r = await h.assetLifecycle.recordValuation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleValuationUrl(r.valuation.id) }); },
  '/v1/assets/valuations/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideValuation(s, b); return ok(200, { ...r, drawerUrl: lifecycleValuationUrl(r.valuation.id) }); },
  '/v1/assets/depreciation': async (h, s, b) => { const r = await h.assetLifecycle.runDepreciation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleUrl }); },
  '/v1/assets/disposals': async (h, s, b) => { const r = await h.assetLifecycle.proposeDisposal(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleDisposalUrl(r.disposal.id) }); },
  '/v1/assets/disposals/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideDisposal(s, b); return ok(200, { ...r, drawerUrl: lifecycleDisposalUrl(r.disposal.id) }); },
  '/v1/assets/transfers': async (h, s, b) => { const r = await h.assetLifecycle.proposeTransfer(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleTransferUrl(r.transfer.id) }); },
  '/v1/assets/transfers/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideTransfer(s, b); return ok(200, { ...r, drawerUrl: lifecycleTransferUrl(r.transfer.id) }); },
  '/v1/assets/transfers/receive': async (h, s, b) => { const r = await h.assetLifecycle.receiveTransfer(s, b); return ok(200, { ...r, drawerUrl: 'asset' in r && r.asset ? lifecycleAssetUrl(r.asset.id) : lifecycleTransferUrl(r.transfer.id) }); },
  // M08-02 preventive schedules and spares.
  '/v1/assets/schedules': async (h, s, b) => { const r = await h.assetLifecycle.createSchedule(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleUrl }); },
  '/v1/assets/schedules/state': async (h, s, b) => { const r = await h.assetLifecycle.setSchedule(s, b); return ok(200, { ...r, drawerUrl: lifecycleUrl }); },
  '/v1/assets/schedules/generate': async (h, s) => { const r = await h.assetLifecycle.generateDue(s); return ok(200, { ...r, drawerUrl: r.created.length === 1 ? workOrderUrl(r.created[0].id) : lifecycleUrl }); },
  '/v1/assets/spares': async (h, s, b) => { const r = await h.assetLifecycle.registerSpare(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleSpareUrl(r.spare.id) }); },
  '/v1/assets/spares/move': async (h, s, b) => { const r = await h.assetLifecycle.moveSpare(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleSpareUrl(r.move.spareId) }); },
  // M08-04 QR tags and evidence retention.
  '/v1/assets/tags': async (h, s, b) => { const r = await h.assetLifecycle.issueTag(s, b); return ok(201, { ...r, drawerUrl: lifecycleTagUrl(r.tag.id) }); },
  '/v1/assets/tags/retire': async (h, s, b) => { const r = await h.assetLifecycle.retireTag(s, b); return ok(200, { ...r, drawerUrl: lifecycleTagUrl(r.tag.id) }); },
  '/v1/assets/tags/scan': async (h, s, b) => { const r = await h.assetLifecycle.scan(s, b.code); return ok(200, { ...r, drawerUrl: r.view === 'reader' ? lifecycleAssetUrl(r.asset.id) : workOrderUrl(r.workOrder!.id) }); },
  '/v1/assets/evidence/hold': async (h, s, b) => { const r = await h.assetLifecycle.setHold(s, b); return ok(200, { ...r, drawerUrl: lifecycleAssetUrl(r.asset.id) }); },
  '/v1/assets/evidence/sweep': async (h, s) => { const r = await h.assetLifecycle.sweepEvidence(s); return ok(200, { ...r, drawerUrl: lifecycleUrl }); },
};

// JSON reads. Undefined: not one of these paths.
export async function extraJson(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<Record<string, unknown> | undefined> {
  if (path === '/v1/assets/lifecycle') return await h.assetLifecycle.overview(session);
  if (path === '/v1/assets/tags/scan') return await h.assetLifecycle.scan(session, q.get('code'));
  return undefined;
}
// Temple pages under /temple/<a>/<b>/<c>/<d>. Undefined: not one of these pages; null: not found.
export async function extraTemplePage(h: HospitalityServices, session: string, name: string, [a, b, c, d]: (string | undefined)[]): Promise<Routed | undefined> {
  if (a === 'assets' && b === 'lifecycle') {
    if (c === 'tags' && d && d.endsWith('.svg')) return undefined;
    return assetLifecyclePage(h.assetLifecycle, session, name, [c, d]);
  }
  return undefined;
}
// Printable QR label (SVG) of one tag, for the custodian.
export async function extraTempleFile(h: HospitalityServices, session: string, path: string): Promise<{ type: string; body: string } | undefined> {
  const m = /^\/temple\/assets\/lifecycle\/tags\/([0-9a-f-]{36})\/label\.svg$/.exec(path);
  if (m) { const tag = await h.assetLifecycle.tagLabel(session, m[1]); return { type: 'image/svg+xml', body: qrSvg(tagPublicUrl(tag.code), 'QR tag ' + tag.code + ' for ' + tag.assetNumber, 6) }; }
  return undefined;
}
// Public pages (no session). They look nothing up.
export function extraPublicPage(path: string): string | undefined {
  if (/^\/asset-tag\/[A-Za-z0-9-]{1,24}$/.test(path)) return publicTagPage();
  return undefined;
}
