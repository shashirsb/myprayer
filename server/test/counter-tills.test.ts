// M04-02 (pre-GCP batch 2): ticket-counter cash tills. A supervisor issues a float; the cashier counts it (blind) and the till opens only on
// a match; cash orders need the cashier's open till and carry its id into the settlement ledger; the cashier closes with a denomination count;
// a supervisor other than the cashier receives the cash (blind); a variance over the tolerance, or a differing count, waits for an independent
// finance approver. Temple isolation, counter binding, idempotent issue, the one-live-till rule, policy versions and the production refusal.
// Synthetic data only.
process.env.MYPRAYER_COUNTER_TILLS = 'required';   // these tests exercise the till flow (MA-1 turned it off by default)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoFinanceApprover, demoLogin, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { makeCounterTills } from '../src/counter-tills.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

async function tillWorld(startAt?: number) {
  const w = await bookingWorld({ capacity: 50, startAt });
  const { h } = w;
  h.advance(61_000);
  const sup = { a: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'), b: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-b') };
  const selfSup = await h.signIn(demoLogin, 'ticketing-supervisor@temple-a');           // the same person as cashier A
  const counter2 = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');      // another cashier, counter 02
  h.advance(61_000);
  const fin = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const selfFin = await h.signIn(demoLogin, 'finance-approver@temple-a');               // the same person as cashier A
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  let k = 0;
  const issue = (who: string, counter: string, cashier: string, float: string, requestKey = 'till-key-' + (++k)) =>
    h.request('/v1/ticketing/tills/issue', who, { requestKey, counter, cashier, float });
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/ticketing/tills/' + path, who, body);
  const cashSale = async (t: T, who = w.cashier[t], tender = 'cash') => {
    const held = await h.request('/v1/ticketing/holds', who, { slot: w.slot[t], quantity: 2, requestKey: 'tk-' + (++k) + '-hold-key' });
    assert.equal(held.status, 201, held.text);
    const order = await h.request('/v1/ticketing/orders', who, { hold: held.json().hold.id, tender });
    if (order.status !== 201) return order;
    assert.equal((await w.capture(t, order.json().order)).json().outcome, 'booked');
    return order;
  };
  const day = (who: string, d?: string) => h.hospitality.tills.day(who.split('=')[1], { day: d });
  return { ...w, sup, selfSup, counter2, fin, selfFin, accountant, issue, post, cashSale, day };
}

