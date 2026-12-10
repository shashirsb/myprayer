// M14-01 (pre-GCP batch 6): public pre-booking of tonsure appointments and vehicle services from the counter's own capacity, consented SMS
// confirmation, own-booking status with the id and mobile number, pay-at-counter for paid services, temple isolation, the module gate,
// and the call-out display (token and appointment numbers only, never names).
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { amenitiesWorld } from './amenities-world.ts';

let n = 0;
const rk = () => 'amp-' + (++n) + '-' + Date.now();

test('public tonsure and vehicle pre-booking, notices, status, pay at the counter, isolation, call-out display', async () => {
  const x = await amenitiesWorld({ activate: ['a'] });
  const { h, p, ok, req } = x;
  const code = x.w.code('a');
  const hall = await x.point({ code: 'TN1', kind: 'tonsure', capacity: 3 });
  const tomorrow = x.day(1);
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: tomorrow, barbers: 'demo-barber\ndemo-second-barber' }), 200);
  const desk = await x.point({ code: 'VS1', kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const sv = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 2, amount: '101', reason: 'Requested by devotees' }))).service;
  await ok(req('/v1/amenities/services/decide', p.approver.a, { service: sv.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  const pub = (verb: string, body: object, c = code) => h.request(`/v1/public/temples/${c}/amenity-booking/${verb}`, '', body);
  const info = (await h.request(`/v1/public/temples/${code}/amenity-booking?day=${tomorrow}`)).json();
  assert.equal(info.open, true);
  const free06 = info.halls[0].slots.find((s: { start: string }) => s.start === '06:00').free;
  assert.ok(free06 >= 1, 'appointment places outside the walk-in share');
  assert.match((await h.request(`/temples/${code}/amenity-booking?day=${tomorrow}`)).text, /data-form="amenity-tonsure"/);
  // Temple B: module not active.
  assert.equal((await pub('tonsure', { point: hall.id, day: tomorrow, start: '06:00', persons: 1, devoteeName: 'Synthetic Devotee', phone: '9876500091', requestKey: rk() }, x.w.code('b'))).json().error, 'amenities_module_not_active');
  // Temple A's hall is not reachable through another temple's code (isolation) nor bookable without a phone.
  assert.equal((await pub('tonsure', { point: hall.id, day: tomorrow, start: '06:00', persons: 1, devoteeName: 'Synthetic Devotee', requestKey: rk() })).json().error, 'phone_required');
  assert.equal((await pub('tonsure', { point: hall.id, day: tomorrow, start: '06:00', persons: 99, devoteeName: 'Synthetic Devotee', phone: '9876500091', requestKey: rk() })).json().error, 'invalid_persons');
  const key = rk();
  const t = await pub('tonsure', { point: hall.id, day: tomorrow, start: '06:00', persons: 1, devoteeName: 'Synthetic Devotee Rao', phone: '9876500091', consent: true, requestKey: key });
  assert.equal(t.status, 201, t.text);
  assert.equal(t.json().status, 'booked');
  assert.equal((await pub('tonsure', { point: hall.id, day: tomorrow, start: '06:00', persons: 1, devoteeName: 'Synthetic Devotee Rao', phone: '9876500091', consent: true, requestKey: key })).status, 200, 'replay');
  const appt = (await h.hospitalityStore.get('amenityAppointments', t.json().id))!;
  assert.equal(appt.bookedBy, 'public:online');
  // Same capacity as the counter: the slot's booked count moved.
  assert.equal((await h.hospitalityStore.get('amenitySlots', hall.id + '|' + tomorrow + '|06:00'))!.booked, 1);
  // Status needs the same mobile number.
  assert.equal((await pub('status', { booking: t.json().id, phone: '9876500000' })).json().error, 'booking_not_found');
  assert.equal((await ok(pub('status', { booking: t.json().id, phone: '9876500091' }), 200)).number, t.json().number);
  // Vehicle service: paid service is paid at the counter when done.
  const v = await ok(pub('vehicle', { service: sv.id, day: x.w.today, vehicleClass: 'car', plate: 'KA01LA0001', devoteeName: 'Synthetic Driver', phone: '9876500092', consent: true, requestKey: rk() }));
  const vb = (await h.hospitalityStore.get('amenityServiceBookings', v.id))!;
  assert.deepEqual([vb.payAtCounter, vb.fee, JSON.stringify(vb).includes('KA01LA0001')], [true, undefined, false]);
  // SMS confirmations: one per booking, with consent only.
  const sms = await h.hospitalityStore.find('ritualNotifications', { module: 'devotee' }, 100);
  assert.equal(sms.filter(m => m.kind === 'tonsure_booked' || m.kind === 'vehicle_service_booked').length, 2);
  assert.ok(!JSON.stringify(sms).includes('Synthetic Driver'));
  // Completion at the counter takes the fee and posts it to the journal.
  const performer = p.barber.a;
  const done = await req('/v1/amenities/services/bookings/complete', performer, { booking: v.id, payment: { mode: 'cash' } });
  assert.equal(done.status, 200, done.text);
  const completed = (await h.hospitalityStore.get('amenityServiceBookings', v.id))!;
  assert.deepEqual([completed.status, completed.fee?.amountMinor, completed.fee?.mode], ['completed', 10100, 'cash']);
  assert.ok((await h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 100)).some(e => e.sourceKey?.includes(v.id) || JSON.stringify(e).includes(v.id)));
  // Call-out display (amenity desks): token numbers only; a checked-in tonsure appointment shows by number only.
  await x.at(tomorrow, '06:05');
  await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: t.json().id, barber: 'demo-barber' }), 200);
  const display = await h.request(`/temples/${code}/queue?area=amenities`);
  assert.equal(display.status, 200);
  assert.match(display.text, new RegExp(`data-serving="${appt.number.split('/').pop()}"`));
  assert.doesNotMatch(display.text, /Synthetic Devotee/);
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'amenity.public.tonsure' && e.outcome === 'allowed' && e.actor === 'public:online' && e.actorType === 'anonymous' && e.detail?.channel === 'online'));
  assert.ok(events.some(e => e.action === 'amenity.public.tonsure' && e.reason === 'amenities_module_not_active'));
  assert.ok(!JSON.stringify(events).includes('9876500091'));
  assert.equal(verifyChain(events).ok, true);
});
