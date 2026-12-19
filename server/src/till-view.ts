import { guide, resolution } from './workflow.ts';
// Counter cash tills page (M04-02): the tills of an IST day with float, close, receipt and variance, and the forms each person may use.
// Every rule (who, which counter, blind counts, independence, tolerance, authority) is enforced by src/counter-tills.ts; this only renders.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip } from './layout.ts';
import { counterName as niceCounter } from './counters-page.ts';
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
    steps.push('Hand the cash to an E-ticket administrator other than yourself. They count it and select Receive cash.',
      'The counter is free after receipt. An independent Finance Approver reviews any disputed count or variance above tolerance separately.');
  } else if (status === 'float_disputed') {
    reason = 'Your opening count did not match the amount issued.';
    steps.push('Recount with the E-ticket administrator. They must cancel the disputed float before issuing another.');
  } else if (status === 'issued') {
    reason = 'Your opening cash is waiting for your count at ' + counter + '.';
  } else if (status === 'occupied' || status === 'other_counter') {
    reason = status === 'occupied' ? 'This counter already has a till assigned to another cashier.' : 'Your till is assigned to another counter.';
    steps.push('Check your counter under My assignment. Ask the E-ticket administrator to resolve the existing till before switching counters.');
  }
  if (status !== 'issued') steps.push('Ask the E-ticket administrator to issue opening cash to you at ' + counter + '.');
  steps.push('In Cash tills, count what you received, enter the amount and select Accept float.',
    'Once the till says Open, return to the sale. Check that the reservation is active and unpaid before taking cash.');
  return resolution(reason, steps, contact, atTill ? undefined : [tillsUrl, 'Open Cash tills']);
}