test('float, cash sales into the till, blind close and receipt; a variance goes to an independent finance approver', async () => {
  const w = await tillWorld();
  const { h } = w;
  // Cash without an open till is refused; UPI needs none.
  assert.equal((await w.cashSale('a')).json().error, 'till_not_open');
  assert.equal((await w.cashSale('a', w.cashier.a, 'upi')).status, 201);
  assert.equal((await w.cashSale('a', w.cashier.a, 'cheque')).json().error, 'invalid_tender');

  // Issue: never to oneself, within the float limit, idempotent by request key, one live till per counter and per cashier.
  const selfIssue = await w.issue(w.selfSup, 'syn-counter-01', 'demo-operator', '2000');
  assert.equal(selfIssue.json().error, 'till_self_issue_refused', selfIssue.status + selfIssue.text);
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '6000')).json().error, 'float_over_limit');
  assert.equal((await w.issue(w.cashier.a, 'syn-counter-01', 'demo-operator', '2000')).status, 403);
  const issued = await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '2000', 'till-key-main');
  assert.equal(issued.status, 201, issued.text);
  const till = issued.json().till;
  assert.deepEqual([till.status, till.floatMinor, till.policy.source], ['issued', 200_000, 'pilot_default']);
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '2000', 'till-key-main')).json().replayed, true);
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '1000', 'till-key-main')).json().error, 'request_key_reused');
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', demoSecondCounter, '1000')).json().error, 'till_already_live');
  assert.equal((await w.issue(w.sup.a, 'syn-counter-02', 'demo-operator', '1000')).json().error, 'till_already_live');

  // Blind: the cashier's view of an unaccepted float hides the amount. Others cannot accept; temple B cannot see it.
  assert.equal((await w.day(w.cashier.a)).tills[0].floatMinor, null);
  assert.equal((await w.post('accept', w.counter2, { till: till.id, count: '2000' })).json().error, 'not_till_cashier');
  assert.equal((await w.post('accept', w.cashier.b, { till: till.id, count: '2000' })).status, 404);
  assert.equal((await w.day(w.sup.b)).tills.length, 0);
  // A miscount disputes the float; the supervisor cancels and issues again.
  assert.equal((await w.post('accept', w.cashier.a, { till: till.id, count: '1900' })).json().till.status, 'float_disputed');
  assert.equal((await w.post('cancel', w.sup.a, { till: till.id, reason: 'Float recounted and reissued' })).json().till.status, 'cancelled');
  const again = (await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '2000')).json().till;
  const accepted = await w.post('accept', w.cashier.a, { till: again.id, count: '2000' });
  assert.deepEqual([accepted.status, accepted.json().till.status], [200, 'open']);

  // Two cash sales (2 × Rs 30 each) go into the till; the ledger names it.
  for (let i = 0; i < 2; i++) assert.equal((await w.cashSale('a')).status, 201);
  const cash = [...h.bookingStore.ledger.values()].filter(e => e.till === again.id);
  assert.deepEqual([cash.length, cash.every(e => e.tender === 'cash'), cash.reduce((s, e) => s + e.amountMinor, 0)], [2, true, 12_000]);
  // Another cashier's cash at counter 02 has no till there.
  assert.equal((await w.cashSale('a', w.counter2)).json().error, 'till_not_open');

  // Close: denominations must add up; the cashier is short by Rs 10 (expected 2000 + 120 = 2120).
  assert.equal((await w.post('close', w.counter2, { till: again.id, count: '2110' })).json().error, 'not_till_cashier');
  assert.equal((await w.post('close', w.cashier.a, { till: again.id, count: '2000', denominations: { '500': 4, '10': 11 } })).json().error, 'count_mismatch_denominations');
  const closed = await w.post('close', w.cashier.a, { till: again.id, denominations: { '500': 4, '10': 11 } });
  assert.equal(closed.status, 200, closed.text);
  assert.deepEqual([closed.json().till.status, closed.json().till.close.expectedMinor, closed.json().till.close.varianceMinor], ['closing', 212_000, -1_000]);
  // Cash orders stop once the till is closing.
  assert.equal((await w.cashSale('a')).json().error, 'till_not_open');
  // Blind receipt: the supervisor does not see the cashier's count; the cashier cannot receive their own cash.
  const supView = (await w.day(w.sup.a)).tills.find(t => t.id === again.id)!;
  assert.deepEqual([supView.close && 'countedMinor' in supView.close, supView.canReceive], [false, true]);
  assert.equal((await w.post('receive', w.selfSup, { till: again.id, count: '2110' })).json().error, 'till_receiver_not_independent');
  const tillPage = async (who: string) => (await w.h.request('/temple/counter/tills', who)).text;
  const samePerson = await tillPage(w.selfSup);
  assert.match(samePerson, /still closing[^]*Switching roles[^]*Counter → Cash tills/);
  assert.match(samePerson, /data-awaiting-receiver[^]*cannot receive your own handover/);
  assert.doesNotMatch(samePerson, /data-form="till-receive"/);
  const otherPerson = await tillPage(w.sup.a);
  assert.match(otherPerson, /Cash handover pending[^]*data-form="till-receive"/);
  assert.doesNotMatch(otherPerson, /₹2,110/);
  const received = await w.post('receive', w.sup.a, { till: again.id, count: '2110' });
  assert.doesNotMatch(await tillPage(w.selfSup), /data-awaiting-receiver|still closing/);
  assert.deepEqual([received.json().till.status, received.json().till.receipt.matchesCashier], ['variance_review', true]);
  // The counter is free again: a new float can be issued there.
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', demoSecondCounter, '500')).status, 201);

  // Variance: never the cashier; reason required; an independent finance approver accepts it.
  assert.equal((await w.post('decide', w.selfFin, { till: again.id, reason: 'Short by ten rupees' })).json().error, 'self_review_refused');
  assert.equal((await w.post('decide', w.accountant, { till: again.id, reason: 'Short by ten rupees' })).status, 403);
  assert.equal((await w.post('decide', w.fin, { till: again.id, reason: '' })).json().error, 'reason_required');
  const decided = await w.post('decide', w.fin, { till: again.id, reason: 'Short by ten rupees, cashier informed' });
  assert.equal(decided.json().till.status, 'variance_accepted');
  assert.equal((await w.post('decide', w.fin, { till: again.id, reason: 'Second decision' })).json().error, 'till_not_in_review');

  // Day view for the accountant: totals, exceptions; every step evidenced.
  const view = await w.day(w.accountant);
  assert.deepEqual([view.totals!.varianceMinor, view.exceptions!.inReview], [-1_000, 0]);
  const actions = (await h.events()).filter(e => e.action.startsWith('ticketing.till.')).map(e => e.action + ':' + e.outcome);
  for (const a of ['issue:allowed', 'issue:denied', 'accept:allowed', 'cancel:allowed', 'close:allowed', 'receive:allowed', 'receive:denied', 'variance.decide:allowed', 'variance.decide:denied']) {
    assert.ok(actions.includes('ticketing.till.' + a), a);
  }
  // Page renders for the supervisor.
  const page = await h.request('/temple/counter/tills', w.sup.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-tills/);
});

