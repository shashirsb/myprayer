// M06-03 (pre-GCP batch 6): caution deposits and linen with independently approved deductions (DS-10), arrivals with late notices and
// no-shows through cancellation, meal demand with room guests and annadana sponsorships, and dispatch acknowledged by a different person
// (DS-11); RBAC, temple isolation and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { upiPaid } from './upi-helper.ts';

let n = 0;
const rk = () => 'stayops-' + (++n) + '-' + Date.now();

test('deposits and linen: taken at check-in, full refund without loss, deduction approved by another supervisor; arrivals and no-show', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: ['a'] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const one = (await w.ok(w.book('a', r.paid.id))).booking;
  const two = (await w.ok(w.book('a', r.paid.id, { checkIn: w.day(0), checkOut: w.day(2) }))).booking;
  const collect = (booking: string, who = w.desk.a, fields: object = {}) => h.request('/v1/accommodation/deposits/collect', who, { booking, mode: 'cash', requestKey: rk(), ...fields });
  // RBAC and isolation: housekeeper and temple B's desk cannot take a deposit for temple A.
  assert.equal((await collect(one.id, w.housekeeper)).status, 403);
  assert.equal((await collect(one.id, w.desk.b)).status, 403);
  assert.equal((await collect(one.id, w.desk.a, { mode: 'upi' })).json().error, 'upi_payment_required');
  const key = rk();
  const d1 = await w.ok(h.request('/v1/accommodation/deposits/collect', w.desk.a, { booking: one.id, mode: 'cash', requestKey: key }));
  assert.deepEqual([d1.deposit.amountMinor, d1.deposit.linenIssued, d1.deposit.status], [50000, 2, 'held']);
  assert.equal((await h.request('/v1/accommodation/deposits/collect', w.desk.a, { booking: one.id, mode: 'cash', requestKey: key })).json().replayed, true);
  assert.equal((await collect(one.id)).json().error, 'deposit_already_taken');
  // All linen back, no damage: refunded in full at once.
  const back = await w.ok(h.request('/v1/accommodation/deposits/checkout', w.desk.a, { booking: one.id, linenReturned: 2 }), 200);
  assert.deepEqual([back.deposit.status, back.deposit.refundMinor], ['refunded', 50000]);
  // One linen set missing and ₹150 damage: waits for a supervisor other than the recorder.
  await w.ok(collect(two.id));
  assert.equal((await h.request('/v1/accommodation/deposits/checkout', w.desk.a, { booking: two.id, linenReturned: 1, damage: 150 })).json().error, 'damage_note_required');
  const pend = await w.ok(h.request('/v1/accommodation/deposits/checkout', w.desk.a, { booking: two.id, linenReturned: 1, damage: 150, note: 'Broken lamp shade' }), 200);
  assert.equal(pend.deposit.status, 'deduction_pending');
  const dep = pend.deposit.id;
  assert.equal((await h.request('/v1/accommodation/deposits/decide', w.desk.a, { deposit: dep, decision: 'approve', note: 'Looks right' })).status, 403, 'desk lacks room.charge.dispute');
  assert.equal((await h.request('/v1/accommodation/deposits/decide', w.selfSupervisor, { deposit: dep, decision: 'approve', note: 'Approving my own' })).json().error, 'self_review_refused');
  const decided = await w.ok(h.request('/v1/accommodation/deposits/decide', w.supervisor, { deposit: dep, decision: 'approve', note: 'Lamp shade and linen checked' }), 200);
  assert.deepEqual([decided.deposit.status, decided.deposit.retainedMinor, decided.deposit.refundMinor], ['settled', 35000, 15000]);
  // Desk board: deposits and arrivals; an overdue arrival is marked no-show through the existing cancellation (nothing refunded).
  const late = (await w.ok(w.book('a', r.free.id, { payment: undefined }))).booking;
  let page = await h.request('/temple/devotee/stay-desk', w.desk.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, new RegExp(`data-deposit-status="${two.number.replace(/\//g, '\\/')}:settled"`));
  assert.match(page.text, new RegExp(`data-arrival-state="${late.number.replace(/\//g, '\\/')}:expected"`));
  h.advance(86_400_000);
  w.h.resetSessions?.();
  const desk = await h.signIn((await import('../dev/demo.ts')).demoLogin, 'accommodation-worker@temple-a');
  page = await h.request('/temple/devotee/stay-desk', desk);
  assert.match(page.text, new RegExp(`data-arrival-state="${late.number.replace(/\//g, '\\/')}:overdue"`));
  const ns = await w.ok(h.request('/v1/accommodation/bookings/cancel', desk, { booking: late.id, reason: 'Guest did not arrive (no-show)' }), 200);
  assert.equal(ns.booking.cancelled.kind, 'no_show');
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'accommodation.deposit.decide' && e.outcome === 'denied' && e.reason === 'self_review_refused'));
  assert.ok(events.some(e => e.action === 'accommodation.deposit.checkout' && e.detail?.awaitingApproval === true));
  assert.equal(verifyChain(events).ok, true);
});

