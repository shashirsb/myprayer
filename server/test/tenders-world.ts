// Shared world for the Tenders, Contracts & Works tests (module 16): the hospitality world with the tenders module active at temples A and B, signed-in
// personas (panel members, sanctioners and vendor staff are bound to a tender code) and helpers that go through the real endpoints. Clock: Sunday
// 2027-01-10 10:00 IST. Personas:
//   officer     demo-tender-officer (procurement-officer)             sanction  demo-tariff-approver (appointed-administrator: sanction, vendor verification)
//   panel       demo-tender-panel-1..4 (evaluation-panel-member)      signers   demo-tender-sanctioner-1..3 (procurement-sanctioner; the third has a small instrument)
//   vendors     demo-tender-vendor-1, -2 (works-contractor)           engineer  demo-maintenance-supervisor     certifier  demo-works-certifier
//   accountant  demo-tender-accountant                                finance   demo-finance-approver
import { demoApprover, demoFinanceApprover, demoMaintenanceSupervisor, demoRegistryApprover, demoRegistryOperator, demoTenderAccountant, demoTenderOfficer, demoTenderPanel, demoTenderSanctioners,
  demoTenderVendorStaff, demoWorksCertifier, demoLogin, tenderVendorRefs } from '../dev/demo.ts';
import { istDay } from '../src/settlement.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

