// Pre-GCP batch 5, M09-03: QR rent receipts with public verification, simulated printing (original then numbered duplicates), mock bank
// reconciliation (automatic matching, independent clearing), estate journal export to the local sandbox (claim before send, idempotent), and
// two-temple isolation. Clock: 2027-01-10 10:00 IST.
import assert from 'node:assert/strict';
import test from 'node:test';
import { lifecycleWorld } from './estate-world.ts';
import { upiPaid } from './upi-helper.ts';

test('M09-03 QR receipts: a verification code per receipt; the public page confirms number, amount and period, never the lessee; forged codes fail', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease();
  const d = await x.demand(l.id, '2026-11');
  const r = (await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d.id, amount: '4500', mode: 'upi', reference: await upiPaid(x.h, x.accountant, '4500') }))).receipt;
  const view = await w.ok(h.request('/v1/estate/receipt?id=' + r.id, x.clerk.a), 200);
  assert.match(view.qr, /^\/verify\/rent-receipt\?r=.+&t=[A-Za-z0-9_-]{16}$/);
  assert.equal((await h.request('/v1/estate/receipt?id=' + r.id, x.clerk.b)).status, 403, 'temple B cannot read temple A receipts');
  const ok = await h.request('/v1/public/estate/receipts/verify' + view.qr.slice('/verify/rent-receipt'.length));
  assert.equal(ok.status, 200); assert.equal(ok.json().valid, true); assert.equal(ok.json().amountMinor, 450000); assert.equal(ok.json().period, '2026-11');
  assert.ok(!ok.text.includes('Synthetic Flower'), 'the lessee is never shown');
  const page = await h.request(view.qr);
  assert.equal(page.status, 200); assert.match(page.text, /data-receipt-verified="[^"]+\/RRC\/000001"/);
  const forged = await h.request('/v1/public/estate/receipts/verify?r=' + encodeURIComponent(r.number) + '&t=AAAAAAAAAAAAAAAA');
  assert.equal(forged.status, 404); assert.equal(forged.json().valid, false);
  const events = (await h.events()).filter(e => e.action === 'estate.receipt.verify');
  assert.deepEqual(events.map(e => e.outcome).slice(-3), ['allowed', 'allowed', 'denied']);
});

test('M09-03 simulated printing: the first print is the original; later prints are numbered duplicates that need a reason; retries replay', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease();
  const d = await x.demand(l.id, '2026-11');
  const r = (await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d.id, amount: '4500', mode: 'cash' }))).receipt;
  const key = w.next('prn');
  const first = await w.ok(h.request('/v1/estate/receipts/print', x.accountant, { receipt: r.id, requestKey: key }));
  assert.equal(first.print.data.copy, 1); assert.equal(first.print.data.duplicate, false); assert.match(first.print.data.slip, /RENT RECEIPT\n/); assert.match(first.print.data.slip, /SYNTHETIC/);
  assert.equal((await h.request('/v1/estate/receipts/print', x.accountant, { receipt: r.id, requestKey: key })).json().replayed, true);
  assert.equal((await x.post('/v1/estate/receipts/print', x.accountant, { receipt: r.id })).json().error, 'duplicate_reason_required');
  const dup = (await w.ok(x.post('/v1/estate/receipts/print', x.accountant, { receipt: r.id, reason: 'Lessee lost the original' }))).print;
  assert.equal(dup.data.copy, 2); assert.match(dup.data.slip, /DUPLICATE \(copy 2\)/);
  assert.equal((await x.post('/v1/estate/receipts/print', x.clerk.a, { receipt: r.id, reason: 'Clerk print' })).status, 403, 'only the accountant prints receipts');
  assert.equal((await x.post('/v1/estate/receipts/print', x.accountantB, { receipt: r.id, reason: 'Other temple' })).status, 403);
  assert.equal((await w.ok(h.request('/v1/estate/receipt?id=' + r.id, x.accountant), 200)).prints.length, 2);
});

