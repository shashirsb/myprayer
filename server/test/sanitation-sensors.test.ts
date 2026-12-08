// Module 12 follow-up: synthetic sensor inputs (SN-16): registration, validation, replay handling, breach routing into inspection or corrective action,
// human closure only, cross-temple isolation. Devices post with their own key; no real device or network is involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { opsWorld } from './sanitation-ops-world.ts';
import type { OpsWorld } from './sanitation-ops-world.ts';

const register = async (x: OpsWorld, t: 'a' | 'b', areaId: string, fields: Record<string, unknown> = {}) => {
  const r = await x.ok(x.h.request('/v1/sanitation/sensors', x.officer[t], { requestKey: x.w.next('sen'), code: 'BIN-' + x.w.next('c').slice(-4).toUpperCase(), name: 'Bin fill sensor (synthetic)', kind: 'bin-fill', area: areaId,
    op: 'gt', threshold: 80, severity: 'major', action: 'inspection', ...fields }), 201);
  return { sensor: r.sensor, key: r.deviceKey as string };
};
const at = (x: OpsWorld, minutesAgo = 0) => new Date(x.h.clock().getTime() - minutesAgo * 60_000).toISOString();

test('sensors: registration is for the executive officer; the device key is shown once and only its hash is stored', async () => {
  const x = await opsWorld();
  const { h, w } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const { sensor, key } = await register(x, 'a', a1.id);
  assert.match(key, new RegExp('^' + sensor.id + '\\.'));
  assert.equal('keyHash' in sensor, false, 'the stored hash never leaves the service');
  const body = { requestKey: 'sen-fixed-key-0001', code: 'ODOUR-1', name: 'Odour sensor', kind: 'odour', area: a1.id, op: 'gt', threshold: 300, severity: 'critical', action: 'inspection' };
  const first = await x.ok(h.request('/v1/sanitation/sensors', x.officer.a, body), 201);
  const replay = await x.ok(h.request('/v1/sanitation/sensors', x.officer.a, body), 200);
  assert.deepEqual([replay.replayed, replay.deviceKey, first.deviceKey !== null], [true, null, true]);
  assert.equal((await h.request('/v1/sanitation/sensors', x.officer.a, { ...body, threshold: 301 })).json().error, 'request_key_reused');
  assert.equal((await h.request('/v1/sanitation/sensors', x.supervisor.a, { ...body, requestKey: w.next('sen'), code: 'ODOUR-2' })).status, 403, 'supervisors read sensors but do not register them');
  assert.equal((await h.request('/v1/sanitation/sensors', x.officer.a, { ...body, requestKey: w.next('sen'), code: 'ODOUR-3', threshold: 5000 })).json().error, 'invalid_threshold');
  assert.equal((await h.request('/v1/sanitation/sensors', x.officer.a, { ...body, requestKey: w.next('sen'), code: 'ODOUR-4', kind: 'radiation' })).json().error, 'invalid_kind');
  assert.equal((await h.request('/v1/sanitation/sensors', x.officer.a, { ...body, requestKey: w.next('sen'), code: 'ODOUR-5', action: 'corrective-action' })).json().error, 'owner_required');
  // Cross-temple: an area of temple B cannot be given a sensor by A's officer; B's readers see nothing of A.
  const b1 = await x.area('b');
  assert.equal((await h.request('/v1/sanitation/sensors', x.officer.a, { ...body, requestKey: w.next('sen'), code: 'ODOUR-6', area: b1.id })).status, 409);
  assert.equal((await x.ok(h.request('/v1/sanitation/sensors', x.supervisor.b), 200)).sensors.length, 0);
  assert.equal((await h.request('/v1/sanitation/sensor?id=' + sensor.id, x.supervisor.b)).status, 403);
});

