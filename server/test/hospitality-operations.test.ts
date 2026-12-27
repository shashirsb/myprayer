// Module 6 operations: housekeeping (turnover from check-out, scoped task queue, cleaning and inspection, readiness release, faults and
// out-of-service with inventory effect, duplicate tasks and concurrent updates, two-temple isolation) and kitchen production (plans and
// shifts, ingredient lots, batches with best-before, serving drawn from batches, wastage and reconciliation, scoped roles). Synthetic only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoAccommodationSupervisor, demoLogin, demoPerson } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

async function housekeepingWorld() {
  const w = await hospitalityWorld();
  const r = await w.rooms('a', 2);
  const room = async (label: string, roomType = r.paid.id, who = w.officer.a) => w.h.request('/v1/accommodation/rooms', who, { roomType, label });
  return { w, r, room };
}

test('housekeeping: rooms are registered per room type, never beyond its units; check-in takes ready rooms; check-out creates one turnover task per room', async () => {
  const { w, r, room } = await housekeepingWorld();
  assert.equal((await room('101', r.paid.id, w.desk.a)).status, 403, 'front desk cannot register rooms');
  assert.equal((await room('101')).status, 201);
  assert.equal((await room('101')).json().error, 'room_label_taken');
  assert.equal((await room('102')).status, 201);
  assert.equal((await room('103')).json().error, 'rooms_exceed_units');
  const b1 = (await w.ok(w.book('a', r.paid.id))).booking;
  const b2 = (await w.ok(w.book('a', r.paid.id))).booking;
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b1.id, roomLabels: '999' })).json().error, 'room_not_found');
  const in1 = await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b1.id, roomLabels: '102' }), 200);
  assert.deepEqual(in1.booking.checkedIn.roomLabels, ['102']);
  assert.equal((await w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b2.id, roomLabels: '102' })).json().error, 'room_not_ready');
  const in2 = await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b2.id }), 200);
  assert.deepEqual(in2.booking.checkedIn.roomLabels, ['101'], 'the first ready room is taken');
  const out = await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: b1.id }), 200);
  assert.equal(out.booking.status, 'checked_out');
  const again = await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: b1.id }), 200);
  assert.equal(again.replayed, true);
  const tasks = await w.h.hospitalityStore.find('tasks', { institution: w.temple('a') });
  assert.equal(tasks.length, 1, 'a retried check-out creates no duplicate task');
  assert.deepEqual([tasks[0].roomLabel, tasks[0].kind, tasks[0].status], ['102', 'turnover', 'open']);
  const rooms = await w.h.hospitalityStore.find('rooms', { institution: w.temple('a') });
  assert.deepEqual(rooms.map(x => x.label + ':' + x.status).sort(), ['101:occupied', '102:dirty']);
});