test('M09-03 mock bank reconciliation and journal export: automatic matches, an independent person clears the rest, export only when reconciled, once', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { l } = await x.lease();
  const [d1, d2] = [await x.demand(l.id, '2026-11'), await x.demand(l.id, '2026-12')];
  await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d1.id, amount: '4500', mode: 'bank-transfer', reference: 'SYN-NEFT-1001', receivedOn: '2026-11-06' }));
  await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d2.id, amount: '2000', mode: 'cash', receivedOn: '2026-12-07' }));
  const lines = [{ date: '2026-11-07', amount: '4500', reference: 'SYN-NEFT-1001', narration: 'NEFT lessee' }, { date: '2026-12-08', amount: '2000', reference: 'CASH-2026-12-07', narration: 'Cash deposit' },
    { date: '2026-12-09', amount: '999', reference: 'SYN-UNKNOWN-1', narration: 'Unidentified credit' }];
  assert.equal((await x.post('/v1/estate/bank/statements', x.clerk.a, { statementRef: 'SYN-STMT-DEC', lines })).status, 403, 'the clerk does not import statements');
  const s = (await w.ok(x.post('/v1/estate/bank/statements', x.accountant, { statementRef: 'SYN-STMT-DEC', lines }))).statement;
  assert.equal(s.status, 'exceptions'); assert.equal(s.data.unmatched, 1); assert.equal(s.data.lines[0].match.kind, 'rent receipt'); assert.equal(s.data.lines[1].match.kind, 'cash deposit');
  assert.equal((await x.post('/v1/estate/bank/statements', x.accountant, { statementRef: 'SYN-STMT-DEC', lines })).json().error, 'statement_already_imported');
  // The importer cannot clear their own exceptions; a different accountant excludes the unidentified line with a reason.
  const self = await x.post('/v1/estate/bank/clear', x.accountant, { statement: s.id, line: 3, action: 'exclude', reason: 'Not estate money' });
  assert.equal(self.json().error, 'self_review_refused');
  const cleared = (await w.ok(x.post('/v1/estate/bank/clear', x.accountant2, { statement: s.id, line: 3, action: 'exclude', reason: 'Hundi deposit, not estate money' }))).statement;
  assert.equal(cleared.status, 'reconciled');
  assert.equal((await x.post('/v1/estate/bank/clear', x.accountant2, { statement: s.id, line: 3, action: 'exclude', reason: 'Again' })).json().error, 'line_already_cleared');
  // Export: the estate journal (demo codes) goes only to the local sandbox, once, and only while the temple reconciles (LR-18 proposed).
  const sandbox = h.accountsSandbox;
  const before = sandbox.received.size;
  const key = w.next('exp');
  const sent = await w.ok(h.request('/v1/estate/exports', x.accountant, { requestKey: key }));
  assert.equal(sent.export.status, 'sent'); assert.equal(sent.export.data.entryIds.length, 4);
  assert.equal(sandbox.received.size, before + 1);
  assert.equal((await h.request('/v1/estate/exports', x.accountant, { requestKey: key })).json().replayed, true);
  assert.equal((await x.post('/v1/estate/exports', x.accountant, {})).json().error, 'nothing_to_export');
  assert.equal((await x.post('/v1/estate/exports', x.clerk.a, {})).status, 403);
  // A failed send keeps the entries for a retry under the same key; concurrent exports never send one entry twice.
  await x.demand(l.id, '2027-01');
  sandbox.fail(1);
  const k2 = w.next('exp');
  const failed = await h.request('/v1/estate/exports', x.accountant, { requestKey: k2 });
  assert.equal(failed.json().export?.status ?? failed.json().error, 'failed');
  const retried = await w.ok(h.request('/v1/estate/exports', x.accountant, { requestKey: k2 }), 201);
  assert.equal(retried.export.data.error, undefined);
  assert.equal(retried.export.status, 'sent');
  const bank = await w.ok(h.request('/v1/estate/bank', x.accountant), 200);
  assert.equal(bank.unexported, 0); assert.equal(bank.statements.length, 1); assert.equal(bank.exports.length, 2);
  assert.equal((await h.request('/v1/estate/bank/statement?id=' + s.id, x.accountantB)).status, 403, 'temple B cannot read temple A statements');
});

