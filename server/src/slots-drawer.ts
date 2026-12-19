import { drawer, escapeHtml } from './drawer.ts';
import { slotStart, slotEnd, slotTimeLabel, placesLabel, isNoLimit, isWholeDay } from './slots.ts';
import type { Hold, Slot } from './slots.ts';
import type { CatalogueItem } from './ticketing.ts';
import { chip, table } from './layout.ts';

const itemUrl = (itemId: string) => '/temple/catalogue/items/' + encodeURIComponent(itemId);
export const slotsUrl = (itemId: string) => itemUrl(itemId) + '/slots';
export const slotUrl = (slotId: string) => '/temple/slots/' + encodeURIComponent(slotId);
const form = (endpoint: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="/v1/ticketing/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
// "2026-12-20" reads "Sun 20 Dec".
export const dayLabel = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

// Own temple only (the server already scoped `item` and `slots` to the caller's temple).
function salesStatus(slot: Slot, now: string, through: string) {
  if (slotEnd(slot) <= now) return isWholeDay(slot) ? 'Closed · the day has ended' : 'Closed · ended at ' + slot.end + ' IST';
  if (slot.status !== 'open') return slot.status;
  if (slotStart(slot) <= now) return isWholeDay(slot) ? 'Counter open until midnight' : 'Counter open until ' + slot.end + ' IST';
  if (slot.date > through) return 'Visible at the counter on the slot date';
  return slot.status;
}

export function slotsDrawer(item: CatalogueItem, slots: Slot[], permissions: string[], writable: boolean, now: string, through: string) {
  // Each row opens the slot in the drawer (a compact edit that keeps this table in place).
  // Mockup F05: the day in words ("Sat 20 Dec") opens it; times, limit, sold, places left and what the counter can do.
  const rows = slots.map(s => [`<a data-opens-drawer data-slot="${escapeHtml(s.id)}" href="${escapeHtml(slotUrl(s.id))}"><strong>${escapeHtml(dayLabel(s.date))}</strong></a>`,
    escapeHtml(slotTimeLabel(s)), placesLabel(s.capacity, s.capacity), String(s.booked ?? 0), placesLabel(Math.max(0, s.capacity - s.held - (s.booked ?? 0)), s.capacity), chip(salesStatus(s, now, through), s.status === 'open' && s.date <= through ? 'ok' : 'neutral')]);
  const create = (permissions.includes('slot.configure') || permissions.includes('ticket.slot.configure')) && writable ? form('slots', 'slot-create', hidden('item', item.id) +
    '<label>Date <input name="date" type="date" required></label>' +
    '<details class="slot-times"><summary>Set times (optional)</summary><p class="hint">Leave both blank to sell all day (24 hours). Fill both to sell only between these times (IST).</p>' +
    '<label>Start <input name="start" type="time"></label><label>End <input name="end" type="time"></label></details>' +
    '<label>Limit (optional) <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" placeholder="No limit"><small class="hint">Leave blank for no limit. Enter a number only if this day needs a cap.</small></label>', 'Add day') : '';
  return drawer({ id: 'slots-title', title: 'Days for ' + item.name, subtitle: 'Pick a day. A day lasts 24 hours and has no limit unless you set one.', close: '/temple', back: itemUrl(item.id), backLabel: 'Tickets and prices › ' + item.name,
    body: (!writable ? '<p>Slot changes are paused. Check the offering and ticketing status.</p>' :
      !create ? '<p>Ask the person responsible for scheduling to open or change a slot for this offering.</p>' :
      !slots.length ? '<p>Choose the first date below. Each day is open all day (24 hours) with no limit, unless you set times or a limit.</p>' :
      permissions.includes('device.manage') ? '<p>After adding a day, <a href="/temple/counter/tickets">check what each counter sells</a>.</p>' :
      '<p>After opening a slot, ask the E-ticket administrator to check what each counter sells.</p>') +
      table({ caption: 'Days', head: ['Day', 'Times', 'Limit', 'Sold', 'Left', 'Counter'], rows, numeric: [3], empty: 'No days yet.', attrs: 'data-slots' }) + (slots.length ? '<p class="et-note">Online booking for a whole day closes at midnight before it starts. Counters sell all day.</p>' : '') + create });
}

export function slotDrawer(slot: Slot, holds: Hold[], permissions: string[], writable: boolean, now: string, through: string) {
  const configure = (permissions.includes('slot.configure') || permissions.includes('ticket.slot.configure')) && writable && slotEnd(slot) > now;
  const capacity = configure ? '<h3>Change the limit</h3>' + form('slots/update', 'slot-capacity', hidden('slot', slot.id) + hidden('limit', 'set') +
    `<label>Limit (optional) <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" value="${isNoLimit(slot.capacity) ? '' : slot.capacity}" placeholder="No limit"><small class="hint">Leave blank for no limit.</small></label><label>Reason <textarea name="reason" maxlength="250" required></textarea></label>`, 'Save limit') : '';
  const toggle = configure ? form('slots/update', 'slot-status', hidden('slot', slot.id) + hidden('status', slot.status === 'open' ? 'closed' : 'open') +
    '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>', slot.status === 'open' ? 'Close slot' : 'Reopen slot') : '';
  const rows = holds.map(h => `<li data-hold-status="${h.status}">${escapeHtml(h.id.slice(0, 8))} · ${h.quantity} × ${money(h.unit.amountMinor)} = ${money(h.totalMinor)} · ${h.status}` +
    ` · tariff from ${escapeHtml(h.unit.effectiveOn)} · expires ${escapeHtml(h.expiresAt)}</li>`).join('');
  return drawer({ id: 'slots-title', title: `${slot.date} · ${slotTimeLabel(slot)}`, subtitle: salesStatus(slot, now, through), close: slotsUrl(slot.itemId),
    body: `<dl><dt>Limit</dt><dd data-capacity>${placesLabel(slot.capacity, slot.capacity)}</dd><dt>Reserved</dt><dd data-held>${slot.held}</dd><dt>Remaining</dt><dd data-remaining>${placesLabel(slot.capacity - slot.held - (slot.booked ?? 0), slot.capacity)}</dd>` +
      `<dt>Booked</dt><dd data-booked>${slot.booked ?? 0}</dd><dt>Status</dt><dd data-slot-status="${slot.status}">${escapeHtml(salesStatus(slot, now, through))}</dd></dl>` + capacity + toggle + '<h3>Reservations</h3>' + (rows ? `<ul class="holds">${rows}</ul>` : '<p>No reservations.</p>') });
}