test('housekeeping: claim, clean, independent inspection (fail then pass), readiness release; wrong roles and self-inspection are refused', async () => {
  const { w, r, room } = await housekeepingWorld();
  await room('101');
  const b = (await w.ok(w.book('a', r.paid.id))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b.id }), 200);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: b.id }), 200);
  const [task] = await w.h.hospitalityStore.find('tasks', { institution: w.temple('a') });
  const roomId = task.roomId;
  const supervisor = w.supervisor, selfSupervisor = w.selfSupervisor, housekeeper = w.housekeeper;
  for (const who of [w.server.a, w.auditor]) assert.equal((await w.h.request('/v1/housekeeping/tasks/assign', who, { task: task.id })).status, 403);
  // The front desk (room.checkin) sends rooms to a named housekeeper from the booking page (Shashi, 2026-12-15) but never takes one itself.
  assert.equal((await w.h.request('/v1/housekeeping/tasks/assign', w.desk.a, { task: task.id })).json().error, 'choose_who');
  assert.equal((await w.h.request('/v1/housekeeping/tasks/start', housekeeper, { task: task.id })).json().error, 'task_not_assigned_to_you');
  // Concurrent claims: exactly one succeeds.
  const taskPage = '/temple/accommodation/housekeeping/tasks/' + task.id;
  const supervisorPage = await w.h.request(taskPage, supervisor);
  assert.equal(supervisorPage.status, 200);
  assert.ok(supervisorPage.text.includes('select name="to"'));
  assert.ok(!supervisorPage.text.includes('input name="to"'));
  assert.ok(!(await w.h.request(taskPage, housekeeper)).text.includes('select name="to"'));
  const claims = await Promise.all([w.h.request('/v1/housekeeping/tasks/assign', housekeeper, { task: task.id }), w.h.request('/v1/housekeeping/tasks/assign', housekeeper, { task: task.id })]);
  assert.deepEqual(claims.map(c => c.status).sort(), [200, 409]);
  assert.equal(claims.find(c => c.status === 409)!.json().error, 'task_already_assigned');
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', housekeeper, { task: task.id }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', roomId))!.status, 'cleaning');
  await w.ok(w.h.request('/v1/housekeeping/tasks/complete', housekeeper, { task: task.id, note: 'Linen changed' }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', roomId))!.status, 'inspection');
  assert.equal((await w.h.request('/v1/housekeeping/rooms/release', supervisor, { room: roomId })).json().error, 'room_work_open', 'not before inspection');
  // The cleaner (demo person) holds a supervisor assignment too: they still cannot inspect their own work.
  assert.equal((await w.h.request('/v1/housekeeping/tasks/inspect', selfSupervisor, { task: task.id, result: 'pass', note: 'Fine' })).json().error, 'self_review_refused');
  assert.equal((await w.h.request('/v1/housekeeping/tasks/inspect', housekeeper, { task: task.id, result: 'pass', note: 'Fine' })).status, 403);
  await w.ok(w.h.request('/v1/housekeeping/tasks/inspect', supervisor, { task: task.id, result: 'fail', note: 'Bathroom not cleaned' }), 200);
  assert.equal((await w.h.hospitalityStore.get('rooms', roomId))!.status, 'dirty');
  assert.equal((await w.h.hospitalityStore.get('tasks', task.id))!.assignedTo, demoPerson, 'a failed inspection goes back to the cleaner');
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', housekeeper, { task: task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/complete', housekeeper, { task: task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/inspect', supervisor, { task: task.id, result: 'pass', note: 'Clean' }), 200);
  assert.equal((await w.h.request('/v1/housekeeping/rooms/release', housekeeper, { room: roomId })).status, 403, 'the housekeeper cannot release readiness');
  const released = await w.ok(w.h.request('/v1/housekeeping/rooms/release', supervisor, { room: roomId }), 200);
  assert.equal(released.room.status, 'ready');
  assert.equal((await w.h.request('/v1/housekeeping/rooms/release', supervisor, { room: roomId })).json().error, 'room_already_ready');
  // The next guest can take the room.
  const next = (await w.ok(w.book('a', r.paid.id))).booking;
  assert.deepEqual((await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: next.id }), 200)).booking.checkedIn.roomLabels, ['101']);
  const events = (await w.h.events()).filter(e => e.action.startsWith('housekeeping.'));
  assert.ok(events.some(e => e.action === 'housekeeping.task.inspect' && e.outcome === 'denied' && e.reason === 'self_review_refused'));
  assert.ok(events.filter(e => e.outcome === 'allowed').length >= 9);
  assert.equal((await w.h.request('/temple/accommodation/housekeeping', housekeeper)).status, 200);
  assert.equal((await w.h.request('/temple/accommodation/housekeeping/tasks/' + task.id, supervisor)).status, 200);
});

