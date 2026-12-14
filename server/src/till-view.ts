import { guide, resolution } from './workflow.ts';
// Counter cash tills page (M04-02): the tills of an IST day with float, close, receipt and variance, and the forms each person may use.
// Every rule (who, which counter, blind counts, independence, tolerance, authority) is enforced by src/counter-tills.ts; this only renders.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import type { CounterTills } from './counter-tills.ts';

type View = Awaited<ReturnType<CounterTills['day']>>;
export const tillsUrl = '/temple/counter/tills';
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const form = (name: string, action: string, fields: string, label: string) =>
  `<form class="inline-form" data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const statusTone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { open: 'ok', closed: 'ok', variance_accepted: 'warn', issued: 'neutral', closing: 'neutral',
  float_disputed: 'danger', handover_disputed: 'danger', variance_review: 'warn', cancelled: 'neutral' };
const notes = ['500', '200', '100', '50', '20', '10', '5', '2', '1'];
const countField = (label: string) => `<label>${label} (₹) <input name="count" inputmode="decimal" required pattern="\\d{1,7}(\\.\\d{1,2})?" autocomplete="off"></label>`;

type Blocker = NonNullable<import('./counter-tills.ts').CashCheck['blocker']>;
export function cashSteps(block: Blocker, contact?: string, atTill = false) {
  const { status, day, counter } = block;
  let reason = 'No opening cash has been issued to you at ' + counter + '.';
  const steps: string[] = [];
  if (status === 'closing') {
    reason = 'The till for ' + counter + ' from ' + day + ' is waiting for handover.';
    steps.push('Hand the cash to a Ticketing Supervisor other than yourself. They count it and select Receive cash.',
      'The counter is free after receipt. An independent Finance Approver reviews any disputed count or variance above tolerance separately.');
  } else if (status === 'float_disputed') {
    reason = 'Your opening count did not match the amount issued.';
    steps.push('Recount with the Ticketing Supervisor. They must cancel the disputed float before issuing another.');
  } else if (status === 'issued') {
    reason = 'Your opening cash is waiting for your count at ' + counter + '.';
  } else if (status === 'occupied' || status === 'other_counter') {
    reason = status === 'occupied' ? 'This counter already has a till assigned to another cashier.' : 'Your till is assigned to another counter.';
    steps.push('Check your counter under My assignment. Ask the Ticketing Supervisor to resolve the existing till before switching counters.');
  }
  if (status !== 'issued') steps.push('Ask the Ticketing Supervisor to issue opening cash to you at ' + counter + '.');
  steps.push('In Cash tills, count what you received, enter the amount and select Accept float.',
    'Once the till says Open, return to the sale. Check that the reservation is active and unpaid before taking cash.');
  return resolution(reason, steps, contact, atTill ? undefined : [tillsUrl, 'Open Cash tills']);
}

// Supervisor's morning view: one row per counter with everything a cashier needs before the first sale (cashier, printer, tickets, opening cash).
export type CounterReadiness = { id: string; name: string; status: string; printer: boolean; tickets: 'all' | number }[];
function countersToday(view: View, pairs: { station: string; person: string }[], counters: CounterReadiness, issue: string) {
  const ids = [...new Set([...counters.filter(c => c.status === 'active').map(c => c.id), ...pairs.filter(p => /counter/.test(p.station) || counters.some(c => c.id === p.station)).map(p => p.station)])];
  if (!ids.length) return '';
  const tick = (ok: boolean, yes: string, no: string, link?: string) => ok ? '<span class="ready-yes">✓ ' + yes + '</span>' : '<span class="ready-no">✕ ' + no + '</span>' + (link ?? '');
  let ready = 0;
  const rows = ids.map(id => {
    const c = counters.find(x => x.id === id);
    const till = view.tills.find(t => t.counter === id && t.open);
    const cashiers = [...new Set([...(till ? [till.cashier.personId] : []), ...pairs.filter(p => p.station === id).map(p => p.person)])];
    const cash = !till ? tick(false, '', 'Not given', cashiers.length ? ' <a href="#give-cash">Give opening cash</a>' : '')
      : till.status === 'open' ? tick(true, 'Counted and open', '') : till.status === 'issued' ? '<span class="ready-wait">… Given, cashier to count</span>'
      : '<span class="ready-wait">… ' + escapeHtml(till.status.replace(/_/g, ' ')) + '</span>';
    const printer = !c ? '<span class="muted">Not registered</span>' : tick(c.printer, 'Printer ready', 'No printer', ' <a href="/temple/devices">Assign</a>');
    const tickets = !c ? '<span class="muted">—</span>' : c.tickets === 'all' ? tick(true, 'All tickets', '') : tick(c.tickets > 0, c.tickets + ' selected', 'None', ' <a href="/temple/counter/tickets?counter=' + encodeURIComponent(id) + '">Assign</a>');
    const ok = !!c && c.printer && c.tickets !== 0 && cashiers.length > 0 && till?.status === 'open';
    if (ok) ready++;
    return [(ok ? '<span class="ready-yes">✓</span> ' : '') + '<strong>' + escapeHtml(c?.name ?? id) + '</strong>',
      cashiers.length ? cashiers.map(escapeHtml).join('<br>') : '<span class="ready-no">✕ No cashier</span>', printer, tickets, cash];
  });
  return '<section class="counters-today" data-counters-today><h2>Counters ready for today</h2><p class="ready-head">' + ready + ' of ' + ids.length + ' counters ready to sell. ' +
    (ready < ids.length ? 'Fix each ✕ from left to right.' : 'Every counter can sell.') + '</p>' +
    table({ caption: 'Counters ready for today', attrs: 'data-counter-readiness', head: ['Counter', 'Cashier', 'Printer', 'Tickets it sells', 'Opening cash'], rows, empty: 'No counters registered.' }) +
    (issue ? '<div class="give-cash">' + issue + '</div>' : '') + '</section>';
}

export function tillsPage(templeName: string, view: View, station?: string, contact?: string, pairs?: { station: string; person: string }[] | null, counters?: CounterReadiness): Panel {
  const ownTill = view.tills.find(t => t.cashier.personId === view.personId && t.counter === station && t.open);
  const counterLabel = station?.replace(/^syn-counter-0*/, 'Counter ');
  const request = station && view.today === view.day && !ownTill && !view.tills.some(t => t.open && (t.counter === station || t.cashier.personId === view.personId))
    ? '<section class="desk-request"><h3>Opening cash needed</h3><p>Opening cash is the change you start with. It is also called a float.</p>' +
      '<ol><li>Share the request below with your ticketing supervisor.</li><li>When the cash arrives, refresh this page and count the money yourself.</li><li>Enter your count and select Accept float. Wait for Open before collecting cash.</li></ol>' +
      '<blockquote>Please issue my opening cash for ' + escapeHtml(counterLabel ?? station) + ' at ' + escapeHtml(templeName) +
      ' today. Open Services → Counter → Cash tills and choose Give a cashier starting cash.</blockquote>' +
      '<button type="button" data-copy-request>Copy request</button> <span role="status">Copying this message does not send it.</span></section>' : '';
  const start = !station || view.day !== view.today ? '' :
    ownTill?.stale && ownTill.status === 'open' ? guide('Settle your previous till', 'This till is from ' + ownTill.businessDay + '. Ask the ticketing supervisor to settle it and issue today’s opening cash.') :
    ownTill?.status === 'open' ? guide('Your cash till is open', 'You can record cash payments at this counter.', [], 0, ['/temple/counter', 'Back to sales']) :
    ownTill?.status === 'issued' ? guide('Count your opening cash', 'Enter what you counted below and select Accept float. The till opens when the amounts match.') :
    ownTill?.status === 'closing' ? guide('Cash sales paused', 'Your shift count is submitted. Do not collect cash until the handover is complete and your new till is open.') :
    guide(ownTill ? 'Check the till status' : 'Opening cash needed', (contact ? 'Contact ' + contact + ' first. ' : '') +
      (ownTill ? 'Ask the ticketing supervisor to review the till below.' : 'Ask the ticketing supervisor to issue your opening cash for ' + station + '.'));
  // A person can switch assignments, but only a different person can receive cash.
  const waiting = view.tills.filter(t => t.status === 'closing');
  const ownHandover = waiting.find(t => t.cashier.personId === view.personId);
  const handoverHelp = ownHandover && view.canIssue ? resolution(
    'Till ' + ownHandover.number + ' at ' + ownHandover.counter + ' is still closing.',
    ['You recorded the cashier count for this till. Switching roles on the same account cannot unlock Receive cash.',
      'Hand the cash to a different Ticketing Supervisor. They must sign in with their own account and open Counter → Cash tills.',
      'Ask them to find this till dated ' + ownHandover.businessDay + ', count the cash independently, enter Cash received (₹) and select Receive cash.',
      'Select Show to refresh. Once receipt is recorded, this counter can get a new float. Finance reviews any discrepancy separately.'], contact)
    : waiting.some(t => t.canReceive) ? resolution('Cash handover pending', [
      'Check the till number, date, counter and cashier before receiving the money.',
      'Count the money yourself. The cashier’s count stays hidden during a blind handover.',
      'Enter the actual amount under Cash received (₹) and select Receive cash. Check for “received by” on the till.'], contact) : '';
  const rows = view.tills.map(t => {
    const own = t.cashier.personId === view.personId;
    const actions = [
      t.status === 'closing' && !t.canReceive ? '<span class="till-handoff-note" data-awaiting-receiver>' +
        (own ? 'You cannot receive your own handover. Ask another Ticketing Supervisor to receive the cash.' :
          'Waiting for a Ticketing Supervisor other than the cashier to receive the cash.') + '</span>' : '',
      t.status === 'issued' && own ? form('till-accept', '/v1/ticketing/tills/accept', hidden('till', t.id) + countField('Float counted'), 'Accept float') : '',
      (t.status === 'issued' || t.status === 'float_disputed') && view.canIssue ? form('till-cancel', '/v1/ticketing/tills/cancel', hidden('till', t.id) +
        '<label><span class="sr-only">Reason</span><input name="reason" required minlength="5" maxlength="250" placeholder="Reason"></label>', 'Cancel float') : '',
      t.status === 'open' && own ? form('till-close', '/v1/ticketing/tills/close', hidden('till', t.id) +
        `<fieldset class="denominations"><legend>Cash counted by denomination</legend>${notes.map(n => `<label>₹${n} × <input name="denominations.${n}" type="number" min="0" max="99999" value="0"></label>`).join('')}</fieldset>`,
        'Close shift') : '',
      t.canReceive ? form('till-receive', '/v1/ticketing/tills/receive', hidden('till', t.id) + countField('Cash received'), 'Receive cash') : '',
      (t.status === 'variance_review' || t.status === 'handover_disputed') && view.canDecide ? form('till-decide', '/v1/ticketing/tills/decide', hidden('till', t.id) +
        '<label><span class="sr-only">Reason</span><input name="reason" required minlength="5" maxlength="250" placeholder="Reason for accepting"></label>', 'Accept variance') : '',
    ].join('');
    const close = t.close && 'countedMinor' in t.close ? t.close as Required<NonNullable<typeof t.close>> : null;
    return [
      `<span data-till="${escapeHtml(t.id)}">${escapeHtml(t.number)}</span>${t.stale ? ' ' + chip('From ' + t.businessDay, 'danger') : ''}`,
      escapeHtml(t.counter) + '<br><span class="muted">' + escapeHtml(t.cashier.personId) + '</span>',
      t.floatMinor === null ? '<span class="muted">count blind</span>' : money(t.floatMinor),
      close ? `${money(close.cashCollectionsMinor)} <span class="muted">(${close.cashCollections})</span>` : t.close ? '<span class="muted">count blind</span>' : '',
      close ? `${money(close.countedMinor)} of ${money(close.expectedMinor)}` : '',
      close ? `<span data-variance="${close.varianceMinor}">${money(close.varianceMinor)}</span>` + (t.lateCashMinor ? '<br>' + chip('Late cash ' + money(t.lateCashMinor), 'warn') : '') : '',
      `<span data-till-status="${t.status}">${chip(t.status.replace(/_/g, ' '), statusTone[t.status] ?? 'neutral')}</span>` +
        (t.receipt ? `<br><span class="muted">received by ${escapeHtml(t.receipt.by)}${t.receipt.matchesCashier ? '' : ', count differs'}</span>` : '') +
        (t.decision ? `<br><span class="muted">accepted by ${escapeHtml(t.decision.by)}: ${escapeHtml(t.decision.reason)}</span>` : ''),
      actions,
    ];
  });
  const tills = table({ caption: 'Cash tills of ' + view.day, attrs: 'data-tills', head: ['Till', 'Counter and cashier', 'Float', 'Cash taken', 'Counted', 'Variance', 'Status', 'Action'],
    numeric: [2, 3, 4, 5], rows, empty: 'No tills for this day.' });
  const available = pairs?.filter(p => !view.tills.some(t => t.open && (t.counter === p.station || t.cashier.personId === p.person)));
  const issue = !view.canIssue ? '' : view.day !== view.today ? '<a href="/temple/counter/tills">Go to today to give a cashier starting cash</a>'
    : !available?.length ? '<p>' + (pairs?.length ? 'All assigned cashiers or counters have an open till. Check the tills below before starting another shift.'
      : 'No cashier and counter available. Ask the temple administrator to check the cashier’s active counter assignment, then refresh this page.') + '</p>'
    : '<h3 id="give-cash">Give a cashier starting cash</h3><p>Count the money you give the cashier for change. This is the opening float. The cashier must count and accept it before taking cash.</p>' + form('till-issue', '/v1/ticketing/tills/issue', hidden('requestKey', 'till-' + randomBytes(12).toString('base64url')) +
    '<label>Counter and cashier <select required data-till-pair><option value="">Choose an assigned cashier</option>' +
    available.map((p,i) => `<option value="${i}" data-counter="${escapeHtml(p.station)}" data-cashier="${escapeHtml(p.person)}">${escapeHtml(counters?.find(c => c.id === p.station)?.name ?? p.station)} · ${escapeHtml(p.person)}</option>`).join('') +
    '</select></label>' +
    '<label>Starting cash (₹) <input name="float" required inputmode="decimal" pattern="\\d{1,7}(\\.\\d{1,2})?"></label>', 'Issue float');
  const supervisorFirst = view.canIssue && view.day === view.today && !station;
  const exceptions = view.exceptions ? `<p data-till-exceptions>${view.exceptions.inReview} awaiting a finance approver · ${view.exceptions.stale} left open from earlier days · ` +
    `${view.exceptions.lateCash} with cash captured after the close · ${view.exceptions.unattributedCash} cash collections without a till</p>` : '';
  return panel({ id: 'page-title', title: 'Counter cash tills', subtitle: templeName, close: '/temple',
    body: (supervisorFirst ? countersToday(view, pairs ?? [], counters ?? [], issue) : '') + (request || start) + handoverHelp + (!request && station && !(ownHandover && view.canIssue) && view.day === view.today && ownTill?.status !== 'open'
      ? cashSteps({ status: ownTill?.status ?? (view.tills.some(t => t.open && t.cashier.personId === view.personId) ? 'other_counter' : view.tills.some(t => t.open && t.counter === station) ? 'occupied' : 'missing'), counter: counterLabel ?? station, day: ownTill?.businessDay }, contact, true) : '') +
      '<details><summary>How the count and handover work</summary><p class="note">A supervisor issues the float. The cashier counts it and the till opens only when the count matches. Cash orders need the cashier\'s open till. ' +
      'At the end of the shift the cashier counts and closes; another supervisor receives the cash and counts it again. A variance over the tolerance, or a count that differs, ' +
      'waits for a finance approver. Policy values are proposals until the temple approves a counter till policy (Policies page).</p></details>' +
      `<form class="filters" method="get" action="${tillsUrl}"><label>Day <input type="date" name="day" value="${escapeHtml(view.day)}"></label><button type="submit">Show</button></form>` +
      exceptions + tills + (supervisorFirst ? '' : issue) });
}
