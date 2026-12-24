// Refund and settlement drawers: the refund section of the counter's hold drawer, the refund queue (approve / reject / retry), and the
// accountant's settlement statement (gross, refunds, net by IST day, counter and shift; cashier and service; checks; exceptions).
import { drawer, escapeHtml } from './drawer.ts';
import type { Order } from './bookings.ts';
import type { makeRefunds, Refund } from './refunds.ts';

export const refundsUrl = '/temple/refunds';
export const settlementUrl = (from?: string, to?: string) => '/temple/finance' + (from ? '?from=' + from + (to ? '&to=' + to : '') : to ? '?to=' + to : '');
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST' : '';
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const form = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const statusText: Record<Refund['status'], string> = { pending: 'Awaiting independent approval', processing: 'Approved · paying out', refunded: 'Refunded',
  failed: 'Approved · payout failed, retry needed', rejected: 'Rejected' };

export function refundSection(order: Order, refunds: Refund[], canRequest: boolean) {
  const rows = refunds.map(r => `<li data-refund="${escapeHtml(r.id)}" data-refund-status="${r.status}">${money(r.amountMinor)} · ${escapeHtml(r.status === 'pending' && r.workflowCheck?.state === 'waiting' ? 'Awaiting workflow verification' : statusText[r.status])}` +
    ` · reason: ${escapeHtml(r.reason)}${r.refundedAt ? ' · paid out ' + escapeHtml(ist(r.refundedAt)) : ''}${r.note ? ' · note: ' + escapeHtml(r.note) : ''}</li>`).join('');
  const open = refunds.some(r => r.status === 'pending' || r.status === 'processing' || r.status === 'failed' || r.status === 'refunded');
  const eligible = order.status === 'paid' || order.status === 'captured_unfulfilled';
  const request = canRequest && eligible && !open ? form('/v1/refunds/request', 'refund-request', hidden('order', order.id) +
    `<p>${order.status === 'captured_unfulfilled' ? 'The payment was captured but no booking was made.' : 'Refunds the whole order and cancels every ticket of it.'} Amount: <strong>${money(order.amountMinor)}</strong>.</p>` +
    '<label>Reason <input type="text" name="reason" minlength="5" maxlength="300" required></label>', 'Request refund') : '';
  if (!rows && !request) return '';
  return `<section class="refunds" id="request-refund" data-refunds><h3>Refund</h3>${rows ? `<ul>${rows}</ul>` : ''}${request}</section>`;
}

