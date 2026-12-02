import { drawer, escapeHtml } from './drawer.ts';
import type { Hold, Slot } from './slots.ts';
import type { CatalogueItem } from './ticketing.ts';

const base = '/temple?area=tariff';
export const slotsUrl = (itemId: string) => base + '&view=slots&item=' + encodeURIComponent(itemId);
export const slotUrl = (slotId: string) => base + '&view=slot&slot=' + encodeURIComponent(slotId);
const itemUrl = (itemId: string) => base + '&view=catalogue&item=' + encodeURIComponent(itemId);
const link = (url: string, label: string) => `<a data-drawer-link href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const form = (endpoint: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="/v1/ticketing/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

// Own temple only (the server already scoped `item` and `slots` to the caller's temple).
export function slotsDrawer(item: CatalogueItem, slots: Slot[], permissions: string[], writable: boolean) {
  const rows = slots.map(s => `<li data-slot="${escapeHtml(s.id)}">${link(slotUrl(s.id), `${s.date} ${s.start}–${s.end} · ${s.held}/${s.capacity} held · ${s.status}`)}</li>`).join('');
  const create = permissions.includes('slot.configure') && writable ? '<h3>Add a slot (IST)</h3>' + form('slots', 'slot-create', hidden('item', item.id) +
    '<label>Date <input name="date" type="date" required></label><label>Start <input name="start" type="time" required></label>' +
    '<label>End <input name="end" type="time" required></label><label>Capacity <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" required></label>', 'Add slot') : '';
  return drawer({ id: 'slots-title', title: 'Slots: ' + item.name, subtitle: item.kind, close: '/temple', back: itemUrl(item.id),
    body: (rows ? `<ul class="links">${rows}</ul>` : '<p>No slots yet.</p>') + create });
}

export function slotDrawer(slot: Slot, holds: Hold[], permissions: string[], writable: boolean) {
  const configure = permissions.includes('slot.configure') && writable;
  const capacity = configure ? '<h3>Change capacity</h3>' + form('slots/update', 'slot-capacity', hidden('slot', slot.id) +
    `<label>Capacity <input name="capacity" inputmode="numeric" pattern="[0-9]{1,5}" value="${slot.capacity}" required></label><label>Reason <textarea name="reason" maxlength="250" required></textarea></label>`, 'Save capacity') : '';
  const toggle = configure ? form('slots/update', 'slot-status', hidden('slot', slot.id) + hidden('status', slot.status === 'open' ? 'closed' : 'open') +
    '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>', slot.status === 'open' ? 'Close slot' : 'Reopen slot') : '';
  const rows = holds.map(h => `<li data-hold-status="${h.status}">${escapeHtml(h.id.slice(0, 8))} · ${h.quantity} × ${money(h.unit.amountMinor)} = ${money(h.totalMinor)} · ${h.status}` +
    ` · tariff from ${escapeHtml(h.unit.effectiveOn)} · expires ${escapeHtml(h.expiresAt)}</li>`).join('');
  return drawer({ id: 'slots-title', title: `${slot.date} ${slot.start}–${slot.end}`, subtitle: slot.status, close: '/temple', back: slotsUrl(slot.itemId),
    body: `<dl><dt>Capacity</dt><dd data-capacity>${slot.capacity}</dd><dt>Held</dt><dd data-held>${slot.held}</dd><dt>Remaining</dt><dd data-remaining>${slot.capacity - slot.held - (slot.booked ?? 0)}</dd>` +
      `<dt>Booked</dt><dd data-booked>${slot.booked ?? 0}</dd><dt>Status</dt><dd data-slot-status="${slot.status}">${slot.status}</dd></dl>` + capacity + toggle + '<h3>Holds</h3>' + (rows ? `<ul class="holds">${rows}</ul>` : '<p>No holds.</p>') });
}
