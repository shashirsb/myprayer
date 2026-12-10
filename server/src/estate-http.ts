// JSON endpoints for the module 9 lease lifecycle and revenue office (pre-GCP batch 5: M09-01 … M09-03). Each service authorizes, scopes and
// audits; this table only maps a path to a call and to the drawer to refresh afterwards.
import type { HospitalityServices } from './hospitality-services.ts';
import { estateRecordUrl, leaseUrl, receiptUrl, statementUrl, estateExportsUrl, propertyUrl } from './estate-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const made = (r: { replayed?: boolean }, drawerUrl: string) => ok(r.replayed === false ? 201 : 200, { ...r, drawerUrl });
const rec = (x: unknown) => estateRecordUrl((x as { id: string }).id);

export const estateRoutes: Record<string, Handler> = {
  // M09-01: auctions, deeds, deposits, renewal, closure
  '/v1/estate/auctions': async (h, s, b) => { const r = await h.estateLifecycle.openAuction(s, b); return made(r, rec(r.record)); },
  '/v1/estate/auctions/bids': async (h, s, b) => { const r = await h.estateLifecycle.recordBid(s, b); return made(r, rec(r.auction)); },
  '/v1/estate/auctions/close': async (h, s, b) => { const r = await h.estateLifecycle.closeAuction(s, b); return ok(200, { ...r, drawerUrl: rec(r.auction) }); },
  '/v1/estate/deeds': async (h, s, b) => { const r = await h.estateLifecycle.recordDeed(s, b); return made(r, leaseUrl(r.deed.leaseId!)); },
  '/v1/estate/deposits': async (h, s, b) => { const r = await h.estateLifecycle.demandDeposit(s, b); return made(r, rec(r.deposit)); },
  '/v1/estate/deposits/receive': async (h, s, b) => { const r = await h.estateLifecycle.receiveDeposit(s, b); return made(r, rec(r.deposit)); },
  '/v1/estate/deposits/refund': async (h, s, b) => { const r = await h.estateLifecycle.refundDeposit(s, b); return made(r, rec(r.deposit)); },
  '/v1/estate/renewals': async (h, s, b) => { const r = await h.estateLifecycle.proposeRenewal(s, b); return made(r, rec(r.record)); },
  '/v1/estate/renewals/decide': async (h, s, b) => { const r = await h.estateLifecycle.decideRenewal(s, b); return ok(200, { ...r, drawerUrl: rec(r.record) }); },
  '/v1/estate/closures': async (h, s, b) => { const r = await h.estateLifecycle.requestClosure(s, b); return made(r, rec(r.closure)); },
  '/v1/estate/closures/decide': async (h, s, b) => { const r = await h.estateLifecycle.decideClosure(s, b); return ok(200, { ...r, drawerUrl: rec(r.closure) }); },
  // M09-02: revisions, SAMPLE charges, notices, encroachment and case links
  '/v1/estate/revisions': async (h, s, b) => { const r = await h.estateLifecycle.proposeRevision(s, b); return made(r, rec(r.record)); },
  '/v1/estate/revisions/decide': async (h, s, b) => { const r = await h.estateLifecycle.decideRevision(s, b); return ok(200, { ...r, drawerUrl: rec(r.record) }); },
  '/v1/estate/charges/late-fee': async (h, s, b) => { const r = await h.estateLifecycle.assessLateFee(s, b); return made(r, rec(r.charge)); },
  '/v1/estate/charges/tax': async (h, s, b) => { const r = await h.estateLifecycle.assessTax(s, b); return made(r, rec(r.charge)); },
  '/v1/estate/charges/pay': async (h, s, b) => { const r = await h.estateLifecycle.payCharge(s, b); return made(r, rec(r.charge)); },
  '/v1/estate/notices': async (h, s, b) => { const r = await h.estateLifecycle.issueNotice(s, b); return made(r, rec(r.notice)); },
  '/v1/estate/notices/delivery': async (h, s, b) => { const r = await h.estateLifecycle.noticeDelivery(s, b); return made(r, rec(r.notice)); },
  '/v1/estate/encroachments': async (h, s, b) => { const r = await h.estateLifecycle.reportEncroachment(s, b); return made(r, rec(r.encroachment)); },
  '/v1/estate/encroachments/resolve': async (h, s, b) => { const r = await h.estateLifecycle.resolveEncroachment(s, b); return ok(200, { ...r, drawerUrl: rec(r.encroachment) }); },
  '/v1/estate/cases/link': async (h, s, b) => { const r = await h.estateLifecycle.linkCase(s, b); return made(r, rec(r.record)); },
  // M09-03: printed receipts, bank reconciliation, journal export
  '/v1/estate/receipts/print': async (h, s, b) => { const r = await h.estateRevenue.printReceipt(s, b); return made(r, receiptUrl(r.print.data.receiptId)); },
  '/v1/estate/bank/statements': async (h, s, b) => { const r = await h.estateRevenue.importStatement(s, b); return made(r, statementUrl(r.statement.id)); },
  '/v1/estate/bank/clear': async (h, s, b) => { const r = await h.estateRevenue.clearLine(s, b); return made(r, statementUrl(r.statement.id)); },
  '/v1/estate/exports': async (h, s, b) => { const r = await h.estateRevenue.exportJournal(s, b); return made(r, estateExportsUrl); },
};
export { propertyUrl };

// JSON reads (staff session): one lifecycle record, one receipt with its QR payload and prints, bank statements and exports, one statement.
export async function estateReads(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<object | null> {
  if (path === '/v1/estate/record') return h.estateLifecycle.record(session, q.get('id') ?? '');
  if (path === '/v1/estate/receipt') return h.estateRevenue.receipt(session, q.get('id') ?? '');
  if (path === '/v1/estate/bank') { const { temple: _t, ...v } = await h.estateRevenue.statements(session); return v; }
  if (path === '/v1/estate/bank/statement') return h.estateRevenue.statement(session, q.get('id') ?? '');
  return null;
}
