// TF-1 (Shashi 2026-12-19): temples manage their own funds. The Hundi administrator proposes, the Executive Officer approves; only funds in
// use are offered to staff; stopped funds keep their income account; the General fund can never be stopped; the EO's own ask is his decision.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { fundIdFor, nextIncomeCode, withHeads } from '../src/fund-heads.ts';
import { defaultFundPolicy, validPolicy } from '../src/fund-policy.ts';
import { fundWorld } from './fund-world.ts';

test('fund ids, next free code and the applied policy', () => {
  assert.equal(fundIdFor('Vidya fund', new Set()), 'vidya');
  assert.equal(fundIdFor('Vidya Fund', new Set(['vidya'])), 'vidya-2');
  assert.equal(nextIncomeCode(defaultFundPolicy, []), '4140');
  assert.equal(nextIncomeCode(defaultFundPolicy, ['4140']), '4150');
  const head = (fundId: string, origin: 'starter' | 'temple', state: 'active' | 'stopped', name: string, incomeCode: string) =>
    ({ id: 't:' + fundId, institution: 't', fundId, name, purpose: 'x', incomeCode, kind: 'designated' as const, state, origin, version: 1, createdBy: 'p', createdAt: '', history: [] });
  const p = withHeads(defaultFundPolicy, [head('vidya', 'temple', 'active', 'Vidya fund', '4140'), head('goshala', 'starter', 'stopped', 'Goshala fund', '4130'), head('annadana', 'starter', 'active', 'Anna fund', '4110')]);
  assert.deepEqual(p.funds.map(f => f.name), ['General fund', 'Anna fund', 'Jeernoddhara (renovation) fund', 'Vidya fund']);
  assert.equal(p.ledger.fundIncome.vidya, '4140');
  assert.equal(p.ledger.fundIncome.goshala, '4130', 'a stopped fund keeps its income account');
  assert.ok(p.taxCertificate.eligibleFunds.includes('vidya'));
  assert.notEqual(p.version, defaultFundPolicy.version);
  assert.ok(validPolicy(p));
});

