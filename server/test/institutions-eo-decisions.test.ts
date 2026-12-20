// Temple institutions (module 19), redesigned pages: whoever decides a waiting item finds the decision on the item's own page, the item on the module's page
// (Temple institutions today) and the item in the bell. The person who asked never decides their own request and is told who decides, by name. The Executive
// Officer's own requests are approved at once and marked.
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionsContractWorld } from './institutions-contract-world.ts';

test('institutions: the EO sees every decision on the module page, the item page and the bell; the one who asked sees who decides', async () => {
  const { h, sessions: s, records: r } = await institutionsContractWorld();
  const page = async (path: string, cookie: string) => { const x = await h.request(path, cookie); assert.equal(x.status, 200, path); return x.text; };
  const i = '/temple/institutions';
  const today = await page(i, s.finalOfficer);
  assert.match(today, /data-institutions-board/, 'Today page');
  assert.match(today, /Decisions for you/);
  for (const kind of ['hall', 'publication', 'certificate', 'animal', 'scheme', 'application', 'card']) assert.match(today, new RegExp(`data-wait="${kind}"[^>]* data-decide`), 'EO: decision row ' + kind);
  assert.doesNotMatch(today, /data-opens-drawer/, 'no drawer links on the module page');
  // The item pages carry the decision form and lead with what waits for the EO on them.
  const hall = await page(`${i}/hall/${r.hallNew.id}`, s.finalOfficer);
  assert.match(hall, /action="\/v1\/institutional\/halls\/decide"/, 'hall decision on the hall page');
  assert.match(hall, /data-pa="inst-work"/);
  assert.match(await page(`${i}/hall/${r.hallPrice.id}`, s.finalOfficer), /action="\/v1\/institutional\/halls\/decide"/, 'price decision');
  assert.match(await page(`${i}/publication/${r.pubDraft.id}`, s.finalOfficer), /action="\/v1\/institutional\/publications\/clear"/);
  assert.match(await page(`${i}/scheme/${r.schemeNew.id}`, s.finalOfficer), /action="\/v1\/institutional\/schemes\/decide"/);
  assert.match(await page(`${i}/animal/${r.animalWaiting.id}`, s.finalOfficer), /action="\/v1\/institutional\/animals\/confirm"/);
  assert.match(await page(`${i}/card/${r.cardWaiting.id}`, s.finalOfficer), /action="\/v1\/institutional\/cards\/publish"/);
  assert.match(await page(`${i}/course/${r.courseOpen.id}`, s.finalOfficer), /action="\/v1\/institutional\/certificates\/decide"/);
  // The bell lists each one for the EO.
  const labels = (await h.bell(s.finalOfficer)).map(x => x.label).join(' | ');
  for (const part of [/Hall bookings · Approve the hall Garden hall/, /Temple books and media · Clear Stotra collection/, /Scholarships · Approve the scheme Sports scholarship/, /Goshala · Confirm what was recorded/, /Public notices · Publish the public notice/, /Classes · Approve a certificate/])
    assert.match(labels, part, 'bell: ' + part);
  // The one who asked sees who decides, not a decision.
  const officer = await page(i, s.officer);
  assert.match(officer, /Waiting for someone else/);
  assert.match(officer, /Waiting for [^<]*\(EO\)/, 'the requester is told who decides, naming the EO');
  assert.doesNotMatch(officer, /data-wait="hall"[^>]* data-decide/, 'the requester never decides the hall');
  assert.match(await page(`${i}/hall/${r.hallNew.id}`, s.officer), /Waiting for someone else/);
  // Workers: their own work, no decisions.
  for (const cookie of [s.accountant, s.helpdesk, s.teacher]) { const t = await page(i, cookie); assert.match(t, /Do these first|My classes|Nothing is waiting/); assert.doesNotMatch(t, /data-decide/); }
  assert.match(await page(i, s.accountant), /Record payment/);
});

test('institutions: the Executive Officer\'s own requests are approved at once and marked; anyone else still goes to the EO', async () => {
  // A small temple where the module supervisor is also the Executive Officer: the two seats are joined (src/eo-own.ts).
  const { h, f, sessions: s, w } = await institutionsContractWorld({ env: { MYPRAYER_JOIN_SEATS: '1' } });
  const { demoModuleAdmin } = await import('../dev/demo.ts');
  const { assignmentFor } = await import('../dev/roster.ts');
  const { ok, req, key, day } = f;
  const account = (h as unknown as { accounts: Map<string, { assignments: { institution: string; jurisdiction?: string }[]; developmentTester?: boolean }> }).accounts.get(demoModuleAdmin)!;
  account.developmentTester = false;
  const own = account.assignments.find(a => a.institution === w.temple('a'))!;
  account.assignments.push({ ...assignmentFor('executive-officer', { institution: own.institution, jurisdiction: own.jurisdiction } as never, h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' } as never);
  h.resetSessions();
  w.minute();
  const eo = await h.signIn(demoModuleAdmin, 'module-supervisor@final');
  // A hall and a new price asked by the EO.
  const hall = (await ok(req('/v1/institutional/halls', eo, { requestKey: key('hal'), code: 'EO-HALL', name: 'EO hall', capacity: 300, tariff: 15000 }))).hall;
  assert.equal(hall.status, 'active', 'the EO\'s hall is approved at once');
  assert.match(hall.decision.note, /Asked by the Executive Officer/);
  const priced = (await ok(req('/v1/institutional/halls/tariff', eo, { hall: hall.id, tariff: 18000, reason: 'The price goes up' }), 200)).hall;
  assert.equal(priced.tariffMinor, 1_800_000, 'the EO\'s new price applies at once');
  // A scheme asked by the EO.
  const scheme = (await ok(req('/v1/institutional/schemes', eo, { requestKey: key('sch'), code: 'EO-SCH', name: 'EO scheme', description: 'Support for students asked by the EO', budget: 10000, maxAward: 5000, incomeCeiling: 200000, classes: 'Class 10', windowFrom: day(-1), windowTo: day(30) }))).scheme;
  assert.equal(scheme.status, 'approved');
  // A death recorded by the EO is confirmed at once.
  const cow = (await ok(req('/v1/institutional/animals', eo, { requestKey: key('ani'), tag: 'EO-1', species: 'cow', sex: 'female', source: 'donated', arrivedOn: day(-30), shed: 'SHED1' }))).animal;
  const moved = (await ok(req('/v1/institutional/animals/events', eo, { animal: cow.id, type: 'death', day: day(0), reason: 'Found in the shed' }), 200)).animal;
  assert.equal(moved.status, 'deceased');
  // The requester who is not the EO still goes to the EO: the officer cannot approve their own hall.
  const other = (await ok(req('/v1/institutional/halls', s.officer, { requestKey: key('hal'), code: 'OFF-HALL', name: 'Officer hall', capacity: 300, tariff: 15000 }))).hall;
  assert.equal(other.status, 'proposed');
  assert.equal((await req('/v1/institutional/halls/decide', s.officer, { hall: other.id, decision: 'approve', reason: 'Own request' })).status, 403);
  // The page marks the decision, and the trail names it.
  assert.match((await h.request(`/temple/institutions/hall/${hall.id}`, eo)).text, /Auto-approved: asked by the Executive Officer/);
});