test('sensors: validation, replay, conflicts, stale and late readings; a breach streak opens one inspection that only a person closes', async () => {
  const x = await opsWorld();
  const { h, ok } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const { sensor, key } = await register(x, 'a', a1.id);
  // Authentication: no key, a wrong secret and another sensor's key.
  assert.equal((await x.reading('', { seq: 1, value: 10, measuredAt: at(x) })).status, 401);
  assert.equal((await x.reading(sensor.id + '.' + 'x'.repeat(32), { seq: 1, value: 10, measuredAt: at(x) })).status, 401);
  // Invalid, future and stale readings are refused and evidenced; nothing is stored.
  assert.equal((await x.reading(key, { seq: 1, value: -5, measuredAt: at(x) })).json().error, 'invalid_reading');
  assert.equal((await x.reading(key, { seq: 1, value: 500, measuredAt: at(x) })).json().error, 'invalid_reading');
  assert.equal((await x.reading(key, { seq: 0, value: 10, measuredAt: at(x) })).json().error, 'invalid_sequence');
  assert.equal((await x.reading(key, { seq: 1, value: 10, measuredAt: 'yesterday' })).json().error, 'invalid_time');
  assert.equal((await x.reading(key, { seq: 1, value: 10, measuredAt: at(x, -10) })).json().error, 'reading_in_future');
  assert.equal((await x.reading(key, { seq: 1, value: 10, measuredAt: at(x, 40) })).json().error, 'stale_reading');
  assert.equal((await ok(h.request('/v1/sanitation/sensor?id=' + sensor.id, x.supervisor.a), 200)).readings.length, 0);
  // A normal reading, its replay, and a conflicting reuse of the sequence.
  const m1 = at(x);
  const first = await x.reading(key, { seq: 1, value: 40, measuredAt: m1 });
  assert.equal(first.status, 201);
  assert.equal((await x.reading(key, { seq: 1, value: 40, measuredAt: m1 })).json().replayed, true);
  assert.equal((await x.reading(key, { seq: 1, value: 41, measuredAt: m1 })).json().error, 'reading_conflict');
  // One breach is not enough (SN-16: two consecutive); a normal reading in between resets the streak.
  assert.equal((await x.reading(key, { seq: 2, value: 90, measuredAt: at(x) })).json().routed, null);
  assert.equal((await x.reading(key, { seq: 3, value: 50, measuredAt: at(x) })).json().routed, null);
  assert.equal((await x.reading(key, { seq: 4, value: 91, measuredAt: at(x) })).json().routed, null);
  // The second consecutive breach opens one inspection; later breaches while it is open open nothing more.
  const opened = (await x.reading(key, { seq: 5, value: 92, measuredAt: at(x) })).json();
  assert.equal(opened.routed.action, 'inspection');
  assert.equal((await x.reading(key, { seq: 6, value: 95, measuredAt: at(x) })).json().routed, null);
  assert.equal((await x.reading(key, { seq: 7, value: 96, measuredAt: at(x) })).json().routed, null);
  // A late arrival (lower sequence, never seen) is kept for the record and changes nothing: replace seq 8 first, then send seq 6\'s neighbour 5.5 as an unseen lower sequence.
  assert.equal((await x.reading(key, { seq: 20, value: 30, measuredAt: at(x) })).status, 201);
  const late = (await x.reading(key, { seq: 10, value: 99, measuredAt: at(x) })).json();
  assert.equal(late.reading.outOfOrder, true); assert.equal(late.routed, null);
  const detail = await ok(h.request('/v1/sanitation/sensor?id=' + sensor.id, x.supervisor.a), 200);
  assert.equal(detail.sensor.lastSeq, 20); assert.equal(detail.sensor.streak, 0);
  assert.equal(detail.rounds.length, 1);
  // The round: traceable to the sensor and reading; the sensor's own normal readings never close it; a person must inspect.
  const round = (await ok(h.request('/v1/sanitation/round?id=' + detail.rounds[0].id, x.supervisor.a), 200)).round;
  assert.deepEqual([round.status, round.trigger.sensorCode, round.trigger.value, round.createdBy], ['scheduled', sensor.code, 92, 'system:sensor']);
  assert.equal((await x.reading(key, { seq: 21, value: 10, measuredAt: at(x) })).status, 201);
  assert.equal((await ok(h.request('/v1/sanitation/round?id=' + round.id, x.supervisor.a), 200)).round.status, 'scheduled');
  assert.equal((await h.request('/v1/sanitation/rounds/inspect', x.cleaner.a, x.inspectBody(round))).status, 403);
  const closed = (await ok(x.inspect(round), 200)).round;
  assert.deepEqual([closed.status, closed.closed.via, closed.closed.by], ['closed', 'inspection', 'demo-sanitation-inspector']);
  // Cooldown: a new streak right after is suppressed; after the cooldown it opens a new round.
  await x.reading(key, { seq: 22, value: 90, measuredAt: at(x) });
  assert.equal((await x.reading(key, { seq: 23, value: 90, measuredAt: at(x) })).json().routed, null, 'within the cooldown');
  x.minutes(31);
  assert.equal((await x.reading(key, { seq: 24, value: 90, measuredAt: at(x) })).json().routed.action, 'inspection', 'the streak that built up during the cooldown opens the next round once it ends');
  assert.equal((await x.reading(key, { seq: 25, value: 91, measuredAt: at(x) })).json().routed, null);
  // Evidence: accepted and refused readings are on the audit chain against the sensor\'s temple, without the key.
  const e = (await x.events()).filter(y => y.action === 'sanitation.sensor.reading');
  assert.ok(e.some(y => y.outcome === 'denied' && y.reason === 'stale_reading') && e.some(y => y.outcome === 'denied' && y.reason === 'reading_conflict') && e.some(y => y.outcome === 'allowed'));
  assert.ok(!JSON.stringify(e).includes(key.split('.')[1]), 'the device secret is never written to the audit chain');
  assert.ok(e.every(y => y.institution === x.t('a')));
});

