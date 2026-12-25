// Red Team Phase 5 round 2: an accommodation report can be read for one guest house; the two guest houses add up to the whole temple; an unknown guest house is refused. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

test('report by guest house: each house shows its own bookings, the temple report is their sum, unknown or other-temple house refused', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r1 = await w.rooms('a', 2);
  const fac2 = (await w.ok(h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Synthetic Second House', location: 'Behind the tank' }))).facility;
  const type2 = (await w.ok(h.request('/v1/accommodation/room-types', w.officer.a, { facility: fac2.id, name: 'Second double', units: 2, maxGuests: 2, charge: 'paid' }))).roomType;
  const rate2 = (await w.ok(w.proposeRate('a', 'accommodation', type2.id, '500'))).rate; await w.ok(w.approveRate('a', rate2.id), 200);
  assert.equal((await w.book('a', r1.paid.id, { checkIn: w.today, checkOut: w.day(1) })).status, 201);
  assert.equal((await w.book('a', type2.id, { checkIn: w.today, checkOut: w.day(1), rooms: 2, guests: 2 })).status, 201);
  const csv = async (q: string) => (await h.request(`/temple/stay-reports?kind=register&from=${w.today}&to=${w.day(2)}&format=csv${q}`, w.officer.a)).text;
  const all = await csv(''), one = await csv('&facility=' + r1.facility.id), two = await csv('&facility=' + fac2.id);
  const rows = (t: string) => t.split('\n').filter(l => /ACM-/.test(l)).length;
  assert.equal(rows(all), 2); assert.equal(rows(one), 1); assert.equal(rows(two), 1);
  assert.ok(!/Second double/.test(one) && !/Second double/.test(one) && /Second double/.test(two));
  const page = await h.request(`/temple/stay-reports?kind=register&from=${w.today}&to=${w.day(2)}`, w.officer.a);
  assert.match(page.text, /data-stay-report-facility/);
  assert.match((await h.request(`/temple/stay-reports?kind=register&facility=${fac2.id}`, w.officer.b)).text, /facility_not_found|not_found/);
  assert.equal((await h.request(`/temple/stay-reports?kind=collections&from=${w.today}&to=${w.day(2)}&facility=00000000-0000-4000-8000-000000000000`, w.officer.a)).status, 404);
});