type Queue = Awaited<ReturnType<ReturnType<typeof makeRefunds>['queue']>>;
export function refundsDrawer(queue: Queue, sales?: {id:string; at:string; amount:number; service:string}[]) {
  const picker = sales ? '<section aria-label="Find a payment"><h3>Choose the original payment</h3>' +
    '<form class="filters" method="get" action="/temple/counter"><label>Sale reference <input required name="hold" maxlength="64" autocomplete="off" placeholder="Full sale reference"></label><button type="submit">Find sale</button></form>' +
    (sales.length ? '<details open><summary>My paid sales today</summary><ul>' +
      sales.map(s => '<li><a href="/temple/counter/holds/'+encodeURIComponent(s.id)+'#request-refund">'+
        escapeHtml(ist(s.at)+' · '+s.service+' · '+money(s.amount)+' · '+s.id.slice(0,8))+'</a></li>').join('') +
      '</ul></details>' : '') + '</section>' : '';
  const item = (r: Queue['refunds'][number]) => {
    const own = r.requestedBy === queue.personId;
    // Two levels at an EO-final temple: the finance check first, then the Executive Officer's final decision.
    const check = r.status === 'pending' ? r.workflowCheck : undefined;
    const level = !check ? '' : check.state === 'waiting'
      ? '<p class="note" data-refund-level="1">Step 1 of 2: waiting for the finance check by someone other than the requester (Services → Verification queue). The Executive Officer gives the final approval after that. No money is sent before it.</p>'
      : '<p class="note" data-refund-level="2">Step 2 of 2: finance check done. Waiting for the Executive Officer’s final approval.</p>';
    const actions = !queue.canApprove || own || r.waitingFor ? '' : r.status === 'pending'
      ?
        form('/v1/refunds/decide', 'refund-approve', hidden('refund', r.id) + hidden('decision', 'approve') + '<label>Note (optional) <input type="text" name="note" maxlength="300"></label>', 'Approve refund (cancels the tickets)') +
        form('/v1/refunds/decide', 'refund-reject', hidden('refund', r.id) + hidden('decision', 'reject') + '<label>Reason for rejection <input type="text" name="note" minlength="5" maxlength="300" required></label>', 'Reject')
      : r.status === 'failed' || r.status === 'processing' ? form('/v1/refunds/retry', 'refund-retry', hidden('refund', r.id), 'Retry payout (safe: paid out at most once)') : '';
    const last = r.attempts.filter(a => a.outcome !== 'sent').at(-1);
    return `<li data-refund-item="${escapeHtml(r.id)}" data-refund-status="${r.status}"><dl><dt>Amount</dt><dd>${money(r.amountMinor)} (${r.kind === 'booking' ? 'booking ' + escapeHtml(r.receiptNumber ?? '') : 'captured payment without booking'})</dd>` +
      `<dt>Status</dt><dd>${escapeHtml(r.status === 'pending' && r.waitingFor ? r.waitingFor : statusText[r.status])}${last?.error ? ' (' + escapeHtml(last.error) + ')' : ''}</dd><dt>Requested by</dt><dd>${own ? 'You' : r.requestedBy.startsWith('closure:') ? 'Temple closure ' + escapeHtml(r.requestedBy.slice(8).replace(/^.*\/CLO\//, 'CLO/')) : escapeHtml(r.requestedBy)}</dd><dt>Reason</dt><dd>${escapeHtml(r.reason)}</dd>` +
      `<dt>Requested</dt><dd>${escapeHtml(ist(r.requestedAt))} at ${escapeHtml(r.counter)}</dd></dl>${level}${actions && r.status === 'pending' ? '<p class="consequence">Approving cancels every ticket of this order and pays out the amount once; a refunded ticket is refused at the gate.</p>' : ''}${actions}</li>`;
  };
  const open = queue.refunds.filter(r => r.status === 'pending' || r.status === 'processing' || r.status === 'failed');
  const closed = queue.refunds.filter(r => r.status === 'refunded' || r.status === 'rejected').slice(-15).reverse();
  return drawer({ id: 'refunds-title', title: 'Refunds', subtitle: queue.canApprove ? 'Approve, reject or retry refunds for this temple' : 'Refunds for this temple', close: '/temple',
    body: picker + (open.length ? `<h3>Open</h3><ul class="refund-list">${open.map(item).join('')}</ul>` : '<p data-refunds-empty>No open refunds.</p>') +
      (closed.length ? `<h3>Recent</h3><ul class="refund-list">${closed.map(item).join('')}</ul>` : '') });
}

type Report = Awaited<ReturnType<ReturnType<typeof makeRefunds>['reconcile']>>;
const table = (title: string, rows: Report['byCashier'], keyLabel: string[], split = (k: string) => [k]) =>
  `<h3>${title}</h3><div class="table-wrap"><table class="settlement" data-settlement="${escapeHtml(title)}"><caption class="sr-only">${escapeHtml(title)}</caption><thead><tr>${keyLabel.map(l => `<th scope="col">${l}</th>`).join('')}<th scope="col">Gross</th><th scope="col">Refunds</th><th scope="col">Net</th></tr></thead><tbody>` +
  rows.map(r => `<tr>${split(r.key).map(k => `<td>${escapeHtml(k)}</td>`).join('')}<td>${money(r.gross)}</td><td>${money(r.refunds)}</td><td data-net>${money(r.net)}</td></tr>`).join('') + '</tbody></table></div>';
