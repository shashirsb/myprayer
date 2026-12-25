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

test('deposits: off until governed on; held apart from income; deduction needs another person (the EO); a dispute holds the return; the return happens once; the journal reconciles', async () => {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: [] } });
  const { h } = w;
  const r = await w.rooms('a', 2);
  const booked = (await w.book('a', r.paid.id, { checkIn: w.today, checkOut: w.day(1) })).json();
  const id = (booked.booking ?? booked).id;
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-collect', w.desk.a, { booking: id, payment: { mode: 'cash' } })).json().error, 'deposits_not_enabled');
  // Governed: the supervisor asks, EO then DC approve.
  const ask = await h.request('/v1/accommodation/governance/propose', w.supervisor, { kind: 'deposits', enabled: true, amountRupees: '200', reason: 'Guests have damaged rooms', requestKey: 'dp-' + Date.now() });
  assert.equal(ask.status, 201, ask.text);
  const cid = ask.json().change.id;
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-collect', w.desk.a, { booking: id, payment: { mode: 'cash' } })).json().error, 'deposits_not_enabled', 'still off until approved');
  await w.ok(h.request('/v1/accommodation/governance/decide', w.officer.a, { change: cid, decision: 'approve', reason: 'Reasonable amount' }), 200);
  await w.ok(h.request('/v1/accommodation/governance/decide', w.approver, { change: cid, decision: 'approve', reason: 'Approved for the pilot' }), 200);
  const col = await h.request('/v1/accommodation/bookings/deposit-collect', w.desk.a, { booking: id, payment: { mode: 'cash' } });
  assert.equal(col.status, 200, col.text);
  let rec = (await h.hospitalityStore.get('bookings', id))!;
  assert.equal(rec.deposit!.amountMinor, 20000);
  assert.equal(rec.receipts!.at(-1)!.kind, 'deposit');
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-collect', w.desk.a, { booking: id, payment: { mode: 'upi', reference: 'U1' } })).status, 200, 'the same person repeating is a replay');
  assert.equal((await h.hospitalityStore.get('bookings', id))!.receipts!.filter(x => x.kind === 'deposit').length, 1, 'no second receipt');
  // Income is the stay only; the deposit sits in its own account.
  const bal = async () => { const rows = await h.hospitalityStore.find('journal', { institution: rec.institution }, 1000); const by: Record<string, number> = {}; for (const e of rows) for (const l of e.lines) by[l.name] = (by[l.name] ?? 0) + l.debitMinor - l.creditMinor; return by; };
  let b = await bal();
  assert.equal(b['Guest deposits held'], -20000); assert.equal(b['Accommodation income'], -50000);
  // Return too early is refused: the stay has not ended.
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-return', w.desk.a, { booking: id })).json().error, 'stay_not_ended');
  await w.ok(h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: id, roomLabels: '101' }), 200);
  await w.ok(h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: id }), 200);
  // A deduction: asked by the desk, cannot be decided by the same person, decided by the EO; part of it moves to income.
  const ded = await h.request('/v1/accommodation/bookings/deposit-deduct', w.desk.a, { booking: id, amountRupees: '50', reason: 'Broken tap in the bathroom' });
  assert.equal(ded.status, 200, ded.text);
  const did = ded.json().deduction;
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-return', w.desk.a, { booking: id })).json().error, 'deduction_unresolved');
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-decide', w.desk.a, { booking: id, deduction: did, decision: 'approve', reason: 'I approve my own' })).status, 403, 'the desk cannot decide');
  // The guest disputes: the EO marks it disputed, return stays blocked; then the EO decides.
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-decide', w.officer.a, { booking: id, deduction: did, decision: 'dispute', reason: 'The guest says it was already broken' })).status, 200);
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-return', w.desk.a, { booking: id })).json().error, 'deduction_unresolved');
  // In this test world every login is the same person, so the asker is changed to another desk person to show the EO's approval path.
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-decide', w.officer.a, { booking: id, deduction: did, decision: 'approve', reason: 'Photo shows the damage on arrival day' })).json().error, 'self_review_refused', 'the asker cannot decide');
  await h.hospitalityStore.transact(async tx => { const cur = (await tx.get('bookings', id))!; await tx.update('bookings', id, { version: cur.version }, { deposit: { ...cur.deposit!, deductions: cur.deposit!.deductions.map(x => ({ ...x, askedBy: 'syn-other-desk-person' })) }, version: cur.version + 1 }); });
  { const x = await h.request('/v1/accommodation/bookings/deposit-decide', w.officer.a, { booking: id, deduction: did, decision: 'approve', reason: 'Photo shows the damage on arrival day' }); assert.equal(x.status, 200, x.text); }
  b = await bal();
  assert.equal(b['Guest deposits held'], -15000); assert.equal(b['Accommodation income'], -55000, 'only the approved deduction became income');
  const back = await h.request('/v1/accommodation/bookings/deposit-return', w.desk.a, { booking: id });
  assert.equal(back.status, 200, back.text);
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-return', w.desk.a, { booking: id })).json().error, 'deposit_already_returned');
  rec = (await h.hospitalityStore.get('bookings', id))!;
  assert.deepEqual([rec.deposit!.returnedMinor, rec.deposit!.deductedMinor, rec.deposit!.status], [15000, 5000, 'returned']);
  assert.equal(rec.receipts!.at(-1)!.kind, 'deposit_return');
  b = await bal();
  assert.equal(b['Guest deposits held'] ?? 0, 0, 'nothing is held after the return');
  const total = Object.values(b).reduce((x, y) => x + y, 0);
  assert.equal(total, 0, 'the journal balances');
  // Another temple cannot touch it.
  assert.equal((await h.request('/v1/accommodation/bookings/deposit-deduct', w.desk.b, { booking: id, amountRupees: '10', reason: 'Not mine to ask' })).status, 403);
});
