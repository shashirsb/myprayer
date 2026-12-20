// EO approvals are visible (2026-12-20): for every approval a worker or administrator can raise, the Executive Officer of an EO-final temple finds
// the Approve/Decline control on the item page, the item in the module's own page and in the approval bell, and the counts agree.
// Amounts are above the ₹50,000 that every synthetic approver used to be limited to: the laptop EO saw nothing for a ₹1,00,000 monthly rent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian } from '../dev/demo.ts';
import { eoWorld } from './eo-world.ts';

test('Property and leases: a lease with a high rent waits in the EO\'s page, bell and item page, and the EO can approve it', async () => {
  const w = await eoWorld({ activate: { accommodation: [], prasada: [], estate: ['a', 'b'] } });
  const { h, ok, eo } = w;
  w.minute();
  const clerk = await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a');
  const property = (await ok(h.request('/v1/estate/properties', clerk, { requestKey: w.next('prp'), reference: 'SYN-PK-1', name: 'Temple ground - parking lot', kind: 'vacant-land', location: 'Outside the east gate' }))).property;
  const lease = (await ok(h.request('/v1/estate/leases', clerk, { property: property.id, requestKey: w.next('lse'), lesseeName: 'SR Enterprise', lesseeKind: 'organisation', purpose: 'parking',
    rent: '100000', startMonth: '2027-01', termMonths: '11', dueDay: '5' }))).lease;
  assert.equal(lease.rentMinor, 10_000_000);
  const view = (await h.request('/v1/estate/lease?id=' + lease.id, eo)).json();
  assert.equal(view.can.decide, true, 'the EO may decide a lease above ₹50,000');
  const item = await h.request('/temple/estate/leases/' + lease.id, eo);
  assert.match(item.text, /data-estate-decision/, 'Approve and Decline are on the lease page');
  const bell = (await w.bell()).filter(x => x.href.includes(lease.id));
  assert.equal(bell.length, 1, 'the bell lists the lease');
  const today = await h.request('/temple/estate', eo);
  assert.match(today.text, /SR Enterprise/);
  assert.equal((await w.work()).approvals.filter(x => x.href.includes(lease.id)).length, 1);
  await ok(h.request('/v1/estate/leases/decide', eo, { lease: lease.id, decision: 'approve', reason: 'Approved by the EO' }), 200);
  assert.equal((await w.bell()).filter(x => x.href.includes(lease.id)).length, 0, 'decided, so gone from the bell');
});