export function settlementDrawer(report: Report, canRequest = false) {
  const ok = report.checks.collectionsMatchPayments && report.checks.refundsMatchPayouts;
  const ex = report.exceptions;
  const list = (title: string, items: string[], name: string) => `<h4>${title} (${items.length})</h4>${items.length ? `<ul data-exceptions="${name}">${items.map(i => `<li>${i}</li>`).join('')}</ul>` : '<p>None.</p>'}`;
  const range = `<form class="filters filters-inline" method="get" action="/temple/finance" data-settlement-range><label>From (IST) <input type="date" name="from" value="${escapeHtml(report.from)}"></label>` +
    `<label>To (IST) <input type="date" name="to" value="${escapeHtml(report.to)}"></label><button type="submit" class="btn-secondary">Show statement</button></form>`;
  return drawer({ id: 'settlement-title', title: 'Settlement', subtitle: `${report.from}${report.to !== report.from ? ' to ' + report.to : ''} (IST business days)`, close: '/temple', body:
    '<p class="hint" data-plain-terms><b>In plain words:</b> Settlement is the check that the money the temple recorded matches the money the payment provider actually took. The <b>ledger</b> is the temple\'s own record of every rupee in and out. <b>Reconciling</b> means lining the two up, line by line, and explaining any difference.</p>' + range + (canRequest && (ex.unfulfilledNotRefunded.length || ex.refundsOpen.length)
      ? '<p><a href="#payment-exceptions">Check unresolved payments</a> · <a href="/temple/refunds">Track refund requests</a></p>' : '') +
    `<dl class="settlement-totals" data-settlement-totals data-gross="${report.totals.gross}" data-refunds="${report.totals.refunds}" data-net="${report.totals.net}">` +
    `<dt>Gross collections</dt><dd>${money(report.totals.gross)}</dd><dt>Refunds paid out</dt><dd>${money(report.totals.refunds)}</dd><dt>Net</dt><dd><strong>${money(report.totals.net)}</strong></dd></dl>` +
    `<p data-settlement-checks="${ok ? 'balanced' : 'mismatch'}">${ok ? 'Balanced: ledger collections equal captured payments and ledger refunds equal completed payouts.'
      : `Mismatch: ledger collections ${money(report.totals.gross)} vs captured ${money(report.checks.capturedTotal)}; ledger refunds ${money(report.totals.refunds)} vs payouts ${money(report.checks.refundedTotal)}.`}</p>` +
    table('By day, counter and shift', report.byDayCounterShift, ['Day', 'Counter', 'Shift'], k => k.split('|')) +
    table('By cashier', report.byCashier, ['Cashier']) + table('By service', report.byService, ['Service']) +
    '<h3 id="payment-exceptions">Exceptions</h3>' +
    list('Captured payments without a booking, not yet refunded', ex.unfulfilledNotRefunded.map(o => money(o.amountMinor)+' · Payment '+escapeHtml(o.orderId)+' · '+escapeHtml(o.reason ?? '') +
      (o.hasRequest || o.status === 'refunding' ? ' · Refund in progress' : !canRequest ? ' · Ask Accounts to review' :
        '<details><summary>Request refund</summary>' + form('/v1/refunds/request','refund-request',hidden('order',o.orderId) +
        '<p>Check the payment reference. A different person must approve the full refund.</p><label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Submit refund request') + '</details>')), 'unfulfilled') +
    list('Open refunds', ex.refundsOpen.map(r => `${money(r.amountMinor)} · ${escapeHtml(r.status)} · ${escapeHtml(r.kind)}`), 'open') +
    list('Refunds paid out', ex.refundsCompleted.map(r => `${money(r.amountMinor)} · ${escapeHtml(r.receiptNumber ?? 'no booking')} · ${escapeHtml(r.reason)}`), 'completed') +
    list('Refunds rejected', ex.refundsRejected.map(r => `${money(r.amountMinor)} · ${escapeHtml(r.note ?? '')}`), 'rejected') });
}
