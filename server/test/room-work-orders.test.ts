// M06-04 / M08-03 (Pre-GCP batch 1): a room fault raised against a registered asset runs its repair as an asset work order. The room's
// maintenance task cannot be completed until the order is repaired with evidence and signed off by a different authorised person; only then
// can it be inspected and the room released Ready, and only then is tonight sellable. The fault reporter needs the asset fault-report
// permission to link; assets of another temple are refused; an asset's open order is joined, never duplicated. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoAssetCustodian, demoContractor, demoMaintenanceSupervisor, demoWorksCertifier } from '../dev/demo.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { verifyChain } from '../src/evidence.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

async function world() {
  const w = await hospitalityWorld();
  const { h } = w;
  w.minute();
  const clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  const maintenance = await h.signIn(demoMaintenanceSupervisor, 'maintenance-supervisor@temple-a');
  const contractor = await h.signIn(demoContractor, 'works-contractor@temple-a');
  const certifier = await h.signIn(demoWorksCertifier, 'works-certifier@temple-a');
  const register = async (who: string, name: string) => (await w.ok(h.request('/v1/assets/register', who, { requestKey: w.next('ast'), name, category: 'furniture',
    location: 'Guest house block A', condition: 'good', serialNumber: 'SYN-RM-' + w.next('s').slice(-6) }))).asset as { id: string; number: string };
  const r = await w.rooms('a', 2);
  const room = (await w.ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label: '201' }))).room as { id: string };
  const fault = (fields: Record<string, unknown>, who = w.housekeeper) => h.request('/v1/housekeeping/rooms/fault', who, { room: room.id, note: 'Ceiling fan wobbling and sparking', ...fields });
  return { w, h, clerk, maintenance, contractor, certifier, register, roomType: r.paid, room, fault };
}