export function tillsPage(templeName: string, view: View, station?: string, contact?: string, pairs?: { station: string; person: string; name?: string }[] | null, requestId?: string | null,
  // CR-1: counter names by ID and people's names by person ID, so cards show names rather than codes (missing ones fall back to the code).
  labels: { counters?: Record<string, string>; people?: Record<string, string> } = {}): Panel {
  const ownTill = view.tills.find(t => t.cashier.personId === view.personId && t.counter === station && t.open);
  const counterName = (value:string) => niceCounter(labels.counters?.[value] ?? value);
  const personName = (id: string) => labels.people?.[id] ?? pairs?.find(p => p.person === id)?.name ?? id;
  const cashierName = (station:string,person:string) => pairs?.find(p=>p.station===station && p.person===person)?.name || personName(person);
  const counterLabel = station?.replace(/^syn-counter-0*/, 'Counter ');
  const request = station && view.today === view.day && !ownTill && !view.tills.some(t => t.open && (t.counter === station || t.cashier.personId === view.personId))
    ? '<section class="desk-request"><h3>Opening cash needed</h3><p>Opening cash is the change you start with. It is also called a float.</p>' +
      (view.requests?.length ? '<p>Opening cash requested. Refresh when your supervisor gives you the cash.</p>' :
        '<a href="/temple/counter/work">Open counter and request cash</a>')+
      '<details><summary>Contact your E-ticket administrator directly</summary><ol><li>Share the request below with your E-ticket administrator.</li><li>When the cash arrives, refresh this page and count the money yourself.</li><li>Enter your count and select Accept float. Wait for Open before collecting cash.</li></ol>' +
      '<blockquote>Please issue my opening cash for ' + escapeHtml(counterLabel ?? station) + ' at ' + escapeHtml(templeName) +
      ' today. Open Services → Counter → Cash tills and choose Give a cashier starting cash.</blockquote>' +
      '<button type="button" data-copy-request>Copy request</button> <span role="status">Copying this message does not send it.</span></details></section>' : '';
  const start = !station || view.day !== view.today ? '' :
    ownTill?.stale && ownTill.status === 'open' ? guide('Settle your previous till', 'This till is from ' + ownTill.businessDay + '. Ask the E-ticket administrator to settle it and issue today’s opening cash.') :
    ownTill?.status === 'open' ? guide('Your cash till is open', 'You can record cash payments at this counter.', [], 0, ['/temple/counter', 'Back to sales']) :
    ownTill?.status === 'issued' ? guide('Count your opening cash', 'Enter what you counted below and select Accept float. The till opens when the amounts match.') :
    ownTill?.status === 'closing' ? guide('Cash sales paused', 'Your shift count is submitted. Do not collect cash until the handover is complete and your new till is open.') :
    guide(ownTill ? 'Check the till status' : 'Opening cash needed', (contact ? 'Contact ' + contact + ' first. ' : '') +
      (ownTill ? 'Ask the E-ticket administrator to review the till below.' : 'Ask the E-ticket administrator to issue your opening cash for ' + station + '.'));
  // A person can switch assignments, but only a different person can receive cash.
  const waiting = view.tills.filter(t => t.status === 'closing');
  const ownHandover = waiting.find(t => t.cashier.personId === view.personId);
  const handoverHelp = ownHandover && view.canIssue ? resolution(
    'Till ' + ownHandover.number + ' at ' + ownHandover.counter + ' is still closing.',
    ['You recorded the cashier count for this till. Switching roles on the same account cannot unlock Receive cash.',
      'Hand the cash to a different E-ticket administrator. They must sign in with their own account and open Counter → Cash tills.',
      'Ask them to find this till dated ' + ownHandover.businessDay + ', count the cash independently, enter Cash received (₹) and select Receive cash.',
      'Select Show to refresh. Once receipt is recorded, this counter can get a new float. Finance reviews any discrepancy separately.'], contact)
    : waiting.some(t => t.canReceive) ? resolution('Cash handover pending', [
      'Check the till number, date, counter and cashier before receiving the money.',
      'Count the money yourself. The cashier’s count stays hidden during a blind handover.',
      'Enter the actual amount under Cash received (₹) and select Receive cash. Check for “received by” on the till.'], contact) : '';
  // CR-1 (mockup approved 2026-12-19): one card per till of the day, grouped by what needs doing first (problems, then cash waiting for you),
  // with the till's steps as a bar and only the forms the viewer may use now. Same forms, same rules (src/counter-tills.ts).
  const label: Record<string, string> = { issued: 'Starting cash given', float_disputed: 'Starting cash not accepted', open: 'Selling', closing: 'Closed, cash to count',
    closed: 'Done', variance_review: 'Difference: finance to check', handover_disputed: 'Counts differ: finance to check', variance_accepted: 'Done, difference accepted', cancelled: 'Cancelled' };
  const problem = (t: View['tills'][number]) => t.stale || ['float_disputed', 'variance_review', 'handover_disputed'].includes(t.status);
  const rank = (t: View['tills'][number]) => problem(t) ? 0 : t.canReceive || (t.canReview && view.canDecide) ? 1 : ['issued', 'open', 'closing'].includes(t.status) ? 2 : 3;
  const steps = (t: View['tills'][number]) => {
    const at = t.status === 'issued' || t.status === 'float_disputed' ? 0 : t.status === 'open' ? 1 : t.status === 'closing' ? 2 : t.status === 'cancelled' ? -1 : 3;
    const names = ['Starting cash', 'Selling', 'Closed', 'Counted'];
    const bad = t.status === 'float_disputed' ? 0 : t.status === 'variance_review' || t.status === 'handover_disputed' ? 3 : -1;
    return `<ol class="th-steps" aria-label="Steps">${names.map((n, i) => `<li data-step="${i === bad ? 'problem' : i < at || (i === at && at === 3) ? 'done' : i === at ? 'now' : 'todo'}">${n}</li>`).join('')}</ol>`;
  };
  const cards = [...view.tills].sort((a, b) => rank(a) - rank(b)).map(t => {
    const own = t.cashier.personId === view.personId;
    const actions = [
      t.status === 'closing' && !t.canReceive ? '<span class="till-handoff-note" data-awaiting-receiver>' +
        (own ? 'You cannot receive your own handover. Ask another E-ticket administrator to receive the cash.' :
          'Waiting for a E-ticket administrator other than the cashier to receive the cash.') + '</span>' : '',
      t.status === 'issued' && own ? cashierCount(t.id, 'issued') : '',
      (t.status === 'issued' || t.status === 'float_disputed') && view.canIssue ? '<details class="th-more"><summary>Cancel starting cash…</summary>' + form('till-cancel', '/v1/ticketing/tills/cancel', hidden('till', t.id) +
        '<label><span class="sr-only">Reason</span><input name="reason" required minlength="5" maxlength="250" placeholder="Reason"></label>', 'Cancel float') + '</details>' : '',
      t.status === 'open' && own ? cashierCount(t.id, 'open') : '',
      t.canReceive ? form('till-receive', '/v1/ticketing/tills/receive', hidden('till', t.id) + countField('Cash received'), 'Receive cash') : '',
      !t.canReview && (t.status === 'variance_review' || t.status === 'handover_disputed') ? '<span>Waiting for an independent finance decision.</span>' : '',
      t.canReview && view.canDecide ? form('till-decide', '/v1/ticketing/tills/decide', hidden('till', t.id) +
        '<label><span class="sr-only">Reason</span><input name="reason" required minlength="5" maxlength="250" placeholder="Reason for accepting"></label>', 'Accept variance') : '',
    ].join('');
    const close = t.close && 'countedMinor' in t.close ? t.close as Required<NonNullable<typeof t.close>> : null;
    const figure = (name: string, value: string) => `<div><span>${name}</span><b>${value}</b></div>`;
    const tone = problem(t) ? 'danger' : t.canReceive ? 'warn' : statusTone[t.status] === 'ok' && t.status !== 'open' ? 'ok' : 'neutral';
    const status = t.canReceive ? 'Waiting for you' : label[t.status] ?? t.status.replace(/_/g, ' ');
    return `<article class="th-card" data-till-card data-tone="${tone}"><header><h3>${escapeHtml(counterName(t.counter))} · ${escapeHtml(cashierName(t.counter, t.cashier.personId))}</h3>` +
      `<span data-till-status="${t.status}">${chip(status, tone)}</span></header>` +
      `<p class="th-meta"><span data-till="${escapeHtml(t.id)}">${escapeHtml(t.number)}</span>${t.stale ? ' ' + chip('From ' + t.businessDay, 'danger') : ''}</p>` + steps(t) +
      `<div class="th-figures">${figure('Starting cash', t.floatMinor === null ? '<span class="muted">count blind</span>' : money(t.floatMinor))}` +
      (close ? figure('Cash taken', `${money(close.cashCollectionsMinor)} <small>(${close.cashCollections})</small>`) + (close.cashBeforeTillMinor ? figure('Cash before the till opened', `${money(close.cashBeforeTillMinor)} <small>(${close.cashBeforeTill ?? 0})</small>`) : '') + figure('Counted', `${money(close.countedMinor)} <small>of ${money(close.expectedMinor)}</small>`) +
        figure('Difference', `<span data-variance="${close.varianceMinor}">${money(close.varianceMinor)}</span>` + (t.lateCashMinor ? ' ' + chip('Late cash ' + money(t.lateCashMinor), 'warn') : ''))
        : t.close ? figure('Counted', '<span class="muted">count blind</span>')
        : t.soFar ? figure('Cash so far', money(t.soFar.cashMinor)) + figure('Cash sales', String(t.soFar.sales)) : '') + '</div>' +
      (t.status === 'open' && !t.soFar && view.canIssue ? '<p class="th-note">Cash so far stays hidden: the ticket rules ask for a blind count, so you count the cash yourself when it is handed over.</p>' : '') +
      (t.receipt ? `<p class="th-note">Received by ${escapeHtml(personName(t.receipt.by))}${t.receipt.matchesCashier ? '' : ', count differs'}</p>` : '') +
      (t.decision ? `<p class="th-note">Accepted by ${escapeHtml(personName(t.decision.by))}: ${escapeHtml(t.decision.reason)}</p>` : '') +
      (actions ? `<div class="th-actions">${actions}</div>` : '') + '</article>';
  });
  const count = (f: (t: View['tills'][number]) => boolean) => view.tills.filter(f).length;
  const summary = view.tills.length ? `<p class="th-summary">${chip(count(t => !!t.canReceive) + ' to count and receive', 'warn')} ${chip(count(t => t.status === 'open') + ' selling')} ` +
    `${chip(count(t => t.status === 'closed' || t.status === 'variance_accepted') + ' done', 'ok')} ${chip(count(problem) + ' differences', count(problem) ? 'danger' : 'neutral')}</p>` : '';
  const tills = `<section class="th-board"${view.canIssue ? ' data-th-admin' : ''} data-tills aria-label="${escapeHtml('Cash tills of ' + view.day)}">${summary}` +
    (cards.length ? `<div class="th-cards">${cards.join('')}</div>` : '<p class="th-empty">No tills for this day.</p>') +
    '<p class="th-note">Earlier days left open, and cash taken after a close, show here in red at the top until they are settled.</p></section>';
  const available = pairs?.filter(p => !view.tills.some(t => t.open && (t.counter === p.station || t.cashier.personId === p.person)));
  const selected = view.requests?.find(r => r.id === requestId);
  const matches = (p:{station:string;person:string}) => p.station === selected?.counter && p.person === selected?.person;
  const issue = !view.canIssue ? '' : view.day !== view.today ? '<a href="/temple/counter/tills">Go to today to give a cashier starting cash</a>'
    : !available?.length ? '<p>' + (pairs?.length ? 'All assigned cashiers or counters have an open till. Check the till cards above before starting another shift.'
      : 'No cashier and counter available. Ask the temple administrator to check the cashier’s active counter assignment, then refresh this page.') + '</p>'
    : requestId && !available.some(matches) ? '<p id="opening-cash">This request is no longer available. <a href="/temple/counter/tills">Check current tills</a></p>'
    : '<h3 id="opening-cash">Give a cashier starting cash</h3><p>Count the money you give the cashier for change. This is the opening float. The cashier must count and accept it before taking cash.</p>' + form('till-issue', '/v1/ticketing/tills/issue', hidden('requestKey', 'till-' + randomBytes(12).toString('base64url')) +
    '<label>Counter and cashier <select required data-till-pair><option value="">Choose an assigned cashier</option>' +
    available.map((p,i) => `<option value="${i}"${matches(p) ? ' selected' : ''} data-counter="${escapeHtml(p.station)}" data-cashier="${escapeHtml(p.person)}">${escapeHtml(counterName(p.station))} · ${escapeHtml(p.name || p.person)}</option>`).join('') +
    '</select></label>' +
    '<label>Starting cash (₹) <input name="float" required inputmode="decimal" pattern="\\d{1,7}(\\.\\d{1,2})?"></label>', 'Issue float');
  const exceptions = view.exceptions ? `<p data-till-exceptions${view.exceptions.inReview || view.exceptions.stale || view.exceptions.lateCash || view.exceptions.unattributedCash ? '' : ' data-clear'}>${view.exceptions.inReview} awaiting a finance approver · ${view.exceptions.stale} left open from earlier days · ` +
    `${view.exceptions.lateCash} with cash captured after the close · ${view.exceptions.unattributedCash} cash collections without a till</p>` : '';
  return panel({ id: 'page-title', title: 'Cash handover', subtitle: 'Count the cash each worker hands over at the end of their counter.', close: '/temple',
    body: (request || start) + handoverHelp + (!request && station && !(ownHandover && view.canIssue) && view.day === view.today && ownTill?.status !== 'open'
      ? cashSteps({ status: ownTill?.status ?? (view.tills.some(t => t.open && t.cashier.personId === view.personId) ? 'other_counter' : view.tills.some(t => t.open && t.counter === station) ? 'occupied' : 'missing'), counter: counterLabel ?? station, day: ownTill?.businessDay }, contact, true) : '') +
      `<div class="th-tools"><form class="filters" method="get" action="${tillsUrl}"><label>Day <input type="date" name="day" value="${escapeHtml(view.day)}"></label><button type="submit">Show</button></form>` +
      (view.canIssue && view.day === view.today && available?.length ? '<a class="btn th-give" href="#give-cash">+ Give starting cash</a>' : '') + '</div>' +
      exceptions + tills + (issue ? `<section class="th-issue">${issue}</section>` : '') + '<span id="give-cash"></span>' +
      '<details><summary>How the count and handover work</summary><p class="note">A supervisor issues the float. The cashier counts it and the till opens only when the count matches. Cash orders need the cashier\'s open till. ' +
      'At the end of the shift the cashier counts and closes; another supervisor receives the cash and counts it again. A variance over the tolerance, or a count that differs, ' +
      'waits for a finance approver. Policy values are proposals until the temple approves a counter till policy (Policies page).</p></details>' });
}

export function cashierCount(id: string, status: 'issued' | 'open') {
  return status === 'issued' ? form('till-accept', '/v1/ticketing/tills/accept', hidden('till', id) + countField('Float counted'), 'Accept float')
    : form('till-close', '/v1/ticketing/tills/close', hidden('till', id) +
        `<fieldset class="denominations"><legend>Cash counted by denomination</legend>${notes.map(n => `<label>₹${n} × <input name="denominations.${n}" type="number" min="0" max="99999" value="0"></label>`).join('')}</fieldset>`,
        'Close shift');
}
