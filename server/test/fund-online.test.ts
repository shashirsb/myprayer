// Red Team Phase 4: online giving per fund. Off by default; the Hundi administrator asks, the EO approves, the District Commissioner decides;
// the EO may stop one fund at once and starting again goes to the DC; counter donations are never affected; the temple switch still applies.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { armTestSwitches } from '../src/test-switches.ts';
import { fundWorld } from './fund-world.ts';

test('a fund goes online only after the administrator asks, the EO approves and the DC decides; the EO can stop it at once', async () => {
  armTestSwitches({ onlineOpen: true, areas: ['giving', 'stays', 'amenity-booking'], fundGate: true });
  try {
    const w = await fundWorld({ activate: ['a', 'b'] });
    const { h } = w;
    const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
    const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
    w.minute();
    const admin = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'hundi-administrator'));
    const eo = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
    const code = w.code('a');
    const info = async () => (await h.request(`/v1/public/temples/${code}/giving`)).json();
    // Default: no fund is offered online, giving is refused, the counter still works.
    assert.deepEqual((await info()).funds, []);
    const give = (fund: string) => h.request(`/v1/public/temples/${code}/giving/give`, '', { fund, amount: 101, name: 'Ravi Kumar', requestKey: 'online-' + fund + '-' + Math.random().toString(36).slice(2, 12) });
    assert.equal((await give('annadana')).json().error, 'invalid_fund');
    assert.equal((await w.donate('a', { fund: 'annadana' })).status, 201, 'the counter is unaffected');
    // The administrator asks; an ask without a reason, or by a cashier, is refused.
    assert.equal((await h.request('/v1/funds/online', admin, { fund: 'annadana', enable: 'true', reason: '' })).status, 400);
    assert.equal((await h.request('/v1/funds/online', w.counter.a, { fund: 'annadana', enable: 'true', reason: 'Devotees ask for it' })).status, 403);
    const asked = await h.request('/v1/funds/online', admin, { fund: 'annadana', enable: 'true', reason: 'Devotees ask for it' });
    assert.equal(asked.status, 200, asked.text);
    assert.equal(asked.json().online.next, 'executive-officer');
    assert.deepEqual((await info()).funds, [], 'asking is not enough');
    assert.equal((await h.request('/v1/funds/online', admin, { fund: 'annadana', enable: 'true', reason: 'again please' })).status, 409, 'one ask at a time');
    // The person who asked cannot approve; the DC cannot skip the EO.
    assert.equal((await h.request('/v1/funds/online/decide', admin, { fund: 'annadana', decision: 'approve', reason: 'self approve' })).status, 403);
    assert.equal((await h.request('/v1/funds/online/decide', w.approver, { temple: w.temple('a'), fund: 'annadana', decision: 'approve', reason: 'skip the EO' })).status, 403);
    const eoOk = await h.request('/v1/funds/online/decide', eo, { fund: 'annadana', decision: 'approve', reason: 'Fine for the temple' });
    assert.equal(eoOk.status, 200, eoOk.text);
    assert.equal(eoOk.json().online.next, 'district-commissioner');
    assert.deepEqual((await info()).funds, [], 'the EO alone is not enough');
    assert.equal((await h.request('/v1/funds/online/decide', eo, { fund: 'annadana', decision: 'approve', reason: 'EO again' })).status, 403, 'the EO cannot be the DC');
    // The DC of another district cannot decide it; the DC of this district can.
    assert.equal((await h.request('/v1/funds/online/decide', w.approverDist2, { temple: w.temple('a'), fund: 'annadana', decision: 'approve', reason: 'wrong district' })).status, 403);
    const dcOk = await h.request('/v1/funds/online/decide', w.approver, { temple: w.temple('a'), fund: 'annadana', decision: 'approve', reason: 'Approved' });
    assert.equal(dcOk.status, 200, dcOk.text);
    assert.deepEqual((await info()).funds.map((f: { id: string }) => f.id), ['annadana'], 'only the approved fund is offered');
    const g = await give('annadana');
    assert.equal(g.status, 201, g.text);
    assert.equal((await give('general')).json().error, 'invalid_fund', 'another fund stays counter only');
    // The EO stops it at once; a payment already started still settles; starting again goes to the DC.
    assert.equal((await h.request('/v1/funds/online/suspend', admin, { fund: 'annadana', reason: 'not the EO' })).status, 403);
    const stop = await h.request('/v1/funds/online/suspend', eo, { fund: 'annadana', reason: 'Suspected misuse of the page' });
    assert.equal(stop.status, 200, stop.text);
    assert.deepEqual((await info()).funds, []);
    assert.equal((await give('annadana')).json().error, 'invalid_fund');
    const paid = (await h.request(`/v1/public/temples/${code}/giving/pay`, '', { intent: g.json().intent })).json();
    assert.equal(paid.paid, true, 'a payment already started settles');
    const resume = await h.request('/v1/funds/online/suspend', eo, { fund: 'annadana', resume: 'true', reason: 'Checked and safe' });
    assert.equal(resume.status, 200, resume.text);
    assert.deepEqual((await info()).funds, [], 'still stopped until the DC decides');
    assert.equal((await h.request('/v1/funds/online/decide', w.approver, { temple: w.temple('a'), fund: 'annadana', decision: 'approve', reason: 'Resume' })).status, 200);
    assert.deepEqual((await info()).funds.map((f: { id: string }) => f.id), ['annadana']);
    // Temple B is untouched; the audit trail holds every step.
    assert.deepEqual((await h.request(`/v1/public/temples/${w.code('b')}/giving`)).json().funds, []);
    const events = (await h.events()).filter(e => e.action.startsWith('funds.online.'));
    assert.ok(events.filter(e => e.outcome === 'denied').length >= 5);
    assert.ok(events.filter(e => e.outcome === 'allowed').length >= 6);
  } finally { armTestSwitches({ onlineOpen: true, areas: ['giving', 'stays', 'amenity-booking'] }); }
});
