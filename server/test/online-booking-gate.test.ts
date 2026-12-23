// Online booking gate (Red Team Phase 3): the temple-wide switch closes NEW reservations only, and the public endpoints of modules with no per-item tick
// yet (giving, stays, amenity booking) fail closed even when the switch is on.
import assert from 'node:assert/strict';
import test from 'node:test';

process.env.MYPRAYER_ONLINE_ITEM_AREAS = '';   // a real stack's setting, whatever the harness default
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

test('fail closed: giving, stays and amenity bookings are refused even with the switch on, and nothing is created', async () => {
  const { h, calls } = world(true);
  const verbs: [string, string][] = [['giving', 'give'], ['giving', 'pledge'], ['giving', 'pledge-pay'], ['giving', 'sponsor'], ['stays', 'book-room'], ['stays', 'book-meal'], ['amenity-booking', 'tonsure'], ['amenity-booking', 'vehicle']];
  for (const [area, verb] of verbs) { const r: any = await devoteePublicPost(h, `/v1/public/temples/T1/${area}/${verb}`, {}); assert.equal(r?.status, 409, `${area}/${verb}`); assert.equal(r.body.error, 'offering_not_online'); }
  for (const area of ['giving', 'stays', 'amenity-booking']) {
    const j: any = await devoteePublicGet(h, `/v1/public/temples/T1/${area}`, new URLSearchParams()); assert.equal(j?.status, 409); assert.equal(j.json.error, 'offering_not_online');
    const p: any = await devoteePublicGet(h, `/temples/T1/${area}`, new URLSearchParams()); assert.equal(p?.status, 409); assert.match(p.html, /Not available online yet/);
  }
  assert.deepEqual(calls, []);
});
