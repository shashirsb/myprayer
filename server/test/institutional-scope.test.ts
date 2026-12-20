// Institutional extensions (module 19): IN-1 … IN-14 as configurable policy and the production gate; per-temple enablement; Ministry read-only oversight;
// public publishing scope; retention and the sweep. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { capabilities, institutionalDefaults, institutionalRuleIds, institutionalSettings, validateInstitutionalParameters } from '../src/institutional-policy.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { institutionalWorld } from './institutional-world.ts';

const DAY = 86_400_000;
const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);

test('IN rules: fourteen rules with proposed values, locked clinical boundary, validated parameters, only departmental decisions make production ready', () => {
  assert.deepEqual(institutionalRuleIds, Array.from({ length: 16 }, (_, i) => 'IN-' + (i + 1)));
  const none = institutionalSettings([], false);
  assert.equal(none.productionReady, false); assert.deepEqual(none.missing, institutionalRuleIds); assert.equal(none.policy.source, 'demo-default');
  assert.equal(institutionalDefaults.clinicalDataBlocked, true);
  for (const locked of ['vetReferenceOnly', 'clinicalDataBlocked', 'healthSystemLinkOnly']) {
    const rule = locked === 'vetReferenceOnly' ? 'IN-5' : locked === 'clinicalDataBlocked' ? 'IN-11' : 'IN-11';
    assert.equal('error' in validateInstitutionalParameters(rule, { [locked]: false }), true, locked + ' cannot be switched off');
  }
  assert.equal('error' in validateInstitutionalParameters('IN-1', { hallLeadDays: 400 }), true, 'out of range');
  assert.equal('error' in validateInstitutionalParameters('IN-9', { payeeModes: [] }), true, 'at least one payee');
  const version = (rule: string, synthetic: boolean, orderReference = 'G.O. SYN 1', parameters: Record<string, unknown> = {}) =>
    ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference } }) as never;
  const fixtures = institutionalSettings(institutionalRuleIds.map(r => version(r, true, 'SYNTHETIC-FIXTURE/' + r, r === 'IN-1' ? { hallLeadDays: 5 } : {})), false);
  assert.equal(fixtures.settings.hallLeadDays, 5); assert.equal(fixtures.sources['IN-1'].state, 'approved-synthetic-fixture'); assert.equal(fixtures.productionReady, false);
  assert.equal(institutionalSettings(institutionalRuleIds.map(r => version(r, false, 'SYNTHETIC-ORDER')), true).productionReady, false);
  const departmental = institutionalSettings(institutionalRuleIds.map(r => version(r, false)), true);
  assert.equal(departmental.productionReady, true); assert.equal(departmental.policy.source, 'approved');
});

test('a rule goes through propose, review and a recorded departmental decision, and changes the behaviour', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, hall, book, day } = f;
  const g = await hall();
  assert.equal((await book(g, { day: day(2), guests: 50 })).status, 201, 'default lead time is 2 days');
  await f.rule('IN-1', { hallLeadDays: 10 });
  const late = await book(g, { day: day(5), guests: 50, start: '15:00', end: '17:00' });
  assert.equal(late.status, 400); assert.equal(late.json().error, 'too_late_to_book');
  const view = await ok(req('/v1/institutional', p.officer.a), 200);
  assert.equal(view.sources['IN-1'].state, 'approved-synthetic-fixture');
  // The same person cannot propose and review, or review and decide.
  const v = (await ok(req('/v1/hospitality/rules/propose', p.operator, { rule: 'IN-2', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text', parameters: { latestEndHour: 21 }, reason: 'Synthetic' }))).version;
  assert.equal((await req('/v1/hospitality/rules/review', p.operator, { version: v.id, recommendation: 'approve', note: 'Self review' })).status, 403);
});

test('production gate: no capability can be activated or used until every IN rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    officer: { personId: 'syn-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  for (const module of capabilities) {
    const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module, state: 'active', reason: 'Synthetic production check' });
    await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('institutional_rules_pending'));
  }
  await assert.rejects(h.mantapa.proposeHall('officer', { requestKey: 'prod-gate-key-0001', code: 'PROD', name: 'Production hall', capacity: 100, tariff: 100 }), has('institutional_rules_pending'));
  assert.ok((await evidence.all()).filter(e => e.reason === 'institutional_rules_pending').length >= 2, 'refusals evidenced');
  assert.equal(await h.institutional.publicView(A.institution), null, 'unknown code is not found');
});

