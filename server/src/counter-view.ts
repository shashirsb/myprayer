import { cashSteps, tillsUrl } from './till-view.ts';
import type { CashCheck } from './counter-tills.ts';

// Counter page: open slots of the cashier's own temple with remaining places, a hold form per slot, and the temple's active holds.
// Every rule (scope, ticket.issue, capacity, slot end, eligibility, expiry, idempotency) is enforced by slots.ts; this only renders.
// Each hold form carries a request key minted for this page load, so a retried submission (double click, network error) returns the same
// hold instead of holding places twice; a reload mints new keys.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { readyCheck, askFrom, type ReadyRow } from './ready-check.ts';

export type People = Record<string, { name: string; phone?: string; caller?: string } | undefined>;
type Board = {
  station?: string; cashier?: string; printer?: boolean; restricted?: boolean;
  today: string;
  slots: { ongoing?: boolean; endsAt?: string; slot: string; name: string; kind: string; date: string; start: string; end: string; capacity: number; remaining: number; unitAmountMinor: number; imageRequired?: boolean }[];
  holds: { id: string; mine?: boolean; name: string; quantity: number; totalMinor: number; expiresAt: string; expired: boolean; createdBy: string; slot: { date: string; start: string; end: string }; imageRequired?: boolean }[];
  paid?: {id:string;service:string;amount:number;at:string}[];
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
    `<button type="submit">Continue</button><p role="alert" data-form-error></p></form>`;
}

