// Shared synthetic world for the pre-GCP batch 4 procurement tests: the hospitality world (kitchen and prasada active at A and B) with the tenders
// and sanitation modules active, the procurement module activated through the two-person Ministry decision, verified goods vendors and helpers
// that go through the real endpoints. Clock: 2027-01-10 10:00 IST (financial year 2026-27). Personas:
//   kitchen lead demo-person (kitchen-lead)        approver demo-tariff-approver (appointed-administrator; instrument up to ₹50,000)
//   buyer        demo-tender-officer (procurement-officer)     storekeeper demo-asset-custodian (asset-custodian)
//   accountant   demo-tender-accountant (accountant)           finance     demo-finance-approver (finance-approver)
import { demoApprover, demoAssetCustodian, demoFinanceApprover, demoLogin, demoTenderAccountant, demoTenderOfficer, tenderVendorRefs } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';
import assert from 'node:assert/strict';

export async function procurementWorld(options: { procurement?: T[]; sanitation?: T[] } = {}) {
  const w = await hospitalityWorld({ activate: { tenders: ['a', 'b'], sanitation: options.sanitation ?? [] } });
  const h = w.h, ok = w.ok;
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const cache = new Map<string, string>();
  const as = async (login: string, role: string, t: T = 'a', code?: string) => {
    const key = login + ' ' + role + t + (code ?? '');
    const known = cache.get(key);
    if (known) return known;
    h.advance(15_000);
    const session = await h.signIn(login, role + '@temple-' + t + (code ? ':' + code : ''));
    cache.set(key, session);
    return session;
  };
  const who = {
    kitchen: (t: T = 'a') => as(demoLogin, 'kitchen-lead', t),
    exec: (t: T = 'a') => as(demoLogin, 'executive-officer', t),
    approver: (t: T = 'a') => as(demoApprover, 'appointed-administrator', t),
    selfApprover: (t: T = 'a') => as(demoLogin, 'appointed-administrator', t),
    buyer: (t: T = 'a') => as(demoTenderOfficer, 'procurement-officer', t),
    keeper: (t: T = 'a') => as(demoAssetCustodian, 'asset-custodian', t),
    accountant: (t: T = 'a') => as(demoTenderAccountant, 'accountant', t),
    finance: (t: T = 'a') => as(demoFinanceApprover, 'finance-approver', t),
  };
  const activate = async (t: T, state = 'active') => {
    const p = await req('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'procurement', state, reason: 'Synthetic procurement activation' });
    assert.equal(p.status, 201, p.text);
    await ok(req('/v1/hospitality/module/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  };
  for (const t of options.procurement ?? ['a', 'b']) await activate(t);
  const vendorIds = new Map<string, string>();
  const vendor = async (n: number, t: T = 'a', categories = 'goods') => {
    const key = t + n + categories;
    if (vendorIds.has(key)) return vendorIds.get(key)!;
    const v = (await ok(req('/v1/tenders/vendors', await who.buyer(t), { requestKey: w.next('ven'), name: 'Synthetic Supplies ' + n, registrationRef: tenderVendorRefs[n - 1] ?? 'SYN-REG-30' + String(n).padStart(2, '0'),
      city: 'Mysuru', categories }))).vendor as { id: string };
    await ok(req('/v1/tenders/vendors/verify', await who.approver(t), { vendor: v.id, outcome: 'verified', note: 'Synthetic verification' }), 200);
    vendorIds.set(key, v.id);
    return v.id;
  };
  const ingredient = async (code: string, unit: 'g' | 'ml' | 'piece', t: T = 'a') =>
    (await ok(req('/v1/kitchen/ingredients', await who.kitchen(t), { code, name: 'Synthetic ' + code.toLowerCase(), unit }))).ingredient as { id: string };
  const budget = async (amount: number, head = 'KITCHEN', t: T = 'a') => {
    const b = (await ok(req('/v1/procurement/budgets', await who.accountant(t), { requestKey: w.next('bgt'), head, name: 'Kitchen provisions', amount }))).budget as { id: string };
    await ok(req('/v1/procurement/budgets/decide', await who.approver(t), { budget: b.id, decision: 'approve', reason: 'Synthetic allotment approval' }), 200);
    return b.id;
  };
  const indent = async (budgetId: string, lines: string, t: T = 'a', who_ = who.kitchen) =>
    req('/v1/procurement/indents', await who_(t), { requestKey: w.next('ind'), budget: budgetId, purpose: 'Anna dana provisions for the month', requiredBy: w.day(10), lines });
  const approveIndent = async (id: string, t: T = 'a') => ok(req('/v1/procurement/indents/decide', await who.approver(t), { indent: id, decision: 'approve', reason: 'Synthetic indent approval' }), 200);
  const quote = async (indentId: string, vendorId: string, rates: Record<string, string>, t: T = 'a') =>
    req('/v1/procurement/quotes', await who.buyer(t), { requestKey: w.next('qot'), indent: indentId, vendor: vendorId, quoteRef: 'Q-SYN-' + w.next('q').slice(-4), conflict: 'none', validUntil: w.day(20), rates });
  const events = async (prefix = 'procurement.') => (await h.events()).filter(e => e.action.startsWith(prefix));
  return { w, h, ok, req, as, who, activate, vendor, ingredient, budget, indent, approveIndent, quote, events };
}
export type ProcurementWorld = Awaited<ReturnType<typeof procurementWorld>>;