test('a differing handover count is a dispute; a matching close within tolerance closes; a temple version changes the tolerance; production refuses without sign-off', async () => {
  const w = await tillWorld();
  const { h } = w;
  // Temple policy version: tolerance Rs 5, float limit Rs 3,000 (proposed by the officer, approved by the administrator).
  const officer = w.officer.a, admin = w.admin.a;
  const proposed = await h.request('/v1/policies/propose', officer, { kind: 'counter_till', key: 'till-policy-v1', reason: 'Synthetic till policy',
    effectiveFrom: new Date(h.clock().getTime() + 60_000).toISOString(), parameters: { maxFloatMinor: '300000', varianceToleranceMinor: '500', blindCount: 'true' } });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal((await h.request('/v1/policies/decide', admin, { policy: proposed.json().policy.id, decision: 'approve', note: 'Synthetic approval' })).status, 200);
  h.advance(120_000);
  assert.equal((await w.issue(w.sup.a, 'syn-counter-02', demoSecondCounter, '3500')).json().error, 'float_over_limit');
  const t1 = (await w.issue(w.sup.a, 'syn-counter-02', demoSecondCounter, '1000')).json().till;
  assert.equal(t1.policy.source, 'temple_version');
  await w.post('accept', w.counter2, { till: t1.id, count: '1000' });
  assert.equal((await w.cashSale('a', w.counter2)).status, 201);
  // Over by Rs 3 (within Rs 5): closes without review once received.
  const c1 = (await w.post('close', w.counter2, { till: t1.id, count: '1063' })).json().till;
  assert.deepEqual([c1.close.varianceMinor, c1.close.withinTolerance], [300, true]);
  assert.equal((await w.post('receive', w.sup.a, { till: t1.id, count: '1063' })).json().till.status, 'closed');

  // Cashier A: the receiver counts differently: a handover dispute for the finance approver.
  const t2 = (await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '500')).json().till;
  await w.post('accept', w.cashier.a, { till: t2.id, count: '500' });
  // A cash order taken before the close but captured after it: the day view shows it as late cash on that till.
  const held = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 2, requestKey: 'late-cash-hold-key' });
  const lateOrder = (await h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.json().hold.id, tender: 'cash' })).json().order;
  assert.equal(lateOrder.till, t2.id);
  await w.post('close', w.cashier.a, { till: t2.id, count: '500' });
  assert.equal((await w.capture('a', lateOrder)).json().outcome, 'booked');
  const disputed = (await w.post('receive', w.sup.a, { till: t2.id, count: '450' })).json().till;
  assert.deepEqual([disputed.status, disputed.receipt.matchesCashier], ['handover_disputed', false]);
  assert.equal((await w.post('decide', w.fin, { till: t2.id, reason: 'Recounted with both present' })).json().till.status, 'variance_accepted');
  const view = await w.day(w.accountant);
  assert.deepEqual([view.tills.find(t => t.id === t2.id)!.lateCashMinor, view.exceptions!.lateCash], [6_000, 1]);

  // Production: no signed-off version, so every till write is refused (and evidenced).
  const production = makeCounterTills(h.hospitalityStore, h.access, { registry: h.registryStore, production: true, clock: h.clock,
    policies: { resolve: async () => null }, ledger: async () => [] });
  await assert.rejects(production.issue(w.sup.a.split('=')[1], { requestKey: 'till-prod-key', counter: 'syn-counter-03', cashier: demoSecondCounter, float: '100' }),
    (e: { message: string }) => e.message === 'policy_not_signed_off');
});