test('M09 screens: lifecycle sections in the lease and property drawers, record, receipt (QR), bank and statement drawers; temple B gets nothing', async () => {
  const x = await lifecycleWorld();
  const { w, h } = x;
  const { p, l } = await x.lease({ startMonth: '2026-03', termMonths: '12' });
  const d = await x.demand(l.id, '2026-11');
  const rc = (await w.ok(x.post('/v1/estate/receipts', x.accountant, { demand: d.id, amount: '4500', mode: 'upi', reference: await upiPaid(x.h, x.accountant, '4500') }))).receipt;
  const dep = (await w.ok(x.post('/v1/estate/deposits', x.clerk.a, { lease: l.id }))).deposit;
  const rev = (await w.ok(x.post('/v1/estate/renewals', x.clerk.a, { lease: l.id, rent: '4800', months: '12', reason: 'Renewal on request (synthetic)' }))).record;
  const leasePage = (await h.request('/temple/estate/leases/' + l.id, x.clerk.a)).text;
  assert.match(leasePage, /data-lease-lifecycle/); assert.match(leasePage, /data-form="deed-record"/); assert.match(leasePage, /data-estate-record-status="[^"]+:demanded"/);
  assert.match(leasePage, new RegExp(`data-receipt="${rc.number.replace(/\//g, '\\/')}"`));
  assert.match((await h.request('/temple/estate/properties/' + p.id, x.clerk.a)).text, /data-form="encroachment-report"/);
  // The record drawer offers the decision only to a different approver; the proposer sees why it is blocked.
  assert.match((await h.request('/temple/estate/records/' + rev.id, x.approver.a)).text, /data-form="renewal-approve"/);
  assert.match((await h.request('/temple/estate/records/' + rev.id, x.clerk.a)).text, /data-estate-record-detail="[^"]+:renewal:proposed"/);
  assert.match((await h.request('/temple/estate/records/' + dep.id, x.accountant)).text, /data-form="deposit-receive"/);
  assert.equal((await h.request('/temple/estate/records/' + dep.id, x.clerk.b)).status, 403, 'temple B cannot open temple A records');
  assert.equal((await x.post('/v1/estate/deposits/receive', x.clerk.a, { deposit: dep.id, mode: 'cash' })).status, 403, 'the clerk does not receive money');
  assert.match((await h.request('/temple/estate/records/' + dep.id, x.accountant)).text, /data-event-outcome="estate\.deposit\.receive:refused:permission_denied"/, 'the record trail shows the refusal');
  const receiptPage = (await h.request('/temple/estate/receipts/' + rc.id, x.accountant)).text;
  assert.match(receiptPage, /data-receipt-qr/); assert.match(receiptPage, /<svg/); assert.match(receiptPage, /data-form="receipt-print"/);
  assert.equal((await h.request('/temple/estate/receipts/' + rc.id, x.accountantB)).status, 403);
  const s = (await w.ok(x.post('/v1/estate/bank/statements', x.accountant, { statementRef: 'SYN-STMT-UI', lines: '2026-11-06,4500.00,SYN-UPI-0009,Rent\n2026-11-07,10.00,UNKNOWN,Charges' }))).statement;
  const bank = (await h.request('/temple/estate/bank', x.accountant)).text;
  assert.match(bank, /data-bank-statements/); assert.match(bank, /data-form="estate-export"/); assert.match(bank, /data-statement-status="[^"]+:exceptions"/);
  assert.match((await h.request('/temple/estate/bank/' + s.id, x.accountant)).text, /data-clear-blocked/);
  assert.match((await h.request('/temple/estate/bank/' + s.id, x.accountant2)).text, /data-form="line-clear-2"/);
  assert.equal((await h.request('/temple/estate/bank/' + s.id, x.accountantB)).status, 403);
});
