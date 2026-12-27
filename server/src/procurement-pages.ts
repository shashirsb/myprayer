import { guide } from './workflow.ts';
// Pre-GCP batch 4 screens. Temple procurement board (/temple/procurement): budgets, multi-line indents, quotations, priced purchase orders,
// three-way matched invoices, simulated payment, contractor onboarding, consumables receipt and the procurement journal (M07-01, M07-03, M12-02,
// M16-02). Tender market (/temple/tender-market): two envelopes, vendor-side bids, financial opening, reverse auctions, rate contracts,
// concessions (M16-01) and the e-procurement controls of one tender: clarifications, challenges, securities, retender, defects (M16-03).
// The services authorize every read and action; these pages only decide what to show. Every rule shown is provisional (PX-1 … PX-13).
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { procurementRules } from './procurement-policy.ts';
import type { People } from './eticket-path.ts';
import { indentStops, procurementMoving, procurementWork, trailOfIndent } from './procurement-path.ts';
import { aboveLimitNote } from './above-limit.ts';
import { personName, workPath } from './work-path.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import { card } from './tenders-board.ts';
import type { PanelOptions } from './drawer.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type H = Pick<HospitalityServices, 'procurement' | 'tenderMarket' | 'tenderControls' | 'tenders' | 'maintenanceBills'>;
type Maint = Awaited<ReturnType<H['maintenanceBills']['view']>>;
type Board = Awaited<ReturnType<H['procurement']['overview']>>;
type Market = Awaited<ReturnType<H['tenderMarket']['view']>>;
type Controls = Awaited<ReturnType<H['tenderControls']['view']>>;

export const procurementBoardUrl = '/temple/procurement';
export const tenderMarketBoardUrl = '/temple/tender-market';
const money = (minor: number | null | undefined) => minor === null || minor === undefined ? '—' : rupees(minor);
// Whole rupees without paise when there are none (Assets bills, mockup W5).
const whole = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const reason = `<label>Reason (you can change it) <input name="reason" value="Checked the details against the budget and the request." required minlength="5" maxlength="300" autocomplete="off"></label>`;
const decision = select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]);
const link = (href: string, text: string, attr = '') => `<a class="button btn-secondary" data-opens-drawer href="${e(href)}" ${attr}>${e(text)}</a> `;
const statusChip = (s: string) => chip(s.replace(/_/g, ' '), ['approved', 'matched', 'paid', 'active', 'awarded', 'closed', 'released', 'verified', 'answered'].includes(s) ? 'ok'
  : ['rejected', 'cancelled', 'forfeited', 'payout_failed', 'exception', 'upheld'].includes(s) ? 'danger' : 'warn');
