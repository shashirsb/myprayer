// Phase 10: public cleanliness reports. Anonymous, no sign-in; one inspection per open area however many devotees report; private reference and access code;
// abuse limits; cross-temple isolation; the cleaner (attendant) cannot read the staff list; pages in English and Kannada carry no staff names.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitationWorld } from './sanitation-world.ts';
import { cleanlinessPage } from '../src/sanitation-report-page.ts';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
test('public report: anonymous submit, one inspection per area, joins, reference and private status', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const a1 = await x.area('a', { category: 'toilets', name: 'North toilets' });
  const kitchen = await x.area('a', { category: 'kitchen', name: 'Annadana kitchen', code: 'KIT-1' });
  const code = encodeURIComponent(w.code('a')), base = `/v1/public/temples/${code}/cleanliness`;
  // Only public areas are offered: never the kitchen.
  const list = (await w.ok(h.request(base + '/areas', ''), 200));
  assert.equal(list.open, true);
  assert.deepEqual(list.areas.map((a: { id: string }) => a.id), [a1.id]);
  assert.equal((await h.request(base + '/report', '', { requestKey: w.next('rep'), area: kitchen.id, category: 'dirty' })).json().error, 'area_not_found');
  // Validation.
  assert.equal((await h.request(base + '/report', '', { requestKey: w.next('rep'), area: a1.id })).json().error, 'category_required');
  assert.equal((await h.request(base + '/report', '', { requestKey: w.next('rep'), area: a1.id, category: 'dirty', description: 'x'.repeat(301) })).json().error, 'description_too_long');
  assert.equal((await h.request(base + '/report', '', { requestKey: w.next('rep'), area: a1.id, category: 'dirty', photo: { contentType: 'application/pdf', base64: 'AAAA' } })).json().error, 'photo_type_not_allowed');
  // A report with a photo and a note, no name or contact asked.
  const key = w.next('rep');
  const first = await w.ok(h.request(base + '/report', '', { requestKey: key, area: a1.id, category: 'smell', language: 'kn', description: 'Strong smell near the door', photo: { contentType: 'image/png', base64: png.toString('base64') } }), 201);
  assert.match(first.reference, /\/CLR\/000001$/);
  assert.match(first.accessCode, /^[A-Z2-9]{10}$/);
  assert.equal(first.joined, false);
  // A retried submission replays: same reference, the code is not shown again.
  const replay = await w.ok(h.request(base + '/report', '', { requestKey: key, area: a1.id, category: 'smell' }), 200);
  assert.deepEqual([replay.replayed, replay.reference, replay.accessCode], [true, first.reference, null]);
  // Exactly one inspection round was opened for the supervisors, with no corrective action.
  const rounds = (await h.hospitalityStore.find('sanitationRounds', { areaId: a1.id })).filter((r: { report?: unknown }) => r.report);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0]!.status, 'scheduled');
  assert.equal(rounds[0]!.report!.count, 1);
  assert.equal((await h.hospitalityStore.find('sanitationActions', { areaId: a1.id })).length, 0);
  // Status: needs the reference AND the code; shows no staff names or other reports.
  const st = await w.ok(h.request(base + '/status', '', { reference: first.reference, accessCode: first.accessCode }), 200);
  assert.deepEqual([st.status, st.area], ['inspection', 'North toilets']);
  assert.equal(JSON.stringify(st).includes('description'), false);
  assert.equal((await h.request(base + '/status', '', { reference: first.reference, accessCode: 'WRONGCODE1' })).status, 404);
  // The reporter's own source is rate limited: different category (not a duplicate) joins the open inspection and still opens no second round.
  const second = await w.ok(h.request(base + '/report', '', { requestKey: w.next('rep'), area: a1.id, category: 'dirty' }), 201);
  assert.equal(second.joined, true);
  const after = (await h.hospitalityStore.find('sanitationRounds', { areaId: a1.id })).filter((r: { report?: unknown }) => r.report);
  assert.deepEqual([after.length, after[0]!.report!.count], [1, 2]);
  // The same source repeating the same report is a duplicate, not a new count.
  assert.equal((await h.request(base + '/report', '', { requestKey: w.next('rep'), area: a1.id, category: 'dirty' })).json().error, 'duplicate_report');
  // Staff: the supervisor sees the list; the cleaning attendant does not; temple B sees nothing of A.
  const staff = await w.ok(h.request('/v1/sanitation/reports', x.supervisor.a), 200);
  assert.equal(staff.reports.length, 2);
  assert.equal(JSON.stringify(staff).includes('sourceKey'), false, 'the reporter source never leaves the service');
  assert.equal((await h.request('/v1/sanitation/reports', x.cleaner.a)).status, 403);
  assert.equal((await w.ok(h.request('/v1/sanitation/reports', x.supervisor.b), 200)).reports.length, 0);
  // An independent inspection by a supervisor closes the round; the public status then reads "closed".
  const round = (await h.hospitalityStore.find('sanitationRounds', { areaId: a1.id })).find((r: { report?: unknown }) => r.report)!;
  await w.ok(x.inspect(round, {}, x.supervisor.a), 200);
  const closed = await w.ok(h.request(base + '/status', '', { reference: first.reference, accessCode: first.accessCode }), 200);
  assert.equal(closed.status, 'closed');
});

