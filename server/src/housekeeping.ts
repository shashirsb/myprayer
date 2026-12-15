// Housekeeping (workstream 1): individual rooms of a room type, the turnover work that check-out creates, cleaning and inspection, readiness
// release, faults and out-of-service periods. Each temple's rooms and tasks are its own; every change is a versioned conditional write with
// evidence, so concurrent updates conflict and retry on fresh data, and duplicate tasks are impossible (unique source key per temple).
//
// Room states: ready → occupied (check-in) → dirty (check-out creates a turnover task) → cleaning → inspection → ready (released by a
//   room.ready.release holder after a passed inspection by someone other than the cleaner). Fault: any state but occupied → maintenance
//   (task) → inspection. Out of service: a supervisor takes a non-occupied room out for dated nights; those nights are blocked in the room
//   type's inventory (the same counters bookings use), so availability drops; returning it early releases the remaining nights.
// Room types without registered rooms keep the earlier behaviour (check-in records free-text room numbers, no turnover tasks).
import { randomUUID } from 'node:crypto';
import { adjustNights } from './accommodation.ts';
import { openFaultOrder } from './assets.ts';
import { assetsPolicy } from './assets-policy.ts';
import { redactText } from './evidence.ts';
import { Refusal, Retry, addDays, daysBetween, hospitalityCore, text, uuidPattern, validDay } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation, Place } from './fund-core.ts';
import type { HistoryEntry, HospitalityStore, HospitalityTx, HousekeepingTask, Room, RoomBooking } from './hospitality-store.ts';
import { istDay } from './settlement.ts';

const labelPattern = /^[A-Za-z0-9][A-Za-z0-9 ./-]{0,15}$/;
const personPattern = /^[A-Za-z0-9._:@-]{3,80}$/;
const entry = (by: string, at: string, action: string, detail?: HistoryEntry['detail']): HistoryEntry => ({ at, by, action, ...(detail ? { detail } : {}) });

