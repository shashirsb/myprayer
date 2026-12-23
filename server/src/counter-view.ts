import { cashierCount, cashSteps } from './till-view.ts';
import type { SankalpaConfig } from './sankalpa.ts';
import type { CashCheck } from './counter-tills.ts';

// Counter page: open slots of the cashier's own temple with remaining places, a hold form per slot, and the temple's active holds.
// Every rule (scope, ticket.issue, capacity, slot end, eligibility, expiry, idempotency) is enforced by slots.ts; this only renders.
// Each hold form carries a request key minted for this page load, so a retried submission (double click, network error) returns the same
// hold instead of holding places twice; a reload mints new keys.
import { randomBytes } from 'node:crypto';
import { isNoLimit, isWholeDay, slotTimeLabel } from './slots.ts';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, icon, table } from './layout.ts';

type Board = {
  missing?: string[]; counterMissing?: boolean; simulated?: boolean;
  printerState?: 'online'|'offline'|'unknown'|'unpaired';
  needsPrintEnrollment?: boolean;
  station?: string; cashier?: string; printer?: boolean; restricted?: boolean;
  today: string;
  slots: { ongoing?: boolean; endsAt?: string; slot: string; name: string; kind: string; date: string; start: string; end: string; capacity: number; remaining: number; unitAmountMinor: number; imageRequired?: boolean; sankalpa?: SankalpaConfig }[];
  holds: { id: string; mine?: boolean; name: string; quantity: number; totalMinor: number; expiresAt: string; expired: boolean; createdBy: string; slot: { date: string; start: string; end: string }; imageRequired?: boolean }[];
  paid?: {id:string;service:string;amount:number;at:string}[];
  holdSeconds: number;
  reason?: string;
};
const stationName = (value?: string) => value?.replace(/^(?:syn-)?counter[- ]0*(\d+)$/i,'Counter $1');
function counterLabel(board?: Board, station?: string) {
  const name = stationName(board?.station ?? station);
  const names = new Set(board?.slots.map(s => s.name));
  return name && /^Counter \d+$/.test(name) && names.size === 1 ? name+' — '+[...names][0] : name;
}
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
  return `<form class="inline-form" data-drawer-form data-form="hold-create" data-slot="${escapeHtml(slot.slot)}" data-name="${escapeHtml(slot.name)}" data-kind="${escapeHtml(slot.kind)}" data-time="${escapeHtml(isWholeDay(slot) ? 'Whole day' : slot.start + ' – ' + slot.end)}" data-remaining="${slot.remaining}" data-no-limit="${isNoLimit(slot.capacity)}" data-photo="${!!slot.imageRequired}"${slot.sankalpa ? ` data-sankalpa="${escapeHtml(JSON.stringify(slot.sankalpa))}"` : ''} data-sale-end="${escapeHtml(slot.endsAt ?? '')}" action="/v1/ticketing/holds" method="post">` +
    `<input type="hidden" name="slot" value="${escapeHtml(slot.slot)}"><input type="hidden" name="requestKey" value="${key()}">` +
    `<label><span class="sr-only">Places for ${escapeHtml(slot.name)} ${escapeHtml(slot.date)} ${escapeHtml(slot.start)}</span><select name="quantity">${options}</select></label>` +
    `<output data-unit-minor="${slot.unitAmountMinor}" aria-label="Total for selected quantity">${money(slot.unitAmountMinor)}</output>` +
    `<button type="submit">Continue</button><p role="alert" data-form-error></p></form>`;
}

