// Pilgrim Amenities (module 14): bathing and rest capacity and overstay, tonsure slots (barbers on duty, walk-in share, check-in, assigned
// completion, no-show, contact erasure), parking by vehicle class (plate match, lost pass, plate erasure), the temple's own vehicle services
// (approved before offered, daily capacity, refund due recorded on cancel), and route publication (independent, revisions supersede).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amenitiesWorld } from './amenities-world.ts';
import { upiPaid } from './upi-helper.ts';

const HOUR = 3_600_000, MIN = 60_000;

test('bathing ghat: entries within capacity, exit by visit, overstay flagged by the sweep, closed points refuse', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const ghat = await x.point({ kind: 'bathing', capacity: 10, audience: 'women', accessible: 'true' });
  const enter = (persons: number, who = p.attendant.a) => req('/v1/amenities/visits', who, { point: ghat.id, persons, requestKey: x.w.next('avs') });
  const first = await ok(enter(6));
  assert.equal(first.visit.persons, 6);
  const over = await enter(5);
  assert.equal(over.status, 409);
  assert.equal(over.json().error, 'point_full');
  await ok(enter(4));
  // A counter attendant of another station cannot record entries here.
  assert.equal((await enter(1, p.parking.a)).status, 403);
  const out = await ok(req('/v1/amenities/visits/exit', p.attendant.a, { visit: first.visit.id }), 200);
  assert.equal(out.visit.overstay, undefined);
  assert.equal((await req('/v1/amenities/visits/exit', p.attendant.a, { visit: first.visit.id })).json().error, 'visit_already_closed');
  h.advance(50 * MIN);
  const swept = await h.hospitality.sweep();
  assert.equal(swept.amenities.overstays, 1);
  await x.jump(0);
  const v = await x.view(ghat);
  assert.equal(v.point.occupancy, 4);
  assert.equal(v.point.overstays, 1);
  // Closed by the supervisor: entries refused; the public page no longer lists it.
  await ok(req('/v1/amenities/points/status', p.supervisor.a, { point: ghat.id, status: 'closed', reason: 'Cleaning break' }), 200);
  assert.equal((await enter(1)).json().error, 'point_closed');
  // Retiring needs it to be empty.
  assert.equal((await req('/v1/amenities/points/status', p.officer.a, { point: ghat.id, status: 'retired', reason: 'Replaced' })).json().error, 'point_in_use');
});

