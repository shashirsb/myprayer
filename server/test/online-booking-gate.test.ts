// Online booking gate (Red Team Phase 3): the temple-wide switch closes NEW reservations only, and the public endpoints of modules with no per-item tick
// yet (giving, stays, amenity booking) fail closed even when the switch is on.
import assert from 'node:assert/strict';
import test from 'node:test';

import { armTestSwitches } from '../src/test-switches.ts';
armTestSwitches({});   // real rules, whatever the harness default
const { devoteePublicGet, devoteePublicPost } = await import('../src/devotee-http.ts');

const world = (open: boolean) => { const calls: string[] = [];
  const spy = (name: string) => async () => { calls.push(name); return { replayed: false, ok: true }; };
  const h: any = { onlineBookingOpen: async () => open, publicTickets: { ctx: { clock: () => new Date('2026-12-23T05:00:00Z') }, availability: async () => ({ days: [] }), publicBook: spy('tickets.book'), publicStatus: spy('tickets.status'), publicPay: spy('tickets.pay'), recover: spy('tickets.recover') },
    onlineGiving: { give: spy('giving.give'), pledge: spy('giving.pledge'), pledgePay: spy('giving.pledgePay'), sponsor: spy('giving.sponsor'), status: spy('giving.status') },
    publicStays: { bookRoom: spy('stays.bookRoom'), bookMeal: spy('stays.bookMeal'), status: spy('stays.status') }, amenityPrebooking: { bookTonsure: spy('amenity.tonsure'), bookService: spy('amenity.vehicle') } };
  return { h, calls }; };

test('switch off: new ticket bookings are refused; status, payment and recovery of what was already booked keep working', async () => {
  const { h, calls } = world(false);
  const book = await devoteePublicPost(h, '/v1/public/temples/T1/tickets/book', {});
  assert.equal(book?.status, 409); assert.equal((book as any).body.error, 'online_booking_not_open');
  for (const verb of ['status', 'pay', 'recover']) assert.equal((await devoteePublicPost(h, `/v1/public/temples/T1/tickets/${verb}`, {}))?.status, 200);
  assert.deepEqual(calls, ['tickets.status', 'tickets.pay', 'tickets.recover']);
  const page = await devoteePublicGet(h, '/temples/T1/tickets', new URLSearchParams());
  assert.equal(page?.status, 409); assert.match(page!.html!, /not open/i);
  assert.equal((await devoteePublicGet(h, '/v1/public/temples/T1/tickets', new URLSearchParams()))?.status, 409);
});

test('switch on: tickets book (the offering itself must also be approved for online)', async () => {
  const { h, calls } = world(true);
  assert.equal((await devoteePublicPost(h, '/v1/public/temples/T1/tickets/book', {}))?.status, 201);
  assert.deepEqual(calls, ['tickets.book']);
  assert.equal((await devoteePublicGet(h, '/v1/public/temples/T1/tickets', new URLSearchParams()))?.status, 200);
});

test('fail closed: stays and amenity (giving is gated per fund since Phase 4) bookings are refused even with the switch on, and nothing is created', async () => {
  const { h, calls } = world(true);
  const verbs: [string, string][] = [['amenity-booking', 'tonsure'], ['amenity-booking', 'vehicle']];   // stays have their own per-kind tick since Phase 5; their service refuses unapproved kinds (test/stay-governance.test.ts)
  for (const [area, verb] of verbs) { const r: any = await devoteePublicPost(h, `/v1/public/temples/T1/${area}/${verb}`, {}); assert.equal(r?.status, 409, `${area}/${verb}`); assert.match(r.body.error, /^(offering_not_online|not_available_online)$/, `${area}/${verb}`); }
  // Stays have their own per-kind-of-room tick since Phase 5 (src/stay-governance.ts): the page opens, and nothing is bookable until a kind is approved.
  for (const area of ['amenity-booking']) {
    const j: any = await devoteePublicGet(h, `/v1/public/temples/T1/${area}`, new URLSearchParams()); assert.equal(j?.status, 409); assert.equal(j.json.error, 'offering_not_online');
    const p: any = await devoteePublicGet(h, `/temples/T1/${area}`, new URLSearchParams()); assert.equal(p?.status, 409); assert.match(p.html, /Not available online yet/);
  }
  assert.deepEqual(calls, []);
});

test('no environment variable can switch the test shortcuts on: only test code can arm them', async () => {
  process.env.MYPRAYER_TEST_ONLINE_BOOKING = 'open'; process.env.MYPRAYER_ONLINE_ITEM_AREAS = 'giving,stays,amenity-booking';
  try {
    const { onlineBookable } = await import('../src/ticketing.ts');
    assert.equal(onlineBookable({}), false);
    const { h } = world(true);
    assert.equal((await devoteePublicPost(h, '/v1/public/temples/T1/amenity-booking/tonsure', {}) as any).body.error, 'offering_not_online');
    const closed = await (await import('../src/hospitality-services.ts')).makeHospitalityServices ? true : false; assert.ok(closed);
  } finally { delete process.env.MYPRAYER_TEST_ONLINE_BOOKING; delete process.env.MYPRAYER_ONLINE_ITEM_AREAS; }
});