// Same-day readiness gate (room types with a registered room roster). Tonight can be sold only against a room that can be checked into today:
// a ready registered room. The night counters already hold a unit for every booking and out-of-service period, so this returns only the
// units the counters do NOT account for:
//   - units without a registered room (check-in takes registered rooms only), and
//   - registered rooms that are not ready and not already held tonight: dirty, cleaning, inspection or maintenance rooms; a room still
//     occupied by a guest whose stay does not include tonight (due out or late); a room out of service on a date that is not tonight.
// An occupied room whose booking holds tonight, or an out-of-service room whose period holds tonight, is already deducted by the counter and
// is not deducted again. Room types without registered rooms return 0 (earlier behaviour). Only tonight is gated: rooms are expected to be
// turned around before a future arrival, so future dates keep the counter availability.
export async function unreadyTonight(reader: Pick<HospitalityTx, 'find' | 'get'>, roomType: { id: string; units: number }, today: string) {
  const rooms = await reader.find('rooms', { roomTypeId: roomType.id });
  if (!rooms.length) return 0;
  let unheld = 0;
  for (const r of rooms) {
    // A ready room on a sanitation hold (module 12, SN-10) cannot be checked into today, so it is not sold for tonight either.
    if (r.status === 'ready' && !r.sanitationHold) continue;
    if (r.status === 'out_of_service' && r.outOfService?.nights.includes(today)) continue;
    if (r.status === 'occupied' && r.bookingId) {
      const b = await reader.get('bookings', r.bookingId);
      if (b && b.status === 'checked_in' && b.nights.includes(today)) continue;
    }
    unheld++;
  }
  return Math.max(roomType.units - rooms.length, 0) + unheld;
}
// Check-in: the booking's rooms must be ready (chosen by label, or the first ready ones). Returns null for a room type with no registered rooms.
export async function occupyRooms(tx: HospitalityTx, booking: RoomBooking, labels: string[], by: string, at: string) {
  const rooms = (await tx.find('rooms', { roomTypeId: booking.roomTypeId })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  if (!rooms.length) return null;
  // Rooms on a sanitation hold (module 12, SN-10) are not ready for a guest.
  const ready = rooms.filter(r => r.status === 'ready' && !r.sanitationHold);
  const chosen = labels.length ? labels.map(l => rooms.find(r => r.label === l)) : ready.slice(0, booking.rooms);
  if (labels.length && labels.length !== booking.rooms) throw new Refusal('room_count_mismatch', 409, { rooms: booking.rooms, labels: labels.length });
  if (chosen.some(r => !r) ) throw new Refusal('room_not_found', 409);
  const notReady = chosen.filter(r => r!.status !== 'ready' || r!.sanitationHold);
  if (chosen.length < booking.rooms || notReady.length) throw new Refusal('room_not_ready', 409, { ready: ready.length, needed: booking.rooms,
    ...(notReady.length ? { status: notReady[0]!.sanitationHold ? 'sanitation_hold' : notReady[0]!.status } : {}) });
  for (const r of chosen) {
    if (!await tx.update('rooms', r!.id, { version: r!.version, status: 'ready' }, { status: 'occupied', bookingId: booking.id, version: r!.version + 1,
      history: [...r!.history, entry(by, at, 'occupied', { booking: booking.number })] })) throw new Retry();
  }
  return { roomIds: chosen.map(r => r!.id), labels: chosen.map(r => r!.label) };
}
// Check-out: each occupied room becomes dirty with one turnover task (unique per booking and room, so a retried check-out adds none).
export async function turnover(tx: HospitalityTx, booking: RoomBooking, by: string, at: string) {
  let created = 0;
  for (const id of booking.roomIds ?? []) {
    const room = await tx.get('rooms', id);
    if (!room) continue;
    if (room.status === 'occupied' && room.bookingId === booking.id) {
      if (!await tx.update('rooms', room.id, { version: room.version, status: 'occupied' }, { status: 'dirty', version: room.version + 1,
        history: [...room.history, entry(by, at, 'vacated', { booking: booking.number })] }, ['bookingId'])) throw new Retry();
    }
    const task: HousekeepingTask = { id: randomUUID(), institution: room.institution, ...(room.jurisdiction ? { jurisdiction: room.jurisdiction } : {}), roomId: room.id, roomLabel: room.label,
      kind: 'turnover', sourceKey: 'turnover|' + booking.id + '|' + room.id, bookingId: booking.id, status: 'open', version: 1, createdBy: by, createdAt: at, updatedAt: at,
      history: [entry(by, at, 'created', { booking: booking.number })], ...(room.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('tasks', task) === 'saved') created++;
  }
  // Cleaning the guest asked for during the stay is no longer needed: the turnover cleaning replaces it. A repair stays open.
  for (const t of (await tx.find('tasks', { bookingId: booking.id })).filter(t => t.stay && t.kind === 'service' && !['resolved', 'cancelled'].includes(t.status)))
    if (!await tx.update('tasks', t.id, { version: t.version }, { status: 'cancelled', version: t.version + 1, updatedAt: at,
      history: [...t.history, entry(by, at, 'cancelled', { reason: 'checked_out' })] })) throw new Retry();
  return created;
}

export function makeHousekeeping(store: HospitalityStore, access: FundAccess, options: HospitalityOptions) {
  const core = hospitalityCore(store, access, options);
  const { operation, event, refuse, require, ownTemple, guarded, can, placeOf, synthetic, activeIn } = core;
  const P = core.policy.permissions;
  const H = P.housekeeping;
  // The supervisor, or the front desk running the stay from the booking page (dispatch).
  const dispatchers = [H.supervise, H.dispatch];
  async function taskIn(op: Operation, id: unknown, permissions: string[]) {
    const task = typeof id === 'string' && uuidPattern.test(id) ? await store.get('tasks', id) : null;
    await require(op, permissions, task ? placeOf(task) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { task: task!, place: placeOf(task!) };
  }
  async function roomIn(op: Operation, id: unknown, permissions: string[]) {
    const room = typeof id === 'string' && uuidPattern.test(id) ? await store.get('rooms', id) : null;
    await require(op, permissions, room ? placeOf(room) : null, typeof id === 'string' ? id.slice(0, 64) : undefined);
    return { room: room!, place: placeOf(room!) };
  }
  // A task step: conditional on the task's version and status; the room moves with it (also version-checked).
  async function step(op: Operation, task: HousekeepingTask, place: Place, from: HousekeepingTask['status'][], to: HousekeepingTask['status'],
    roomFrom: Room['status'][] | null, roomTo: Room['status'] | null, extra: Partial<HousekeepingTask> = {}, detail: Record<string, string | number | boolean> = {},
    precondition?: (tx: HospitalityTx, fresh: HousekeepingTask) => Promise<void>) {
    return guarded(op, place, task.id, async tx => {
      await activeIn(tx, task.institution, 'accommodation', ['suspended']);
      const fresh = (await tx.get('tasks', task.id))!;
      if (!from.includes(fresh.status)) throw new Refusal(fresh.status === to ? 'task_already_' + to : 'invalid_task_state', 409, { status: fresh.status });
      if (precondition) await precondition(tx, fresh);
      const at = tx.now().toISOString();
      const set = { ...extra, status: to, version: fresh.version + 1, updatedAt: at, history: [...fresh.history, entry(op.actor.personId, at, to, detail)] };
      if (!await tx.update('tasks', fresh.id, { version: fresh.version }, set)) throw new Retry();
      if (roomTo) {
        const room = (await tx.get('rooms', fresh.roomId))!;
        if (roomFrom && !roomFrom.includes(room.status)) throw new Refusal('room_state_changed', 409, { roomStatus: room.status });
        if (!await tx.update('rooms', room.id, { version: room.version }, { status: roomTo, version: room.version + 1, history: [...room.history, entry(op.actor.personId, at, roomTo, { task: fresh.kind })] })) throw new Retry();
      }
      await tx.append(event(op, 'allowed', place, fresh.id, { room: fresh.roomId, roomLabel: fresh.roomLabel, kind: fresh.kind, from: fresh.status, to, ...detail }));
      return { ...fresh, ...set } as HousekeepingTask;
    });
  }

  return {
    async overview(session: string) {
      const op = await operation(session, 'housekeeping.overview.read');
      const { temple, place } = await ownTemple(op, H.read, true);
      const linkAsset = assetsPolicy.permissions.report.some(p => can(op, p, place));
      const [rooms, tasks, roomTypes, assets] = await Promise.all([store.find('rooms', { institution: temple.id }, 5000), store.find('tasks', { institution: temple.id }, 20000),
        store.find('roomTypes', { institution: temple.id }, 1000), linkAsset ? store.find('assets', { institution: temple.id }, 5000) : Promise.resolve([])]);
      await store.record(event(op, 'allowed', place, temple.id, { rooms: rooms.length, openTasks: tasks.filter(t => !['passed', 'resolved', 'cancelled'].includes(t.status)).length }));
      const workers = can(op, H.supervise, place) && access.housekeepingWorkers
        ? (await access.housekeepingWorkers(session, temple.id)).filter(id => personPattern.test(id)) : [];
      const counts = Object.fromEntries(['ready', 'occupied', 'dirty', 'cleaning', 'inspection', 'maintenance', 'out_of_service'].map(s => [s, rooms.filter(r => r.status === s).length]));
      return { temple, workers, today: istDay(op.at), personId: op.actor.personId, roomTypes: roomTypes.filter(t => t.status === 'active'),
        rooms: rooms.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })), counts,
        tasks: tasks.filter(t => !['passed', 'resolved', 'cancelled'].includes(t.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        done: tasks.filter(t => ['passed', 'resolved'].includes(t.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 20),
        can: { register: can(op, P.configure, place), work: can(op, H.work, place), supervise: can(op, H.supervise, place), release: can(op, H.release, place),
          report: [H.work, H.supervise, P.booking.write].some(p => can(op, p, place)), linkAsset },
        // Registered assets a room fault can be raised against (asset fault reporters only): number, name, location, open order.
        assets: assets.map(a => ({ id: a.id, number: a.number, name: a.name, location: a.location, openWorkOrderId: a.openWorkOrderId ?? null }))
          .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })) };
    },
    // Register a room (label) of a room type: never more rooms than the type's units.
    async registerRoom(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.room.register');
      const roomType = typeof body.roomType === 'string' && uuidPattern.test(body.roomType) ? await store.get('roomTypes', body.roomType) : null;
      const place = roomType ? placeOf(roomType) : null;
      await require(op, [P.configure], place, typeof body.roomType === 'string' ? body.roomType.slice(0, 64) : undefined);
      const label = typeof body.label === 'string' && labelPattern.test(body.label.trim()) ? body.label.trim() : null;
      if (!label) return refuse(op, 'invalid_room_label', 400, place!, roomType!.id);
      const at = op.at.toISOString();
      const room: Room = { id: randomUUID(), institution: roomType!.institution, ...(roomType!.jurisdiction ? { jurisdiction: roomType!.jurisdiction } : {}), roomTypeId: roomType!.id,
        roomTypeName: roomType!.name, label, status: 'ready', version: 1, history: [entry(op.actor.personId, at, 'registered')], createdBy: op.actor.personId, createdAt: at, ...synthetic(op) };
      return guarded(op, place!, room.id, async tx => {
        await activeIn(tx, room.institution, 'accommodation', ['not_requested', 'suspended']);
        const fresh = (await tx.get('roomTypes', roomType!.id))!;
        if ((await tx.find('rooms', { roomTypeId: fresh.id })).length >= fresh.units) throw new Refusal('rooms_exceed_units', 409, { units: fresh.units });
        if (await tx.insert('rooms', room) === 'duplicate') throw new Refusal('room_label_taken', 409);
        // Serializes registrations of one room type (the unit check above).
        if (!await tx.update('roomTypes', fresh.id, { version: fresh.version }, { version: fresh.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place!, room.id, { roomType: fresh.id, label }));
        return room;
      });
    },
    // A housekeeper claims an open task, or a supervisor assigns it to a named person.
    async assign(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.task.assign');
      const { task, place } = await taskIn(op, body.task, [...dispatchers, H.work]);
      const supervisor = dispatchers.some(p => can(op, p, place));
      const to = supervisor && typeof body.to === 'string' && personPattern.test(body.to) ? body.to : op.actor.personId;
      // The front desk sends a room to a named housekeeper; it cannot take the room for itself (it does not clean).
      if (!body.to && !can(op, H.work, place)) return refuse(op, 'choose_who', 400, place, task.id);
      if (!supervisor && body.to && body.to !== op.actor.personId) return refuse(op, 'permission_denied', 403, place, task.id);
      if (supervisor && to !== op.actor.personId && access.housekeepingWorkers && !(await access.housekeepingWorkers(session, task.institution)).includes(to))
        return refuse(op, 'not_a_housekeeper', 409, place, task.id);
      return step(op, task, place, supervisor ? ['open', 'assigned'] : ['open'], 'assigned', null, null, { assignedTo: to }, { assignedTo: to, claimed: !supervisor });
    },
    async start(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.task.start');
      const { task, place } = await taskIn(op, body.task, [H.work]);
      if (task.assignedTo !== op.actor.personId) return refuse(op, 'task_not_assigned_to_you', 409, place, task.id);
      if (task.stay) return step(op, task, place, ['assigned'], 'in_progress', null, null);
      return step(op, task, place, ['assigned'], 'in_progress', task.kind === 'turnover' ? ['dirty'] : ['maintenance'], task.kind === 'turnover' ? 'cleaning' : null);
    },
    async complete(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.task.complete');
      const { task, place } = await taskIn(op, body.task, [H.work]);
      if (task.assignedTo !== op.actor.personId) return refuse(op, 'task_not_assigned_to_you', 409, place, task.id);
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 2, 250) : '';
      if (note === null) return refuse(op, 'invalid_note', 400, place, task.id);
      // Work during a stay ends when the person who did it marks it done; the guest is in the room.
      if (task.stay) return step(op, task, place, ['in_progress'], 'resolved', null, null, { cleanedBy: op.actor.personId, ...(note ? { note } : {}) }, note ? { note: redactText(note) } : {});
      return step(op, task, place, ['in_progress'], 'cleaned', task.kind === 'turnover' ? ['cleaning'] : ['maintenance'], 'inspection', { cleanedBy: op.actor.personId, ...(note ? { note } : {}) },
        { ...(note ? { note: redactText(note) } : {}), ...(task.workOrder ? { workOrder: task.workOrder.number } : {}) }, async (tx, fresh) => {
          // A fault raised against an asset is repaired through its asset work order (M06-04 / M08-03): the room's maintenance task can be
          // completed only once that order has been repaired and independently signed off (closed) in the asset module.
          if (!fresh.workOrder) return;
          const order = await tx.get('workOrders', fresh.workOrder.id);
          if (!order || order.status !== 'closed') throw new Refusal('work_order_open', 409, { workOrderNumber: fresh.workOrder.number, status: order?.status ?? 'none' });
        });
    },
    // Inspection by a supervisor who did not do the work. Fail sends it back to the same person.
    async inspect(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.task.inspect');
      const { task, place } = await taskIn(op, body.task, dispatchers);
      if (task.cleanedBy === op.actor.personId) return refuse(op, 'self_review_refused', 403, place, task.id);
      const result = body.result === 'pass' || body.result === 'fail' ? body.result : null;
      const note = text(body.note, 3, 250);
      if (!result || (result === 'fail' && !note)) return refuse(op, 'invalid_inspection', 400, place, task.id);
      return result === 'pass'
        ? step(op, task, place, ['cleaned'], task.kind === 'turnover' ? 'passed' : 'resolved', ['inspection'], null, {}, { result, ...(note ? { note: redactText(note) } : {}) })
        : step(op, task, place, ['cleaned'], 'assigned', ['inspection'], task.kind === 'turnover' ? 'dirty' : 'maintenance', {}, { result, note: redactText(note!) });
    },
    // Readiness release: an inspected room whose latest work passed becomes sellable at check-in again.
    async release(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.room.release');
      const { room, place } = await roomIn(op, body.room, [H.release, H.dispatch]);
      return guarded(op, place, room.id, async tx => {
        const fresh = (await tx.get('rooms', room.id))!;
        if (fresh.status === 'ready') throw new Refusal('room_already_ready', 409);
        // An open critical sanitation finding in the room's accommodation area (module 12, SN-10) keeps it out of use until reinspection.
        if (fresh.sanitationHold) throw new Refusal('sanitation_hold', 409, { round: fresh.sanitationHold.roundNumber, area: fresh.sanitationHold.areaCode });
        if (fresh.status !== 'inspection') throw new Refusal('room_not_inspected', 409, { status: fresh.status });
        const tasks = (await tx.find('tasks', { roomId: fresh.id })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const open = tasks.filter(t => !['passed', 'resolved', 'cancelled'].includes(t.status));
        if (open.length) throw new Refusal('room_work_open', 409, { open: open.length });
        const at = tx.now().toISOString();
        if (!await tx.update('rooms', fresh.id, { version: fresh.version, status: 'inspection' }, { status: 'ready', version: fresh.version + 1, history: [...fresh.history, entry(op.actor.personId, at, 'released')] }, ['fault'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { label: fresh.label, roomType: fresh.roomTypeId, lastTask: tasks[0]?.id ?? '' }));
        return { ...fresh, status: 'ready' as const };
      });
    },
    // Fault on a room (not while occupied): maintenance task; the room is not sellable until the work passes inspection and it is released.
    async reportFault(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.room.fault');
      const { room, place } = await roomIn(op, body.room, [H.work, H.supervise, P.booking.write]);
      const note = text(body.note, 5, 250);
      if (!note) return refuse(op, 'reason_required', 400, place, room.id);
      // Optional link to a registered asset of the same temple (M06-04 / M08-03): the repair then runs as an asset work order (assignment,
      // repair evidence and independent sign-off in the asset module). Linking needs the asset fault-report permission as well (MA-4).
      const assetRef = body.asset === undefined || body.asset === '' ? null : body.asset;
      const severity = body.severity === undefined || body.severity === '' ? 'normal' : body.severity;
      let asset: Awaited<ReturnType<typeof store.get<'assets'>>> = null;
      if (assetRef !== null) {
        asset = typeof assetRef === 'string' && uuidPattern.test(assetRef) ? await store.get('assets', assetRef) : null;
        if (!asset || asset.institution !== room.institution) return refuse(op, 'asset_not_found', 404, place, room.id);
        if (!assetsPolicy.permissions.report.some(p => can(op, p, place))) return refuse(op, 'permission_denied', 403, place, room.id, { asset: asset.id });
        if (typeof severity !== 'string' || !Object.hasOwn(assetsPolicy.dueDays, severity)) return refuse(op, 'invalid_severity', 400, place, room.id);
      }
      return guarded(op, place, room.id, async tx => {
        const fresh = (await tx.get('rooms', room.id))!;
        if (fresh.status === 'occupied' || fresh.status === 'out_of_service') throw new Refusal('room_in_use', 409, { status: fresh.status });
        const open = (await tx.find('tasks', { roomId: fresh.id })).filter(t => t.kind === 'maintenance' && !['resolved', 'cancelled'].includes(t.status));
        if (open.length) throw new Refusal('fault_already_open', 409);
        const at = tx.now().toISOString();
        const taskId = randomUUID();
        let workOrder: HousekeepingTask['workOrder'];
        if (asset) {
          // The asset's open order is reused (one open order per asset); otherwise a new order is opened in this transaction.
          const current = (await tx.get('assets', asset.id))!;
          const existing = current.openWorkOrderId ? await tx.get('workOrders', current.openWorkOrderId) : null;
          const registryCode = (await options.registry.temple(current.institution))?.registryCode ?? current.institution;
          const order = existing ?? await openFaultOrder(tx, { id: randomUUID(), assetId: current.id, registryCode, requestKey: 'room-fault-' + taskId,
            fingerprint: 'room-fault|' + fresh.id + '|' + taskId, description: `Room ${fresh.label} fault: ${note}`.slice(0, 300), severity: severity as keyof typeof assetsPolicy.dueDays,
            reportedBy: op.actor.personId, reportedRole: op.actor.assignment!.role, at: tx.now(), evidenceIds: [], synthetic: !!op.actor.synthetic,
            source: { module: 'housekeeping', taskId, roomId: fresh.id, roomLabel: fresh.label, actionNumber: 'room ' + fresh.label } });
          if (!existing) await tx.append(event(op, 'allowed', place, order.id, { workOrder: order.id, workOrderNumber: order.number, asset: current.id, assetNumber: current.number,
            severity: order.fault.severity, dueBy: order.dueBy, source: 'housekeeping', task: taskId, room: fresh.id, roomLabel: fresh.label }, 'assets.fault.report'));
          workOrder = { id: order.id, number: order.number, assetId: current.id, assetNumber: current.number, opened: !existing };
        }
        // Turnover work still open on this room is cancelled: the maintenance task replaces it.
        for (const t of (await tx.find('tasks', { roomId: fresh.id })).filter(t => t.kind === 'turnover' && !['passed', 'cancelled'].includes(t.status))) {
          await tx.update('tasks', t.id, { version: t.version }, { status: 'cancelled', version: t.version + 1, updatedAt: at, history: [...t.history, entry(op.actor.personId, at, 'cancelled', { reason: 'fault' })] });
        }
        const task: HousekeepingTask = { id: taskId, institution: fresh.institution, ...(fresh.jurisdiction ? { jurisdiction: fresh.jurisdiction } : {}), roomId: fresh.id, roomLabel: fresh.label,
          kind: 'maintenance', sourceKey: 'fault|' + fresh.id + '|' + (fresh.version + 1), status: 'open', note, version: 1, createdBy: op.actor.personId, createdAt: at, updatedAt: at,
          ...(workOrder ? { workOrder } : {}),
          history: [entry(op.actor.personId, at, 'created', { note: redactText(note), ...(workOrder ? { workOrder: workOrder.number, asset: workOrder.assetNumber } : {}) })], ...synthetic(op) };
        if (await tx.insert('tasks', task) === 'duplicate') throw new Retry();
        if (!await tx.update('rooms', fresh.id, { version: fresh.version }, { status: 'maintenance', fault: { note, by: op.actor.personId, at }, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'maintenance', { note: redactText(note) })] })) throw new Retry();
        // A ready room leaving service lowers tonight's sellable rooms (unreadyTonight): serialize with same-day bookings of its room type.
        const roomType = await tx.get('roomTypes', fresh.roomTypeId);
        if (roomType && !await tx.update('roomTypes', roomType.id, { version: roomType.version }, { version: roomType.version + 1 })) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { label: fresh.label, task: task.id, note: redactText(note),
          ...(workOrder ? { workOrder: workOrder.id, workOrderNumber: workOrder.number, asset: workOrder.assetId, workOrderOpened: workOrder.opened } : {}) }));
        return task;
      });
    },
    // Work during a stay (booking page): cleaning the guest asked for, or a repair, sent to a named person on the housekeeping crew.
    async stayRequest(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.stay.request');
      const booking = typeof body.booking === 'string' && uuidPattern.test(body.booking) ? await store.get('bookings', body.booking) : null;
      const place = booking ? placeOf(booking) : null;
      await require(op, dispatchers, place, typeof body.booking === 'string' ? body.booking.slice(0, 64) : undefined);
      const kind = body.kind === 'cleaning' ? 'service' as const : body.kind === 'repair' ? 'maintenance' as const : null;
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, kind === 'maintenance' ? 5 : 2, 250) : '';
      const to = typeof body.to === 'string' && personPattern.test(body.to) ? body.to : null;
      const requestKey = typeof body.requestKey === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.requestKey) ? body.requestKey : null;
      const invalid = !kind ? 'invalid_kind' : note === null || (kind === 'maintenance' && !note) ? 'reason_required' : !to ? 'choose_a_person' : !requestKey ? 'invalid_request_key' : null;
      if (invalid) return refuse(op, invalid, 400, place!, booking!.id, { field: invalid === 'reason_required' ? 'note' : invalid === 'choose_a_person' ? 'to' : invalid });
      if (access.housekeepingWorkers && !(await access.housekeepingWorkers(session, booking!.institution, { repair: kind === 'maintenance' })).includes(to!))
        return refuse(op, 'not_a_housekeeper', 409, place!, booking!.id, { field: 'to' });
      if (booking!.status !== 'checked_in') return refuse(op, 'guest_not_staying', 409, place!, booking!.id);
      const roomId = typeof body.room === 'string' && booking!.roomIds?.includes(body.room) ? body.room : booking!.roomIds?.length === 1 ? booking!.roomIds[0] : null;
      if (!roomId) return refuse(op, 'choose_a_room', 400, place!, booking!.id, { field: 'room' });
      return guarded(op, place!, booking!.id, async tx => {
        await activeIn(tx, booking!.institution, 'accommodation', ['suspended']);
        const b = (await tx.get('bookings', booking!.id))!;
        if (b.status !== 'checked_in') throw new Refusal('guest_not_staying', 409, { status: b.status });
        const room = await tx.get('rooms', roomId);
        if (!room || room.status !== 'occupied' || room.bookingId !== b.id) throw new Refusal('room_not_in_this_stay', 409);
        const existing = await tx.find('tasks', { sourceKey: 'stay|' + b.id + '|' + requestKey });
        if (existing.length) return existing[0];
        if ((await tx.find('tasks', { roomId })).some(t => t.stay && t.kind === kind && !['resolved', 'cancelled'].includes(t.status)))
          throw new Refusal(kind === 'service' ? 'cleaning_already_sent' : 'repair_already_sent', 409);
        const at = tx.now().toISOString();
        const task: HousekeepingTask = { id: randomUUID(), institution: room.institution, ...(room.jurisdiction ? { jurisdiction: room.jurisdiction } : {}), roomId: room.id, roomLabel: room.label,
          kind: kind!, stay: true, sourceKey: 'stay|' + b.id + '|' + requestKey, bookingId: b.id, status: 'assigned', assignedTo: to!, ...(note ? { note } : {}), version: 1,
          createdBy: op.actor.personId, createdAt: at, updatedAt: at, history: [entry(op.actor.personId, at, 'created', { booking: b.number, assignedTo: to!, ...(note ? { note: redactText(note) } : {}) })], ...synthetic(op) };
        if (await tx.insert('tasks', task) === 'duplicate') throw new Retry();
        await tx.append(event(op, 'allowed', place!, task.id, { booking: b.number, room: room.id, roomLabel: room.label, kind: kind!, assignedTo: to!, ...(note ? { note: redactText(note) } : {}) }));
        return task;
      });
    },
    // The front desk records that work it sent during a stay is done (for someone who does not use the system, such as maintenance staff).
    async stayDone(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.stay.done');
      const { task, place } = await taskIn(op, body.task, dispatchers);
      if (!task.stay) return refuse(op, 'not_stay_work', 409, place, task.id);
      const note = typeof body.note === 'string' && body.note.trim() ? text(body.note, 2, 250) : '';
      if (note === null) return refuse(op, 'invalid_note', 400, place, task.id);
      return step(op, task, place, ['assigned', 'in_progress'], 'resolved', null, null, { cleanedBy: task.assignedTo, ...(note ? { note } : {}) },
        { recordedBy: op.actor.personId, doneBy: task.assignedTo ?? '', ...(note ? { note: redactText(note) } : {}) });
    },
    // Check a cleaned room and, when it passes, put it straight back for the next guest (booking page): the inspection and the release in turn,
    // each with its own checks (never by the person who cleaned it; refused while other work on the room is open).
    async checkAndRelease(session: string, body: Record<string, unknown>) {
      const task = await this.inspect(session, body);
      if (task.status !== 'passed' && task.status !== 'resolved') return { task, room: null };
      const room = await this.release(session, { room: task.roomId });
      return { task, room };
    },
    // The booking page's view of its rooms: each room's state, the work on it for this stay (cleaning, repairs, the turnover after
    // check-out) and the people work can be sent to. Read with the booking-page permissions; no guest details.
    async forBooking(session: string, booking: RoomBooking) {
      const op = await operation(session, 'housekeeping.booking.read');
      const place = placeOf(booking);
      if (![...H.read, H.dispatch].some(p => can(op, p, place))) return null;
      const roomType = await store.get('roomTypes', booking.roomTypeId);
      const typeRooms = (await store.find('rooms', { roomTypeId: booking.roomTypeId }, 1000)).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
      const mine = typeRooms.filter(r => booking.roomIds?.includes(r.id));
      const tasks = (await Promise.all(mine.map(r => store.find('tasks', { roomId: r.id }, 500)))).flat()
        .filter(t => t.bookingId === booking.id || (t.kind === 'maintenance' && !['resolved', 'cancelled'].includes(t.status)))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const dispatch = dispatchers.some(p => can(op, p, place));
      const list = async (repair: boolean) => dispatch && access.housekeepingWorkers ? (await access.housekeepingWorkers(session, booking.institution, { repair })).filter(id => personPattern.test(id)) : [];
      const [workers, repairers, open] = await Promise.all([list(false), list(true), dispatch ? store.find('tasks', { institution: booking.institution }, 20000) : Promise.resolve([])]);
      // How much each person has on hand now, so the front desk can send someone who is free.
      const busy: Record<string, number> = {};
      for (const t of open) if (t.assignedTo && ['assigned', 'in_progress'].includes(t.status)) busy[t.assignedTo] = (busy[t.assignedTo] ?? 0) + 1;
      return { personId: op.actor.personId, roomType: roomType ? { units: roomType.units } : null, rooms: mine, tasks, workers, repairers, busy,
        // Rooms a guest can be checked into now (ready, no sanitation hold).
        readyRooms: typeRooms.filter(r => r.status === 'ready' && !r.sanitationHold).map(r => ({ id: r.id, label: r.label })),
        registered: typeRooms.length,
        can: { dispatch, inspect: dispatch, release: [H.release, H.dispatch].some(p => can(op, p, place)) } };
    },
    // Out of service for dated nights [today or from, until): blocks one unit of the room type's inventory on each night (never if booked full).
    async outOfService(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.room.out_of_service');
      const { room, place } = await roomIn(op, body.room, [H.release]);
      const today = istDay(op.at);
      const from = validDay(body.from) ? body.from : today, to = validDay(body.to) ? body.to : null;
      const reason = text(body.reason, 5, 250);
      const invalid = !to || to <= from || from < today || daysBetween(from, to) > core.policy.housekeeping.maxOutOfServiceDays ? 'invalid_dates' : !reason ? 'reason_required' : null;
      if (invalid) return refuse(op, invalid, 400, place, room.id, { field: invalid });
      const nights = Array.from({ length: daysBetween(from, to!) }, (_, i) => addDays(from, i));
      return guarded(op, place, room.id, async tx => {
        await activeIn(tx, room.institution, 'accommodation', ['suspended']);
        const fresh = (await tx.get('rooms', room.id))!;
        if (fresh.status === 'occupied' || fresh.status === 'out_of_service') throw new Refusal('room_in_use', 409, { status: fresh.status });
        await adjustNights(tx, (await tx.get('roomTypes', fresh.roomTypeId))!, nights, 'blocked', 1);
        const at = tx.now().toISOString();
        const set = { status: 'out_of_service' as const, outOfService: { from, to: to!, nights, reason: reason!, by: op.actor.personId, at }, version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'out_of_service', { from, to: to!, reason: redactText(reason!) })] };
        if (!await tx.update('rooms', fresh.id, { version: fresh.version }, set)) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { label: fresh.label, roomType: fresh.roomTypeId, from, to: to!, nights: nights.length, reason: redactText(reason!) }));
        return { ...fresh, ...set };
      });
    },
    async returnToService(session: string, body: Record<string, unknown>) {
      const op = await operation(session, 'housekeeping.room.return');
      const { room, place } = await roomIn(op, body.room, [H.release]);
      return guarded(op, place, room.id, async tx => {
        const fresh = (await tx.get('rooms', room.id))!;
        if (fresh.status !== 'out_of_service' || !fresh.outOfService) throw new Refusal('room_not_out_of_service', 409, { status: fresh.status });
        const today = istDay(tx.now()), at = tx.now().toISOString();
        const nights = fresh.outOfService.nights.filter(d => d >= today);
        if (nights.length) await adjustNights(tx, (await tx.get('roomTypes', fresh.roomTypeId))!, nights, 'blocked', -1);
        if (!await tx.update('rooms', fresh.id, { version: fresh.version }, { status: 'inspection', version: fresh.version + 1,
          history: [...fresh.history, entry(op.actor.personId, at, 'returned', { releasedNights: nights.length })] }, ['outOfService'])) throw new Retry();
        await tx.append(event(op, 'allowed', place, fresh.id, { label: fresh.label, releasedNights: nights.length }));
        return { ...fresh, status: 'inspection' as const };
      });
    },
  };
}
export type Housekeeping = ReturnType<typeof makeHousekeeping>;
