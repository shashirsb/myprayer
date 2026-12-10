// M05-01 (pre-GCP batch 6): online giving (e-hundi, designated funds) with receipts issued by fund collection on a captured synthetic
// payment, pledges in parts, endowments (recorded, accepted by a second person, funded, obligations performed) and sponsorship dates; the
// fund-module gate, temple isolation, RBAC, donor privacy and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { fundWorld } from './fund-world.ts';

let n = 0;
const rk = () => 'givkey-' + (++n) + '-' + Date.now();

test('e-hundi and designated giving: receipt on capture, nothing on failure, fund ledger and module gate, privacy', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const code = w.code('a');
  const pub = (verb: string, body: object, c = code) => h.request(`/v1/public/temples/${c}/giving/${verb}`, '', body);
  const info = (await h.request(`/v1/public/temples/${code}/giving`)).json();
  assert.equal(info.open, true);
  assert.ok(info.funds.some((f: { id: string }) => f.id === 'annadana'));
  assert.match((await h.request(`/temples/${code}/giving`)).text, /data-form="give"/);
  // Temple B's fund module is not active: closed and refused.
  assert.equal((await h.request(`/v1/public/temples/${w.code('b')}/giving`)).json().open, false);
  assert.equal((await pub('give', { fund: 'general', amount: 101, name: 'Ravi Kumar', requestKey: rk() }, w.code('b'))).json().error, 'funds_module_not_active');
  assert.equal((await pub('give', { fund: 'general', amount: 5, name: 'Ravi Kumar', requestKey: rk() })).json().error, 'amount_out_of_range');
  assert.equal((await pub('give', { fund: 'nope', amount: 101, name: 'Ravi Kumar', requestKey: rk() })).json().error, 'invalid_fund');
  const g = await pub('give', { fund: 'annadana', amount: 1001, name: 'Ravi Kumar Shetty', requestKey: rk() });
  assert.equal(g.status, 201, g.text);
  const paid = (await pub('pay', { intent: g.json().intent })).json();
  assert.deepEqual([paid.status, paid.paid], ['paid', true]);
  assert.match(paid.receipt, /\/DON-\d{4}\/\d{6}$/);
  const receipt = [...h.fundStore.data.donations.values()].find(r => r.number === paid.receipt)!;
  assert.deepEqual([receipt.fund.id, receipt.amountMinor, receipt.paymentSource, receipt.mode, receipt.counter, receipt.donorDisplay, receipt.admission], ['annadana', 100100, 'simulated', 'upi', 'online', 'R••• K••• S•••', 'none']);
  // Replaying the payment issues nothing new.
  assert.equal((await pub('pay', { intent: g.json().intent })).json().receipt, paid.receipt);
  assert.equal([...h.fundStore.data.donations.values()].filter(r => r.paymentReference === g.json().number).length, 1);
  // A failed payment issues nothing; anonymous gifts carry no donor.
  const f = (await pub('give', { fund: 'general', amount: 51, anonymous: true, requestKey: rk() })).json();
  assert.equal((await pub('pay', { intent: f.intent, outcome: 'failed' })).json().status, 'failed');
  const a = (await pub('give', { fund: 'general', amount: 51, anonymous: true, requestKey: rk() })).json();
  const ap = (await pub('pay', { intent: a.intent })).json();
  assert.equal([...h.fundStore.data.donations.values()].find(r => r.number === ap.receipt)!.donorKind, 'anonymous');
  // The donor name is not kept on the gift once the receipt exists; evidence has no name.
  assert.ok(!JSON.stringify([...h.hospitalityStore.data.givingIntents.values()]).includes('Shetty'));
  const events = await h.events();
  assert.ok(!JSON.stringify(events).includes('Shetty'));
  assert.ok(events.some(e => e.action === 'funds.donation.online' && e.actor === 'public:online' && e.detail?.paymentSource === 'simulated'));
  assert.ok(events.some(e => e.action === 'giving.online.give' && e.reason === 'funds_module_not_active'));
  assert.equal(verifyChain(events).ok, true);
  // Staff page: the temple's accountant sees the gifts; temple B's does not.
  assert.match((await h.request('/temple/devotee/giving', w.accountant.a)).text, new RegExp(`data-gift-status="${g.json().number.replace(/\//g, '\\/')}:paid"`));
  assert.doesNotMatch((await h.request('/temple/devotee/giving', w.accountant.b)).text, /GIV\/000001/);
});

