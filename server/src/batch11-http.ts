// Routes added in pre-GCP batch 11 (SH-01 shared bank reconciliation, SH-05 assistive helpers), merged into the batch 7 hooks of
// src/extra-http.ts so the shared router carries no new hook. Every service authorizes; this file only maps paths.
import { assistPage, assistUrl } from './assistive-pages.ts';
import { bankPage, bankStatementUrl, bankUrl } from './bank-settlement-pages.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { Routed } from './extra-http.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });

export const batch11Routes: Record<string, (h: HospitalityServices, session: string, body: Body) => Promise<Reply>> = {
  '/v1/bank/statements': async (h, s, b) => { const r = await h.bankSettlement.importStatement(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: bankStatementUrl(r.statement.id) }); },
  '/v1/bank/rematch': async (h, s) => ok(200, { ...await h.bankSettlement.rematch(s), drawerUrl: bankUrl }),
  '/v1/bank/lines/review': async (h, s, b) => { const r = await h.bankSettlement.review(s, b); return ok(200, { ...r, drawerUrl: bankStatementUrl(r.line.statementId) }); },
  '/v1/assist/suggest': async (h, s, b) => { const r = await h.assistive.suggest(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: assistUrl }); },
  '/v1/assist/review': async (h, s, b) => ok(200, { ...await h.assistive.review(s, b), drawerUrl: assistUrl }),
};
export async function batch11Json(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<Record<string, unknown> | undefined> {
  if (path === '/v1/bank') return await h.bankSettlement.overview(session, { statement: q.get('statement') });
  if (path === '/v1/assist') return await h.assistive.overview(session, { case: q.get('case') });
  return undefined;
}
export async function batch11TemplePage(h: HospitalityServices, session: string, [a, b, c, d]: (string | undefined)[]): Promise<Routed | undefined> {
  if (a === 'assistive-helpers' && !b) return assistPage(h.assistive, session);
  if (a === 'bank-reconciliation' && !d && (!b || (b === 'statements' && c))) return bankPage(h.bankSettlement, session, c ?? null);
  return undefined;
}
