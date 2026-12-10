// M02-01 (shared module catalogue for the executive officer, requests, dependencies, previews and activation), M02-02 (bilingual temple identity with
// publication and rollback) and M02-03 (suspension and retirement impact on dated commitments, reactivation follow-up). Pre-GCP batch 7.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts). Synthetic data only; RG rules are changed only through synthetic approved fixtures.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoLogin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { addDays } from '../src/hospitality-core.ts';
import { hospitalityModules } from '../src/hospitality-store.ts';

async function world() {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const h = w.h;
  w.minute();
  const eoA = await h.signIn(demoLogin, 'executive-officer@temple-a'), eoB = await h.signIn(demoLogin, 'executive-officer@temple-b'); w.minute();
  const selfApprover = await h.signIn(demoLogin, 'registry-approver@state'); w.minute();
  const ruleProposer = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'); w.minute();
  // RG rule fixture: proposed, reviewed by another person and decided by a third (synthetic, never production).
  async function rule(id: string, parameters: Record<string, unknown>) {
    const v = (await w.ok(h.request('/v1/hospitality/rules/propose', ruleProposer, { rule: id, jurisdiction: 'syn-dist-1', text: 'Synthetic fixture for ' + id, parameters, reason: 'Synthetic proposal' }))).version;
    await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
    await w.ok(h.request('/v1/hospitality/rules/decide', selfApprover, { version: v.id, outcome: 'approved', orderReference: 'SYN-' + id, orderDate: w.today, authority: 'Synthetic department (fixture)', note: 'Synthetic recorded decision' }), 200);
  }
  const change = async (temple: string, module: string, state: string) => (await w.ok(h.request('/v1/hospitality/module/propose', w.operator, { temple, module, state, reason: 'Synthetic module change' }), 201)).change;
  const decide = (id: string) => h.request('/v1/hospitality/module/decide', w.approver, { change: id, decision: 'approve', reason: 'Synthetic approval' });
  const booking = (checkIn: string, tag: string) => h.hospitalityStore.transact(async tx => {
    await tx.insert('bookings', { id: randomUUID(), institution: w.temple('a'), jurisdiction: 'syn-dist-1', registryCode: 'SYN', templeName: 'A', series: 'SYN', seq: 1, number: 'SYN/RB/' + tag, requestKey: 'rb-key-' + tag.padStart(6, '0'), fingerprint: tag,
      facilityId: 'f', facilityName: 'F', roomTypeId: 'rt', roomTypeName: 'RT', checkIn, checkOut: addDays(checkIn, 1), nights: [checkIn], rooms: 1, guests: 1, guest: { name: 'Synthetic', phone: '9000000000' }, guestDisplay: 'S***',
      charge: 'free', nightlyRates: [], amountMinor: 0, status: 'confirmed', bookedBy: 'synthetic', bookedAt: new Date(h.clock()).toISOString(), businessDay: w.today, version: 1, synthetic: true } as never);
  });
  return { w, h, eoA, eoB, selfApprover, rule, change, decide, booking };
}