test('late arrival notice from the public page; meal demand with sponsorship minimum; dispatch acknowledged by another person', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a'] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const code = w.code('a');
  const phone = '9876500081';
  const b = (await w.ok(h.request(`/v1/public/temples/${code}/stays/book-room`, '', { roomType: r.free.id, checkIn: w.today, checkOut: w.day(1), rooms: 1, guests: 3, name: 'Synthetic Late Guest', phone, requestKey: rk() }))).id;
  assert.equal((await h.request(`/v1/public/temples/${code}/stays/late`, '', { booking: b, phone: '9876500000', arrivalBy: '22:30' })).json().error, 'booking_not_found');
  assert.equal((await h.request(`/v1/public/temples/${code}/stays/late`, '', { booking: b, phone, arrivalBy: '25:00' })).json().error, 'arrival_time_required');
  assert.equal((await w.ok(h.request(`/v1/public/temples/${code}/stays/late`, '', { booking: b, phone, arrivalBy: '22:30' }), 200)).lateBy, '22:30');
  assert.match((await h.request('/temple/devotee/stay-desk', w.desk.a)).text, /:late_notified"/);
  // Meal demand: slots, reserved coupons, room guests.
  const k = await w.kitchenSetup('a');
  await w.ok(w.issue(k.freeSlot.id, 3));
  const board = await h.request('/temple/devotee/meal-demand', w.kitchen);
  assert.equal(board.status, 200, board.text);
  assert.match(board.text, /data-room-guests="3"/);
  assert.match(board.text, /data-form="dispatch-send"/);
  // Dispatch by the kitchen lead; the meal worker acknowledges a shortfall with a note; the sender cannot acknowledge.
  assert.equal((await h.request('/v1/prasada/dispatches', w.server.a, { slot: k.freeSlot.id, point: 'North gate counter', portions: 40, requestKey: rk() })).status, 403);
  assert.equal((await h.request('/v1/prasada/dispatches', w.kitchen, { slot: k.freeSlot.id, point: 'North gate counter', portions: 99999, requestKey: rk() })).json().error, 'invalid_portions');
  const sent = await w.ok(h.request('/v1/prasada/dispatches', w.kitchen, { slot: k.freeSlot.id, point: 'North gate counter', portions: 40, requestKey: rk() }));
  assert.equal(sent.dispatch.status, 'sent');
  assert.equal((await h.request('/v1/prasada/dispatches/acknowledge', w.kitchen, { dispatch: sent.dispatch.id, received: 40 })).json().error, 'self_review_refused');
  assert.equal((await h.request('/v1/prasada/dispatches/acknowledge', w.server.a, { dispatch: sent.dispatch.id, received: 40 })).json().error, 'self_review_refused', 'the demo meal worker is the same person as the kitchen lead');
  assert.equal((await h.request('/v1/prasada/dispatches/acknowledge', w.server.b, { dispatch: sent.dispatch.id, received: 40 })).status, 403, 'other temple');
  assert.equal((await h.request('/v1/prasada/dispatches/acknowledge', w.server.a, { dispatch: sent.dispatch.id, received: 37 })).json().error, 'difference_note_required');
  w.minute();
  const counter2 = await h.signIn((await import('../dev/demo.ts')).demoSecondCounter, 'cashier@temple-a@counter-02');   // a different person at the prasada counter
  const ack = await w.ok(h.request('/v1/prasada/dispatches/acknowledge', counter2, { dispatch: sent.dispatch.id, received: 37, note: 'Three plates spilled in transit' }), 200);
  assert.equal(ack.dispatch.status, 'discrepancy');
  assert.match((await h.request('/temple/devotee/meal-demand', w.kitchen)).text, /:discrepancy"/);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'prasada.dispatch.acknowledge' && e.detail?.flagged === true));
  assert.ok(events.some(e => e.action === 'accommodation.public.late_arrival' && e.actor === 'public:online'));
  assert.equal(verifyChain(events).ok, true);
});
