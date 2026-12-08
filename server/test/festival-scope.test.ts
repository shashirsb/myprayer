// Festival control (module 13): FE-1 … FE-13 as configurable policy and the production gate; temple scope and tenant isolation; Ministry read-only
// oversight; module gating. Clock: Sunday 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { festivalRuleIds, festivalSettings, validateFestivalParameters } from '../src/festival-policy.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { festivalWorld } from './festival-world.ts';

const DAY = 86_400_000;
const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');

test('FE rules: every rule has a proposed value, rationale and approver; parameters are validated; only departmental decisions make production ready', () => {
  assert.deepEqual(festivalRuleIds, Array.from({ length: 13 }, (_, i) => 'FE-' + (i + 1)));
  const none = festivalSettings([], false);
  assert.equal(none.productionReady, false); assert.deepEqual(none.missing, festivalRuleIds); assert.equal(none.policy.source, 'demo-default');
  assert.ok(Object.values(none.sources).every(s => s.state === 'demo-default'));
  assert.equal('error' in validateFestivalParameters('FE-6', { amberPercent: 90, redPercent: 70 }), true, 'amber must stay below red');
  assert.equal('error' in validateFestivalParameters('FE-6', { queueActions: ['hold-entry'] }), true, 'resume must remain available');
  assert.equal('error' in validateFestivalParameters('FE-10', { ackCriticalMinutes: 30, ackHighMinutes: 15, ackNormalMinutes: 60 }), true, 'critical must not be slower than high');
  const ok = validateFestivalParameters('FE-5', { maxShiftHours: '5', minRestHours: '10' });
  assert.ok('parameters' in ok && ok.parameters.maxShiftHours === 5 && ok.parameters.minRestHours === 10 && ok.parameters.checkInGraceMinutes === 15, 'defaults filled in');
  const version = (rule: string, synthetic: boolean, orderReference = 'G.O. SYN 1', parameters: Record<string, unknown> = {}) =>
    ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference } }) as never;
  const fixtures = festivalSettings(festivalRuleIds.map(r => version(r, true, 'SYNTHETIC-FIXTURE/' + r, r === 'FE-5' ? { minRestHours: 4 } : {})), false);
  assert.equal(fixtures.settings.minRestHours, 4); assert.equal(fixtures.sources['FE-5'].state, 'approved-synthetic-fixture'); assert.equal(fixtures.productionReady, false);
  assert.equal(festivalSettings(festivalRuleIds.map(r => version(r, false, 'SYNTHETIC-ORDER')), true).productionReady, false);
  const prodFixture = festivalSettings([version('FE-5', true, 'SYNTHETIC-FIXTURE/FE-5', { minRestHours: 4 })], true);
  assert.equal(prodFixture.settings.minRestHours, 8); assert.ok(prodFixture.missing.includes('FE-5'));
  const departmental = festivalSettings(festivalRuleIds.map(r => version(r, false)), true);
  assert.equal(departmental.productionReady, true); assert.deepEqual(departmental.missing, []); assert.equal(departmental.policy.source, 'approved');
});

