// Temple asset register and maintenance (module 8): register → custody → independent verification with evidence → fault → work order assigned
// to a contractor → repair with evidence → sign-off by a different authorised person → closed; separation of duties on the server, temple
// isolation, assigned-work-only access for contractors, Ministry oversight by jurisdiction, private evidence, retries and concurrency, and
// the audit trail (allowed and refused) linked by record and forwarded to the reporting mart.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoAssetValuer, demoContractor, demoLogin, demoMaintenanceSupervisor, demoSecondContractor, demoSecondCustodian, demoWorksCertifier } from '../dev/demo.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

async function assetsWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  w.minute();
  const clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  const verifier = await h.signIn(demoSecondCustodian, 'asset-custodian@temple-a');
  const valuer = await h.signIn(demoAssetValuer, 'asset-valuer@temple-a');
  const supervisor = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  const otherContractor = await h.signIn(demoSecondContractor, 'works-contractor@temple-a');
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  const selfVerifier = await h.signIn(demoLogin, 'asset-custodian@temple-a');      // the person who will be the custodian (demo-operator)
  const worker = await h.signIn(demoLogin, 'maintenance-worker@temple-a');        // temple maintenance staff (same person)
  w.minute();
  const selfCertifier = await h.signIn(demoLogin, 'works-certifier@temple-a');     // also demo-operator
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  const finance = w.ministryFinance;
  const custodianId = 'demo-operator';
  const register = (fields: Record<string, unknown> = {}, who = clerk.a) => h.request('/v1/assets/register', who, { requestKey: w.next('ast'), name: 'Kitchen refrigerator',
    category: 'kitchen-equipment', location: 'Main kitchen, east wall', condition: 'good', make: 'Synthetic Cool 450L', serialNumber: 'SYN-FR-' + w.next('s').slice(-6), ...fields });
  const custody = (asset: string, custodian = custodianId, who = clerk.a) => h.request('/v1/assets/custody', who, { asset, custodian, reason: 'Kitchen lead uses it daily' });
  const verify = (asset: string, fields: Record<string, unknown> = {}, who = verifier) => h.request('/v1/assets/verify', who, { asset, requestKey: w.next('ver'), outcome: 'verified',
    conditionObserved: 'good', note: '', ...fields });
  const photo = (q: string, who: string, seed = 1) => h.raw('/v1/assets/evidence?' + q, who, jpeg(seed));
  const fault = (asset: string, fields: Record<string, unknown> = {}, who = w.kitchen) => h.request('/v1/assets/faults', who, { asset, requestKey: w.next('wo'),
    description: 'Not cooling below 10 degrees since morning', severity: 'high', ...fields });
  const assign = (workOrder: string, personId: string, assignmentId: string, who = supervisor) => h.request('/v1/assets/work-orders/assign', who, { workOrder, assignee: personId + '|' + assignmentId });
  const repair = (workOrder: string, who = contractor, fields: Record<string, unknown> = {}) => h.request('/v1/assets/work-orders/repair', who, { workOrder,
    summary: 'Replaced the thermostat and recharged the gas', conditionAfter: 'good', ...fields });
  const signOff = (workOrder: string, decision = 'approve', who = certifier) => h.request('/v1/assets/work-orders/sign-off', who, { workOrder, decision, note: 'Checked: cooling to 4 degrees' });
  const events = async () => (await h.events()).filter(e => e.action.startsWith('assets.'));
  // A registered asset in the custody of demo-operator.
  const inCustody = async (fields: Record<string, unknown> = {}) => {
    const asset = (await w.ok(register(fields))).asset;
    await w.ok(custody(asset.id), 200);
    return asset;
  };
  return { w, h, clerk, verifier, valuer, supervisor, contractor, otherContractor, certifier, selfVerifier, worker, selfCertifier, ministry1, ministry2, finance, custodianId,
    register, custody, verify, photo, fault, assign, repair, signOff, events, inCustody };
}

