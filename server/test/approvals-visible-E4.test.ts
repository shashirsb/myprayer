// Amenity price proposals and vehicle services reach the EO's bell (they only showed on the amenities pages).
import assert from 'node:assert/strict';
import test from 'node:test';
import { amenitiesWorld } from './amenities-world.ts';
import { withEo } from './eo-world.ts';

test('Amenities: a vehicle service proposed by the officer waits for the EO in the amenities page and the bell, and the EO approves it', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, w } = x;
  const e = await withEo(w);
  const desk = await x.point({ kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const sv = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 2, amount: '101', reason: 'Requested by devotees' }))).service;
  assert.match((await w.h.request('/temple/amenities/services', e.eo)).text, /data-form="amenity-service-decide"/, 'the services page has the decision form');
  assert.equal((await e.bell()).filter(i => i.label.startsWith('Vehicle service')).length, 1, 'the bell lists the vehicle service');
  assert.equal((await e.work()).approvals.filter(i => i.label.startsWith('Vehicle service')).length, 1);
  await ok(req('/v1/amenities/services/decide', e.eo, { service: sv.id, decision: 'approve', note: 'Fee and duration are reasonable' }), 200);
  assert.equal((await e.bell()).filter(i => i.label.startsWith('Vehicle service')).length, 0);
});
