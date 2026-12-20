// Cleanliness and sanitation (module 12): the Executive Officer's own requests need no second person (Shashi, 2026-12-20). A checklist or a contractor
// engagement drafted by the EO is approved at once and the record says so ("Approved automatically: requested by the Executive Officer"); it shows on the
// item page and in the lists, and it is never a pending decision or a bell item for anyone. Requests of anyone else still wait for the named approver,
// and a requester who also holds the approving job still cannot decide their own request.
import assert from 'node:assert/strict';
import test from 'node:test';
import { opsWorld } from './sanitation-ops-world.ts';

const mark = /Approved automatically: requested by the Executive Officer/;
const open = (x: Awaited<ReturnType<typeof opsWorld>>) => async (path: string, cookie: string) => { const r = await x.h.request(path, cookie); assert.equal(r.status, 200, path); return r.text; };

test('checklist: the EO\'s own draft is approved at once and marked; a sanitation administrator\'s draft still waits for the approver', async () => {
  const x = await opsWorld();
  const { h, w, ok } = x, page = open(x);
  const items = 'Floor swept; photo\nDrains clear; critical';
  // EO draft: approved, marked, nobody has anything to decide.
  const eo = (await ok(h.request('/v1/sanitation/checklists', x.officer.a, { requestKey: w.next('chk'), code: 'EOCHK', title: 'EO checklist', items, reason: 'The EO writes it' }), 201)).checklist;
  assert.equal(eo.status, 'approved');
  assert.equal(eo.decision.auto, true); assert.match(eo.decision.note, mark); assert.equal(eo.decision.by, eo.draftedBy);
  assert.equal((await h.request('/v1/sanitation/checklists/decide', x.approver.a, { checklist: eo.id, decision: 'approve', note: 'Again (synthetic)' })).json().error, 'checklist_already_decided');
  const eoPage = await page('/temple/sanitation/checklists/' + eo.id, x.officer.a);
  assert.match(eoPage, /data-auto-approved/); assert.match(eoPage, mark); assert.doesNotMatch(eoPage, /sanitation-checklist-decide/);
  assert.match(await page('/temple/sanitation/checklists', x.officer.a), /data-auto-approved/);
  // An area can take rounds on it at once.
  const area = await x.area('a', { checklistCode: 'EOCHK' });
  assert.equal((await x.schedule(area.id)).status, 201);
  // Another person's draft waits, is a decision for the approver, shows in the bell, and carries no mark.
  const other = (await ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'ADMCHK', title: 'Administrator checklist', items, reason: 'Written by the administrator' }), 201)).checklist;
  assert.equal(other.status, 'pending'); assert.equal(other.decision, undefined);
  assert.match(await page('/temple/sanitation/checklists/' + other.id, x.approver.a), /sanitation-checklist-decide/);
  const bell = (await h.bell(x.approver.a)).filter(i => /checklist/i.test(i.label));
  assert.deepEqual(bell.map(i => i.href), ['/temple/sanitation/checklists/' + other.id], 'the bell lists the administrator\'s draft only, not the EO\'s');
  assert.doesNotMatch(await page('/temple/sanitation/decisions', x.approver.a), new RegExp(eo.id));
  // The same-person rule is unchanged: a drafter who also holds the approving job cannot decide their own draft.
  assert.equal((await h.request('/v1/sanitation/checklists/decide', x.selfDraftApprover, { checklist: other.id, decision: 'approve', note: 'My own (synthetic)' })).json().error, 'self_review_refused');
});

test('engagement: the EO\'s own engagement is active at once and marked; an administrator\'s engagement still waits and the crew cannot work before approval', async () => {
  const x = await opsWorld();
  const { h, w, ok } = x, page = open(x);
  await x.checklist('a');
  const a1 = await x.area('a'), a2 = await x.area('a');
  const body = (code: string, areas: string[]) => ({ requestKey: w.next('ctr'), code, vendorName: 'Synthetic Cleaning Services', vendorRef: x.crewVendorRef, areas, ratePerRoundMinor: 25000, validFrom: '2027-01-09', validTo: '2027-03-01', reason: 'Synthetic engagement' });
  const eo = (await ok(h.request('/v1/sanitation/contracts', x.officer.a, body(x.crewEngagementCode, [a1.id])), 201)).contract;
  assert.equal(eo.status, 'active'); assert.equal(eo.decision.auto, true); assert.match(eo.decision.note, mark);
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.approver.a, { contract: eo.id, decision: 'approve', note: 'Again (synthetic)' })).json().error, 'contract_already_decided');
  const eoPage = await page('/temple/sanitation/contracts/' + eo.id, x.officer.a);
  assert.match(eoPage, /data-auto-approved/); assert.match(eoPage, mark); assert.doesNotMatch(eoPage, /sanitation-contract-decide/);
  assert.deepEqual((await h.bell(x.approver.a)).filter(i => /contract/i.test(i.label)), [], 'nobody is asked to decide the EO\'s engagement');
  assert.doesNotMatch(await page('/temple/sanitation/decisions', x.approver.a), new RegExp(eo.id));
  // A second engagement by the administrator waits for the approver and the EO; the same-person rule holds.
  const other = (await ok(h.request('/v1/sanitation/contracts', x.drafter.a, { ...body('SYN-CREW-2', [a2.id]), vendorRef: 'SYN-VENDOR-2' }), 201)).contract;
  assert.equal(other.status, 'pending'); assert.equal(other.decision, undefined);
  assert.match(await page('/temple/sanitation/contracts/' + other.id, x.approver.a), /sanitation-contract-decide/);
  assert.ok((await h.bell(x.approver.a)).some(i => /contract/i.test(i.label)));
  assert.equal((await h.request('/v1/sanitation/contracts/decide', x.selfDraftApprover, { contract: other.id, decision: 'approve', note: 'My own (synthetic)' })).json().error, 'self_review_refused');
});

test('invoice: the EO does not record contractor bills, so there is no EO request to approve automatically; the accountant\'s bill waits for the named approvers', async () => {
  const x = await opsWorld();
  const { h } = x;
  const r = await h.request('/v1/sanitation/invoices', x.officer.a, { requestKey: x.w.next('inv'), contract: '00000000-0000-4000-8000-000000000000', vendorInvoiceRef: 'EO-1', amountMinor: 25000 });
  assert.equal(r.status, 403, 'only the accountant records a bill');
});