const DAY = 86_400_000;
export type Tender = { id: string; code: string; number: string; version: number; status: string; estimateMinor: number; emdMinor: number; bidDueAt: string; items: { code: string }[]; report?: { lowCompetition?: boolean; checksum: string; recommended?: { bidId: string; vendorId: string; totalMinor: number } }; award?: { status: string; signatures: unknown[]; required: number } };
export type Contract = { id: string; code?: string; number: string; version: number; status: string; valueMinor: number; endDay: string; startDay: string; milestones: { id: string; name: string; weight: number; status: string; progress: number }[]; items: { code: string; quantity: number; rateMinor: number }[] };
export async function tendersWorld(options: { env?: Record<string, string>; activate?: { tenders?: T[]; prasada?: T[]; sanitation?: T[]; procurement?: T[] } } = {}) {
  const w = await hospitalityWorld({ ...(options.env ? { env: options.env } : {}), activate: { accommodation: [], prasada: options.activate?.prasada ?? [], sanitation: options.activate?.sanitation ?? [], tenders: options.activate?.tenders ?? ['a', 'b'] } });
  // Pre-GCP batch 4: the procurement module, through the two-person Ministry decision (src/procurement.ts links bills, tax and journal to it).
  for (const t of options.activate?.procurement ?? []) {
    const p = await w.h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'procurement', state: 'active', reason: 'Synthetic procurement activation' });
    if (p.status !== 201) throw new Error(p.text);
    await w.ok(w.h.request('/v1/hospitality/module/decide', w.approver, { change: p.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  }
  const h = w.h;
  const ok = w.ok;
  const req = (path: string, who: string, body?: Record<string, unknown>) => h.request(path, who, body);
  const day = (n: number) => addDays(w.today, n);
  // Sessions, kept until the clock jumps (sessions expire like real ones); a fresh sign-in advances the clock by 15 s (sign-in is throttled per login).
  const cache = new Map<string, string>();
  const as = async (login: string, role: string, t: T = 'a', code?: string) => {
    const assignment = role + '@temple-' + t + (code ? ':' + code : '');
    const key = login + ' ' + assignment;
    const known = cache.get(key);
    if (known) return known;
    h.advance(15_000);
    const session = await h.signIn(login, assignment);
    cache.set(key, session);
    return session;
  };
  const jump = async (ms: number) => { h.advance(ms); h.resetSessions(); cache.clear(); w.minute(); };
  const at = async (dayText: string, hhmm: string) => jump(istInstant(dayText, hhmm).getTime() - h.clock().getTime());
  const who = {
    officer: (t: T = 'a') => as(demoTenderOfficer, 'procurement-officer', t),
    sanction: (t: T = 'a') => as(demoApprover, 'appointed-administrator', t),
    sanction2: (t: T = 'a') => as(demoLogin, 'appointed-administrator', t),
    exec: (t: T = 'a') => as(demoLogin, 'executive-officer', t),
    panel: (i: number, code: string, t: T = 'a') => as(demoTenderPanel[i]!, 'evaluation-panel-member', t, code),
    signer: (i: number, code: string, t: T = 'a') => as(demoTenderSanctioners[i]!, 'procurement-sanctioner', t, code),
    vendor: (i: number, code: string, t: T = 'a') => as(demoTenderVendorStaff[i]!, 'works-contractor', t, code),
    engineer: (t: T = 'a') => as(demoMaintenanceSupervisor, 'maintenance-supervisor', t),
    certifier: (t: T = 'a') => as(demoWorksCertifier, 'works-certifier', t),
    accountant: (t: T = 'a') => as(demoTenderAccountant, 'accountant', t),
    finance: (t: T = 'a') => as(demoFinanceApprover, 'finance-approver', t),
  };
  const ministry = async () => ({
    operator: await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'),
    approver: await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'),
    ruleDecider: await h.signIn(demoLogin, 'registry-approver@state'),
    d1: await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'),
    d2: await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2'),
    state: await h.signIn(demoLogin, 'state-oversight-reader@state'),
  });
  const items = 'PLINTH; Plinth repair; cum; 10; 2000\nPAINT; Wall painting; sqm; 100; 100';   // estimate 20000 + 10000 = ₹30,000
  // A tender (default: temple A, estimate ₹30,000, due 9 days from now at 15:00): created by the officer.
  const create = async (fields: Record<string, unknown> = {}, t: T = 'a') => (await ok(req('/v1/tenders', await who.officer(t), { requestKey: w.next('tnd'), code: 'TND-1', title: 'Repair of the prakara wall',
    scope: 'Repair the plinth and repaint the outer wall of the prakara (synthetic).', category: 'works', items, bidDueDay: addDays(istDay(h.clock()), 9), bidDueTime: '15:00', ...fields }))).tender as Tender;
  const detail = async (id: string, session: string) => (await ok(req('/v1/tenders/detail?id=' + id, session), 200));
  const fresh = async (id: string, session?: string) => (await detail(id, session ?? await who.officer())).tender as Tender;
  // Draft, routed, sanctioned and published.
  const published = async (fields: Record<string, unknown> = {}, t: T = 'a') => {
    const tender = await create(fields, t);
    await ok(req('/v1/tenders/route', await who.officer(t), { tender: tender.id }), 200);
    await ok(req('/v1/tenders/sanction', await who.sanction(t), { tender: tender.id, decision: 'approve', reason: 'Synthetic sanction of the estimate' }), 200);
    await ok(req('/v1/tenders/publish', await who.officer(t), { tender: tender.id }), 200);
    return fresh(tender.id, await who.officer(t));
  };
  // A verified vendor (registered by the officer, verified by the sanctioner role).
  const vendors = new Map<string, string>();
  const vendor = async (n: number, t: T = 'a', categories = 'works') => {
    const known = vendors.get(t + n + categories);
    if (known) return known;
    const v = (await ok(req('/v1/tenders/vendors', await who.officer(t), { requestKey: w.next('ven'), name: 'Synthetic Builders ' + n, registrationRef: tenderVendorRefs[n - 1] ?? 'SYN-REG-20' + String(n).padStart(2, '0'),
      city: 'Mysuru', categories }))).vendor as { id: string; version: number };
    await ok(req('/v1/tenders/vendors/verify', await who.sanction(t), { vendor: v.id, outcome: 'verified', note: 'Synthetic verification' }), 200);
    vendors.set(t + n + categories, v.id);
    return v.id;
  };
  // Bids at per-item rate factors of the estimate (item rates 2000 and 100), recorded by the officer.
  const bid = async (tender: Tender, vendorId: string, factor = 1, fields: Record<string, unknown> = {}, t: T = 'a') => req('/v1/tenders/bids', await who.officer(t), { tender: tender.id, vendor: vendorId, requestKey: w.next('bid'),
    rates: { PLINTH: String(Math.round(2000 * factor)), PAINT: String(Math.round(100 * factor)) }, emdReference: 'DD-' + w.next('emd').slice(-6), emdAmount: tender.emdMinor / 100, ...fields });
  // After the due time: opened by the officer with the panel present.
  const open = async (tender: Tender, code = tender.code, t: T = 'a', present = [demoTenderPanel[0]!, demoTenderPanel[1]!]) => {
    await jump(istInstant(tender.bidDueAt.slice(0, 10), '15:30').getTime() - h.clock().getTime() + 0);
    return req('/v1/tenders/open', await who.officer(t), { tender: tender.id, present: present.join('\n') });
  };
  const declare = async (tender: Tender, indices = [0, 1], t: T = 'a') => { for (const i of indices) await ok(req('/v1/tenders/conflicts', await who.panel(i, tender.code, t), { tender: tender.id, conflicted: 'false', note: 'No interest in any bidder' }), 200); };
  const evaluate = async (tender: Tender, bidId: string, qualified = true, indices = [0, 1], t: T = 'a') => { for (const i of indices) await ok(req('/v1/tenders/evaluations', await who.panel(i, tender.code, t), { tender: tender.id, bid: bidId, qualified: String(qualified), reason: 'Synthetic technical evaluation' }), 200); };
  // The complete path to an evaluated tender: three vendors bidding at 1.0, 0.9 and 1.1 of the estimate (the lowest, vendor 2, is recommended).
  const evaluated = async (fields: Record<string, unknown> = {}, t: T = 'a') => {
    const tender = await published(fields, t);
    const v = [await vendor(1, t), await vendor(2, t), await vendor(3, t)];
    const bids: { id: string }[] = [];
    for (const [i, f] of [1, 0.9, 1.1].entries()) bids.push((await ok(bid(tender, v[i]!, f, {}, t))).bid);
    await ok(open(tender, tender.code, t), 200);
    await declare(tender, [0, 1], t);
    for (const b of bids) await evaluate(tender, b.id, true, [0, 1], t);
    await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, tender.code, t), { tender: tender.id }), 200);
    return { tender: await fresh(tender.id, await who.officer(t)), vendors: v, bids };
  };
  const awarded = async (fields: Record<string, unknown> = {}, t: T = 'a') => {
    const e = await evaluated(fields, t);
    await ok(req('/v1/tenders/award', await who.signer(0, e.tender.code, t), { tender: e.tender.id, decision: 'approve', reason: 'Synthetic award approval' }), 200);
    return { ...e, tender: await fresh(e.tender.id, await who.officer(t)) };
  };
  // Contract days: counted from the test's start, or from today when the clock has moved a long way (a second contract in one test).
  const at0 = (n: number) => istDay(h.clock()) > day(8) ? addDays(istDay(h.clock()), n === 10 ? 1 : n) : day(n);
  const contract = async (tender: Tender, fields: Record<string, unknown> = {}, t: T = 'a') => (await ok(req('/v1/works/contracts', await who.officer(t), { requestKey: w.next('wc'), tender: tender.id, startDay: at0(10), endDay: at0(130),
    securityReference: 'BG-SYN-001', securityAmount: Math.ceil(((tender.report?.recommended?.totalMinor ?? 0) * 5) / 100) / 100,
    milestones: 'Plinth repair; ' + at0(60) + '; 50\nPainting; ' + at0(120) + '; 50', ...fields }))).contract as Contract;
  const contractView = async (id: string, session: string) => (await ok(req('/v1/works/contract?id=' + id, session), 200));
  // Awarded tender, contract drafted, accepted by the vendor's staff, executed by a second sanctioner; the clock moved to the start day.
  const active = async (fields: Record<string, unknown> = {}, t: T = 'a') => {
    const a = await awarded(fields, t);
    let c = await contract(a.tender, {}, t);
    await ok(req('/v1/works/contracts/accept', await who.vendor(1, a.tender.code, t), { contract: c.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-0001' }), 200);
    await ok(req('/v1/works/contracts/execute', await who.signer(1, a.tender.code, t), { contract: c.id, reason: 'Synthetic execution' }), 200);
    c = (await contractView(c.id, await who.officer(t))).contract as Contract;
    return { ...a, contract: c };
  };
  const rule = async (id: string, parameters: Record<string, unknown> = {}, jurisdiction = 'syn-dist-1') => {
    const m = await ministry();
    const v = (await ok(req('/v1/hospitality/rules/propose', m.operator, { rule: id, jurisdiction, text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version;
    await ok(req('/v1/hospitality/rules/review', m.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    return (await ok(req('/v1/hospitality/rules/decide', m.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today,
      authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200)).version;
  };
  const events = async () => (await h.events()).filter(e => /^(tender|works)\./.test(e.action));
  return { w, h, ok, req, day, as, who, ministry, jump, at, items, create, detail, fresh, published, vendor, bid, open, declare, evaluate, evaluated, awarded, contract, contractView, active, rule, events, DAY };
}
export type TendersWorld = Awaited<ReturnType<typeof tendersWorld>>;
