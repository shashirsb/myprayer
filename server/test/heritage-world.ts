// Shared world for the Jewellery & Heritage tests (module 15): the hospitality world with the heritage module and Fund Collection active at temples A and B,
// signed-in personas and item helpers that go through the real endpoints. Clock: Sunday 2027-01-10 10:00 IST. Values stay at or below the synthetic
// authority limit (₹50,000) except where a test says otherwise.
//   clerk      demo-asset-custodian (asset.custody.record: intake, custody)    custodian2  demo-second-custodian (a different custodian)
//   valuer     demo-asset-valuer (asset.valuation.record)                       finance     demo-finance-approver (adjustment.approve)
//   admin      demo-tariff-approver (appointed-administrator, policy.approve)    officer     demo (executive officer, slot.configure; the same person as every super-user role)
//   lead       demo as ritual-lead (ritual.schedule.propose: asks for issues, not the EO, so the same-person rule applies)
//   accountant demo accountant@temple (finance.reconcile)                        priest      demo-priest, priest2 demo-second-priest (ritual-worker)
import assert from 'node:assert/strict';
import { demoApprover, demoAssetCustodian, demoAssetValuer, demoFinanceApprover, demoLogin, demoPriest, demoSecondCustodian, demoSecondPriest } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

type Reply = { status: number; text: string; json: () => Record<string, any> };
export async function heritageWorld(options: { activate?: T[]; fundsActive?: T[] } = {}) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], heritage: options.activate ?? ['a', 'b'] } });
  const h = w.h;
  for (const t of options.fundsActive ?? options.activate ?? ['a', 'b']) {
    const proposed = await h.request('/v1/funds/module/propose', w.operator, { temple: w.temple(t), state: 'active', reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/funds/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  }
  type Both = { a: string; b: string };
  const p = {} as { lead: Both; clerk: Both; custodian2: Both; valuer: Both; finance: Both; admin: Both; officer: Both; accountant: Both; priest: Both; priest2: Both; auditor: string; selfAdmin: string; ministry1: string; ministry2: string; state: string; operator: string; regApprover: string; ruleDecider: string };
  const signAll = async () => {
    w.minute();
    p.clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
    p.custodian2 = { a: await h.signIn(demoSecondCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoSecondCustodian, 'asset-custodian@temple-b') };
    p.valuer = { a: await h.signIn(demoAssetValuer, 'asset-valuer@temple-a'), b: await h.signIn(demoAssetValuer, 'asset-valuer@temple-b') };
    w.minute();
    p.finance = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
    p.admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
    p.officer = { a: await h.signIn(demoLogin, 'executive-officer@temple-a'), b: await h.signIn(demoLogin, 'executive-officer@temple-b') };
    w.minute();
    p.accountant = { a: await h.signIn(demoLogin, 'accountant@temple-a'), b: await h.signIn(demoLogin, 'accountant@temple-b') };
    p.priest = { a: await h.signIn(demoPriest, 'ritual-worker@temple-a'), b: await h.signIn(demoPriest, 'ritual-worker@temple-b') };
    p.priest2 = { a: await h.signIn(demoSecondPriest, 'ritual-worker@temple-a'), b: '' };
    p.lead = { a: await h.signIn(demoLogin, 'ritual-lead@temple-a'), b: '' };   // asks for ritual issues without being the executive officer
    p.selfAdmin = await h.signIn(demoLogin, 'appointed-administrator@temple-a');   // the same person as the officer
    p.auditor = await h.signIn(demoLogin, 'auditor@temple-a');
    w.minute();
    p.ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
    p.ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
    p.state = await h.signIn(demoLogin, 'state-oversight-reader@state');
    p.ruleDecider = await h.signIn(demoLogin, 'registry-approver@state');
    p.operator = w.operator;
    p.regApprover = w.approver;
    w.minute();
  };
  await signAll();
  const jump = async (ms: number) => { h.advance(ms); h.resetSessions(); w.minute(); await signAll(); };
  const hours = (n: number) => jump(n * 3_600_000);
  const req = (path: string, who: string, body?: Record<string, unknown>): Promise<Reply> => h.request(path, who, body) as Promise<Reply>;
  const ok = async (reply: Promise<Reply>, status = 200) => { const r = await reply; assert.equal(r.status, status, r.text); return r.json(); };
  const refused = async (reply: Promise<Reply>, status: number, reason: string) => {
    const r = await reply;
    assert.equal(r.status, status, r.text);
    const last = [...await h.events()].reverse().find(e => e.outcome === 'denied');
    assert.ok(last, 'a refusal is recorded');
    assert.equal(last.reason, reason, JSON.stringify(last));
    return r;
  };
  const id = { clerk: demoAssetCustodian, custodian2: demoSecondCustodian, valuer: demoAssetValuer, finance: demoFinanceApprover, admin: demoApprover, officer: demoLogin, priest: demoPriest, priest2: demoSecondPriest };
  const day = w.day;
  // Local IST datetime-local text (yyyy-mm-ddThh:mm) for an offset in hours from the world's clock.
  const local = (hoursFromNow: number) => new Date(h.clock().getTime() + hoursFromNow * 3_600_000 + 5.5 * 3_600_000).toISOString().slice(0, 16);
  const intake = (fields: Record<string, unknown> = {}, who = p.clerk.a) => req('/v1/heritage/intake', who, { requestKey: w.next('jhi'), source: 'gift', reference: 'GIFT-REG-' + w.next('g').slice(-4), kind: 'deity-ornament', material: 'gold', evidenceRef: 'EVD-' + w.next('e').slice(-4),
    description: 'Synthetic gold kiritam of the utsava murti', quantity: 1, weight: '412.500', condition: 'good', ...fields });
  // An item taken into custody by a custodian other than the clerk who recorded the intake, then valued by a valuer who holds nothing.
  const received = async (fields: Record<string, unknown> = {}, t: T = 'a') => {
    const v = (await ok(intake(fields, p.clerk[t]), 201)).valuable as { id: string; registerNumber: string; version: number };
    await ok(req('/v1/hundi/valuables/custody', p.custodian2[t], { valuable: v.id, registerRef: v.registerNumber, location: 'Synthetic strongroom' }));
    return v;
  };
  const valued = async (fields: Record<string, unknown> = {}, value = '40000', t: T = 'a') => {
    const v = await received(fields, t);
    await ok(req('/v1/heritage/valuation', p.valuer[t], { valuable: v.id, value, basis: 'Synthetic assay and weight valuation' }));
    return v;
  };
  const item = async (valuable: string, who = p.clerk.a) => (await ok(req('/v1/heritage/item?id=' + valuable, who))).valuable as Record<string, any>;
  const detail = async (kind: string, rec: string, who = p.clerk.a) => await ok(req(`/v1/heritage/detail?kind=${kind}&id=${rec}`, who));
  const requestIssue = (valuable: string, fields: Record<string, unknown> = {}, who = p.lead.a) => req('/v1/heritage/issues', who, { requestKey: w.next('jis'), valuable, recipient: id.priest,
    occasion: 'Synthetic Brahmotsava procession', purpose: 'Adorn the utsava murti', nonRitualReason: 'Synthetic test use outside a scheduled ritual', outAt: local(1), dueBack: local(9), ...fields });
  const issued = async (valuable: string, t: T = 'a') => {
    const r = (await ok(requestIssue(valuable), 201)).issue as { id: string };
    await ok(req('/v1/heritage/issues/authorise', p.admin[t], { issue: r.id, decision: 'authorise', reason: 'Synthetic authorisation' }));
    return r;
  };
  return { ...w, h, p, id, signAll, jump, hours, req, ok, refused, day, local, intake, received, valued, item, detail, requestIssue, issued };
}
