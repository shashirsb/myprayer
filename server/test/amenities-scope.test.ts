// Pilgrim Amenities (module 14): AM-1 … AM-12 as configurable policy and the production gate; staff permissions by role and counter station;
// two-temple isolation; jurisdiction-scoped, read-only Ministry oversight; module gating. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryHospitality } from '../dev/hospitality.ts';
import { fixtureTemples, memoryRegistry } from '../dev/registry.ts';
import { assignmentFor, temples } from '../dev/roster.ts';
import { amenityRuleIds, amenityRules, amenitySettings, validateAmenityParameters } from '../src/amenities-policy.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { amenitiesWorld } from './amenities-world.ts';

const refusalOf = (r: { json: () => Record<string, any> }) => String(r.json().error ?? '');

test('AM rules: every rule has a proposed value, rationale and approver; parameters are validated; only departmental decisions make production ready', () => {
  assert.deepEqual(amenityRuleIds, Array.from({ length: 12 }, (_, i) => 'AM-' + (i + 1)));
  for (const r of amenityRules) {
    assert.ok(r.rule.length > 20 && r.rationale.length > 20 && r.approver.length > 5, r.id + ' documented');
    assert.ok(Object.keys(r.parameters).length > 0, r.id + ' has parameters');
  }
  const none = amenitySettings([], false);
  assert.equal(none.productionReady, false);
  assert.deepEqual(none.missing, amenityRuleIds);
  assert.ok(Object.values(none.sources).every(s => s.state === 'demo-default'));
  assert.equal('error' in validateAmenityParameters('AM-2', { checkCodeDigits: 2 }), true, 'check codes of at least 4 digits');
  assert.equal('error' in validateAmenityParameters('AM-1', { paymentModes: [] }), true, 'at least one payment mode');
  assert.equal('error' in validateAmenityParameters('AM-1', { paymentModes: ['cheque'] }), true, 'unknown payment mode');
  assert.equal('error' in validateAmenityParameters('AM-8', { walkInPercent: 150 }), true);
  const filled = validateAmenityParameters('AM-8', { slotMinutes: '20' });
  assert.ok('parameters' in filled && filled.parameters.slotMinutes === 20 && filled.parameters.walkInPercent === 25, 'defaults filled in');
  const version = (rule: string, synthetic: boolean, parameters: Record<string, unknown> = {}) =>
    ({ id: rule, rule, version: 1, status: 'approved', parameters, ...(synthetic ? { synthetic: true } : {}), decision: { orderReference: synthetic ? 'SYNTHETIC-FIXTURE/' + rule : 'G.O. SYN 1', orderDate: '2027-01-01', authority: 'Synthetic' } }) as never;
  const fixtures = amenitySettings(amenityRuleIds.map(r => version(r, true, r === 'AM-7' ? { bathingMaxMinutes: 30 } : {})), false);
  assert.equal(fixtures.settings.bathingMaxMinutes, 30);
  assert.equal(fixtures.sources['AM-7'].state, 'approved-synthetic-fixture');
  assert.equal(fixtures.productionReady, false);
  // In production a synthetic fixture is ignored (the default applies and the rule stays missing).
  const prodFixture = amenitySettings([version('AM-7', true, { bathingMaxMinutes: 30 })], true);
  assert.equal(prodFixture.settings.bathingMaxMinutes, 45);
  assert.ok(prodFixture.missing.includes('AM-7'));
  const departmental = amenitySettings(amenityRuleIds.map(r => version(r, false)), true);
  assert.equal(departmental.productionReady, true);
  assert.deepEqual(departmental.missing, []);
});

