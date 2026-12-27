// Red Team Phase 7: supplier payment destination control: independent approval, masked display, versions, one pending change, cross-temple refusal, no raw account number anywhere.
import assert from 'node:assert/strict';
import test from 'node:test';
import { procurementWorld } from './procurement-world.ts';

test('vendor payment details: proposed by the buyer, approved by someone else, versioned and masked; a pending change is exclusive; other temples are refused', async () => {
  const pw = await procurementWorld();
  const { w, req, who } = pw;
  const vendor = await pw.vendor(1);
  const buyer = await who.buyer('a'), approver = await who.approver('a'), buyerB = await who.buyer('b');
  const propose = (body: Record<string, unknown>, session = buyer) => req('/v1/procurement/vendor-payments', session, { requestKey: w.next('vpd'), vendor, account: '123456789012', ifsc: 'SYNB0001234', holder: 'Synthetic Supplies 1', reason: 'First approved destination', ...body });
  assert.equal((await propose({}, approver)).status, 403);                         // the approver cannot raise the change
  assert.equal((await propose({ account: '12ab' })).json().error, 'invalid_account');
  assert.equal((await propose({ ifsc: 'bad' })).json().error, 'invalid_ifsc');
  assert.equal((await propose({}, buyerB)).status, 403);                           // another temple's buyer
  const p1 = await propose({});
  assert.equal(p1.status, 201, p1.text);
  assert.doesNotMatch(p1.text, /123456789012/);                                    // the full number is never returned
  assert.equal(p1.json().payment.accountLast4, '9012');
  assert.equal((await propose({ account: '999999999999' })).json().error, 'payment_change_pending');
  assert.equal((await req('/v1/procurement/vendor-payments/decide', buyer, { payment: p1.json().payment.id, decision: 'approve', reason: 'My own change' })).status, 403);
  assert.equal((await req('/v1/procurement/vendor-payments/decide', await who.approver('b'), { payment: p1.json().payment.id, decision: 'approve', reason: 'Wrong temple' })).status, 403);
  const ok1 = await req('/v1/procurement/vendor-payments/decide', approver, { payment: p1.json().payment.id, decision: 'approve', reason: 'Checked the bank letter' });
  assert.equal(ok1.status, 200, ok1.text);
  assert.equal((await req('/v1/procurement/vendor-payments/decide', approver, { payment: p1.json().payment.id, decision: 'approve', reason: 'Again' })).json().error, 'payment_already_decided');
  assert.equal((await propose({})).json().error, 'payment_details_unchanged');
  // A second destination: version 2 approved supersedes version 1, whose record stays in the history.
  const p2 = await propose({ account: '555566667777', reason: 'Supplier moved bank' });
  await w.ok(req('/v1/procurement/vendor-payments/decide', approver, { payment: p2.json().payment.id, decision: 'approve', reason: 'Checked the new bank letter' }), 200);
  const view = (await w.ok(req('/v1/procurement/vendor-payments', approver), 200)).vendors.find((v: { id: string }) => v.id === vendor);
  assert.deepEqual(view.history.map((h: { version: number; status: string }) => [h.version, h.status]), [[1, 'superseded'], [2, 'approved']]);
  assert.deepEqual(view.history.map((h: { account: string }) => h.account), ['••••9012', '••••7777']);
  const all = JSON.stringify(await (await req('/v1/procurement/vendor-payments', approver)).json());
  assert.doesNotMatch(all, /123456789012|555566667777/);
  // A rejected proposal leaves the approved destination unchanged.
  const p3 = await propose({ account: '111122223333', reason: 'Tampering attempt' });
  await w.ok(req('/v1/procurement/vendor-payments/decide', approver, { payment: p3.json().payment.id, decision: 'reject', reason: 'No bank letter attached' }), 200);
  const after = (await w.ok(req('/v1/procurement/vendor-payments', approver), 200)).vendors.find((v: { id: string }) => v.id === vendor);
  assert.equal(after.history.filter((h: { status: string }) => h.status === 'approved').length, 1);
  assert.equal((await w.ok(req('/v1/procurement/vendor-payments', buyerB), 200)).vendors.length, 0);
});
