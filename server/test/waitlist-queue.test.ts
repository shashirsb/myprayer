// M03-04 (pre-GCP batch 6): waitlist for full slots (offers in order, assisted first, offered places kept out of the online share, offers
// lapse to the next entry, taking an offer makes an online booking), counter queue tokens (assisted lane first) and the public call-out
// display (numbers only), temple isolation, RBAC and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

let n = 0;
const rk = () => 'wlkey-' + (++n) + '-' + Date.now();

test('waitlist: join when the online share is full, assisted first, offered places reserved, take an offer, lapse to the next', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const code = w.code('a');
  const pub = (verb: string, body: object) => h.request(`/v1/public/temples/${code}/${verb}`, '', body);
  // The online share (3 of 5) is taken by one unpaid booking.
  const first = (await pub('tickets/book', { slot: w.slot.a, paid: 3, phone: '9876500020', requestKey: rk() })).json();
  assert.equal(first.status, 'awaiting_payment');
  // Public join (2 places), assisted join by the cashier (2 places), duplicate number refused, too many places refused.
  const j1 = await pub('waitlist/join', { slot: w.slot.a, quantity: 2, phone: '9876500021', requestKey: rk() });
  assert.equal(j1.status, 201, j1.text);
  const e1 = j1.json();
  assert.match(e1.number, /\/WL\/000001$/);
  assert.equal(e1.position, 1);
  assert.equal((await pub('waitlist/join', { slot: w.slot.a, quantity: 1, phone: '9876500021', requestKey: rk() })).json().error, 'already_waiting');
  assert.equal((await pub('waitlist/join', { slot: w.slot.a, quantity: 9, phone: '9876500029', requestKey: rk() })).json().error, 'invalid_quantity');
  assert.equal((await h.request('/v1/ticketing/waitlist/assisted', w.officer.a, { slot: w.slot.a, quantity: 2, phone: '9876500022', requestKey: rk() })).status, 403);
  assert.equal((await h.request('/v1/ticketing/waitlist/assisted', w.cashier.b, { slot: w.slot.a, quantity: 2, phone: '9876500022', requestKey: rk() })).status, 404);
  const j2 = await h.request('/v1/ticketing/waitlist/assisted', w.cashier.a, { slot: w.slot.a, quantity: 2, phone: '9876500022', assistance: ['wheelchair'], requestKey: rk() });
  assert.equal(j2.status, 201, j2.text);
  const e2 = j2.json();
  assert.deepEqual([e2.assisted, e2.position], [true, 1]);   // assisted first (DS-5 proposed)
  // The status check needs the same mobile number.
  assert.equal((await pub('waitlist/status', { entry: e1.entry, phone: '9876500099' })).status, 404);
  assert.deepEqual([(await pub('waitlist/status', { entry: e1.entry, phone: '9876500021' })).json().position], [2]);
  // A temple with free online places refuses a join (book instead).
  assert.equal((await h.request(`/v1/public/temples/${w.code('b')}/waitlist/join`, '', { slot: w.slot.b, quantity: 1, phone: '9876500023', requestKey: rk() })).json().error, 'places_available');
  // The first booking's payment window passes: 3 online places return. The assisted entry (2) is offered; the public entry (2) does not fit.
  h.advance(11 * 60_000);
  // Opening the Overview after seats free up must not advance the queue.
  const waiting = () => h.workCount(w.cashier.a, 'Waitlist entries waiting for places', '/temple');
  assert.equal(await waiting(), 2);
  assert.equal(await waiting(), 2);
  assert.equal(await h.workCount(w.cashier.b, 'Waitlist entries waiting for places', '/temple'), 0);
  const s2 = (await pub('waitlist/status', { entry: e1.entry, phone: '9876500021' })).json();
  assert.deepEqual([s2.status, s2.position], ['waiting', 1]);
  assert.equal(await waiting(), 1);
  assert.equal(await h.workCount(w.cashier.a, 'Waitlist offers awaiting acceptance', '/temple'), 1);
  const board = (await h.request('/temple/devotee/waitlist', w.cashier.a)).text;
  assert.match(board, new RegExp(`data-waitlist-status="${e2.number.replace(/\//g, '\\/')}:offered"`));
  // Offered places stay out of the online share: 1 online place left for a new devotee, not 2.
  assert.equal((await pub('tickets/book', { slot: w.slot.a, paid: 2, phone: '9876500024', requestKey: rk() })).json().error, 'online_share_full');
  const avail = (await h.request(`/v1/public/temples/${code}/tickets?date=${w.slotOf(w.slot.a).date}`)).json();
  assert.equal(avail.slots[0].onlineRemaining, 1);
  // The public entry cannot take an offer it was not made; the assisted devotee takes theirs (same number), paid through the simulator.
  assert.equal((await pub('waitlist/accept', { entry: e1.entry, phone: '9876500021' })).json().error, 'not_offered_yet');
  const took = await pub('waitlist/accept', { entry: e2.entry, phone: '9876500022' });
  assert.equal(took.status, 201, took.text);
  assert.deepEqual([took.json().status, took.json().quantity], ['awaiting_payment', 2]);
  assert.equal((await pub('tickets/pay', { booking: took.json().booking })).json().status, 'confirmed');
  assert.equal([...h.hospitalityStore.data.ticketWaitlist.values()].find(x => x.id === e2.entry)!.status, 'booked');
  assert.equal([...h.hospitalityStore.data.ticketBookings.values()].find(b => b.id === took.json().booking)!.waitlistId, e2.entry);
  // A lapse: the last online place goes to a new devotee (unpaid); a third devotee joins; the public entry leaves; when the unpaid booking
  // lapses the third entry is offered, lets the offer run out, and it lapses.
  const last = (await pub('tickets/book', { slot: w.slot.a, paid: 1, phone: '9876500026', requestKey: rk() })).json();
  assert.equal(last.status, 'awaiting_payment');
  const j3 = (await pub('waitlist/join', { slot: w.slot.a, quantity: 1, phone: '9876500025', requestKey: rk() })).json();
  assert.equal(j3.status, 'waiting');
  assert.equal((await pub('waitlist/leave', { entry: e1.entry, phone: '9876500021' })).json().status, 'left');
  assert.equal((await pub('waitlist/status', { entry: j3.entry, phone: '9876500025' })).json().status, 'waiting');
  h.advance(11 * 60_000);
  assert.equal((await pub('waitlist/status', { entry: j3.entry, phone: '9876500025' })).json().status, 'offered');
  h.advance(16 * 60_000);
  assert.equal((await pub('waitlist/status', { entry: j3.entry, phone: '9876500025' })).json().status, 'lapsed');
  assert.equal((await pub('waitlist/accept', { entry: j3.entry, phone: '9876500025' })).json().error, 'offer_expired');
  // Evidence: anonymous joins, system offers and lapses; chain verifies; numbers never in evidence.
  const events = await h.events();
  for (const a of ['ticketing.waitlist.join', 'ticketing.waitlist.assisted_join', 'ticketing.waitlist.offer', 'ticketing.waitlist.lapse', 'ticketing.waitlist.leave']) assert.ok(events.some(e => e.action === a && e.outcome === 'allowed'), a);
  assert.ok(!JSON.stringify(events).includes('9876500021'));
  assert.ok(!JSON.stringify([...h.hospitalityStore.data.ticketWaitlist.values()]).includes('9876500021'));
  assert.equal(verifyChain(events).ok, true);
});