test('housekeeping: a fault cancels open turnover work and needs maintenance; out of service blocks nights for sale and returns through inspection', async () => {
  const { w, r, room } = await housekeepingWorld();
  const r101 = (await room('101')).json().room, r102 = (await room('102')).json().room;
  const fault = await w.ok(w.h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: r101.id, note: 'Leaking tap in bathroom' }));
  assert.equal(fault.task.kind, 'maintenance');
  assert.equal((await w.h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: r101.id, note: 'Second report' })).json().error, 'fault_already_open');
  assert.equal((await w.h.hospitalityStore.get('rooms', r101.id))!.status, 'maintenance');
  await w.ok(w.h.request('/v1/housekeeping/tasks/assign', w.housekeeper, { task: fault.task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', w.housekeeper, { task: fault.task.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: fault.task.id, note: 'Washer replaced' }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/inspect', w.supervisor, { task: fault.task.id, result: 'pass', note: 'Fixed' }), 200);
  await w.ok(w.h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: r101.id }), 200);
  // Out of service for two nights: the room type's availability drops by one on those nights.
  const nightBefore = (await w.h.hospitalityStore.find('nights', { roomTypeId: r.paid.id })).find(n => n.date === w.today);
  assert.equal(nightBefore?.blocked ?? 0, 0);
  assert.equal((await w.h.request('/v1/housekeeping/rooms/out-of-service', w.housekeeper, { room: r102.id, from: w.today, to: w.day(2), reason: 'Repainting' })).status, 403);
  const oos = await w.ok(w.h.request('/v1/housekeeping/rooms/out-of-service', w.supervisor, { room: r102.id, from: w.today, to: w.day(2), reason: 'Repainting walls' }), 200);
  assert.equal(oos.room.status, 'out_of_service');
  const blocked = (await w.h.hospitalityStore.find('nights', { roomTypeId: r.paid.id })).filter(n => n.blocked === 1).map(n => n.date).sort();
  assert.deepEqual(blocked, [w.today, w.day(1)]);
  await w.ok(w.book('a', r.paid.id));
  assert.equal((await w.book('a', r.paid.id)).json().error, 'no_availability', 'one of two rooms is out of service');
  const back = await w.ok(w.h.request('/v1/housekeeping/rooms/return', w.supervisor, { room: r102.id }), 200);
  assert.equal(back.room.status, 'inspection');
  assert.equal((await w.h.hospitalityStore.find('nights', { roomTypeId: r.paid.id })).filter(n => n.blocked > 0).length, 0, 'remaining nights released');
  await w.ok(w.h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: r102.id }), 200);
});

test('housekeeping: temple isolation; temple B staff cannot see or act on temple A rooms and tasks', async () => {
  const { w, r, room } = await housekeepingWorld();
  const r101 = (await room('101')).json().room;
  const b = (await w.ok(w.book('a', r.paid.id))).booking;
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b.id }), 200);
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: b.id }), 200);
  const [task] = await w.h.hospitalityStore.find('tasks', { institution: w.temple('a') });
  const supervisorB = await w.h.signIn(demoAccommodationSupervisor, 'accommodation-supervisor@temple-b');
  const housekeeperB = await w.h.signIn(demoLogin, 'housekeeper@temple-b');
  for (const [path, body, who] of [['/v1/housekeeping/tasks/assign', { task: task.id }, housekeeperB], ['/v1/housekeeping/tasks/inspect', { task: task.id, result: 'pass', note: 'x' }, supervisorB],
    ['/v1/housekeeping/rooms/release', { room: r101.id }, supervisorB], ['/v1/housekeeping/rooms/fault', { room: r101.id, note: 'Cross-temple report' }, housekeeperB],
    ['/v1/accommodation/rooms', { roomType: r.paid.id, label: '201' }, w.officer.b]] as const) {
    assert.equal((await w.h.request(path, who, body)).status, 403, path);
  }
  const pageB = await w.h.request('/temple/accommodation/housekeeping', housekeeperB);
  assert.equal(pageB.status, 200);
  // A room number is its own element text; the bare digits "101" can also occur inside generated ids and times, which made this check flaky in CI.
  assert.ok(!/>\s*101\s*</.test(pageB.text) && !/\b(Room|room)\s+101\b/.test(pageB.text), 'temple B board does not list temple A rooms');
  assert.equal((await w.h.request('/temple/accommodation/housekeeping/tasks/' + task.id, housekeeperB)).status, 404);
  const denied = (await w.h.events()).filter(e => e.action.startsWith('housekeeping.') && e.outcome === 'denied');
  assert.ok(denied.length >= 4 && denied.every(e => e.institution !== w.temple('a') || e.reason !== undefined));
});