test('pledges in parts, sponsorship dates, endowments with a second person and obligations', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { h } = w;
  const code = w.code('a');
  const pub = (verb: string, body: object) => h.request(`/v1/public/temples/${code}/giving/${verb}`, '', body);
  // Pledge: 3 parts of 1,000.
  assert.equal((await pub('pledge', { fund: 'goshala', total: 3000, instalments: 99, phone: '9876500031', name: 'Meera Rao', requestKey: rk() })).json().error, 'invalid_instalments');
  const p = await pub('pledge', { fund: 'goshala', total: 3000, instalments: 3, phone: '9876500031', name: 'Meera Rao', requestKey: rk() });
  assert.equal(p.status, 201, p.text);
  assert.deepEqual(p.json().schedule.map((x: { amountMinor: number }) => x.amountMinor), [100000, 100000, 100000]);
  assert.equal((await pub('pledge-pay', { number: p.json().number, phone: '9876500099', name: 'Meera Rao' })).status, 404);
  for (let i = 1; i <= 3; i++) {
    const part = (await pub('pledge-pay', { number: p.json().number, phone: '9876500031', name: 'Meera Rao' })).json();
    assert.equal(part.instalment, i);
    assert.equal((await pub('pay', { intent: part.intent })).json().status, 'paid');
  }
  const pledge = [...h.hospitalityStore.data.givingPledges.values()][0];
  assert.equal(pledge.status, 'completed');
  assert.equal(new Set(pledge.schedule.map(x => x.receiptNumber)).size, 3);
  assert.equal((await pub('pledge-pay', { number: p.json().number, phone: '9876500031', name: 'Meera Rao' })).json().error, 'pledge_not_active');
  // Sponsorship: one per kind and date; an unpaid one lapses and frees the date.
  const on = w.today.slice(0, 8) + '28' > w.today ? w.today.slice(0, 8) + '28' : '2027-01-28';
  // DS-11: an annadana sponsorship below the meal sponsorship minimum (₹5,000 proposed) is refused (M06-03).
  assert.equal((await pub('sponsor', { kind: 'annadana', on, amount: 4999, phone: '9876500032', name: 'Gopal', requestKey: rk() })).json().error, 'below_meal_sponsorship_minimum');
  const s1 = (await pub('sponsor', { kind: 'annadana', on, amount: 5001, phone: '9876500032', name: 'Gopal', requestKey: rk() })).json();
  assert.equal((await pub('sponsor', { kind: 'annadana', on, amount: 5001, phone: '9876500033', name: 'Hari', requestKey: rk() })).json().error, 'sponsorship_date_taken');
  h.advance(31 * 60_000);
  const s2 = await pub('sponsor', { kind: 'annadana', on, amount: 5001, phone: '9876500033', name: 'Hari Prasad', requestKey: rk() });
  assert.equal(s2.status, 201, s2.text);
  assert.equal([...h.hospitalityStore.data.sponsorships.values()].find(x => x.number === s1.sponsorship)!.status, 'lapsed');
  assert.equal((await pub('pay', { intent: s2.json().intent })).json().status, 'paid');
  assert.equal([...h.hospitalityStore.data.sponsorships.values()].find(x => x.number === s2.json().sponsorship)!.status, 'confirmed');
  // Endowment: recorded by the officer, accepted by the administrator (not the recorder), funded, obligation performed.
  const body = { fund: 'annadana', corpus: 25000, donorName: 'Sri Venkatesh Trust', obligation: 'Annadana for 100 devotees', every: 'year', day: 14, month: 1, requestKey: rk() };
  assert.equal((await h.request('/v1/giving/endowments/propose', w.officer, { ...body, corpus: 500, requestKey: rk() })).json().error, 'corpus_below_minimum');
  assert.equal((await h.request('/v1/giving/endowments/propose', w.counter.a, body)).status, 403);
  const e = (await h.request('/v1/giving/endowments/propose', w.officer, body)).json().endowment;
  assert.equal((await h.request('/v1/giving/endowments/decide', w.officer, { endowment: e.id, decision: 'accept', reason: 'Self acceptance' })).status, 403);
  assert.equal((await h.request('/v1/giving/endowments/decide', w.admin.b, { endowment: e.id, decision: 'accept', reason: 'Other temple' })).status, 403);
  assert.equal((await h.request('/v1/giving/endowments/perform', w.officer, { endowment: e.id, on: w.today, note: 'Too early' })).json().error, 'endowment_not_funded');
  const acc = await h.request('/v1/giving/endowments/decide', w.admin.a, { endowment: e.id, decision: 'accept', reason: 'Trust deed checked' });
  assert.equal(acc.status, 200, acc.text);
  const paid = await h.request('/v1/giving/endowments/pay', w.admin.a, { endowment: e.id });
  assert.equal(paid.json().status, 'paid', paid.text);
  const end = [...h.hospitalityStore.data.endowments.values()][0];
  assert.equal(end.status, 'funded');
  assert.equal(end.donorName, undefined);
  assert.equal([...h.fundStore.data.donations.values()].find(r => r.number === end.receiptNumber)!.amountMinor, 2500000);
  assert.equal((await h.request('/v1/giving/endowments/perform', w.officer, { endowment: e.id, on: w.today, note: 'Annadana served to 100 devotees' })).status, 200);
  assert.equal((await h.request('/v1/giving/endowments/perform', w.officer, { endowment: e.id, on: w.today, note: 'Again' })).json().error, 'performance_already_recorded');
  const page = (await h.request('/temple/devotee/giving', w.officer)).text;
  assert.match(page, /:funded"/);
  assert.match(page, /data-sponsorship-status=".*:confirmed"/);
  assert.equal(verifyChain(await h.events()).ok, true);
});
