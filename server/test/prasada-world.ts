// The Prasada and meals world shared by the role contract (test/prasada-ui-contract.test.ts) and the local screen preview
// (dev/browser/prasada-preview.ts): a test temple with one record in every state a prasada or kitchen screen can show, and a signed-in
// session for every role that opens those pages.
import { demoGrantApprover, demoLogin, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export type Names = Map<string, string>;
export async function prasadaWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: ['a'], prasada: ['a', 'b'] } });
  const { h, ok } = w;
  const names: Names = new Map();
  // ---- One record in every state a screen can show. ----
  const k = await w.kitchenSetup('a', 20);
  names.set(k.free.id, '{offering free meal}'); names.set(k.paid.id, '{offering paid prasada}'); names.set(k.rate.id, '{rate approved}');
  names.set(k.freeSlot.id, '{slot free today}'); names.set(k.paidSlot.id, '{slot paid today}');
  const noPrice = (await ok(h.request('/v1/prasada/offerings', w.officer.a, { code: 'PANCHA-1', name: 'Panchakajjaya', kind: 'prasada', unit: 'cup', charge: 'paid', perReservationLimit: 4 }))).offering;
  names.set(noPrice.id, '{offering price asked}');
  const asked = (await ok(w.proposeRate('a', 'prasada', noPrice.id, '15'))).rate; names.set(asked.id, '{rate asked}');
  const tomorrow = (await ok(h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.day(1), start: '12:00', end: '14:00', capacity: 30 }))).slot;
  names.set(tomorrow.id, '{slot free tomorrow}');
  const closedSlot = (await ok(h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.today, start: '19:00', end: '21:00', capacity: 5 }))).slot;
  names.set(closedSlot.id, '{slot closed}');
  await ok(h.request('/v1/prasada/stock', w.officer.a, { slot: closedSlot.id, capacity: 5, status: 'closed', reason: 'Kitchen closed tonight' }), 200);
  const coupon = async (label: string, slot: string, quantity: number, fields: Record<string, unknown> = {}) => {
    const c = (await ok(w.issue(slot, quantity, fields))).coupon; names.set(c.id, '{coupon ' + label + '}'); return c;
  };
  const notServed = await coupon('not served', k.freeSlot.id, 3);
  const partly = await coupon('partly served', k.freeSlot.id, 4); await ok(w.fulfil(partly.id, 1), 200);
  const served = await coupon('served', k.freeSlot.id, 2); await ok(w.fulfil(served.id), 200);
  const paid = await coupon('paid', k.paidSlot.id, 2, { payment: { mode: 'cash' } });
  const cancelled = await coupon('cancelled', k.paidSlot.id, 1, { payment: { mode: 'card', reference: 'CARD-SYN-1' } });
  await ok(h.request('/v1/prasada/coupons/cancel', w.server.a, { coupon: cancelled.id, reason: 'Devotee left early' }), 200);
  const later = await coupon('tomorrow', tomorrow.id, 2);

  // Kitchen: two ingredients, stock lots, one plan being cooked and one closed.
  const rice = (await ok(h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const ghee = (await ok(h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'GHEE', name: 'Ghee', unit: 'ml' }))).ingredient;
  names.set(rice.id, '{ingredient rice}'); names.set(ghee.id, '{ingredient ghee}');
  const lot = async (ingredient: string, lotCode: string, quantity: number) => {
    const l = (await ok(h.request('/v1/kitchen/lots', w.kitchen, { ingredient, lotCode, supplier: 'Synthetic Stores', quantity, expiresOn: w.day(5) }))).lot;
    names.set(l.id, '{lot ' + lotCode + '}'); return l;
  };
  await lot(rice.id, 'R-1', 20000); await lot(ghee.id, 'G-1', 5000);
  const gone = await lot(rice.id, 'R-OLD', 1000);
  await ok(h.request('/v1/kitchen/lots/discard', w.kitchen, { lot: gone.id, reason: 'Damp and spoiled' }), 200);
  const cookSlot = (await ok(h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.today, start: '11:00', end: '15:00', capacity: 10 }))).slot;
  names.set(cookSlot.id, '{slot being cooked}');
  const plan = (await ok(h.request('/v1/kitchen/plans', w.kitchen, { slot: cookSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 150 }, { ingredient: ghee.id, perUnit: 10 }] }))).plan;
  names.set(plan.id, '{plan being cooked}');
  const batch = (await ok(h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 6 }))).batch; names.set(batch.id, '{batch}');
  await ok(h.request('/v1/kitchen/wastage', w.kitchen, { batch: batch.id, quantity: 1, reason: 'Dropped at the counter' }), 200);
  const doneSlot = (await ok(h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.today, start: '06:30', end: '23:00', capacity: 4 }))).slot;
  names.set(doneSlot.id, '{slot cooked and closed}');
  const donePlan = (await ok(h.request('/v1/kitchen/plans', w.kitchen, { slot: doneSlot.id, shift: 'morning', plannedQty: 4, menu: [{ ingredient: rice.id, perUnit: 100 }] }))).plan;
  names.set(donePlan.id, '{plan closed}');
  const doneBatch = (await ok(h.request('/v1/kitchen/batches', w.kitchen, { plan: donePlan.id, quantity: 4 }))).batch; names.set(doneBatch.id, '{batch closed}'); await w.release(doneBatch);
  const doneCoupon = await coupon('from closed plan', doneSlot.id, 4); await ok(w.fulfil(doneCoupon.id), 200);
  await ok(h.request('/v1/kitchen/plans/close', w.kitchen, { plan: donePlan.id }), 200);

  // ---- The roles a live temple runs on, besides the world's own personas. ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const admin = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'prasada-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');
  w.minute();
  const sessions: Record<string, string> = {
    admin, officer: w.officer.a, finalOfficer, rateApprover: w.rateApprover.a, kitchen: w.kitchen, server: w.server.a, cashier: w.cashier, accountant,
    auditor: w.auditor, gate: w.gate, otherServer: w.server.b, operator: w.operator, approver: w.approver, ministryFinance: w.ministryFinance,
  };
  // `k` holds the offerings (free, paid) and slots; the coupons keep their own names so one never hides the other.
  const records = { ...k, notServed, partly, served, couponPaid: paid, cancelled, later, plan, donePlan, cookSlot, tomorrow, closedSlot, asked, noPrice };
  return { w, h, names, sessions, records, code: w.code('a'), today: w.today, day: w.day };
}