test('public report: hourly limit per source, closed module, unknown temple, status lock-out, pages in both languages', async () => {
  const x = await sanitationWorld();
  const { h, w } = x;
  await x.checklist('a');
  const areas = [await x.area('a', { category: 'toilets', name: 'Toilets one', code: 'T-1' }), await x.area('a', { category: 'water-points', name: 'Water point one', code: 'W-1' }),
    await x.area('a', { category: 'open-grounds', name: 'Grounds one', code: 'G-1' }), await x.area('a', { category: 'queue-complex', name: 'Queue one', code: 'Q-1' }),
    await x.area('a', { category: 'prasada-counter', name: 'Prasada one', code: 'P-1' }), await x.area('a', { category: 'sanctum-surrounds', name: 'Sanctum one', code: 'S-1' })];
  const base = `/v1/public/temples/${encodeURIComponent(w.code('a'))}/cleanliness`;
  for (let i = 0; i < 5; i++) await w.ok(h.request(base + '/report', '', { requestKey: w.next('rep'), area: areas[i].id, category: 'dirty' }), 201);
  const limited = await h.request(base + '/report', '', { requestKey: w.next('rep'), area: areas[5].id, category: 'dirty' });
  assert.deepEqual([limited.status, limited.json().error], [429, 'too_many_reports']);
  x.minutes(61);
  await w.ok(h.request(base + '/report', '', { requestKey: w.next('rep'), area: areas[5].id, category: 'dirty' }), 201);
  // Status lock-out after repeated wrong guesses from one source.
  for (let i = 0; i < 10; i++) assert.equal((await h.request(base + '/status', '', { reference: 'X/CLR/000001', accessCode: 'ABCDEFGHJK' })).status, 404);
  assert.equal((await h.request(base + '/status', '', { reference: 'X/CLR/000001', accessCode: 'ABCDEFGHJK' })).json().error, 'status_check_locked');
  assert.equal((await h.request('/v1/public/temples/NO-SUCH-TEMPLE/cleanliness/areas', '')).status, 404);
  // Pages: English and Kannada, closed state, no staff names.
  const en = cleanlinessPage({ temple: { code: 'T-1', name: 'Synthetic Temple' }, open: true, areas: [{ id: 'a', name: 'North toilets', category: 'toilets' }] }, 'en');
  const kn = cleanlinessPage({ temple: { code: 'T-1', name: 'Synthetic Temple' }, open: true, areas: [{ id: 'a', name: 'North toilets', category: 'toilets' }] }, 'kn');
  assert.match(en, /Report an unclean area/); assert.match(kn, /ಅಶುಚಿ ಸ್ಥಳದ ಬಗ್ಗೆ ತಿಳಿಸಿ/); assert.match(kn, /lang="kn"/);
  assert.match(cleanlinessPage({ temple: { code: 'T-1', name: 'S' }, open: false, areas: [] }, 'en'), /data-closed/);
  // Temple B has sanitation active in this world; a report naming A's area at B is refused (the area belongs to another temple).
  const bBase = `/v1/public/temples/${encodeURIComponent(w.code('b'))}/cleanliness`;
  assert.equal((await h.request(bBase + '/report', '', { requestKey: w.next('rep'), area: areas[0].id, category: 'dirty' })).json().error, 'area_not_found');
});
