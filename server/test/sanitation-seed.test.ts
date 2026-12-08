// The opt-in local sanitation demo seed (never in production): runs through the real services, including the operations seed (crew engagement,
// invoices and a simulated payout, consumables, sensors and their readings, SMS through the local provider).
import assert from 'node:assert/strict';
import test from 'node:test';
import { harness } from './demo-harness.ts';
import { demoSanitationAccountant, demoLogin } from '../dev/demo.ts';

test('sanitation seed: two temples with engagements, crew rounds, a paid and a matched invoice, stock, sensors and SMS messages; reconciles', async () => {
  const h = await harness({ env: { MYPRAYER_DEMO_SANITATION_SEED: 'local' } });
  const accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const view = (await h.request('/v1/sanitation/contracts', accountant)).json();
  assert.equal(view.contracts.length, 1);
  assert.equal(view.contracts[0].status, 'active');
  assert.deepEqual(view.invoices.map((i: { status: string; vendorInvoiceRef: string }) => i.vendorInvoiceRef + ':' + i.status), ['SYN-INV-0001:paid']);
  assert.equal(view.contracts[0].unbilled, 1);
  assert.equal(view.reconciliation.ok, true, JSON.stringify(view.reconciliation));
  const officer = await h.signIn(demoLogin, 'executive-officer@temple-a');
  const stock = (await h.request('/v1/sanitation/stock', officer)).json();
  assert.deepEqual(stock.low.map((l: { code: string }) => l.code), ['PHENYL']);
  assert.ok(stock.items.every((i: { reconcile: { ok: boolean } }) => i.reconcile.ok));
  const sensors = (await h.request('/v1/sanitation/sensors', officer)).json();
  assert.equal(sensors.sensors.length, 1);
  assert.ok(sensors.sensors[0].openRound, 'the seeded breach opened an inspection');
  const sms = (await h.request('/v1/dev/sanitation-simulator/sms', officer)).json();
  assert.ok(sms.messages.length > 0 && sms.messages.every((m: { to: string }) => /^SIM\+000-\d{7}$/.test(m.to)));
  assert.equal(sms.payments.length, 1, 'the one paid invoice of this temple is on the provider ledger');
  const smsB = (await h.request('/v1/dev/sanitation-simulator/sms', await h.signIn(demoLogin, 'executive-officer@temple-b'))).json();
  assert.equal(smsB.payments.length, 0, 'temple B sees none of temple A\'s payments');
  assert.ok(smsB.messages.every((m: { institution: string }) => m.institution !== sms.messages[0].institution));
  // Two temples: temple B has its own engagement, matched invoice and sensor with a corrective action.
  const b = await h.signIn(demoSanitationAccountant, 'accountant@temple-b');
  const viewB = (await h.request('/v1/sanitation/contracts', b)).json();
  assert.deepEqual(viewB.invoices.map((i: { status: string }) => i.status), ['matched']);
  assert.equal(viewB.invoices.length, 1);
  assert.equal((await h.request('/v1/sanitation/invoice?id=' + view.invoices[0].id, b)).status, 403);
});