async function kitchenWorld() {
  const w = await hospitalityWorld();
  const k = await w.kitchenSetup('a', 10);
  const rice = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'RICE', name: 'Rice', unit: 'g' }))).ingredient;
  const dal = (await w.ok(w.h.request('/v1/kitchen/ingredients', w.kitchen, { code: 'DAL', name: 'Toor dal', unit: 'g' }))).ingredient;
  const lot = (ingredient: string, lotCode: string, quantity: number, expiresOn: string) => w.h.request('/v1/kitchen/lots', w.kitchen, { ingredient, lotCode, supplier: 'Synthetic Stores', quantity, expiresOn });
  return { w, k, rice, dal, lot };
}

test('kitchen: lots are received and used earliest-expiry first; a plan sets the slot capacity; batches need stock and never exceed the plan', async () => {
  const { w, k, rice, dal, lot } = await kitchenWorld();
  assert.equal((await w.h.request('/v1/kitchen/ingredients', w.server.a, { code: 'SALT', name: 'Salt', unit: 'g' })).status, 403);
  await w.ok(lot(rice.id, 'R-LATE', 5000, w.day(30)));
  await w.ok(lot(rice.id, 'R-EARLY', 1000, w.day(3)));
  await w.ok(lot(dal.id, 'D-1', 2000, w.day(10)));
  assert.equal((await lot(rice.id, 'R-OLD', 100, w.day(-1))).json().error, 'lot_already_expired');
  assert.equal((await lot(rice.id, 'R-EARLY', 100, w.day(3))).json().error, 'lot_already_received');
  await w.ok(w.issue(k.freeSlot.id, 3));
  assert.equal((await w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 2, menu: [{ ingredient: rice.id, perUnit: 150 }] })).json().error, 'capacity_below_allocated');
  assert.equal((await w.h.request('/v1/kitchen/plans', w.server.a, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 8, menu: [{ ingredient: rice.id, perUnit: 150 }] })).status, 403);
  // Form-shaped menu rows (menu.0.ingredient …) with an empty spare row.
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 8,
    menu: { 0: { ingredient: rice.id, perUnit: '150' }, 1: { ingredient: dal.id, perUnit: '50' }, 2: { ingredient: '', perUnit: '' } } }))).plan;
  assert.equal(plan.menu.length, 2);
  assert.equal((await w.h.hospitalityStore.get('slots', k.freeSlot.id))!.capacity, 8, 'the plan sets the capacity');
  assert.equal((await w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 8, menu: [{ ingredient: rice.id, perUnit: 1 }] })).json().error, 'plan_already_exists');
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 9 })).json().error, 'exceeds_plan');
  // 5 units × 150 g = 750 g rice: all from the earliest lot (1000 g).
  const b1 = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 5 }))).batch; await w.release(b1);
  assert.deepEqual(b1.lotsUsed.map((l: { lotCode: string; quantity: number }) => l.lotCode + ':' + l.quantity).sort(), ['D-1:250', 'R-EARLY:750']);
  // 3 more × 150 g = 450 g: 250 g left in R-EARLY, then 200 g from R-LATE.
  const b2 = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 3 }))).batch; await w.release(b2);
  assert.deepEqual(b2.lotsUsed.filter((l: { ingredientId: string }) => l.ingredientId === rice.id).map((l: { lotCode: string; quantity: number }) => l.lotCode + ':' + l.quantity), ['R-EARLY:250', 'R-LATE:200']);
  assert.match(b1.batchCode, /^B-\d{8}-\d{3}$/);
  const lots = await w.h.hospitalityStore.find('lots', { institution: w.temple('a') });
  assert.equal(lots.find(l => l.lotCode === 'R-EARLY')!.status, 'depleted');
  assert.equal(lots.find(l => l.lotCode === 'R-LATE')!.remaining, 4800);
  // Short stock is refused before any change.
  const plan2Slot = (await w.ok(w.h.request('/v1/prasada/slots', w.officer.a, { offering: k.free.id, date: w.day(1), start: '06:00', end: '22:00', capacity: 50 }))).slot;
  const plan2 = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: plan2Slot.id, shift: 'morning', plannedQty: 50, menu: [{ ingredient: dal.id, perUnit: 100 }] }))).plan;
  assert.equal((await w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan2.id, quantity: 50 })).json().error, 'insufficient_stock');
  assert.equal((await w.h.hospitalityStore.find('lots', { institution: w.temple('a') })).find(l => l.lotCode === 'D-1')!.remaining, 1600);
});