test('tonsure: places per slot follow barbers on duty with a walk-in share; check-in to a free barber; only that barber completes; no-shows', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h, w } = x;
  const hall = await x.point({ kind: 'tonsure', capacity: 4, opens: '06:00', closes: '18:00' });
  const book = (fields: Record<string, unknown>, who = p.attendant.a) => req('/v1/amenities/tonsure', who, { point: hall.id, requestKey: w.next('atn'), persons: 1, devoteeName: 'Synthetic Devotee', ...fields });
  // No barbers on duty: nothing can be booked.
  assert.equal((await book({ day: w.today, start: '11:00' })).json().error, 'no_barbers_on_duty');
  // Only eligible performers can be rostered; the supervisor rosters two barbers for today.
  assert.equal((await req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: w.today, barbers: 'demo-barber\ndemo-amenity-attendant' })).json().error, 'barber_not_eligible');
  assert.equal((await req('/v1/amenities/barbers', p.attendant.a, { point: hall.id, day: w.today, barbers: 'demo-barber' })).status, 403);
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: w.today, barbers: 'demo-barber\ndemo-second-barber' }), 200);
  // Two barbers, 25% walk-in share: one appointment place and two places in all per slot.
  const appt = await ok(book({ day: w.today, start: '11:00', phone: '9000011111' }));
  assert.equal(appt.appointment.phoneMasked, '90••••••11');
  const second = await book({ day: w.today, start: '11:00' });
  assert.equal(second.status, 409);
  assert.equal(second.json().error, 'slot_full');
  assert.equal((await book({ day: w.today, start: '09:00' })).json().error, 'slot_in_the_past');
  assert.equal((await book({ day: x.day(30), start: '11:00' })).json().error, 'invalid_day');
  // Walk-ins go to the current slot (10:00) and use the walk-in share too.
  const walkIn = await ok(book({ walkIn: 'true', persons: 1 }));
  assert.equal(walkIn.appointment.start, '10:00');
  const walkIn2 = await ok(book({ walkIn: 'true', persons: 1 }));
  assert.equal((await book({ walkIn: 'true', persons: 1 })).json().error, 'slot_full');
  // Too early for the 11:00 appointment (from 30 minutes before).
  assert.equal((await req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: appt.appointment.id, barber: 'demo-barber' })).json().error, 'too_early_to_check_in');
  // Check-in to a barber on duty; the same barber cannot take a second person until done.
  assert.equal((await req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: walkIn.appointment.id, barber: 'demo-volunteer' })).json().error, 'barber_not_on_duty');
  const inA = await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: walkIn.appointment.id, barber: 'demo-barber' }), 200);
  assert.equal(inA.appointment.status, 'checked-in');
  assert.equal((await req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: walkIn2.appointment.id, barber: 'demo-barber' })).json().error, 'barber_busy');
  // A barber on duty cannot be dropped from the roster while working.
  assert.equal((await req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: w.today, barbers: 'demo-second-barber' })).json().error, 'barber_has_work');
  // The barber sees their work; only the assigned barber completes it.
  const work = await ok(req('/v1/amenities', p.barber.a), 200);
  assert.equal(work.mode, 'performer');
  assert.equal(work.work.tonsure.length, 1);
  const other = await req('/v1/amenities/tonsure/complete', p.barber2.a, { appointment: walkIn.appointment.id });
  assert.equal(other.status, 403);
  assert.equal(other.json().error, 'not_assigned_barber');
  const done = await ok(req('/v1/amenities/tonsure/complete', p.barber.a, { appointment: walkIn.appointment.id }), 200);
  assert.equal(done.appointment.status, 'completed');
  await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: walkIn2.appointment.id, barber: 'demo-barber' }), 200);
  // Cancel frees the place for another booking.
  const cancelled = await ok(req('/v1/amenities/tonsure/cancel', p.attendant.a, { appointment: appt.appointment.id, reason: 'Family postponed the visit' }), 200);
  assert.equal(cancelled.appointment.status, 'cancelled');
  const rebook = await ok(book({ day: w.today, start: '11:00' }));
  // No-show: after the grace period (20 minutes) the sweep marks it and frees nothing more (the slot has passed).
  await x.at(w.today, '11:21');
  const swept = await h.hospitality.sweep();
  assert.equal(swept.amenities.noShows, 1);
  const v = await x.view(hall);
  const r = v.appointments.find((a: { id: string }) => a.id === rebook.appointment.id);
  assert.equal(r.status, 'no-show');
  // A walk-in added late in the slot (after the slot's own grace ended at 11:20) has its window from when it was added.
  const late = await ok(book({ walkIn: 'true', persons: 1 }));
  assert.equal(late.appointment.start, '11:00');
  await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: late.appointment.id, barber: 'demo-second-barber' }), 200);
  assert.equal((await h.hospitality.sweep()).amenities.noShows, 0);
  // Contact numbers are erased after the retention period (AM-8: 30 days).
  await x.jump(31 * 24 * HOUR);
  const swept2 = await h.hospitality.sweep();
  assert.equal(swept2.amenities.contactsErased, 1);
});