test('AM rules through the Ministry approval workflow change behaviour (labelled synthetic fixtures, never production policy)', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  // AM-6 without custody (synthetic fixture): any attendant of the counter may record deposits.
  const before = await ok(req('/v1/amenities', p.officer.a), 200);
  assert.equal(before.sources['AM-6'].state, 'demo-default');
  const pt = await x.point({ capacity: 5 });
  assert.equal((await x.deposit(pt)).status, 403);
  await x.rule('AM-6', { custodyRequired: false, blindCount: false });
  await x.deposited(pt, p.attendant.a);
  await x.deposited(pt, p.attendant2.a);
  const after = await ok(req('/v1/amenities', p.officer.a), 200);
  assert.equal(after.sources['AM-6'].state, 'approved-synthetic-fixture');
  assert.equal(after.productionReady, false);
  // AM-7 rest hall stay from the fixture.
  await x.rule('AM-7', { restMaxHours: 2 });
  const hall = await x.point({ kind: 'rest', capacity: 20 });
  const visit = await ok(req('/v1/amenities/visits', p.attendant.a, { point: hall.id, persons: 2, requestKey: x.w.next('avs') }));
  assert.equal(Date.parse(visit.visit.dueAt) - Date.parse(visit.visit.enteredAt), 2 * 3_600_000);
  // Rules are decided per district: temple B (same district, syn-dist-1) follows the same fixture.
  const b = await ok(req('/v1/amenities', p.officer.b), 200);
  assert.equal(b.sources['AM-6'].state, 'approved-synthetic-fixture');
});

test('production gate: the module cannot be activated or used in production until every AM rule is decided by the department', async () => {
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
  const change = await h.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'amenities', state: 'active', reason: 'Synthetic production check' });
  const has = (reason: string) => (e: unknown) => String((e as Error).message).includes(reason) || JSON.stringify(e).includes(reason);
  await assert.rejects(h.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), has('amenity_rules_pending'));
  await assert.rejects(h.amenities.registerPoint('officer', { requestKey: 'prod-gate-key-0001', code: 'FW1', kind: 'footwear', name: 'Footwear stand', location: 'East gate', station: 'syn-amenity-01',
    capacity: 10, opens: '06:00', closes: '20:00', reason: 'Synthetic production check' }), has('amenity_rules_pending'));
  await assert.rejects(h.amenityOps.routes.draft('officer', { requestKey: 'prod-gate-key-0002', code: 'R1', kind: 'walking', name: 'Route', from: 'A', to: 'B' }), has('amenity_rules_pending'));
  const refused = (await evidence.all()).filter(e => e.reason === 'amenity_rules_pending');
  assert.ok(refused.length >= 3, 'refusals evidenced');
});

test('staff permissions: who may configure, approve, operate a counter, supervise, perform and read', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const reg = (who: string, fields: Record<string, unknown> = {}) => req('/v1/amenities/points', who, { requestKey: x.w.next('amp'), code: 'FW' + x.w.next('c').slice(-3), kind: 'footwear', name: 'Footwear stand', location: 'East gate',
    station: 'syn-amenity-01', capacity: 5, opens: '06:00', closes: '22:00', reason: 'Synthetic registration', ...fields });
  // Only the officer registers points; attendants, supervisors, barbers, auditors and approvers cannot.
  for (const who of [p.attendant.a, p.supervisor.a, p.barber.a, p.auditor, p.approver.a, p.cashier]) assert.equal((await reg(who)).status, 403);
  const pt = (await ok(reg(p.officer.a))).point;
  // Opening: the supervisor or the officer; not an attendant.
  assert.equal((await req('/v1/amenities/points/status', p.attendant.a, { point: pt.id, status: 'open', reason: 'Opening now' })).status, 403);
  const officerOpens = await req('/v1/amenities/points/status', p.officer.a, { point: pt.id, status: 'open', reason: 'Opening now' });
  assert.equal(officerOpens.status, 200);
  // Counter work is bound to the counter's station: a ticket cashier (other station) and the parking attendant are refused; the reason is evidenced.
  for (const who of [p.cashier, p.parking.a]) {
    const r = await x.charge(pt, who);
    assert.equal(r.status, 403);
  }
  const denied = (await x.events()).filter(e => e.action === 'amenity.custody.start' && e.outcome !== 'allowed');
  assert.ok(denied.every(e => e.reason === 'counter_mismatch'), JSON.stringify(denied.map(e => e.reason)));
  // The officer reads everything but cannot work a counter.
  assert.equal((await x.charge(pt, p.officer.a)).status, 403);
  // Attendants read only their own counters' points; barbers only their work; auditors read the board.
  const att = await ok(req('/v1/amenities', p.attendant.a), 200);
  assert.equal(att.mode, 'counter');
  assert.ok(att.points.every((q: { station: string }) => q.station === 'syn-amenity-01'));
  // The parking attendant has no amenity point at their station yet: the board is refused.
  assert.equal((await req('/v1/amenities', p.parking.a)).status, 403);
  assert.equal((await req('/v1/amenities/point?id=' + pt.id, p.parking.a)).status, 403);
  assert.equal((await ok(req('/v1/amenities', p.barber.a), 200)).mode, 'performer');
  assert.equal((await ok(req('/v1/amenities', p.supervisor.a), 200)).mode, 'temple');
  // A cashier who is neither at an amenity counter nor a reader is refused the board.
  assert.equal((await req('/v1/amenities', p.cashier)).status, 403);
  // Fees: the officer proposes; the supervisor cannot approve; the approver can.
  await ok(req('/v1/amenities/fees', p.officer.a, { point: pt.id, unit: 'token', amount: '2', reason: 'Synthetic fee' }), 200);
  assert.equal((await req('/v1/amenities/fees/decide', p.supervisor.a, { point: pt.id, decision: 'approve', note: 'Not mine to approve' })).status, 403);
  assert.equal((await req('/v1/amenities/fees', p.attendant.a, { point: pt.id, unit: 'token', amount: '1', reason: 'Attendant fee' })).status, 403);
  await ok(req('/v1/amenities/fees/decide', p.approver.a, { point: pt.id, decision: 'approve', note: 'Synthetic approval' }), 200);
});