test('kitchen: serving draws from batches first-expiring first; a passed best-before is refused; wastage and plan close reconcile served against coupons', async () => {
  const { w, k, rice, lot } = await kitchenWorld();
  await w.ok(lot(rice.id, 'R-1', 10000, w.day(5)));
  const plan = (await w.ok(w.h.request('/v1/kitchen/plans', w.kitchen, { slot: k.freeSlot.id, shift: 'midday', plannedQty: 10, menu: [{ ingredient: rice.id, perUnit: 100 }] }))).plan;
  // No shelf life is assumed: the item's approved shelf life (4 h here) sets each batch's best-before.
  await w.ok(w.h.request('/v1/prasada/shelf-life', w.officer.a, { offering: k.free.id, hours: 4, reference: 'Synthetic product specification SPEC-4H' }));
  await w.ok(w.h.request('/v1/prasada/shelf-life/decide', w.rateApprover.a, { offering: k.free.id, decision: 'approve', reason: 'Matches the specification' }), 200);
  const c1 = (await w.ok(w.issue(k.freeSlot.id, 4))).coupon;
  assert.equal((await w.fulfil(c1.id, 1)).json().error, 'no_produced_stock', 'a planned slot serves only produced food');
  const b1 = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 3 }))).batch; await w.release(b1);
  w.h.advance(60 * 60_000);
  const b2 = (await w.ok(w.h.request('/v1/kitchen/batches', w.kitchen, { plan: plan.id, quantity: 4 }))).batch; await w.release(b2);
  const served = await w.ok(w.fulfil(c1.id, 4), 200);
  const drawn = served.coupon.fulfilments[0].batches.map((x: { batchCode: string; quantity: number }) => x.batchCode + ':' + x.quantity);
  assert.deepEqual(drawn, [b1.batchCode + ':3', b2.batchCode + ':1']);
  // Best-before (4 h) of the second batch passes: its remaining 3 cannot be served.
  w.h.advance(4 * 60 * 60_000);
  // Sessions last 4 hours: sign in again after the clock moved.
  w.h.resetSessions();
  w.kitchen = await w.h.signIn(demoLogin, 'kitchen-lead@temple-a');
  w.server.a = await w.h.signIn(demoLogin, 'meal-worker@temple-a');
  w.cashier = await w.h.signIn(demoLogin, 'cashier@temple-a');
  const c2 = (await w.ok(w.issue(k.freeSlot.id, 2))).coupon;
  assert.equal((await w.fulfil(c2.id, 1)).json().error, 'batch_expired');
  assert.equal((await w.h.request('/v1/kitchen/wastage', w.server.a, { batch: b2.id, quantity: 3, reason: 'Best-before passed' })).status, 403);
  assert.equal((await w.h.request('/v1/kitchen/wastage', w.kitchen, { batch: b2.id, quantity: 4, reason: 'Best-before passed' })).json().error, 'quantity_exceeds_remaining');
  assert.equal((await w.h.request('/v1/kitchen/plans/close', w.kitchen, { plan: plan.id })).json().error, 'stock_on_hand');
  await w.ok(w.h.request('/v1/kitchen/wastage', w.kitchen, { batch: b2.id, quantity: 3, reason: 'Best-before passed' }), 200);
  const closed = (await w.ok(w.h.request('/v1/kitchen/plans/close', w.kitchen, { plan: plan.id }), 200)).plan;
  assert.deepEqual([closed.closed.produced, closed.closed.served, closed.closed.wasted, closed.closed.couponsServed, closed.closed.variance], [7, 4, 3, 4, 0]);
  assert.equal((await w.issue(k.freeSlot.id, 1)).json().error, 'slot_closed');
  // Free (unplanned) slots keep the pilot behaviour: no batches needed.
  const unplanned = (await w.ok(w.issue(k.paidSlot.id, 1, { payment: { mode: 'cash' } }, w.cashier))).coupon;
  assert.equal((await w.ok(w.fulfil(unplanned.id, 1), 200)).coupon.fulfilments[0].batches, undefined);
  assert.equal((await w.h.request('/temple/kitchen', w.kitchen)).status, 200);
  assert.equal((await w.h.request('/temple/kitchen/plans/' + plan.id + '?day=' + w.today, w.kitchen)).status, 200);
  // Temple B kitchen staff see nothing of temple A and cannot act on it.
  const kitchenB = await w.h.signIn(demoLogin, 'meal-worker@temple-b');
  assert.equal((await w.h.request('/v1/kitchen/batches', kitchenB, { plan: plan.id, quantity: 1 })).status, 403);
  assert.equal((await w.h.request('/temple/kitchen/plans/' + plan.id + '?day=' + w.today, kitchenB)).status, 404);
});