test('parking: capacity per vehicle class, one pass per plate, exit needs the matching plate, lost pass released by a supervisor, plates erased', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const lot = await x.point({ kind: 'parking', station: 'syn-parking-01', classes: 'car:2, bus:1', capacity: undefined });
  assert.equal(lot.capacity, 3);
  await x.fee(lot, 'car', '30');
  const park = (plate: string, vehicleClass = 'car', fields: Record<string, unknown> = {}) => req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass, plate, requestKey: x.w.next('apk'), payment: { mode: 'cash' }, ...fields });
  const a = await ok(park('KA 01 AB 1234'));
  assert.equal(a.pass.plate, 'KA01AB1234');
  assert.equal(a.pass.plateMasked.slice(-4), '1234');
  assert.equal(a.pass.fee.amountMinor, 3000);
  const dup = await park('ka-01-ab-1234');
  assert.equal(dup.status, 409);
  assert.equal(dup.json().error, 'vehicle_already_parked');
  assert.equal((await park('not a plate')).json().error, 'invalid_registration');
  assert.equal((await park('KA05MN0001', 'van')).json().error, 'invalid_vehicle_class');
  const b = await ok(park('KA02CD5678'));
  assert.equal((await park('KA03EF9012')).json().error, 'parking_full');
  await ok(park('KA04GH3456', 'bus', { payment: undefined }));
  // The deposit-counter attendant is not at the parking counter.
  assert.equal((await req('/v1/amenities/parking', p.attendant.a, { point: lot.id, vehicleClass: 'car', plate: 'KA09ZZ0009', requestKey: x.w.next('apk') })).status, 403);
  // Exit: pass number and plate must match.
  assert.equal((await req('/v1/amenities/parking/exit', p.parking.a, { passNumber: a.pass.number, plate: 'KA02CD5678' })).json().error, 'registration_mismatch');
  const out = await ok(req('/v1/amenities/parking/exit', p.parking.a, { passNumber: a.pass.number, plate: 'KA01AB1234' }), 200);
  assert.equal(out.pass.status, 'exited');
  // The same vehicle can come back (the plate is unique only while parked).
  await ok(park('KA01AB1234'));
  // Lost pass: recorded by the attendant, released by a supervisor who did not record it.
  await ok(req('/v1/amenities/parking/lost', p.parking.a, { point: lot.id, plate: 'KA02CD5678', note: 'Owner showed the vehicle papers' }), 200);
  assert.equal((await req('/v1/amenities/parking/exit', p.parking.a, { pass: b.pass.id, plate: 'KA02CD5678' })).json().error, 'lost_pass_claim_pending');
  assert.equal((await req('/v1/amenities/parking/lost/decide', p.parking.a, { pass: b.pass.id, decision: 'approve', note: 'Self' })).status, 403);
  const released = await ok(req('/v1/amenities/parking/lost/decide', p.supervisor.a, { pass: b.pass.id, decision: 'approve', note: 'Papers match the registration' }), 200);
  assert.equal(released.pass.status, 'exited');
  // Ministry figures carry counts only: no plates.
  const m = await ok(req('/v1/ministry/amenities', p.ministry1), 200);
  assert.ok(!JSON.stringify(m).includes('KA01AB1234'));
  assert.ok(!JSON.stringify(m).includes('1234'));
  // After AM-9 retention (7 days after exit) registration numbers are erased from exited passes.
  await x.jump(8 * 24 * HOUR);
  const swept = await h.hospitality.sweep();
  assert.equal(swept.amenities.platesErased, 2);
  const v = await x.view(lot);
  assert.ok(v.vehicles.filter((y: { status: string }) => y.status === 'exited').every((y: { plate?: string }) => !y.plate));
  // Still-parked vehicles keep their plate and are flagged as overstaying.
  assert.ok(swept.amenities.overstays >= 1);
});

