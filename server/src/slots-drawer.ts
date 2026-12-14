import { drawer, escapeHtml } from './drawer.ts';
import { slotStart, slotEnd } from './slots.ts';
import type { Hold, Slot } from './slots.ts';
import type { CatalogueItem } from './ticketing.ts';
import { chip, table } from './layout.ts';

const itemUrl = (itemId: string) => '/temple/catalogue/items/' + encodeURIComponent(itemId);
export const slotsUrl = (itemId: string) => itemUrl(itemId) + '/slots';
export const slotUrl = (slotId: string) => '/temple/slots/' + encodeURIComponent(slotId);
const form = (endpoint: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="/v1/ticketing/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

// Own temple only (the server already scoped `item` and `slots` to the caller's temple).
function salesStatus(slot: Slot, now: string, through: string) {
  if (slotEnd(slot) <= now) return 'Closed · ended at ' + slot.end + ' IST';
  if (slot.status !== 'open') return slot.status;
  if (slotStart(slot) <= now) return 'Counter open until ' + slot.end + ' IST';
  if (slot.date > through) return 'Visible at the counter on the slot date';
  return slot.status;
}

export function slotsDrawer(item: CatalogueItem, slots: Slot[], permissions: string[], writable: boolean, now: string, through: string) {
  // Each row opens the slot in the drawer (a compact edit that keeps this table in place).
  const rows = slots.map(s => [`<a data-opens-drawer data-slot="${escapeHtml(s.id)}" href="${escapeHtml(slotUrl(s.id))}">${escapeHtml(s.date)} ${escapeHtml(s.start)}–${escapeHtml(s.end)}</a>`,
    String(s.capacity), String(s.held), String(s.booked ?? 0), String(Math.max(0, s.capacity - s.held - (s.booked ?? 0))), chip(salesStatus(s, now, through), s.status === 'open' && s.date <= through ? 'ok' : 'neutral')]);
  const create = (permissions.includes('slot.configure') || permissions.includes('ticket.slot.configure')) && writable ? '<h3>Add a slot (IST)</h3>' + form('slots', 'slot-create', hidden('item', item.id) +
    '<label>Date <input name="date" type="date" required></label><label>Start <input name="start" type="time" required></label>' +
    '<label>End <input name="end" type="time" required></label><label>Capacity <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" required></label>', 'Add slot') : '';
  return drawer({ id: 'slots-title', title: 'Slots: ' + item.name, subtitle: item.kind + ' · times in IST', close: '/temple', back: itemUrl(item.id), backLabel: item.name,
    body: (!writable ? '<p>Slot changes are paused. Check the offering and ticketing status.</p>' :
      !create ? '<p>Ask the person responsible for scheduling to open or change a slot for this offering.</p>' :
      !slots.length ? '<p>Enter the first date, time and capacity below. Times use IST.</p>' :
      permissions.includes('device.manage') ? '<p>After opening a slot, <a href="/temple/counter/tickets">check counter assignments</a>.</p>' :
      '<p>After opening a slot, ask the Ticketing Supervisor to check counter assignments.</p>') +
      table({ caption: 'Slots', head: ['Date and time (IST)', 'Capacity', 'Reserved', 'Booked', 'Remaining', 'Status'], rows, numeric: [1, 2, 3, 4], empty: 'No slots yet.', attrs: 'data-slots' }) + create });
}

export function slotDrawer(slot: Slot, holds: Hold[], permissions: string[], writable: boolean, now: string, through: string) {
  const configure = (permissions.includes('slot.configure') || permissions.includes('ticket.slot.configure')) && writable && slotEnd(slot) > now;
  const capacity = configure ? '<h3>Change capacity</h3>' + form('slots/update', 'slot-capacity', hidden('slot', slot.id) +
    `<label>Capacity <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" value="${slot.capacity}" required></label><label>Reason <textarea name="reason" maxlength="250" required></textarea></label>`, 'Save capacity') : '';
  const toggle = configure ? form('slots/update', 'slot-status', hidden('slot', slot.id) + hidden('status', slot.status === 'open' ? 'closed' : 'open') +
    '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>', slot.status === 'open' ? 'Close slot' : 'Reopen slot') : '';
  const rows = holds.map(h => `<li data-hold-status="${h.status}">${escapeHtml(h.id.slice(0, 8))} · ${h.quantity} × ${money(h.unit.amountMinor)} = ${money(h.totalMinor)} · ${h.status}` +
    ` · tariff from ${escapeHtml(h.unit.effectiveOn)} · expires ${escapeHtml(h.expiresAt)}</li>`).join('');
  return drawer({ id: 'slots-title', title: `${slot.date} ${slot.start}–${slot.end}`, subtitle: salesStatus(slot, now, through), close: slotsUrl(slot.itemId),
    body: `<dl><dt>Capacity</dt><dd data-capacity>${slot.capacity}</dd><dt>Reserved</dt><dd data-held>${slot.held}</dd><dt>Remaining</dt><dd data-remaining>${slot.capacity - slot.held - (slot.booked ?? 0)}</dd>` +
      `<dt>Booked</dt><dd data-booked>${slot.booked ?? 0}</dd><dt>Status</dt><dd data-slot-status="${slot.status}">${escapeHtml(salesStatus(slot, now, through))}</dd></dl>` + capacity + toggle + '<h3>Reservations</h3>' + (rows ? `<ul class="holds">${rows}</ul>` : '<p>No reservations.</p>') });
}
