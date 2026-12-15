// Every refund ends with the Executive Officer (Shashi, 2026-12-14; docs/design/Temple-approval-routing.md): the temple's finance
// approver checks it, then the EO (a different person from the requester and the checker) approves. These helpers give both steps
// for tests whose subject is what happens before or after the approval, using the demo's finance approver and EO personas.
import assert from 'node:assert/strict';
import { demoFinanceApprover, demoGrantApprover } from '../dev/demo.ts';

type Res = { status: number; text: string; json(): any };
type H = {
  signIn(login: string, seat: string): Promise<string>;
  request(path: string, session: string, body?: unknown): Promise<Res>;
  hospitalityStore: { find(collection: string, query: Record<string, unknown>, limit?: number): Promise<any[]> };
};

const seat = (institution: string) => institution.replace(/^syn-/, '');
const sessions = new WeakMap<object, Map<string, { checker: string; eo: string }>>();
async function people(h: H, institution: string, fresh = false) {
  const byTemple = sessions.get(h) ?? new Map<string, { checker: string; eo: string }>();
  sessions.set(h, byTemple);
  if (fresh || !byTemple.has(institution)) byTemple.set(institution, {
    checker: await h.signIn(demoFinanceApprover, 'finance-approver@' + seat(institution)),
    eo: await h.signIn(demoGrantApprover, 'executive-officer@' + seat(institution)),
  });
  return byTemple.get(institution)!;
}

// Check and approve every refund waiting at the temple: counter, amenity, deposit and hall refunds, and held online refunds.
export async function approveRefunds(h: H, institution = 'syn-temple-a', opts: { fresh?: boolean } = {}) {
  const { checker, eo } = await people(h, institution, opts.fresh);
  let n = 0;
  for (const a of await h.hospitalityStore.find('refundApprovals', { institution }, 1000)) {
    if (a.status === 'checking') { const r = await h.request('/v1/refund-approvals/check', checker, { approval: a.id }); assert.equal(r.status, 200, r.text); }
    if (a.status === 'checking' || a.status === 'awaiting_eo') {
      const r = await h.request('/v1/refund-approvals/decide', eo, { approval: a.id, decision: 'approve' });
      assert.equal(r.status, 200, r.text); n++;
    }
  }
  for (const o of await h.hospitalityStore.find('payments', { institution }, 1000)) {
    if (o.status !== 'refund_pending' || !o.approval || o.approval.decided) continue;
    if (!o.approval.check) { const r = await h.request('/v1/hospitality/payments/refund-check', checker, { order: o.id }); assert.equal(r.status, 200, r.text); }
    const r = await h.request('/v1/hospitality/payments/refund-decide', eo, { order: o.id, decision: 'approve' });
    assert.equal(r.status, 200, r.text); n++;
  }
  return n;
}

// Pay a refund through the two approvals: the first attempt records the request, both approvals are given, then it is paid.
export async function payApproved(h: H, pay: () => Promise<Res>, institution = 'syn-temple-a') {
  const first = await pay();
  if (first.status >= 300 || !first.json().awaitingApproval) return first;
  await approveRefunds(h, institution);
  return pay();
}

// Ticket refunds: the finance approver gives the first-level check; returns the EO's session, who then decides.
export async function checkTicketRefund(h: H & { refundStore: { refundsById: Map<string, any> } }, refund: string, institution = 'syn-temple-a', opts: { fresh?: boolean } = {}) {
  const { checker, eo } = await people(h, institution, opts.fresh);
  const check = h.refundStore.refundsById.get(refund)?.workflowCheck;
  if (check?.state === 'waiting') {
    const r = await h.request('/v1/workflow/verify', checker, { kind: 'refunds', id: refund, check: check.id });
    assert.equal(r.status, 200, r.text);
  }
  return eo;
}
// The temple's Executive Officer (the demo's grant approver persona), who approves refunds.
export const refundEo = async (h: H, institution = 'syn-temple-a', opts: { fresh?: boolean } = {}) => (await people(h, institution, opts.fresh)).eo;