test('M02-01: the executive officer sees every module with dependencies, setup, rules, commitments and a preview, requests one, and the Ministry forwards it', async () => {
  const g = await world(), { w, h } = g;
  const cat = await w.ok(h.request('/v1/modules/catalogue', g.eoA), 200);
  assert.equal(cat.viewer, 'temple'); assert.equal(cat.modules.length, hospitalityModules.length); assert.equal(hospitalityModules.length, 20);
  const acc = cat.modules.find((m: { module: string }) => m.module === 'accommodation'), fest = cat.modules.find((m: { module: string }) => m.module === 'festivals');
  assert.equal(acc.state, 'active'); assert.deepEqual(acc.next, ['suspended', 'retired']);
  assert.equal(fest.state, 'not_requested');
  assert.deepEqual(fest.dependencies, [{ module: 'sanitation', state: 'not_requested', enforced: false }], 'recommended, not enforced by default');
  assert.deepEqual(fest.preview.activate.recommended, ['sanitation']);
  assert.ok(Object.values(cat.rules.sources).every((s: any) => s.state === 'demo-default'));
  // A request: preview captured, one open request per module, other temples and other roles cannot.
  const req = (await w.ok(h.request('/v1/modules/requests', g.eoA, { requestKey: w.next('mr'), module: 'festivals', to: 'active', reason: 'Synthetic: Brahmotsava next month' }), 201)).request;
  assert.equal(req.status, 'requested'); assert.equal(req.preview.from, 'not_requested');
  assert.equal((await h.request('/v1/modules/requests', g.eoA, { requestKey: w.next('mr'), module: 'festivals', to: 'active', reason: 'Synthetic: second request' })).json().error, 'module_request_open');
  assert.equal((await h.request('/v1/modules/requests', g.eoA, { requestKey: w.next('mr'), module: 'oversight', to: 'suspended', reason: 'Synthetic: not active yet' })).status, 400);
  assert.equal((await h.request('/v1/modules/requests', w.housekeeper, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: not the officer' })).status, 403);
  assert.ok(!(await w.ok(h.request('/v1/modules/catalogue', g.eoB), 200)).requests.length, 'temple B does not see A\'s requests');
  assert.equal((await h.request('/v1/modules/catalogue?temple=' + w.temple('a'), w.approverDist2)).status, 403, 'another district cannot read A');
  assert.equal((await w.ok(h.request('/v1/modules/catalogue?temple=' + w.temple('a'), w.approver), 200)).viewer, 'ministry');
  // The Ministry operator forwards it as a module change; a different approver decides; the module is active.
  assert.equal((await h.request('/v1/modules/requests/handle', g.eoA, { request: req.id, outcome: 'forward', note: 'Synthetic forward' })).status, 403);
  const handled = await w.ok(h.request('/v1/modules/requests/handle', w.operator, { request: req.id, outcome: 'forward', note: 'Synthetic forward to the approver' }), 200);
  assert.equal(handled.request.status, 'forwarded'); assert.equal(handled.change.to, 'active');
  await w.ok(g.decide(handled.change.id), 200);
  const after = await w.ok(h.request('/v1/modules/catalogue', g.eoA), 200);
  assert.equal(after.modules.find((m: { module: string }) => m.module === 'festivals').state, 'active');
  assert.equal((await h.request('/v1/modules/requests/handle', w.operator, { request: req.id, outcome: 'decline', note: 'Synthetic late decline' })).status, 409);
  // A declined request frees the module for another request.
  const r2 = (await w.ok(h.request('/v1/modules/requests', g.eoA, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: a goshala is planned' }), 201)).request;
  await w.ok(h.request('/v1/modules/requests/handle', w.operator, { request: r2.id, outcome: 'decline', note: 'Synthetic: not this year' }), 200);
  await w.ok(h.request('/v1/modules/requests', g.eoA, { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic: asked again' }), 201);
  // Pages and evidence.
  assert.match((await h.request('/temple/modules', g.eoA)).text, /data-module-state="festivals:active"/);
  assert.match((await h.request('/ministry/modules', w.operator)).text, /data-ministry-requests/);
  const ev = (await h.events()).filter(e => e.action === 'registry.module.request');
  assert.ok(ev.length >= 3 && ev.every(e => !JSON.stringify(e).includes('Brahmotsava')), 'reasons are counted, never stored in evidence');
});

test('M02-01: with RG-1 in force, activation waits for its dependency and a module others depend on is not suspended first', async () => {
  const g = await world(), { w } = g;
  await g.rule('RG-1', { dependencies: 'festivals>sanitation' });
  const fest = await g.change(w.temple('b'), 'festivals', 'active');
  const blocked = await g.decide(fest.id);
  assert.equal(blocked.status, 409); assert.equal(blocked.json().error, 'module_dependency_inactive');
  await w.ok(g.decide((await g.change(w.temple('b'), 'sanitation', 'active')).id), 200);
  await w.ok(g.decide(fest.id), 200);  // the refused decision left the change pending
  const dep = await g.decide((await g.change(w.temple('b'), 'sanitation', 'suspended')).id);
  assert.equal(dep.status, 409); assert.equal(dep.json().error, 'module_has_active_dependents');
  const cat = await w.ok(w.h.request('/v1/modules/catalogue?temple=' + w.temple('b'), w.approver), 200);
  assert.deepEqual(cat.modules.find((m: { module: string }) => m.module === 'sanitation').preview.suspend.blockedBy, ['festivals']);
});

test('M02-03: suspension needs an acknowledged, current impact assessment; retirement keeps refusing while commitments remain; reactivation lists what fell inside the suspension', async () => {
  const g = await world(), { w, h } = g;
  await g.booking(addDays(w.today, 1), '1'); await g.booking(addDays(w.today, 5), '2'); await g.booking(addDays(w.today, -2), 'past');
  const cat = await w.ok(h.request('/v1/modules/catalogue', g.eoA), 200);
  assert.equal(cat.modules.find((m: { module: string }) => m.module === 'accommodation').commitments, 2, 'future bookings only');
  // Defaults: the assessment is advisory; with RG-3 it is required when there are commitments.
  await g.rule('RG-3', { impactAckRequired: true });
  const suspend = await g.change(w.temple('a'), 'accommodation', 'suspended');
  const noAck = await g.decide(suspend.id);
  assert.equal(noAck.status, 409); assert.equal(noAck.json().error, 'impact_assessment_required');
  assert.equal((await h.request('/v1/modules/impact', g.eoA, { change: suspend.id, note: 'Synthetic acknowledgement of two bookings' })).status, 403, 'a temple cannot acknowledge');
  const impact = (await w.ok(h.request('/v1/modules/impact', w.operator, { change: suspend.id, note: 'Synthetic acknowledgement of two bookings' }), 200)).impact;
  assert.equal(impact.count, 2); assert.deepEqual(impact.byKind, { room_booking: 2 });
  await g.booking(addDays(w.today, 3), '3');                             // a booking made after the assessment
  const changed = await g.decide(suspend.id);
  assert.equal(changed.json().error, 'impact_changed_since_assessment');
  await w.ok(h.request('/v1/modules/impact', w.operator, { change: suspend.id, note: 'Synthetic reassessment: three bookings' }), 200);
  await w.ok(g.decide(suspend.id), 200);
  // Retirement with future commitments is refused (RG-3 default).
  const retire = await g.change(w.temple('a'), 'accommodation', 'retired');
  await w.ok(h.request('/v1/modules/impact', w.operator, { change: retire.id, note: 'Synthetic assessment before retirement' }), 200);
  const refused = await g.decide(retire.id);
  assert.equal(refused.json().error, 'module_has_future_commitments');
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: retire.id, decision: 'reject', reason: 'Synthetic: keep it' }), 200);
  // Reactivation four days later: the bookings on day +1 and +3 fell inside the suspension.
  h.advance(4 * 86_400_000); h.resetSessions(); w.minute();
  const ops = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'); w.minute();
  const appr = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const re = (await w.ok(h.request('/v1/hospitality/module/propose', ops, { temple: w.temple('a'), module: 'accommodation', state: 'active', reason: 'Synthetic reactivation' }), 201)).change;
  await w.ok(h.request('/v1/hospitality/module/decide', appr, { change: re.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  const [react] = await h.hospitalityStore.find('moduleImpacts', { changeId: re.id, kind: 'reactivation' });
  assert.equal(react.count, 2); assert.deepEqual(react.commitments.map(c => c.number).sort(), ['SYN/RB/1', 'SYN/RB/3']);
  assert.match((await h.request('/ministry/modules?temple=' + w.temple('a'), appr)).text, /data-impact="accommodation:reactivation:2"/);
});

test('M02-02: the temple identity is published in every required language by an independent approver, superseded by version and rolled back with approval', async () => {
  const g = await world(), { w, h } = g;
  const content = (name: string, kn: string) => ({ names: { en: name, kn }, deity: { en: 'Sri Synthetic Swamy', kn: 'ಶ್ರೀ ಸ್ವಾಮಿ' }, description: {},
    campuses: [{ code: 'MAIN', names: { en: 'Main campus', kn: 'ಮುಖ್ಯ ಆವರಣ' } }], shrines: [{ code: 'S1', campus: 'MAIN', names: { en: 'Inner shrine', kn: 'ಗರ್ಭಗುಡಿ' }, deity: { en: 'Sri Synthetic Swamy', kn: 'ಶ್ರೀ ಸ್ವಾಮಿ' } }] });
  const draft = (body: Record<string, unknown>, who = g.eoA) => h.request('/v1/temple-identity', who, { requestKey: w.next('id'), ...body });
  assert.equal((await draft({ content: { ...content('Synthetic Temple A', ''), } })).json().error, 'translation_missing');
  assert.equal((await draft({ content: content('Synthetic Temple A', 'Synthetic Temple A') })).json().error, 'translation_missing', 'English in the Kannada field is not a translation');
  assert.equal((await draft({ content: { ...content('Synthetic Temple A', 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ'), shrines: [{ code: 'S2', campus: 'NONE', names: { en: 'X shrine', kn: 'ಗುಡಿ' }, deity: { en: 'Deity', kn: 'ದೇವರು' } }] } })).json().error, 'unknown_campus');
  assert.equal((await draft({ content: content('Synthetic Temple A', 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ') }, w.housekeeper)).status, 403);
  const v1 = (await w.ok(draft({ content: content('Synthetic Temple A', 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ') }), 201)).profile;
  assert.equal((await draft({ content: content('Another', 'ಇನ್ನೊಂದು ದೇವಾಲಯ') })).json().error, 'identity_draft_open');
  assert.equal((await h.request('/v1/temple-identity/submit', g.eoB, { profile: v1.id })).status, 404, 'temple B cannot reach A\'s draft');
  await w.ok(h.request('/v1/temple-identity/submit', g.eoA, { profile: v1.id }), 200);
  assert.equal((await h.request('/temple-identity/' + w.temple('a'), '')).status, 404, 'nothing public before approval');
  const self = await h.request('/v1/temple-identity/decide', g.selfApprover, { profile: v1.id, outcome: 'approved', note: 'Synthetic publish' });
  assert.equal(self.status, 403); assert.equal(self.json().error, 'approver_not_independent');
  assert.equal((await h.request('/v1/temple-identity/decide', w.approverDist2, { profile: v1.id, outcome: 'approved', note: 'Synthetic publish' })).status, 403, 'another district');
  await w.ok(h.request('/v1/temple-identity/decide', w.approver, { profile: v1.id, outcome: 'approved', note: 'Synthetic publish' }), 200);
  const kn = await h.request('/temple-identity/' + w.temple('a') + '?lang=kn', '');
  assert.equal(kn.status, 200); assert.match(kn.text, /ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ/); assert.match(kn.text, /<html lang="kn">/);
  // Version 2 supersedes version 1.
  const v2 = (await w.ok(draft({ content: content('Synthetic Temple A (renamed)', 'ಸಿಂಥೆಟಿಕ್ ದೇವಾಲಯ ಎ ಹೊಸ') }), 201)).profile;
  await w.ok(h.request('/v1/temple-identity/submit', g.eoA, { profile: v2.id }), 200);
  await w.ok(h.request('/v1/temple-identity/decide', w.approver, { profile: v2.id, outcome: 'approved', note: 'Synthetic publish v2' }), 200);
  const versions = await w.ok(h.request('/v1/temple-identity', g.eoA), 200);
  assert.deepEqual(versions.versions.map((x: { version: number; status: string }) => [x.version, x.status]), [[2, 'published'], [1, 'superseded']]);
  // Roll back to version 1: a new version 3 with v1's content, waiting for approval (RG-2), then published.
  assert.equal((await h.request('/v1/temple-identity/rollback', g.eoA, { version: 2, reason: 'Synthetic: the current one', requestKey: w.next('rb') })).json().error, 'version_is_current');
  const rb = (await w.ok(h.request('/v1/temple-identity/rollback', g.eoA, { version: 1, reason: 'Synthetic: the new name was not notified', requestKey: w.next('rb') }), 201)).profile;
  assert.equal(rb.status, 'submitted'); assert.equal(rb.version, 3); assert.deepEqual(rb.rollbackOf.version, 1);
  assert.match((await h.request('/temple-identity/' + w.temple('a'), '')).text, /renamed/, 'v2 stays public until the rollback is approved');
  await w.ok(h.request('/v1/temple-identity/decide', w.approver, { profile: rb.id, outcome: 'approved', note: 'Synthetic rollback approval' }), 200);
  const pub = JSON.parse((await h.request('/v1/public/temple-identity/' + w.temple('a'), '')).text);
  assert.equal(pub.version, 3); assert.equal(pub.content.names.en, 'Synthetic Temple A'); assert.equal(pub.sha256, v1.sha256);
  assert.ok((await h.events()).filter(e => e.action === 'registry.identity.publish').length === 3);
  assert.match((await h.request('/temple/modules', g.eoA)).text, /data-identity-current="3"/);
});

test('M02: production refuses requests and identity drafts until RG-1 to RG-3 are departmentally approved; module decisions are unchanged', async () => {
  const g = await world(), { w, h } = g;
  const prod = makeHospitalityServices(h.hospitalityStore, h.access, { clock: h.clock, registry: h.registryStore, production: true });
  const token = (cookie: string) => cookie.split('=')[1];
  const refusal = (e: Error) => e.message === 'registry_rules_pending';
  await assert.rejects(prod.moduleCatalogue.request(token(g.eoA), { requestKey: w.next('mr'), module: 'goshala', to: 'active', reason: 'Synthetic production request' }), refusal);
  await assert.rejects(prod.templeIdentity.draft(token(g.eoA), { requestKey: w.next('id'), content: {} }), refusal);
});