// Shashi, 2026-12-15: one booking page runs the whole stay. The front desk (room.checkin) sends a named person to clean or repair the room
// while the guest stays, sends the room to cleaning after check-out, and checks and puts back a room it did not clean itself.
test('stay page: cleaning and repairs sent to a named person during the stay, then turnover, check and put back for the next guest', async () => {
  const { w, r, room } = await housekeepingWorld();
  await room('101');
  const b = (await w.ok(w.book('a', r.paid.id))).booking;
  const send = (body: Record<string, unknown>, who = w.desk.a) => w.h.request('/v1/accommodation/stay/requests', who, { booking: b.id, requestKey: 'stay-' + Math.random().toString(36).slice(2, 12), ...body });
  assert.equal((await send({ kind: 'cleaning', to: demoPerson })).json().error, 'guest_not_staying', 'nothing is sent before check-in');
  await w.ok(w.h.request('/v1/accommodation/bookings/check-in', w.desk.a, { booking: b.id, roomLabels: '101' }), 200);
  // The booking page shows the during-stay actions to the front desk.
  const staying = await w.h.request('/temple/accommodation/bookings/' + b.id, w.desk.a);
  assert.match(staying.text, /data-stay-step="during"/);
  assert.match(staying.text, /data-form="stay-cleaning"/);
  // Only the front desk or housekeeping supervisors send; only crew members can be named; a repair needs a description.
  for (const who of [w.server.a, w.auditor, w.housekeeper]) assert.equal((await send({ kind: 'cleaning', to: demoPerson }, who)).status, 403);
  assert.equal((await send({ kind: 'cleaning', to: 'syn-nobody' })).json().error, 'not_a_housekeeper');
  assert.equal((await send({ kind: 'repair', to: demoPerson, note: 'tap' })).json().error, 'reason_required');
  const key = 'stay-retry-0001';
  const cleaning = await w.ok(send({ kind: 'cleaning', to: demoPerson, note: 'Fresh towels', requestKey: key }));
  assert.deepEqual([cleaning.task.kind, cleaning.task.status, cleaning.task.stay, cleaning.task.assignedTo], ['service', 'assigned', true, demoPerson]);
  assert.equal((await send({ kind: 'cleaning', to: demoPerson, note: 'Fresh towels', requestKey: key })).json().task.id, cleaning.task.id, 'a retry sends nobody twice');
  assert.equal((await send({ kind: 'cleaning', to: demoPerson })).json().error, 'cleaning_already_sent');
  const repair = await w.ok(send({ kind: 'repair', to: demoPerson, note: 'Bathroom tap is leaking' }));
  // The housekeeper does the cleaning; the room stays occupied; the work ends when they press done.
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', w.housekeeper, { task: cleaning.task.id }), 200);
  const done = await w.ok(w.h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: cleaning.task.id }), 200);
  assert.equal(done.task.status, 'resolved');
  assert.equal((await w.h.hospitalityStore.find('rooms', { institution: w.temple('a'), label: '101' }))[0].status, 'occupied');
  // The front desk records the repair as done (maintenance staff may not use the housekeeping queue); only stay work can be closed so.
  assert.equal((await w.h.request('/v1/accommodation/stay/done', w.server.a, { task: repair.task.id })).status, 403);
  assert.equal((await w.ok(w.h.request('/v1/accommodation/stay/done', w.desk.a, { task: repair.task.id }), 200)).task.status, 'resolved');
  // Check-out: the room goes to cleaning; the desk sends it to a named housekeeper (never to itself).
  await w.ok(w.h.request('/v1/accommodation/bookings/check-out', w.desk.a, { booking: b.id }), 200);
  const [turn] = (await w.h.hospitalityStore.find('tasks', { institution: w.temple('a') })).filter(t => t.kind === 'turnover');
  assert.equal((await w.h.request('/v1/housekeeping/tasks/assign', w.desk.a, { task: turn.id })).json().error, 'choose_who');
  await w.ok(w.h.request('/v1/housekeeping/tasks/assign', w.desk.a, { task: turn.id, to: demoPerson }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/start', w.housekeeper, { task: turn.id }), 200);
  await w.ok(w.h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: turn.id }), 200);
  // The desk here is the same person who cleaned: it cannot check its own cleaning. A different supervisor checks and puts it back in one step.
  assert.equal((await w.h.request('/v1/housekeeping/tasks/check-and-release', w.desk.a, { task: turn.id, result: 'pass', note: 'Clean and ready' })).json().error, 'self_review_refused');
  const back = await w.ok(w.h.request('/v1/housekeeping/tasks/check-and-release', w.supervisor, { task: turn.id, result: 'pass', note: 'Clean and ready' }), 200);
  assert.equal(back.room.status, 'ready');
  const after = await w.h.request('/temple/accommodation/bookings/' + b.id, w.desk.a);
  assert.match(after.text, /data-stay-stage="5"/, 'the booking page shows the room back for the next guest');
});

