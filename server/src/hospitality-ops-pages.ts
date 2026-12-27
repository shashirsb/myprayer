// Module 6 operations screens: housekeeping (room board, task queue, room and task drawers), kitchen production (plans, batches, stock
// lots, wastage), hospitality accounts (journal, deposits, settlements, exceptions, account map, export), the Ministry pilot-rules page
// (HX-1 … HX-8 proposal, review and recorded departmental decision) and the extra sections of the booking and coupon drawers (online
// payment, guest ID, printed slips). Forms submit through drawer.js; every action is authorized by its service.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import { housekeepingUrl, hospitalityAccountsUrl, kitchenStockUrl, kitchenUrl, newPlanUrl, pilotRuleUrl, pilotRulesUrl, planUrl, roomUrl, storesLineageUrl, taskUrl } from './hospitality-http.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { Coupon, HousekeepingTask, Room, RoomBooking } from './hospitality-store.ts';
import { form, hidden, historyBlock, historyList, input, ist, key, money, reason, select } from './hospitality-view.ts';
import { refundModuleLabel } from './refund-approvals.ts';
import { hospitalityPolicy } from './hospitality-policy.ts';
import { storesPolicy } from './stores-policy.ts';
import { chip, section, table } from './layout.ts';
import type { FoodCompliance_ } from './food-compliance.ts';
import { foodEvidenceUrl } from './food-compliance.ts';
import { workOrderUrl } from './assets-pages.ts';
import { accountsBoard, housekeepingBoard, kitchenBoard, planSignpost, taskSignpost, taskWords } from './hospitality-boards.ts';
import type { Crew } from './hospitality-boards.ts';
import { moreDetails, nameOf } from './work-board.ts';
import { assetsPolicy } from './assets-policy.ts';

const e = escapeHtml;
type Caps = { housekeeping?: boolean; kitchen?: boolean; foodCompliance?: boolean; hospitalityAccounts?: boolean };
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
// A section the reader is not allowed to see is left out (the service refused and evidenced it).
async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError) return null; throw error; }
}
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const roomChip = (s: Room['status']) => s === 'ready' ? chip('Ready', 'ok') : s === 'occupied' ? chip('Occupied', 'neutral') : s === 'dirty' ? chip('Dirty', 'warn')
  : s === 'cleaning' ? chip('Cleaning', 'warn') : s === 'inspection' ? chip('Awaiting inspection', 'warn') : s === 'maintenance' ? chip('Maintenance', 'danger') : chip('Out of service', 'danger');
const taskChip = (t: HousekeepingTask) => t.status === 'open' ? chip('Open', 'warn') : t.status === 'assigned' ? chip('Assigned', 'warn') : t.status === 'in_progress' ? chip('In progress', 'warn')
  : t.status === 'cleaned' ? chip('Cleaned, awaiting inspection', 'warn') : t.status === 'passed' ? chip('Passed', 'ok') : t.status === 'failed' ? chip('Failed', 'danger')
  : t.status === 'resolved' ? chip('Resolved', 'ok') : chip('Cancelled', 'neutral');