export function counterPage(templeName: string, board: Board, canRelease: boolean, tills = false, contact?: string, cash?: CashCheck | null, quick = false, cashierLayout = false, sales?: MySales | null): Panel {
  const slots = table({
    caption: 'Open slots with remaining places', attrs: 'data-counter-slots', stackActions: true,
    head: ['Date', 'Time (IST)', 'Offering', 'Price', 'Remaining', 'Quantity'], numeric: [3, 4],
    rows: board.slots.map(s => [escapeHtml(s.date), `${escapeHtml(slotTimeLabel(s))}${s.ongoing ? ' ' + chip('In progress', 'ok') : ''}`, `${escapeHtml(s.name)} <span class="muted">${escapeHtml(s.kind)}</span>${photoChip(s.imageRequired)}`,
      money(s.unitAmountMinor), isNoLimit(s.capacity) ? '<span data-remaining>No limit</span>' : `<span data-remaining>${s.remaining}</span> of ${s.capacity}`, holdForm(s)]),
    empty: 'No more slots available today.',
  });
  const holds = table({
    caption: 'Pending sales at this temple', attrs: 'data-counter-holds', stackActions: true,
    head: ['Sale', 'Offering and slot', 'Places', 'Total', 'Expires (IST)', 'Cancel sale'], numeric: [2, 3],
    rows: board.holds.map(h => [
      h.expired ? 'Expired' : `<a href="/temple/counter/holds/${encodeURIComponent(h.id)}" data-hold="${escapeHtml(h.id)}" title="${escapeHtml(h.id)}">Resume · ${escapeHtml(h.id.slice(0,8))}</a>`,
      `${escapeHtml(h.name)}${photoChip(h.imageRequired)}<br><span class="muted">${escapeHtml(h.slot.date)} ${escapeHtml(slotTimeLabel(h.slot))}</span>`,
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
  const launcher = quick ? `<div data-sale-board hidden data-place="${escapeHtml(templeName + ' · ' + (counterLabel(board) ?? 'Counter') + (board.cashier ? ' · ' + board.cashier : ''))}" data-printer="${!!board.printer}" data-cash="${cash === null ? 'Check till' : cash?.blocker ? 'Cash paused' : cash?.till ? 'Till open' : 'Cash available'}">` +
    '<template data-quick-info>' + (!board.paid?.length ? '<p class="qp-first" data-first-sale><b>To sell a ticket:</b> 1. Tap the ticket. 2. Type how many people on the number pad. 3. Choose Cash, UPI or Card, then Take payment. 4. For cash, press Received once the money is in. Then check your face and the tickets print. If something is missing, this page says who to ask.</p>' : '') + (board.restricted ? '<small>Only assigned tickets appear. For changes, ask the E-ticket administrator to open E-tickets › Counters › Open this counter › What it sells.</small>' : '') + (!available ? '<p>' + escapeHtml(board.reason ?? 'No available places.') + '</p>' : '') +
    (!board.printer ? '<p>Ask the E-ticket administrator to give this counter a working printer under E-tickets › Counters › Open this counter › Printer before taking payment.</p>' : '') +
    (contact && (!board.printer || !available) ? '<p>Contact ' + escapeHtml(contact) + '</p>' : '') +
    '</template><template data-quick-cash>' + (cash?.blocker ? cashSteps({ ...cash.blocker, counter: board.station ?? cash.blocker.counter }, contact) : cash === null ? '<p>Till status unavailable. Check Cash tills before accepting cash.</p>' : '') + '</template></div>' : '';
  const paid = board.paid?.length ? '<details data-recent-sales><summary>My paid sales today</summary>'+
    '<p>Latest 25 paid sales started at this counter today. Open a sale to check printing or request a reprint.</p><ul>'+
    board.paid.map(r=>'<li><a href="/temple/counter/holds/'+encodeURIComponent(r.id)+'" data-paid-sale="'+escapeHtml(r.id)+'">'+
      escapeHtml(istTime(r.at))+' · '+escapeHtml(r.service)+' · '+money(r.amount)+' · '+escapeHtml(r.id.slice(0,8))+'</a></li>').join('')+
    '</ul></details>' : '';
  const lookup = '<form class="filters" method="get" action="/temple/counter" data-hold-lookup role="search" aria-label="Find a sale">'+
    '<label>Sale reference <input name="hold" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="Enter the full reference"></label>'+
    '<button type="submit">Find sale</button></form>';
  return panel({ id:'page-title', title:'Sell tickets', subtitle:templeName, close:'/temple',back:'/temple',backLabel:'Overview',
    body: launcher + '<div data-sales-desk '+(board.needsPrintEnrollment ? 'data-needs-print-enrollment ' : '')+'data-counter-day="'+escapeHtml(board.today)+'">'+
      (cashierLayout && quick ? '<div class="sale-layout" data-sale-layout hidden><a href="/temple/counter/work">← My work</a>'+
        '<span role="heading" aria-level="1">Sell tickets</span><button type="button" data-toggle-sales>Classic view</button></div>' : '') +
      '<div class="sales-tools"><details data-pending-sales id="active-holds"><summary>Pending sales ('+pending+')</summary>'+
      '<p>Unpaid reservations expire after up to '+minutes+' minutes or when the slot ends. Check payment before cancelling.</p>'+holds+'</details>'+paid+mySalesPanel(sales)+
      '<details data-find-sale id="find-sale"><summary>Find a sale or reprint</summary>'+lookup+'</details>'+
      '</div>'+
      '<div id="open-slots" data-selling></div><div data-sale-fallback>'+
      (available ? '<p>Choose a ticket and quantity to continue to payment.</p>' : '<p>'+escapeHtml(board.reason ?? 'No tickets available today.')+'</p>')+
      slots+'</div></div>' });
}

// CR-2 (mockup approved 2026-12-19, https://claude.ai/artifact/RyeUAVYpNYKvTX3yo4Eiv2): the cashier's own sales since they opened, by ticket
// and by how people paid, and what should be in the drawer. Figures come from src/counter-tills.ts mySales (the same entries the close uses).
type MySales = import('./counter-tills.ts').MySales;
const tenderName = { cash: 'Cash', upi: 'UPI', card: 'Card', other: 'Other payment' } as const;
export function salesSummary(s: MySales, heading = true) {
  const n = (x: number | null) => x === null ? '–' : String(x);
  const rows = s.tickets.map(t => '<tr><td>'+escapeHtml(t.name)+'</td><td class="n">'+t.sales+'</td><td class="n">'+n(t.people)+'</td><td class="n">'+money(t.amountMinor)+'</td></tr>').join('') +
    (s.refunds.count ? '<tr><td>Refunds</td><td class="n">'+s.refunds.count+'</td><td class="n"></td><td class="n">− '+money(s.refunds.amountMinor)+'</td></tr>' : '');
  const table = s.sales || s.refunds.count ? '<table class="ms-table"><thead><tr><th>Ticket</th><th class="n">Sales</th><th class="n">People</th><th class="n">Amount</th></tr></thead><tbody>'+rows+
    '<tr class="ms-total"><td>Total</td><td class="n">'+s.sales+'</td><td class="n">'+n(s.people)+'</td><td class="n" data-sales-total="'+s.totalMinor+'">'+money(s.totalMinor)+'</td></tr></tbody></table>'
    : '<p class="ms-empty">No sales yet'+(s.since ? ' since your last close' : ' today')+'.</p>';
  const tenders = '<div class="ms-tenders">'+s.tenders.map(t => '<div><span>'+tenderName[t.tender]+'</span><b>'+money(t.amountMinor)+'</b> <small>'+t.sales+' sale'+(t.sales === 1 ? '' : 's')+'</small></div>').join('')+'</div>';
  const d = s.drawer;
  const drawer = '<div class="ms-drawer" data-drawer-expected="'+d.expectedMinor+'"><b>Cash in your drawer</b>'+
    (s.mode === 'till' ? '<div><span>Starting cash</span><b>'+money(d.floatMinor)+'</b></div>' : '')+
    '<div><span>'+(s.mode === 'till' ? '+ Cash sales since the till opened' : 'Cash sales')+'</span><b>'+money(d.cashMinor)+'</b></div>'+
    (d.beforeTillMinor ? '<div data-before-till><span>+ Cash taken before the till opened'+(s.tillOpenedAt ? ' at '+istTime(s.tillOpenedAt) : '')+' <small>('+d.beforeTillSales+' sale'+(d.beforeTillSales === 1 ? '' : 's')+')</small></span><b>'+money(d.beforeTillMinor)+'</b></div>' : '')+
    (d.cashRefundsMinor ? '<div><span>− Cash refunds</span><b>'+money(d.cashRefundsMinor)+'</b></div>' : '')+
    '<div class="ms-big"><span>Should be in the drawer</span><span>'+money(d.expectedMinor)+'</span></div></div>';
  const since = s.since ? 'since your last close at '+istTime(s.since) : 'today';
  return (heading ? '<p class="ms-sub">'+escapeHtml(counterLabel(undefined, s.counter) || s.counter)+' · '+escapeHtml(since)+'</p>' : '')+table+tenders+drawer+
    '<p class="ms-note">Reprints and cancelled sales are not counted. UPI and card money goes to the temple’s bank, not your drawer.</p>';
}
export function mySalesPanel(s: MySales | null | undefined) {
  if (!s) return '';
  return '<details data-my-sales data-total="'+escapeHtml(money(s.totalMinor))+'"><summary>My sales today ('+escapeHtml(money(s.totalMinor))+')</summary>'+salesSummary(s)+
    (s.pending ? '<p class="ms-note">Your count is with the E-ticket administrator.</p>' : '<p><a class="btn" href="/temple/counter/work?close=1">Close counter and count cash</a></p>')+'</details>';
}

type CashierDay = Awaited<ReturnType<import('./counter-tills.ts').CounterTills['day']>>;
type CashierWork = {
  temple: string; station?: string; cashier?: string; board?: Board & {
    issue?: 'full' | 'disabled' | 'tickets' | 'tariff' | 'ended' | 'schedule'; counterDisabled?: boolean;
  };
  day?: CashierDay | null; cash?: CashCheck | null; supervisor?: string; devices?: string; scheduler?: string; schedulerIsAdmin?: boolean; eoFinal?: boolean;
  refunds: boolean; tills: boolean; closing: boolean; sales?: MySales | null; setup?: boolean; setupState?: string; support?: string; approver?: string; operator?: string;
};
export function cashierWork(w: CashierWork) {
  const { board, day, cash } = w;
  const home = '/temple/counter/work';
  const counter = counterLabel(board,w.station);
  const place = [w.temple, counter].filter(Boolean).join(' · ');
  const own = day?.tills.filter(t => t.cashier.personId === day.personId && t.counter === w.station) ?? [];
  const live = own.find(t => t.open);
  const pending = board?.holds.find(h => h.mine && !h.expired);
  const link = (url: string, label: string) => '<a class="cw-action" href="'+escapeHtml(url)+'">'+escapeHtml(label)+' <span aria-hidden="true">→</span></a>';
  const supervisor = w.supervisor ? w.supervisor + ' · E-ticket administrator' : 'your e-ticket administrator';
  const devices = w.devices ? w.devices + ' · E-ticket administrator' : 'your e-ticket administrator';
  const schedulerRole = w.eoFinal || w.schedulerIsAdmin ? 'E-ticket administrator' : 'Executive Officer';
  const scheduler = w.scheduler ? w.scheduler + ' · ' + schedulerRole : 'your '+schedulerRole;
  const request = (person: string, task: string, label: string) =>
    '<details class="cw-help"><summary>'+escapeHtml(label)+'</summary><p>Share this with '+escapeHtml(person)+'.</p><blockquote>'+
    escapeHtml([w.cashier, place, task].filter(Boolean).join(' · '))+'</blockquote><button type="button" data-share-counter>Share or copy message</button>'+
    '<p role="status"></p></details><a class="cw-check" href="'+home+'">Check again</a>';
  const show = (status: string, title: string, detail: string, action: string, digital = false) =>
    '<div class="cw-state" data-ready="'+(status === 'Ready to sell')+'">'+escapeHtml(status)+'</div><h1>'+escapeHtml(title)+'</h1>'+
    '<p>'+escapeHtml(detail)+'</p>'+action+(digital ? '<a class="cw-check" href="/temple/counter">Sell by UPI or card</a>' : '');
  const printerProblem = board?.printerState === 'unpaired' ? 'Printer pairing needed' :
    board?.printerState === 'offline' ? 'Print agent has not checked in' : board?.printerState === 'unknown' ? 'Printer status unavailable' : '';
  function closeCounterForm() {
    const notes = [500, 200, 100, 50, 20, 10, 5, 2, 1];
    return '<form data-drawer-form data-form="counter-close" action="/v1/ticketing/counter/close" method="post"><fieldset class="denominations"><legend>Cash counted by denomination</legend>'+
      notes.map(n => '<label>₹'+n+' × <input name="denominations.'+n+'" type="number" min="0" max="99999" value="0"></label>').join('')+
      '</fieldset><button class="cw-action" type="submit">Close counter and hand over cash</button><p role="alert" data-form-error></p></form>';
  }
  function requestCash() {
    return w.tills ? '<form class="inline-form" data-drawer-form data-form="till-request" action="/v1/ticketing/tills/request" method="post"><button class="cw-action" type="submit">Request opening cash</button><p role="alert" data-form-error></p></form>' :
      request(supervisor,'Please issue my opening cash for today.','Request opening cash');
  }
  function step() {
    if (w.setup) {
      const state = w.setupState;
      const approver = w.approver ? w.approver+' · Ministry registry approver' : 'The Ministry registry approver';
      const operator = w.operator ? w.operator+' · Ministry registry operator' : 'The Ministry registry operator';
      const [title, detail] = state === 'awaiting_approval' ? ['Pending Ministry approval',approver+' must approve activation before you can sell.'] :
        state === 'configuring' ? ['Ticketing setup in progress','Ask '+scheduler+' to finish the catalogue, prices and slots.'] :
        state === 'suspended' || state === 'retired' ? ['Ticketing is '+state,'Ask '+supervisor+' to check the Ministry decision.'] :
        ['Ticketing needs setup',operator+' must arrange activation with the registry approver.'];
      return show('Sales paused',title,detail,link(counterUrl,'View setup status'));
    }
    if (!w.station) return show('Assignment needed','No counter assigned','Ask your staff administrator to assign you a counter.',link('/staff/sign-in?manage','Check my assignment'));
    // MA-1: closing the counter needs no till. The worker counts the cash; the e-ticket administrator counts it again and confirms.
    if (w.closing && (!live || live.status === 'open')) return show(place,'Close your counter','Count the cash before handing it to '+supervisor+'.',
      '<div class="ms-close"><div data-count-against="'+(w.sales?.drawer.expectedMinor ?? '')+'">'+(live ? cashierCount(live.id,'open') : closeCounterForm())+'<p class="ms-diff" role="status" data-count-result></p></div>'+
      (w.sales ? '<section class="ms-beside"><h2>Today at '+escapeHtml(counter || 'your counter')+'</h2>'+salesSummary(w.sales, false)+'</section>' : '')+'</div>'+
      '<a class="cw-check" href="'+home+'">Cancel</a>');
    if (live?.status === 'closing') return show('Handover pending','Hand over your cash','Ask '+supervisor+' to count and receive it.',link('/temple/counter/tills','Check handover'));
    if (live?.stale || (live && !['issued','open'].includes(live.status))) return show('Cash paused', live.stale ? 'Finish your previous shift' : 'Check the cash difference',
      'Ask '+supervisor+' to review this till before taking cash.', link('/temple/counter/tills','Review till'));
    if (pending) return show('Unfinished sale','Resume your sale',pending.name+' × '+pending.quantity+' · Check payment before collecting money.',
      link(counterUrl+'/holds/'+encodeURIComponent(pending.id),'Resume sale'));
    if (!live && own.some(t => ['handover_disputed','variance_review'].includes(t.status)) && cash?.blocker?.status === 'missing')
      return show(place,'Handover under review','Finance must review the cash difference.',link('/temple/counter/tills','Check handover'));
    if (!live && !day?.requests?.length && own.some(t => ['closed','variance_accepted'].includes(t.status)) && cash?.blocker?.status === 'missing')
      return show(place,'Your shift is closed','For another shift, ask '+supervisor+' for opening cash.',requestCash());
    if (board?.counterMissing) return show(place,'Counter not registered','Ask '+devices+' to check your assigned counter.',request(devices,'Please check the counter on my assignment.','Request help'));
    if (board?.counterDisabled || board?.issue === 'disabled') return show(place,'Counter disabled','Ask '+devices+' to enable this counter.',request(devices,'Please enable this counter.','Request help'));
    if (board?.issue === 'tickets') return show(place,'No tickets assigned','Ask '+devices+' to check ticket assignments.',request(devices,'Please check which tickets I can sell today.','Request ticket access'));
    if (board?.issue) {
      const title = {full:'Today’s slots are full',ended:'Sales have ended for today',tariff:'Ticket prices need review',schedule:'No slots open today'}[board.issue];
      return show(place,title,(board.issue === 'tariff' && board.reason ? board.reason+' ' : '')+'Ask '+scheduler+' to check '+(board.issue === 'tariff' ? 'approval and prices.' : 'today’s schedule.'),request(scheduler,title+'. Please review ticket availability.','Request help'));
    }
    if (!board?.printer) return show(place,'Printer assignment needed','Ask '+devices+' to assign an active printer before taking payment.',request(devices,'Please check the printer assigned to my counter.','Request printer help'));
    if (printerProblem) return show(place,printerProblem,'Ask '+(w.support ? w.support+' · E-ticket administrator' : 'the E-ticket administrator')+' to '+(board.printerState === 'unpaired' ?
      'pair the printer in Devices.' : 'check the counter computer and restart the print agent.'),link(home,'Check again'));
    if (live?.status === 'issued') return show(place,'Count your opening cash','Enter the amount you received. If it differs, contact '+supervisor+'.',cashierCount(live.id,'issued'),true);
    if (!cash || (w.tills && !day)) return show(place,'Check your till','Cash status is unavailable. Check again before accepting cash.',link(home,'Check again'),true);
    if (cash.blocker?.status === 'missing') {
      if (day?.requests?.length) return show(place,'Opening cash requested','Waiting for '+supervisor+' to issue your change. Count it here when you receive it.',link(home,'Check again'),true);
      return show(place,'Opening cash needed','Ask '+supervisor+' for change before taking cash.',requestCash(),true);
    }
    if (cash.blocker) return show(place,'Check your cash till', (cash.blocker.status === 'occupied' ? 'Another cashier has this till. ' : cash.blocker.status === 'other_counter' ? 'Your till is at another counter. ' : '')+'Check with '+supervisor+'.',link(w.tills ? '/temple/counter/tills' : home,'Check till'),true);
    if (board?.needsPrintEnrollment) return show(place, 'Staff photo needed to print',
      'Ask the Staff administrator to add your photo in Users & Roles before taking payment.',link(counterUrl,'Sell tickets'));
    return show('Ready to sell',w.cashier ? 'Welcome, '+w.cashier.split(/\s+/)[0] : 'Welcome',place,link(counterUrl,'Sell tickets'));
  }
  const sales = board?.paid?.map(r => '<li><a href="/temple/counter/holds/'+encodeURIComponent(r.id)+'">'+
    escapeHtml(istTime(r.at)+' · '+r.service+' · '+money(r.amount)+' · '+r.id.slice(0,8))+'</a></li>').join('');
  const checks = [
    ['E-ticketing', w.setup ? 'Setup required' : w.setupState === 'active' ? 'Active' : 'Status unavailable'],
    ['Counter', !w.station ? 'Assignment needed' : board?.counterMissing ? 'Not registered' : board?.counterDisabled ? 'Disabled' : counter || 'Check assignment'],
    ['Tickets and prices', !board ? 'Not checked' : board.issue ? board.reason || 'Check availability' : 'Available'],
    ['Printer', !board ? 'Not checked' : !board.printer ? 'Assignment needed' : printerProblem || (board.printerState === 'online' ? 'Agent connected' : board.simulated ? 'Test printer' : 'Assigned')],
    ['Opening cash', !cash ? 'Not checked' : !cash.required ? 'Optional' : live?.status === 'issued' ? 'Count cash' :
      day?.requests?.length ? 'Requested' : cash.till ? 'Open' : cash.blocker?.status === 'missing' ? 'Needed' : 'Review till'],
  ];
  // Advance from live checks on each visit, without asking the cashier to confirm completed work.
  const stage = w.setup ? 1 : !w.station || board?.counterMissing || board?.counterDisabled ? 2 :
    board?.issue ? 3 : !board?.printer || printerProblem ? 4 : cash?.blocker || !cash || live?.status === 'issued' ? 5 : 0;
  const opening = stage && !pending && !live?.stale && (!live || live.status === 'issued') &&
    (!own.length || live || day?.requests?.length);
  const heading = opening ? '<div class="cw-progress" aria-label="Open counter">'+
    '<strong>Open counter</strong> · Step '+stage+' of 5 · '+checks[stage-1][0]+
    '<progress max="5" value="'+(stage-1)+'" aria-label="Completed setup steps"></progress></div>' : '';
  const progress = w.closing || pending || live?.status === 'closing' ? '' :
    '<details class="cw-checklist"><summary>Check counter setup</summary><dl>'+
    checks.map(([label,value])=>'<div><dt>'+escapeHtml(label)+'</dt><dd>'+escapeHtml(value)+'</dd></div>').join('')+
    '</dl></details>';
  const omitted = !board?.issue && board?.missing?.length ? '<details class="cw-checklist"><summary>Why are some tickets missing?</summary><p>'+
    escapeHtml(board.missing.join(' ')+' Ask '+scheduler+' to review.')+'</p></details>' : '';
  return '<section class="cw-desk"><img src="/staff/art/print-counter" alt="">'+heading+step()+progress+omitted+
    (w.setup || !w.station || (w.closing && (!live || live.status === 'open')) ? '' : '<nav aria-label="Counter actions"><details><summary>'+icon('registry')+'Today’s sales</summary><small>Latest 25 paid sales at this counter</small><ul>'+
      (sales || '<li>No paid sales yet.</li>')+'</ul><a href="/temple/counter#find-sale">Find a sale or reprint</a></details>'+
      (w.refunds ? '<a href="/temple/refunds">'+icon('refunds')+'Refunds</a>' : '')+
      (!live || live.status === 'open' ? '<a href="'+home+'?close=1">'+icon('counter')+'Close counter</a>' : w.tills ? '<a href="/temple/counter/tills">'+icon('counter')+'Cash till</a>' : '')+'</nav>')+'</section>';
}