test('FE rules through the approval workflow change behaviour: lead time, capacity, rest, acknowledgement times and notice independence', async () => {
  const f = await festivalWorld();
  const { ok, req, p, h } = f;
  const before = await ok(req('/v1/festival', p.officer.a), 200);
  assert.equal(before.sources['FE-1'].state, 'demo-default'); assert.equal(before.productionReady, false);
  // FE-1: no independent approval; a plan submitted is approved at once, and says so.
  const v1 = await f.rule('FE-1', { minLeadDays: 0, planApproval: false });
  assert.equal(v1.synthetic, true);
  let plan = await f.create({ startDay: f.day(1), endDay: f.day(1), code: 'FES-NOAPP' });
  plan = await f.fill(plan); plan = await f.gates(plan); plan = await f.procession(plan);
  const submitted = (await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: plan.id, version: plan.version }), 200)).festival;
  assert.equal(submitted.status, 'approved'); assert.match(submitted.decision.note, /no independent approval/);
  await f.rule('FE-1', { planApproval: true, minLeadDays: 3 });
  // FE-3: a lower gate ceiling refuses a rate the demo default would accept (checked last, as it applies to every later plan).
  // FE-5: a shorter rest period is allowed by an approved rule; the default refuses the same pair of shifts.
  const live = (await f.both()).a;
  const s1 = await f.shift(live, { start: '07:00', end: '09:00', headcount: 1 });
  const s2 = await f.shift(live, { start: '11:00', end: '13:00', postRef: 'HALL1', headcount: 1 });
  await ok(f.assign(s1, 'demo-marshal'), 200);
  assert.equal(String((await f.assign(s2, 'demo-marshal')).json().error), 'rest_period_too_short');
  await f.rule('FE-5', { minRestHours: 1 });
  await ok(f.assign(s2, 'demo-marshal'), 200);
  // FE-10: acknowledgement due in 2 minutes instead of 5.
  await f.rule('FE-10', { ackCriticalMinutes: 2 });
  const inc = (await ok(req('/v1/festival/incidents', p.marshal.a, { festival: live.id, requestKey: f.w.next('inc'), category: 'fire', severity: 'critical', description: 'Smoke seen near the lamp stand (synthetic)' }))).incident;
  assert.equal(Date.parse(inc.ackDueAt) - Date.parse(inc.reportedAt), 2 * 60_000);
  // FE-8: a notice can be published by its drafter once independence is off.
  const draft = (await ok(req('/v1/festival/notices', p.control.a, { festival: live.id, requestKey: f.w.next('ntc'), topic: 'WATER', title_kn: 'ಕುಡಿಯುವ ನೀರು', body_kn: 'ಕುಡಿಯುವ ನೀರಿನ ವ್ಯವಸ್ಥೆ ಲಭ್ಯವಿದೆ.', title_en: 'Drinking water', body_en: 'Drinking water points are open.' }))).notice;
  assert.equal((await req('/v1/festival/notices/publish', p.control.a, { notice: draft.id })).status, 403);
  await f.rule('FE-8', { noticeIndependentPublish: false });
  assert.equal((await req('/v1/festival/notices/publish', p.control.a, { notice: draft.id })).status, 200);
  const after = await ok(req('/v1/festival', p.officer.a), 200);
  assert.equal(after.sources['FE-8'].state, 'approved-synthetic-fixture'); assert.equal(after.productionReady, false);
  await f.rule('FE-3', { maxGatePerHour: 1000, headroomPercent: 20 });
  let other = await f.create({ code: 'FES-GATE', startDay: f.day(5), endDay: f.day(5) });
  other = await f.fill(other);
  assert.equal(refusalOf(await f.amend('gates', { zone: 'GATE1', day: other.startDay, perHour: 900 }, other)), 'gate_rate_above_safe_maximum');
  await ok(f.amend('gates', { zone: 'GATE1', day: other.startDay, perHour: 800 }, other), 200);
  // Rule proposals: invalid parameters and a non-Ministry proposer are refused.
  assert.equal((await req('/v1/hospitality/rules/propose', p.operator, { rule: 'FE-6', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for FE-6 (invalid).', parameters: { amberPercent: 95, redPercent: 80 }, reason: 'Synthetic' })).status, 400);
  assert.equal((await req('/v1/hospitality/rules/propose', p.officer.a, { rule: 'FE-6', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for FE-6.', reason: 'Not Ministry' })).status, 403);
  void h;
});

test('production gate: the module cannot be activated or used in production until every FE rule is decided by the department', async () => {
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
    officer: { personId: 'syn-officer', assignment: assignmentFor('executive-officer', A), synthetic: true },
    control: { personId: 'syn-control', assignment: assignmentFor('module-supervisor', A), synthetic: true },
  };
  const h = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true });
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'festivals', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('festival_rules_pending'));
  await assert.rejects(h.festival.create('officer', { requestKey: 'prod-gate-key-0001', code: 'FES-PROD', name: 'Synthetic production festival', startDay: '2027-02-01', endDay: '2027-02-02', reason: 'Synthetic production check' }), has('festival_rules_pending'));
  await assert.rejects(h.festivalOps.reportIncident('control', { festival: '00000000-0000-4000-8000-000000000000', requestKey: 'prod-gate-key-0002' }), () => true);
  const refused = (await evidence.all()).filter(e => e.reason === 'festival_rules_pending');
  assert.ok(refused.length >= 2, 'refusals evidenced');
});

test('tenant isolation: every record is temple-scoped; another temple sees and changes nothing and learns nothing', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const { a, b } = await f.both();
  const sh = await f.shift(a, { start: '07:00', end: '12:00', headcount: 1 });
  await ok(f.assign(sh, 'demo-marshal'), 200);
  const inc = (await ok(req('/v1/festival/incidents', p.control.a, { festival: a.id, requestKey: f.w.next('inc'), category: 'security', severity: 'normal', description: 'Unattended bag at the east gate (synthetic)' }))).incident;
  // Overviews list only the temple's own festivals.
  assert.deepEqual((await ok(req('/v1/festival', p.officer.a), 200)).festivals.map((x: { id: string }) => x.id), [a.id]);
  assert.deepEqual((await ok(req('/v1/festival', p.officer.b), 200)).festivals.map((x: { id: string }) => x.id), [b.id]);
  // Reads of A's records from B: refused, and the answer is the same as for a record that does not exist.
  for (const path of ['/v1/festival/detail?id=' + a.id, '/v1/festival/review?id=' + a.id]) for (const who of [p.officer.b, p.control.b, p.marshal.b, p.volunteer.b]) {
    const r = await req(path, who);
    assert.equal(r.status, 403, path); assert.deepEqual(r.json(), { error: 'permission_denied' });
  }
  const missing = await req('/v1/festival/detail?id=00000000-0000-4000-8000-000000000000', p.officer.b);
  assert.equal(missing.status, 403); assert.equal(missing.text, (await req('/v1/festival/detail?id=' + a.id, p.officer.b)).text);
  // Writes against A's records from B: refused (plans, shifts, counts, incidents, notices, sanitation, review).
  const writes: [string, Record<string, unknown>][] = [
    ['/v1/festival/plans/amend', { festival: a.id, section: 'contacts', desk: 'Desk', name: 'Someone', phone: '9000011111', hours: 'All day', version: a.version }],
    ['/v1/festival/plans/submit', { festival: a.id }], ['/v1/festival/plans/decide', { festival: a.id, decision: 'approve', note: 'Cross-temple approval' }], ['/v1/festival/plans/close', { festival: a.id, note: 'Cross-temple close', early: 'yes' }],
    ['/v1/festival/plans/cancel', { festival: a.id, reason: 'Cross-temple cancel' }],
    ['/v1/festival/shifts', { festival: a.id, requestKey: f.w.next('shf'), day: a.startDay, start: '13:00', end: '15:00', postKind: 'zone', postRef: 'GATE1', staffKind: 'any', headcount: 1 }],
    ['/v1/festival/shifts/assign', { shift: sh.id, person: 'demo-second-marshal' }], ['/v1/festival/shifts/attend', { shift: sh.id, direction: 'in' }],
    ['/v1/festival/counts', { festival: a.id, requestKey: f.w.next('cnt'), zone: 'GATE1', count: 10 }],
    ['/v1/festival/queue-actions', { festival: a.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Cross-temple hold' }],
    ['/v1/festival/incidents', { festival: a.id, requestKey: f.w.next('inc'), category: 'medical', severity: 'normal', description: 'Cross-temple incident report' }],
    ['/v1/festival/incidents/acknowledge', { incident: inc.id }], ['/v1/festival/incidents/resolve', { incident: inc.id, note: 'Cross-temple resolution' }],
    ['/v1/festival/notices', { festival: a.id, requestKey: f.w.next('ntc'), topic: 'X', title_kn: 'ಶೀರ್ಷಿಕೆ', body_kn: 'ವಿವರಣೆ ವಿವರಣೆ ವಿವರಣೆ', title_en: 'Title', body_en: 'Body text of the notice' }],
    ['/v1/festival/departures', { festival: a.id, shuttle: 'SH1', day: a.startDay, time: '09:00', status: 'run' }],
    ['/v1/festival/reviews', { festival: a.id, requestKey: f.w.next('rev'), summary: 'Cross-temple review summary text' }],
  ];
  for (const who of [p.officer.b, p.control.b, p.marshal.b]) for (const [path, body] of writes) {
    const r = await req(path, who, body);
    assert.ok(r.status === 403 || r.status === 404, `${path} by another temple gave ${r.status}: ${r.text}`);
  }
  // Nothing of A changed, and every refusal is in the evidence at B's place with no content of A.
  const after = await f.detail(a.id);
  assert.equal(after.festival.version, a.version); assert.equal(after.festival.status, 'live'); assert.equal(after.incidents[0].status, 'open');
  const denied = (await f.events()).filter(e => e.outcome !== 'allowed' && e.institution === 'syn-temple-b');
  assert.ok(denied.length >= writes.length, 'refusals evidenced at the caller\'s temple');
  // Staff see only their own: an unrostered volunteer reads neither the plan nor others' shifts; a rostered marshal sees no one else's.
  assert.equal((await req('/v1/festival/detail?id=' + a.id, p.volunteer2.a)).status, 200, 'a live festival is visible to staff');
  const v = await ok(req('/v1/festival/detail?id=' + a.id, p.volunteer2.a), 200);
  assert.equal(v.mode, 'assigned'); assert.deepEqual(v.shifts, []); assert.deepEqual(v.counts, []); assert.equal(v.requests.length, 0); assert.equal(v.review, null); assert.equal(v.events, null);
});

test('Ministry oversight is jurisdiction-scoped and read only; it shows counts, never notice text, phone numbers, staff names or incident descriptions', async () => {
  const f = await festivalWorld();
  const { ok, req, p } = f;
  const { a, b } = await f.both();
  await ok(req('/v1/festival/incidents', p.control.a, { festival: a.id, requestKey: f.w.next('inc'), category: 'security', severity: 'critical', zone: 'GATE1', description: 'Confidential description of an incident (synthetic)' }));
  await ok(req('/v1/festival/notices', p.control.a, { festival: a.id, requestKey: f.w.next('ntc'), topic: 'SECRET', title_kn: 'ಗೌಪ್ಯ ಸೂಚನೆ', body_kn: 'ಗೌಪ್ಯ ಸೂಚನೆಯ ವಿವರಣೆ ಇಲ್ಲಿದೆ', title_en: 'Confidential notice', body_en: 'Confidential notice body text' }));
  const one = await ok(req('/v1/ministry/festivals', p.ministry1), 200);
  assert.deepEqual(one.rows.map((r: { temple: { id: string } }) => r.temple.id).sort(), ['syn-temple-a', 'syn-temple-b']);
  const rowA = one.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a');
  assert.equal(rowA.live, 1); assert.equal(rowA.incidentsOpen, 1); assert.equal(rowA.incidentsCritical, 1);
  const two = await ok(req('/v1/ministry/festivals', p.ministry2), 200);
  assert.deepEqual(two.rows.map((r: { temple: { id: string } }) => r.temple.id), ['syn-temple-c'], 'district 2 sees only its own temple');
  assert.equal(two.rows[0].festivals, 0);
  const state = await ok(req('/v1/ministry/festivals', p.state), 200);
  assert.deepEqual(state.rows.map((r: { temple: { id: string } }) => r.temple.id).sort(), ['syn-temple-a', 'syn-temple-b', 'syn-temple-c']);
  const drill = await req('/v1/ministry/festivals/temple?id=syn-temple-a', p.ministry1);
  assert.equal(drill.status, 200);
  for (const secret of ['Confidential', '9000010001', 'demo-marshal', 'demo-festival-control', 'Ratha yatra', 'East gate']) assert.ok(!JSON.stringify(one).includes(secret) && !drill.text.includes(secret), 'withheld: ' + secret);
  assert.equal((await req('/v1/ministry/festivals/temple?id=syn-temple-a', p.ministry2)).status, 403);
  assert.equal((await req('/v1/ministry/festivals/temple?id=syn-temple-c', p.ministry1)).status, 403);
  // Read only: every festival write refused for Ministry sessions; detail of a temple's festival too.
  for (const [path, body] of [['/v1/festival/plans', { requestKey: f.w.next('fes'), code: 'FES-MIN', name: 'Ministry attempt', startDay: f.day(5), endDay: f.day(6), reason: 'Attempt' }], ['/v1/festival/plans/cancel', { festival: a.id, reason: 'Ministry attempt' }],
    ['/v1/festival/queue-actions', { festival: a.id, requestKey: f.w.next('qa'), zone: 'GATE1', action: 'hold-entry', reason: 'Ministry attempt' }]] as [string, Record<string, unknown>][])
    assert.equal((await req(path, p.ministry1, body)).status, 403, path);
  assert.equal((await req('/v1/festival/detail?id=' + a.id, p.ministry1)).status, 403);
  // Module enablement by two Ministry people is visible in the rows; a temple person does not reach the Ministry view.
  assert.equal((await req('/v1/ministry/festivals', p.officer.a)).status, 403);
  void b;
});

test('module gating: festivals need the Ministry activation; setup is allowed before it, operations are not', async () => {
  const f = await festivalWorld({ activate: { festivals: ['a'] } });
  const { ok, req, p } = f;
  // Temple B: the module is not active. A plan can be drafted and approved, but not run.
  const plan = await f.approved({}, 'b');
  assert.equal(plan.status, 'approved');
  const lifeA = await f.approved({ code: 'FES-GATING' }, 'a');
  await f.jump(3 * DAY);
  assert.equal(refusalOf(await req('/v1/festival/plans/live', p.control.b, { festival: plan.id })), 'festivals_module_not_active');
  assert.equal((await ok(req('/v1/festival', p.officer.b), 200)).moduleState, 'not_requested');
  // Suspending the module at A stops live operations there.
  const suspend = await ok(req('/v1/hospitality/module/propose', p.operator, { temple: 'syn-temple-a', module: 'festivals', state: 'suspended', reason: 'Synthetic suspension' }));
  await ok(req('/v1/hospitality/module/decide', p.regApprover, { change: suspend.change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  assert.equal(refusalOf(await req('/v1/festival/plans/live', p.control.a, { festival: lifeA.id })), 'festivals_module_not_active');
});
