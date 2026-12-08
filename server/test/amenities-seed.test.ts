// The opt-in local pilgrim amenities demo seed (never in production): runs through the real services (module activation by two Ministry people, AM
// rules as labelled synthetic fixtures, fees approved by a different person, deposits under custody, barbers, parking, a vehicle service, routes).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAmenityAttendant, demoAmenitySupervisor, demoApprover, demoLogin, demoParkingAttendant } from '../dev/demo.ts';
import { harness } from './demo-harness.ts';

test('amenities seed: points of every kind at temple A with fees, deposits, barbers, parking, a service and routes; a footwear stand at B; rules are synthetic fixtures', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_AMENITIES_SEED: 'local' } });
  const officerA = await h.signIn(demoLogin, 'executive-officer@temple-a'), officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
  const a = (await h.request('/v1/amenities', officerA)).json(), b = (await h.request('/v1/amenities', officerB)).json();
  assert.equal(a.moduleState, 'active'); assert.equal(b.moduleState, 'active');
  assert.deepEqual(a.points.map((p: { code: string }) => p.code).sort(), ['BG-A1', 'CL-A1', 'FW-A1', 'PH-A1', 'PK-A1', 'RH-A1', 'TN-A1', 'VS-A1']);
  assert.deepEqual(b.points.map((p: { code: string }) => p.code), ['FW-B1']);
  assert.ok(a.points.every((p: { status: string }) => p.status === 'open'));
  assert.ok(Object.values(a.sources as Record<string, { state: string }>).every(s => s.state === 'approved-synthetic-fixture'), 'AM-1 … AM-12 are labelled synthetic fixtures');
  assert.equal(a.productionReady, false);
  const byCode = (code: string) => a.points.find((p: { code: string }) => p.code === code);
  assert.equal(byCode('FW-A1').held, 3);
  assert.equal(byCode('FW-A1').custodian.personId, demoAmenityAttendant);
  assert.ok(byCode('FW-A1').feeProposal, 'a fee proposal awaits approval');
  const cloak = (await h.request('/v1/amenities/point?id=' + byCode('CL-A1').id, officerA)).json();
  assert.equal(cloak.raw.fees[0].approvedBy, demoApprover);
  assert.notEqual(cloak.raw.fees[0].approvedBy, cloak.raw.fees[0].proposedBy);
  assert.equal(byCode('PK-A1').occupancy, 2);
  assert.equal(a.services[0].status, 'active');
  assert.deepEqual(a.routes.map((r: { code: string; status: string }) => r.code + ':' + r.status).sort(), ['PADA-1:published', 'SHUTTLE-RLY:draft']);
  // The counter personas work at their stations; temple B sees nothing of A.
  assert.equal((await h.request('/v1/amenities', await h.signIn(demoAmenityAttendant, 'cashier@temple-a'))).json().mode, 'counter');
  assert.equal((await h.request('/v1/amenities', await h.signIn(demoParkingAttendant, 'cashier@temple-a'))).json().points.length, 2);
  assert.equal((await h.request('/v1/amenities', await h.signIn(demoAmenitySupervisor, 'module-supervisor@temple-a'))).json().mode, 'temple');
  assert.equal((await h.request('/v1/amenities/point?id=' + byCode('FW-A1').id, officerB)).status, 403);
  const ministry = (await h.request('/v1/ministry/amenities', await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'))).json();
  assert.equal(ministry.rows.find((r: { temple: { id: string } }) => r.temple.id === 'syn-temple-a').held, 5);
  const pub = (await h.request('/v1/public/temples/' + h.registryStore.temples.get('syn-temple-a')!.registryCode + '/amenities', '')).json();
  assert.equal(pub.open, true);
  assert.deepEqual(pub.routes.map((r: { code: string }) => r.code), ['PADA-1']);
});