test('batch 3: the counter_till policy decides whether cash needs an open till; without an applicable version it is not enforced but still linked', async () => {
  const w = await tillWorld();
  const { h } = w;
  // Pilot default: required.
  assert.equal((await w.cashSale('a')).json().error, 'till_not_open');
  // A malformed flag is refused at proposal.
  const bad = await h.request('/v1/policies/propose', w.officer.a, { kind: 'counter_till', key: 'till-policy-bad', reason: 'Synthetic till policy',
    effectiveFrom: new Date(h.clock().getTime() + 60_000).toISOString(), parameters: { maxFloatMinor: '300000', varianceToleranceMinor: '0', blindCount: 'true', requireOpenTillForCash: 'sometimes' } });
  assert.equal(bad.status, 400, bad.text);
  // A temple version (proposed and approved by different people) that does not require a till: cash is taken without one.
  const proposed = await h.request('/v1/policies/propose', w.officer.a, { kind: 'counter_till', key: 'till-policy-optional', reason: 'Synthetic till policy',
    effectiveFrom: new Date(h.clock().getTime() + 60_000).toISOString(), parameters: { maxFloatMinor: '300000', varianceToleranceMinor: '0', blindCount: 'true', requireOpenTillForCash: 'false' } });
  assert.equal(proposed.status, 201, proposed.text);
  assert.equal(proposed.json().policy.parameters.requireOpenTillForCash, false);
  assert.equal((await h.request('/v1/policies/decide', w.admin.a, { policy: proposed.json().policy.id, decision: 'approve', note: 'Synthetic approval' })).status, 200);
  h.advance(120_000);
  const loose = await w.cashSale('a');
  assert.equal(loose.status, 201, loose.text);
  assert.equal(loose.json().order.till, undefined);
  assert.equal(loose.json().order.tender, 'cash');
  // The day view flags cash taken without a till.
  assert.ok((await w.day(w.sup.a)).exceptions!.unattributedCash >= 1);
  // An open till is still linked when there is one.
  const t = (await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '500')).json().till;
  await w.post('accept', w.cashier.a, { till: t.id, count: '500' });
  const linked = await w.cashSale('a');
  assert.equal(linked.json().order.till, t.id);
  // Temple B keeps the pilot default: still required there (temple isolation of policy).
  assert.equal((await w.cashSale('b')).json().error, 'till_not_open');
  // The policies page shows the flag.
  assert.match((await h.request('/temple/policies', w.officer.a)).text, /cash bookings do not need an open till/);

  // Production without a signed-off version: not enforced (no till can open there yet), so cash is not blocked; an open till would be linked.
  const production = makeCounterTills(h.hospitalityStore, h.access, { registry: h.registryStore, production: true, clock: h.clock,
    policies: { resolve: async () => null }, ledger: async () => [] });
  assert.deepEqual(await production.cashTill('syn-temple-b', 'syn-counter-01', 'demo-operator', h.clock()), { required: false, till: null, applied: null });
});

