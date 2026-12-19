// CR-3 (Shashi 2026-12-19, "Include it, on its own line"): cash a cashier took at their counter before their till was opened goes into the
// same drawer, so My sales shows it on its own line, the drawer total includes it, and the till close expects it. Counted once only.
// Tills optional here (the default since MA-1): cash sales without a till are allowed. Synthetic data only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import { mySalesPanel } from '../src/counter-view.ts';

test('CR-3: cash taken before the till opened is in the drawer total and the till close', async () => {
  const w = await bookingWorld({ capacity: 50 });
  const { h } = w;
  h.advance(61_000);
  const sup = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  let k = 0;
  const sale = async (tender: string, quantity: number) => {
    const held = await h.request('/v1/ticketing/holds', w.cashier.a, { slot: w.slot.a, quantity, requestKey: 'cb-' + (++k) + '-hold-key' });
    assert.equal(held.status, 201, held.text);
    const order = await h.request('/v1/ticketing/orders', w.cashier.a, { hold: held.json().hold.id, tender });
    assert.equal(order.status, 201, order.text);
    assert.equal((await w.capture('a', order.json().order)).json().outcome, 'booked');
    return order.json().order.amountMinor as number;
  };
  const before = await sale('cash', 2);                       // no till yet
  h.advance(60_000);
  const issued = await h.request('/v1/ticketing/tills/issue', sup, { requestKey: 'cb-till-key-01', counter: 'syn-counter-01', cashier: 'demo-operator', float: '1000' });
  assert.equal(issued.status, 201, issued.text);
  const till = issued.json().till;
  assert.equal((await h.request('/v1/ticketing/tills/accept', w.cashier.a, { till: till.id, count: '1000' })).json().till.status, 'open');
  const after = await sale('cash', 1);
  await sale('upi', 1);

  const s = await h.hospitality.tills.mySales(w.cashier.a.split('=')[1]);
  assert.equal(s.mode, 'till');
  assert.equal(s.sales, 3);
  assert.deepEqual([s.drawer.floatMinor, s.drawer.cashMinor, s.drawer.beforeTillMinor, s.drawer.beforeTillSales], [100_000, after, before, 1]);
  assert.equal(s.drawer.expectedMinor, 100_000 + after + before);
  assert.match(mySalesPanel(s), /data-before-till/);

  // The close expects the same amount: counting it all is a match, not "over".
  const total = (100_000 + after + before) / 100;
  const closed = await h.request('/v1/ticketing/tills/close', w.cashier.a, { till: till.id, count: String(total) });
  assert.equal(closed.status, 200, closed.text);
  const c = closed.json().till.close;
  assert.deepEqual([c.expectedMinor, c.varianceMinor, c.cashBeforeTillMinor, c.cashBeforeTill, c.withinTolerance], [100_000 + after + before, 0, before, 1, true]);

  // Counted once: after the close, nothing is left to count again.
  const later = await h.hospitality.tills.mySales(w.cashier.a.split('=')[1]);
  assert.deepEqual([later.sales, later.drawer.expectedMinor], [0, 0]);
});
