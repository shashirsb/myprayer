// M03-01 (pre-GCP batch 6): public darshan and seva booking from the counter's own slot inventory, the online share, group and free
// entitlement places, synthetic payment, ticket recovery with lockout, retention, temple isolation, RBAC and evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoCleaner, demoLogin } from '../dev/demo.ts';
import { verifyChain } from '../src/evidence.ts';
import { bookingWorld } from './booking-world.ts';

const pub = (code: string, verb: string) => `/v1/public/temples/${encodeURIComponent(code)}/tickets/${verb}`;
let n = 0;
const rk = () => 'pubkey-' + (++n) + '-' + Date.now();

test('public booking: online share of the shared slot, paid and free places, payment, QR, idempotent replay, counter still sells the rest', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const code = w.code('a'), date = w.slotOf(w.slot.a).date;
  // Public JSON and page: the slot with 5 places, 3 of them online (DS-1 proposed share 70 %), free categories offered.
  const avail = (await h.request(`/v1/public/temples/${code}/tickets?date=${date}`)).json();
  assert.equal(avail.slots.length, 1);
  assert.deepEqual([avail.slots[0].remaining, avail.slots[0].onlineRemaining, avail.slots[0].amountMinor], [5, 3, 3000]);
  assert.deepEqual(avail.rules.freeCategories, ['child', 'disabled', 'escort']);
  const html = (await h.request(`/temples/${code}/tickets?date=${date}`)).text;
  assert.match(html, /data-online-remaining="3"/);
  assert.ok(!('scheduled' in avail), 'the public JSON contract stays unchanged');
  assert.ok(html.includes(`<time datetime="${date}"`));
  assert.match(html, /aria-current="date"><time[^>]*>.*?<small data-scheduled>Slots/);
  const today = (await h.request(`/temples/${code}/tickets`)).text;
  // Round 2 (phone usability): with no date given and nothing today, the page opens on the first day that has places instead of an empty page.
  assert.ok(today.includes(`<strong aria-current="date"><time datetime="${date}"`));
  assert.match(today, /data-form="book"/);
  assert.match(html, /data-price-minor="3000" required/);
  assert.match(html, /data-estimate aria-live="polite"/);
  assert.doesNotMatch(html, /<form[^>]* data-result=/);
  assert.equal(html.match(/<div data-result hidden>/g)?.length, 1);
  assert.match(html, /data-policy-note/);
  // 2 paid + 1 free child place.
  const body = { slot: w.slot.a, paid: 2, free: { child: 1 }, phone: '9876500001', requestKey: rk() };
  const booked = await h.request(pub(code, 'book'), '', body);
  assert.equal(booked.status, 201, booked.text);
  const deskAfterBooking = await h.request('/temple/devotee/tickets', w.cashier.a);
  assert.ok(deskAfterBooking.text.includes('2 available</option>'), 'assisted sales retain the two places outside the online quota');
  const b = booked.json();
  assert.deepEqual([b.status, b.quantity, b.paidCount, b.amountMinor], ['awaiting_payment', 3, 2, 6000]);
  assert.match(b.number, /^TR-SYN-STATE-\d{6}\/WEB\/000001$/);
  // Replay with the same key and payload: the same booking; a different payload under the key is refused.
  const again = await h.request(pub(code, 'book'), '', body);
  assert.deepEqual([again.status, again.json().booking, again.json().replayed], [200, b.booking, true]);
  assert.equal((await h.request(pub(code, 'book'), '', { ...body, paid: 1 })).json().error, 'request_key_reused');
  // The online share is used up (3 of 3): one more online place is refused, but the counter still sells the remaining 2 places.
  const over = await h.request(pub(code, 'book'), '', { slot: w.slot.a, paid: 1, phone: '9876500002', requestKey: rk() });
  assert.deepEqual([over.status, over.json().error], [409, 'online_share_full']);
  await w.hold('a', 2);
  assert.equal((await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity: 1, requestKey: 'bk-over-a-key' })).json().error, 'slot_sold_out');
  // Payment through the simulator confirms: one receipt with the free place on it, and its QR verifies publicly.
  const paid = (await h.request(pub(code, 'pay'), '', { booking: b.booking })).json();
  assert.deepEqual([paid.status, paid.callback], ['confirmed', 'booked']);
  assert.match(paid.receiptNumber, /\/TKT-\d{4}\/000001$/);
  assert.match(paid.qrSvg, /^<svg /);
  const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.number === paid.receiptNumber)!;
  assert.deepEqual([receipt.quantity, receipt.totalMinor, receipt.free, receipt.channel], [3, 6000, [{ category: 'child', count: 1 }], 'online']);
  const verified = (await h.request('/v1/public/receipts/verify?qr=' + encodeURIComponent(paid.qr))).text;
  assert.match(verified, new RegExp(paid.receiptNumber.replace(/[/]/g, '\\/')));
  assert.deepEqual([w.slotOf(w.slot.a).booked, w.slotOf(w.slot.a).held], [3, 2]);
  // Settlement ledger: the online order is a collection at the 'online' counter.
  assert.ok([...h.bookingStore.ledger.values()].some(l => l.counter === 'online' && l.amountMinor === 6000));
  // Evidence: anonymous public actions on temple A's chain; the chain verifies.
  const events = await h.events();
  const mine = events.filter(e => e.actor === 'public:online');
  assert.ok(mine.some(e => e.action === 'ticketing.online.book' && e.outcome === 'allowed' && e.institution === 'syn-temple-a' && e.actorType === 'anonymous'));
  assert.ok(mine.some(e => e.action === 'ticketing.online.book' && e.reason === 'online_share_full'));
  assert.ok(events.some(e => e.action === 'ticketing.online.confirmed' && e.detail?.receiptNumber === paid.receiptNumber));
  assert.equal(verifyChain(events).ok, true);
  // The phone number never enters evidence or the booking record in clear.
  assert.ok(!JSON.stringify(events).includes('9876500001'));
  assert.ok(!JSON.stringify([...h.hospitalityStore.data.ticketBookings.values()]).includes('9876500001'));
});