test('asset journey: register, custody, independent verification, fault, contractor repair with evidence, independent sign-off and the linked audit trail', async () => {
  const x = await assetsWorld();
  const { w, h } = x;
  // 1. Register: permanent temple-scoped number.
  const asset = (await w.ok(x.register({ requestKey: 'ast-fixed-key-0001' }))).asset;
  assert.match(asset.number, new RegExp('^' + w.code('a').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/AST/000001$'));
  assert.equal(asset.verification.status, 'unverified');
  // 2. Custody: the clerk cannot make themselves custodian; a contractor is not eligible; demo-operator is.
  assert.equal((await x.custody(asset.id, 'demo-asset-custodian')).json().error, 'self_custody_refused');
  assert.equal((await x.custody(asset.id, 'demo-contractor')).json().error, 'custodian_not_eligible');
  const held = (await w.ok(x.custody(asset.id), 200)).asset;
  assert.equal(held.custodian.personId, x.custodianId); assert.equal(held.custodian.assignedBy, 'demo-asset-custodian');
  // 3. Verification: the custodian and the registrar are refused; without photo or reason it is refused; the second custodian verifies with a photo.
  const self = await x.verify(asset.id, { note: 'I can see it in the kitchen' }, x.selfVerifier);
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_verification_refused');
  const registrar = await x.verify(asset.id, { note: 'I can see it in the kitchen' }, x.clerk.a);
  assert.equal(registrar.status, 403); assert.equal(registrar.json().error, 'verifier_not_independent');
  assert.equal((await x.photo('purpose=verification&asset=' + asset.id, x.selfVerifier)).json().error, 'self_verification_refused');
  assert.equal((await x.verify(asset.id)).json().error, 'evidence_or_reason_required');
  const up = await x.photo('purpose=verification&asset=' + asset.id, x.verifier);
  assert.equal(up.status, 201, up.text);
  assert.equal((await x.photo('purpose=verification&asset=' + asset.id, x.verifier)).json().replayed, true, 'the same photo again is a replay');
  const verified = await w.ok(x.verify(asset.id));
  assert.equal(verified.verification.outcome, 'verified'); assert.deepEqual(verified.verification.evidenceIds, [up.json().evidence.id]);
  assert.equal(verified.verification.custodianAtTime, x.custodianId); assert.match(verified.verification.number, /\/VER\/000001$/);
  assert.equal(verified.asset.verification.status, 'verified');
  // 4. Fault with a photo by the kitchen lead: one open work order, asset under maintenance; a second fault is refused while it is open.
  const faultPhoto = await x.photo('purpose=fault&asset=' + asset.id, w.kitchen, 2);
  assert.equal(faultPhoto.status, 201, faultPhoto.text);
  const order = (await w.ok(x.fault(asset.id))).workOrder;
  assert.match(order.number, /\/WO\/000001$/); assert.equal(order.status, 'reported'); assert.deepEqual(order.fault.evidenceIds, [faultPhoto.json().evidence.id]);
  assert.equal(order.dueBy, w.day(3));
  assert.equal((await x.fault(asset.id)).json().error, 'fault_already_open');
  // 5. Assignment by the maintenance supervisor to the contractor (bound to its contracted work); the contractor sees only that order.
  assert.equal((await x.assign(order.id, 'demo-contractor', 'works-contractor@temple-a', x.contractor)).status, 403, 'a contractor cannot assign');
  assert.equal((await x.assign(order.id, 'demo-contractor', 'not-an-assignment')).json().error, 'assignee_not_eligible');
  const assigned = (await w.ok(x.assign(order.id, 'demo-contractor', 'works-contractor@temple-a'), 200)).workOrder;
  assert.equal(assigned.assignee.kind, 'contractor'); assert.equal(assigned.assignee.vendor, 'Synthetic Cooling Services'); assert.equal(assigned.assignee.workOrderRef, 'syn-wo-cooling@temple-a');
  const mine = await w.ok(h.request('/v1/assets', x.contractor), 200);
  assert.equal(mine.mode, 'assigned'); assert.deepEqual(mine.workOrders.map((o: { id: string }) => o.id), [order.id]); assert.equal(mine.assets.length, 0);
  assert.equal((await h.request('/v1/assets/asset?id=' + asset.id, x.contractor)).status, 403, 'a contractor never reads the register');
  const view = await w.ok(h.request('/v1/assets/work-order?id=' + order.id, x.contractor), 200);
  assert.equal(view.view, 'assignee'); assert.equal(view.asset.custodian, undefined); assert.equal(view.events, null);
  // The fault photo is visible to the assignee, private otherwise.
  assert.equal((await h.raw('/temple/assets/evidence/' + faultPhoto.json().evidence.id, x.contractor)).status, 200);
  // 6. Unassigned contractor: no list entry, no order, no photos, no repair.
  assert.deepEqual((await w.ok(h.request('/v1/assets', x.otherContractor), 200)).workOrders, []);
  assert.equal((await h.request('/v1/assets/work-order?id=' + order.id, x.otherContractor)).status, 403);
  assert.equal((await h.raw('/temple/assets/evidence/' + faultPhoto.json().evidence.id, x.otherContractor)).status, 403);
  assert.equal((await x.photo('purpose=repair&workOrder=' + order.id, x.otherContractor)).status, 403);
  assert.equal((await x.repair(order.id, x.otherContractor)).status, 403);
  // 7. Repair needs a photo; then recorded by the assignee.
  assert.equal((await x.repair(order.id)).json().error, 'repair_evidence_required');
  const repairPhoto = await x.photo('purpose=repair&workOrder=' + order.id, x.contractor, 3);
  assert.equal(repairPhoto.status, 201, repairPhoto.text);
  const repaired = (await w.ok(x.repair(order.id), 200)).workOrder;
  assert.equal(repaired.status, 'repaired'); assert.deepEqual(repaired.repair.evidenceIds, [repairPhoto.json().evidence.id]);
  assert.equal((await w.ok(x.repair(order.id), 200)).replayed, true, 'a retried repair is a replay');
  // 8. Sign-off: the contractor and the supervisor cannot; the certifier (authority instrument) closes it; the asset returns to service.
  assert.equal((await x.signOff(order.id, 'approve', x.contractor)).status, 403);
  assert.equal((await x.signOff(order.id, 'approve', x.supervisor)).status, 403);
  const closed = (await w.ok(x.signOff(order.id), 200)).workOrder;
  assert.equal(closed.status, 'closed'); assert.match(closed.signOff.authorityReference, /^SYN-AUTH-works-certifier/); assert.equal(closed.open, undefined);
  assert.equal((await x.signOff(order.id)).json().error, 'work_order_already_closed');
  const after = await w.ok(h.request('/v1/assets/asset?id=' + asset.id, x.clerk.a), 200);
  assert.equal(after.asset.status, 'in_service'); assert.equal(after.asset.openWorkOrderId, undefined);
  // After closing, the contractor's access to the order ends with the work (still assigned in history, no repair possible).
  assert.equal((await x.photo('purpose=repair&workOrder=' + order.id, x.contractor)).json().error, 'work_order_not_open_for_repair');
  // A new fault can be reported now.
  assert.equal((await x.fault(asset.id, { severity: 'normal', description: 'Door gasket torn at the bottom edge' })).status, 201);

  // 9. Audit trail: every step allowed and refused, linked by record; the asset drawer lists the chain for its records.
  const ev = await x.events();
  const allowed = (action: string, record: string) => ev.filter(e => e.action === action && e.outcome === 'allowed' && e.record === record);
  assert.equal(allowed('assets.asset.register', asset.id).length, 1);
  assert.equal(allowed('assets.custody.assign', asset.id).length, 1);
  assert.equal(allowed('assets.verification.record', verified.verification.id).length, 1);
  assert.equal(allowed('assets.fault.report', order.id).length, 1);
  assert.equal(allowed('assets.workorder.assign', order.id).length, 1);
  assert.equal(allowed('assets.repair.record', order.id).length, 2);
  assert.equal(allowed('assets.workorder.signoff.approve', order.id).length, 1);
  for (const [action, reason] of [['assets.custody.assign', 'self_custody_refused'], ['assets.verification.record', 'self_verification_refused'], ['assets.verification.record', 'verifier_not_independent'],
    ['assets.fault.report', 'fault_already_open'], ['assets.workorder.read', 'work_order_not_assigned'], ['assets.repair.record', 'repair_evidence_required'], ['assets.workorder.signoff', 'work_order_already_closed']]) {
    assert.ok(ev.some(e => e.action === action && e.outcome === 'denied' && e.reason === reason), action + ' ' + reason);
  }
  const signed = allowed('assets.workorder.signoff.approve', order.id)[0];
  assert.equal(signed.detail?.asset, asset.id); assert.equal(signed.detail?.repairedBy, 'demo-contractor');
  const drawer = await w.ok(h.request('/v1/assets/asset?id=' + asset.id, x.clerk.a), 200);
  const actions = new Set(drawer.events.map((e: { action: string }) => e.action));
  for (const a of ['assets.asset.register', 'assets.custody.assign', 'assets.verification.record', 'assets.evidence.attach', 'assets.fault.report', 'assets.workorder.assign', 'assets.repair.record', 'assets.workorder.signoff.approve']) assert.ok(actions.has(a), a);
  assert.ok(drawer.events.some((e: { outcome: string; reason: string }) => e.outcome === 'denied' && e.reason === 'self_verification_refused'));
  // No pixels or photo bytes in evidence; the reporting pipeline carries the same events.
  assert.ok(!JSON.stringify(ev).includes('/9j/'));
  const forwarded = await h.reporting.dev.forward();
  assert.equal(forwarded.pending, 0);
  const rows = await h.reporting.rows();
  for (const a of ['assets.asset.register', 'assets.workorder.signoff.approve', 'assets.repair.record']) assert.ok(rows.some(r => r.action === a), 'mart ' + a);
  assert.ok(rows.some(r => r.action === 'assets.verification.record' && r.outcome === 'denied'));
  // Pages render in the right drawer for the clerk, the contractor and the certifier.
  const page = await h.request('/temple/assets/items/' + asset.id, x.clerk.a);
  assert.equal(page.status, 200); assert.match(page.text, /data-asset-detail=/); assert.match(page.text, /data-asset-events/);
  const contractorPage = await h.request('/temple/assets', x.contractor);
  assert.equal(contractorPage.status, 200); assert.match(contractorPage.text, /data-assigned-only/); assert.doesNotMatch(contractorPage.text, /data-assets[ >]/);
});

test('separation of duties: self sign-off refused, rework returns the order to the assignee, reassignment ends the earlier assignee\'s access', async () => {
  const x = await assetsWorld();
  const { w, h } = x;
  const asset = await x.inCustody();
  // The valuer is an independent verifier too (reason only, no photo).
  assert.equal((await w.ok(x.verify(asset.id, { note: 'Seen in place, serial plate matches' }, x.valuer))).verification.evidenceIds.length, 0);
  const order = (await w.ok(x.fault(asset.id))).workOrder;
  // Assigned to temple maintenance staff (demo-operator, bound to its work reference); the supervisor cannot assign to themselves.
  assert.equal((await x.assign(order.id, 'demo-maintenance-supervisor', 'maintenance-supervisor@temple-a')).json().error, 'self_assignment_refused');
  assert.equal((await x.assign(order.id, 'demo-asset-custodian', 'asset-custodian@temple-a')).json().error, 'assignee_not_eligible');
  const assigned = (await w.ok(x.assign(order.id, 'demo-operator', 'maintenance-worker@temple-a'), 200)).workOrder;
  assert.equal(assigned.assignee.kind, 'staff');
  // The same person under another assignment (contractor binding) is not the assignee.
  const sameOtherRole = await h.signIn(demoLogin, 'works-contractor@temple-a');
  assert.equal((await x.repair(order.id, sameOtherRole)).status, 403);
  await w.ok(x.photo('purpose=repair&workOrder=' + order.id, x.worker, 5));
  await w.ok(x.repair(order.id, x.worker), 200);
  // demo-operator also holds the works certifier role: signing off their own repair is refused.
  const self = await x.signOff(order.id, 'approve', x.selfCertifier);
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_review_refused');
  // Rework: the certifier sends it back; the repair moves to history; the same assignee must record it again with a new photo.
  const back = (await w.ok(x.signOff(order.id, 'reject'), 200)).workOrder;
  assert.equal(back.status, 'assigned'); assert.equal(back.reworks.length, 1); assert.equal(back.repair, undefined);
  assert.equal((await x.repair(order.id, x.worker)).json().error, 'repair_evidence_required');
  // Reassignment to the contractor: the earlier assignee loses access immediately.
  await w.ok(x.assign(order.id, 'demo-contractor', 'works-contractor@temple-a'), 200);
  assert.equal((await h.request('/v1/assets/work-order?id=' + order.id, x.worker)).status, 403);
  assert.equal((await x.photo('purpose=repair&workOrder=' + order.id, x.worker, 6)).status, 403);
  await w.ok(x.photo('purpose=repair&workOrder=' + order.id, x.contractor, 7));
  await w.ok(x.repair(order.id), 200);
  // Only the current repairer and assignee are excluded from sign-off (MA-6): demo-operator, the earlier assignee whose repair was sent back,
  // is a different person from the contractor who did the accepted repair, so the sign-off succeeds.
  const closed = (await w.ok(x.signOff(order.id, 'approve', x.selfCertifier), 200)).workOrder;
  assert.equal(closed.status, 'closed'); assert.equal(closed.previousAssignees.length, 1);
});

test('temple isolation and Ministry oversight by jurisdiction: cross-temple reads and writes refused, evidence private, overdue work visible in scope only', async () => {
  const x = await assetsWorld();
  const { w, h } = x;
  const a = await x.inCustody();
  await w.ok(x.verify(a.id, { note: 'Seen in the kitchen, serial plate matches' }));
  const up = await w.ok(x.photo('purpose=fault&asset=' + a.id, w.kitchen, 9));
  const order = (await w.ok(x.fault(a.id, { severity: 'urgent' }))).workOrder;
  const b = (await w.ok(x.register({ name: 'Generator set', category: 'electrical', location: 'Generator shed' }, x.clerk.b))).asset;
  assert.match(b.number, new RegExp('/AST/000001$'), 'numbers are per temple');
  // Temple B staff: A's records are refused like missing ones, for reads and writes, and the refusal stays in B's own evidence.
  assert.equal((await h.request('/v1/assets/asset?id=' + a.id, x.clerk.b)).status, 403);
  assert.equal((await x.custody(a.id, 'demo-operator', x.clerk.b)).status, 403);
  assert.equal((await h.request('/v1/assets/work-order?id=' + order.id, x.clerk.b)).status, 403);
  assert.equal((await h.raw('/temple/assets/evidence/' + up.evidence.id, x.clerk.b)).status, 403);
  const listB = await w.ok(h.request('/v1/assets', x.clerk.b), 200);
  assert.deepEqual(listB.assets.map((r: { id: string }) => r.id), [b.id]);
  const cross = (await x.events()).filter(e => e.outcome === 'denied' && e.detail?.crossTenant === true);
  assert.ok(cross.length >= 3 && cross.every(e => e.institution === w.temple('b') && e.record === undefined), 'cross-temple refusals are evidenced in the actor\'s temple without the record');
  // A contractor of temple A cannot act on temple B (its binding and assignment are temple A's).
  const bOrder = (await w.ok(h.request('/v1/assets/faults', x.clerk.b, { asset: b.id, requestKey: w.next('wo'), description: 'Does not start on load', severity: 'normal' }))).workOrder;
  assert.equal((await x.repair(bOrder.id, x.contractor)).status, 403);

  // Ministry: district 1 sees temples A and B; district 2 does not see A; the finance reviewer has no asset oversight.
  w.h.advance(2 * 86_400_000);   // the urgent order (due in 1 day) is now overdue; sessions expire like real ones, so sign in again
  h.resetSessions();
  x.ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  x.ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  x.finance = await h.signIn(demoLogin, 'ministry-finance-reviewer@state');
  const m1 = await w.ok(h.request('/v1/ministry/assets', x.ministry1), 200);
  const rowA = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('a'));
  assert.ok(rowA && m1.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('b')));
  assert.equal(rowA.assets, 1); assert.equal(rowA.verified, 1); assert.equal(rowA.openOrders, 1); assert.equal(rowA.overdueOrders, 1);
  const drill = await w.ok(h.request('/v1/ministry/assets/temple?temple=' + w.temple('a'), x.ministry1), 200);
  assert.equal(drill.workOrders[0].overdue, true); assert.equal(drill.assets[0].verification, 'verified');
  assert.ok(!JSON.stringify(drill).includes('demo-operator'), 'no names in the Ministry drill-down');
  const m2 = await w.ok(h.request('/v1/ministry/assets', x.ministry2), 200);
  assert.ok(!m2.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a')));
  assert.equal((await h.request('/v1/ministry/assets/temple?temple=' + w.temple('a'), x.ministry2)).status, 403);
  assert.equal((await h.request('/v1/ministry/assets', x.finance)).status, 403);
  assert.equal((await h.raw('/temple/assets/evidence/' + up.evidence.id, x.ministry1)).status, 403, 'evidence photos are not served to the Ministry');
  assert.ok((await x.events()).some(e => e.action === 'assets.oversight.temple.read' && e.outcome === 'denied'));
  // Ministry pages.
  assert.equal((await h.request('/ministry/assets', x.ministry1)).status, 200);
  assert.match((await h.request('/ministry/assets/temples/' + w.temple('a'), x.ministry1)).text, /data-ministry-temple-orders/);
  assert.equal((await h.request('/ministry/assets/temples/' + w.temple('a'), x.ministry2)).status, 403);
});

test('retries and concurrency: idempotent register and verify, one open order per asset, single sign-off, stale custody form refused', async () => {
  const x = await assetsWorld();
  const { w, h } = x;
  // Concurrent duplicate registration (same key): one asset.
  const body = { requestKey: 'ast-race-key-0001', name: 'Grinder', category: 'kitchen-equipment', location: 'Kitchen', condition: 'good', serialNumber: 'SYN-GR-1' };
  const [r1, r2] = await Promise.all([h.request('/v1/assets/register', x.clerk.a, body), h.request('/v1/assets/register', x.clerk.a, body)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 201]);
  assert.equal(r1.json().asset.id, r2.json().asset.id);
  assert.equal((await h.request('/v1/assets/register', x.clerk.a, { ...body, name: 'Other grinder' })).json().error, 'request_key_reused');
  assert.equal((await h.request('/v1/assets/register', x.clerk.a, { ...body, requestKey: 'ast-race-key-0002' })).json().error, 'serial_number_taken');
  const asset = r1.json().asset;
  // Stale custody form (version changed meanwhile) is refused; the same assignment retried is a replay.
  await w.ok(x.custody(asset.id), 200);
  assert.equal((await x.custody(asset.id)).json().replayed, true);
  assert.equal((await h.request('/v1/assets/custody', x.clerk.a, { asset: asset.id, custodian: 'demo-second-custodian', reason: 'Handover', version: 1 })).json().error, 'asset_changed_meanwhile');
  // Verification retried with the same key: one verification.
  const key = { requestKey: 'ver-race-key-0001', note: 'Seen and working in the kitchen' };
  const [v1, v2] = await Promise.all([x.verify(asset.id, key), x.verify(asset.id, key)]);
  assert.deepEqual([v1.status, v2.status].sort(), [200, 201]);
  assert.equal(v1.json().verification.id, v2.json().verification.id);
  // Concurrent fault reports with different keys: exactly one open work order.
  const faults = await Promise.all([1, 2, 3].map(() => x.fault(asset.id)));
  assert.deepEqual(faults.map(f => f.status).sort(), [201, 409, 409]);
  const order = faults.find(f => f.status === 201)!.json().workOrder;
  assert.equal((await w.ok(h.request('/v1/assets', x.clerk.a), 200)).workOrders.filter((o: { status: string }) => o.status !== 'closed').length, 1);
  // Concurrent assignments of the same person: one change; concurrent sign-offs: one closes it.
  const [a1, a2] = await Promise.all([x.assign(order.id, 'demo-contractor', 'works-contractor@temple-a'), x.assign(order.id, 'demo-contractor', 'works-contractor@temple-a')]);
  assert.deepEqual([a1.status, a2.status], [200, 200]);
  assert.equal([a1.json().replayed, a2.json().replayed].filter(Boolean).length, 1);
  await w.ok(x.photo('purpose=repair&workOrder=' + order.id, x.contractor, 11));
  const [p1, p2] = await Promise.all([x.repair(order.id), x.repair(order.id)]);
  assert.deepEqual([p1.status, p2.status], [200, 200]);
  const [s1, s2] = await Promise.all([x.signOff(order.id), x.signOff(order.id)]);
  assert.deepEqual([s1.status, s2.status].sort(), [200, 409]);
  assert.equal([s1, s2].find(s => s.status === 409)!.json().error, 'work_order_already_closed');
  const final = await w.ok(h.request('/v1/assets/asset?id=' + asset.id, x.clerk.a), 200);
  assert.equal(final.asset.status, 'in_service');
  assert.equal((await x.events()).filter(e => e.action === 'assets.workorder.signoff.approve').length, 1);
  // Upload limits and invalid images are refused and evidenced.
  const bad = await h.raw('/v1/assets/evidence?purpose=fault&asset=' + asset.id, w.kitchen, Buffer.from('not an image'));
  assert.equal(bad.status, 415);
});