test('rooms and prices: codes are made from the name when left out; room numbers are added in one go', async () => {
  const w = await hospitalityWorld();
  const facility = (await w.ok(w.h.request('/v1/accommodation/facilities', w.officer.a, { name: 'Yatri Nivas', location: 'Near the north gate' }))).facility;
  assert.match(facility.code, /^YN-[0-9A-F]{4}$/);
  const type = (await w.ok(w.h.request('/v1/accommodation/room-types', w.officer.a, { facility: facility.id, name: 'Double room', units: 3, maxGuests: 2, charge: 'free' }))).roomType;
  assert.match(type.code, /^DR-[0-9A-F]{4}$/);
  assert.equal((await w.h.request('/v1/accommodation/facilities', w.officer.a, { code: 'bad code!', name: 'Annexe', location: 'South gate' })).status, 400, 'a code that is given is still checked');
  assert.equal((await w.h.request('/v1/accommodation/rooms/bulk', w.desk.a, { roomType: type.id, labels: '101, 102' })).status, 403);
  const added = await w.ok(w.h.request('/v1/accommodation/rooms/bulk', w.officer.a, { roomType: type.id, labels: '101, 102\n102' }));
  assert.deepEqual(added.rooms.map((x: { label: string }) => x.label), ['101', '102']);
  assert.equal((await w.h.request('/v1/accommodation/rooms/bulk', w.officer.a, { roomType: type.id, labels: '103, 104' })).json().error, 'rooms_exceed_units');
});
