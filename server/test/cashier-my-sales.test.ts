// CR-2 (Shashi 2026-12-19): the cashier sees their own sales at their counter per ticket, by how devotees paid, and the cash that should be in
// the drawer (float + cash taken - cash refunds) before counting at close. Only the cashier's own entries at their own counter. Synthetic data.
process.env.MYPRAYER_COUNTER_TILLS = 'required';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';
import { mySalesPanel, salesSummary } from '../src/counter-view.ts';

test('CR-2: a cashier sees sales per ticket, tenders and the drawer amount for their open till', async () => {
  const w = await bookingWorld({ capacity: 50 });
  const { h } = w;
  h.advance(61_000);
  const sup = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const counter2 = await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');
  let k = 0;
  const sale = async (who: string, tender: string, quantity = 2) => {
    const held = await h.request('/v1/ticketing/holds', who, { slot: w.slot.a, quantity, requestKey: 'ms-' + (++k) + '-hold-key' });
    assert.equal(held.status, 201, held.text);
    const order = await h.request('/v1/ticketing/orders', who, { hold: held.json().hold.id, tender });
    assert.equal(order.status, 201, order.text);
    assert.equal((await w.capture('a', order.json().order)).json().outcome, 'booked');
  };
  const mine = (who: string) => h.hospitality.tills.mySales(who.split('=')[1]);

  // Before any till: nothing sold, nothing in the drawer.
  const empty = await mine(w.cashier.a);
  assert.deepEqual([empty.sales, empty.totalMinor, empty.drawer.expectedMinor, empty.mode], [0, 0, 0, 'counter']);

  const issued = await h.request('/v1/ticketing/tills/issue', sup, { requestKey: 'ms-till-1', counter: 'syn-counter-01', cashier: 'demo-operator', float: '2000' });
  assert.equal(issued.status, 201, issued.text);
  const till = issued.json().till;
  assert.equal((await h.request('/v1/ticketing/tills/accept', w.cashier.a, { till: till.id, count: '2000' })).json().till.status, 'open');

  await sale(w.cashier.a, 'cash', 2);
  await sale(w.cashier.a, 'cash', 3);
  await sale(w.cashier.a, 'upi', 1);
  await sale(counter2, 'upi', 4);            // another cashier's sale never shows in this cashier's summary

  const s = await mine(w.cashier.a);
  assert.equal(s.mode, 'till');
  assert.equal(s.sales, 3);
  assert.equal(s.tickets.length, 1);
  assert.equal(s.tickets[0].sales, 3);
  assert.equal(s.tickets[0].people, 6);
  const cash = s.tenders.find(t => t.tender === 'cash')!, upi = s.tenders.find(t => t.tender === 'upi')!;
  assert.deepEqual([cash.sales, upi.sales], [2, 1]);
  assert.equal(s.totalMinor, cash.amountMinor + upi.amountMinor);
  assert.equal(s.tickets[0].amountMinor, s.totalMinor);
  assert.equal(s.drawer.floatMinor, 200_000);
  assert.equal(s.drawer.cashMinor, cash.amountMinor);
  assert.equal(s.drawer.expectedMinor, 200_000 + cash.amountMinor);

  const other = await mine(counter2);
  assert.deepEqual([other.sales, other.tickets[0].people], [1, 4]);

  // The panel on the sell page and the summary beside the close count show the same figures.
  const money = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = money(s.totalMinor), drawer = money(s.drawer.expectedMinor);
  const panel = mySalesPanel(s);
  assert.match(panel, /data-my-sales/);
  assert.ok(panel.includes('data-total="' + total + '"'), panel.slice(0, 300));
  assert.ok(salesSummary(s).includes(drawer), 'summary shows the drawer amount');
});

test('CR-2: only a cashier at a counter can ask for the summary', async () => {
  const w = await bookingWorld({ capacity: 50 });
  w.h.advance(61_000);
  const sup = await w.h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  await assert.rejects(() => w.h.hospitality.tills.mySales(sup.split('=')[1]), /counter_assignment_required/);
});