test('two-temple isolation: another temple sees and changes nothing, and learns nothing from identifiers', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const a = await x.point({ capacity: 5 }, 'a');
  const b = await x.point({ capacity: 5, code: 'FWB' }, 'b');
  await ok(x.charge(a, p.attendant.a), 200);
  await ok(x.charge(b, p.attendant.b), 200);
  const da = await x.deposited(a, p.attendant.a);
  // The same person and role at temple B: temple A's records are invisible and untouchable.
  assert.equal((await req('/v1/amenities/point?id=' + a.id, p.officer.b)).status, 403);
  assert.equal((await req('/v1/amenities/point?id=' + a.id, p.attendant.b)).status, 403);
  const boardB = await ok(req('/v1/amenities', p.officer.b), 200);
  assert.ok(boardB.points.every((q: { id: string }) => q.id !== a.id));
  // A's token and check code presented at B's counter: answered like a missing deposit.
  const cross = await x.reclaim(da.deposit.token, da.checkCode, p.attendant.b);
  assert.equal(cross.status, 404);
  assert.equal(refusalOf(cross), 'deposit_not_found');
  const crossId = await req('/v1/amenities/deposits/return', p.attendant.b, { deposit: da.deposit.id, checkCode: da.checkCode });
  assert.equal(crossId.status, 404);
  // Writes against A's point from B: refused.
  assert.equal((await x.deposit(a, p.attendant.b)).status, 403);
  assert.equal((await req('/v1/amenities/points/status', p.supervisor.b, { point: a.id, status: 'closed', reason: 'Not my temple' })).status, 403);
  assert.equal((await req('/v1/amenities/fees', p.officer.b, { point: a.id, unit: 'token', amount: '5', reason: 'Not my temple' })).status, 403);
  assert.equal((await req('/v1/amenities/deposits/lost', p.attendant.b, { deposit: da.deposit.id, description: 'Not my temple', idNote: 'None' })).status, 404);
  // Same point code at both temples is fine (temple-unique codes); numbering is per temple.
  const a2 = await x.point({ capacity: 5, code: 'SAME1' }, 'a');
  const b2 = await x.point({ capacity: 5, code: 'SAME1' }, 'b');
  assert.notEqual(a2.number.split('/')[0], b2.number.split('/')[0]);
  // A's deposit is still held and returnable at A.
  await ok(x.reclaim(da.deposit.token, da.checkCode, p.attendant.a), 200);
  // B's denials are evidenced at B (or with no institution), never as A's records.
  const denied = (await x.events()).filter(e => e.outcome !== 'allowed' && e.actor === 'demo-amenity-attendant');
  assert.ok(denied.length > 0);
});

