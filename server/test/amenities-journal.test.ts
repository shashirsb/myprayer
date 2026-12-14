// Pilgrim Amenities fee posting to the temple journal (pre-GCP batch 1; Module 14 "Not built: fee posting to the temple journal").
// Every charged service posts one balanced entry in the same transaction as its record: cash to cash on hand, other modes to bank/UPI/card
// clearing, credit pilgrim amenity fee income. Demo account codes only (FX-1). Retries, replays and concurrent duplicates post once; free
// services post nothing; a refused charge leaves no entry. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { amenityAccounts } from '../src/amenities.ts';
import { verifyChain } from '../src/evidence.ts';
import { amenitiesWorld } from './amenities-world.ts';
import { upiPaid } from './upi-helper.ts';

test('amenity fees post one balanced journal entry each, in the same transaction; retries and concurrent duplicates post once', async () => {
  const x = await amenitiesWorld();
  const { p, ok, req, h } = x;
  const journal = async () => h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 1000);
  // Cloak room with an approved ₹10 per item fee.
  const room = await x.point({ kind: 'baggage', capacity: 10 });
  await x.fee(room, 'item', '10');
  await ok(x.charge(room, p.attendant.a), 200);
  // Refused charges (no mode, wrong quoted amount) post nothing.
  assert.equal((await x.deposit(room, p.attendant.a, { items: 2 })).json().error, 'payment_mode_required');
  assert.equal((await x.deposit(room, p.attendant.a, { items: 2, payment: { mode: 'cash', amount: '10' } })).json().error, 'charge_changed');
  assert.equal((await journal()).length, 0);
  // Cash: debit cash on hand, credit amenity fee income.
  const cash = await ok(x.deposit(room, p.attendant.a, { items: 2, requestKey: 'adp-journal-cash-0001', payment: { mode: 'cash', amount: '20' } }));
  // The same request retried (and raced) replays and posts nothing more.
  const retries = await Promise.all(Array.from({ length: 4 }, () => x.deposit(room, p.attendant.a, { items: 2, requestKey: 'adp-journal-cash-0001', payment: { mode: 'cash', amount: '20' } })));
  assert.ok(retries.every(r => r.status === 200 && r.json().replayed), retries.map(r => r.status).join(','));
  // UPI: debit bank/UPI clearing.
  const upi = await ok(x.deposit(room, p.attendant.a, { items: 1, payment: { mode: 'upi', reference: await upiPaid(x.h, p.attendant.a, '10') } }));
  let entries = await journal();
  assert.equal(entries.length, 2);
  const byNumber = new Map(entries.map(e => [e.refs.number, e]));
  const c = byNumber.get(cash.deposit.number)!, u = byNumber.get(upi.deposit.number)!;
  assert.deepEqual(c.lines.map(l => [l.account, l.debitMinor, l.creditMinor]), [[amenityAccounts.cash.code, 2000, 0], [amenityAccounts.amenityIncome.code, 0, 2000]]);
  assert.deepEqual(u.lines.map(l => [l.account, l.debitMinor, l.creditMinor]), [[amenityAccounts.bank.code, 1000, 0], [amenityAccounts.amenityIncome.code, 0, 1000]]);
  assert.deepEqual([c.kind, c.module, c.mapVersion, c.sourceKey, c.refs.mode], ['deposit_fee', 'amenities', 'amenities-demo-default', 'amenity-fee|' + cash.deposit.id, 'cash']);
  assert.ok(entries.every(e => e.lines.reduce((s, l) => s + l.debitMinor - l.creditMinor, 0) === 0 && e.totalMinor > 0), 'balanced');
  assert.ok(entries.every(e => e.lines.every(l => /DEMO/.test(l.account) && /demo default/.test(l.name))), 'demo codes are labelled');

  // Parking: ₹30 for a car (cash), a bus without a fee posts nothing.
  const lot = await x.point({ kind: 'parking', station: 'syn-parking-01', classes: 'car:2, bus:1', capacity: undefined });
  await x.fee(lot, 'car', '30');
  const park = (plate: string, vehicleClass = 'car', fields: Record<string, unknown> = {}) => req('/v1/amenities/parking', p.parking.a, { point: lot.id, vehicleClass, plate, requestKey: x.w.next('apk'), payment: { mode: 'cash' }, ...fields });
  const car = await ok(park('KA01AB1234'));
  await ok(park('KA04GH3456', 'bus', { payment: undefined }));
  entries = await journal();
  assert.equal(entries.length, 3);
  const pk = entries.find(e => e.kind === 'parking_fee')!;
  assert.deepEqual([pk.refs.source, pk.totalMinor], [car.pass.id, 3000]);
  // Totals reconcile with the point's own collections view.
  const v = await x.view(room);
  assert.equal(v.collections.cash.amountMinor + v.collections.upi.amountMinor, entries.filter(e => e.kind === 'deposit_fee').reduce((s, e) => s + e.totalMinor, 0));
  // Temple B has no entries.
  assert.equal((await h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-b' }, 100)).length, 0);
  // The accountant sees the amenity journal read-only beside the hospitality journal, balanced; the attendant cannot open accounts.
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  const page = await h.request('/temple/hospitality-accounts', accountant);
  assert.equal(page.status, 200, page.text.slice(0, 200));
  assert.match(page.text, /data-other-journal="amenities"/);
  assert.match(page.text, /data-other-balanced="amenities:true">3 entries/);
  assert.match(page.text, /4530-DEMO/);
  assert.notEqual((await h.request('/temple/hospitality-accounts', p.attendant.a)).status, 200);
  assert.equal(verifyChain(await h.events()).ok, true);
});

test('AM-1 postFeesToJournal is a configurable rule: a recorded decision to switch it off stops posting; fees are still recorded with the service', async () => {
  const x = await amenitiesWorld();
  const { p, ok, h } = x;
  const room = await x.point({ kind: 'baggage', capacity: 10 });
  await x.fee(room, 'item', '10');
  await ok(x.charge(room, p.attendant.a), 200);
  await ok(x.deposit(room, p.attendant.a, { items: 1, payment: { mode: 'cash', amount: '10' } }));
  assert.equal((await h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 100)).length, 1, 'proposed value: post');
  await x.rule('AM-1', { independentFeeApproval: true, maxFeeRupees: 500, paymentModes: ['cash', 'upi'], postFeesToJournal: false });
  const later = await ok(x.deposit(room, p.attendant.a, { items: 1, payment: { mode: 'cash', amount: '10' } }));
  assert.equal(later.deposit.fee.amountMinor, 1000, 'the fee is still recorded with the deposit');
  assert.equal((await h.hospitalityStore.find('amenityJournal', { institution: 'syn-temple-a' }, 100)).length, 1, 'no new entry once switched off');
});
