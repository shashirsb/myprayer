// Pre-GCP batch 8 (M12-01): the sanitation location report and the repeat-failure metric on the module 12 records.
// Clock: Sunday 2027-01-10 10:00 IST. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SanitationRound } from '../src/hospitality-store.ts';
import { locationKey, repeatFailures } from '../src/sanitation-insights.ts';
import { sanitationInsightFamily } from '../src/sanitation-insights-policy.ts';
import { sanitationWorld } from './sanitation-world.ts';

// Two failing inspections of item i3 at area North-1 (two rounds), one clean round at "north  gate" (same location, other spelling), one at the south gate.
async function seeded() {
  const x = await sanitationWorld();
  const { w, h } = x;
  await x.checklist('a');
  const north1 = await x.area('a', { code: 'N-1', name: 'North toilets (synthetic)', location: 'North gate' });
  const north2 = await x.area('a', { code: 'N-2', name: 'North washbasins (synthetic)', location: 'north  Gate' });
  const south = await x.area('a', { code: 'S-1', name: 'South toilets (synthetic)', location: 'South gate' });
  const cleaner = await x.pick('demo-cleaner');
  const r1 = await x.once(north1.id, { assignee: cleaner, times: '10:30' });
  const r2 = await x.once(north1.id, { assignee: cleaner, times: '11:00' });
  const r3 = await x.once(north2.id, { assignee: cleaner, times: '10:30' });
  const r4 = await x.once(south.id, { assignee: cleaner, times: '10:30' });
  x.minutes(65);
  const owner = (await x.choices()).owners.find(o => o.personId === 'demo-cleaner')!;
  const fail = { i3: { severity: 'minor', owner: owner.personId + '|' + owner.assignmentId, itemNote: 'Taps leaking again (synthetic)' } };
  for (const r of [r1, r2]) { const rec = await x.record(r); await w.ok(x.inspect(rec, fail), 200); }
  for (const r of [r3, r4]) { const rec = await x.record(r); await w.ok(x.inspect(rec), 200); }
  return { ...x, north1, north2, south, rounds: [r1, r2, r3, r4], store: h.hospitalityStore };
}

test('M12-01 location report: areas grouped by location (spelling ignored), per-area figures, repeat failure counted once per round, CSV attachment; evidence; temple B and cleaners refused', async () => {
  const x = await seeded();
  const { w, h } = x;
  const r = await w.ok(h.request('/v1/cleanliness-insights/locations', x.supervisor.a), 200);
  assert.deepEqual(r.locations.map((l: { label: string; areas: unknown[] }) => [l.label, l.areas.length]), [['North gate', 2], ['South gate', 1]]);
  const north = r.locations[0];
  assert.deepEqual([north.rounds, north.inspected, north.firstTimePass, north.failedMinor, north.repeats, north.passRate], [3, 3, 1, 2, 1, 33.3]);
  assert.deepEqual([r.totals.rounds, r.totals.locations, r.totals.passRate], [4, 2, 50]);
  assert.equal(r.repeats.length, 1);
  assert.deepEqual([r.repeats[0].areaCode, r.repeats[0].ref, r.repeats[0].failures, r.repeats[0].critical], ['N-1', 'i3', 2, false]);
  assert.equal(r.repeatRate, 100, 'the only failing item is a repeat');
  assert.equal(r.rules['SX-1'].state, 'demo-default');
  assert.match(r.csv, /^level,location,area,rounds/);
  assert.match(r.csv, /\nrepeat,North gate,N-1,2,/);
  // The CSV download is an attachment.
  const csv = await h.raw('/temple/sanitation-locations/report.csv', x.supervisor.a);
  assert.equal(csv.status, 200);
  assert.match(String(csv.headers['content-disposition']), /^attachment; filename="sanitation-locations-2026-12-12-2027-01-10.csv"$/);
  assert.equal(csv.text, r.csv);
  // The page shows both.
  const page = await h.raw('/temple/sanitation-locations', x.supervisor.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-location="North gate:3:3:1:1"/);
  assert.match(page.text, /data-repeat="N-1:i3:2"/);
  // Window checks, isolation and roles.
  assert.equal((await h.request('/v1/cleanliness-insights/locations?from=2026-01-01&to=2027-01-10', x.supervisor.a)).json().error, 'window_too_long');
  const b = await w.ok(h.request('/v1/cleanliness-insights/locations', x.supervisor.b), 200);
  assert.deepEqual([b.locations.length, b.repeats.length], [0, 0], 'temple B sees none of temple A\'s areas');
  assert.equal((await h.request('/v1/cleanliness-insights/locations', x.clerk)).status, 403);
  assert.ok((await h.events()).some(e => e.action === 'sanitation.report.locations' && e.outcome === 'allowed'));
});

