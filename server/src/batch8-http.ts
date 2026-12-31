// Routes added in pre-GCP batch 8 (M11-02, M11-03, M12-01), kept in their own table and merged through the small hooks of src/extra-http.ts so the
// shared router is not edited further. Every service authorizes; this file only maps paths.
import { ritualMaterialsPage } from './ritual-material-pages.ts';
import { ritualDayPage } from './ritual-day-pages.ts';
import type { RitualPeople } from './rituals-ux.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { ministryRitualOpsPanel, ritualOpsPage, ritualOpsReportUrl, ritualOpsStatementUrl, ritualOpsUrl, ritualOpsWindowUrl } from './ritual-ops-pages.ts';
import { ministryLocationsPanel, ministryLocationsTemplePanel, sanitationLocationsPage, sanitationLocationsUrl } from './sanitation-insights-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;

export const batch8Routes: Record<string, Handler> = {
  // M11-02 partial-day blackouts.
  '/v1/ritual-ops/windows': async (h, s, b) => { const r = await h.ritualOps.declareWindow(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualOpsUrl }); },
  '/v1/ritual-ops/windows/decide': async (h, s, b) => { const r = await h.ritualOps.decideWindow(s, b); return ok(200, { ...r, drawerUrl: ritualOpsWindowUrl(r.window.id) }); },
  '/v1/ritual-ops/windows/lift': async (h, s, b) => ok(200, { ...await h.ritualOps.liftWindow(s, b), drawerUrl: ritualOpsUrl }),
  // M11-02 priest remuneration.
  '/v1/ritual-ops/rates': async (h, s, b) => { const r = await h.ritualOps.proposeRate(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualOpsUrl }); },
  '/v1/ritual-ops/rates/decide': async (h, s, b) => ok(200, { ...await h.ritualOps.decideRate(s, b), drawerUrl: ritualOpsUrl }),
  '/v1/ritual-ops/statements': async (h, s, b) => { const r = await h.ritualOps.prepareStatement(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualOpsStatementUrl(r.statement.id) }); },
  '/v1/ritual-ops/statements/decide': async (h, s, b) => { const r = await h.ritualOps.decideStatement(s, b); return ok(200, { ...r, drawerUrl: ritualOpsStatementUrl(r.statement.id) }); },
  '/v1/ritual-ops/statements/release': async (h, s, b) => { const r = await h.ritualOps.releasePayout(s, b); return ok(200, { ...r, drawerUrl: ritualOpsStatementUrl(r.statement.id) }); },
  // M11-03 endowment sevas and materials.
  '/v1/ritual-ops/endowments': async (h, s, b) => { const r = await h.ritualOps.linkEndowment(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualOpsUrl }); },
  '/v1/ritual-ops/endowments/generate': async (h, s, b) => ok(200, { ...await h.ritualOps.generate(s, b), drawerUrl: ritualOpsUrl }),
  '/v1/ritual-ops/endowments/end': async (h, s, b) => ok(200, { ...await h.ritualOps.endLink(s, b), drawerUrl: ritualOpsUrl }),
  '/v1/ritual-ops/endowments/record': async (h, s) => ok(200, { ...await h.ritualOps.recordNow(s), drawerUrl: ritualOpsReportUrl }),
  '/v1/ritual-ops/materials': async (h, s, b) => ok(200, { ...await h.ritualOps.setMaterial(s, b), drawerUrl: ritualOpsUrl }),
  '/v1/ritual-ops/materials/issue': async (h, s, b) => { const r = await h.ritualOps.issueMaterial(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualOpsUrl }); },
};
// JSON reads. Undefined: not one of these paths.
export async function batch8Json(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<Record<string, unknown> | undefined> {
  if (path === '/v1/ritual-ops') return await h.ritualOps.overview(session);
  if (path === '/v1/ritual-ops/statement') return await h.ritualOps.statement(session, q.get('id') ?? '');
  if (path === '/v1/ritual-ops/preview') return await h.ritualOps.preview(session, { priest: q.get('priest'), month: q.get('month') });
  if (path === '/v1/ritual-ops/report') return await h.ritualOps.report(session, { from: q.get('from'), to: q.get('to') });
  if (path === '/v1/ministry/ritual-ops') return await h.ritualOps.ministry(session, { from: q.get('from'), to: q.get('to') });
  if (path === '/v1/cleanliness-insights/locations') return await h.sanitationInsights.locations(session, { from: q.get('from'), to: q.get('to') });
  if (path === '/v1/ministry/cleanliness-insights') return await h.sanitationInsights.ministry(session);
  if (path === '/v1/ministry/cleanliness-insights/temple') return await h.sanitationInsights.ministryTemple(session, q.get('temple') ?? '');
  return undefined;
}
// Temple pages. Undefined: not one of these pages; null: not found.
export async function batch8TemplePage(h: HospitalityServices, session: string, [a, b, c, d]: (string | undefined)[], query: URLSearchParams, people?: RitualPeople): Promise<Routed | undefined> {
  if (a === 'ritual-operations' && !d && b !== 'report.csv') return ritualOpsPage(h.ritualOps, session, [b, c], query, people);
  if (a === 'ritual-materials' && b && !c) return ritualMaterialsPage(h, session, [decodeURIComponent(b)], people);
  if (a === 'ritual-day' && !c) return ritualDayPage(h, session, [b], query, people);
  if (a === 'sanitation-locations' && !b) return sanitationLocationsPage(h.sanitationInsights, session, query);
  return undefined;
}
// CSV exports (attachment).
export async function batch8TempleFile(h: HospitalityServices, session: string, path: string, query: URLSearchParams): Promise<{ type: string; body: string; filename: string } | undefined> {
  if (path === ritualOpsUrl + '/report.csv') { const r = await h.ritualOps.report(session, { from: query.get('from'), to: query.get('to') }); return { type: 'text/csv; charset=utf-8', body: r.csv, filename: `rituals-promised-performed-${r.from}-${r.to}.csv` }; }
  if (path === sanitationLocationsUrl + '/report.csv') { const r = await h.sanitationInsights.locations(session, { from: query.get('from'), to: query.get('to') }); return { type: 'text/csv; charset=utf-8', body: r.csv, filename: `sanitation-locations-${r.from}-${r.to}.csv` }; }
  return undefined;
}
// Ministry pages.
export async function batch8MinistryPage(h: HospitalityServices, session: string, [a, b, c]: (string | undefined)[], query: URLSearchParams): Promise<Routed | undefined> {
  if (a === 'ritual-operations' && !b) return { main: ministryRitualOpsPanel(await h.ritualOps.ministry(session, { from: query.get('from'), to: query.get('to') })) };
  if (a === 'sanitation-locations' && !c) return { main: b ? ministryLocationsTemplePanel(await h.sanitationInsights.ministryTemple(session, b)) : ministryLocationsPanel(await h.sanitationInsights.ministry(session)) };
  return undefined;
}
