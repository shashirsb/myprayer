// SH-02 (pre-GCP batch 2): one export receiver for the temple's journals, reversals and rejected batches. A posted entry is never edited: a
// reversal is a contra entry (debits and credits swapped), at most once per entry, by an adjustment approver who did not post the original, and
// it goes out with the next export. The destination may reject a batch on its content: the batch is recorded as rejected with an exception, the
// same key is not retried, and the entries go out again under a new key after correction. The amenity journal (demo codes) is exported only to the
// local sandbox. Synthetic data and the in-process sandbox only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoFinanceApprover, demoLogin } from '../dev/demo.ts';
import { trialBalance } from '../src/hospitality-accounts.ts';
import { amenitiesWorld } from './amenities-world.ts';

async function world() {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const desk = await x.point({ kind: 'vehicle', station: 'syn-parking-01', capacity: undefined });
  const sv = (await ok(req('/v1/amenities/services', p.officer.a, { point: desk.id, requestKey: x.w.next('avc'), code: 'VP1', name: 'Vahana pooja', description: 'Blessing of a new vehicle',
    vehicleClasses: 'car', durationMinutes: 20, dailyCapacity: 10, amount: '101', reason: 'Requested by devotees' }))).service;
  await ok(req('/v1/amenities/services/decide', p.approver.a, { service: sv.id, decision: 'approve', note: 'Synthetic approval' }), 200);
  let n = 0;
  const book = async () => (await ok(req('/v1/amenities/services/bookings', p.parking.a, { service: sv.id, requestKey: x.w.next('avb'), day: x.w.today, vehicleClass: 'car',
    plate: 'KA0' + (++n) + 'AB12' + (10 + n), devoteeName: 'Synthetic Devotee', payment: { mode: 'cash' } }))).booking;
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  const approver = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  const accounts = { cashOnHand: 'SYN-1100', settlementReceivable: 'SYN-1300', bank: 'SYN-1200', accommodationIncome: 'SYN-4100', prasadaIncome: 'SYN-4200',
    refundsPayable: 'SYN-2100', gatewayFees: 'SYN-5100', suspense: 'SYN-2900' };
  const map = (await ok(req('/v1/hospitality/accounts/maps', accountant, { accounts, destination: 'local-sandbox', reason: 'Synthetic chart for sandbox' }))).map;
  await ok(req('/v1/hospitality/accounts/maps/decide', approver, { map: map.id, decision: 'approve', reason: 'Sandbox chart approved' }), 200);
  const exportAmenity = (key: string) => req('/v1/hospitality/accounts/exports', accountant, { requestKey: key, journal: 'amenity' });
  const reverse = (entry: string, who = approver, reason = 'Fee keyed twice at the counter (synthetic)') => req('/v1/hospitality/accounts/reverse', who, { journal: 'amenity', entry, reason });
  const journal = () => h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 1000);
  const sandbox = (h as unknown as { accountsSandbox: { received: Map<string, { batch: { journal?: string; entries: { sourceKey: string }[] } }>; reject(n?: number): void; fail(n?: number): void } }).accountsSandbox;
  return { ...x, book, accountant, approver, exportAmenity, reverse, journal, sandbox };
}