test('queue tokens: issued in order, assisted lane called first, served or no-show, public display shows numbers only; isolation and RBAC', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const issue = (session: string, lane = 'general', extra: object = {}) => h.request('/v1/queue/tokens/issue', session, { area: 'tickets', lane, requestKey: rk(), ...extra });
  const g1 = (await issue(w.cashier.a)).json().token, g2 = (await issue(w.cashier.a)).json().token;
  assert.deepEqual([g1.number, g2.number], ['G-001', 'G-002']);
  assert.equal((await issue(w.cashier.a, 'assisted')).json().error, 'assistance_required');
  const a1 = (await issue(w.cashier.a, 'assisted', { assistance: ['wheelchair'] })).json().token;
  assert.equal(a1.number, 'A-001');
  assert.equal((await issue(w.officer.a)).status, 403);
  // Temple B has its own sequence.
  assert.equal((await issue(w.cashier.b)).json().token.number, 'G-001');
  const call = (session = w.cashier.a) => h.request('/v1/queue/tokens/call', session, { area: 'tickets', desk: 'Desk 2' });
  assert.equal((await call()).json().token.number, 'A-001');
  assert.equal((await call()).json().token.number, 'G-001');
  assert.equal((await h.request('/v1/queue/tokens/close', w.cashier.b, { token: g1.id, outcome: 'served' })).status, 403);
  assert.equal((await h.request('/v1/queue/tokens/close', w.cashier.a, { token: g2.id, outcome: 'served' })).json().error, 'token_not_called');
  assert.equal((await h.request('/v1/queue/tokens/close', w.cashier.a, { token: g1.id, outcome: 'no_show' })).json().token.status, 'no_show');
  const code = w.code('a');
  const d = (await h.request(`/v1/public/temples/${code}/queue`)).json();
  assert.deepEqual(d.called.map((c: { number: string }) => c.number), ['G-001', 'A-001']);
  assert.deepEqual([d.waiting.general, d.waiting.nextGeneral, d.priority], [1, 'G-002', true]);
  const page = (await h.request(`/temples/${code}/queue`)).text;
  assert.match(page, /data-now="G-001"/);
  assert.match(page, /data-refresh="5"/);
  assert.doesNotMatch(page, /wheelchair|demo-operator|cashier/i);
  assert.match((await h.request('/temple/devotee/queue?area=tickets', w.cashier.a)).text, /data-token-status="A-001:called"/);
  // Amenity desks keep their own queue.
  assert.equal((await h.request('/v1/queue/tokens/issue', w.cashier.a, { area: 'amenities', lane: 'general', requestKey: rk() })).json().token.number, 'G-001');
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'queue.token.call' && e.detail?.number === 'A-001'));
  assert.ok(events.some(e => e.action === 'queue.token.issue' && e.outcome === 'denied'));
  assert.equal(verifyChain(events).ok, true);
});
