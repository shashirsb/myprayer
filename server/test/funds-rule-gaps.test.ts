// Baseline for the mytemple UI/UX work: refusals of the donations and hundi services that no earlier test named. These describe how the
// application behaves before any screen changes; a redesigned screen must meet the same refusals.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin } from '../dev/demo.ts';
import { fundWorld } from './fund-world.ts';

type Reply = { status: number; text: string; json: () => Record<string, any> };
const refused = (r: Reply, status: number, error: string) => assert.deepEqual([r.status, r.json().error], [status, error], r.text.slice(0, 200));
const nobody = '00000000-0000-4000-8000-000000000000';

test('donation form rules: payment mode, donor kind and address; a cashier can also record', async () => {
  const w = await fundWorld({ activate: ['a'] });
  refused(await w.donate('a', { mode: 'crypto' }), 400, 'invalid_payment_mode');
  refused(await w.donate('a', { donorKind: 'company' }), 400, 'invalid_donor_kind');
  refused(await w.donate('a', { donor: { name: 'Valid Name', address: 'x' } }), 400, 'invalid_donor_address');
  const cashier = await w.h.signIn(demoLogin, 'cashier@temple-a');
  const own = await w.donate('a', { donor: { name: 'Valid Name', address: 'Car Street, Udupi' } }, cashier);
  assert.equal(own.status, 201, own.text);
  assert.ok(own.json().receipt.counter, 'the receipt names the counter it was recorded at');
});

test('bank deposit rules: slip number, kind, date and at least one receipt are required', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const r = (await w.donate('a')).json().receipt;
  refused(await w.remit('a', [r.id], '501', { reference: '' }), 400, 'remittance_reference_required');
  refused(await w.remit('a', [r.id], '501', { kind: 'gift' }), 400, 'invalid_remittance_kind');
  refused(await w.remit('a', [r.id], '501', { depositedOn: '2999-01-01' }), 400, 'invalid_deposit_date');
  refused(await w.remit('a', [r.id], 'abc'), 400, 'invalid_amount');
  refused(await w.remit('a', [], '501'), 400, 'receipts_required');
  assert.equal((await w.remit('a', [r.id], '501')).status, 201, 'the same receipt still banks once the form is right');
});

test('hundi form rules: box code, place, seal; seal number and condition on opening; unknown counts and problems', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const register = (body: object) => w.h.request('/v1/hundi/boxes', w.hundi.a, { code: 'HB-77', location: 'East gate', fund: 'general', seal: 'SEAL-77', ...body });
  refused(await register({ code: '!' }), 400, 'invalid_box_code');
  refused(await register({ location: '' }), 400, 'location_required');
  refused(await register({ fund: 'unknown' }), 400, 'invalid_fund');
  refused(await register({ seal: '' }), 400, 'seal_number_required');
  const b = await w.box('a');
  refused(await w.open(b.id), 400, 'seal_number_required');
  refused(await w.open(b.id, { sealFound: b.seal.number, sealIntact: 'maybe' }), 400, 'seal_condition_required');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  refused(await w.count(o.id, { n500: 'many' }), 400, 'invalid_denomination_count');
  assert.equal((await w.count(o.id)).status, 200);
  refused(await w.review(o.id, nobody, 'accept'), 404, 'exception_not_found');
  refused(await w.finalize(o.id), 409, 'witnesses_required');
  assert.equal((await w.witness(o.id, w.reviewer.a, '5730')).status, 200);
  refused(await w.finalize(o.id, ''), 400, 'new_seal_required');
});

test('hundi acknowledgement and deposit: no print before the box is resealed, one deposit per count', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const { opening } = await w.counted();
  const ack = '/temple/hundi/openings/' + opening.id + '/acknowledgement';
  assert.equal((await w.h.request(ack, w.hundi.a)).status, 409, 'not ready while the count is open');
  assert.equal((await w.witness(opening.id, w.reviewer.a, '5730')).status, 200);
  assert.equal((await w.finalize(opening.id)).status, 200);
  assert.equal((await w.h.request(ack, w.hundi.a)).status, 200);
  const deposit = (body: object = {}) => w.h.request('/v1/hundi/openings/remit', w.accountant.a, { opening: opening.id, reference: 'HDEP-1', depositedOn: w.today, amount: '5000', ...body });
  refused(await deposit({ reference: '' }), 400, 'remittance_reference_required');
  refused(await deposit({ depositedOn: '' }), 400, 'invalid_deposit_date');
  refused(await deposit({ amount: '' }), 400, 'invalid_amount');
  assert.equal((await deposit()).status, 200);
  refused(await deposit({ reference: 'HDEP-2' }), 409, 'remittance_already_recorded');
});