test('amenity journal export, reversal of an exported entry, and the reversal exported once; the journal nets to zero for the reversed fee', async () => {
  const x = await world();
  const b1 = await x.book(), b2 = await x.book();
  const first = await x.exportAmenity('amx-key-000001');
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().export.status, first.json().export.journal, first.json().export.entryIds.length], ['sent', 'amenity', 2]);
  const [batch] = [...x.sandbox.received.values()].filter(r => r.batch.journal === 'amenity');
  assert.deepEqual(batch.batch.entries.map(e => e.sourceKey).sort(), ['amenity-fee|' + b1.id, 'amenity-fee|' + b2.id].sort());
  assert.equal((await x.exportAmenity('amx-key-000001')).json().replayed, true);
  const fee1 = (await x.journal()).find(e => e.sourceKey === 'amenity-fee|' + b1.id)!;
  // Refusals: the counter attendant who posted it, the accountant (no approval power), no reason, a malformed or other journal's entry.
  assert.equal((await x.reverse(fee1.id, x.p.parking.a)).status, 403);
  assert.equal((await x.reverse(fee1.id, x.accountant)).status, 403);
  assert.equal((await x.reverse(fee1.id, x.approver, 'no')).json().error, 'reason_required');
  assert.equal((await x.req('/v1/hospitality/accounts/reverse', x.approver, { journal: 'hospitality', entry: fee1.id, reason: 'Wrong journal (synthetic)' })).json().error, 'entry_not_found');
  // The approver reverses it: a contra entry, the original untouched (still exported); a second reversal replays; a reversal is not reversed.
  const rev = await x.reverse(fee1.id);
  assert.equal(rev.status, 201, rev.text);
  const contra = rev.json().entry;
  assert.deepEqual(contra.lines.map((l: { debitMinor: number; creditMinor: number }) => [l.debitMinor, l.creditMinor]), fee1.lines.map(l => [l.creditMinor, l.debitMinor]));
  assert.equal(contra.refs.reverses, fee1.id);
  assert.equal((await x.reverse(fee1.id)).json().replayed, true);
  assert.equal((await x.reverse(contra.id)).json().error, 'reversal_not_reversible');
  const after = await x.journal();
  assert.equal(after.find(e => e.id === fee1.id)!.exportId, first.json().export.id, 'the exported entry is not edited');
  assert.equal(trialBalance(after).balanced, true);
  assert.equal(trialBalance(after).rows.find(r => r.account === '4530-DEMO')!.balanceMinor, -10100, 'only the second fee remains as income');
  // The next export carries only the reversal.
  const second = await x.ok(x.exportAmenity('amx-key-000002'));
  assert.deepEqual(second.export.entryIds, [contra.id]);
  assert.equal((await x.exportAmenity('amx-key-000003')).json().error, 'nothing_to_export');
  // The hospitality journal export is unaffected by the amenity journal.
  assert.equal((await x.req('/v1/hospitality/accounts/exports', x.accountant, { requestKey: 'hsp-key-000001' })).json().error, 'nothing_to_export');
  const events = await x.h.events();
  assert.ok(events.some(e => e.action === 'hospitality.accounts.reverse' && e.outcome === 'allowed' && e.detail?.wasExported === true));
  assert.ok(events.some(e => e.action === 'hospitality.accounts.reverse' && e.outcome === 'denied' && e.reason === 'self_review_refused'));
});

test('rejected batch: recorded with an exception, not retried under the same key, entries stay unexported and go out once under a new key; a failed send retries', async () => {
  const x = await world();
  await x.book();
  x.sandbox.reject(1);
  const rejected = await x.exportAmenity('amx-key-000010');
  assert.equal(rejected.status, 201, rejected.text);
  assert.deepEqual([rejected.json().export.status, rejected.json().export.error], ['rejected', 'sandbox_rejected']);
  assert.ok((await x.journal()).every(e => !e.exportId));
  const exceptions = await x.h.hospitalityStore.find('exceptions', { institution: 'syn-temple-a' }, 100);
  assert.deepEqual(exceptions.map(e => [e.kind, e.status]), [['export_rejected', 'open']]);
  assert.equal((await x.exportAmenity('amx-key-000010')).json().error, 'export_rejected_use_new_key');
  // A temporary failure is different: the same key retries and sends once.
  x.sandbox.fail(1);
  const failed = await x.ok(x.exportAmenity('amx-key-000011'));
  assert.equal(failed.export.status, 'failed');
  const retried = await x.ok(x.exportAmenity('amx-key-000011'));
  assert.equal(retried.export.status, 'sent');
  assert.ok((await x.journal()).every(e => e.exportId === retried.export.id));
  assert.equal([...x.sandbox.received.values()].filter(r => r.batch.journal === 'amenity').length, 1, 'the sandbox holds one amenity batch');
  const events = await x.h.events();
  assert.ok(events.some(e => e.action === 'hospitality.accounts.export' && e.outcome === 'denied' && e.reason === 'export_rejected'));
});
