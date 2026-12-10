// Routes of the Festival Control extensions (pre-GCP batch 9: M13-01 … M13-03), merged into the shared tables of src/extra-http.ts so the router
// (src/http.ts) carries no new branches except the device feed endpoint. Every service authorizes; this file only maps paths.
import type { HospitalityServices } from './hospitality-services.ts';
import { extensionsUrl, festivalExtensionsMinistryPage, festivalExtensionsPage, ministryExtensionsUrl } from './festival-extensions-pages.ts';
import type { Panel } from './drawer.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const at = (festivalId: string) => extensionsUrl(festivalId);

export const festivalExtraRoutes: Record<string, Handler> = {
  // M13-01 devotee updates (FV-1).
  '/v1/festival/devotees/consent': async (h, s, b) => ok(200, { ...await h.festivalExtensions.recordConsent(s, b), drawerUrl: at(String(b.festival)) }),
  '/v1/festival/notices/broadcast': async (h, s, b) => { const r = await h.festivalExtensions.broadcast(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.broadcast.festivalId) }); },
  // M13-01 public address (FV-2).
  '/v1/festival/announcements': async (h, s, b) => { const r = await h.festivalExtensions.announce(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.announcement.festivalId) }); },
  '/v1/festival/announcements/decide': async (h, s, b) => { const r = await h.festivalExtensions.decideAnnouncement(s, b); return ok(200, { ...r, drawerUrl: at(r.announcement.festivalId) }); },
  // M13-01 counter sales (FV-3).
  '/v1/festival/prices': async (h, s, b) => { const r = await h.festivalExtensions.draftPrices(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.priceList.festivalId) }); },
  '/v1/festival/prices/decide': async (h, s, b) => { const r = await h.festivalExtensions.decidePrices(s, b); return ok(200, { ...r, drawerUrl: at(r.priceList.festivalId) }); },
  '/v1/festival/sales': async (h, s, b) => { const r = await h.festivalExtensions.sell(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.sale.festivalId) }); },
  '/v1/festival/sales/void': async (h, s, b) => { const r = await h.festivalExtensions.requestVoid(s, b); return ok(200, { ...r, drawerUrl: at(r.sale.festivalId) }); },
  '/v1/festival/sales/void/decide': async (h, s, b) => { const r = await h.festivalExtensions.decideVoid(s, b); return ok(200, { ...r, drawerUrl: at(r.sale.festivalId) }); },
  '/v1/festival/counter-closes': async (h, s, b) => { const r = await h.festivalExtensions.declareClose(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.close.festivalId) }); },
  '/v1/festival/counter-closes/accept': async (h, s, b) => { const r = await h.festivalExtensions.acceptVariance(s, b); return ok(200, { ...r, drawerUrl: at(r.close.festivalId) }); },
  // M13-01 attendance feeds (FV-4); the device endpoint itself is /v1/festival/feed/readings in src/http.ts.
  '/v1/festival/feeds': async (h, s, b) => { const r = await h.festivalExtensions.registerFeed(s, b); return ok(201, { ...r, drawerUrl: at(r.feed.festivalId) }); },
  '/v1/festival/feeds/revoke': async (h, s, b) => { const r = await h.festivalExtensions.revokeFeed(s, b); return ok(200, { ...r, drawerUrl: at(r.feed.festivalId) }); },
  // M13-02 calendar-version impact review (FV-5).
  '/v1/festival/calendar/scan': async (h, s, b) => ok(200, { ...await h.festivalPlanning.scanCalendar(s, b), drawerUrl: at(String(b.festival)) }),
  '/v1/festival/calendar/resolve': async (h, s, b) => { const r = await h.festivalPlanning.resolveCalendar(s, b); return ok(200, { ...r, drawerUrl: at(r.review.festivalId) }); },
  '/v1/festival/calendar/confirm': async (h, s, b) => { const r = await h.festivalPlanning.confirmCalendar(s, b); return ok(200, { ...r, drawerUrl: at(r.review.festivalId) }); },
  // M13-03 demand forecast (FV-6) and referrals (FV-7).
  '/v1/festival/forecasts': async (h, s, b) => { const r = await h.festivalPlanning.prepareForecast(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.forecast.festivalId) }); },
  '/v1/festival/referrals': async (h, s, b) => { const r = await h.festivalPlanning.refer(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: at(r.referral!.festivalId) }); },
  '/v1/festival/referrals/retry': async (h, s, b) => { const r = await h.festivalPlanning.referralStep(s, b, 'retry'); return ok(200, { ...r, drawerUrl: at(r.referral!.festivalId) }); },
  '/v1/festival/referrals/acknowledge': async (h, s, b) => { const r = await h.festivalPlanning.referralStep(s, b, 'acknowledge'); return ok(200, { ...r, drawerUrl: at(r.referral!.festivalId) }); },
  '/v1/festival/referrals/simulate-ack': async (h, s, b) => { const r = await h.festivalPlanning.referralStep(s, b, 'simulate-ack'); return ok(200, { ...r, drawerUrl: at(r.referral!.festivalId) }); },
  '/v1/festival/referrals/outcome': async (h, s, b) => { const r = await h.festivalPlanning.referralStep(s, b, 'outcome'); return ok(200, { ...r, drawerUrl: at(r.referral!.festivalId) }); },
};
// JSON reads. Undefined: not one of these paths.
export async function festivalExtraJson(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<Record<string, unknown> | undefined> {
  if (path === '/v1/festival/extensions') return await h.festivalExtensions.overview(session, q.get('id') ?? '');
  if (path === '/v1/festival/planning') return await h.festivalPlanning.overview(session, q.get('id') ?? '');
  if (path === '/v1/festival/forecasts/preview') return await h.festivalPlanning.previewForecast(session, q.get('id') ?? '');
  return undefined;
}
export async function festivalExtraTemplePage(h: HospitalityServices, session: string, [a, b, c]: (string | undefined)[]): Promise<{ main: Panel; scripts?: string[] } | null | undefined> {
  if (a === 'festival-extensions' && b && !c) return festivalExtensionsPage(h as never, session, b);
  return undefined;
}
export async function festivalExtraMinistryPage(h: HospitalityServices, session: string, [a, b]: (string | undefined)[], query: URLSearchParams): Promise<{ main: Panel } | undefined> {
  if (a === 'festival-extensions' && !b) return festivalExtensionsMinistryPage(h as never, session, query);
  return undefined;
}
export { ministryExtensionsUrl };
