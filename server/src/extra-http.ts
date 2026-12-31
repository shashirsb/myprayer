// Routes added in pre-GCP batch 7, kept in one table so the shared router (src/http.ts) carries only small hooks: JSON writes (merged into the
// hospitality route table), JSON reads, temple and Ministry pages, and public pages. Every service authorizes; this file only maps paths.
import { emergencyMinistryPage } from './emergency-pages.ts';
import { readFile } from 'node:fs/promises';
import { assetLifecyclePage, lifecycleAssetUrl, lifecycleDisposalUrl, lifecycleSpareUrl, lifecycleTagUrl, lifecycleTransferUrl, lifecycleUrl, lifecycleValuationUrl, publicTagPage } from './assets-lifecycle-pages.ts';
import { workOrderUrl } from './assets-pages.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { qrSvg } from './qr-image.ts';
import { depreciationUrl, plannedUrl, tagPublicUrl } from './assets-lifecycle-pages.ts';
import { AccessError } from './access.ts';
import { automationUrl, governanceAutomationPage } from './governance-automation-pages.ts';
import { identityLifecyclePage, identityUrl } from './identity-lifecycle-pages.ts';
import { disclosureUrl, packUrl, packsUrl, publicDisclosurePage } from './oversight-packs-pages.ts';
import { templeProfileUrl, ministryProfileUrl } from './temple-profile-view.ts';
import { ministryModulesPage, publicIdentityPage, templeModulesPage, ministryModulesUrl, templeModulesUrl } from './module-catalogue-pages.ts';
import { batch10Json, batch10MinistryPage, batch10PublicRead, batch10Routes, batch10TemplePage, batch10TempleFile, batch10Uploads } from './batch10-http.ts';
import { festivalExtraJson, festivalExtraMinistryPage, festivalExtraRoutes, festivalExtraTemplePage } from './festival-extra-http.ts';
import { heritageItemUrl } from './heritage-pages.ts';
import { heritageRecordsPage, recordsArchiveUrl, recordsImportUrl, recordsItemUrl, recordsUrl } from './heritage-records-pages.ts';
import type { RitualPeople } from './rituals-ux.ts';
import { packMinistryPage, packTempleFile, packTemplePage } from './sanitation-pack-http.ts';
import { batch8Json, batch8MinistryPage, batch8Routes, batch8TempleFile, batch8TemplePage } from './batch8-http.ts';
import { batch11Json, batch11Routes, batch11TemplePage } from './batch11-http.ts';
import { reportFile, reportsPage } from './reports-pages.ts';
import { views } from './reports-board.ts';
import type { View } from './reports-board.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
type Upload = (h: HospitalityServices, session: string, q: URLSearchParams, declaredType: string, data: Buffer) => Promise<Reply>;
const records = (h: HospitalityServices) => { if (!h.heritageRecords) throw new AccessError(404, 'not_found'); return h.heritageRecords; };
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
export type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;