// ---------------- Housekeeping ----------------
type HousekeepingView = Awaited<ReturnType<HospitalityServices['housekeeping']['overview']>>;
function housekeepingPage(v: HousekeepingView, templeName: string, crew?: Crew) {
  const counts = Object.entries(v.counts).map(([k, n]) => `<li data-room-count="${e(k)}">${e(k.replace('_', ' '))}: <strong>${n}</strong></li>`).join('');
  const board = table({ caption: 'Rooms', head: ['Room', 'Type', 'Status', 'Note'], attrs: 'data-rooms',
    rows: v.rooms.map(r => [`<a data-opens-drawer href="${e(roomUrl(r.id))}" data-room="${e(r.label)}">${e(r.label)}</a>`, e(r.roomTypeName), `<span data-room-status="${e(r.label)}:${r.status}">${roomChip(r.status)}</span>`,
      r.outOfService ? `Out of service ${e(r.outOfService.from)} → ${e(r.outOfService.to)}` : r.fault ? 'Fault reported' : '']), empty: 'No rooms registered yet. The executive officer registers each room of a room type.' });
  const queue = table({ caption: 'Task queue', head: ['Room', 'Task', 'Status', 'Assigned', 'Raised'], attrs: 'data-task-queue',
    rows: v.tasks.map(t => [`<a data-opens-drawer href="${e(taskUrl(t.id))}" data-task="${e(t.roomLabel)}:${t.kind}">${e(t.roomLabel)}</a>`, t.kind === 'turnover' ? 'Turnover cleaning' : t.kind === 'service' ? 'Cleaning during stay' : 'Maintenance',
      taskChip(t), e(t.assignedTo === v.personId ? 'you' : t.assignedTo ?? '—'), e(ist(t.createdAt))]), empty: 'No open tasks.' });
  const register = v.can.register && v.roomTypes.length ? section('Register a room', form('/v1/accommodation/rooms', 'room-register', select('roomType', 'Room type', v.roomTypes.map(t => [t.id, `${t.name} (${t.units} rooms)`])) +
    input('label', 'Room number or label', 'required maxlength="16" pattern="[A-Za-z0-9 .\\/\\-]{1,16}"'), 'Register room', true)) : '';
  if (crew) {
    // The viewer's own cleaning and checking work as cards with the buttons in place; the room board, queue and register form under More details.
    const forms = {
      claim: (t: HousekeepingTask) => form('/v1/housekeeping/tasks/assign', 'task-claim', hidden('task', t.id), 'Take this room'),
      start: (t: HousekeepingTask) => form('/v1/housekeeping/tasks/start', 'task-start', hidden('task', t.id), 'Start cleaning'),
      done: (t: HousekeepingTask) => form('/v1/housekeeping/tasks/complete', 'task-complete', hidden('task', t.id), 'Cleaning done'),
      stayDone: (t: HousekeepingTask) => form('/v1/housekeeping/tasks/complete', 'task-complete', hidden('task', t.id), t.kind === 'service' ? 'Cleaning done' : 'Repair done'),
      pass: (t: HousekeepingTask) => form('/v1/housekeeping/tasks/inspect', 'task-pass', hidden('task', t.id) + hidden('result', 'pass') +
        '<label>What you saw <input name="note" minlength="3" maxlength="200" required value="Clean and ready"></label>', 'Passed'),
      release: (r: Room) => form('/v1/housekeeping/rooms/release', 'room-release', hidden('room', r.id), 'Give back to guests'),
    };
    const people = (id?: string) => id ? (id === v.personId ? 'you' : nameOf(crew.people, id)) : '—';
    const queueNamed = table({ caption: 'Task queue', head: ['Room', 'Task', 'Status', 'Assigned', 'Raised'], attrs: 'data-task-queue',
      rows: v.tasks.map(t => [`<a data-opens-drawer href="${e(taskUrl(t.id))}" data-task="${e(t.roomLabel)}:${t.kind}">${e(t.roomLabel)}</a>`, e(taskWords(t)),
        taskChip(t), e(people(t.assignedTo)), e(ist(t.createdAt))]), empty: 'No open tasks.' });
    return drawer({ id: 'page-title', title: 'Housekeeping', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple/accommodation', backLabel: 'Accommodation',
      body: housekeepingBoard(v, crew, { taskUrl, roomUrl, forms }) + moreDetails('More details: every room, every task, register a room', `<p class="note">A check-out creates one cleaning task per room. One housekeeper takes and cleans it; a supervisor who did not clean it checks it; the room goes back on sale only after it passes the check and has no open task.</p>` +
        `<ul class="counts" data-room-counts>${counts}</ul>` + section('Task queue', queueNamed) + section('Room board', board) + register +
        (v.done.length ? section('Recently completed', table({ caption: 'Completed tasks', head: ['Room', 'Task', 'Outcome', 'When'], rows: v.done.map(t => [e(t.roomLabel), e(t.kind), taskChip(t), e(ist(t.updatedAt))]), empty: '' })) : '')) });
  }
  return drawer({ id: 'page-title', title: 'Housekeeping', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple/accommodation', backLabel: 'Accommodation',
    body: `<p class="note">A check-out creates one turnover task per room. A housekeeper claims and cleans it; a supervisor (not the cleaner) inspects it; a room is released for sale as ready only after inspection and with no open task.</p>` +
      `<ul class="counts" data-room-counts>${counts}</ul>` + section('Task queue', queue) + section('Room board', board) + register +
      (v.done.length ? section('Recently completed', table({ caption: 'Completed tasks', head: ['Room', 'Task', 'Outcome', 'When'], rows: v.done.map(t => [e(t.roomLabel), e(t.kind), taskChip(t), e(ist(t.updatedAt))]), empty: '' })) : '') });
}
function taskDrawer(v: HousekeepingView, t: HousekeepingTask, crew?: Crew) {
  const mine = t.assignedTo === v.personId;
  const actions = [
    (t.status === 'open' || t.status === 'failed' || (t.status === 'assigned' && !t.assignedTo)) && v.can.work ? form('/v1/housekeeping/tasks/assign', 'task-claim', hidden('task', t.id), crew ? 'Take this room' : 'Claim this task') : '',
    (t.status === 'open' || t.status === 'assigned') && v.can.supervise
      ? v.workers.length ? form('/v1/housekeeping/tasks/assign', 'task-assign', hidden('task', t.id) +
        select('to', crew ? 'Give this room to' : 'Assign cleaning to', [['', 'Choose a housekeeper'], ...v.workers.map((id): [string,string] => [id, crew ? nameOf(crew.people, id) === 'a colleague' ? id : nameOf(crew.people, id) : id])], t.assignedTo), crew ? 'Give' : 'Assign', true)
        : '<p class="notice">No housekeeper is available for this temple. Ask the temple administrator to check active housekeeping assignments, then refresh this task.</p>'
      : '',
    t.status === 'assigned' && mine && v.can.work ? form('/v1/housekeeping/tasks/start', 'task-start', hidden('task', t.id), 'Start cleaning') : '',
    t.status === 'in_progress' && mine && v.can.work ? form('/v1/housekeeping/tasks/complete', 'task-complete', hidden('task', t.id) + input('note', crew ? 'Anything the checker should know (optional)' : 'Note (optional)', 'maxlength="200"'), crew ? (t.kind === 'maintenance' ? 'Repair done' : 'Cleaning done') : 'Mark cleaned') : '',
    t.status === 'cleaned' && v.can.supervise ? (t.cleanedBy === v.personId ? (crew ? '<p data-own-cleaning>You cleaned this room, so someone else checks it.</p>' : '<p data-own-cleaning>You cleaned this room; another supervisor inspects it.</p>')
      : form('/v1/housekeeping/tasks/inspect', 'task-pass', hidden('task', t.id) + hidden('result', 'pass') + input('note', crew ? 'What you saw' : 'Inspection note', 'minlength="3" maxlength="200" required'), crew ? 'Passed' : 'Pass inspection')
        + form('/v1/housekeeping/tasks/inspect', 'task-fail', hidden('task', t.id) + hidden('result', 'fail') + input('note', 'What must be redone', 'minlength="3" maxlength="200" required'), crew ? 'Clean it again' : 'Fail inspection', true)) : '',
    t.kind === 'maintenance' && t.status !== 'resolved' && t.status !== 'cancelled' && v.can.supervise && t.status === 'cleaned' ? '' : '',
  ].join('');
  const who = (id?: string) => crew && id ? (id === v.personId ? 'You' : nameOf(crew.people, id)) : id;
  return drawer({ id: 'task-title', title: crew ? (t.kind === 'maintenance' ? 'Repair room ' + t.roomLabel : 'Clean room ' + t.roomLabel) : t.kind === 'turnover' ? 'Turnover task' : 'Maintenance task', subtitle: 'Room ' + t.roomLabel, close: housekeepingUrl,
    body: (crew ? taskSignpost(t, v.personId, crew) : '') + `<dl data-task-status="${e(t.status)}"><dt>Status</dt><dd>${taskChip(t)}</dd><dt>${crew ? 'With' : 'Assigned'}</dt><dd>${e(who(t.assignedTo) ?? '—')}</dd>` +
      (t.cleanedBy ? `<dt>Cleaned by</dt><dd>${e(who(t.cleanedBy) ?? '')}</dd>` : '') + (t.note ? `<dt>Note</dt><dd>${e(t.note)}</dd>` : '') +
      (t.workOrder ? `<dt>Asset work order</dt><dd data-task-work-order="${e(t.workOrder.number)}"><a href="${e(workOrderUrl(t.workOrder.id))}">${e(t.workOrder.number)}</a> · asset ${e(t.workOrder.assetNumber)}<br><small>Completing this task needs the work order signed off in Assets.</small></dd>` : '') + `</dl>${actions}${historyBlock(t.history, crew)}` });
}
function roomDrawer(v: HousekeepingView, r: Room, crew?: Crew) {
  const open = v.tasks.filter(t => t.roomId === r.id);
  const actions = [
    r.status === 'inspection' && !open.length && v.can.release ? form('/v1/housekeeping/rooms/release', 'room-release', hidden('room', r.id) + '<p class="consequence">The room becomes available for the next check-in.</p>', crew ? 'Give back to guests' : 'Release as ready') : '',
    r.status !== 'out_of_service' && r.status !== 'occupied' && v.can.report ? form('/v1/housekeeping/rooms/fault', 'room-fault', hidden('room', r.id) + input('note', 'Fault', 'minlength="5" maxlength="200" required') +
      (v.can.linkAsset && v.assets.length ? `<label>Registered asset (optional) <select name="asset" data-fault-asset><option value="">None: housekeeping repairs it</option>${v.assets.map(a =>
        `<option value="${e(a.id)}">${e(a.number)} · ${e(a.name)} · ${e(a.location)}${a.openWorkOrderId ? ' (open work order: joins it)' : ''}</option>`).join('')}</select></label>` +
        `<label>Severity (for a new work order) <select name="severity">${Object.keys(assetsPolicy.dueDays).map(s => `<option value="${e(s)}"${s === 'normal' ? ' selected' : ''}>${e(s)} (due in ${assetsPolicy.dueDays[s as keyof typeof assetsPolicy.dueDays]} days)</option>`).join('')}</select></label>` +
        '<p class="consequence">With an asset, the repair runs as an asset work order: the maintenance supervisor assigns it and a works certifier signs it off before this room can be completed, inspected and released.</p>' : ''), 'Report fault', true) : '',
    r.status !== 'out_of_service' && r.status !== 'occupied' && v.can.release ? form('/v1/housekeeping/rooms/out-of-service', 'room-oos', hidden('room', r.id) + input('from', 'From (IST)', 'type="date" required') +
      input('to', 'Until (IST, not included)', 'type="date" required') + reason() + '<p class="consequence">The room is withheld from sale on these nights (refused if every room of the type is already booked).</p>', 'Take out of service', true) : '',
    r.status === 'out_of_service' && v.can.release ? form('/v1/housekeeping/rooms/return', 'room-return', hidden('room', r.id) + '<p class="consequence">Remaining nights are released; the room goes to inspection before sale.</p>', 'Return to service') : '',
  ].join('');
  return drawer({ id: 'room-title', title: 'Room ' + r.label, subtitle: r.roomTypeName, close: housekeepingUrl,
    body: `<dl data-room-detail="${e(r.label)}:${r.status}"><dt>Status</dt><dd>${roomChip(r.status)}</dd>` + (r.fault ? `<dt>Fault</dt><dd>${e(r.fault.note)}</dd>` : '') +
      (r.outOfService ? `<dt>Out of service</dt><dd>${e(r.outOfService.from)} → ${e(r.outOfService.to)} · ${e(r.outOfService.reason)}</dd>` : '') +
      `<dt>Open tasks</dt><dd>${open.length ? open.map(t => `<a data-opens-drawer href="${e(taskUrl(t.id))}">${e(t.kind)}</a>` + (t.workOrder ? ` · work order <a href="${e(workOrderUrl(t.workOrder.id))}" data-room-work-order="${e(t.workOrder.number)}">${e(t.workOrder.number)}</a>` : '')).join(', ') : 'none'}</dd></dl>${actions}${historyBlock(r.history, crew)}` });
}