async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400 || error.status === 403)) return null; throw error; }
}
function rulesNote(sources: Board['sources']) {
  return `<details class="note" data-procurement-rules><summary>Procurement rules PX-1 to PX-13: provisional. Production use is blocked until the department decides each rule.</summary><ul>${
    procurementRules.map(r => `<li data-rule-state="${e(r.id)}:${e(sources[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${sources[r.id]?.state === 'approved' ? chip('Approved', 'ok') : chip(sources[r.id]?.state === 'approved-synthetic-fixture' ? 'Approved synthetic fixture (local only)' : 'Demo default (not approved)', 'warn')}</li>`).join('')}</ul></details>`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Procurement board
function boardPage(v: Board, name: string, people: People = {}) {
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-procurement-module="${e(v.moduleState)}">Procurement is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: nothing can be ordered or paid until the Ministry activates it.</p>`;
  const budgets = v.budgets.map(b => [`<span data-budget="${e(b.head)}">${e(b.head)} · ${e(b.name)}</span><br><small>${e(b.number)} · FY ${e(b.fiscalYear)}</small>`, money(b.allottedMinor), money(b.committedMinor), money(b.spentMinor), statusChip(b.status)]);
  const indents = v.indents.map(i => [`<span data-indent="${e(i.number)}:${i.status}">${e(i.number)}</span><br><small>${e(i.purpose)}</small>`, e(i.budgetHead), String(i.lines.length), money(i.estimateMinor), statusChip(i.status)]);
  const orders = v.orders.map(o => [`<a data-opens-drawer href="${e(procurementBoardUrl + '/orders/' + o.id)}" data-order="${e(o.number)}:${o.status}">${e(o.number)}</a><br><small>${e(o.vendorName)} · ${e(o.source.kind.replace('_', ' '))}</small>`,
    money(o.grossMinor), money(o.invoicedMinor), money(o.paidMinor), statusChip(o.status)]);
  const invoices = v.invoices.map(i => [`<span data-invoice="${e(i.number)}:${i.status}">${e(i.number)}</span><br><small>${e(i.vendorName)} · ${e(i.vendorInvoiceRef)} · order ${e(i.orderNumber)}</small>`, money(i.grossMinor), money(i.tdsMinor), money(i.payableMinor),
    statusChip(i.status) + (i.exceptions.length ? `<br><small data-invoice-exceptions>${e(i.exceptions.join(', '))}</small>` : '')]);
  const journal = v.journal.slice(0, 50).map(j => [e(ist(j.postedAt)), e(j.kind), j.lines.map(l => `${e(l.account)} ${l.debitMinor ? 'Dr ' + money(l.debitMinor) : 'Cr ' + money(l.creditMinor)}`).join('<br>')]);
  const onboarding = v.onboarding.map(o => [`<span data-onboarding="${e(o.vendorRef)}:${o.status}">${e(o.vendorName)}</span><br><small>${e(o.number)} · bank ••${e(o.bank.accountLast4)}</small>`, e(o.labourLicenceUntil), e(o.insuranceUntil), statusChip(o.status)]);
  const actions = link(procurementBoardUrl + '/budgets', 'Budgets', 'data-open-budgets') + link(procurementBoardUrl + '/indents', 'Purchase requests and quotes', 'data-open-indents') +
    link(procurementBoardUrl + '/invoices', 'Supplier bills and payment', 'data-open-invoices') + link(procurementBoardUrl + '/onboarding', 'Contractor papers', 'data-open-onboarding') +
    `<a class="button btn-secondary" href="${procurementBoardUrl}/maintenance" data-open-maintenance>Maintenance bills</a> `;
  const work = v.moduleState === 'active' ? procurementWork(v, people) : [];
  const mine = `<div class="work-now" data-your-work="${work.length}"><h2>Your work</h2>${work.length ? `<div class="work-cards">${work.join('')}</div>` : '<p class="work-empty">Nothing is waiting for you right now.</p>'}</div>`;
  const moving = `<div class="work-moving" data-moving-now><h2>Moving now</h2>${procurementMoving(v, people)}</div>`;
  const old = (v.moduleState === 'active' && v.can.raise ? v.budgets.some(b => b.status === 'approved') ?
      guide('Request a purchase', 'Open Indents and quotations to request items against an approved budget.', [], 0, [procurementBoardUrl + '/indents', 'Start a request']) :
      guide('An approved budget is needed', v.can.budget ? 'Open Budgets to record a budget head for approval.' : 'Ask the budget officer to confirm the approved budget head.') : '') +
      `<p class="note">Indents are raised against an approved budget head; quotations or an awarded tender or rate contract price the order; an approver within their authority approves it; receipts, the supplier invoice and the order are matched line by line before finance approves and the accountant releases a simulated payment. Synthetic data only.</p>` +
      rulesNote(v.sources) +
      `<p data-procurement-exceptions="${v.exceptions.invoiceExceptions}:${v.exceptions.payoutFailed}:${v.exceptions.ordersAwaiting}">Invoice exceptions ${v.exceptions.invoiceExceptions} · failed payouts ${v.exceptions.payoutFailed} · orders awaiting approval ${v.exceptions.ordersAwaiting}</p>` +
      section('Budget heads', table({ caption: 'Budgets', head: ['Head', 'Allotted', 'Committed', 'Spent', 'Status'], numeric: [1, 2, 3], attrs: 'data-budget-list', rows: budgets, empty: 'No budget heads yet.' })) +
      section('Indents', table({ caption: 'Indents', head: ['Indent', 'Budget', 'Lines', 'Estimate', 'Status'], numeric: [2, 3], attrs: 'data-indent-list', rows: indents, empty: 'No indents yet.' })) +
      section('Purchase orders', table({ caption: 'Orders', head: ['Order', 'Gross', 'Invoiced', 'Paid', 'Status'], numeric: [1, 2, 3], attrs: 'data-order-list', rows: orders, empty: 'No orders yet.' })) +
      section('Supplier invoices', table({ caption: 'Invoices', head: ['Invoice', 'Gross', 'TDS', 'Payable', 'Status'], numeric: [1, 2, 3], attrs: 'data-invoice-list', rows: invoices, empty: 'No invoices yet.' })) +
      section('Contractor onboarding', table({ caption: 'Onboarding', head: ['Contractor', 'Labour permit until', 'Insurance until', 'Status'], attrs: 'data-onboarding-list', rows: onboarding, empty: 'No onboarding records.' })) +
      section(`Procurement journal (${v.journalBalanced ? 'balanced' : 'NOT balanced'}, demo account codes)`, table({ caption: 'Journal', head: ['Posted', 'Kind', 'Lines'], attrs: `data-procurement-journal="${v.journalBalanced}"`, rows: journal, empty: 'No postings yet.' }));
  return drawer({ id: 'page-title', title: 'Procurement', subtitle: `${name} · ask, approve, order, receive and pay the supplier, against a budget`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: module + mine + moving + `<details class="path-more work-more" data-procurement-more><summary>More details: rules, counts and every record</summary><div class="path-more-body">${old}</div></details>` });
}
const back = procurementBoardUrl;
// The people who act on this drawer's step, by name with Call and Copy (read-only roster lookup).
function goesTo(v: Board, people: People, role: string, heading: string) {
  const found = (people[role] ?? []).filter(p => p.login !== v.personId).slice(0, 2);
  return `<div class="path-who drawer-who"><b>${e(heading)}</b><div class="person-grid">${found.length ? found.map(p => personCard(p, role)).join('') : roleEmptyCard(role)}</div></div>`;
}
// What a lower role sees for records above their limit: the item and the plain sentence, no control.
const overLimit = (items: string[]) => items.length ? section('Above your limit', items.map(x => `<p>${x}</p>`).join('') + aboveLimitNote) : '';
function budgetsDrawer(v: Board, people: People = {}) {
  const record = v.can.budget ? section('Record a budget head (for example KITCHEN · Kitchen provisions)', form('/v1/procurement/budgets', 'budget-record', hidden('requestKey', key('bud')) + input('head', 'Head code', 'required maxlength="16" placeholder="KIT-PROV"') +
    input('name', 'Name', 'required minlength="3" maxlength="80"') + input('fiscalYear', 'Financial year', 'required placeholder="2026-27"') + input('amount', 'Allotment (₹)', 'required inputmode="decimal"'), 'Send for approval')) : '';
  const pendingAll = v.budgets.filter(b => b.status === 'pending'), pending = pendingAll.filter(b => !v.above.includes(b.id));
  const tooBig = v.can.approve ? pendingAll.filter(b => v.above.includes(b.id)) : [];
  const decide = (tooBig.length ? section('Above your limit', tooBig.map(b => `<p>${e(b.head)} · ${money(b.allottedMinor)}</p>`).join('') + aboveLimitNote) : '') + (v.can.approve && pending.length ? section('Approve a budget head', form('/v1/procurement/budgets/decide', 'budget-decide', select('budget', 'Budget', pending.map(b => [b.id, `${b.head} · ${money(b.allottedMinor)}`])) + decision + reason, 'Record decision')) : '');
  return drawer({ id: 'proc-budgets-title', title: 'Budgets', subtitle: 'Money set aside for the year. No order can go over it (rule PX-2).', close: back, body: '<p class="drawer-lead">The accountant records each budget head; a different person approves it.</p>' + goesTo(v, people, 'appointed-administrator', 'Approved by') + ((record + decide) || '<p>Nothing to do for you here.</p>') });
}
const quotePaper = (v: Board, q: Board['quotes'][number]) => {
  const files = v.quotationFiles.filter(f => f.quoteId === q.id);
  const list = files.length ? `<ul class="hx-files-list" data-quotation-files>${files.map(f => `<li><a href="/temple/quotation-file/${e(f.id)}" data-quotation-file target="_blank" rel="noopener">${e(f.name)}</a></li>`).join('')}</ul>` : '<span class="note" data-quotation-no-file>No paper attached</span>';
  const add = v.can.buyer ? `<form class="hx-add-file" data-hx-add data-form="quotation-attach" data-hx-done="Added to the quotation." action="/v1/procurement/quotation-file"><fieldset class="receipt-image hx-files" data-hx-files data-endpoint="/v1/procurement/quotation-file" data-quotation="${e(q.id)}"><legend>Attach the supplier's paper</legend>` +
    `<div class="image-actions"><label class="btn btn-secondary file-pick">Choose photo or PDF<input type="file" accept="image/jpeg,image/png,application/pdf" multiple data-hx-file></label></div>` +
    `<ul class="hx-chosen" data-hx-chosen aria-live="polite"><li class="note" data-hx-none>Nothing added yet.</li></ul><p class="note">JPEG, PNG or PDF, up to 5 MB each. Only people who work on purchasing can open it.</p><p role="alert" data-hx-error></p></fieldset><button type="submit">Upload</button></form>` : '';
  return list + add;
};
function indentsDrawer(v: Board, people: People = {}) {
  const items = [...v.ingredients.map(i => ['ingredient:' + i.id, i.name + ' (ingredient)']), ...v.consumables.map(i => ['consumable:' + i.id, i.name + ' (consumable)']),
    ...Object.entries(v.goodsKinds).map(([k, label]) => ['goods:' + k, 'Other goods: ' + label])];
  const budgets = v.budgets.filter(b => b.status === 'approved');
  const raise = v.can.raise && budgets.length ? section('Ask to buy (purchase request)', form('/v1/procurement/indents', 'indent-raise', hidden('requestKey', key('ind')) + select('budget', 'Budget head', budgets.map(b => [b.id, `${b.head} · ${b.name}`])) +
    input('purpose', 'What it is for (for example: rice for the month, or bulbs for the main hall)', 'required minlength="5" maxlength="200"') + input('requiredBy', 'Needed by', 'required type="date"') +
    textarea('lines', `Lines, one per line: item; quantity; estimated rate (₹). For other goods add: ; name; unit. Items: ${items.map(i => i.join(' ')).join(', ') || 'none'}`, `data-rows="indent" required rows="4" data-options="${e(JSON.stringify(items))}" data-units="${e(JSON.stringify(v.goodsUnits))}"`), 'Send for approval')) : '';
  const pendingAll = v.indents.filter(i => i.status === 'pending'), approved = v.indents.filter(i => i.status === 'approved');
  const pending = pendingAll.filter(i => !v.above.includes(i.id));
  const decide = (v.can.approve ? overLimit(pendingAll.filter(i => v.above.includes(i.id)).map(i => `${e(i.number)} · ${money(i.estimateMinor)}`)) : '') + (v.can.approve && pending.length ? section('Approve a purchase request', form('/v1/procurement/indents/decide', 'indent-decide', select('indent', 'Indent', pending.map(i => [i.id, `${i.number} · ${money(i.estimateMinor)}`])) + decision + reason, 'Record decision')) : '');
  const indentPicker = () => '<label>Approved request (indent) <select name="indent" required><option value="">Choose a request</option>' +
    approved.map(i => {
      const lines = i.lines.map(l => [l.n, l.name + ' · ' + l.quantity + ' ' + l.unit]);
      return `<option value="${e(i.id)}" data-lines="${e(JSON.stringify(lines))}">${e(i.number)} · ${e(i.purpose)}</option>`;
    }).join('') + '</select></label>';
  const quote = v.can.buyer && approved.length ? section('Record a quotation', form('/v1/procurement/quotes', 'quote-record', hidden('requestKey', key('qt')) + indentPicker() +
    select('vendor', 'Vendor', [['', 'Choose a vendor'], ...v.vendors.map((x): [string,string] => [x.id, x.name + ' (' + x.number + ')'])]) +
    input('quoteRef', 'Vendor quotation reference', 'required maxlength="40"') + input('validUntil', 'Valid until', 'required type="date"') +
    select('conflict', 'Do you have any personal or family interest in this supplier?', [['none', 'No interest to declare'], ['', 'Yes, I will write it below']]) + input('conflictNote', 'If yes, describe the interest (at least 10 characters)', 'maxlength="300"') +
    '<fieldset data-pricing-lines hidden><legend>Quoted rate per unit (₹)</legend></fieldset>', 'Record quotation')) : '';
  const priceOption = (id: string, label: string, items: { code: string; description: string; unit: string }[]) => {
    const choices = items.map(i => [i.code, i.description + ' · ' + i.unit + ' (' + i.code + ')']);
    return `<option value="${e(id)}" data-items="${e(JSON.stringify(choices))}">${e(label)}</option>`;
  };
  const currentQuotes = v.quotes.filter(q => q.validUntil >= v.today);
  const lowest = new Map<string, number>();
  for (const q of currentQuotes) lowest.set(q.indentId, Math.min(lowest.get(q.indentId) ?? Infinity, q.netMinor));
  const order = v.can.buyer && approved.length ? section('Prepare a purchase order', form('/v1/procurement/orders', 'order-prepare', hidden('requestKey', key('po')) + indentPicker() +
    select('source', 'Use prices from', [['quotes', 'Quotation'], ['tender', 'Awarded tender'], ['rate_contract', 'Active rate contract']]) +
    '<label>Quotation <select name="quote" required><option value="">Choose a quotation</option>' +
    currentQuotes.map(q =>
      `<option value="${e(q.id)}" data-indent="${e(q.indentId)}" data-higher="${q.netMinor > lowest.get(q.indentId)!}">${e(q.number)} · ${e(q.vendorName)} · ${money(q.netMinor)}</option>`).join('') +
    '</select></label><label>Tender <select name="tender" required><option value="">Choose a tender</option>' +
    v.awarded.map(t => priceOption(t.id, t.number + ' · ' + t.title, t.items)).join('') +
    '</select></label><label>Rate contract <select name="rateContract" required><option value="">Choose a contract</option>' +
    v.rateContracts.filter(r => r.status === 'active' && r.validFrom <= v.today && v.today <= r.validTo)
      .map(r => priceOption(r.id, r.number + ' · ' + r.vendorName, r.items)).join('') +
    '</select></label><p role="status" data-price-help></p>' +
    '<fieldset data-pricing-lines hidden><legend>Match each requested item to the selected price list</legend></fieldset>' +
    input('justification', 'Why choose this higher quotation? ' + (v.settings.lowestUnlessJustified ? '(at least 10 characters)' : '(optional)'), (v.settings.lowestUnlessJustified ? 'required ' : '') + 'minlength="10" maxlength="300"'), 'Prepare order')) : '';
  const awaitingAll = v.orders.filter(o => o.status === 'pending'), awaiting = awaitingAll.filter(o => !v.above.includes(o.id));
  const decideOrder = (v.can.approve ? overLimit(awaitingAll.filter(o => v.above.includes(o.id)).map(o => `${e(o.number)} · ${e(o.vendorName)} · ${money(o.grossMinor)}`)) : '') + (v.can.approve && awaiting.length ? section('Approve a purchase order', form('/v1/procurement/orders/decide', 'order-decide', select('order', 'Order', awaiting.map(o => [o.id, `${o.number} · ${o.vendorName} · ${money(o.grossMinor)}`])) + decision + reason, 'Record decision')) : '');
  // Phase 7: amend an approved order (reduce one line not yet received); a different approver decides.
  const amendable = v.orders.filter(o => o.status === 'approved' && !(o.amendments ?? []).some(a => a.status === 'pending'));
  const amendOrder = v.can.buyer && amendable.length ? section('Change an approved order', form('/v1/procurement/orders/amend', 'order-amend', select('order', 'Order', amendable.map(o => [o.id, `${o.number} · ${o.vendorName} · ${money(o.grossMinor)}`])) +
    input('line', 'Line number', 'required type="number" min="1"') + input('quantity', 'New quantity (more or less than now; not below what has arrived)', 'required type="number" min="0"') + input('rate', 'New rate per unit in rupees (optional; only before anything has arrived)', 'inputmode="decimal"') + input('reason', 'Why (at least 5 characters)', 'required minlength="5" maxlength="300"'), 'Send for approval')) : '';
  const amending = v.orders.filter(o => (o.amendments ?? []).some(a => a.status === 'pending'));
  const decideAmend = v.can.approve && amending.length ? section('Approve a change to an order', amending.map(o => { const a = o.amendments!.find(x => x.status === 'pending')!; return `<p data-amendment="${e(o.number)}">${e(o.number)} line ${a.line}: ${a.fromQty} to ${a.toQty}${a.toRateMinor !== undefined ? ` at a new rate` : ''}, ${a.deltaGrossMinor >= 0 ? 'adds' : 'releases'} ${money(Math.abs(a.deltaGrossMinor))} · ${e(a.reason)}</p>` +
    form('/v1/procurement/orders/amend/decide', 'order-amend-decide', hidden('order', o.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Send back']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision'); }).join('')) : '';
  const quotes = table({ caption: 'Quotations', head: ['Quotation', 'Indent', 'Vendor', 'Net', 'Paper'], numeric: [3], attrs: 'data-quote-list', rows: v.quotes.map(q => [e(q.number), e(q.indentNumber), e(q.vendorName), money(q.netMinor), quotePaper(v, q)]), empty: 'No quotations.' });
  return drawer({ id: 'proc-indents-title', title: 'Purchase requests, quotes and orders', subtitle: 'Ask to buy, approve, get quotations, then prepare and approve the order', close: back,
    body: `<p class="drawer-lead">Above ${money(v.settings.singleQuoteBelowMinor)} you need at least ${v.settings.minQuotes} quotations (rule PX-3). Each step is done by a different person.</p>` + goesTo(v, people, 'appointed-administrator', 'Approves requests and orders') + goesTo(v, people, 'procurement-officer', 'Gets quotations and prepares orders') + raise + decide + quote + quotes + order + decideOrder + amendOrder + decideAmend });
}
function orderDrawer(v: Board, o: Awaited<ReturnType<H['procurement']['order']>>, people: People = {}) {
  const ord = o.order;
  const indent = v.indents.find(i => i.id === ord.indentId);
  const consumable = ord.lines.some(l => l.kind === 'consumable');
  const receive = v.can.receive && ord.status === 'approved' && consumable ? section('Receive consumables (sanitation store)', form('/v1/procurement/consumables/receive', 'consumables-receive', hidden('order', ord.id) + hidden('requestKey', key('rcv')) +
    input('line', 'Order line n', 'required inputmode="numeric"') + input('receivedQty', 'Received', 'required inputmode="numeric"') + input('acceptedQty', 'Accepted', 'required inputmode="numeric"') +
    input('supplierRef', 'Delivery challan', 'required maxlength="40"') + input('supplierLot', 'Lot', 'maxlength="40"'), 'Record receipt')) : '';
  const lines = table({ caption: 'Lines', head: ['n', 'Item', 'Qty', 'Rate', 'Received', 'Invoiced'], numeric: [0, 2, 3, 4, 5], attrs: 'data-order-lines',
    rows: ord.lines.map(l => [String(l.n), e(l.name), `${l.quantity} ${e(l.unit)}`, money(l.rateMinor), String(l.acceptedQty), String(l.invoicedQty)]), empty: '' });
  const trail = table({ caption: 'Lineage', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-order-events', rows: (o.events ?? []).map(x => [String(x.seq), e(x.action), e(x.outcome)]), empty: 'No events.' });
  const sourceWords: Record<string, string> = { quotes: 'prices from quotations', tender: 'prices from an awarded tender', rate_contract: 'prices from a rate contract' };
  const path = indent ? workPath(indentStops(v, indent, people), people, { kicker: `Buying for: ${indent.purpose}`, viewer: v.personId, attr: `data-indent-path="${e(indent.number)}"` }) : '';
  const facts = lines + receive + section('Audit trail (allowed and refused)', trail);
  return drawer({ id: 'proc-order-title', title: `Order from ${ord.vendorName}`, subtitle: `${sourceWords[ord.source.kind] ?? ord.source.kind} · ${ord.status.replace('_', ' ')} · ${ord.number}`, close: back,
    body: path ? path + `<details class="path-more work-more" data-order-more${receive ? ' open' : ''}><summary>Order lines and history</summary><div class="path-more-body">${facts}</div></details>` : facts });
}
// What a mismatch on a supplier bill means, in plain words.
const exceptionWords: Record<string, string> = { line_not_on_order: 'a line that is not on the order', nothing_left_to_invoice: 'goods already billed', quantity_above_accepted: 'more than was received and accepted',
  rate_differs_from_order: 'a rate that differs from the order', tax_differs_from_computed: 'tax that differs from the calculation' };
const exceptionText = (list: string[]) => list.map(x => exceptionWords[x] ?? 'a mismatch').join(', ');
function invoicesDrawer(v: Board, people: People = {}) {
  const open = v.orders.filter(o => o.status === 'approved');
  const record = v.can.invoice && open.length ? section('Record a supplier bill (checked against the order and the delivery)', form('/v1/procurement/invoices', 'invoice-record', hidden('requestKey', key('inv')) + select('order', 'Order', open.map(o => [o.id, `${o.number} · ${o.vendorName}`])) +
    input('vendorInvoiceRef', 'Supplier invoice number', 'required maxlength="40"') + input('invoiceDay', 'Invoice date', 'required type="date"') + textarea('lines', 'Invoice lines (one per line). Enter line number=quantity@unit rate+line tax, for example 1=100@1+5. Amounts in ₹.', 'data-rows="invoice" required rows="3"'), 'Record the bill')) : '';
  const matchedAll = v.invoices.filter(i => i.status === 'matched'), matched = matchedAll.filter(i => !v.above.includes(i.id));
  const decide = (v.can.pay ? overLimit(matchedAll.filter(i => v.above.includes(i.id)).map(i => `${e(i.number)} · ${money(i.payableMinor)}`)) : '') + (v.can.pay && matched.length ? section('Approve a bill that matches', form('/v1/procurement/invoices/decide', 'invoice-decide', select('invoice', 'Invoice', matched.map(i => [i.id, `${i.number} · ${money(i.payableMinor)}`])) + decision + reason, 'Record decision')) : '');
  // A bill that does not match the order or the delivery: the person who decides accepts the exception, with a reason, or rejects the bill so the supplier corrects it.
  const mismatched = v.invoices.filter(i => i.status === 'exception');
  const exceptionRows = v.can.pay ? mismatched.map(i => `<div data-invoice-exception="${e(i.number)}"><p><strong>${e(i.number)}</strong> · ${e(i.vendorName)} · ${money(i.payableMinor)}<br><small>Does not match the order: ${e(exceptionText(i.exceptions))}.</small></p>` +
    (i.recordedBy === v.personId ? '<p class="note">You recorded this bill; a different approver decides.</p>' : v.above.includes(i.id) ? aboveLimitNote
      : form('/v1/procurement/invoices/exceptions/decide', 'invoice-exception-decide-' + i.number, hidden('invoice', i.id) + select('decision', 'Decision', [['approve', 'Accept the difference and approve the bill'], ['reject', 'Reject the bill (the supplier sends a corrected one)']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300" autocomplete="off"'), 'Record decision')) + '</div>').join('') : '';
  const exceptions = exceptionRows ? section('Bills that do not match', exceptionRows) : '';
  const payable = v.invoices.filter(i => i.status === 'approved' || i.status === 'payout_failed');
  const release = v.can.release && payable.length ? section('Pay the supplier (simulated payment)', form('/v1/procurement/invoices/release', 'invoice-release', select('invoice', 'Invoice', payable.map(i => [i.id, `${i.number} · ${money(i.payableMinor)} · ${i.status}`])), 'Release payment')) : '';
  return drawer({ id: 'proc-invoices-title', title: 'Supplier bills and payment', subtitle: 'Record the bill, finance approves it, then the supplier is paid', close: back,
    body: '<p class="drawer-lead">A bill that does not match the order rate, the accepted quantity or the tax cannot be approved (rule PX-4, provisional). Ask the supplier for a corrected bill.</p>' + goesTo(v, people, 'finance-approver', 'Approves bills') + ((record + decide + exceptions + release) || '<p>Nothing to do for you here.</p>') });
}
function onboardingDrawer(v: Board) {
  const record = v.can.buyer ? section('Onboard a contractor (synthetic documents, simulated bank check)', form('/v1/procurement/onboarding', 'onboarding-record', hidden('requestKey', key('onb')) + select('vendor', 'Vendor', v.vendors.map(x => [x.id, `${x.name} (${x.registrationRef})`])) +
    input('pan', 'PAN (synthetic)', 'required maxlength="10"') + input('gstin', 'GSTIN (synthetic)', 'required maxlength="15"') + input('labourLicenceRef', 'Labour permit reference', 'required maxlength="40"') + input('labourLicenceUntil', 'Labour permit valid until', 'required type="date"') +
    input('insuranceRef', 'Insurance policy reference', 'required maxlength="40"') + input('insuranceUntil', 'Insurance valid until', 'required type="date"') + input('bankAccount', 'Bank account (synthetic)', 'required maxlength="18"') + input('ifsc', 'IFSC (synthetic)', 'required maxlength="11"'), 'Record onboarding')) : '';
  const pending = v.onboarding.filter(o => o.status === 'pending');
  const decide = v.can.approve && pending.length ? section('Approve onboarding', form('/v1/procurement/onboarding/decide', 'onboarding-decide', select('onboarding', 'Contractor', pending.map(o => [o.id, `${o.vendorName} · ${o.number}`])) + decision + reason, 'Record decision')) : '';
  return drawer({ id: 'proc-onboarding-title', title: 'Contractor papers', subtitle: 'Needed before a cleaning or maintenance contract (rule PX-13, provisional)', close: back, body: (record + decide) || '<p>Nothing to do for you here.</p>' });
}
// Maintenance contractor bills (M08-03): its own page, so contractors reach it without the procurement board.
// `o`: shown from Assets (back link to Assets today, forms refresh the page they are on).
// From Assets: `orders` names each work order's asset and sign-off day, `checker` is who checks bills (by name), both for mockup W5's wording.
type BillsOptions = { home?: string; homeLabel?: string; stay?: boolean; orders?: Record<string, { asset: string; signedOff?: string }>; checker?: string };
function maintenancePage(v: Maint, name: string, o: BillsOptions = {}) {
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-maintenance-module="${e(v.moduleState)}">Maintenance billing is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: bills cannot be submitted or paid until the Ministry activates it.</p>`;
  const bills = v.bills.map(b => [`<span data-maint-bill="${e(b.number)}:${b.status}${b.held ? ':held' : ''}">${e(b.number)}</span><br><small>${e(b.vendor)} · ${e(b.workOrderNumber)} · ${e(b.vendorInvoiceRef)}</small>`,
    money(b.netMinor), money(b.taxMinor), money(b.tdsMinor), money(b.payableMinor), statusChip(b.status) + (b.held ? ' ' + chip('Held for rework', 'warn') : '')]);
  const reworks = v.reworks.map(r => [`<span data-rework="${e(r.number)}:${r.status}">${e(r.number)}</span><br><small>${e(r.workOrderNumber)}</small>`, e(r.description), statusChip(r.status)]);
  const blocks: string[] = [];
  const billed = new Set(v.bills.filter(b => b.status !== 'rejected').map(b => b.workOrderId));
  const open = v.billable.filter(w => !billed.has(w.id));
  if (v.can.submit && open.length) blocks.push(section(o.stay ? 'Send a bill for a signed-off repair' : 'Bill a signed-off work order', form('/v1/maintenance/bills', 'maint-bill-submit', hidden('requestKey', key('mb')) + select('workOrder', o.stay ? 'Which repair' : 'Work order', open.map(w => [w.id, `${o.orders?.[w.number]?.asset ? o.orders[w.number]!.asset + ' · ' : ''}${w.number} · ${w.assetNumber}`])) +
    input('vendorInvoiceRef', 'Your invoice number', 'required maxlength="40"') + input('labour', 'Labour (₹)', 'required inputmode="decimal"') + input('materials', 'Materials (₹)', 'required inputmode="decimal" value="0"'), o.stay ? 'Send the bill' : 'Submit bill')));
  const submitted = v.bills.filter(b => b.status === 'submitted');
  if (v.can.verify && submitted.length) blocks.push(section('Verify a bill against the repair', form('/v1/maintenance/bills/verify', 'maint-bill-verify', select('bill', 'Bill', submitted.map(b => [b.id, `${b.number} · ${money(b.payableMinor)}`])) +
    select('outcome', 'Outcome', [['accept', 'Verified'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record verification')));
  const verified = v.bills.filter(b => b.status === 'verified' && !v.above.includes(b.id));
  const tooBig = v.bills.filter(b => v.above.includes(b.id));
  if (v.can.approve && tooBig.length) blocks.push(overLimit(tooBig.map(b => `${e(b.number)} · ${money(b.payableMinor)}`)));
  if (v.can.approve && verified.length) blocks.push(section('Approve a bill', form('/v1/maintenance/bills/decide', 'maint-bill-decide', select('bill', 'Bill', verified.map(b => [b.id, `${b.number} · ${money(b.payableMinor)}${b.held ? ' (held)' : ''}`])) + decision + reason, 'Record decision')));
  const payable = v.bills.filter(b => b.status === 'approved' || b.status === 'payout_failed');
  if (v.can.release && payable.length) blocks.push(section('Pay the supplier (simulated payment)', form('/v1/maintenance/bills/release', 'maint-bill-release', select('bill', 'Bill', payable.map(b => [b.id, `${b.number} · ${money(b.payableMinor)} · ${b.status}`])), 'Release payment')));
  if (v.can.verify && v.billable.length) blocks.push(section('Raise a warranty rework', form('/v1/maintenance/reworks', 'maint-rework-raise', hidden('requestKey', key('rw')) + select('workOrder', 'Work order', v.billable.map(w => [w.id, `${w.number} · ${w.vendor}`])) +
    textarea('description', 'What failed again', 'required minlength="10" maxlength="400"'), 'Raise rework')));
  for (const r of v.reworks) {
    if (v.mode === 'contractor' && r.status === 'open') blocks.push(section('Rectify ' + r.number, form('/v1/maintenance/reworks/rectify', 'maint-rework-rectify-' + r.seq, hidden('rework', r.id) + textarea('note', 'What was done', 'required minlength="10" maxlength="300"'), 'Mark rectified')));
    if (v.can.accept && r.status === 'rectified') blocks.push(section('Accept ' + r.number, form('/v1/maintenance/reworks/accept', 'maint-rework-accept-' + r.seq, hidden('rework', r.id) + select('outcome', 'Outcome', [['accept', 'Accept'], ['reopen', 'Reopen']]) +
      input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record')));
  }
  if (o.stay) {
    // From Assets (mockup W5): one card with the bills in plain words, then each action as its own card. Same forms, refreshing this page.
    const words: Record<string, string> = { submitted: o.checker ? 'Being checked by ' + o.checker : 'Being checked against the repair', verified: 'Checked, waiting for approval', approved: 'Approved, waiting for payment', rejected: 'Sent back', paid: 'Paid', payout_failed: 'Payment failed, being retried' };
    const card = (title: string, body: string) => `<div class="pa-card"><h2>${e(title)}</h2>${body}</div>`;
    const orderOf = (b: Maint['bills'][number]) => o.orders?.[b.workOrderNumber];
    const rows = v.bills.map(b => `<tr><td><b>${e(orderOf(b)?.asset ?? b.assetNumber)}</b><br><small>${e(b.workOrderNumber)}${orderOf(b)?.signedOff ? ' · signed off ' + e(orderOf(b)!.signedOff!) : ''}${v.mode === 'contractor' ? '' : ' · ' + e(b.vendor)}</small></td><td><span data-maint-bill="${e(b.number)}:${b.status}${b.held ? ':held' : ''}">${e(b.vendorInvoiceRef)}</span></td><td>${whole(b.payableMinor)}</td><td>${chip(words[b.status] ?? b.status, b.status === 'paid' ? 'neutral' : b.status === 'rejected' || b.status === 'payout_failed' ? 'danger' : 'warn')}${b.held ? ' ' + chip('Held for rework', 'warn') : ''}</td></tr>`).join('');
    const list = rows ? `<table class="am-plain" data-maint-bills><thead><tr><th>Repair</th><th>Bill</th><th>Amount</th><th>Where it stands</th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pa-none">No bills yet.</p>';
    const rw = v.reworks.length ? card('Warranty reworks', `<table class="am-plain" data-reworks><thead><tr><th>Rework</th><th>What failed</th><th>Now</th></tr></thead><tbody>${v.reworks.map(r => `<tr><td><span data-rework="${e(r.number)}:${r.status}">${e(r.number)}</span><br><small>${e(r.workOrderNumber)}</small></td><td>${e(r.description)}</td><td>${statusChip(r.status)}</td></tr>`).join('')}</tbody></table>`) : '';
    const acts = blocks.join('').replaceAll('<section class="section"', '<div class="pa-card"').replaceAll('</section>', '</div>').replaceAll('<form ', '<form data-stay-here ');
    const mine = v.mode === 'contractor';
    const ceiling = typeof (v as { ceilingMinor?: number }).ceilingMinor === 'number' ? ` Above ${whole((v as { ceilingMinor: number }).ceilingMinor)} needs a works tender.` : '';
    return drawer({ id: 'page-title', title: mine ? 'My bills' : 'Contractor bills', subtitle: name, close: o.home ?? '/temple', back: o.home ?? '/temple', backLabel: o.homeLabel ?? 'Overview',
      body: `<p class="assets-lead">${mine ? 'Your bills for repairs you finished, and where each one is.' : 'Contractors bill signed-off repairs; the maintenance administrator checks each bill against the repair; it is then approved and paid.'}</p>` + module +
        `<div class="pa-page" data-am-page="bills">${card(mine ? 'My bills' : 'Bills', `<p class="pa-lead">Bills are for repairs that are signed off.${e(ceiling)}</p>` + list)}${rw}${acts}</div>` });
  }
  const page = drawer({ id: 'page-title', title: 'Maintenance contractor bills', subtitle: `${name} · today ${v.today} · Asia/Kolkata (IST)`, close: o.home ?? '/temple', back: o.home ?? '/temple', backLabel: o.homeLabel ?? 'Overview',
    body: `<p class="note">${v.mode === 'contractor' ? 'You see the work orders assigned to you that were signed off: bill them, and rectify any warranty rework.' : 'Contractors bill signed-off work orders; the maintenance supervisor verifies; finance approves within authority; the accountant releases a simulated payout. A warranty rework holds an unpaid bill. Rules PX-7 and PX-12 are provisional.'}</p>` + module +
      section('Bills', table({ caption: 'Bills', head: ['Bill', 'Net', 'GST', 'TDS', 'Payable', 'Status'], numeric: [1, 2, 3, 4], attrs: 'data-maint-bills', rows: bills, empty: 'No bills yet.' })) +
      section('Warranty reworks', table({ caption: 'Reworks', head: ['Rework', 'Description', 'Status'], attrs: 'data-reworks', rows: reworks, empty: 'No reworks.' })) + (o.stay ? blocks.join('').replaceAll('<form ', '<form data-stay-here ') : blocks.join('')) });
  return page;
}
export const maintenanceBillsPage = maintenancePage;
export async function procurementTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], people: People = {}): Promise<Routed> {
  if (b === 'maintenance' && !c) return { main: maintenancePage(await h.maintenanceBills.view(session), name) };
  const v = await h.procurement.overview(session);
  const main = boardPage(v, name, people);
  if (!b) return { main };
  if (b === 'budgets' && !c) return { main, drawer: budgetsDrawer(v, people) };
  if (b === 'indents' && !c) return { main, drawer: indentsDrawer(v, people) };
  if (b === 'invoices' && !c) return { main, drawer: invoicesDrawer(v, people) };
  if (b === 'onboarding' && !c) return { main, drawer: onboardingDrawer(v) };
  if (b === 'orders' && c) { const o = await optional(() => h.procurement.order(session, c)); return o ? { main, drawer: orderDrawer(v, o, people) } : null; }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The market pages are full pages of white cards (the E-tickets and Donations look), like the rest of module 16.
const msection = (title: string, body: string) => card(title, body);
const mdrawer = (o: PanelOptions) => drawer({ ...o, back: o.back ?? o.close, backLabel: o.backLabel ?? (o.close === tenderMarketBoardUrl ? 'Market and controls' : o.close === tenderMarketBoardUrl + '/rate-contracts' ? 'Rate contracts' : o.close === '/temple' ? 'Overview' : 'Tenders'),
  body: `<div class="pa-page" data-am-page="tenders-market">${/class="pa-card/.test(o.body) ? o.body : card('', o.body)}</div>` });
const mlink = (href: string, text: string, attr = '') => `<a class="button btn-secondary" href="${e(href)}" ${attr}>${e(text)}</a> `;
// Tender market and controls
type Tenders = Awaited<ReturnType<H['tenders']['overview']>>['tenders'];
function marketPage(v: Market, tenders: Tenders, name: string) {
  const list = tenders.map(t => [`<a href="${e(tenderMarketBoardUrl + '/tender/' + t.id)}" data-market-tender="${e(t.code)}">${e(t.title)}</a><br><small>${e(t.number)} · ${e(t.code)}</small>`, statusChip(t.status)]);
  const auctions = v.auctions.map(a => [`<span data-auction="${e(a.tender.code)}:${a.status}">${e(a.tender.number)}</span>`, money(a.lowestMinor), String(a.bids), e(ist(a.closesAt)), String(a.extensions)]);
  const rcs = v.rateContracts.map(r => [`<a href="${e(tenderMarketBoardUrl + '/rate-contract/' + r.id)}" data-rate-contract="${e(r.number)}:${r.status}">${e(r.number)}</a><br><small>${e(r.vendorName)}</small>`, `${e(r.validFrom)} to ${e(r.validTo)}`, statusChip(r.status)]);
  const cons = v.concessions.map(c => [`<span data-concession="${e(c.code)}:${c.status}">${e(c.title)}</span><br><small>${e(c.number)} · ${e(c.space)}</small>`, money(c.reserveFeeMinor), String(c.bids.length), statusChip(c.status)]);
  const actions = mlink(tenderMarketBoardUrl + '/rate-contracts', 'Rate contracts', 'data-open-rate-contracts') + mlink(tenderMarketBoardUrl + '/concessions', 'Concessions', 'data-open-concessions');
  return mdrawer({ id: 'page-title', title: 'Market and controls', subtitle: `${name} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple/tenders', backLabel: 'Tenders', actions,
    body: '<p class="note">Two-envelope tenders, bids by the vendor\'s own staff, reverse auctions among technically qualified bidders, rate contracts and concessions; clarifications, award challenges, securities, retender and defects. Portal, e-sign and payouts are simulated. Rules are provisional (PX-10, PX-11).</p>' +
      msection('Tenders', table({ caption: 'Tenders', head: ['Tender', 'Status'], attrs: 'data-market-tenders', rows: list, empty: 'No tenders you can see.' })) +
      msection('Reverse auctions', table({ caption: 'Auctions', head: ['Tender', 'Lowest', 'Bids', 'Closes', 'Extensions'], numeric: [1, 2, 4], attrs: 'data-auction-list', rows: auctions, empty: 'No auctions.' })) +
      (v.challenges.length ? msection(v.challenges.some(c => c.canDecide) ? 'Decisions for you: award challenges' : 'Award challenges waiting for a decision', table({ caption: 'Challenges', head: ['Challenge', 'Tender', 'Bidder', 'Filed'], attrs: 'data-challenge-list',
        rows: v.challenges.map(c => [`<a href="${e(tenderMarketBoardUrl + '/challenge/' + c.id)}" data-challenge="${e(c.number)}" id="approval-${e(c.id)}">${e(c.number)}</a>`, e(c.tenderNumber + ' · ' + c.tenderTitle), e(c.vendorName), e(ist(c.filedAt))]), empty: '' })) : '') +
      msection('Rate contracts', table({ caption: 'Rate contracts', head: ['Contract', 'Validity', 'Status'], attrs: 'data-rate-contract-list', rows: rcs, empty: 'No rate contracts.' })) +
      msection('Concessions', table({ caption: 'Concessions', head: ['Concession', 'Reserve fee', 'Bids', 'Status'], numeric: [1, 2], attrs: 'data-concession-list', rows: cons, empty: 'No concessions.' })) });
}
function controlsDrawer(x: Controls) {
  const t = x.tender, id = hidden('tender', t.id), temple = x.mode === 'temple', vendor = x.mode === 'contractor';
  const blocks: string[] = [];
  if (temple && x.can.answer && t.status === 'draft') blocks.push(msection('Envelopes', form('/v1/tenders/envelopes', 'tender-envelopes', id + select('envelopes', 'Bids are received in', [['single', 'One envelope'], ['two', 'Two envelopes (technical, then financial)']]), 'Save')));
  if (vendor && t.status === 'published') {
    blocks.push(msection('Submit your sealed bid', form('/v1/tenders/bids/submit', 'vendor-bid', id + hidden('requestKey', key('vbid')) + textarea('rates', 'Rates in rupees, one per line as CODE=rate', 'data-rows="bid" required rows="3"') +
      input('emdReference', 'Earnest money reference', 'required maxlength="64"') + input('emdAmount', 'Earnest money (₹)', 'required inputmode="decimal"') + input('technicalRef', 'Technical envelope reference (two envelopes)', 'maxlength="40"') +
      textarea('technicalSummary', 'Technical envelope summary', 'maxlength="600"'), 'Submit sealed bid')));
    blocks.push(msection('Ask a clarification', form('/v1/tenders/clarifications', 'clarification-ask', id + hidden('requestKey', key('clr')) + textarea('question', 'Question (answers are published to every bidder without your name)', 'required minlength="10" maxlength="600"'), 'Ask')));
  }
  if (temple && x.can.answer) for (const q of x.openQuestions) blocks.push(msection('Answer ' + q.number, `<p>${e(q.question)}</p>` + form('/v1/tenders/clarifications/answer', 'clarification-answer-' + q.number, hidden('clarification', q.id) +
    textarea('answer', 'Answer (published)', 'required minlength="10" maxlength="1000"') + select('corrigendum', 'Changes the scope?', [['false', 'No'], ['true', 'Yes: a corrigendum was issued after the question']]), 'Publish answer')));
  if (temple && t.status === 'opened') blocks.push(msection('Open the financial envelopes (qualified bids only)', form('/v1/tenders/open-financial', 'tender-open-financial', id + textarea('present', 'Panel members present (one per line)', 'data-rows="present" required rows="2"'), 'Open financial envelopes')));
  if (temple && t.status === 'opened') blocks.push(msection('Reverse auction', form('/v1/tenders/auction/start', 'auction-start', id + input('minutes', 'Duration (minutes)', 'required inputmode="numeric" value="30"'), 'Start auction') +
    form('/v1/tenders/auction/close', 'auction-close', id, 'Close auction', true)));
  if (vendor && t.status === 'opened') blocks.push(msection('Auction bid', form('/v1/tenders/auction/bid', 'auction-bid', id + input('total', 'Your new total (₹), lower than the current lowest by the step', 'required inputmode="decimal"'), 'Bid')));
  if (vendor && t.status === 'awarded' && !t.contractId) blocks.push(msection('Challenge the award (standstill period)', form('/v1/tenders/challenges', 'challenge-file', id + hidden('requestKey', key('chl')) + textarea('grounds', 'Grounds', 'required minlength="20" maxlength="1000"'), 'File challenge')));
  for (const c of x.challenges.filter(c => c.status === 'open')) if (x.can.decide) blocks.push(msection('Decide challenge ' + c.number, `<p>${e(c.vendorName)}: ${e(c.grounds)}</p>` + form('/v1/tenders/challenges/decide', 'challenge-decide-' + c.number, hidden('challenge', c.id) +
    select('outcome', 'Outcome', [['dismissed', 'Dismiss'], ['upheld', 'Uphold (the tender is cancelled)']]) + reason, 'Record decision')));
  if (temple && (t.status === 'awarded' || t.status === 'cancelled')) {
    const settled = new Set(x.securities.filter(s => s.kind === 'emd').map(s => s.bidId));
    const open = x.bids.filter(b => !settled.has(b.id) && b.id !== t.award?.bidId);
    if (open.length && x.can.release) blocks.push(msection('Release earnest money', form('/v1/tenders/securities/emd-release', 'emd-release', select('bid', 'Bid', open.map(b => [b.id, `${b.number} · ${b.vendorName} · ${money(b.emdMinor)}`])) + input('reference', 'Release reference', 'required maxlength="40"'), 'Release')));
    if (open.length && x.can.decide) blocks.push(msection('Forfeit earnest money', form('/v1/tenders/securities/emd-forfeit', 'emd-forfeit', select('bid', 'Bid', open.map(b => [b.id, `${b.number} · ${b.vendorName}`])) + reason, 'Forfeit', true)));
  }
  if (temple && t.contractId && x.can.answer && !x.securities.some(s => s.kind === 'performance')) blocks.push(msection('Record the performance security', form('/v1/tenders/securities/performance', 'performance-security', hidden('contract', t.contractId) +
    input('reference', 'Bank guarantee reference', 'required maxlength="40"') + input('amount', 'Amount (₹)', 'required inputmode="decimal"') + input('validUntil', 'Valid until (covers the defect liability period)', 'required type="date"'), 'Record security')));
  for (const s of x.securities.filter(s => s.kind === 'performance' && s.status === 'held')) if (x.can.release) blocks.push(msection('Release the performance security', form('/v1/tenders/securities/performance-release', 'performance-release', hidden('security', s.id), 'Release after closure')));
  if (temple && t.status === 'cancelled' && !t.retenderedAs && x.can.answer) blocks.push(msection('Retender', form('/v1/tenders/retender', 'tender-retender', id + hidden('requestKey', key('rt')) + input('code', 'New tender code', 'required maxlength="24"') +
    input('bidDueDay', 'Bids due on', 'required type="date"') + input('bidDueTime', 'Bids due at (IST)', 'required type="time" value="15:00"'), 'Create retender draft')));
  if (t.contractId && x.can.engineer) blocks.push(msection('Report a defect (defect liability period)', form('/v1/works/defects', 'defect-report', hidden('contract', t.contractId) + hidden('requestKey', key('def')) +
    textarea('description', 'Defect', 'required minlength="10" maxlength="400"') + input('location', 'Location', 'required maxlength="120"') + input('dueDay', 'Rectify by', 'required type="date"'), 'Report defect')));
  for (const d of x.defects) {
    if (vendor && d.status === 'open') blocks.push(msection('Rectify ' + d.number, form('/v1/works/defects/rectify', 'defect-rectify-' + d.number, hidden('defect', d.id) + textarea('note', 'What was done', 'required minlength="10" maxlength="300"'), 'Mark rectified')));
    if (temple && d.status === 'rectified' && x.can.certify) blocks.push(msection('Verify ' + d.number, form('/v1/works/defects/verify', 'defect-verify-' + d.number, hidden('defect', d.id) + select('outcome', 'Outcome', [['accept', 'Accept'], ['reopen', 'Reopen']]) +
      input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record verification')));
  }
  const published = table({ caption: 'Published answers', head: ['#', 'Question', 'Answer'], attrs: 'data-clarifications', rows: x.published.map(p => [e(p.number), e(p.question), e(p.answer) + (p.corrigendum ? ' ' + chip('With corrigendum', 'warn') : '')]), empty: 'No published answers.' });
  const lists = (x.challenges.length ? table({ caption: 'Challenges', head: ['#', 'Bidder', 'Status'], attrs: 'data-challenges', rows: x.challenges.map(c => [e(c.number), e(c.vendorName), statusChip(c.status)]), empty: '' }) : '') +
    (x.securities.length ? table({ caption: 'Securities', head: ['Kind', 'Vendor', 'Amount', 'Status'], numeric: [2], attrs: 'data-securities', rows: x.securities.map(s => [e(s.kind), e(s.vendorName), money(s.amountMinor), `<span data-security="${e(s.kind)}:${s.status}">${statusChip(s.status)}</span>`]), empty: '' }) : '') +
    (x.defects.length ? table({ caption: 'Defects', head: ['#', 'Defect', 'Status'], attrs: 'data-defects', rows: x.defects.map(d => [e(d.number), e(d.description), `<span data-defect="${e(d.number)}:${d.status}">${statusChip(d.status)}</span>`]), empty: '' }) : '');
  return mdrawer({ id: 'tender-controls-title', title: t.title, subtitle: `${t.number} · ${t.status}${t.retenderOf ? ' · retender of ' + t.retenderOf.number : ''}${t.retenderedAs ? ' · retendered as ' + t.retenderedAs.number : ''}`, close: tenderMarketBoardUrl,
    body: msection('Clarifications', published) + lists + (blocks.join('') || '<p>Nothing to do for you at this stage.</p>') });
}
function rateContractsDrawer(v: Market) {
  const create = v.can.draft && v.awardedTenders.length ? msection('Rate contract from an awarded tender', form('/v1/tenders/rate-contracts', 'rate-contract-create', hidden('requestKey', key('rc')) + select('tender', 'Tender', v.awardedTenders.map(t => [t.id, `${t.number} · ${t.title}`])) +
    input('validFrom', 'Valid from', 'required type="date"') + input('validTo', 'Valid to', 'required type="date"') + textarea('ceilings', 'Quantity ceilings, one per line as CODE=quantity', 'data-rows="ceilings" rows="3"'), 'Draft rate contract')) : '';
  const drafts = v.rateContracts.filter(r => r.status === 'draft' && !r.aboveLimit);
  const tooBig = v.rateContracts.filter(r => r.aboveLimit);
  const execute = (tooBig.length ? msection('Above your limit', tooBig.map(r => `<p>${e(r.number)} · ${money(r.valueMinor)}</p>`).join('') + aboveLimitNote) : '')
    + (drafts.length ? msection('Execute a rate contract (a sanctioner bound to the tender)', form('/v1/tenders/rate-contracts/execute', 'rate-contract-execute', select('rateContract', 'Rate contract', drafts.map(r => [r.id, `${r.number} · ${r.vendorName}`])) + reason, 'Execute')) : '');
  return mdrawer({ id: 'rate-contracts-title', title: 'Rate contracts', subtitle: `Maximum validity: ${v.rateContractMaxDays} days (PX-10)`, close: tenderMarketBoardUrl, body: (create + execute) || (v.can.draft ? '<p>Award a tender before drafting a rate contract.</p>' : '<p>No rate contracts are awaiting action here.</p>') });
}
// One draft rate contract on its own page: what it holds, and the control for the person who decides it.
function rateContractDrawer(v: Market, id: string) {
  const r = v.rateContracts.find(x => x.id === id);
  if (!r) return null;
  const items = table({ caption: 'Items', head: ['Item', 'Unit', 'Rate', 'Ceiling'], numeric: [2, 3], attrs: 'data-rate-contract-items', rows: r.items.map(i => [e(i.code + ' · ' + i.description), e(i.unit), money(i.rateMinor), String(i.ceilingQty)]), empty: '' });
  const act = r.status !== 'draft' ? `<p data-rate-contract-state="${e(r.status)}">This rate contract is ${e(r.status)}.</p>`
    : r.draftedBy === v.personId ? '<p class="note">You drafted this rate contract; a different sanctioner executes it.</p>'
    : r.aboveLimit ? aboveLimitNote
    : r.canExecute ? form('/v1/tenders/rate-contracts/execute', 'rate-contract-execute', hidden('rateContract', r.id) + reason, 'Execute') : '<p class="note">A sanctioner who did not draft it executes it.</p>';
  return mdrawer({ id: 'rate-contract-title', title: r.number, subtitle: `${r.vendorName} · ${r.validFrom} to ${r.validTo} · up to ${money(r.valueMinor)}`, close: tenderMarketBoardUrl + '/rate-contracts', body: `<p>From tender ${e(r.tenderNumber)}, award ${e(r.awardNumber)}.</p>` + items + msection('Decision', act) });
}
// One challenge to an award on its own page, with the decision for the person who may decide it.
function challengeDrawer(v: Market, id: string) {
  const c = v.challenges.find(x => x.id === id);
  if (!c) return null;
  const act = c.canDecide ? form('/v1/tenders/challenges/decide', 'challenge-decide', hidden('challenge', c.id) + select('outcome', 'Decision', [['upheld', 'Uphold the challenge (the tender is cancelled)'], ['dismissed', 'Dismiss the challenge']]) + reason, 'Record decision')
    : '<p class="note" data-challenge-not-yours>Someone who did not prepare, sanction or sign this tender decides the challenge.</p>';
  return mdrawer({ id: 'challenge-title', title: c.number, subtitle: `Challenge to the award of ${c.tenderNumber} · ${c.vendorName}`, close: tenderMarketBoardUrl, body: `<p data-challenge-grounds>${e(c.grounds)}</p><p class="note">Filed ${e(ist(c.filedAt))}. No contract is drafted while a challenge is open.</p>` + msection('Decision', act) });
}
function concessionsDrawer(v: Market) {
  const create = v.can.draft ? msection('Let a concession by forward auction', form('/v1/tenders/concessions', 'concession-create', hidden('requestKey', key('con')) + input('code', 'Code', 'required maxlength="24"') + input('title', 'Title', 'required maxlength="120"') +
    input('space', 'Space', 'required maxlength="120"') + input('estateRef', 'Property reference (optional)', 'maxlength="40"') + input('reserveFee', 'Reserve fee per year (₹)', 'required inputmode="decimal"') + input('years', 'Years', 'required inputmode="numeric"') +
    input('closesDay', 'Bids close on', 'required type="date"') + input('closesTime', 'Bids close at (IST)', 'required type="time" value="18:00"'), 'Open concession')) : '';
  const open = v.concessions.filter(c => c.status === 'open');
  const eligibleBids = open.filter(c => c.canBid);
  const eligibleAwards = open.filter(c => c.canAward);
  const bid = eligibleBids.length ? msection('Bid (bidder\'s own staff)', form('/v1/tenders/concessions/bid', 'concession-bid', select('concession', 'Concession', eligibleBids.map(c => [c.id, `${c.number} · ${c.title}`])) + input('fee', 'Yearly fee (₹)', 'required inputmode="decimal"'), 'Bid')) : '';
  const award = eligibleAwards.length ? msection('Award (a sanctioner bound to the concession)', form('/v1/tenders/concessions/award', 'concession-award', select('concession', 'Concession', eligibleAwards.map(c => [c.id, `${c.number} · ${c.bids.length} bid(s)`])) + reason, 'Award')) : '';
  return mdrawer({ id: 'concessions-title', title: 'Concessions', subtitle: `Minimum bid increase: ${v.concessionMinIncrementPercent}%. Maximum concession term: ${v.concessionMaxYears} year(s) (PX-10).`, close: tenderMarketBoardUrl, body: (create + bid + award) || '<p>Nothing to do for you here.</p>' });
}
export async function tenderMarketTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await h.tenderMarket.view(session);
  const tenders = (await h.tenders.overview(session)).tenders;
  const main = marketPage(v, tenders, name);
  if (!b) return { main };
  if (b === 'rate-contracts' && !c) return { main: rateContractsDrawer(v) };
  if (b === 'concessions' && !c) return { main: concessionsDrawer(v) };
  if (b === 'rate-contract' && c) { const x = rateContractDrawer(v, c); return x ? { main: x } : null; }
  if (b === 'challenge' && c) { const x = challengeDrawer(v, c); return x ? { main: x } : null; }
  if (b === 'tender' && c) { const x = await optional(() => h.tenderControls.view(session, c)); return x ? { main: controlsDrawer(x) } : null; }
  return null;
}