test('groups, free entitlements and refusals: limits, leader, escort rule, free-only confirmed at once', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const code = w.code('a');
  const big = await w.slotFor('a', 60, '05:00');
  const refusal = async (body: Record<string, unknown>) => (await h.request(pub(code, 'book'), '', { slot: big, phone: '9876500003', requestKey: rk(), ...body })).json().error;
  assert.equal(await refusal({ paid: 7 }), 'group_booking_required');
  assert.equal(await refusal({ paid: 7, group: true }), 'group_leader_required');
  assert.equal(await refusal({ paid: 31, group: true, leader: 'Synthetic Leader' }), 'group_too_large');
  assert.equal(await refusal({ paid: 1, free: { escort: 1 } }), 'escort_without_disabled');
  assert.equal(await refusal({ paid: 1, free: { child: 2, disabled: 1 } }), 'too_many_free_places');
  assert.equal(await refusal({ paid: 1, free: { senior: 1 } }), 'entitlement_not_offered');
  assert.equal(await refusal({ paid: 1, phone: '12345' }), 'phone_required');
  const group = await h.request(pub(code, 'book'), '', { slot: big, paid: 12, group: true, leader: 'Synthetic Leader', phone: '9876500004', requestKey: rk() });
  assert.equal(group.status, 201, group.text);
  assert.deepEqual([group.json().quantity, group.json().group.size, group.json().amountMinor], [12, 12, 36000]);
  // Free places only: no payment; confirmed at once with a receipt of amount 0.
  const free = await h.request(pub(code, 'book'), '', { slot: big, paid: 0, free: { disabled: 1, escort: 1 }, phone: '9876500005', requestKey: rk() });
  assert.equal(free.status, 201, free.text);
  assert.deepEqual([free.json().status, free.json().amountMinor, free.json().quantity], ['confirmed', 0, 2]);
  const r = [...h.bookingStore.receiptsById.values()].find(x => x.number === free.json().receiptNumber)!;
  assert.deepEqual(r.free, [{ category: 'disabled', count: 1 }, { category: 'escort', count: 1 }]);
  assert.ok((await h.events()).some(e => e.actor === 'entitlement:free' && e.action === 'ticketing.receipt.issue'));
});

test('recovery: number and phone find the ticket; wrong numbers lock it; unpaid bookings expire and free the online share; retention erases the digest', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const code = w.code('a');
  const b = (await h.request(pub(code, 'book'), '', { slot: w.slot.a, paid: 1, phone: '9876500006', requestKey: rk() })).json();
  await h.request(pub(code, 'pay'), '', { booking: b.booking });
  const found = await h.request(pub(code, 'recover'), '', { number: b.number, phone: '98765 00006' });
  assert.deepEqual([found.status, found.json().status, typeof found.json().qr], [200, 'confirmed', 'string']);
  // Wrong numbers: no_match four times, then locked (DS-1 proposed limit 5); the right number is refused while locked.
  for (let i = 0; i < 4; i++) assert.equal((await h.request(pub(code, 'recover'), '', { number: b.number, phone: '9000000000' })).json().error, 'no_match');
  const locked = await h.request(pub(code, 'recover'), '', { number: b.number, phone: '9000000000' });
  assert.deepEqual([locked.status, locked.json().error], [429, 'recovery_locked']);
  assert.equal((await h.request(pub(code, 'recover'), '', { number: b.number, phone: '9876500006' })).json().error, 'recovery_locked');
  // An unknown number answers like a wrong phone (no enumeration).
  assert.equal((await h.request(pub(code, 'recover'), '', { number: code + '/WEB/000099', phone: '9876500006' })).json().error, 'no_match');
  // Unpaid booking: after the payment window it expires and its online places return.
  const unpaid = (await h.request(pub(code, 'book'), '', { slot: w.slot.a, paid: 2, phone: '9876500007', requestKey: rk() })).json();
  assert.equal((await h.request(`/v1/public/temples/${code}/tickets?date=${w.slotOf(w.slot.a).date}`)).json().slots[0].onlineRemaining, 0);
  h.advance(11 * 60_000);
  assert.equal((await h.request(pub(code, 'status'), '', { booking: unpaid.booking })).json().status, 'expired');
  assert.equal((await h.request(`/v1/public/temples/${code}/tickets?date=${w.slotOf(w.slot.a).date}`)).json().slots[0].onlineRemaining, 2);
  // Retention: after the visit date plus DS-1 days the digest is erased and recovery no longer matches.
  h.advance(40 * 86_400_000);
  const swept = await h.hospitality.publicTickets.sweep();
  assert.ok(swept.erased >= 2);
  assert.equal((await h.request(pub(code, 'recover'), '', { number: b.number, phone: '9876500006' })).json().error, 'no_match');
  assert.ok((await h.events()).some(e => e.action === 'ticketing.online.contact_erase' && e.actor === 'system:retention'));
});