test('enabled and disabled tenants: a capability is per temple and per capability; the public page shows only what is active', async () => {
  const f = await institutionalWorld({ activate: { mantapa: ['a'], goshala: ['a'], education: [], publications: [], scholarships: [], affiliates: [] } });
  const { ok, req, p, w } = f;
  const overview = await ok(req('/v1/institutional', p.officer.a), 200);
  const states = Object.fromEntries(overview.capabilities.map((c: { id: string; state: string }) => [c.id, c.state]));
  assert.equal(states.mantapa, 'active'); assert.equal(states.goshala, 'active'); assert.equal(states.education, 'not_requested');
  // A disabled capability at an enabled temple records nothing.
  const course = await req('/v1/institutional/courses', p.officer.a, { requestKey: f.key('crs'), code: 'OFF1', title: 'Disabled course', teacherName: 'Synthetic Teacher', language: 'sa', level: 'beginner', startDay: f.day(1), endDay: f.day(30), capacity: 5, weekday: 0, start: '07:00', end: '08:00' });
  assert.equal(course.status, 201, 'setup can be prepared');
  const opened = await req('/v1/institutional/courses/status', p.officer.a, { course: course.json().course.id, status: 'open' });
  assert.equal(opened.status, 409, opened.text); assert.match(opened.json().error, /module_not_active/);
  // The other temple has nothing active: every write is refused, its public page is closed and shows nothing.
  const hallB = await req('/v1/institutional/halls', p.officer.b, { requestKey: f.key('hal'), code: 'BOFF', name: 'Hall B', capacity: 100, tariff: 100 });
  assert.equal(hallB.status, 201);
  assert.equal((await req('/v1/institutional/animals', p.supervisor.b, { requestKey: f.key('ani'), tag: 'B-1', species: 'cow', sex: 'female', source: 'donated', arrivedOn: f.day(-3), shed: 'S1' })).status, 409);
  const closed = await ok(req('/v1/public/temples/' + w.code('b') + '/institutions', ''), 200);
  assert.equal(closed.open, false); assert.deepEqual(closed.sections, {});
  assert.equal((await req('/v1/public/temples/NO-SUCH/institutions', '')).status, 404);
  // Ministry enablement is a two-person decision and opens the Ministry institutions page.
  const change = await ok(req('/v1/hospitality/module/propose', p.operator, { temple: 'syn-temple-b', module: 'education', state: 'active', reason: 'Synthetic enablement' }));
  assert.equal(change.drawerUrl, '/ministry/institutions');
  assert.equal((await req('/v1/hospitality/module/decide', p.operator, { change: change.change.id, decision: 'approve', reason: 'Self' })).status, 403);
  await ok(req('/v1/hospitality/module/decide', p.regApprover, { change: change.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const after = await ok(req('/v1/institutional', p.officer.b), 200);
  assert.equal(after.capabilities.find((c: { id: string }) => c.id === 'education').state, 'active');
});

test('Ministry sees capability state and aggregates for temples in scope only, never names or text', async () => {
  const f = await institutionalWorld({ activate: { mantapa: ['a', 'b'], goshala: ['a', 'b'], scholarships: ['a', 'b'] } });
  const { ok, req, p } = f;
  const g = await f.hall();
  await f.booked(g, { day: f.day(40), organiserName: 'Synthetic Secret Organiser' });
  const view = await ok(req('/v1/ministry/institutions', p.ministry1), 200);
  const text = JSON.stringify(view);
  assert.ok(view.rows.length >= 1);
  for (const secret of ['Synthetic Secret Organiser', '9000012345', 'Synthetic Kalyana Mantapa']) assert.ok(!text.includes(secret), 'no ' + secret);
  const detail = await ok(req('/v1/ministry/institutions/temple?id=syn-temple-a', p.ministry1), 200);
  assert.ok(!JSON.stringify(detail).includes('Synthetic Secret Organiser'));
  assert.equal(detail.mantapa.halls, 1);
  // A reviewer for another district cannot read this district's temple; the state reader can read every temple.
  assert.equal((await req('/v1/ministry/institutions/temple?id=syn-temple-a', p.ministry2)).status, 403);
  assert.equal((await req('/v1/ministry/institutions/temple?id=syn-temple-a', p.state)).status, 200);
  // Temple staff cannot use the Ministry endpoints and the Ministry cannot write a temple's records.
  assert.equal((await req('/v1/ministry/institutions', p.officer.a)).status, 403);
  assert.equal((await req('/v1/institutional/halls', p.ministry1, { requestKey: f.key('hal'), code: 'MIN', name: 'Ministry hall', capacity: 100, tariff: 100 })).status, 403);
});

test('the sweep withdraws cards whose permission lapsed or event passed, and erases personal data after retention', async () => {
  const f = await institutionalWorld({ activate: { mantapa: ['a'], publications: ['a'], education: ['a'], goshala: ['a'] } });
  const { ok, req, p, w } = f;
  const texts = { title_kn: 'ಶೀರ್ಷಿಕೆ', summary_kn: 'ಸಾರ್ವಜನಿಕ ವಿವರಣೆಯ ಸಂಕ್ಷಿಪ್ತ ಪಠ್ಯ', title_en: 'Title', summary_en: 'Short public description text' };
  // A publication whose media permission lapses in 20 days, with a published card.
  const pub = (await ok(req('/v1/institutional/publications', p.officer.a, { requestKey: f.key('pub'), title: 'Lapsing media', kind: 'audio', language: 'kn', author: 'Synthetic Author', summary: 'Recorded stotras sung by the choir', mediaName: 'a.mp3', mediaMime: 'audio/mpeg', mediaSizeBytes: 1000, mediaSha256: 'b'.repeat(64) }))).publication;
  await ok(req('/v1/institutional/publications/rights', p.officer.a, { publication: pub.id, basis: 'owner-permission', holder: 'Synthetic Holder', evidenceRef: 'SYN-PERM-9', grantedOn: w.today, expiresOn: f.day(20) }), 200);
  await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: pub.id, decision: 'clear', reason: 'Permission verified' }), 200);
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'publication', id: pub.id }, ...texts }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  // A cultural programme in 3 days with its own card, a completed wedding with a retained organiser, a sponsor.
  const g = await f.hall();
  const concert = await f.booked(g, { day: f.day(3), kind: 'cultural', title: 'Synthetic concert', start: '10:00', end: '12:00' });
  const ccard = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'programme', id: concert.id }, ...texts }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: ccard.id }), 200);
  const code = w.code('a');
  assert.equal(Object.keys((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections).length, 2);
  await f.jump(5 * DAY);
  await f.h.hospitality.sweep();
  const mid = await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200);
  assert.deepEqual(Object.keys(mid.sections), ['publications'], 'the programme card is withdrawn once the event is over');
  await f.jump(20 * DAY);
  await f.h.hospitality.sweep();
  assert.deepEqual((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections ?? {}, {}, 'the lapsed permission withdraws the media card');
  const events = await f.events('institutional.card.withdraw');
  assert.ok(events.some(e => e.detail?.automatic === true), 'automatic withdrawals are evidenced');
  // After the retention period organiser and sponsor contacts, and a closed course's student data, are erased; numbers, counts and amounts stay.
  const wedding = await f.booked(g, { day: f.day(30), organiserName: 'Synthetic Retained Organiser' });
  const course = (await ok(req('/v1/institutional/courses', p.officer.a, { requestKey: f.key('crs'), code: 'RET1', title: 'Synthetic retention course', teacherName: 'Synthetic Teacher', language: 'sa', level: 'beginner', startDay: f.day(26), endDay: f.day(40), capacity: 5, weekday: 0, start: '07:00', end: '08:00' }))).course;
  await ok(req('/v1/institutional/courses/status', p.officer.a, { course: course.id, status: 'open' }), 200);
  await ok(req('/v1/institutional/enrolments', p.helpdesk.a, { course: course.id, requestKey: f.key('enr'), studentName: 'Synthetic Retained Student', dob: '2000-02-02' }));
  await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: wedding.id, kind: 'advance', amount: 5000, mode: 'cash' }), 200);
  await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: wedding.id, kind: 'balance', amount: 15000, mode: 'cash' }), 200);
  await f.jump(45 * DAY);
  await ok(req('/v1/institutional/courses/status', p.officer.a, { course: course.id, status: 'closed', reason: 'Batch complete' }), 200);
  await ok(req('/v1/institutional/programmes/complete', p.supervisor.a, { programme: wedding.id, note: 'Held as booked' }), 200);
  assert.ok(JSON.stringify(await ok(req('/v1/institutional/programmes?id=' + wedding.id, p.officer.a), 200)).includes('Synthetic Retained Organiser'));
  await f.jump(800 * DAY);
  await f.h.hospitality.sweep();
  const erased = JSON.stringify(await ok(req('/v1/institutional/programmes?id=' + wedding.id, p.officer.a), 200));
  assert.ok(!erased.includes('Synthetic Retained Organiser') && erased.includes('(erased)'), 'organiser erased after retention');
  assert.ok(erased.includes(wedding.number), 'the number stays for the books');
  assert.ok(!JSON.stringify(await ok(req('/v1/institutional/courses?id=' + course.id, p.officer.a), 200)).includes('Synthetic Retained Student'), 'student erased after retention');
  assert.ok((await f.events('institutional.programme.erase')).length >= 1 && (await f.events('institutional.enrolment.erase')).length >= 1);
});