test('Ministry oversight is jurisdiction-scoped and read only; it shows counts, never tokens, plates, devotee or staff names', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req } = x;
  const a = await x.point({ capacity: 5 }, 'a');
  await ok(x.charge(a, p.attendant.a), 200);
  const d = await x.deposited(a, p.attendant.a);
  const hall = await x.point({ kind: 'tonsure', capacity: 2 }, 'a');
  await ok(req('/v1/amenities/barbers', p.supervisor.a, { point: hall.id, day: x.w.today, barbers: 'demo-barber\ndemo-second-barber' }), 200);
  await ok(req('/v1/amenities/tonsure', p.attendant.a, { point: hall.id, requestKey: x.w.next('atn'), day: x.w.today, start: '12:00', persons: 1, devoteeName: 'Synthetic Devotee Shastri', phone: '9000022222' }));
  const m1 = await ok(req('/v1/ministry/amenities', p.ministry1), 200);
  // District 1 holds temples A and B; district 2 holds temple C only.
  assert.deepEqual(m1.rows.map((r: { temple: { id: string } }) => r.temple.id).sort(), ['syn-temple-a', 'syn-temple-b']);
  const rowA = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a');
  assert.equal(rowA.held, 1);
  assert.equal(rowA.tonsureToday, 1);
  const m2 = await ok(req('/v1/ministry/amenities', p.ministry2), 200);
  assert.deepEqual(m2.rows.map((r: { temple: { id: string } }) => r.temple.id), ['syn-temple-c']);
  const state = await ok(req('/v1/ministry/amenities', p.state), 200);
  assert.ok(state.rows.length >= 2);
  const detail = await ok(req('/v1/ministry/amenities/temple?id=syn-temple-a', p.ministry1), 200);
  const text = JSON.stringify([m1, detail]);
  for (const secret of [d.deposit.token, d.checkCode, 'Shastri', '9000022222', 'demo-amenity-attendant', 'demo-barber']) assert.ok(!text.includes(secret), 'Ministry view leaks ' + secret);
  // Another district's temple: refused and evidenced.
  assert.equal((await req('/v1/ministry/amenities/temple?id=syn-temple-a', p.ministry2)).status, 403);
  // Ministry cannot act on temple records.
  assert.equal((await req('/v1/amenities/points/status', p.ministry1, { point: a.id, status: 'closed', reason: 'Ministry tries' })).status, 403);
  assert.equal((await req('/v1/amenities', p.ministry1)).status, 403);
});

test('module gating: points can be set up before activation; nothing operates until the Ministry activates the module; suspension stops new work but allows returns', async () => {
  const x = await amenitiesWorld({ activate: ['b'] });
  const { p, ok, req, w } = x;
  const pt = await x.point({ capacity: 5 }, 'a', false);
  assert.equal(pt.status, 'closed');
  const opening = await req('/v1/amenities/points/status', p.supervisor.a, { point: pt.id, status: 'open', reason: 'Opening now' });
  assert.equal(opening.status, 409);
  assert.match(refusalOf(opening), /module/);
  // Not active: the public page says closed.
  const pub = (await x.h.request('/v1/public/temples/' + w.code('a') + '/amenities', '')).json();
  assert.equal(pub.open, false);
  // Temple B: active; then suspended by two Ministry people: deposits stop, returns continue.
  const b = await x.point({ capacity: 5 }, 'b');
  await ok(x.charge(b, p.attendant.b), 200);
  const d = await x.deposited(b, p.attendant.b);
  await w.setModule('b', 'amenities', 'suspended');
  const refused = await x.deposit(b, p.attendant.b);
  assert.equal(refused.status, 409);
  await ok(x.reclaim(d.deposit.token, d.checkCode, p.attendant.b), 200);
});