export const extraRoutes: Record<string, Handler> = {
  // M08-01 valuation, depreciation, disposal and transfers.
  '/v1/assets/valuations': async (h, s, b) => { const r = await h.assetLifecycle.recordValuation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleValuationUrl(r.valuation.id) }); },
  '/v1/assets/valuations/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideValuation(s, b); return ok(200, { ...r, drawerUrl: lifecycleValuationUrl(r.valuation.id) }); },
  '/v1/assets/depreciation': async (h, s, b) => { const r = await h.assetLifecycle.runDepreciation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: depreciationUrl }); },
  '/v1/assets/disposals': async (h, s, b) => { const r = await h.assetLifecycle.proposeDisposal(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleDisposalUrl(r.disposal.id) }); },
  '/v1/assets/disposals/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideDisposal(s, b); return ok(200, { ...r, drawerUrl: lifecycleDisposalUrl(r.disposal.id) }); },
  '/v1/assets/transfers': async (h, s, b) => { const r = await h.assetLifecycle.proposeTransfer(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleTransferUrl(r.transfer.id) }); },
  '/v1/assets/transfers/decide': async (h, s, b) => { const r = await h.assetLifecycle.decideTransfer(s, b); return ok(200, { ...r, drawerUrl: lifecycleTransferUrl(r.transfer.id) }); },
  '/v1/assets/transfers/receive': async (h, s, b) => { const r = await h.assetLifecycle.receiveTransfer(s, b); return ok(200, { ...r, drawerUrl: 'asset' in r && r.asset ? lifecycleAssetUrl(r.asset.id) : lifecycleTransferUrl(r.transfer.id) }); },
  // M08-02 preventive schedules and spares.
  '/v1/assets/schedules': async (h, s, b) => { const r = await h.assetLifecycle.createSchedule(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: plannedUrl }); },
  '/v1/assets/schedules/state': async (h, s, b) => { const r = await h.assetLifecycle.setSchedule(s, b); return ok(200, { ...r, drawerUrl: plannedUrl }); },
  '/v1/assets/schedules/generate': async (h, s) => { const r = await h.assetLifecycle.generateDue(s); return ok(200, { ...r, drawerUrl: r.created.length === 1 ? workOrderUrl(r.created[0].id) : plannedUrl }); },
  '/v1/assets/spares': async (h, s, b) => { const r = await h.assetLifecycle.registerSpare(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleSpareUrl(r.spare.id) }); },
  '/v1/assets/spares/move': async (h, s, b) => { const r = await h.assetLifecycle.moveSpare(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: lifecycleSpareUrl(r.move.spareId) }); },
  // M08-04 QR tags and evidence retention.
  '/v1/assets/tags': async (h, s, b) => { const r = await h.assetLifecycle.issueTag(s, b); return ok(201, { ...r, drawerUrl: lifecycleTagUrl(r.tag.id) }); },
  '/v1/assets/tags/retire': async (h, s, b) => { const r = await h.assetLifecycle.retireTag(s, b); return ok(200, { ...r, drawerUrl: lifecycleTagUrl(r.tag.id) }); },
  '/v1/assets/tags/scan': async (h, s, b) => { const r = await h.assetLifecycle.scan(s, b.code); return ok(200, { ...r, drawerUrl: r.view === 'reader' ? lifecycleAssetUrl(r.asset.id) : workOrderUrl(r.workOrder!.id) }); },
  '/v1/assets/evidence/hold': async (h, s, b) => { const r = await h.assetLifecycle.setHold(s, b); return ok(200, { ...r, drawerUrl: lifecycleAssetUrl(r.asset.id) }); },
  '/v1/assets/evidence/sweep': async (h, s) => { const r = await h.assetLifecycle.sweepEvidence(s); return ok(200, { ...r, drawerUrl: plannedUrl }); },
  // M15-01..03 heritage records.
  '/v1/heritage/imports/review': async (h, s, b) => { const r = await records(h).reviewImport(s, b); return ok(200, { ...r, drawerUrl: recordsImportUrl(r.batch.id) }); },
  '/v1/heritage/imports/apply': async (h, s, b) => { const r = await records(h).applyImport(s, b); return ok(200, { ...r, drawerUrl: recordsImportUrl(r.batch.id) }); },
  '/v1/heritage/notices/retry': async (h, s, b) => { const r = await records(h).retryNotice(s, b); return ok(200, { ...r, drawerUrl: recordsUrl }); },
  '/v1/heritage/archives': async (h, s, b) => { const r = await records(h).sealArchive(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: recordsArchiveUrl(r.archive.id) }); },
  '/v1/heritage/archives/restore': async (h, s, b) => { const r = await records(h).restoreArchive(s, b); return ok(200, { ...r, drawerUrl: recordsArchiveUrl(r.archive.id) }); },
  // M17-01..03 governance automation.
  '/v1/governance-automation/actuals/map': async (h, s, b) => ok(200, { ...await h.governanceAutomation.setActualMap(s, b), drawerUrl: automationUrl }),
  '/v1/governance-automation/actuals/collect': async (h, s, b) => ok(200, { ...await h.governanceAutomation.collectNow(s, b), drawerUrl: automationUrl }),
  '/v1/governance-automation/mart/reconcile': async (h, s) => ok(200, { ...await h.governanceAutomation.reconcileMart(s), drawerUrl: automationUrl }),
  '/v1/governance-automation/payroll/send': async (h, s, b) => { const r = await h.governanceAutomation.sendPayroll(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: automationUrl }); },
  '/v1/governance-automation/payroll/resolve': async (h, s, b) => ok(200, { ...await h.governanceAutomation.resolvePayroll(s, b), drawerUrl: automationUrl }),
  // M01-01, M01-02, M17-02 identity lifecycle.
  '/v1/identity/successions': async (h, s, b) => { const r = await h.identity.proposeSuccession(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: identityUrl }); },
  '/v1/identity/successions/decide': async (h, s, b) => ok(200, { ...await h.identity.decideSuccession(s, b), drawerUrl: identityUrl }),
  '/v1/identity/successions/apply': async (h, s, b) => ok(200, { ...await h.identity.applySuccession(s, b), drawerUrl: identityUrl }),
  '/v1/identity/reviews': async (h, s, b) => { const r = await h.identity.startReview(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: identityUrl }); },
  '/v1/identity/reviews/decide': async (h, s, b) => ok(200, { ...await h.identity.reviewItem(s, b), drawerUrl: identityUrl }),
  '/v1/identity/offboardings': async (h, s, b) => { const r = await h.identity.requestOffboarding(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: identityUrl }); },
  '/v1/identity/offboardings/approve': async (h, s, b) => ok(200, { ...await h.identity.approveOffboarding(s, b), drawerUrl: identityUrl }),
  // M18-02 monthly oversight packs, public disclosures and the privileged access review.
  '/v1/oversight/packs': async (h, s, b) => { const r = await h.oversightPacks.preparePack(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: packUrl(r.pack.id) }); },
  '/v1/oversight/packs/decide': async (h, s, b) => { const r = await h.oversightPacks.decidePack(s, b); return ok(200, { ...r, drawerUrl: packUrl(r.pack.id) }); },
  '/v1/oversight/disclosures': async (h, s, b) => { const r = await h.oversightPacks.prepareDisclosure(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: disclosureUrl(r.disclosure.id) }); },
  '/v1/oversight/disclosures/decide': async (h, s, b) => { const r = await h.oversightPacks.decideDisclosure(s, b); return ok(200, { ...r, drawerUrl: disclosureUrl(r.disclosure.id) }); },
  '/v1/oversight/disclosures/withdraw': async (h, s, b) => { const r = await h.oversightPacks.withdrawDisclosure(s, b); return ok(200, { ...r, drawerUrl: disclosureUrl(r.disclosure.id) }); },
  '/v1/oversight/access-reviews': async (h, s, b) => { const r = await h.oversightPacks.startReview(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: packsUrl }); },
  '/v1/oversight/access-reviews/decide': async (h, s, b) => ok(200, { ...await h.oversightPacks.decideReviewItem(s, b), drawerUrl: packsUrl }),
  // M02-01..03 module catalogue, executive officer requests, impact assessment; M02-02 temple identity.
  '/v1/modules/requests': async (h, s, b) => { const r = await h.moduleCatalogue.request(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: templeModulesUrl }); },
  '/v1/modules/requests/handle': async (h, s, b) => ok(200, { ...await h.moduleCatalogue.handleRequest(s, b), drawerUrl: b.returnTo === 'approvals' ? '/ministry/approvals' : ministryModulesUrl }),
  '/v1/modules/requests/eo': async (h, s, b) => ok(200, { ...await h.moduleCatalogue.eoDecide(s, b), drawerUrl: b.returnTo === 'approvals' ? '/temple/approvals' : templeModulesUrl }),
  '/v1/modules/requests/withdraw': async (h, s, b) => ok(200, { ...await h.moduleCatalogue.withdrawRequest(s, b), drawerUrl: templeModulesUrl }),
  '/v1/modules/impact': async (h, s, b) => ok(200, { ...await h.moduleCatalogue.assessImpact(s, b), drawerUrl: ministryModulesUrl }),
  '/v1/temple-identity': async (h, s, b) => { const r = await h.templeIdentity.draft(s, withContent(b)); return ok(r.replayed || b.profile ? 200 : 201, { ...r, drawerUrl: templeProfileUrl }); },
  '/v1/temple-identity/submit': async (h, s, b) => ok(200, { ...await h.templeIdentity.submit(s, b), drawerUrl: templeProfileUrl }),
  '/v1/temple-identity/decide': async (h, s, b) => { const r = await h.templeIdentity.decide(s, b); return ok(200, { ...r, drawerUrl: ministryProfileUrl(r.profile.institution) }); },
  '/v1/temple-identity/rollback': async (h, s, b) => { const r = await h.templeIdentity.rollback(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: templeProfileUrl }); },
  // Pre-GCP batch 10 (src/batch10-http.ts).
  ...batch10Routes,
  // Pre-GCP batch 9: Festival Control extensions (src/festival-extra-http.ts).
  ...festivalExtraRoutes,
  // Pre-GCP batch 8 (src/batch8-http.ts).
  ...batch8Routes,
  // Pre-GCP batch 11 (src/batch11-http.ts).
  ...batch11Routes,
};
// The identity form sends its content as one JSON text field.
function withContent(b: Body): Body {
  const langs = Object.keys(b).map(k => /^name_([a-z]{2})$/.exec(k)?.[1]).filter((l): l is string => !!l);
  if (b.content === undefined && b.contentJson === undefined && langs.length) {
    const per = (prefix: string) => Object.fromEntries(langs.map(l => [l, String(b[`${prefix}_${l}`] ?? '').trim()]).filter(([, v]) => v));
    const code = String(b.campus_code ?? '').trim();
    const shrines = [];
    for (let n = 1; n <= 8; n++) {
      const shrine = String(b[`shrine${n}_code`] ?? '').trim();
      if (shrine) shrines.push({ code: shrine, campus: code, names: per(`shrine${n}`), deity: per(`shrine${n}_deity`) });
    }
    return { ...b, content: { names: per('name'), deity: per('deity'), description: per('desc'), campuses: code ? [{ code, names: per('campus') }] : [], shrines } };
  }
  if (b.content !== undefined || typeof b.contentJson !== 'string') return b;
  try { return { ...b, content: JSON.parse(b.contentJson) }; } catch { return { ...b, content: null }; }
}
// Raw-body uploads (image or CSV), read by src/http.ts up to the image size limit.
export const extraUploads: Record<string, Upload> = {
  '/v1/temple-identity/logo': async (h, s, _q, t, d) => { const r = await h.templeIdentity.setLogo(s, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: templeProfileUrl }); },
  '/v1/heritage/appraisals': async (h, s, q, t, d) => { const r = await records(h).attachAppraisal(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: recordsItemUrl(r.appraisal.valuableId) }); },
  // Photo or document of an ornament: held for the intake form, or added to an item (?valuable=) from its drawer.
  '/v1/heritage/evidence': async (h, s, q, t, d) => { const r = await records(h).uploadEvidence(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, ...(r.file.valuableId ? { drawerUrl: heritageItemUrl(r.file.valuableId) } : {}) }); },
  // Phase 6 round 3: the paper behind a food registration or licence.
  '/v1/food/evidence': async (h, s, q, t, d) => { const r = await h.foodCompliance.attach(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/kitchen/compliance' }); },
  // Phase 7 round 2: the paper behind a quotation.
  '/v1/procurement/quotation-file': async (h, s, q, t, d) => { const r = await h.quotationEvidence.attach(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/procurement' }); },
  '/v1/stores/disposal-file': async (h, s, q, t, d) => { const r = await h.quotationEvidence.attach(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/stores/ledger' }); },
  '/v1/procurement/emergency-file': async (h, s, q, t, d) => { const r = await h.quotationEvidence.attach(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/stores/ledger' }); },
  '/v1/heritage/imports': async (h, s, q, t, d) => { const r = await records(h).stageImport(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: recordsImportUrl(r.batch.id) }); },  ...batch10Uploads,
};

// JSON reads. Undefined: not one of these paths.
export async function extraJson(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<Record<string, unknown> | undefined> {
  { const fx = await festivalExtraJson(h, session, path, q); if (fx !== undefined) return fx; }
  if (path === '/v1/assets/lifecycle') return await h.assetLifecycle.overview(session);
  if (path === '/v1/assets/tags/scan') return await h.assetLifecycle.scan(session, q.get('code'));
  if (path === '/v1/heritage/records') return await records(h).overview(session);
  if (path === '/v1/governance-automation') return await h.governanceAutomation.overview(session);
  if (path === '/v1/identity/lifecycle') return await h.identity.overview(session);
  if (path === '/v1/oversight/packs') return await h.oversightPacks.overview(session);
  if (path === '/v1/oversight/pack') return await h.oversightPacks.pack(session, q.get('id') ?? '');
  if (path === '/v1/oversight/disclosure') return await h.oversightPacks.disclosure(session, q.get('id') ?? '');
  if (path === '/v1/modules/catalogue') return await h.moduleCatalogue.catalogue(session, q.get('temple') ?? undefined);
  if (path === '/v1/modules/queue') return await h.moduleCatalogue.ministryQueue(session);
  if (path === '/v1/temple-identity') return await h.templeIdentity.versions(session, q.get('temple') ?? undefined);
  if (path === '/v1/heritage/archives/verify') return await records(h).verifyArchive(session, q.get('id'));
  { const b8 = await batch8Json(h, session, path, q); if (b8 !== undefined) return b8; }
  { const b11 = await batch11Json(h, session, path, q); if (b11 !== undefined) return b11; }
  return batch10Json(h, session, path);
}
// Temple pages under /temple/<a>/<b>/<c>/<d>. Undefined: not one of these pages; null: not found.
export async function extraTemplePage(h: HospitalityServices, session: string, name: string, [a, b, c, d]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), people?: RitualPeople, staff?: import('./eticket-path.ts').People): Promise<Routed | undefined> {
  { const routed = await batch8TemplePage(h, session, [a, b, c, d], query, people); if (routed !== undefined) return routed; }
  { const routed = await packTemplePage(h, session, [a, b], query); if (routed !== undefined) return routed; }
  { const fx = await festivalExtraTemplePage(h, session, [a, b, c]); if (fx !== undefined) return fx; }
  if (a === 'modules' && !b) return templeModulesPage(h.moduleCatalogue, h.templeIdentity, session);
  if (a === 'governance-automation' && !b) return governanceAutomationPage(h.governanceAutomation, session, await h.governance.overview(session).then(() => true, () => false));
  if (a === 'identity-lifecycle' && !b) return identityLifecyclePage(h.identity, session, staff);
  if (a === 'heritage-records' && !d) { if (!h.heritageRecords) return null; if (c && (b === 'appraisals' || b === 'evidence')) return undefined; return heritageRecordsPage(h.heritageRecords, session, [b, c]); }
  if (a === 'assets' && b === 'lifecycle') {
    if (c === 'tags' && d && d.endsWith('.svg')) return undefined;
    return assetLifecyclePage(h.assetLifecycle, session, name, [c, d]);
  }
  if (a === 'reports' && !b) return reportsPage(h.reports, session, query);
  if (a === 'reports' && b && !c && (views as string[]).includes(b)) return reportsPage(h.reports, session, query, false, b as View);
  { const b11 = await batch11TemplePage(h, session, [a, b, c, d]); if (b11 !== undefined) return b11; }
  return batch10TemplePage(h, session, [a, b, c, d]);
}
// Printable QR label (SVG) of one tag, for the custodian.
export async function extraTempleFile(h: HospitalityServices, session: string, path: string, query: URLSearchParams = new URLSearchParams()): Promise<{ type: string; body: string | Buffer; disposition?: string; filename?: string } | undefined> {
  { const file = await batch8TempleFile(h, session, path, query); if (file) return file; }
  { const file = await packTempleFile(h, session, path, query); if (file) return file; }
  if (path === '/temple/logo') { const asked = Number(query.get('version')); const l = await h.templeIdentity.logo(session, Number.isInteger(asked) && asked > 0 ? asked : undefined); return l ? { type: l.contentType, body: l.body, disposition: 'inline' } : { type: 'image/png', body: await readFile(new URL('../assets/staff/art/mytemple-logo.png', import.meta.url)), disposition: 'inline' }; }
  { const r = /^\/temple\/reports\/report\.(csv|pdf)$/.exec(path); if (r) return reportFile(h.reports, session, query, r[1] as 'csv' | 'pdf'); }
  const b10 = await batch10TempleFile(h, session, path);
  if (b10) return b10;
  const qf = /^\/temple\/quotation-file\/([0-9a-f-]{36})$/.exec(path);
  if (qf) { const f = await h.quotationEvidence.read(session, qf[1]); return { type: f.contentType, body: f.body, disposition: `${f.contentType === 'application/pdf' ? 'attachment' : 'inline'}; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '-')}"` }; }
  const fe = /^\/temple\/kitchen\/compliance\/evidence\/([0-9a-f-]{36})\/file$/.exec(path);
  if (fe) { const f = await h.foodCompliance.readEvidence(session, fe[1]); return { type: f.contentType, body: f.body, disposition: `${f.contentType === 'application/pdf' ? 'attachment' : 'inline'}; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '-')}"` }; }
  const ev = /^\/temple\/heritage-records\/evidence\/([0-9a-f-]{36})\/file$/.exec(path);
  if (ev) { const f = await records(h).readEvidence(session, ev[1]); return { type: f.contentType, body: f.body, disposition: `${f.contentType === 'application/pdf' ? 'attachment' : 'inline'}; filename="${f.name.replace(/[^A-Za-z0-9._-]/g, '-')}"` }; }
  const ap = /^\/temple\/heritage-records\/appraisals\/([0-9a-f-]{36})\/image$/.exec(path);
  if (ap) { const img = await records(h).readAppraisal(session, ap[1]); return { type: img.contentType, body: img.body }; }
  const m = /^\/temple\/assets\/lifecycle\/tags\/([0-9a-f-]{36})\/label\.svg$/.exec(path);
  if (m) { const tag = await h.assetLifecycle.tagLabel(session, m[1]); return { type: 'image/svg+xml', body: qrSvg(tagPublicUrl(tag.code), 'QR tag ' + tag.code + ' for ' + tag.assetNumber, 6) }; }
  return undefined;
}
// Public pages (no session). They look nothing up.
export function extraPublicPage(path: string): string | undefined {
  if (/^\/asset-tag\/[A-Za-z0-9-]{1,24}$/.test(path)) return publicTagPage();
  return undefined;
}
// Public reads that look up one record (no session): a published oversight disclosure as a page or as JSON. Null: not found.
export async function extraPublicRead(h: HospitalityServices, path: string, q: URLSearchParams = new URLSearchParams()): Promise<{ type: string; body: string | Buffer; disposition?: string } | null | undefined> {
  const b10 = await batch10PublicRead(h, path);
  if (b10 !== undefined) return b10;
  const idPage = /^\/temple-identity\/([a-z0-9-]{3,64})$/.exec(path), idJson = /^\/v1\/public\/temple-identity\/([a-z0-9-]{3,64})$/.exec(path);
  if (idPage || idJson) {
    const p = await h.templeIdentity.publicProfile((idPage ?? idJson)![1]);
    if (!p) return null;
    return idPage ? { type: 'text/html; charset=utf-8', body: publicIdentityPage(p, q.get('lang')) } : { type: 'application/json', body: JSON.stringify(p) };
  }
  const page = /^\/oversight-disclosures\/([0-9a-f-]{36})$/.exec(path), json = /^\/v1\/public\/oversight-disclosures\/([0-9a-f-]{36})$/.exec(path);
  if (!page && !json) return undefined;
  const d = await h.oversightPacks.publicDisclosure((page ?? json)![1]);
  if (!d) return null;
  return page ? { type: 'text/html; charset=utf-8', body: publicDisclosurePage(d)! } : { type: 'application/json', body: JSON.stringify(d) };
}
// Ministry pages under /ministry/<a>/<b>/<c>. Undefined: not one of these pages.
export async function extraMinistryPage(h: HospitalityServices, session: string, [a, b, c]: (string | undefined)[], query: URLSearchParams): Promise<Routed | undefined> {
  { const routed = await batch8MinistryPage(h, session, [a, b, c], query); if (routed !== undefined) return routed; }
  { const routed = await packMinistryPage(h, session, [a, b]); if (routed !== undefined) return routed; }
  { const fx = await festivalExtraMinistryPage(h, session, [a, b], query); if (fx !== undefined) return fx; }
  if (a === 'modules' && !b) return ministryModulesPage(h.moduleCatalogue, h.templeIdentity, session, query);
  if (a === 'reports' && !b) return reportsPage(h.reports, session, query, true);
  if (a === 'emergency' && !b) return emergencyMinistryPage(h.emergency, session);
  return batch10MinistryPage(h, session, [a, b]);
}
