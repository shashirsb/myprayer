// The E-ticket world shared by the role contract (test/eticket-ui-contract.test.ts) and the local screen preview (dev/eticket-preview.ts):
// a test temple with one record in every state a screen can show, and a signed-in session for every role that opens e-ticket pages.
import assert from 'node:assert/strict';
import { demoFinanceApprover, demoLogin, demoModuleAdmin, demoRegistryApprover, demoRegistryOperator, demoSecondCounter, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';

export type Names = Map<string, string>;
export async function eticketWorld() {
  const w = await bookingWorld({ capacity: 60, gate: true });
  const { h } = w;
  const names: Names = new Map();
  const ok = async (p: Promise<{ status: number; text: string; json: () => Record<string, any> }>, status?: number) => {
    const r = await p; assert.ok(status ? r.status === status : r.status < 300, r.status + ' ' + r.text); return r.json();
  };
  let k = 0;
  const rk = () => 'ec-' + String(++k).padStart(6, '0') + '-key';
  const minute = () => h.advance(61_000);
  minute();
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  const admin = await h.signIn(demoModuleAdmin, 'ticketing-administrator@temple-a');
  const gate = await h.signIn(demoLogin, 'gate-verifier@temple-a');
  minute();
  const finance = await h.signIn(demoFinanceApprover, 'finance-approver@temple-a');
  await h.signIn(demoSecondCounter, 'cashier@temple-a@counter-02');
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const auditor = await h.signIn(demoLogin, 'auditor@temple-a');
  minute();
  const hundi = await h.signIn(demoLogin, 'hundi-counter@temple-a');
  minute();

  // ---- One record in every state a screen can show. ----
  names.set(w.item.a, '{item approved}'); names.set(w.slot.a, '{slot today}');
  const draft = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Tade seva', kind: 'seva' }))).item.id; names.set(draft, '{item no price}');
  const priced = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Vahana seva', kind: 'seva' }))).item.id; names.set(priced, '{item price asked}');
  const asked = await ok(h.request('/v1/ticketing/tariffs', w.officer.a, { item: priced, amount: '500', effectiveOn: w.day(0), reason: 'Synthetic rate' }), 201);
  names.set(asked.tariff.id, '{tariff asked}');
  const submitted = (await ok(h.request('/v1/ticketing/items', w.officer.a, { name: 'Special darshan', kind: 'darshan' }))).item.id; names.set(submitted, '{item with the Ministry}');
  await w.price('a', submitted, '100');
  await ok(h.request('/v1/catalogue/offerings/submit', w.officer.a, { item: submitted, reason: 'Synthetic submission' }));
  const later = await w.slotFor('a', 10, '06:30'); names.set(later, '{slot later}');
  const hold = await w.hold('a', 1); names.set(hold.id, '{hold open}');
  const paidHold = await w.hold('a', 2); names.set(paidHold.id, '{hold paid}');
  const order = await w.order('a', paidHold.id); names.set(order.id, '{order paid}');
  assert.equal((await w.capture('a', order)).json().outcome, 'booked');
  const receipt = [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)!; names.set(receipt.id, '{receipt}');
  assert.equal((await h.stepUp(w.cashier.a, 'print:syn-counter-01')).status, 200);
  await ok(h.request('/v1/ticketing/prints', w.cashier.a, { receipt: receipt.id, count: 2, requestKey: rk(), printer: 'syn-printer-01' }), 201);
  const tickets = [...h.printStore.ticketsById.values()].filter(x => x.receiptId === receipt.id).sort((a, b) => a.index - b.index);
  tickets.forEach((t, i) => names.set(t.id, '{ticket ' + (i + 1) + '}'));
  const reprint = (await ok(h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: tickets[0].id, reason: 'Ticket torn at the gate queue' }))).request;
  names.set(reprint.id, '{reprint asked}');
  const refundHold = await w.hold('a', 1), refundOrder = await w.order('a', refundHold.id);
  names.set(refundHold.id, '{hold refunded}'); names.set(refundOrder.id, '{order refund asked}');
  assert.equal((await w.capture('a', refundOrder)).json().outcome, 'booked');
  const refund = (await ok(h.request('/v1/refunds/request', w.cashier.a, { order: refundOrder.id, reason: 'Devotee cannot stay' }))).refund;
  names.set(refund.id, '{refund asked}');
  const closure = (await ok(h.request('/v1/ticketing/closures/propose', w.officer.a, { from: w.day(3), to: w.day(3), cause: 'weather', reason: 'Heavy rain, flooding near the temple', publicMessage: 'Closed because of flooding', requestKey: rk() }), 201)).closure;
  names.set(closure.id, '{closure asked}');
  const counter = (await ok(h.request('/v1/counters/create', admin, { name: 'Counter North', person: demoSecondCounter }), 201));
  names.set(counter.counter.id, '{counter north}');
  minute();
  const moved = await h.signIn(demoSecondCounter, counter.assignment.assignmentId);
  for (const r of h.bookingStore.receiptsById.values()) if (!names.has(r.id)) names.set(r.id, '{receipt other}');
  for (const o of h.bookingStore.orders.values()) if (!names.has(o.id)) names.set(o.id, '{order other}');

  const code = w.code('a');
  const pages = ['/temple', '/temple/modules', '/temple/catalogue', '/temple/catalogue/new', '/temple/catalogue/statewide',
    ...[w.item.a, draft, priced, submitted].map(i => '/temple/catalogue/items/' + i), '/temple/catalogue/items/' + w.item.a + '/slots',
    '/temple/slots/' + w.slot.a, '/temple/slots/' + later, '/temple/settings', '/temple/policies', '/temple/counters', '/temple/devices', '/temple/counter/tickets',
    '/temple/counter/tills', '/temple/counter', '/temple/counter/work', '/temple/counter/holds/' + hold.id, '/temple/counter/holds/' + paidHold.id,
    '/temple/reprints', '/temple/gate', '/temple/gate/exceptions', '/temple/refunds', '/temple/finance',
    '/temple/devotee/tickets', '/temple/devotee/waitlist', '/temple/devotee/closures', '/temple/devotee/revisions', '/temple/devotee/queue'];
  const ministryPages = ['/ministry', '/ministry/catalogue', '/ministry/catalogue/offerings/' + submitted, '/ministry/modules', '/ministry/registry'];
  const roles: [string, string, string[]][] = [
    ['executive officer', w.officer.a, pages], ['appointed administrator', w.admin.a, pages], ['e-ticket administrator', admin, pages],
    ['ticketing supervisor (old role)', supervisor, pages], ['cashier', w.cashier.a, pages], ['second cashier, new counter', moved, pages],
    ['gate verifier', gate, pages], ['finance approver', finance, pages], ['auditor', auditor, pages], ['hundi counter (no e-tickets)', hundi, pages],
    ['other temple cashier', w.cashier.b, pages],
    ['Ministry catalogue reviewer', w.reviewer, ministryPages], ['Ministry registry operator', operator, ministryPages], ['Ministry approver (DC)', approver, ministryPages],
  ];
  return { w, h, names, code, pages, ministryPages, roles, sessions: { officer: w.officer.a, appointed: w.admin.a, admin, supervisor, cashier: w.cashier.a, moved, gate, finance, auditor, hundi, otherCashier: w.cashier.b, reviewer: w.reviewer, operator, approver },
    records: { draft, priced, submitted, later, hold, paidHold, order, receipt, tickets, reprint, refund, closure, counter } };
}
