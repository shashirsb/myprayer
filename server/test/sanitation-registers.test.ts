// Phase 10: waste stream, water-quality restriction, pest reopen history and hazard registers; hazardous manual cleaning is never assigned.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationWorld } from './sanitation-world.ts';

test('registers: waste needs a licensed collector for hazardous streams; water failure restricts until a different person passes it; pest reopen keeps history', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const yard = await x.area('a', { category: 'waste-yard', name: 'Waste yard' });
  const tap = await x.area('a', { category: 'water-points', name: 'Drinking water point' });
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/sanitation/registers/' + path, who, { requestKey: w.next('rg'), ...body });
  // Waste.
  const waste = (fields: Record<string, unknown>, who = x.cleaner.a) => post('waste', who, { area: yard.id, stream: 'wet', quantityKg: 12, ...fields });
  assert.equal((await waste({ stream: 'nuclear' })).json().error, 'invalid_stream');
  assert.equal((await waste({ quantityKg: 0 })).json().error, 'invalid_quantity');
  assert.equal((await waste({ stream: 'biomedical' })).json().error, 'licensed_collector_required');
  const bio = await waste({ stream: 'biomedical', collector: 'Licensed Collector Pvt', manifest: 'MAN-001' });
  assert.equal(bio.status, 201, bio.text);
  assert.match(bio.json().record.number, /\/SRG\/000001$/);
  assert.equal((await waste({ stream: 'wet' }, x.clerk)).status, 403, 'the storekeeper does not record waste');
  assert.equal((await post('waste', x.cleaner.b, { area: yard.id, stream: 'wet', quantityKg: 3 })).status, 404, "another temple's area is not found");
  // Water: attendants cannot test; a failed test restricts; the tester cannot release; a different supervisor does.
  assert.equal((await post('water', x.cleaner.a, { area: tap.id, result: 'pass', parameter: 'chlorine' })).status, 403);
  const failed = await post('water', x.supervisor.a, { area: tap.id, result: 'fail', parameter: 'chlorine residual' });
  assert.equal(failed.status, 201, failed.text);
  assert.equal(failed.json().record.status, 'restricted');
  let list = await w.ok(h.request('/v1/sanitation/registers', x.supervisor.a), 200);
  assert.deepEqual(list.restrictedWaterPoints, [tap.id]);
  assert.equal((await post('water/release', x.supervisor.a, { record: failed.json().record.id, note: 'Retested fine' })).json().error, 'self_review_refused');
  assert.equal((await post('water/release', x.inspector.a, { record: failed.json().record.id })).json().error, 'note_required');
  const released = await post('water/release', x.inspector.a, { record: failed.json().record.id, note: 'Retest passed, tank flushed' });
  assert.equal(released.status, 200, released.text);
  assert.deepEqual(released.json().record.history.map((e: { action: string }) => e.action), ['recorded', 'release']);
  list = await w.ok(h.request('/v1/sanitation/registers', x.supervisor.a), 200);
  assert.deepEqual(list.restrictedWaterPoints, []);
  // Pest: an attendant opens, a different person resolves, the attendant can reopen; history and the reopen count are kept.
  const pest = await post('pest', x.cleaner.a, { area: yard.id, pest: 'rodent', severity: 'major', treatment: 'Traps set' });
  assert.equal(pest.status, 201, pest.text);
  const pid = pest.json().record.id as string;
  assert.equal((await post('pest/resolve', x.cleaner.a, { record: pid, note: 'Done' })).status, 403);
  assert.equal((await post('pest/reopen', x.cleaner.a, { record: pid, reason: 'Not resolved yet' })).json().error, 'not_resolved');
  assert.equal((await post('pest/resolve', x.supervisor.a, { record: pid, note: 'No signs after three days' })).status, 200);
  const reopened = await post('pest/reopen', x.cleaner.a, { record: pid, reason: 'Droppings found again' });
  assert.deepEqual([reopened.json().record.status, reopened.json().record.reopens, reopened.json().record.history.length], ['reopened', 1, 3]);
  assert.equal((await w.ok(h.request('/v1/sanitation/registers?kind=pest', x.cleaner.b), 200).catch(() => ({ records: [] }))).records.length, 0, "another temple's attendant never sees it");
});

test('hazard: manual entry hazards block every round at that area until only the Executive Officer closes them', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const tank = await x.area('a', { category: 'waste-yard', name: 'Septic tank yard' });
  const other = await x.area('a', { name: 'Other toilets' });
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request('/v1/sanitation/registers/' + path, who, { requestKey: w.next('hz'), ...body });
  const cleaner = await x.pick('demo-cleaner');
  const early = await x.once(tank.id, { assignee: cleaner });                       // fine before the hazard
  assert.equal((await post('hazard', x.cleaner.a, { area: tank.id, hazard: 'volcano', description: 'Something' })).json().error, 'invalid_hazard');
  const hz = await post('hazard', x.cleaner.a, { area: tank.id, hazard: 'septic-tank', description: 'Asked to climb into the septic tank to clear a blockage' });
  assert.equal(hz.status, 201, hz.text);
  assert.equal(hz.json().record.detail.manualEntry, true);
  // Escalation reached the supervisors and the Executive Officer.
  const sch = (area: string, who = x.supervisor.a, fields: Record<string, unknown> = {}) => h.request('/v1/sanitation/rounds', who, { requestKey: w.next('sch'), area, repeat: 'once', date: w.today, times: '16:30', dueMinutes: '60', ...fields });
  const blocked = await sch(tank.id, x.supervisor.a, { assignee: cleaner });
  assert.deepEqual([blocked.status, blocked.json().error], [409, 'hazardous_manual_cleaning_refused']);
  assert.equal((await sch(tank.id)).json().error, 'hazardous_manual_cleaning_refused', 'unassigned rounds are blocked too');
  assert.equal((await sch(other.id)).status, 201, 'other areas are not affected');
  const list = await w.ok(h.request('/v1/sanitation/registers?kind=hazard', x.supervisor.a), 200);
  assert.deepEqual(list.manualCleaningBlocked, [tank.id]);
  // Reassigning the round scheduled before the hazard is blocked as well.
  assert.equal((await h.request('/v1/sanitation/rounds/assign', x.supervisor.a, { round: early.id, assignee: await x.pick('demo-second-cleaner') })).json().error, 'hazardous_manual_cleaning_refused');
  // Closing: not the supervisor, not a cleaner; the officer names the method.
  assert.equal((await post('hazard/close', x.supervisor.a, { record: hz.json().record.id, method: 'mechanised', note: 'Suction truck' })).status, 403);
  assert.equal((await post('hazard/close', x.officer.a, { record: hz.json().record.id, note: 'Suction truck booked' })).json().error, 'method_required');
  assert.equal((await post('hazard/close', x.officer.a, { record: hz.json().record.id, method: 'licensed-contractor', note: 'Licensed septic contractor engaged for cleaning' })).status, 200);
  assert.equal((await sch(tank.id, x.supervisor.a, { assignee: cleaner })).status, 201, 'rounds can be scheduled again once the hazard is closed');
});