test('temple isolation and RBAC: another temple\'s slot is refused like a missing one; staff boards are per temple; assisted booking needs ticket.issue', async () => {
  const w = await bookingWorld();
  const { h } = w;
  const cross = await h.request(pub(w.code('a'), 'book'), '', { slot: w.slot.b, paid: 1, phone: '9876500008', requestKey: rk() });
  assert.deepEqual([cross.status, cross.json().error], [404, 'slot_not_found']);
  const a = (await h.request(pub(w.code('a'), 'book'), '', { slot: w.slot.a, paid: 1, phone: '9876500009', requestKey: rk() })).json();
  // A booking id of temple A is not found on temple B's code.
  assert.equal((await h.request(pub(w.code('b'), 'status'), '', { booking: a.booking })).json().error, 'booking_not_found');
  // Staff boards: temple A's officer sees A's booking; temple B's officer does not.
  const boardA = await h.request('/temple/devotee/tickets', w.officer.a);
  assert.equal(boardA.status, 200);
  assert.equal(boardA.text.includes('data-form="assisted-book"'), false);
  const desk = await h.request('/temple/devotee/tickets', w.cashier.a);
  assert.equal(desk.text.includes('data-form="assisted-book"'), true);
  assert.equal(desk.text.includes('value="' + w.slot.a + '"'), true);
  assert.equal(desk.text.includes(w.slot.b), false);
  assert.match(boardA.text, new RegExp(a.number.replace(/[/]/g, '\\/')));
  assert.doesNotMatch((await h.request('/temple/devotee/tickets', w.officer.b)).text, /WEB\/000001/);
  // Assisted booking: the cashier (ticket.issue) books for a devotee with assistance needs; the officer (no ticket.issue) is refused.
  const assisted = await h.request('/v1/ticketing/assisted/book', w.cashier.a, { slot: w.slot.a, paid: 0, free: { disabled: 1 }, phone: '9876500010', assistance: ['wheelchair'], requestKey: rk() });
  assert.equal(assisted.status, 201, assisted.text);
  assert.deepEqual([assisted.json().status, assisted.json().assistance], ['confirmed', ['wheelchair']]);
  assert.equal((await h.request('/v1/ticketing/assisted/book', w.officer.a, { slot: w.slot.a, paid: 1, phone: '9876500011', requestKey: rk() })).status, 403);
  // Temple B's cashier cannot book temple A's slot through the assisted path either.
  assert.equal((await h.request('/v1/ticketing/assisted/book', w.cashier.b, { slot: w.slot.a, paid: 1, phone: '9876500012', requestKey: rk() })).json().error, 'slot_not_found');
  // A housekeeper has no access to the board.
  const cleaner = await h.signIn(demoCleaner, 'housekeeper@temple-a');
  assert.equal((await h.request('/temple/devotee/tickets', cleaner)).status, 404);
  assert.equal((await h.request('/v1/ticketing/assisted/book', cleaner, { slot: w.slot.a, paid: 1, phone: '9876500013', requestKey: rk() })).status, 403);
  void demoLogin;
});

test('after a visit starts the assisted desk points to the counter before asking for visitor details', async () => {
  const w = await bookingWorld({ gate: true });
  w.toWindow();
  for (const page of ['tickets', 'waitlist']) {
    const response = await w.h.request('/temple/devotee/' + page, w.cashier.a);
    assert.equal(response.status, 200);
    assert.ok(response.text.includes('Go to Counter'));
    assert.ok(!response.text.includes('name="phone"'));
  }
});
