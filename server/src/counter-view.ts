import { cashSteps } from './till-view.ts';
import type { CashCheck } from './counter-tills.ts';
import { guide } from './workflow.ts';
// Counter page: open slots of the cashier's own temple with remaining places, a hold form per slot, and the temple's active holds.
// Every rule (scope, ticket.issue, capacity, slot end, eligibility, expiry, idempotency) is enforced by slots.ts; this only renders.
// Each hold form carries a request key minted for this page load, so a retried submission (double click, network error) returns the same
// hold instead of holding places twice; a reload mints new keys.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, countLinks, table } from './layout.ts';

type Board = {
  station?: string; cashier?: string; printer?: boolean; restricted?: boolean;
  today: string;
  slots: { ongoing?: boolean; endsAt?: string; slot: string; name: string; kind: string; date: string; start: string; end: string; capacity: number; remaining: number; unitAmountMinor: number; imageRequired?: boolean }[];
  holds: { id: string; mine?: boolean; name: string; quantity: number; totalMinor: number; expiresAt: string; expired: boolean; createdBy: string; slot: { date: string; start: string; end: string }; imageRequired?: boolean }[];
  holdSeconds: number;
  reason?: string;
};
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const istTime = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
export const counterUrl = '/temple/counter';
const key = () => 'ctr-' + randomBytes(12).toString('base64url');
// Shown before the hold is made: tickets for this offering need one receipt photo attached at the counter before they are issued.
const photoChip = (required?: boolean) => required ? ' ' + chip('Photo required', 'warn').replace('<span', '<span data-photo-required') : '';

function holdForm(slot: Board['slots'][number]) {
  const max = Math.min(10, slot.remaining);
  if (max < 1) return chip('Sold out', 'warn');
  const options = Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
  return `<form class="inline-form" data-drawer-form data-form="hold-create" data-slot="${escapeHtml(slot.slot)}" data-name="${escapeHtml(slot.name)}" data-kind="${escapeHtml(slot.kind)}" data-time="${escapeHtml(slot.start + ' – ' + slot.end)}" data-remaining="${slot.remaining}" data-photo="${!!slot.imageRequired}" data-sale-end="${escapeHtml(slot.endsAt ?? '')}" action="/v1/ticketing/holds" method="post">` +
    `<input type="hidden" name="slot" value="${escapeHtml(slot.slot)}"><input type="hidden" name="requestKey" value="${key()}">` +
    `<label><span class="sr-only">Places for ${escapeHtml(slot.name)} ${escapeHtml(slot.date)} ${escapeHtml(slot.start)}</span><select name="quantity">${options}</select></label>` +
    `<output data-unit-minor="${slot.unitAmountMinor}" aria-label="Total for selected quantity">${money(slot.unitAmountMinor)}</output>` +
    `<button type="submit">Reserve places</button><p role="alert" data-form-error></p></form>`;
}