export function counterPage(templeName: string, board: Board, canRelease: boolean, tills = false, contact?: string, cash?: CashCheck | null, quick = false, people: People = {}): Panel {
  const slots = table({
    caption: 'Open slots with remaining places', attrs: 'data-counter-slots', stackActions: true,
    head: ['Date', 'Time (IST)', 'Offering', 'Price', 'Remaining', 'Quantity'], numeric: [3, 4],
    rows: board.slots.map(s => [escapeHtml(s.date), `${escapeHtml(s.start)}–${escapeHtml(s.end)}${s.ongoing ? ' ' + chip('In progress', 'ok') : ''}`, `${escapeHtml(s.name)} <span class="muted">${escapeHtml(s.kind)}</span>${photoChip(s.imageRequired)}`,
      money(s.unitAmountMinor), `<span data-remaining>${s.remaining}</span> of ${s.capacity}`, holdForm(s)]),
    empty: 'No more slots available today.',
  });
  const holds = table({
    caption: 'Pending sales at this temple', attrs: 'data-counter-holds', stackActions: true,
    head: ['Sale', 'Offering and slot', 'Places', 'Total', 'Expires (IST)', 'Cancel sale'], numeric: [2, 3],
    rows: board.holds.map(h => [
      h.expired ? 'Expired' : `<a href="/temple/counter/holds/${encodeURIComponent(h.id)}" data-hold="${escapeHtml(h.id)}" title="${escapeHtml(h.id)}">Resume · ${escapeHtml(h.id.slice(0,8))}</a>`,
      `${escapeHtml(h.name)}${photoChip(h.imageRequired)}<br><span class="muted">${escapeHtml(h.slot.date)} ${escapeHtml(h.slot.start)}–${escapeHtml(h.slot.end)}</span>`,
      String(h.quantity), money(h.totalMinor),
      h.expired ? chip('Expired, places return at the next sweep', 'warn') : escapeHtml(istTime(h.expiresAt)),
      canRelease && !h.expired ? `<form class="inline-form" data-drawer-form data-form="hold-release" action="/v1/ticketing/holds/release" method="post">` +
        `<input type="hidden" name="hold" value="${escapeHtml(h.id)}"><label><span class="sr-only">Reason for cancelling sale ${escapeHtml(h.id)}</span>` +
        `<input name="reason" required maxlength="250" placeholder="Reason" autocomplete="off"></label><button type="submit">Cancel reservation</button><p role="alert" data-form-error></p></form>` : '',
    ]),
    empty: 'No pending sales.',
  });
  const minutes = Math.round(board.holdSeconds / 60);
  const pending = board.holds.filter(h => !h.expired).length;
  const available = board.slots.some(s => s.remaining > 0);
  const launcher = quick ? `<div data-sale-board hidden data-place="${escapeHtml(templeName + ' · ' + (board.station ?? 'Counter') + (board.cashier ? ' · ' + board.cashier : ''))}" data-printer="${!!board.printer}" data-cash="${cash === null ? 'Check till' : cash?.blocker ? 'Cash paused' : cash?.till ? 'Till open' : 'Cash available'}">` +
    '<template data-quick-info>' + (board.restricted ? '<small>Only assigned tickets appear. For changes, ask the Ticketing Supervisor to open Counter → Assign tickets.</small>' : '') +     '</template><template data-quick-cash>' + (cash?.blocker ? cashSteps({ ...cash.blocker, counter: board.station ?? cash.blocker.counter }, contact) : cash === null ? '<p>Till status unavailable. Check Cash tills before accepting cash.</p>' : '') + '</template></div>' : '';
  const paid = board.paid?.length ? '<details data-recent-sales><summary>My paid sales today</summary>'+
    '<p>Latest 25 paid sales started at this counter today. Open a sale to check printing or request a reprint.</p><ul>'+
    board.paid.map(r=>'<li><a href="/temple/counter/holds/'+encodeURIComponent(r.id)+'" data-paid-sale="'+escapeHtml(r.id)+'">'+
      escapeHtml(istTime(r.at))+' · '+escapeHtml(r.service)+' · '+money(r.amount)+' · '+escapeHtml(r.id.slice(0,8))+'</a></li>').join('')+
    '</ul></details>' : '';
  const lookup = '<form class="filters" method="get" action="/temple/counter" data-hold-lookup role="search" aria-label="Find a sale">'+
    '<label>Sale reference <input name="hold" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="Enter the full reference"></label>'+
    '<button type="submit">Find sale</button></form>';
  return panel({ id:'page-title', title:'Sell tickets', subtitle:templeName, close:'/temple',back:'/temple',backLabel:'Overview',
    body: cashierReady(templeName, board, cash, contact, people) + launcher + '<div data-sales-desk'+(!available && !pending ? ' data-nothing-to-sell' : '')+' data-counter-day="'+escapeHtml(board.today)+'">'+
      '<div class="sales-tools"><details data-pending-sales id="active-holds"><summary>Pending sales ('+pending+')</summary>'+
      '<p>Unpaid reservations expire after up to '+minutes+' minutes or when the slot ends. Check payment before cancelling.</p>'+holds+'</details>'+paid+
      '<details data-find-sale><summary>Find a sale or reprint</summary>'+lookup+'</details>'+
      '</div>'+
      '<div id="open-slots" data-selling></div><div data-sale-fallback>'+
      (available ? '<p>Choose a ticket and quantity to continue to payment.</p>' : '<p>'+escapeHtml(board.reason ?? 'No tickets available today.')+'</p>')+
      slots+'</div></div>' });
}

