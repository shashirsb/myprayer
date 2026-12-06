// Shared synthetic fund-collection world for the fund tests: the demo handler, signed-in personas per role and temple, and helpers.
import assert from 'node:assert/strict';
import { demoApprover, demoAssetCustodian, demoAssetValuer, demoFinanceApprover, demoLogin, demoRegistryApprover, demoRegistryOperator, demoSecondCustodian } from '../dev/demo.ts';
import { istDay } from '../src/settlement.ts';
import { harness } from './demo-harness.ts';

export type T = 'a' | 'b';
export async function fundWorld(options: { activate?: T[]; env?: Record<string, string> } = {}) {
  const h = await harness({ env: options.env });
  const minute = () => h.advance(61_000);   // sign-in is throttled to 5 per login per minute
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const approverDist2 = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-2');
  const counter = { a: await h.signIn(demoLogin, 'donation-counter-worker@temple-a'), b: await h.signIn(demoLogin, 'donation-counter-worker@temple-b') };
  const accountant = { a: await h.signIn(demoLogin, 'accountant@temple-a'), b: await h.signIn(demoLogin, 'accountant@temple-b') };
  minute();
  const hundi = { a: await h.signIn(demoLogin, 'hundi-counter@temple-a'), b: await h.signIn(demoLogin, 'hundi-counter@temple-b') };
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');   // same person as every super-user role
  const selfApprover = await h.signIn(demoLogin, 'finance-approver@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  minute();
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  const custodianSelf = await h.signIn(demoLogin, 'asset-custodian@temple-a');
  const reviewer = { a: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'), b: await h.signIn(demoFinanceApprover, 'finance-approver@temple-b') };
  const admin = { a: await h.signIn(demoApprover, 'appointed-administrator@temple-a'), b: await h.signIn(demoApprover, 'appointed-administrator@temple-b') };
  const custodian = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const custodian2 = await h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');
  const valuer = await h.signIn(demoAssetValuer, 'asset-valuer@temple-a');
  minute();
  const ministryFinance = await h.signIn(demoLogin, 'ministry-finance-reviewer@state');
  const temple = (t: T) => 'syn-temple-' + t;
  const code = (t: T) => h.registryStore.temples.get(temple(t))!.registryCode;
  const today = istDay(h.clock());
  const setModule = async (t: T, state: string, who = approver) => {
    const proposed = await h.request('/v1/funds/module/propose', operator, { temple: temple(t), state, reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    const decided = await h.request('/v1/funds/module/decide', who, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  };
  for (const t of options.activate ?? ['a', 'b']) await setModule(t, 'active');
  let k = 0;
  const donate = (t: T, fields: Record<string, unknown> = {}, who = counter[t]) => h.request('/v1/funds/donations', who, {
    requestKey: 'don-key-' + String(++k).padStart(6, '0'), fund: 'general', amount: '501', mode: 'cash', donorKind: 'named', donor: { name: 'Lakshmi Devi Rao', phone: '9876501234' }, ...fields });
  const remit = (t: T, receipts: string[], amount: string, fields: Record<string, unknown> = {}, who = accountant[t]) =>
    h.request('/v1/funds/remittances', who, { reference: 'DEP-' + String(++k).padStart(5, '0'), kind: 'bank_deposit', depositedOn: today, amount, receipts, ...fields });
  const box = async (t: T, boxCode = 'HB-0' + (++k), seal = 'SEAL-' + (1000 + k)) => {
    const r = await h.request('/v1/hundi/boxes', hundi[t], { code: boxCode, location: 'Synthetic sanctum entrance', fund: 'general', seal });
    assert.equal(r.status, 201, r.text);
    return r.json().box as { id: string; code: string; seal: { number: string } };
  };
  const open = (boxId: string, fields: Record<string, unknown> = {}, t: T = 'a') => h.request('/v1/hundi/openings', hundi[t], { box: boxId, requestKey: 'hun-key-' + String(++k).padStart(6, '0'), sealIntact: 'yes', ...fields });
  const count = (opening: string, lines: Record<string, string> = { n500: '10', n100: '7', c10: '3' }, extra: Record<string, unknown> = {}, t: T = 'a') =>
    h.request('/v1/hundi/openings/count', hundi[t], { opening, lines, ...extra });
  const witness = (opening: string, who: string, observedTotal: string, decision = 'attest', reason?: string) =>
    h.request('/v1/hundi/openings/witness', who, { opening, decision, observedTotal, ...(reason ? { reason } : {}) });
  const finalize = (opening: string, newSeal = 'SEAL-N' + (++k), t: T = 'a') => h.request('/v1/hundi/openings/finalize', hundi[t], { opening, newSeal });
  const review = (opening: string, exception: string, decision: string, who = reviewer.a) => h.request('/v1/hundi/exceptions/review', who, { opening, exception, decision, reason: 'Synthetic review decision' });
  const funds = async () => (await h.events()).filter(e => /^(funds|hundi)\./.test(e.action));
  // A ready-to-finalize opening with 5,730.00 counted (10 x 500 + 7 x 100 + 3 x 10 coins).
  const counted = async (t: T = 'a') => {
    const b = await box(t);
    const o = (await open(b.id, { sealFound: b.seal.number }, t)).json().opening;
    assert.equal((await count(o.id, undefined, undefined, t)).status, 200);
    return { box: b, opening: o as { id: string; number: string } };
  };
  return { h, minute, custodian2, valuer, ministryFinance, operator, approver, approverDist2, counter, accountant, hundi, officer, selfApprover, gate, auditor, custodianSelf, custodian, reviewer, admin, temple, code, today,
    setModule, donate, remit, box, open, count, witness, finalize, review, funds, counted };
}