export function counterPage(templeName: string, board: Board, canRelease: boolean, tills = false, contact?: string, cash?: CashCheck | null, quick = false): Panel {
  const slots = table({
    caption: 'Open slots with remaining places', attrs: 'data-counter-slots', stackActions: true,
    head: ['Date', 'Time (IST)', 'Offering', 'Price', 'Remaining', 'Hold places'], numeric: [3, 4],
    rows: board.slots.map(s => [escapeHtml(s.date), `${escapeHtml(s.start)}–${escapeHtml(s.end)}${s.ongoing ? ' ' + chip('In progress', 'ok') : ''}`, `${escapeHtml(s.name)} <span class="muted">${escapeHtml(s.kind)}</span>${photoChip(s.imageRequired)}`,
      money(s.unitAmountMinor), `<span data-remaining>${s.remaining}</span> of ${s.capacity}`, holdForm(s)]),
    empty: 'No more slots available today.',
  });
  const holds = table({
    caption: 'Active holds of this temple', attrs: 'data-counter-holds', stackActions: true,
    head: ['Hold', 'Offering and slot', 'Places', 'Total', 'Expires (IST)', 'Release'], numeric: [2, 3],
    rows: board.holds.map(h => [
      `<a href="/temple/counter/holds/${encodeURIComponent(h.id)}" data-hold="${escapeHtml(h.id)}" title="${escapeHtml(h.id)}">Open · ${escapeHtml(h.id.slice(0,8))}</a>`,
      `${escapeHtml(h.name)}${photoChip(h.imageRequired)}<br><span class="muted">${escapeHtml(h.slot.date)} ${escapeHtml(h.slot.start)}–${escapeHtml(h.slot.end)}</span>`,
      String(h.quantity), money(h.totalMinor),
      h.expired ? chip('Expired, places return at the next sweep', 'warn') : escapeHtml(istTime(h.expiresAt)),
      canRelease && !h.expired ? `<form class="inline-form" data-drawer-form data-form="hold-release" action="/v1/ticketing/holds/release" method="post">` +
        `<input type="hidden" name="hold" value="${escapeHtml(h.id)}"><label><span class="sr-only">Reason for releasing hold ${escapeHtml(h.id)}</span>` +
        `<input name="reason" required maxlength="250" placeholder="Reason" autocomplete="off"></label><button type="submit">Release</button><p role="alert" data-form-error></p></form>` : '',
    ]),
    empty: 'No active holds.',
  });
  const minutes = Math.round(board.holdSeconds / 60);
  const mine = board.holds.filter(h => h.mine && !h.expired);
  const available = board.slots.some(s => s.remaining > 0);
  const launcher = quick ? `<div class="qp-launch"><button type="button" data-quick-open data-place="${escapeHtml(templeName + ' · ' + (board.station ?? 'Counter') + (board.cashier ? ' · ' + board.cashier : ''))}" data-printer="${!!board.printer}" data-cash="${cash === null ? 'Check till' : cash?.blocker ? 'Cash paused' : cash?.till ? 'Till open' : 'Cash available'}">Quick Print</button>` +
    '<span>Choose a ticket, take payment and print here.' + (board.restricted ? ' Only assigned tickets appear. Ask the Ticketing Supervisor to change Devices → Counters → Assign tickets.' : '') + '</span>' +
    '<template data-quick-info>' + (!available ? '<p>' + escapeHtml(board.reason ?? 'No available places.') + '</p>' : '') +
    (!board.printer ? '<p>Ask the Ticketing Supervisor to assign an active printer under Devices → Counters before taking payment.</p>' : '') +
    (contact && (!board.printer || !available) ? '<p>Contact ' + escapeHtml(contact) + '</p>' : '') +
    '</template><template data-quick-cash>' + (cash?.blocker ? cashSteps({ ...cash.blocker, counter: board.station ?? cash.blocker.counter }, contact) : cash === null ? '<p>Till status unavailable. Check Cash tills before accepting cash.</p>' : '') + '</template></div>' : '';
  const start = available ? guide('Sell tickets', 'Choose a time and quantity, then select Reserve places. This holds the places without taking payment.',
    ['Places', 'Payment', 'Tickets'], 0, tills ? ['/temple/counter/tills', 'Check cash till'] : undefined)
    : guide('No places available', (contact ? 'Contact ' + contact + ' first. ' : '') + (board.reason ?? 'Ask the Executive Officer to check availability.'));
  const resume = mine.length ? '<nav class="resume-sale" aria-label="Your unfinished sales"><strong>Resume a sale</strong>' +
    mine.slice(0, 3).map(h => `<a href="/temple/counter/holds/${encodeURIComponent(h.id)}">${escapeHtml(h.name)} × ${h.quantity} · ${money(h.totalMinor)} · expires ${istTime(h.expiresAt)} IST</a>`).join('') +
    (mine.length > 3 ? '<a href="#active-holds">See all holds</a>' : '') + '</nav>' : '';
  const summary = countLinks('Counter availability', [
    [board.slots.filter(s => s.remaining > 0).length, 'Slots with places', 'open-slots'],
    [board.slots.reduce((sum, s) => sum + s.remaining, 0), 'Places remaining', 'open-slots'],
    [board.holds.filter(h => !h.expired).length, 'Active holds', 'active-holds'],
  ]);
  return panel({ id: 'page-title', title: 'Counter', subtitle: templeName, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: launcher + start + resume + '<div class="day-tools counter-tools"><form class="filters filters-inline" method="get" action="/temple/counter" data-hold-lookup role="search" aria-label="Open a hold by reference">' +
      '<label>Resume by reference <input name="hold" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="Enter the hold reference"></label>' +
      '<button type="submit">Find sale</button></form>' +
      `<p>Holds last up to <strong>${minutes} ${minutes === 1 ? 'minute' : 'minutes'}</strong> and expire by the slot end. Unpaid places then return to sale.</p></div>` +
      summary + `<h3 id="open-slots" data-counter-day="${escapeHtml(board.today)}">Choose a time · Today, ${escapeHtml(board.today)} (IST)</h3>${slots}<h3 id="active-holds">Active holds</h3>` +
      '<p class="counter-help">Open a hold to take payment, issue the receipt and print tickets.</p>' + holds });
}