test('vehicle services: proposed by the officer, approved by a different person, booked within daily capacity, completed by a performer', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const desk = await x.point({ kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const proposed = await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car,two-wheeler', durationMinutes: 20, dailyCapacity: 2, amount: '101', reason: 'Requested by devotees' }));
  assert.equal(proposed.service.status, 'pending');
  const sv = proposed.service;
  const book = async (fields: Record<string, unknown> = {}) => req('/v1/amenities/services/bookings', p.parking.a, { service: sv.id, requestKey: x.w.next('avb'), day: x.w.today, vehicleClass: 'car', plate: 'KA01AB1234',
    devoteeName: 'Synthetic Devotee', payment: { mode: 'upi', reference: await upiPaid(x.h, p.parking.a, '101') }, ...fields });
  assert.equal((await book()).json().error, 'service_not_offered');
  assert.equal((await req('/v1/amenities/services/decide', p.self, { service: sv.id, decision: 'approve', note: 'Own proposal' })).json().error, 'self_review_refused');
  const approved = await ok(req('/v1/amenities/services/decide', p.approver.a, { service: sv.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  assert.equal(approved.service.status, 'active');
  assert.equal((await book({ vehicleClass: 'bus' })).json().error, 'invalid_vehicle_class');
  const b1 = await ok(book());
  assert.equal(b1.booking.fee.amountMinor, 10100);
  assert.equal(b1.booking.plateMasked.slice(-4), '1234');
  assert.equal(b1.booking.plate, undefined);
  const b2 = await ok(book({ plate: 'KA02CD5678' }));
  assert.equal((await book({ plate: 'KA03EF9012' })).json().error, 'service_full');
  // A barber or priest (ritual worker) performs it; a counter attendant cannot.
  assert.equal((await req('/v1/amenities/services/bookings/complete', p.parking.a, { booking: b1.booking.id })).status, 403);
  const done = await ok(req('/v1/amenities/services/bookings/complete', p.barber.a, { booking: b1.booking.id }), 200);
  assert.equal(done.booking.status, 'completed');
  // Cancelling a paid booking records the refund due (not paid out) and frees the place.
  await ok(req('/v1/amenities/services/bookings/cancel', p.parking.a, { booking: b2.booking.id, reason: 'Devotee could not come' }), 200);
  const events = await x.events();
  const cancel = events.find(e => e.action === 'amenity.service.cancel');
  assert.equal(cancel?.detail?.refundDueMinor, 10100);
  await ok(book({ plate: 'KA03EF9012' }));
  // Withdrawn: no more bookings.
  await ok(req('/v1/amenities/services/withdraw', p.officer.a, { service: sv.id, reason: 'Season over' }), 200);
  assert.equal((await book({ day: x.day(1) })).json().error, 'service_not_offered');
});

test('routes: drafted by the officer, published by a different person, a revision supersedes, the public page shows only what is published', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const draft = (fields: Record<string, unknown> = {}) => req('/v1/amenities/routes', p.officer.a, { requestKey: x.w.next('art'), code: 'PADA1', kind: 'walking', name: 'Padayatra route from the river',
    from: 'River ghat', to: 'East gate', waypoints: 'River ghat\nRest shelter\nEast gate', facilities: 'water,toilets,first-aid', distanceKm: '3.5', stepFree: 'true', notes: 'Shade every 500 m', ...fields });
  const r1 = (await ok(draft())).route;
  assert.equal(r1.revision, 1);
  assert.equal((await draft()).json().error, 'route_draft_exists');
  assert.equal((await req('/v1/amenities/routes/publish', p.self, { route: r1.id })).json().error, 'self_review_refused');
  await ok(req('/v1/amenities/routes/publish', p.approver.a, { route: r1.id }), 200);
  // A shuttle needs departure times.
  assert.equal((await draft({ code: 'SHUT1', kind: 'shuttle' })).json().error, 'departures_required');
  const r2 = (await ok(draft({ notes: 'Shade every 300 m (revised)' }))).route;
  assert.equal(r2.revision, 2);
  // Publicly: the module is active and the page is on, so revision 1 is shown until revision 2 is published.
  const code = x.w.code('a');
  let pub = (await h.request('/v1/public/temples/' + code + '/amenities', '')).json();
  assert.equal(pub.open, true);
  assert.equal(pub.routes.length, 1);
  assert.equal(pub.routes[0].revision, 1);
  await ok(req('/v1/amenities/routes/publish', p.approver.a, { route: r2.id }), 200);
  pub = (await h.request('/v1/public/temples/' + code + '/amenities', '')).json();
  assert.equal(pub.routes.length, 1);
  assert.equal(pub.routes[0].revision, 2);
  const overview = await ok(req('/v1/amenities', p.officer.a), 200);
  assert.deepEqual(overview.routes.filter((r: { code: string }) => r.code === 'PADA1').map((r: { revision: number; status: string }) => r.revision + ':' + r.status), ['2:published']);
  // Withdrawn: gone from the public page.
  await ok(req('/v1/amenities/routes/withdraw', p.officer.a, { route: r2.id, reason: 'Road works on the route' }), 200);
  pub = (await h.request('/v1/public/temples/' + code + '/amenities', '')).json();
  assert.equal(pub.routes.length, 0);
});

test('festival transport: shuttles and accessible routes of an approved festival appear on the amenities board and public page (read only)', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h, w } = x;
  // The festival module is not needed to read a plan; plans are created through Festival Control's own endpoints by the officer.
  const f = (await ok(req('/v1/festival/plans', p.officer.a, { requestKey: w.next('fes'), code: 'FES-AM', name: 'Synthetic Jatre', startDay: x.day(4), endDay: x.day(5), reason: 'Synthetic festival' }))).festival;
  let cur = f;
  cur = (await ok(req('/v1/festival/plans/amend', p.officer.a, { festival: f.id, section: 'shuttles', version: cur.version, code: 'SH1', name: 'Parking shuttle', stops: 'Parking\nEast gate', departures: '07:00\n09:00', capacity: 20, accessible: 'true' }), 200)).festival;
  // Drafts are not shown; only approved or live plans.
  let ov = await ok(req('/v1/amenities', p.officer.a), 200);
  assert.equal(ov.festivalTransport.length, 0);
  // Mark the plan approved directly in the shared store (the approval workflow itself is covered by the Festival Control tests).
  await h.hospitalityStore.transact(async tx => { const doc = await tx.get('festivals', f.id); await tx.update('festivals', f.id, { version: doc!.version }, { status: 'approved', version: doc!.version + 1 }); });
  ov = await ok(req('/v1/amenities', p.officer.a), 200);
  assert.equal(ov.festivalTransport.length, 1);
  assert.equal(ov.festivalTransport[0].shuttles[0].code, 'SH1');
  const pub = (await h.request('/v1/public/temples/' + w.code('a') + '/amenities', '')).json();
  assert.equal(pub.festivals[0].shuttles[0].name, 'Parking shuttle');
  assert.equal(pub.festivals[0].number, undefined);
  void cur;
});