// ---------------- Kitchen ----------------
type KitchenView = Awaited<ReturnType<HospitalityServices['kitchen']['overview']>>;
function kitchenPage(v: KitchenView, templeName: string, crew?: Crew) {
  const filter = `<form class="filters filters-inline" method="get" action="${kitchenUrl}"><label>Service date (IST) <input type="date" name="day" value="${e(v.date)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const planned = new Set(v.plans.map(p => p.plan.slotId));
  const plans = table({ caption: 'Production plans', head: ['Offering', 'Shift', 'Planned', 'Produced', 'Served', 'Wasted', 'On hand', 'Status'], numeric: [2, 3, 4, 5, 6], attrs: 'data-plans',
    rows: v.plans.map(p => [`<a data-opens-drawer href="${e(planUrl(p.plan.id))}" data-plan="${e(p.plan.offeringName)}">${e(p.plan.offeringName)}</a>`, e(p.plan.shift), String(p.plan.plannedQty), String(p.produced),
      String(p.served), String(p.wasted), `<span data-on-hand="${p.produced - p.served - p.wasted}">${p.produced - p.served - p.wasted}</span>`,
      p.plan.status === 'closed' ? chip('Closed', p.plan.closed?.variance ? 'warn' : 'ok') : chip('Planned', 'neutral')]), empty: 'No production plans on this date.' });
  const unplanned = v.slots.filter(s => !planned.has(s.id));
  const slots = unplanned.length ? table({ caption: 'Slots without a plan', head: ['Offering', 'Window', 'Capacity', ''], numeric: [2], attrs: 'data-unplanned',
    rows: unplanned.map(s => [e(s.offeringName), e(s.start + '–' + s.end), String(s.capacity), v.can.plan ? `<a data-opens-drawer href="${e(newPlanUrl(s.id, s.date))}" data-plan-slot="${e(s.offeringName)}">Plan production</a>` : '']), empty: '' }) : '';
  const lots = table({ caption: 'Available stock lots', head: ['Ingredient', 'Lot', 'Remaining', 'Expires (IST)', 'Supplier'], numeric: [2], attrs: 'data-lots',
    rows: v.lots.map(l => [e(l.ingredientName), `<span data-kitchen-lot="${e(l.lotCode)}:${l.remaining}">${e(l.lotCode)}</span>`, `${l.remaining} ${e(l.unit)}`,
      l.expiresOn === storesPolicy.noExpirySentinel ? 'No expiry' : l.expiresOn < v.today ? chip(l.expiresOn + ' expired', 'danger') : e(l.expiresOn),
      e(l.supplier) + (l.source ? ` · <a href="${e(storesLineageUrl(l.lotCode))}" data-from-stores="${e(l.lotCode)}">from stores</a>` : '')]), empty: 'No stock received.' });
  return drawer({ id: 'page-title', title: 'Kitchen', subtitle: `${templeName} · ${v.date} (IST)`, close: '/temple', back: '/temple/prasada', backLabel: 'Prasada and meals',
    actions: (!crew && (v.can.stock || v.can.configure) ? `<a class="button btn-secondary" data-opens-drawer href="${kitchenStockUrl}">Ingredients and stock</a>` : '') + `<a class="button btn-secondary" data-opens-drawer href="${kitchenUrl}/compliance">Food registration and kitchen entry</a>`,
    body: (crew ? kitchenBoard(v, crew, { planUrl: id => planUrl(id) + '?day=' + encodeURIComponent(v.date), newPlanUrl, stockUrl: kitchenStockUrl, noExpiry: storesPolicy.noExpirySentinel }) + moreDetails('More details: other dates, every plan, stock lots and how batches work', kitchenDetails()) : kitchenDetails()) });
  function kitchenDetails() { return `<p class="note">A plan sets the slot's capacity. Batches draw ingredients from the earliest-expiring lots and carry a best-before time (the item's approved shelf life, or the end of its serving time when none is approved). A batch is served only after a named person releases it. ` +
      `Serving a coupon draws from unexpired batches first-expiring first, so every plate is traceable to its batch and lots. A plan closes when produced = served + wasted.</p>` +
      filter + section('Production plans', plans) + (slots ? section('Slots without a plan', slots) : '') + section('Stock lots', lots); }
}
function kitchenStockDrawer(v: KitchenView) {
  const ingredients = v.ingredients.map(i => [i.id, `${i.name} (${i.unit})`] as [string, string]);
  const body = (v.can.stock || v.can.configure ? section('Add an ingredient', form('/v1/kitchen/ingredients', 'ingredient-create', input('code', 'Code: 2 to 24 letters, digits or dashes, no spaces (e.g. RICE)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"') +
      input('name', 'Name', 'required minlength="2" maxlength="80"') + select('unit', 'Unit', [['g', 'grams'], ['ml', 'millilitres'], ['piece', 'pieces']]), 'Add ingredient', true)) : '') +
    (v.can.stock && ingredients.length ? section('Receive a stock lot', form('/v1/kitchen/lots', 'lot-receive', select('ingredient', 'Ingredient', ingredients) + input('lotCode', 'Lot or invoice code', 'required maxlength="40"') +
      input('supplier', 'Supplier', 'required minlength="2" maxlength="80"') + input('sourceReference', 'Where it came from (delivery note, stores issue or donation record number)', 'required minlength="3" maxlength="60"') + input('quantity', 'Quantity received', 'type="number" min="1" required') + input('expiresOn', 'Use by (IST)', 'type="date" required'), 'Receive lot')) : '') +
    (v.can.stock && v.lots.some(l => l.ackRequired && !l.acknowledgement) ? section('Count a delivery in (a second person)', `<p class="note">The person who recorded a delivery cannot confirm it. Count what arrived and write the number. The ingredient is not used in a batch until this is done.</p>` +
      form('/v1/kitchen/lots/acknowledge', 'lot-acknowledge', select('lot', 'Delivery', v.lots.filter(l => l.ackRequired && !l.acknowledgement).map(l => [l.id, `${l.ingredientName} ${l.lotCode} (recorded ${l.receivedQty} ${l.unit}, source ${l.sourceReference ?? ''})`])) +
        input('counted', 'Quantity you counted', 'type="number" min="0" required') + input('note', 'Note', 'required minlength="3" maxlength="250"'), 'Confirm the count')) : '') +
    (v.trace?.length ? section('Where each ingredient went', table({ caption: 'Ingredient lots', head: ['Lot', 'Source', 'Received', 'Counted by', 'Used in batches', 'Left', 'Thrown away'], numeric: [2, 5, 6], attrs: 'data-lot-trace',
      rows: v.trace.map(l => [`<b>${e(l.ingredientName)}</b><br><small>${e(l.lotCode)}</small>`, e(l.sourceReference ?? l.supplier), `${l.receivedQty} ${e(l.unit)}`, l.ackRequired ? (l.acknowledgement ? `Yes (${l.acknowledgement.counted})` : 'Waiting') : '—',
        l.batchCodes.length ? l.batchCodes.map(u => `${e(u.batchCode)}: ${u.quantity}`).join('<br>') : '—', String(l.remaining), l.discarded ? `${l.discarded.quantity} (${e(l.discarded.reason)})` : '0']), empty: '' })) : '') +
    (v.can.stock && v.lots.length ? section('Discard a lot', form('/v1/kitchen/lots/discard', 'lot-discard', select('lot', 'Lot', v.lots.map(l => [l.id, `${l.ingredientName} ${l.lotCode} (${l.remaining} ${l.unit})`])) + reason(), 'Discard remaining', true)) : '');
  return drawer({ id: 'kitchen-stock-title', title: 'Ingredients and stock', subtitle: v.date, close: kitchenUrl, body: body || '<p>Stock is recorded by the kitchen lead.</p>' });
}
function newPlanDrawer(v: KitchenView, slotId: string) {
  const slot = v.slots.find(s => s.id === slotId);
  // The first row is required; spare rows may stay empty (they are skipped by the service).
  const options = v.ingredients.map(x => `<option value="${e(x.id)}">${e(`${x.name} (${x.unit})`)}</option>`).join('');
  const rows = [0, 1, 2, 3].map(i => `<div class="menu-row"><label>Ingredient ${i + 1} <select name="menu.${i}.ingredient"${i ? '' : ' required'}><option value="">${i ? '— none —' : 'Choose'}</option>${options}</select></label>` +
    input(`menu.${i}.perUnit`, 'Per unit served', `type="number" min="1"${i ? '' : ' required'}`) + '</div>').join('');
  const body = slot && v.can.plan ? form('/v1/kitchen/plans', 'plan-create', hidden('slot', slot.id) + `<p><strong>${e(slot.offeringName)}</strong> · ${e(slot.date)} ${e(slot.start + '–' + slot.end)} · ${slot.allocated} already issued</p>` +
    select('shift', 'Shift', hospitalityPolicy.kitchen.shifts.map(s => [s, s[0].toUpperCase() + s.slice(1)])) + input('plannedQty', 'Planned quantity (becomes the slot capacity)', `type="number" min="${Math.max(slot.allocated, 1)}" required`) +
    `<fieldset><legend>Menu (ingredients per unit)</legend>${rows}</fieldset>`, 'Create plan') : '<p>Planning needs the kitchen lead or executive officer role, and a slot on this date.</p>';
  return drawer({ id: 'plan-new-title', title: 'Plan production', subtitle: slot?.offeringName ?? '', close: kitchenUrl, body });
}
function planDrawer(v: KitchenView, p: KitchenView['plans'][number], crew?: Crew) {
  const plan = p.plan, onHand = p.produced - p.served - p.wasted;
  const qualityChip = (b: KitchenView['plans'][number]['batches'][number]) => { const st = b.quality?.status ?? 'released';
    return st === 'released' ? chip('Released', 'ok') : st === 'pending_release' ? chip('Awaiting release', 'warn') : st === 'held' ? chip('On hold', 'danger') : st === 'rejected' ? chip('Rejected', 'danger') : chip('Disposed', 'neutral'); };
  const batches = table({ caption: 'Batches', head: ['Batch', 'Produced', 'Served', 'Wasted', 'Best before', 'Quality', 'Lots'], numeric: [1, 2, 3], attrs: 'data-batches',
    rows: p.batches.map(b => [`<span data-batch="${e(b.batchCode)}">${e(b.batchCode)}</span>`, String(b.producedQty), String(b.servedQty), String(b.wastedQty),
      b.expired ? chip(ist(b.bestBefore) + ' passed', 'danger') : e(ist(b.bestBefore)), `<span data-quality="${e(b.quality?.status ?? 'released')}">${qualityChip(b)}</span>`, e(b.lotsUsed.map(l => l.lotCode).join(', '))]), empty: 'No batches yet.' });
  const trailWords: Record<string, string> = { produced: 'Cooked', release: 'Released', hold: 'Put on hold', investigate: 'Investigation recorded', release_hold: 'Released after investigation', reject: 'Rejected', dispose: 'Disposed of' };
  const trail = p.batches.some(b => b.quality?.trail?.length) ? `<h3>History of each batch</h3>` + p.batches.map(b => `<section data-batch-trail="${e(b.batchCode)}"><h4>${e(b.batchCode)}</h4><ol>` +
    (b.quality?.trail ?? []).map(x => `<li>${e(trailWords[x.action] ?? x.action)} · ${e(ist(x.at))}${x.reason ? ' · ' + e(x.reason) : ''}</li>`).join('') + '</ol></section>').join('') : '';
  const checkboxes = v.checklist.map((item, i) => `<label class="check"><input type="checkbox" name="checks.${i}" value="on"> ${e(item)}</label>`).join('');
  const quality = v.can.quality ? p.batches.filter(b => b.remaining > 0 || b.quality?.status === 'held').map(b => {
    const st = b.quality?.status ?? 'released';
    const base = hidden('batch', b.id);
    const act = (action: string, label: string, extra = '', secondary = true) => form('/v1/kitchen/quality', 'batch-' + action, base + hidden('action', action) + extra + reason('Reason'), label, secondary);
    const parts = st === 'pending_release' ? [form('/v1/kitchen/quality', 'batch-release', base + hidden('action', 'release') + `<fieldset><legend>Check ${e(b.batchCode)} before it is served or sold</legend>${checkboxes}</fieldset>` +
        select('lab', 'Laboratory result', [['not_required', 'Not required for this item'], ['pending', 'Pending'], ['passed', 'Passed'], ['failed', 'Failed']], 'not_required') +
        '<p class="consequence">Taste and visual checks are operational checks, not proof that food is safe. The person who cooked a batch cannot release it.</p>', 'Release ' + b.batchCode),
        act('hold', 'Hold ' + b.batchCode), act('reject', 'Reject ' + b.batchCode)]
      : st === 'released' ? [act('hold', 'Put ' + b.batchCode + ' on hold')]
      : st === 'held' ? [act('investigate', 'Record investigation result for ' + b.batchCode), ...(v.can.configure ? [act('release_hold', 'Release ' + b.batchCode + ' after investigation'), act('dispose', 'Dispose of ' + b.batchCode)] : []), act('reject', 'Reject ' + b.batchCode)]
      : st === 'rejected' && v.can.configure ? [act('dispose', 'Dispose of ' + b.batchCode)] : [];
    return parts.length ? `<section data-quality-batch="${e(b.batchCode)}"><h3>${e(b.batchCode)} · ${qualityChip(b)}</h3>${parts.join('')}</section>` : '';
  }).join('') : '';
  const open = plan.status === 'planned';
  const actions = (open && v.can.stock ? form('/v1/kitchen/batches', 'batch-produce', hidden('plan', plan.id) + input('quantity', crew ? `Portions cooked in this batch (plan ${plan.plannedQty}, cooked so far ${p.produced})` : `Quantity produced (planned ${plan.plannedQty}, produced ${p.produced})`, 'type="number" min="1" required') +
      '<p class="consequence">Ingredients are drawn now from the earliest-expiring lots; refused if stock is short.</p>', crew ? 'Record what was cooked' : 'Record batch') : '') +
    (open && v.can.wastage && p.batches.some(b => b.remaining > 0) ? form('/v1/kitchen/wastage', 'batch-waste', select('batch', 'Batch', p.batches.filter(b => b.remaining > 0).map(b => [b.id, `${b.batchCode} (${b.remaining} left)`])) +
      input('quantity', 'Quantity wasted', 'type="number" min="1" required') + reason('Reason (spoilage, best-before passed, spill…)'), crew ? 'Record what was thrown away' : 'Record wastage', true) : '') +
    (open && v.can.plan ? form('/v1/kitchen/plans/close', 'plan-close', hidden('plan', plan.id) + `<p class="consequence">${onHand ? `${onHand} unit(s) are still on hand: serve or record them as wasted first.` : 'Reconciles produced, served and wasted against coupons served.'}</p>`, crew ? 'Close for the day' : 'Close plan', !crew || !!onHand) : '');
  return drawer({ id: 'plan-title', title: crew ? `Cooking: ${plan.offeringName}` : 'Production plan', subtitle: `${plan.offeringName} · ${plan.date} · ${plan.shift}`, close: kitchenUrl + '?day=' + encodeURIComponent(plan.date),
    body: (crew ? planSignpost(p, v.can) : '') + `<dl data-plan-status="${e(plan.status)}"><dt>Planned</dt><dd>${plan.plannedQty}</dd><dt>Produced / served / wasted</dt><dd data-reconcile="${p.produced}|${p.served}|${p.wasted}">${p.produced} / ${p.served} / ${p.wasted}</dd>` +
      `<dt>Menu per unit</dt><dd>${e(plan.menu.map(m => `${m.ingredientName} ${m.perUnit} ${m.unit}`).join(', '))}</dd>` +
      (plan.closed ? `<dt>Closed</dt><dd data-variance="${plan.closed.variance}">${e(ist(plan.closed.at))} · coupons served ${plan.closed.couponsServed} · variance ${plan.closed.variance}</dd>` : '') + `</dl>${batches}${trail}${quality}${actions}` });
}


// ---------------- Food compliance and kitchen entry register (Phase 6) ----------------
type FoodView = Awaited<ReturnType<FoodCompliance_['overview']>>;
export function complianceDrawer(v: FoodView, closeTo = kitchenUrl) {
  const st = v.standing;
  const standing = st.status === 'valid' ? chip(`Registered: ${st.number}${st.validTo ? ' until ' + st.validTo : ''}`, 'ok') : st.status === 'missing' ? chip('No food registration recorded', 'warn') : st.status === 'expired' ? chip('Registration has expired', 'danger') : chip('Waiting for someone to verify the paper', 'warn');
  const rule = st.enforces === 'warn' ? 'It only shows a warning.' : st.enforces === 'block_paid' ? 'Paid prasada cannot be given while it is not valid.' : 'No food can be given or cooked while it is not valid.';
  const paper = (r: FoodView['records'][number]) => {
    const files = v.evidence.filter(f => f.recordId === r.id);
    const list = files.length ? `<ul class="hx-files-list" data-evidence-list>${files.map(f => `<li><a href="${foodEvidenceUrl(f.id)}" data-evidence-file target="_blank" rel="noopener">${e(f.name)}</a></li>`).join('')}</ul>` : r.evidenceExpected ? chip('Paper expected, not attached yet', 'warn') : '<span class="note">No file</span>';
    const add = v.can.attach && r.verification === 'unverified' ? `<form class="hx-add-file" data-hx-add data-form="evidence-attach" data-hx-done="Added to the record." action="/v1/food/evidence"><fieldset class="receipt-image hx-files" data-hx-files data-endpoint="/v1/food/evidence" data-record="${e(r.id)}"><legend>Add the paper</legend>` +
      `<div class="image-actions"><label class="btn file-pick">Take photo<input type="file" accept="image/*" capture="environment" data-hx-file></label><label class="btn btn-secondary file-pick">Choose photo or PDF<input type="file" accept="image/jpeg,image/png,image/*,application/pdf" multiple data-hx-file></label></div>` +
      `<ul class="hx-chosen" data-hx-chosen aria-live="polite"><li class="note" data-hx-none>Nothing added yet.</li></ul><p class="note">JPEG, PNG or PDF, up to 5 MB each. Camera details are removed from photos.</p><p role="alert" data-hx-error></p></fieldset><button type="submit">Upload</button></form>` : '';
    return list + add;
  };
  const records = table({ caption: 'Registrations and licences', head: ['Kind', 'Number', 'Issued by', 'Valid', 'Applies to', 'Paper', 'Checked'], attrs: 'data-compliance', empty: 'Nothing recorded yet.',
    rows: v.records.map(r => [e(r.kind), `<b>${e(r.number)}</b>`, e(r.issuingAuthority), e((r.validFrom ?? '') + ' to ' + (r.validTo ?? 'no end date')), e(r.appliesTo), paper(r),
      r.verification === 'verified' ? chip('Verified', 'ok') : r.verification === 'rejected' ? chip('Not accepted', 'danger') : v.can.verify ? form('/v1/food/compliance/verify', 'compliance-verify', hidden('record', r.id) + select('decision', 'Decision', [['verify', 'The paper is genuine and current'], ['reject', 'Do not accept']]) + reason('Why'), 'Record') : chip('Waiting', 'warn')]) });
  const add = v.can.record ? section('Record a registration or licence', form('/v1/food/compliance', 'compliance-record', select('kind', 'Kind', [['registration', 'Food registration'], ['licence', 'Food licence'], ['bhog', 'BHOG certificate'], ['other', 'Other']]) +
    input('number', 'Number on the paper', 'required minlength="4" maxlength="40"') + input('issuingAuthority', 'Issued by', 'required minlength="3" maxlength="80"') + input('validFrom', 'Valid from', 'type="date"') + input('validTo', 'Valid until', 'type="date"') +
    input('appliesTo', 'Which kitchen or food service it covers', 'required minlength="3" maxlength="80"') + input('reference', 'Where the paper is kept (optional)', 'maxlength="200"') + '<label class="check"><input type="checkbox" name="evidenceExpected" value="on"> The paper (scan, photo or PDF) must be added before anyone can verify it</label>', 'Record it') +
    '<p class="consequence">This only records what the temple holds. Someone else then checks the paper and verifies it. Only a verified, current record is printed on paid receipts.</p>') : '';
  const settings = v.can.settings ? section('What happens when it is missing or expired', form('/v1/food/settings', 'food-settings', select('enforces', 'Rule', [['warn', 'Only show a warning'], ['block_paid', 'Stop paid prasada'], ['block_all', 'Stop all food service']], st.enforces) +
    `<label class="check"><input type="checkbox" name="kitchenEntryRequired" value="on"${st.kitchenEntryRequired ? ' checked' : ''}> The kitchen entry register must be used before cooking</label>` + reason('Why (the rule is provisional until the department confirms it)'), 'Save the rule')) : '';
  const entries = table({ caption: 'Kitchen entry register today', head: ['Who', 'Purpose', 'In', 'Out', 'Acknowledged'], attrs: 'data-kitchen-entries', empty: 'No one has been written in today.',
    rows: v.entries.map(x => [e(x.who) + (x.whoKind === 'visitor' ? ' (visitor)' : ''), e(x.purpose), e(ist(x.enteredAt)), x.exitedAt ? e(ist(x.exitedAt)) : v.can.entry ? form('/v1/kitchen/entries/exit', 'entry-exit', hidden('entry', x.id), 'Out', true) : chip('Inside', 'warn'), x.acknowledged ? 'Yes' : x.exception ? e('Exception: ' + x.exception) : 'No']) });
  const enter = v.can.entry ? section('Write someone in', form('/v1/kitchen/entries', 'entry-record', input('who', 'Name', 'required minlength="3" maxlength="80"') + select('whoKind', 'Who', [['employee', 'Temple employee'], ['visitor', 'Visitor']]) +
    input('purpose', 'Why they are entering', 'required minlength="3" maxlength="120"') + '<label class="check"><input type="checkbox" name="acknowledged" value="on"> Has read the kitchen hygiene rules</label>' + input('exception', 'Exception (optional)', 'maxlength="200"'), 'Write in') +
    `<p class="consequence">${st.kitchenEntryRequired ? 'This temple requires an entry before cooking.' : 'Optional at this temple: it never stops the kitchen.'} No photo or fingerprint is taken.</p>`) : '';
  return drawer({ id: 'compliance-title', title: 'Food registration and kitchen entry', subtitle: `${v.temple.name} · ${v.today}`, close: closeTo,
    body: `<p data-food-standing="${e(st.status)}">${standing} <span class="note">${e(rule)}</span></p>${records}${add}${settings}${entries}${enter}` });
}

// ---------------- Hospitality accounts ----------------
type AccountsView = Awaited<ReturnType<HospitalityServices['accounts']['overview']>>;
function accountsPage(v: AccountsView, templeName: string, retry: boolean, crew?: Crew) {
  const filter = `<form class="filters filters-inline" method="get" action="${hospitalityAccountsUrl}"><label>From <input type="date" name="from" value="${e(v.from)}"></label><label>To <input type="date" name="to" value="${e(v.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const tb = (rows: AccountsView['period']) => table({ caption: 'Trial balance', head: ['Account', 'Name', 'Debit', 'Credit', 'Balance'], numeric: [2, 3, 4], attrs: 'data-trial-balance',
    rows: rows.rows.map(a => [`<code>${e(a.account)}</code>`, e(a.name), rupees(a.debitMinor), rupees(a.creditMinor), `<span data-balance="${e(a.account)}">${rupees(a.balanceMinor)}</span>`]), empty: "No entries." }) + `<p data-balanced="${rows.balanced}">${rows.balanced ? "Debits equal credits." : "Out of balance."}</p>`;
  const entries = table({ caption: 'Journal entries', head: ['Posted', 'Kind', 'Source', 'Lines', 'Amount', 'Export'], numeric: [4], attrs: 'data-journal',
    rows: v.entries.slice(0, 100).map(x => [e(ist(x.postedAt)), e(x.kind.replaceAll('_', ' ')), `<span data-source-key="${e(x.sourceKey)}">${e(x.refs.number ?? x.sourceKey)}</span>`,
      e(x.lines.map(l => `${l.account} ${l.debitMinor ? 'Dr ' + rupees(l.debitMinor) : 'Cr ' + rupees(l.creditMinor)}`).join(' · ')), rupees(x.totalMinor), x.exportId ? chip('Exported', 'ok') : chip('Not exported', 'neutral')]), empty: 'No entries in this period.' });
  const exceptions = table({ caption: 'Exceptions', head: ['Raised', 'Kind', 'Amount', 'Detail', 'Status', 'Action'], numeric: [2], attrs: 'data-exceptions',
    rows: v.exceptions.slice(0, 50).map(x => [e(ist(x.raisedAt)), e(x.kind.replaceAll('_', ' ')), rupees(x.amountMinor), e(x.detail), x.status === 'open' ? chip('Open', 'danger') : chip('Resolved', 'ok'),
      x.status === 'open' && x.kind === 'refund_failed' && retry && v.can.record ? form('/v1/hospitality/payments/refund-retry', 'refund-retry', hidden('order', x.sourceId), 'Retry refund', true)
        : x.status === 'open' && x.kind === 'settlement_mismatch' && v.can.approve ? (x.raisedBy === v.personId ? 'Another approver resolves.' : form('/v1/hospitality/accounts/exceptions/resolve', 'exception-resolve', hidden('exception', x.id) +
          select('clearTo', 'Clear suspense to', [['gatewayFees', 'Gateway fees'], ['accommodationIncome', 'Accommodation income'], ['prasadaIncome', 'Prasada income']]) + input('resolution', 'Resolution', 'minlength="5" maxlength="250" required'), 'Resolve', true))
        : x.resolution ? e(x.resolution) : '']), empty: 'No exceptions.' });
  const unsettled = v.unsettled.map(o => [o.id, `${o.number} · ${rupees(o.amountMinor)} · ${o.status}`] as [string, string]);
  const pendingMap = v.maps.find(m => m.status === 'proposed');
  const record = v.can.record ? section('Record a bank deposit', form('/v1/hospitality/accounts/deposits', 'deposit-record', select('holding', 'From', [['cashOnHand', 'Counter cash and slips'], ['settlementReceivable', 'Provider settlement receivable']]) +
      input('reference', 'Bank deposit reference', 'required maxlength="64"') + input('amount', 'Amount (₹)', 'inputmode="decimal" required') + input('depositedOn', 'Deposited on (IST)', `type="date" required value="${e(v.to)}"`), 'Record deposit', true), { id: 'bank-deposit' }) +
    (unsettled.length ? section('Record a provider settlement', form('/v1/hospitality/accounts/settlements', 'settlement-record', input('reference', 'Settlement reference', 'required maxlength="64"') +
      `<fieldset><legend>Orders settled</legend>${unsettled.map(([id, label]) => `<label><input type="checkbox" name="orders[]" value="${e(id)}" checked> ${e(label)}</label>`).join('')}</fieldset>` +
      input('gross', 'Gross settled (₹)', 'inputmode="decimal" required') + input('fees', 'Provider fees (₹)', 'inputmode="decimal" value="0"') + input('settledOn', 'Settled on (IST)', `type="date" required value="${e(v.to)}"`) +
      '<p class="consequence">A difference between expected (captured less refunded) and gross is posted to suspense and raised as an exception for an independent approver.</p>', 'Record settlement', true)) : '') +
    section('Export to accounts', `<p>${v.unexported} entr${v.unexported === 1 ? 'y' : 'ies'} not yet exported. Destination: <strong data-destination="${e(v.destination ?? 'none')}">${e(v.destination ?? 'not configured')}</strong> · account map ${e(String(v.mapVersion))}.</p>` +
      (v.destination ? form('/v1/hospitality/accounts/exports', 'accounts-export', hidden('requestKey', key('exp')), 'Export unexported entries', true) : '<p class="note">No accounts destination is configured (the departmental destination is not supplied: FX-1).</p>'), { id: 'export' }) : '';
  const map = section('Account map', `<p class="note">Pilot account codes are placeholders until the department supplies its chart of accounts (FX-1). A temple map is proposed by finance and approved by a different person.</p>` +
    table({ caption: 'Accounts in use', head: ['Key', 'Code'], rows: Object.entries(v.accounts).map(([k, c]) => [e(k), `<code>${e(c)}</code>`]), empty: '' }) +
    (pendingMap ? `<p data-pending-map>Version ${pendingMap.version} proposed by ${e(pendingMap.proposedBy)} (${e(pendingMap.destination)}).</p>` + (v.can.approve && pendingMap.proposedBy !== v.personId
      ? form('/v1/hospitality/accounts/maps/decide', 'map-approve', hidden('map', pendingMap.id) + hidden('decision', 'approve') + reason(), 'Approve map') + form('/v1/hospitality/accounts/maps/decide', 'map-reject', hidden('map', pendingMap.id) + hidden('decision', 'reject') + reason(), 'Reject', true) : '')
      : v.can.record ? form('/v1/hospitality/accounts/maps', 'map-propose', Object.entries(v.accounts).map(([k, c]) => input('accounts.' + k, k, `required maxlength="32" value="${e(c)}"`)).join('') +
        select('destination', 'Destination', [['local-sandbox', 'Local sandbox (development)'], ['departmental', 'Departmental (not configured)']]) + reason(), 'Propose map', true) : ''));
  const refundsDue = v.entries.filter(x => x.kind === 'refund_due');
  // Two approvals before an online refund is sent: a finance check (not the requester), then the Executive Officer's final decision.
  const gateRows = v.gateApprovals.map(a => {
    const step = a.status === 'checking' ? 1 : a.status === 'awaiting_eo' ? 2 : 3;
    const action = step === 3 ? 'Approved. The person who pays can now pay it once.'
      : step === 1 ? (!v.can.checkRefund ? 'Waiting for the finance check.' : a.requestedBy === v.personId ? 'You asked for this refund; another person checks it.'
        : form('/v1/refund-approvals/check', 'refund-approval-check', hidden('approval', a.id), 'Checked: amount and payment match', true))
      : (!v.can.decideRefund ? 'Waiting for the Executive Officer.' : a.requestedBy === v.personId || a.check?.by === v.personId ? 'A different person gives the final approval.'
        : form('/v1/refund-approvals/decide', 'refund-approval-approve', hidden('approval', a.id) + hidden('decision', 'approve'), 'Approve refund', true) +
          form('/v1/refund-approvals/decide', 'refund-approval-reject', hidden('approval', a.id) + hidden('decision', 'reject') + reason('Reason for rejection'), 'Reject', true));
    return [e(a.number), rupees(a.amountMinor), e(refundModuleLabel[a.module]),
      `<span data-refund-step="${e(a.number)}:${step}">${step === 1 ? 'Step 1 of 2: finance check' : step === 2 ? 'Step 2 of 2: Executive Officer' : 'Approved, waiting to be paid'}</span>`, action];
  });
  const approvals = v.refundApprovals.length || v.gateApprovals.length || v.can.checkRefund || v.can.decideRefund ? section('Refunds waiting for approval (2 levels)', table({ caption: 'Refunds waiting for approval',
    head: ['Order', 'Amount', 'Why', 'Step', 'Action'], numeric: [1], attrs: 'data-refund-approvals',
    rows: v.refundApprovals.map(o => { const a = o.approval!; const step = a.check ? 2 : 1;
      const action = step === 1
        ? (!v.can.checkRefund ? 'Waiting for the finance check.' : a.requestedBy === v.personId ? 'You caused this refund; another person checks it.'
          : form('/v1/hospitality/payments/refund-check', 'hospitality-refund-check', hidden('order', o.id), 'Checked: amount and payment match', true))
        : (!v.can.decideRefund ? 'Waiting for the Executive Officer.' : a.requestedBy === v.personId || a.check!.by === v.personId ? 'A different person gives the final approval.'
          : form('/v1/hospitality/payments/refund-decide', 'hospitality-refund-approve', hidden('order', o.id) + hidden('decision', 'approve'), 'Approve and send refund', true) +
            form('/v1/hospitality/payments/refund-decide', 'hospitality-refund-reject', hidden('order', o.id) + hidden('decision', 'reject') + reason('Reason for rejection'), 'Reject', true));
      return [e(o.number), rupees(a.amountMinor), a.kind === 'late_capture' ? 'Payment arrived after the order expired' : 'Cancelled online booking or coupon',
        `<span data-refund-step="${e(o.number)}:${step}">${step === 1 ? 'Step 1 of 2: finance check' : 'Step 2 of 2: Executive Officer'}</span>`, action]; }).concat(gateRows),
    empty: 'No refunds are waiting.' }) + '<p class="note">No money is sent before the Executive Officer approves.</p>') : '';
  return drawer({ id: 'page-title', title: 'Hospitality accounts', subtitle: `${templeName} · ${v.from} → ${v.to} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: (crew ? accountsBoard(v, crew, { refundsDue: refundsDue.length, amenityDue: v.amenityRefunds.filter(r => r.status !== 'paid').length }) : '') +
      (crew ? moreDetails('How the entries are kept', `<p class="note">Every payment, refund, deposit and settlement of accommodation and prasada posts one balanced entry, idempotent by its source. Nothing is posted to a live ledger from here.</p>`) :
      `<p class="note">Every payment, refund, deposit and settlement of accommodation and prasada posts one balanced entry, idempotent by its source. Nothing is posted to a live ledger from here.</p>`) +
      filter + approvals + section('Trial balance (period)', tb(v.period)) + section('Exceptions', exceptions, { id: 'exceptions' }) + record + map +
      (refundsDue.length && v.can.record ? section('Pay a counter refund', form('/v1/hospitality/accounts/refunds/pay', 'refund-pay', select('kind', 'For', [['booking', 'Booking'], ['coupon', 'Coupon']]) +
        input('target', 'Printed booking or coupon number (or ID)', 'required maxlength="64"') + select('via', 'Paid by', [['cash', 'Cash at the counter'], ['bank', 'Bank transfer']]), 'Record refund paid', true), { id: 'refund-pay' }) : '') +
      section('Journal', entries) +
      section('Other temple journals (demo account codes, not exported)', '<p class="note">Pilgrim amenity fees and institutional extensions post their own balanced entries in the same transaction as the business record, with demo-default codes until the department supplies its chart of accounts (FX-1). They are shown here read-only and are not exported.</p>' +
        v.otherJournals.map(j => `<h3>${e(j.label)}</h3>` + table({ caption: j.label + ' trial balance', head: ['Account', 'Name', 'Debit', 'Credit', 'Balance'], numeric: [2, 3, 4], attrs: `data-other-journal="${e(j.key)}"`,
          rows: j.period.rows.map(a => [`<code>${e(a.account)}</code>`, e(a.name), rupees(a.debitMinor), rupees(a.creditMinor), rupees(a.balanceMinor)]), empty: 'No entries in this period.' }) +
          `<p data-other-balanced="${e(j.key)}:${j.period.balanced}">${j.entries.length} entr${j.entries.length === 1 ? 'y' : 'ies'} · ${j.period.balanced ? 'balanced' : 'NOT balanced'}</p>`).join('')) +
      section('Amenity refunds due (cancelled vehicle services)', table({ caption: 'Amenity refunds due', head: ['Booking', 'Amount', 'Status', 'Pay'], numeric: [1], attrs: 'data-amenity-refunds',
        rows: v.amenityRefunds.map(r => [e(r.number), rupees(r.amountMinor), `<span data-amenity-refund="${e(r.number)}:${e(r.status)}">${e(r.status)}${r.lastError ? ' · ' + e(r.lastError) : ''}</span>`,
          !v.can.record ? '' : r.cancelledBy === v.personId ? 'You cancelled this booking; another accounts holder pays it.' : r.status === 'requested' ? 'Provider call in progress.'
            : form('/v1/amenities/services/bookings/refund', 'amenity-refund-pay', hidden('booking', r.id) + select('via', 'Pay by', [['cash', 'Cash at the counter'], ['provider', 'Refund provider (synthetic)'], ['bank', 'Bank transfer (recorded)']]) +
              input('reference', 'Bank reference (bank transfer only)', 'maxlength="40"'), 'Pay refund', true)]), empty: 'No amenity refunds due.' }), { id: 'amenity-refunds' }) });
}

// ---------------- Booking and coupon drawer extras ----------------
async function paymentSection(h: HospitalityServices, session: string, target: RoomBooking | Coupon) {
  if (target.payment?.mode !== 'online' || !h.payments) return '';
  const order = await optional(() => h.payments!.order(session, (target.payment as { orderId: string }).orderId));
  if (!order) return '';
  const simulate = order.status === 'pending' && h.payments.simulatorEnabled
    ? `<p class="note">Development only: the local test provider stands in for the guest's checkout. No real charge is made.</p>` +
      form('/v1/hospitality/payments/simulate', 'payment-simulate-success', hidden('order', order.id) + hidden('outcome', 'captured'), 'Simulate successful payment') +
      form('/v1/hospitality/payments/simulate', 'payment-simulate-fail', hidden('order', order.id) + hidden('outcome', 'failed'), 'Simulate failed payment', true) : '';
  return section('Online payment', `<dl data-payment-order="${e(order.status)}"><dt>Order</dt><dd>${e(order.status.replaceAll('_', ' '))} · ${rupees(order.amountMinor)}</dd>` +
    (order.status === 'pending' ? `<dt>Expires</dt><dd>${e(ist(order.expiresAt))}</dd>` : '') + (order.providerRef ? `<dt>Provider reference</dt><dd>${e(order.providerRef)}</dd>` : '') +
    (order.refund ? `<dt>Refund</dt><dd data-refund-status="${e(order.refund.status)}">${e(order.refund.status)} · ${rupees(order.refund.amountMinor)}</dd>` : '') + `</dl>${simulate}`);
}
async function slipSection(h: HospitalityServices, session: string, kind: 'booking' | 'coupon', id: string) {
  const s = await optional(() => h.slips.status(session, kind, id));
  if (!s) return '';
  const where = s.station ? (s.printers.length ? select('printer', 'Printer', s.printers.map(p => [p.id, p.name])) : '<p data-no-printer>No printer is assigned to your counter.</p>')
    : input('counter', 'Counter ID', 'required maxlength="64"') + input('printer', 'Printer ID', 'required maxlength="64"');
  const jobs = s.jobs.length ? `<ul data-slip-jobs>${s.jobs.map(j => `<li data-slip-job="${j.copy}:${e(j.status)}">Copy ${j.copy} (${e(j.source)}) · ${e(j.status.replaceAll('_', ' '))} · ${e(j.printerId)} · ${e(ist(j.updatedAt))}</li>`).join('')}</ul>` : '<p>No slip printed yet.</p>';
  const open = s.reprints.find(r => r.pending);
  const failed = s.jobs.find(j => j.copy === 1 && j.status === 'failed_no_paper');
  const actions = (s.can.printOriginal ? form('/v1/hospitality/slips/print', 'slip-print', hidden('kind', kind) + hidden('target', id) + hidden('requestKey', key('slip')) + where, 'Print slip') : '') +
    (s.can.retry && failed ? form('/v1/hospitality/slips/retry', 'slip-retry', hidden('job', failed.id) + where, 'Retry (no paper was produced)', true) : '') +
    (s.can.requestReprint ? form('/v1/hospitality/slips/reprints', 'slip-reprint-request', hidden('kind', kind) + hidden('target', id) + reason('Why a reprint is needed'), 'Request reprint', true) : '') +
    (open && open.status === 'pending' ? `<p data-reprint-pending>Reprint requested by ${e(open.requestedBy)}: ${e(open.reason)}</p>` + (s.can.decide
      ? form('/v1/hospitality/slips/reprints/decide', 'slip-reprint-approve', hidden('reprint', open.id) + hidden('outcome', 'approved') + reason(), 'Approve reprint')
        + form('/v1/hospitality/slips/reprints/decide', 'slip-reprint-reject', hidden('reprint', open.id) + hidden('outcome', 'rejected') + reason(), 'Reject', true)
      : open.requestedBy === s.personId ? '<p>A different approver decides.</p>' : '') : '') +
    (open && s.can.printReprint ? form('/v1/hospitality/slips/reprints/print', 'slip-reprint-print', hidden('reprint', open.id) + hidden('requestKey', key('rps')) + where, 'Print approved duplicate') : '');
  return section('Printed slip', jobs + actions);
}
export async function bookingExtras(h: HospitalityServices, session: string, booking: RoomBooking, o: { revealOnly?: boolean } = {}) {
  const id = await optional(() => h.guestIds.status(session, booking.id));
  // The booking page records the ID in its check-in step; here it keeps only the reveal (supervisor, with a recorded reason).
  const guestId = !id ? '' : o.revealOnly ? (id.can.reveal ? section('Guest ID', form('/v1/accommodation/guest-id/reveal', 'guest-id-reveal', hidden('booking', booking.id) +
    input('reason', 'Reason to see the full number (recorded)', 'minlength="10" maxlength="200" required') + '<output data-revealed-id></output>', 'Reveal number', true)) : '') : section('Guest ID', (id.record ? `<p data-guest-id="${e(id.record.status)}">${e(id.record.masked)} · purpose ${e(id.record.purpose)} · kept until ${e(id.record.retainUntil)} · rule ${e(id.record.ruleVersion)}</p>` : '') +
    (!id.policy ? '<p class="note" data-guest-id-gated>ID capture is off: pilot rule HX-3 (document types, fields, purpose and retention) has no recorded departmental approval.</p>'
      : id.can.capture ? form('/v1/accommodation/guest-id', 'guest-id-capture', hidden('booking', booking.id) + (id.policy.fixture ? '<p class="note">Development fixture policy: synthetic numbers only (they start with SYN).</p>' : '') +
        select('docType', 'Document type', id.policy.docTypes.map(d => [d, d])) + input('number', 'Document number', 'required maxlength="24" spellcheck="false" autocomplete="off"') +
        `<label><input type="checkbox" name="purposeAcknowledged" value="yes" required> The guest was told the purpose (${e(id.policy.purpose)}) and that it is kept until ${id.policy.retentionDays} days after check-out.</label>`, 'Record ID')
      : '') +
    (id.can.reveal ? form('/v1/accommodation/guest-id/reveal', 'guest-id-reveal', hidden('booking', booking.id) + input('reason', 'Reason to see the full number (recorded)', 'minlength="10" maxlength="200" required') +
      '<output data-revealed-id></output>', 'Reveal number', true) : ''));
  return (await paymentSection(h, session, booking)) + guestId + (await slipSection(h, session, 'booking', booking.id));
}
export async function couponExtras(h: HospitalityServices, session: string, coupon: Coupon) {
  return (await paymentSection(h, session, coupon)) + (await slipSection(h, session, 'coupon', coupon.id));
}

// ---------------- Routing (temple and Ministry) ----------------
export async function hospitalityTemplePage(h: HospitalityServices, session: string, caps: Caps, name: string, [a, b, c, d]: (string | undefined)[], query: URLSearchParams, crew?: Crew): Promise<Routed> {
  if (a === 'accommodation' && b === 'housekeeping' && caps.housekeeping) {
    const v = await h.housekeeping.overview(session);
    const main = housekeepingPage(v, name, crew);
    if (!c) return { main };
    if (c === 'tasks' && d) { const t = v.tasks.find(x => x.id === d) ?? v.done.find(x => x.id === d); return t ? { main, drawer: taskDrawer(v, t, crew) } : null; }
    if (c === 'rooms' && d) { const r = v.rooms.find(x => x.id === d); return r ? { main, drawer: roomDrawer(v, r, crew) } : null; }
    return null;
  }
  // The approver (Executive Officer) verifies food registrations and sets the rule without any kitchen job: the same page, closing to the prasada board.
  if (a === 'kitchen' && b === 'compliance' && !c && !caps.kitchen && caps.foodCompliance) return { main: complianceDrawer(await h.foodCompliance.overview(session), '/temple/prasada') };
  if (a === 'kitchen' && caps.kitchen) {
    if (b === 'plans' && c && c !== 'new' && !d) {
      const plan = await h.kitchen.overview(session, query.get('day'));
      let found = plan.plans.find(p => p.plan.id === c);
      let v = plan;
      if (!found) {
        // The plan may be on another date: look it up through the service's own read of that date.
        for (const day of [query.get('day')].filter(Boolean)) { v = await h.kitchen.overview(session, day); found = v.plans.find(p => p.plan.id === c); }
      }
      if (!found) return null;
      return { main: kitchenPage(v, name, crew), drawer: planDrawer(v, found, crew) };
    }
    const v = await h.kitchen.overview(session, query.get('day'));
    const main = kitchenPage(v, name, crew);
    if (!b) return { main };
    if (b === 'stock' && !c) return { main, drawer: kitchenStockDrawer(v) };
    if (b === 'compliance' && !c) return { main, drawer: complianceDrawer(await h.foodCompliance.overview(session)) };
    if (b === 'plans' && c === 'new') return { main, drawer: newPlanDrawer(v, query.get('slot') ?? '') };
    return null;
  }
  if (a === 'hospitality-accounts' && !b && caps.hospitalityAccounts) {
    const v = await h.accounts.overview(session, { from: query.get('from'), to: query.get('to') });
    return { main: accountsPage(v, name, !!h.payments, crew) };
  }
  return null;
}

type RulesView = Awaited<ReturnType<HospitalityServices['rules']['overview']>>;
function rulesPage(v: RulesView) {
  const rows = v.rules.map(r => [`<a data-opens-drawer href="${e(pilotRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a>`, e(r.baseline),
    r.approved ? chip(`Approved v${r.approved.version}`, 'ok') : chip('Pending departmental decision', 'warn'),
    r.open ? `v${r.open.version} ${e(r.open.status)}` : '—']);
  return drawer({ id: 'page-title', title: 'Pilot rules HX-1 to HX-8', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: '/ministry', back: '/ministry/hospitality', backLabel: 'Accommodation and prasada',
    body: `<p class="note">Each rule is an engineering default until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department's decision with its order reference, date and issuing authority. This system never decides on the department's behalf.</p>` +
      `<p class="note">Production activation of accommodation or prasada for a temple is refused until every rule has an approved version for its district; live guest ID capture needs an approved HX-3.</p>` +
      `<form class="filters filters-inline" method="get" action="${pilotRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      section('Rules', table({ caption: 'Pilot rules', head: ['Rule', 'Engineering default', 'Status', 'Open version'], rows, empty: '', attrs: 'data-pilot-rules' })) });
}
function ruleDrawer(v: RulesView, ruleId: string) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const open = r.open;
  const params = ruleId === 'HX-3' ? select('parameters.idCapture', 'Capture an ID document?', [['false','No'], ['true','Yes']]) +
      input('parameters.docTypes', 'Document types (comma separated)', 'data-rows="parameters.docTypes" data-split=","') + input('parameters.retentionDays', 'Retention after check-out (days)', 'type="number" min="0" max="3650"') +
      input('parameters.purpose', 'Purpose', 'maxlength="80"') + select('parameters.mandatoryAtCheckIn', 'Mandatory at check-in?', [['false','No'], ['true','Yes']])
    : input('parameters.summary', 'Key parameter (optional, e.g. 24h)', 'maxlength="120"');
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required') + params + reason('Why this version'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) +
      input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId
    ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) +
      select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') +
      input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Text', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}">${e(x.status)}</span>`, e(x.text), `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: ruleId, subtitle: r.approved ? `Approved version ${r.approved.version}` : 'Pending departmental decision', close: pilotRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Engineering default:</strong> ${e(r.baseline)}</p>` + versions + propose + review + decide });
}
export async function hospitalityMinistryPage(h: HospitalityServices, session: string, [c, d]: (string | undefined)[], query: URLSearchParams): Promise<Routed> {
  const v = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction') });
  const main = rulesPage(v);
  if (!c) return { main };
  if (!d && v.rules.some(r => r.id === c)) return { main, drawer: ruleDrawer(v, c) };
  return null;
}
