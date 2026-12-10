// Pre-GCP batch 11: integration gaps left after Batches 3-7 merged. (1) The module catalogue lists estate, procurement and maintenance dated
// commitments; (2) a stayed court order holds estate properties and leases (M17-02, GA-4) while rent demands continue; (3) officer replacement
// (M01-01, IA-1) moves assigned devotee grievances to the successor. Clock 2027-01-10 10:00 IST (test/hospitality-world.ts); synthetic data only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { demoAccessAdmin, demoCleaner, demoGovSecretariat, demoGrantApprover, demoGrievanceOfficer, demoHelpdesk } from '../dev/demo.ts';
import { identityLifecycleDefaults } from '../src/identity-lifecycle-policy.ts';
import { commitments } from '../src/module-catalogue.ts';
import { lifecycleWorld } from './estate-world.ts';
import { hospitalityWorld } from './hospitality-world.ts';

test('batch 11: catalogue commitments list lease rent due, open auctions, approved indents and orders, payable invoices and contractor bills', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease({ startMonth: '2027-01', termMonths: '6' });
  const p = await x.property();
  const auction = (await w.ok(x.post('/v1/estate/auctions', x.clerk.a, { property: p.id, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' }))).record;
  const estate = await commitments(h.hospitalityStore, 'syn-temple-a', 'estate', w.today);
  assert.deepEqual(estate.map(c => c.kind).sort(), ['lease_auction', 'lease_rent_due']);
  assert.equal(estate.find(c => c.kind === 'lease_rent_due')!.id, l.id);
  assert.equal(estate.find(c => c.kind === 'lease_auction')!.day, '2027-01-20');
  assert.equal(estate.find(c => c.kind === 'lease_auction')!.id, auction.id);
  assert.equal((await commitments(h.hospitalityStore, 'syn-temple-b', 'estate', w.today)).length, 0, 'temple B holds none of A\'s commitments');
  // A window ending before the lease's first due day after today holds no rent due.
  assert.equal((await commitments(h.hospitalityStore, 'syn-temple-a', 'estate', '2028-01-01')).filter(c => c.kind === 'lease_rent_due').length, 0, 'no rent due after the lease ends');

  // Procurement and maintenance: synthetic fixture records (the full flows are covered by the Batch 4 tests).
  const base = { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', version: 1, history: [], synthetic: true };
  const indentId = randomUUID();
  await h.hospitalityStore.transact(async tx => {
    await tx.insert('procIndents', { ...base, id: indentId, number: 'SYN/IND/000001', seq: 1, requestKey: 'k1', fingerprint: 'f', purpose: 'Synthetic', requiredBy: '2027-01-25', budgetId: 'b', budgetHead: 'h', lines: [], estimateMinor: 1, status: 'ordered', raisedBy: 'x', raisedAt: '2027-01-02T00:00:00.000Z' } as never);
    await tx.insert('procIndents', { ...base, id: randomUUID(), number: 'SYN/IND/000002', seq: 2, requestKey: 'k2', fingerprint: 'f', purpose: 'Synthetic', requiredBy: '2027-01-05', budgetId: 'b', budgetHead: 'h', lines: [], estimateMinor: 1, status: 'approved', raisedBy: 'x', raisedAt: '2027-01-02T00:00:00.000Z' } as never);
    await tx.insert('procOrders', { ...base, id: randomUUID(), number: 'SYN/PO/000001', seq: 1, requestKey: 'k3', fingerprint: 'f', indentId, indentNumber: 'SYN/IND/000001', budgetId: 'b', budgetHead: 'h', vendorId: 'v', vendorName: 'Synthetic vendor', vendorRef: 'V1',
      source: { kind: 'quotes', quoteId: 'q', quotes: 3, lowest: true }, lines: [], netMinor: 1, taxMinor: 0, grossMinor: 1, status: 'approved', preparedBy: 'x', preparedAt: '2027-01-03T00:00:00.000Z', invoicedMinor: 0, paidMinor: 0 } as never);
    await tx.insert('procInvoices', { ...base, id: randomUUID(), number: 'SYN/INV/000001', seq: 1, requestKey: 'k4', fingerprint: 'f', orderId: 'o', orderNumber: 'SYN/PO/000001', vendorId: 'v', vendorName: 'Synthetic vendor', vendorInvoiceRef: 'VI-1', invoiceDay: '2027-01-08',
      lines: [], netMinor: 1, taxMinor: 0, grossMinor: 1, tdsMinor: 0, payableMinor: 1, exceptions: [], status: 'approved', recordedBy: 'x', recordedAt: '2027-01-08T00:00:00.000Z' } as never);
    await tx.insert('procInvoices', { ...base, id: randomUUID(), number: 'SYN/INV/000002', seq: 2, requestKey: 'k5', fingerprint: 'f', orderId: 'o', orderNumber: 'SYN/PO/000001', vendorId: 'v', vendorName: 'Synthetic vendor', vendorInvoiceRef: 'VI-2', invoiceDay: '2027-01-08',
      lines: [], netMinor: 1, taxMinor: 0, grossMinor: 1, tdsMinor: 0, payableMinor: 1, exceptions: [], status: 'paid', recordedBy: 'x', recordedAt: '2027-01-08T00:00:00.000Z' } as never);
    await tx.insert('maintBills', { ...base, id: randomUUID(), number: 'SYN/MB/000001', seq: 1, requestKey: 'k6', fingerprint: 'f', workOrderId: 'w', workOrderNumber: 'SYN/WO/1', assetNumber: 'SYN/AST/1', vendor: 'Synthetic contractor', vendorInvoiceRef: 'MB-1',
      labourMinor: 1, materialsMinor: 0, netMinor: 1, taxMinor: 0, tdsMinor: 0, payableMinor: 1, reworks: 0, status: 'verified', submittedBy: 'x', submittedAt: '2027-01-09T05:00:00.000Z' } as never);
  });
  const proc = await commitments(h.hospitalityStore, 'syn-temple-a', 'procurement', w.today);
  assert.deepEqual(proc.map(c => c.kind + ':' + c.number + ':' + c.day), ['indent_to_order:SYN/IND/000002:2027-01-10', 'invoice_payable:SYN/INV/000001:2027-01-10', 'purchase_order:SYN/PO/000001:2027-01-25'],
    'past-dated open items count from today; ordered indents and paid invoices do not');
  assert.deepEqual((await commitments(h.hospitalityStore, 'syn-temple-a', 'maintenance', w.today)).map(c => c.kind), ['contractor_bill']);
  // The catalogue the executive officer sees counts them.
  const cat = await w.ok(h.request('/v1/modules/catalogue', w.officer.a), 200);
  const count = (m: string) => cat.modules.find((x: { module: string }) => x.module === m)?.commitments;
  assert.equal(count('procurement'), 3); assert.equal(count('maintenance'), 1); assert.equal(count('estate'), 2);
});

async function heldWorld() {
  const x = await lifecycleWorld();
  const { w, h } = x;
  // Governance (court orders) at temple A as well.
  const proposed = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple('a'), module: 'governance', state: 'active', reason: 'Synthetic module change' });
  assert.equal(proposed.status, 201, proposed.text);
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  w.minute();
  const secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
  const order = async (links: [string, string][]) => {
    const o = (await w.ok(h.request('/v1/governance/court-orders', secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic District Court', courtCaseNumber: 'OS ' + w.next('n').slice(-4) + '/2026', kind: 'interim',
      orderDate: w.today, parties: 'Synthetic lessee v. Temple', summary: 'Synthetic order concerning temple shop premises.' }))).order;
    for (const [kind, ref] of links) await w.ok(h.request('/v1/governance/court-orders/link', secretariat, { order: o.id, kind, ref }), 200);
    return o;
  };
  const change = (o: string, to: 'stayed' | 'in-force') => w.ok(h.request('/v1/governance/court-orders/change', secretariat, { requestKey: w.next('st'), order: o, to, laterOrderRef: 'IA ' + w.next('ia').slice(-3) + '/2027', laterOrderDate: w.today, note: 'Synthetic ' + to }), 200);
  return { ...x, secretariat, order, change };
}

test('batch 11 (M17-02, GA-4): a stayed order holds a lease and a property in the estate module; rent demands continue; lifting the stay releases them', async () => {
  const x = await heldWorld();
  const { w, h } = x;
  const { l } = await x.lease({ startMonth: '2026-12', termMonths: '12' });
  const vacant = await x.property();
  const o = await x.order([['lease', l.number], ['property', vacant.number]]);
  const closure = () => x.post('/v1/estate/closures', x.clerk.a, { lease: l.id, kind: 'surrender', lastMonth: '2027-03', reason: 'Synthetic surrender by the lessee' });
  const revision = () => x.post('/v1/estate/revisions', x.clerk.a, { lease: l.id, rent: '4600', fromMonth: '2027-04', reason: 'Synthetic market revision' });
  const auction = () => x.post('/v1/estate/auctions', x.clerk.a, { property: vacant.id, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' });
  const lease = () => x.post('/v1/estate/leases', x.clerk.a, { property: vacant.id, lesseeName: 'Synthetic New Lessee', lesseeKind: 'individual', purpose: 'Tea stall', rent: '3000', startMonth: '2027-02', termMonths: '11', dueDay: '5' });
  // In force but not stayed: nothing is held (a closure is requested; its decision comes under the stay below).
  const req = await closure();
  assert.equal(req.status, 201, req.text);
  await x.change(o.id, 'stayed');
  for (const [name, call] of [['revision', revision], ['auction', auction], ['lease', lease]] as const) {
    const r = await call();
    assert.equal(r.status, 409, name + ' ' + r.text); assert.equal(r.json().error, 'held_by_court_order', name);
  }
  // A decision that would change the held lease is refused too; a rejection is allowed (it changes nothing).
  const approve = await h.request('/v1/estate/closures/decide', x.approver.a, { closure: req.json().closure.id, decision: 'approve', reason: 'Synthetic approval' });
  assert.equal(approve.json().error, 'held_by_court_order', approve.text);
  await w.ok(h.request('/v1/estate/closures/decide', x.approver.a, { closure: req.json().closure.id, decision: 'reject', reason: 'Held by the court' }), 200);
  const again = await closure();
  assert.equal(again.json().error, 'held_by_court_order', 'a new closure request is held as well');
  // Status quo: the month's rent is still demanded.
  assert.equal((await x.demand(l.id, '2027-01')).period, '2027-01');
  // Evidence names the order; the governance view shows where each hold is enforced.
  const ev = (await x.events()).filter(e => e.reason === 'held_by_court_order');
  assert.equal(ev.length, 5); assert.ok(ev.every(e => e.detail?.courtOrder === o.number));
  const view = await w.ok(h.request('/v1/governance-automation', x.accountant), 200);
  assert.deepEqual(view.holds.map((y: { kind: string; enforcedBy: string }) => y.kind + ':' + y.enforcedBy.split(':')[0]).sort(), ['lease:Estate', 'property:Estate']);
  // Temple B is unaffected by A's order (its own property is not held).
  const bProp = await x.property({}, x.clerk.b);
  assert.equal((await x.post('/v1/estate/auctions', x.clerk.b, { property: bProp.id, reserveRent: '5000', startMonth: '2027-02', termMonths: '11', closesOn: '2027-01-20', purpose: 'Pooja articles shop' })).status, 201);
  // Stay lifted: the lease and property move again.
  await x.change(o.id, 'in-force');
  assert.equal((await closure()).status, 201);
  assert.equal((await auction()).status, 201);
});

test('batch 11 (M01-01, IA-1): an officer replacement moves assigned grievances to the successor, who answers them; an appeal excluding the successor stays manual', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  const proposed = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple('a'), module: 'grievances', state: 'active', reason: 'Synthetic module change' });
  await w.ok(h.request('/v1/hospitality/module/decide', w.approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  w.minute();
  const desk = await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a');
  const admin = await h.signIn(demoAccessAdmin, 'access-administrator@temple-a');
  const grant = await h.signIn(demoGrantApprover, 'grant-approver@temple-a');
  w.minute();
  assert.ok(identityLifecycleDefaults.reassignKinds.includes('grievances'));
  const open = async (text: string) => {
    const c = (await w.ok(h.request('/v1/grievances/cases', desk, { requestKey: w.next('grv'), channel: 'help-desk', language: 'en', category: 'cleanliness', description: text }))).case;
    const d = (await w.ok(h.request('/v1/grievances/case?id=' + c.id, desk), 200)).case;
    await w.ok(h.request('/v1/grievances/cases/assign', desk, { case: c.id, version: d.version, category: d.category, priority: 'normal', assignee: demoGrievanceOfficer + '|grievance-officer@temple-a' }), 200);
    return c;
  };
  const moved = await open('Washrooms near the north gate were not cleaned during the evening rush.');
  const appeal = await open('Drinking water tap at the queue complex was dry for most of the morning.');
  // Synthetic fixture: the second case is an appeal that excludes the successor (as after an appeal against that officer).
  await h.hospitalityStore.transact(async tx => { const c = (await tx.get('grievances', appeal.id))!; await tx.update('grievances', c.id, { version: c.version }, { excludedOfficers: [demoCleaner] }); });
  const s = (await w.ok(h.request('/v1/identity/successions', admin, { requestKey: w.next('suc'), outgoing: demoGrievanceOfficer, assignment: 'grievance-officer@temple-a', incoming: demoCleaner, kind: 'staff_transfer',
    effectiveOn: w.today, orderReference: 'SYN-GO-TRF-011', reason: 'Synthetic transfer of the grievance officer to the district office' }), 201)).succession;
  assert.equal(s.pendingAtProposal, 2);
  await w.ok(h.request('/v1/identity/successions/decide', grant, { succession: s.id, decision: 'approve', note: 'Order checked' }), 200);
  const applied = (await w.ok(h.request('/v1/identity/successions/apply', admin, { succession: s.id }), 200)).succession;
  assert.deepEqual(applied.applied.moved, { grievances: 1 });
  assert.deepEqual(applied.manual.map((m: { reason: string; number: string }) => m.reason + ':' + m.number), ['appeal_needs_different_officer:' + appeal.number]);
  const c = (await h.hospitalityStore.get('grievances', moved.id))!;
  assert.equal(c.assignee!.personId, demoCleaner);
  assert.equal(c.assignee!.assignmentId, applied.applied.successorAssignmentId);
  assert.equal(c.previousAssignees.at(-1)!.personId, demoGrievanceOfficer);
  assert.equal(c.history.at(-1)!.action, 'reassigned');
  // The successor answers under the successor assignment; the outgoing officer can no longer sign in to that office.
  h.resetSessions(); w.minute();
  const successor = await h.signIn(demoCleaner, applied.applied.successorAssignmentId);
  const answered = await h.request('/v1/grievances/cases/respond', successor, { case: moved.id, version: c.version, requestKey: w.next('grs'), text: 'Thank you. The washrooms are now cleaned every hour during the evening rush.' });
  assert.equal(answered.status, 200, answered.text);
  await assert.rejects(h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-a'));
});