test('an overdue till is counted once and the cashier can still see upcoming ticket times', async () => {
  const w = await tillWorld(Date.parse('2026-12-12T23:45:00+05:30'));
  const { h, cashier } = w;
  const issued = await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '2000', 'previous-day-till');
  assert.equal(issued.status, 201, issued.text);
  await w.post('accept', cashier.a, { till: issued.json().till.id, count: '2000' });
  h.advance(20 * 60_000);
  assert.equal(await h.workCount(cashier.a, 'Overdue tills', '/temple'), 1);
  assert.equal(await h.workCount(cashier.a, 'Open tills', '/temple'), 0);
  assert.equal(await h.workCount(cashier.a, 'Slots with places today', '/temple'), 1);
  assert.match((await h.request('/temple', cashier.a)).text, /Settle it with the E-ticket administrator[^<]*06:00/);
  assert.match((await h.request('/temple/counter/tills', cashier.a)).text, /Settle your previous till/);
});

test('the same unpaid reservation explains each cash handoff without disclosing blind counts', async () => {
  const w = await tillWorld();
  const { h, cashier, sup } = w;
  const held = await w.hold('a');
  const page = async () => (await h.request('/temple/counter/holds/' + held.id, cashier.a)).text;
  const initial = await page();
  assert.match(initial, /data-cash-block[^]*What needs to happen[^]*E-ticket administrator[^]*Accept float[^]*Open Cash tills/);
  assert.match(initial, /value="upi"[^]*value="card"/);
  const issued = await w.issue(sup.a, 'syn-counter-01', 'demo-operator', '723', 'help-cash-001');
  const till = issued.json().till.id;
  const counting = await page();
  assert.match(counting, /opening cash is waiting for your count/);
  assert.doesNotMatch(counting, /₹723/);
  await w.post('accept', cashier.a, { till, count: '723' });
  assert.doesNotMatch(await page(), /data-cash-block/);
  await w.post('close', cashier.a, { till, count: '700' });
  assert.match(await page(), /waiting for handover[^]*Receive cash[^]*independent Finance Approver[^]*separately/);
  await w.post('receive', sup.a, { till, count: '700' });
  assert.match(await page(), /No opening cash has been issued/);
  const other = await w.issue(sup.a, 'syn-counter-01', demoSecondCounter, '300', 'help-cash-002');
  assert.equal(other.status, 201);
  const occupied = await page();
  assert.match(occupied, /assigned to another cashier/);
  assert.ok(!occupied.includes(other.json().till.id));
});

test('the till picker offers eligible counter pairs only and removes occupied assignments', async () => {
  const w = await tillWorld();
  const page = async (who: string) => (await w.h.request('/temple/counter/tills', who)).text;
  const pair = /data-counter="syn-counter-01" data-cashier="demo-operator"/;
  const supervisor = await page(w.sup.a);
  assert.ok(pair.test(supervisor), 'The supervisor should see the assigned cashier');
  assert.doesNotMatch(supervisor, /<input name="(?:counter|cashier)"/);
  assert.doesNotMatch(await page(w.selfSup), pair);
  assert.doesNotMatch(await page(w.cashier.a), /data-till-pair/);
  assert.equal((await w.issue(w.sup.a, 'syn-counter-01', 'demo-operator', '100')).status, 201);
  assert.doesNotMatch(await page(w.sup.a), pair);
});