test('certificates and alerts: a decision is taken once; only an issued certificate prints or is revoked; a closed alert cannot be acknowledged again', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const r = (await w.donate('a')).json().receipt;
  assert.equal((await w.remit('a', [r.id], '501')).status, 201);
  const asked = await w.h.request('/v1/funds/certificates', w.accountant.a, { receipt: r.id });
  assert.ok(asked.status === 200 || asked.status === 201, asked.text);
  const id = asked.json().certificate.id;
  assert.equal((await w.h.request('/temple/donations/certificates/' + id + '/print', w.accountant.a)).status, 409, 'a requested certificate does not print');
  refused(await w.h.request('/v1/funds/certificates/revoke', w.reviewer.a, { certificate: id, reason: 'Not issued at all yet' }), 409, 'certificate_not_issued');
  const decide = (decision: string) => w.h.request('/v1/funds/certificates/decide', w.reviewer.a, { certificate: id, decision, reason: 'Synthetic decision' });
  assert.equal((await decide('decline')).status, 200);
  refused(await decide('issue'), 409, 'certificate_already_decided');
  const short = (await w.donate('a')).json().receipt;
  assert.equal((await w.remit('a', [short.id], '400')).status, 201);
  const page = await w.h.request('/temple/donations/reconcile', w.reviewer.a);
  const alert = /data-alert="([^"]+)"/.exec(page.text)?.[1];
  assert.ok(alert, 'the short deposit raised an alert on the page');
  const acknowledge = () => w.h.request('/v1/funds/alerts/acknowledge', w.reviewer.a, { alert, note: 'Checked with the bank' });
  assert.equal((await acknowledge()).status, 200);
  refused(await acknowledge(), 409, 'alert_not_open');
});

test('valuables form rules: register reference, place, transfer, check and one valuation', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const b = await w.box('a');
  const o = (await w.open(b.id, { sealFound: b.seal.number })).json().opening;
  assert.equal((await w.count(o.id, undefined, { finds: [{ category: 'gold', description: 'Small ring', quantity: '1' }] })).status, 200);
  assert.equal((await w.witness(o.id, w.reviewer.a, '5730')).status, 200);
  assert.equal((await w.finalize(o.id)).status, 200);
  const v = [...w.h.fundStore.data.valuables.values()][0];
  const call = (path: string, who: string, body: object) => w.h.request('/v1/hundi/valuables/' + path, who, { valuable: v.id, ...body });
  refused(await call('custody', w.custodian, { registerRef: '' }), 400, 'register_reference_required');
  assert.equal((await call('custody', w.custodian, { registerRef: 'VR-1', location: 'Strong room' })).status, 200);
  refused(await call('transfer', w.custodian, { to: '' }), 400, 'invalid_transfer');
  refused(await call('verify', w.valuer, { outcome: 'present', note: '' }), 400, 'invalid_verification');
  refused(await call('value', w.valuer, { value: '' }), 400, 'invalid_valuation');
  assert.equal((await call('value', w.valuer, { value: '12000', basis: 'Weight times rate' })).status, 200);
  refused(await call('value', w.valuer, { value: '13000', basis: 'Weight times rate' }), 409, 'revaluation_required');
});

test('Ministry switch: unknown temple or change, and a step that is not allowed from the present state', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const propose = (body: object) => w.h.request('/v1/funds/module/propose', w.operator, { temple: w.temple('a'), state: 'suspended', reason: 'Synthetic module change', ...body });
  refused(await propose({ temple: 'syn-temple-none' }), 404, 'temple_not_found');
  refused(await propose({ state: 'active' }), 400, 'invalid_module_change');
  refused(await w.h.request('/v1/funds/module/decide', w.approver, { change: nobody, decision: 'approve', reason: 'Synthetic approval' }), 404, 'change_not_found');
});

test('photos: reading a photo that was never attached, and a file that is not an image', async () => {
  const w = await fundWorld({ activate: ['a'] });
  const r = (await w.donate('a')).json().receipt;
  assert.equal((await w.h.raw('/temple/donations/receipts/' + r.id + '/image', w.accountant.a)).status, 404);
  assert.equal((await w.h.raw('/v1/funds/donations/image?receipt=' + r.id, w.counter.a, Buffer.from('not an image'), 'image/png')).status, 415);
});