test('M12-01 repeat failures: threshold, rolling window and inspection kinds come from SX-1; cancelled rounds never count', () => {
  const area = { id: 'area-1', code: 'N-1', location: 'North gate' };
  const round = (n: number, day: string, kind: string, status = 'closed'): SanitationRound => ({ id: 'r' + n, number: 'R' + n, areaId: 'area-1', areaCode: 'N-1', checklistCode: 'TOILET', day,
    startsAt: day + 'T05:00:00.000Z', status, items: [{ ref: 'i3', text: 'Taps working' }], reopenings: [],
    inspections: [{ kind, at: day + 'T06:00:00.000Z', outcome: 'fail', results: [{ ref: 'i3', result: 'fail', severity: n === 3 ? 'critical' : 'minor' }, { ref: 'i3', result: 'fail', severity: 'minor' }] }] } as unknown as SanitationRound);
  const s = { repeatThreshold: 2, repeatScopes: ['inspection', 'reinspection'] };
  const one = repeatFailures([round(1, '2027-01-01', 'inspection')], [area], s);
  assert.deepEqual([one.repeats.length, one.failingPairs, one.rate], [0, 1, 0], 'two failed results in one round count once');
  const two = repeatFailures([round(1, '2027-01-01', 'inspection'), round(2, '2027-01-05', 'reinspection')], [area], s);
  assert.deepEqual([two.repeats[0].failures, two.repeats[0].lastRoundId, two.repeats[0].critical], [2, 'r2', false]);
  assert.equal(repeatFailures([round(1, '2027-01-01', 'inspection'), round(2, '2027-01-05', 'reinspection')], [area], { ...s, repeatScopes: ['inspection'] }).repeats.length, 0, 'reinspections out of scope');
  assert.equal(repeatFailures([round(1, '2027-01-01', 'inspection'), round(2, '2027-01-05', 'inspection', 'cancelled')], [area], s).repeats.length, 0);
  const three = repeatFailures([round(1, '2027-01-01', 'inspection'), round(2, '2027-01-02', 'inspection'), round(3, '2027-01-03', 'inspection')], [area], { ...s, repeatThreshold: 3 });
  assert.deepEqual([three.repeats[0].failures, three.repeats[0].critical], [3, true]);
  assert.equal(locationKey('  North   GATE '), 'north gate');
  // SX rules validate; synthetic approvals never become production policy.
  assert.ok('error' in sanitationInsightFamily.validate('SX-1', { repeatThreshold: 1 }));
  assert.ok('error' in sanitationInsightFamily.validate('SX-1', { repeatScopes: ['audit'] }));
  const prod = sanitationInsightFamily.settings([{ rule: 'SX-1', version: 1, status: 'approved', synthetic: true, parameters: { repeatThreshold: 5 } }], true);
  assert.deepEqual([prod.settings.repeatThreshold, prod.productionReady], [2, false]);
});

test('M12-01 Ministry: counts per temple in scope, labels hidden when SX-2 says so, no item text; other district refused; repeat notices sent once to supervisors and officers', async () => {
  const x = await seeded();
  const { w, h } = x;
  const A = x.t('a');
  const m = await w.ok(h.request('/v1/ministry/cleanliness-insights', x.ministry1), 200);
  const rowA = m.rows.find((r: { temple: { id: string } }) => r.temple.id === A);
  assert.deepEqual([rowA.locations, rowA.rounds, rowA.repeats, rowA.criticalRepeats, rowA.passRate], [2, 4, 1, 0, 50]);
  assert.equal(rowA.worstLocation.label, 'North gate');
  const detail = await w.ok(h.request('/v1/ministry/cleanliness-insights/temple?temple=' + A, x.ministry1), 200);
  assert.deepEqual(detail.repeats.map((r: { location: string; areaCode: string; ref: string }) => [r.location, r.areaCode, r.ref]), [['North gate', 'N-1', 'i3']]);
  assert.equal(JSON.stringify(detail).includes('Taps leaking'), false, 'no notes or item text');
  assert.equal(JSON.stringify(detail).includes('demo-cleaner'), false, 'no names');
  assert.equal((await h.request('/v1/ministry/cleanliness-insights/temple?temple=' + A, x.ministry2)).status, 403);
  assert.equal((await h.request('/v1/ministry/cleanliness-insights', x.supervisor.a)).status, 403);
  const page = await h.raw('/ministry/sanitation-locations/' + A, x.ministry1);
  assert.equal(page.status, 200);
  assert.match(page.text, /data-ministry-location/);
  // SX-2 (synthetic fixture through the rule path): labels hidden.
  const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'SX-2', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for SX-2 (local verification only).',
    parameters: { ministryShowsLocations: false }, reason: 'Synthetic fixture' }))).version;
  await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await w.ok(h.request('/v1/hospitality/rules/decide', x.ruleDecider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/SX-2', orderDate: w.today,
    authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200);
  const hidden = await w.ok(h.request('/v1/ministry/cleanliness-insights/temple?temple=' + A, x.ministry1), 200);
  assert.deepEqual(hidden.locations.map((l: { label: string }) => l.label), ['Location 1', 'Location 2']);
  assert.equal(hidden.repeats[0].location, 'Location 1');
  assert.equal(JSON.stringify(hidden).includes('North gate'), false);
  assert.equal(hidden.rules['SX-2'].state, 'approved-synthetic-fixture');
  // Repeat notices: once per recipient, a second sweep adds none.
  const insights = (h as unknown as { hospitality: { sanitationInsights: { sweep(): Promise<{ notified: number }> } } }).hospitality.sanitationInsights;
  const first = await insights.sweep();
  assert.ok(first.notified >= 2, 'supervisors and the executive officer of temple A');
  assert.equal((await insights.sweep()).notified, 0);
  const notes = await x.store.find('ritualNotifications', { institution: A, kind: 'repeat_failure' }, 100);
  assert.equal(notes.length, first.notified);
  assert.ok(notes.some(n => n.recipient === 'demo-sanitation-supervisor'));
  assert.equal(notes.some(n => n.recipient === 'demo-cleaner'), false, 'cleaners are not told');
  assert.ok((await h.events()).some(e => e.action === 'sanitation.repeat.notify'));
});