test('room fault linked to an asset: the work order must be repaired and independently signed off before the room task completes and the room is released', async () => {
  const x = await world();
  const { w, h } = x;
  const fan = await x.register(x.clerk.a, 'Ceiling fan, room 201');
  const foreign = await x.register(x.clerk.b, 'Ceiling fan, temple B');
  // Refusals: unknown asset, another temple's asset, a bad severity; none creates a task or an order.
  assert.deepEqual([(await x.fault({ asset: '00000000-0000-4000-8000-000000000000' })).status, (await x.fault({ asset: foreign.id })).json().error], [404, 'asset_not_found']);
  assert.equal((await x.fault({ asset: fan.id, severity: 'toString' })).json().error, 'invalid_severity');
  assert.equal((await h.hospitalityStore.find('workOrders', { assetId: fan.id })).length, 0);
  // The front desk may report room faults but not asset faults (MA-4): linking an asset is refused for it.
  const desk = await x.fault({ asset: fan.id }, w.desk.a);
  assert.deepEqual([desk.status, desk.json().error], [403, 'permission_denied']);

  // The housekeeper reports the fault against the fan: one maintenance task and one asset work order, linked both ways.
  const task = (await w.ok(x.fault({ asset: fan.id, severity: 'urgent' }))).task;
  assert.equal(task.kind, 'maintenance');
  assert.equal(task.workOrder.assetId, fan.id);
  assert.equal(task.workOrder.opened, true);
  const order = (await h.hospitalityStore.get('workOrders', task.workOrder.id))!;
  assert.deepEqual([order.status, order.fault.severity, order.dueBy, order.source?.module], ['reported', 'urgent', w.day(1), 'housekeeping']);
  assert.match(order.number, /\/WO\/\d{6}$/);
  assert.equal((await h.hospitalityStore.get('assets', fan.id))!.openWorkOrderId, order.id);
  assert.equal((await h.hospitalityStore.get('rooms', x.room.id))!.status, 'maintenance');
  // Tonight is not sellable against the faulted room (one of two rooms of the type registered; the other unit has no room yet).
  assert.equal((await w.book('a', x.roomType.id, { guests: 1 })).json().error, 'rooms_not_ready');

  // The housekeeper cannot complete the room task while the work order is open.
  await w.ok(h.request('/v1/housekeeping/tasks/assign', w.housekeeper, { task: task.id }), 200);
  await w.ok(h.request('/v1/housekeeping/tasks/start', w.housekeeper, { task: task.id }), 200);
  const early = await h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: task.id, note: 'Fan looks fine' });
  assert.deepEqual([early.status, early.json().error], [409, 'work_order_open']);
  // Asset module: assign to the bound contractor, repair with a photo, sign-off by the works certifier.
  await w.ok(h.request('/v1/assets/work-orders/assign', x.maintenance, { workOrder: order.id, assignee: 'demo-contractor|works-contractor@temple-a' }), 200);
  assert.equal((await h.raw('/v1/assets/evidence?purpose=repair&workOrder=' + order.id, x.contractor, jpeg(4))).status, 201);
  await w.ok(h.request('/v1/assets/work-orders/repair', x.contractor, { workOrder: order.id, summary: 'Replaced the fan regulator and rewired', conditionAfter: 'good' }), 200);
  const repairedOnly = await h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: task.id });
  assert.deepEqual([repairedOnly.status, repairedOnly.json().error], [409, 'work_order_open'], 'repaired is not enough: sign-off is required');
  await w.ok(h.request('/v1/assets/work-orders/sign-off', x.certifier, { workOrder: order.id, decision: 'approve', note: 'Checked: fan steady, no sparking' }), 200);
  assert.equal((await h.hospitalityStore.get('workOrders', order.id))!.status, 'closed');

  // Now the room task completes, a different supervisor inspects, the room is released and tonight sells.
  await w.ok(h.request('/v1/housekeeping/tasks/complete', w.housekeeper, { task: task.id, note: 'Fan repaired under work order' }), 200);
  await w.ok(h.request('/v1/housekeeping/tasks/inspect', w.supervisor, { task: task.id, result: 'pass', note: 'Fan working' }), 200);
  await w.ok(h.request('/v1/housekeeping/rooms/release', w.supervisor, { room: x.room.id }), 200);
  assert.equal((await h.hospitalityStore.get('rooms', x.room.id))!.status, 'ready');
  assert.equal((await w.book('a', x.roomType.id, { guests: 1 })).status, 201);

  // Pages: the task drawer and the room drawer name the work order; the work order drawer names the room.
  assert.match((await h.request('/temple/accommodation/housekeeping/tasks/' + task.id, w.housekeeper)).text, new RegExp(`data-task-work-order="${order.number.replace(/[/]/g, '\\/')}"`));
  assert.match((await h.request('/temple/assets/work-orders/' + order.id, x.maintenance)).text, /data-work-order-source="housekeeping:201"/);
  // Evidence: room fault and the asset order are linked by id; refusals are evidenced; the chain verifies.
  const events = await h.events();
  const roomFault = events.find(e => e.action === 'housekeeping.room.fault' && e.outcome === 'allowed')!;
  assert.equal((roomFault.detail as Record<string, unknown>).workOrder, order.id);
  assert.ok(events.some(e => e.action === 'assets.fault.report' && e.record === order.id && (e.detail as Record<string, unknown>).task === task.id));
  assert.equal(events.filter(e => e.action === 'housekeeping.task.complete' && e.reason === 'work_order_open').length, 2);
  assert.equal(verifyChain(events).ok, true);
});

test('room fault on an asset that already has an open work order joins it; concurrent linked faults on two rooms open one order', async () => {
  const x = await world();
  const { w, h } = x;
  const heater = await x.register(x.clerk.a, 'Shared water heater, block A');
  // A second room of the same type.
  const room2 = (await w.ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: x.roomType.id, label: '202' }))).room as { id: string };
  const [one, two] = await Promise.all([
    x.fault({ asset: heater.id }),
    h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: room2.id, note: 'No hot water in the bathroom', asset: heater.id }),
  ]);
  assert.deepEqual([one.status, two.status], [201, 201], one.text + two.text);
  const orders = await h.hospitalityStore.find('workOrders', { assetId: heater.id });
  assert.equal(orders.length, 1, 'one open order per asset');
  assert.deepEqual([one.json().task.workOrder.id, two.json().task.workOrder.id], [orders[0].id, orders[0].id]);
  assert.deepEqual([one.json().task.workOrder.opened, two.json().task.workOrder.opened].sort(), [false, true]);
  // Without an asset, the earlier behaviour is unchanged (housekeeping repairs it, no order).
  const r = await w.rooms('a', 1);
  const plain = (await w.ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: r.paid.id, label: '301' }))).room as { id: string };
  const t = (await w.ok(h.request('/v1/housekeeping/rooms/fault', w.housekeeper, { room: plain.id, note: 'Door latch loose' }))).task;
  assert.equal(t.workOrder, undefined);
  for (const step of ['assign', 'start', 'complete']) await w.ok(h.request('/v1/housekeeping/tasks/' + step, w.housekeeper, { task: t.id }), 200);
});