test('a fully scoped walk: pages for each capability open as pages of their own and show the module state', async () => {
  const f = await institutionalWorld({ activate: { mantapa: ['a'], goshala: ['a'], education: ['a'], publications: ['a'], scholarships: ['a'], affiliates: ['a'] } });
  const { req, p } = f;
  for (const path of ['/temple/institutions', '/temple/institutions/mantapa', '/temple/institutions/publications', '/temple/institutions/education', '/temple/institutions/goshala', '/temple/institutions/scholarships', '/temple/institutions/affiliates', '/temple/institutions/cards']) {
    const r = await req(path, p.officer.a);
    assert.equal(r.status, 200, path + ' ' + r.text.slice(0, 80));
    assert.match(r.text, /data-institutional|Temple institutions|Kalyana|Publications|Religious|Goshala|Scholarships|Affiliated|public cards/i);
  }
  assert.equal((await req('/temple/institutions', p.teacher.b)).status, 200, 'teachers can read the hub');
  assert.equal((await req('/ministry/institutions', p.ministry1)).status, 200);
  assert.equal((await req('/ministry/institutions/rules', p.ministry1)).status, 200);
  assert.equal((await req('/ministry/institutions/rules/IN-3', p.ministry1)).status, 200);
  assert.equal((await req('/temple/institutions', p.ministry1)).status === 200, false, 'the Ministry has no temple workspace');
});