test('cashier work follows the live till, keeps blind counts private and separates other assignments', async () => {
  const w = await tillWorld(Date.parse('2026-12-14T04:00:00+05:30'));
  const work = (query = '') => w.h.request('/temple/counter/work'+query,w.cashier.a);
  assert.equal((await w.h.request('/temple/counter/work',w.sup.a)).status,404);
  assert.ok((await work()).text.includes('No slots open today'));
  assert.equal((await w.h.request('/v1/ticketing/slots',w.officer.a,{
    item:w.item.a,date:'2026-12-14',start:'06:00',end:'07:00',capacity:'30'
  })).status,201);
  const start = await work();
  assert.equal(start.status,200);
  assert.ok(start.text.includes('Request opening cash'),start.text.match(/cw-state.{0,330}/)?.[0] ?? start.text.slice(0,200));
  assert.ok(start.text.includes('Sell by UPI or card'));
  const issued = await w.issue(w.sup.a,'syn-counter-01','demo-operator','1976');
  assert.equal(issued.status,201);
  const count = await work();
  assert.ok(count.text.includes('data-form="till-accept"'));
  assert.ok(!count.text.includes('1,976') && !count.text.includes('197600'));
  const till = issued.json().till.id;
  assert.equal((await w.post('accept',w.cashier.a,{till,count:'1976'})).status,200);
  const ready = await work();
  assert.ok(ready.text.includes('Ready to sell') && ready.text.includes('Close counter'));
  assert.ok((await work('?close=1')).text.includes('data-form="till-close"'));
  assert.equal((await w.post('close',w.cashier.a,{till,denominations:{'1':1976}})).status,200);
  assert.ok((await work()).text.includes('Handover pending'));
  assert.equal((await w.post('receive',w.sup.a,{till,count:'1976'})).status,200);
  assert.ok((await work()).text.includes('Your shift is closed'));
  const again = await w.issue(w.sup.a,'syn-counter-01','demo-operator','1250');
  assert.equal(again.status,201);
  assert.ok((await work()).text.includes('Count your opening cash'));
  await w.post('accept',w.cashier.a,{till:again.json().till.id,count:'1200'});
  assert.ok((await work()).text.includes('Check the cash difference'));
});

test('opening requests are scoped, deduplicated and cleared only by issuance', async () => {
  const w = await tillWorld();
  const request = () => w.post('request', w.cashier.a, {counter:'syn-counter-02', cashier:'other'});
  assert.equal((await w.post('request', w.sup.a, {})).status, 403);
  const result = await request();
  assert.equal(result.status, 200, result.text);
  assert.equal((await request()).status, 200);
  const [r,...others] = (await w.day(w.sup.a)).requests;
  assert.equal(others.length,0);
  assert.equal(r.counter,'syn-counter-01');
  assert.equal(r.person,'demo-operator');
  for (const who of [w.selfSup,w.counter2,w.sup.b,w.fin]) assert.deepEqual((await w.day(who)).requests,[]);
  const inbox = async () => {
    const scope = (await w.h.request('/temple',w.sup.a)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    return (await w.h.once('/temple/workload?approvals=1',w.sup.a,undefined,{'x-work-scope':scope})).json().approvals;
  };
  const href = '/temple/counter/tills?request='+r.id+'#opening-cash';
  assert.ok((await inbox()).some((x:{href:string})=>x.href===href));
  assert.match((await w.h.request(href.split('#')[0], w.sup.a)).text,/selected data-counter="syn-counter-01" data-cashier="demo-operator"/);
  assert.equal((await w.issue(w.sup.a,r.counter,r.person,'100')).status,201);
  assert.deepEqual((await w.day(w.sup.a)).requests,[]);
  assert.equal((await request()).status,409);
  assert.ok(!(await inbox()).some((x:{href:string})=>x.href===href));
});