test('sensors: a corrective-action sensor opens a failed round with an owner; closure needs the owner\'s work and an independent reinspection; disabling and isolation hold', async () => {
  const x = await opsWorld();
  const { h, ok, w } = x;
  await x.checklist('a');
  const a1 = await x.area('a');
  const owner = await x.pick('demo-maintenance-supervisor', x.supervisor.a, 'owners');
  const { sensor, key } = await register(x, 'a', a1.id, { action: 'corrective-action', owner, severity: 'major', kind: 'odour', threshold: 300 });
  await x.reading(key, { seq: 1, value: 400, measuredAt: at(x) });
  const opened = (await x.reading(key, { seq: 2, value: 410, measuredAt: at(x) })).json();
  assert.equal(opened.routed.action, 'corrective-action');
  const round = (await ok(h.request('/v1/sanitation/round?id=' + opened.routed.roundId, x.supervisor.a), 200)).round;
  assert.equal(round.status, 'action_required');
  const actions = (await ok(h.request('/v1/sanitation/round?id=' + round.id, x.supervisor.a), 200)).actions;
  assert.equal(actions.length, 1); assert.equal(actions[0].owner.personId, 'demo-maintenance-supervisor');
  // The owner completes the action; a sensor reading cannot do it; the reinspection is by a person who did not own or complete work.
  await ok(x.photo({ purpose: 'corrective', round: round.id, action: actions[0].id }, x.maintenance, 7), 201);
  await ok(h.request('/v1/sanitation/actions/complete', x.maintenance, { action: actions[0].id, note: 'Bin emptied and cleaned (synthetic)' }), 200);
  assert.equal((await x.reinspect(round, { i1: 'pass' }, x.maintenance)).status, 403);
  const done = (await ok(x.reinspect(round, { i1: 'pass' }, x.supervisor.a), 200)).round;
  assert.deepEqual([done.status, done.closed.via], ['closed', 'reinspection']);
  // Disabled sensors refuse readings (evidenced); the owner is a person with a current assignment, not any id.
  await ok(h.request('/v1/sanitation/sensors/update', x.officer.a, { sensor: sensor.id, version: (await ok(h.request('/v1/sanitation/sensor?id=' + sensor.id, x.supervisor.a), 200)).sensor.version, status: 'disabled', reason: 'Device removed for repair (synthetic)' }), 200);
  assert.equal((await x.reading(key, { seq: 30, value: 10, measuredAt: at(x) })).json().error, 'sensor_disabled');
  // Isolation: temple B\'s sensor key cannot write to temple A\'s sensor, and A\'s key does not work after B registers its own.
  const b1 = await x.area('b');
  await x.checklist('b');
  const other = await register(x, 'b', b1.id);
  assert.equal((await x.reading(sensor.id + '.' + other.key.split('.')[1], { seq: 31, value: 10, measuredAt: at(x) })).status, 401);
  assert.equal((await x.reading(other.key, { seq: 1, value: 10, measuredAt: at(x) })).status, 201);
  assert.equal((await ok(h.request('/v1/sanitation/sensors', x.supervisor.a), 200)).sensors.some((s: { id: string }) => s.id === other.sensor.id), false);
  assert.equal((await h.request('/v1/sanitation/sensor?id=' + other.sensor.id, x.supervisor.a)).status, 403);
  void w;
});