test('Hundi administrator proposes funds, the EO approves, staff can then use them', async () => {
  const w = await fundWorld({ activate: ['a', 'b'] });
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, w.h.clock().getTime(), true), id: role + '@final' }; w.h.accounts.get(login)!.assignments.push(a); return a.id; };
  w.minute();
  const admin = await w.h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'hundi-administrator'));
  const eo = await w.h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));

  const page = await w.h.request('/temple/donations/funds', admin);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /Propose a new fund/);
  assert.match(page.text, /href="\/temple\/donations\/funds"/, 'the menu links the Funds page');
  assert.match(page.text, /Pilot values/);
  assert.match((await w.h.request('/temple/donations/funds/new', admin)).text, /value="4140"/, 'the next free code is suggested');
  assert.equal((await w.h.request('/temple/donations/funds', w.counter.a)).status, 404, 'counter staff have no Funds page');

  const ask = (who: string, body: Record<string, unknown>) => w.h.request('/v1/funds/heads', who, body);
  const decide = (who: string, request: string, outcome = 'approve', note?: string) => w.h.request('/v1/funds/heads/decide', who, { request, outcome, ...(note ? { note } : {}) });
  // Checks on the ask.
  assert.equal((await ask(admin, { type: 'add', name: 'General fund', purpose: 'Duplicate', incomeCode: '4900' })).json().error, 'fund_name_taken');
  assert.equal((await ask(admin, { type: 'add', name: 'Vidya fund', purpose: 'Pathashala', incomeCode: '4100' })).json().error, 'income_code_taken');
  assert.equal((await ask(admin, { type: 'add', name: 'Vidya fund', purpose: 'Pathashala', incomeCode: '1200' })).json().error, 'income_code_taken', 'a ledger account code is taken too');
  assert.equal((await ask(admin, { type: 'stop', fund: 'general', reason: 'Not wanted' })).json().error, 'general_fund_cannot_stop');
  assert.equal((await ask(w.counter.a, { type: 'add', name: 'Vidya fund', purpose: 'Pathashala', incomeCode: '4140' })).status, 403);

  const asked = await ask(admin, { type: 'add', name: 'Vidya fund', purpose: 'Veda pathashala students', incomeCode: '4140' });
  assert.equal(asked.status, 201, asked.text);
  const request = asked.json().request;
  assert.equal(request.status, 'pending');
  assert.equal(request.fundId, 'vidya');
  assert.equal((await ask(admin, { type: 'add', name: 'Other fund', purpose: 'Something', incomeCode: '4140' })).json().error, 'income_code_taken', 'a code waiting for approval is taken');
  assert.equal((await w.donate('a', { fund: 'vidya' })).json().error, 'invalid_fund', 'not usable before the EO approves');
  assert.equal((await decide(admin, request.id)).status, 403, 'the Hundi administrator does not decide');
  assert.equal((await decide(eo, request.id, 'send_back')).json().error, 'reason_required');
  assert.match((await w.h.request('/temple/donations/funds', eo)).text, /Waiting for you[\s\S]*Approve fund/);
  assert.equal(await w.h.workCount(eo, 'Fund changes for your approval', '/temple'), 1, 'the EO sees it in his work');
  assert.ok((await w.h.bell(eo)).some(x => x.label === 'Fund change' && x.href.startsWith('/temple/donations/funds')), 'and on the approval bell');
  const approved = await decide(eo, request.id);
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json().request.status, 'approved');

  // Staff now pick it: Register a box, Record a donation; the journal posts to its own income account.
  assert.match((await w.h.request('/temple/hundi/boxes/new', w.hundi.a)).text, /<option value="vidya">Vidya fund<\/option>/);
  assert.match((await w.h.request('/temple/donations/new', w.counter.a)).text, /Vidya fund/);
  const gift = await w.donate('a', { fund: 'vidya' });
  assert.equal(gift.status, 201, gift.text);
  assert.equal(gift.json().receipt.fund.name, 'Vidya fund');
  const box = await w.h.request('/v1/hundi/boxes', w.hundi.a, { code: 'PATH-1', location: 'Pathashala hall', fund: 'vidya', seal: 'S-1' });
  assert.equal(box.status, 201, box.text);
  assert.match((await w.h.request('/temple/donations/ledger', w.accountant.a)).text, /4140/);
  assert.equal((await w.donate('b', { fund: 'vidya' })).json().error, 'invalid_fund', 'another temple does not get it');

  // Stopping: refused while a box points to it; a starter fund without boxes stops; old receipts keep it.
  const stopVidya = await ask(admin, { type: 'stop', fund: 'vidya', reason: 'Pathashala closed' });
  assert.equal(stopVidya.status, 201, stopVidya.text);
  assert.equal((await decide(eo, stopVidya.json().request.id)).json().error, 'fund_has_boxes');
  assert.equal((await w.h.request('/v1/funds/heads/withdraw', admin, { request: stopVidya.json().request.id })).status, 200);
  const goshalaGift = await w.donate('a', { fund: 'goshala' });
  assert.equal(goshalaGift.status, 201);
  const stop = await ask(admin, { type: 'stop', fund: 'goshala', reason: 'Goshala moved to the trust' });
  assert.equal((await ask(admin, { type: 'rename', fund: 'goshala', name: 'Gau fund' })).json().error, 'fund_change_already_pending');
  assert.equal((await decide(eo, stop.json().request.id)).status, 200);
  assert.equal((await w.donate('a', { fund: 'goshala' })).json().error, 'invalid_fund');
  assert.doesNotMatch((await w.h.request('/temple/hundi/boxes/new', w.hundi.a)).text, /Goshala fund/);
  assert.match((await w.h.request('/temple/donations/funds', admin)).text, /Goshala fund[\s\S]*Stopped/);

  // The EO's own ask is his decision at once (same-person rule).
  const own = await ask(eo, { type: 'rename', fund: 'annadana', name: 'Annadana (free meals) fund' });
  assert.equal(own.status, 201, own.text);
  assert.equal(own.json().request.status, 'approved');
  assert.match((await w.h.request('/temple/donations/new', w.counter.a)).text, /Annadana \(free meals\) fund/);
  const restart = await ask(eo, { type: 'restart', fund: 'goshala' });
  assert.equal(restart.json().request.status, 'approved');
  assert.equal((await w.donate('a', { fund: 'goshala' })).status, 201);

  const events = (await w.h.events()).filter(e => e.action.startsWith('funds.heads.'));
  assert.ok(events.some(e => e.action === 'funds.heads.decide' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'funds.heads.propose' && e.outcome === 'denied'));
});
