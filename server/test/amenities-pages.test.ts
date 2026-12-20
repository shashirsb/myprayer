// Pilgrim Amenities (module 14): the temple and Ministry screens render for each role, show only what the role may act on, and every form posts to
// a route that exists. Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityRoutes } from '../src/hospitality-http.ts';
import { amenitiesWorld } from './amenities-world.ts';

const actionsOf = (html: string) => [...html.matchAll(/<form[^>]*>/g)].map(m => m[0]).filter(tag => /method="post"/.test(tag)).map(tag => /action="([^"]+)"/.exec(tag)![1]);

test('temple screens: board, point pages and every drawer render per role; every form posts to a known route', async () => {
  const x = await amenitiesWorld();
  const { ok, req, p } = x;
  const page = async (path: string, who: string, status = 200) => {
    const r = await req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/module/') || a === '/v1/role-view', 'unknown form action ' + a + ' on ' + path);
    return r.text;
  };
  const fw = await x.point({ code: 'FW1', capacity: 5 });
  const ph = await x.point({ code: 'PH1', kind: 'phone', station: 'syn-amenity-02', capacity: 5 });
  const ghat = await x.point({ code: 'BG1', kind: 'bathing', capacity: 20 });
  const hall = await x.point({ code: 'TN1', kind: 'tonsure', capacity: 3 });
  const lot = await x.point({ code: 'PK1', kind: 'parking', station: 'syn-parking-01', classes: 'car:5,bus:2', capacity: undefined });
  const desk = await x.point({ code: 'VS1', kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  await x.fee(fw, 'token', '2');
  await ok(x.charge(fw, p.attendant.a), 200);
  const dep = await x.deposited(fw, p.attendant.a, { payment: { mode: 'cash' } });
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: x.w.today, barbers: 'demo-barber' }), 200);
  const ap = (await ok(req('/v1/amenities/tonsure', p.attendant.a, { point: hall.id, requestKey: x.w.next('atn'), walkIn: 'true', persons: 1, devoteeName: 'Synthetic Devotee' }))).appointment;
  await ok(req('/v1/amenities/tonsure/check-in', p.attendant.a, { appointment: ap.id, barber: 'demo-barber' }), 200);
  await ok(req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass: 'car', plate: 'KA01AB1234', requestKey: x.w.next('apk') }));
  await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a vehicle', vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 5, reason: 'Synthetic' }));
  await ok(req('/v1/amenities/routes', p.officer.a, { requestKey: x.w.next('art'), code: 'PADA1', kind: 'walking', name: 'Padayatra route', from: 'River ghat', to: 'East gate' }));

  // The officer's board: all points, register, services and routes.
  const today = await page('/temple/amenities', p.officer.a);
  assert.match(today, /data-amenity-board/);
  const board = await page('/temple/amenities/counters', p.officer.a);
  for (const m of [/data-point="FW1"/, /data-point="PK1"/, /data-point-status="FW1:open"/, /data-point-held="FW1:1"/, /data-amenity-pending/, /data-new-point/, /data-route="PADA1:1:draft"/]) assert.match(board, m);
  assert.match(await page('/temple/amenities/new', p.officer.a), /data-form="amenity-point-create"/);
  assert.doesNotMatch(await page('/temple/amenities/new', p.supervisor.a), /data-form="amenity-point-create"/);
  const services = await page('/temple/amenities/services', p.officer.a);
  assert.match(services, /data-form="amenity-service-propose"/);
  assert.match(services, /data-service="VP1:pending"/);
  assert.doesNotMatch(services, /data-form="amenity-service-decide"/, 'the proposer does not decide');
  assert.match(await page('/temple/amenities/services', p.approver.a), /data-form="amenity-service-decide"/);
  assert.match(await page('/temple/amenities/routes', p.officer.a), /data-form="amenity-route-draft"/);
  assert.match(await page('/temple/amenities/routes', p.approver.a), /data-form="amenity-route-publish"/);
  // Point pages for readers: records, audit trail, history.
  const fwPage = await page('/temple/amenities/' + fw.id, p.officer.a);
  for (const m of [/data-amenity-deposits/, /data-amenity-events/, /data-history/, /data-custodian="demo-amenity-attendant"/, /data-amenity-collections/]) assert.match(fwPage, m);
  assert.ok(fwPage.includes(dep.deposit.token));
  assert.ok(!fwPage.includes('data-claim-code'), 'the check code never shows on the point page');
  assert.match(await page('/temple/amenities/' + fw.id + '/fees', p.officer.a), /data-amenity-fee-list/);
  assert.match(await page('/temple/amenities/' + fw.id + '/settings', p.officer.a), /data-form="amenity-point-update"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/settings', p.supervisor.a), /data-form="amenity-point-status"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/custody', p.supervisor.a), /data-form="amenity-takeover"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/unclaimed', p.officer.a), /No unclaimed items/);
  assert.match(await page('/temple/amenities/' + fw.id + '/lost', p.supervisor.a), /Claims awaiting a decision/);
  // The attendant: the counter's drawers.
  const counterBoard = await page('/temple/amenities', p.attendant.a);
  assert.match(counterBoard, /data-point="FW1"/);
  assert.doesNotMatch(counterBoard, /data-point="PH1"/, 'station 02 is a different assignment');
  assert.doesNotMatch(counterBoard, /data-point="PK1"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/deposit', p.attendant.a), /data-form="amenity-deposit"[\s\S]*data-amenity-payment/);
  assert.match(await page('/temple/amenities/' + fw.id + '/return', p.attendant.a), /data-form="amenity-return"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/lost', p.attendant.a), /data-form="amenity-lost-claim"/);
  assert.match(await page('/temple/amenities/' + fw.id + '/custody', p.attendant.a), /data-form="amenity-handover"/);
  // The issued slip: only for the issuing attendant and only briefly.
  const slip = await page('/temple/amenities/' + fw.id + '/issued?deposit=' + dep.deposit.id, p.attendant.a);
  assert.match(slip, new RegExp('data-claim-code>' + dep.checkCode + '<'));
  assert.doesNotMatch(await page('/temple/amenities/' + fw.id + '/issued?deposit=' + dep.deposit.id, p.officer.a), /data-claim-code/);
  // The second attendant: no custody, a blind view.
  const blind = await page('/temple/amenities/' + fw.id, p.attendant2.a);
  assert.match(blind, /data-amenity-blind/);
  assert.ok(!blind.includes(dep.deposit.token));
  assert.match(await page('/temple/amenities/' + fw.id + '/deposit', p.attendant2.a), /data-amenity-need-custody/);
  // Phones at station 02: the same person under that assignment.
  assert.match(await page('/temple/amenities/' + ph.id + '/custody', p.attendantB2), /data-form="amenity-take-custody"/);
  await page('/temple/amenities/' + ph.id, p.attendant.a, 403);
  // Bathing, tonsure, parking and vehicle services.
  assert.match(await page('/temple/amenities/' + ghat.id + '/visits', p.attendant.a), /data-form="amenity-visit-enter"/);
  const tn = await page('/temple/amenities/' + hall.id + '/tonsure', p.attendant.a);
  assert.match(tn, /data-form="amenity-tonsure-book"/);
  assert.match(tn, /data-appointment="/);
  assert.match(await page('/temple/amenities/' + hall.id + '/barbers', p.supervisor.a), /data-form="amenity-barbers"/);
  const pk = await page('/temple/amenities/' + lot.id + '/parking', p.parking.a);
  assert.match(pk, /data-form="amenity-park"/);
  assert.match(pk, /KA01AB1234/, 'the counter sees the full registration while parked');
  const pkReader = await page('/temple/amenities/' + lot.id, p.officer.a);
  assert.doesNotMatch(pkReader, /KA01AB1234/, 'readers see the masked registration');
  assert.match(await page('/temple/amenities/' + desk.id + '/vehicle', p.parking.a), /data-amenity-service-list/);
  // The barber: their work only.
  const work = await page('/temple/amenities/work', p.barber.a);
  assert.match(work, /data-form="amenity-tonsure-complete"/);
  await page('/temple/amenities/' + fw.id, p.barber.a, 403);
  // A ticket cashier without an amenity counter: a note, not an error.
  assert.match(await page('/temple/amenities', p.cashier), /data-amenity-no-counter/);
  // Another temple's point is refused.
  await page('/temple/amenities/' + fw.id, p.officer.b, 403);
  await page('/temple/amenities/' + fw.id + '/nope', p.officer.a, 404);
});

test('Ministry screens: oversight table, temple drawer, module enablement and the AM rules; no temple identifiers', async () => {
  const x = await amenitiesWorld();
  const { ok, req, p } = x;
  const fw = await x.point({ code: 'FW1', capacity: 5 });
  await ok(x.charge(fw, p.attendant.a), 200);
  const dep = await x.deposited(fw, p.attendant.a);
  const page = async (path: string, who: string, status = 200) => {
    const r = await req(path, who);
    assert.equal(r.status, status, path + ' ' + r.text.slice(0, 300));
    for (const a of actionsOf(r.text)) assert.ok(Object.hasOwn(hospitalityRoutes, a) || a.startsWith('/v1/hospitality/module/') || a === '/v1/role-view', 'unknown form action ' + a + ' on ' + path);
    return r.text;
  };
  const m = await page('/ministry/amenities', p.ministry1);
  assert.match(m, /data-ministry-amenity="syn-temple-a"/);
  assert.match(m, /data-ministry-amenity-deposits="syn-temple-a:1:0"/);
  assert.match(m, /data-amenity-rules-pending="12"/);
  assert.ok(!m.includes(dep.deposit.token));
  const t = await page('/ministry/amenities/temples/syn-temple-a', p.ministry1);
  assert.match(t, /data-ministry-point="FW1:open"/);
  assert.ok(!t.includes('demo-amenity-attendant'));
  // Module enablement by a registry operator; the rules for the registry roles.
  assert.match(await page('/ministry/amenities', p.operator), /data-form="amenity-module-propose"/);
  const rules = await page('/ministry/amenities/rules?jurisdiction=syn-dist-1', p.operator);
  assert.match(rules, /data-rule-status="AM-1:pending"/);
  assert.match(await page('/ministry/amenities/rules/AM-8?jurisdiction=syn-dist-1', p.operator), /data-form="rule-propose"/);
  await x.rule('AM-2', { maxCheckFailures: 5 });
  assert.match(await page('/ministry/amenities/rules?jurisdiction=syn-dist-1', p.operator), /data-rule-status="AM-2:synthetic"/);
  // The temple shell has the nav entry for amenity roles; the Ministry shell for oversight roles.
  assert.match(await page('/temple', p.officer.a), /href="\/temple\/amenities"/);
  assert.match(await page('/ministry', p.ministry1), /href="\/ministry\/amenities"/);
  await page('/ministry/amenities/temples/syn-temple-a', p.ministry2, 403);
});