// One checklist of what must be true before this cashier's first sale, who fixes each item and a message to send them.
export function cashierReady(templeName: string, board: Board, cash?: CashCheck | null, contact?: string, people: People = {}) {
  // "Ticketing Supervisor" → "Ravi Kumar (Ticketing Supervisor)" when the roster names someone; the greeting uses the same name.
  const whoIs = (role?: string) => role && people[role] ? people[role]!.name + ' (' + role + ')' : role;
  const hello = (role?: string) => 'Hello' + (role && people[role] ? ' ' + people[role]!.name.split(' or ')[0].split(' ')[0] : '') + '. ';
  const call = (role?: string) => role && people[role]?.phone ? { call: { name: people[role]!.caller ?? people[role]!.name, phone: people[role]!.phone! } } : {};
  const counter = board.station ?? 'this counter';
  const where = counter + ' at ' + templeName;
  const open = board.slots.filter(s => s.remaining > 0).length;
  const rows: ReadyRow[] = [];
  if (open) rows.push({ ok: true, title: 'Tickets on sale today', detail: open + (open === 1 ? ' ticket' : ' tickets') + ' to choose from' + (board.restricted ? ', as assigned to this counter.' : '.') });
  else {
    const { who, said, ask } = askFrom(board.reason ?? 'No tickets available today.');
    rows.push({ ok: false, title: 'No tickets to sell yet', detail: said || 'Nothing is open for sale at this counter today.', who: whoIs(who), ...call(who),
      message: who ? hello(who) + where + ' has no tickets to sell today. ' + ask : undefined });
  }
  rows.push(board.printer ? { ok: true, title: 'Printer ready' } : { ok: false, title: 'No printer for this counter',
    detail: 'Tickets cannot be printed until an active printer is assigned to this counter.', who: whoIs('Ticketing Supervisor'), ...call('Ticketing Supervisor'),
    message: hello('Ticketing Supervisor') + 'Please assign an active printer to ' + where + ' in Devices → Counters.' });
  if (cash === null) rows.push({ ok: false, soft: true, title: 'Cash till status unknown', detail: 'Check your cash till before taking cash. UPI and card still work.', link: [tillsUrl, 'Open my cash till'] });
  else if (cash && (cash.required || cash.till)) {
    const status = cash.blocker?.status;
    rows.push(cash.till ? { ok: true, title: 'Opening cash counted', detail: 'You can take cash.' }
      : status === 'issued' ? { ok: false, soft: true, who: 'You', title: 'Count your opening cash', detail: 'Your supervisor has given you opening cash. Count it and accept it, then you can take cash. UPI and card work now.', link: [tillsUrl, 'Count my opening cash'] }
      : status === 'closing' ? { ok: false, soft: true, who: whoIs('Ticketing Supervisor'), ...call('Ticketing Supervisor'), title: 'Cash handover not finished', detail: 'Your shift cash is waiting to be received. Take no cash until a new till is open. UPI and card still work.', link: [tillsUrl, 'Open my cash till'] }
      : status === 'float_disputed' ? { ok: false, soft: true, who: whoIs('Ticketing Supervisor'), ...call('Ticketing Supervisor'), title: 'Opening cash did not match', detail: 'Recount it together with your supervisor. UPI and card still work.', link: [tillsUrl, 'Open my cash till'] }
      : status === 'occupied' || status === 'other_counter' ? { ok: false, soft: true, who: whoIs('Ticketing Supervisor'), ...call('Ticketing Supervisor'), title: 'Till is on another counter', detail: 'Ask your supervisor to sort out the existing till first. UPI and card still work.', link: [tillsUrl, 'Open my cash till'] }
      : { ok: false, soft: true, who: whoIs('Ticketing Supervisor'), ...call('Ticketing Supervisor'), title: 'No opening cash yet', detail: 'You need opening cash (change) before taking cash. UPI and card work now.',
          message: hello('Ticketing Supervisor') + 'Please give me opening cash for ' + where + ' today (Counter → Cash tills → Give a cashier starting cash).' });
  }
  const sold = board.paid?.length ?? 0;
  const work = 'Your work today: sell tickets. ' + open + (open === 1 ? ' ticket' : ' tickets') + ' on sale' + (sold ? ' · ' + (sold >= 25 ? '25+' : sold) + ' sold by you so far' : '') + '. Choose a ticket below.';
  return readyCheck({ id: 'sell', title: 'Ready to sell?', readyText: 'You are ready to sell', doneHint: work, rows }) +
    (contact && rows.some(r => !r.ok) ? '<p class="ready-contact">Not sure? Your reporting contact is ' + escapeHtml(contact) + '.</p>' : '');
}
