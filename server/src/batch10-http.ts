// Routes added in pre-GCP batch 10 (M05-02 fund variance notices, M19-02 institutional notices and media files), chained from the batch-7 hooks in
// src/extra-http.ts so the shared router (src/http.ts) is unchanged. Every service authorizes, scopes and audits; this file only maps paths.
import { AccessError } from './access.ts';
import { fundNoticesPage, institutionalNoticesPage, ministryFundNoticesUrl, fundNoticesUrl, institutionalNoticesUrl } from './batch10-pages.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { instUrl } from './institutional-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
type Upload = (h: HospitalityServices, session: string, q: URLSearchParams, declaredType: string, data: Buffer) => Promise<Reply>;
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const funds = (h: HospitalityServices) => { if (!h.fundNotices) throw new AccessError(404, 'not_found'); return h.fundNotices; };

export const batch10Routes: Record<string, Handler> = {
  '/v1/notices/funds/read': async (h, s, b) => ok(200, { ...await funds(h).markRead(s, b), drawerUrl: fundNoticesUrl }),
  '/v1/notices/institutional/read': async (h, s, b) => ok(200, { ...await h.institutionalNotices.markRead(s, b), drawerUrl: institutionalNoticesUrl }),
};
export const batch10Uploads: Record<string, Upload> = {
  '/v1/institutional/publications/media': async (h, s, q, t, d) => { const r = await h.institutionalMedia.upload(s, q, t, d); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: instUrl('publication', r.publication.id) }); },
};
export async function batch10Json(h: HospitalityServices, session: string, path: string): Promise<Record<string, unknown> | undefined> {
  if (path === '/v1/notices/funds') return await funds(h).inbox(session);
  if (path === '/v1/notices/institutional') return await h.institutionalNotices.inbox(session);
  return undefined;
}
export async function batch10TemplePage(h: HospitalityServices, session: string, [a, b, c]: (string | undefined)[]): Promise<Routed | undefined> {
  if (a === 'notices' && b === 'funds' && !c) return h.fundNotices ? fundNoticesPage(h.fundNotices, session, false) : null;
  if (a === 'notices' && b === 'institutions' && !c) return institutionalNoticesPage(h.institutionalNotices, session);
  return undefined;
}
export async function batch10MinistryPage(h: HospitalityServices, session: string, [a, b]: (string | undefined)[]): Promise<Routed | undefined> {
  if (a === 'notices' && b === 'funds') return h.fundNotices ? fundNoticesPage(h.fundNotices, session, true) : null;
  return undefined;
}
// Staff download of a publication's stored media file (attachment, never rendered inline).
export async function batch10TempleFile(h: HospitalityServices, session: string, path: string): Promise<{ type: string; body: Buffer; disposition: string } | undefined> {
  const m = /^\/temple\/institutions\/publication\/([0-9a-f-]{36})\/media$/.exec(path);
  if (!m) return undefined;
  const f = await h.institutionalMedia.read(session, m[1]);
  return { type: f.contentType, body: f.body, disposition: `attachment; filename="${f.filename}"` };
}
// Public download from a published card (no session). Null: not available.
export async function batch10PublicRead(h: HospitalityServices, path: string): Promise<{ type: string; body: Buffer; disposition: string } | null | undefined> {
  const m = /^\/v1\/public\/institutions\/media\/([0-9a-f-]{36})$/.exec(path);
  if (!m) return undefined;
  const f = await h.institutionalMedia.publicRead(m[1]);
  return f ? { type: f.contentType, body: f.body, disposition: `attachment; filename="${f.filename}"` } : null;
}
export { ministryFundNoticesUrl };
