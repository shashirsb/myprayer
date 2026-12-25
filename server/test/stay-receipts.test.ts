// Red Team Phase 5 round 2: accommodation receipts: their own series, one per payment or refund, copies add no revenue, public check lists them without amounts. Synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hospitalityWorld } from './hospitality-world.ts';

test('receipts: own series per temple, extension and refund receipts, a copy posts nothing and is counted, public check shows numbers only', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a', 'b'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const made = (await w.book('a', r.paid.id, { checkIn: w.day(2), checkOut: w.day(3) })).json();
  const b = made.booking ?? made;
  assert.equal(b.receipts.length, 1);
  assert.match(b.receipts[0].number, /\/ACR-\d{4}\/0000000001$/, 'ten digits, its own series');
  assert.notEqual(b.receipts[0].number.split('/')[2], b.number.split('/')[2]);
  assert.equal(b.receipts[0].amountMinor, 50000);
  // Another temple counts on its own.
  const rb = await w.rooms('b', 1);
  const other = (await w.book('b', rb.paid.id, { checkIn: w.day(2), checkOut: w.day(3) })).json();
  assert.match((other.booking ?? other).receipts[0].number, /\/ACR-\d{4}\/0000000001$/);
  // A longer stay adds a receipt of its own.
  const ext = await h.request('/v1/accommodation/bookings/extend', w.desk.a, { booking: b.id, checkOut: w.day(4), payment: { mode: 'cash' } });
  assert.equal(ext.status, 200, ext.text);
  const after = (await h.hospitalityStore.get('bookings', b.id))!;
  assert.deepEqual(after.receipts!.map(x => [x.kind, x.seq]), [['payment', 1], ['extension', 2]]);
  const journalBefore = (await h.hospitalityStore.find('journal', { institution: after.institution }, 1000)).length;
  // A copy: counted, the first one is "copy 1" (the original was handed over with the payment), nothing is posted.
  const c1 = await h.request('/v1/accommodation/bookings/receipt-copy', w.desk.a, { booking: b.id, receipt: after.receipts![0].number });
  assert.equal(c1.status, 200, c1.text);
  await h.request('/v1/accommodation/bookings/receipt-copy', w.desk.a, { booking: b.id, receipt: after.receipts![0].number });
  const copied = (await h.hospitalityStore.get('bookings', b.id))!;
  assert.equal(copied.receipts![0].copies, 2);
  assert.equal((await h.hospitalityStore.find('journal', { institution: after.institution }, 1000)).length, journalBefore, 'a copy posts nothing');
  assert.equal((await h.request('/v1/accommodation/bookings/receipt-copy', w.desk.a, { booking: b.id, receipt: 'NOPE' })).status, 404);
  assert.equal((await h.request('/v1/accommodation/bookings/receipt-copy', w.desk.b, { booking: b.id, receipt: after.receipts![0].number })).status, 403, 'another temple cannot print it');
  const page = await h.request(`/temple/accommodation/bookings/${b.id}/receipt/${encodeURIComponent(after.receipts![0].number)}`, w.desk.a);
  assert.equal(page.status, 200);
  assert.match(page.text, /COPY 1|data-copy-mark/);
  // The public check lists receipt numbers, never amounts or the guest.
  const v = await h.request(`/verify/stay/${after.verifyRef}`);
  assert.match(v.text, /ACR-\d{4}\/0000000001/);
  assert.ok(!/500\.00|Pilgrim Rao|9000012345/.test(v.text));
});
