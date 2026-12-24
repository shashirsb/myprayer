import { stateHeader, a4Foot } from './state-header.ts';
import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
import { guide } from './workflow.ts';
// Fund collection screens: donation counter page, record-donation and receipt drawers, the printable donation receipt (A4, browser print,
// no physical printer dependency), the reconciliation page with remittance review drawers, the hundi page with box, opening and count
// drawers, the Ministry fund oversight page and the auditor's funds lineage. Forms submit through drawer.js (JSON, server-authorized).
import { randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { receiptVerifyUrl } from './fund-verify-view.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { EvidenceEvent } from './evidence.ts';
import { denominations, findCategories, pendingConfirmation, rupees } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import type { makeFunds, traceFund } from './funds.ts';
import { donorPurposes } from './funds.ts';
import type { DonationReceipt, DonorDetail, HundiOpening, Remittance } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import type { makeHundi } from './hundi.ts';
import { chip, countLinks, section, table } from './layout.ts';
import { alertLabel } from './fund-extra-view.ts';
import { copyNumber, custodians, deciders, facts, fold, jobCard, money, moreDetails, nameOf, needHelp, peopleCards, plainNumber, recorders, stageStrip, things, witnessesAt, bankersAt, work, workCols, workQueue } from './fund-ux.ts';
import type { People, QueueItem } from './fund-ux.ts';
import { roleLabel } from './module-milestones.ts';
import { districtName } from './district-name.ts';

export const donationsUrl = '/temple/donations';
export const newDonationUrl = '/temple/donations/new';
export const receiptUrl = (id: string) => '/temple/donations/receipts/' + encodeURIComponent(id);
export const receiptPrintUrl = (id: string) => receiptUrl(id) + '/print';
export const reconcileUrl = '/temple/donations/reconcile';
export const remittanceUrl = (id: string) => '/temple/donations/remittances/' + encodeURIComponent(id);
export const hundiUrl = '/temple/hundi';
export const newBoxUrl = '/temple/hundi/boxes/new';
export const openBoxUrl = (id: string) => '/temple/hundi/boxes/' + encodeURIComponent(id) + '/open';
export const openingUrl = (id: string) => '/temple/hundi/openings/' + encodeURIComponent(id);
export const ministryFundsUrl = '/ministry/funds';
export const fundsLineageUrl = '/audit/funds';

const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST' : '';
const e = escapeHtml;
const key = () => randomBytes(12).toString('base64url');
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const select = (name: string, label: string, options: [string, string][], required = true, chosen?: string) =>
  `<label>${e(label)} <select name="${e(name)}"${required ? ' required' : ''}>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const modeLabel: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', demand_draft: 'Demand draft', bank_transfer: 'Bank transfer' };
const moduleBanner = (state: string) => state === 'active' ? '' : `<p class="note" data-funds-module="${e(state)}">Fund collection is <strong>${e(state.replace('_', ' '))}</strong> for this temple: records can be read, but new receipts, counts and remittances are refused until the Ministry activates the module.</p>`;
const receiptState = (r: DonationReceipt) => r.status === 'voided' ? chip(r.replacedBy ? 'Voided · replaced' : 'Voided', 'neutral') : r.returnedMinor ? chip(r.returnedMinor >= r.amountMinor ? 'Payment reversed' : 'Adjusted', 'warn') : r.reconciledAt ? chip('Reconciled', 'ok') : r.remittanceId ? chip('In remittance review', 'warn') : chip('Not yet remitted', 'neutral');

// ---------------- Donations ----------------
type CounterView = Awaited<ReturnType<ReturnType<typeof makeFunds>['counterView']>>;
// A receipt's state in words, with who acts next (the accountant banks it; a reviewer decides a difference).
const receiptWords = (r: DonationReceipt) => r.status === 'voided' ? (r.replacedBy ? 'Cancelled · replaced by ' + r.replacedBy.number.split('/').pop() : 'Cancelled')
  : r.reconciledAt ? 'Banked' : r.remittanceId ? 'Bank deposit being checked' : 'Not banked yet';
const shortNumber = (n: string) => n.split('/').slice(-2).join('/');
const time = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(iso));
// Counter names by id are filled in by the page route (setCounterNames); an unknown id is shown as a plain word, never the internal id.
const counterNamesOfRequest = new AsyncLocalStorage<Record<string, string>>();
// Per request (async context), never shared between requests or temples.
export const setCounterNames = (names: Record<string, string>) => counterNamesOfRequest.enterWith(names);
const counterName = (station?: string) => !station ? '' : counterNamesOfRequest.getStore()?.[station] ?? (/^syn-counter-0*\d+$/.test(station) ? station.replace(/^syn-counter-0*/, 'Counter ') : /^counter-[0-9a-f]{6,}$/.test(station) ? 'a counter' : station);
export function donationsPage(view: CounterView, templeName: string, guidance?: string, people: People = {}, audit = false) {
  const active = view.module.state === 'active';
  const canRecord = view.canIssue && active;
  const actions = '';
  const today = view.businessDay === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const filter = `<form class="filters filters-inline" method="get" action="${donationsUrl}"><label>Show another day (IST) <input type="date" name="day" value="${e(view.businessDay)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const rows = view.receipts.map(r => [`<a data-opens-drawer href="${e(receiptUrl(r.id))}" data-donation-receipt="${e(r.number)}"><b>${e(audit ? r.number : shortNumber(r.number))}</b></a><small>${e(time(r.issuedAt))} · ${e(r.fund.name)}</small>`,
    `${e(r.donorKind === 'anonymous' ? 'Anonymous' : r.donorDisplay)}`, rupees(r.amountMinor), e(modeLabel[r.mode]), `<span data-receipt-state>${chip(receiptWords(r), r.status === 'voided' ? 'neutral' : r.reconciledAt ? 'ok' : r.remittanceId ? 'warn' : 'neutral')}</span>`]);
  const totals = (title: string, list: [string, number][]) => table({ caption: title, head: [title, 'Amount'], rows: list.map(([k, v]) => [e(modeLabel[k] ?? k), rupees(v)]), numeric: [1], empty: 'None.' });
  const queue = workQueue(`${today ? 'Today' : view.businessDay}: ${view.counted} receipt${view.counted === 1 ? '' : 's'}, ${money(view.total)}`, view.receipts.map(r => ({ title: money(r.amountMinor), href: receiptUrl(r.id),
    note: `${plainNumber(r.number)}, ${r.status === 'voided' ? 'cancelled' : r.fund.name}` })), 5, true);
  const strip = `<dl class="settlement-totals fund-today" data-donation-total="${view.total}"><dt>${today ? 'Today' : e(view.businessDay)}</dt><dd>${view.counted} receipt${view.counted === 1 ? '' : 's'}${view.receipts.length !== view.counted ? ` (+${view.receipts.length - view.counted} cancelled)` : ''}</dd><dt>Total</dt><dd><strong>${rupees(view.total)}</strong></dd></dl>`;
  const list = `<div class="fund-list"><h3>${today ? 'Today’s receipts' : 'Receipts on ' + e(view.businessDay)}</h3>` + table({ caption: 'Donation receipts', head: ['Receipt', 'Donor', 'Amount', 'Paid by', 'Status'], rows, numeric: [2],
    empty: today ? 'No receipts yet today. Each donation you record appears here.' : 'No receipts on this day. Pick another day under More details.', attrs: 'data-donation-list' }) + '</div>';
  const card = !active ? '' : canRecord
    ? jobCard({ kicker: 'Donations' + (view.station ? ' · ' + counterName(view.station) : ''), eyebrow: 'Your turn', title: 'Give a receipt',
        lead: 'Take the money first, then record it. Check today’s receipts so nobody gets two.',
        act: `<a class="button path-action" data-opens-drawer href="${newDonationUrl}">New donation</a>${strip}`,
        tail: `<p class="path-wait"><b>After you record</b> The accountant${people['accountant']?.[0] ? ', ' + e(people['accountant'][0].name) + ',' : ''} puts the day’s money in the bank. A wrong receipt is fixed by asking for a correction, never by recording it twice.</p>`,
        help: needHelp(people, ['accountant', 'executive-officer'], 'if the receipt does not appear, the amount is wrong, or the counter cannot record.') })
    : jobCard({ kicker: 'Donations', title: 'Donations received', lead: 'Open a receipt to check it or print it. Donations are recorded at the counter.',
        act: strip, people: peopleCards(people, recorders(people), 'Who records donations'), help: needHelp(people, ['accountant', 'executive-officer'], 'if a receipt looks wrong.') });
  const more = moreDetails(`<div class="day-tools">${filter}</div>` +
    `<p class="note">Receipts are numbered by temple and year. They have no QR code and do not let anyone in for darshan or seva. Donor names are partly hidden; showing them needs a reason and is recorded.</p>` +
    `<div class="paired-sections"><div><h4>By fund</h4>${totals('Fund', view.byFund)}</div><div><h4>By payment</h4>${totals('Mode', view.byMode)}</div></div>` + (guidance && active ? guidance : ''), 'More details: other days, totals by fund and payment');
  return drawer({ id: 'page-title', title: 'Donations', subtitle: `${templeName} · ${today ? 'today' : view.businessDay}`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: queue + (active ? '' : guidance ?? moduleBanner(view.module.state)) + card + list + more });
}
export function newDonationDrawer(view: CounterView) {
  const p = view.policy;
  const fundName = (f: FundPolicy['funds'][number]) => f.kind === 'designated' ? f.name + ' (for a set purpose)' : f.name;
  const body = view.canIssue && view.module.state === 'active' ? form('/v1/funds/donations', 'donation-issue', hidden('requestKey', 'don-' + key()) +
    `<div class="work-a"><label class="work-amount">Amount (₹) <input name="amount" data-keypad aria-describedby="donation-range" inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" required autocomplete="off" placeholder="0"><small id="donation-range">From ${money(p.donation.minAmountMinor)} to ${money(p.donation.maxAmountMinor)}. Numbers only, no commas.</small></label><div class="donation-review"><p data-donation-preview aria-live="polite">Check the fund, amount, payment and name.</p></div></div>` +
    `<div class="work-b">` + select('mode', 'Paid by', p.donation.modes.map(m => [m, modeLabel[m]])) +
    `<label><span data-reference-label>Payment reference (leave blank for cash)</span> <input name="reference" data-required-modes="${e(p.donation.referenceRequired.join(','))}" maxlength="64" autocomplete="off" spellcheck="false" placeholder="As printed on the slip, or shown on the payment screen"></label>` +
    select('fund', 'Fund the donor asked for', p.funds.map(f => [f.id, fundName(f)])) +
    `<fieldset class="yes-no"><legend>Whose name goes on the receipt?</legend><label><input type="radio" name="donorKind" value="named" checked> Give a name</label><label><input type="radio" name="donorKind" value="anonymous"> Anonymous</label></fieldset>` +
    `<label>Donor’s name <input name="donor.name" minlength="2" maxlength="120" autocomplete="off" placeholder="As the donor wants it printed"></label><div class="work-pair"><label>Mobile${p.donation.donorPhoneRequired ? '' : ' (optional)'} <input name="donor.phone"${p.donation.donorPhoneRequired ? ' required' : ''} inputmode="tel" maxlength="16" autocomplete="off" placeholder="10 digits"></label>` +
    `<label>Address (optional) <input name="donor.address" maxlength="200" autocomplete="off"></label></div>` +
    '</div>', 'Give the receipt') +
    '<p class="work-note">Record only money you already have in hand or on the screen. The receipt number cannot be changed later. If the screen shows a network error, press the same button again: it will not make a second receipt.</p>'
    : '<p data-cannot-issue>Recording donations needs a counter role at a counter of this temple, and donations must be switched on. Ask your Executive Officer.</p>';
  return drawer({ id: 'donation-new-title', title: 'New donation', subtitle: view.station ? counterName(view.station) : 'Gives the donor a numbered receipt', close: donationsUrl, body: work(body) });
}
type ReceiptView = Awaited<ReturnType<ReturnType<typeof makeFunds>['receipt']>>;
const purposeLabel: Record<string, string> = { receipt_print: 'To print the receipt', reconciliation_query: 'To check a bank deposit', donor_request: 'The donor asked', statutory_certificate: 'For a tax certificate' };
export function receiptDrawer(view: ReceiptView, donor?: { donor: DonorDetail | null; purpose: string }, extra: { photo?: string; corrections?: string; certificate?: string } = {}, people: People = {}) {
  const r = view.receipt;
  const purposes = donorPurposes.map(p => [p, purposeLabel[p] ?? p.replaceAll('_', ' ')] as [string, string]);
  const reveal = donor ? `<section class="work-said"><h3>Donor details</h3><dl data-donor-revealed="${e(donor.purpose)}">${donor.donor ? `<dt>Name</dt><dd>${e(donor.donor.name)}</dd>${donor.donor.phone ? `<dt>Mobile</dt><dd>${e(donor.donor.phone)}</dd>` : ''}${donor.donor.address ? `<dt>Address</dt><dd>${e(donor.donor.address)}</dd>` : ''}` : '<dt>Donor</dt><dd>Anonymous: nothing about the donor was kept</dd>'}</dl><p class="note">Shown because: ${e(purposeLabel[donor.purpose] ?? donor.purpose.replaceAll('_', ' '))}. This was recorded.</p></section>`
    : view.canRevealDonor && r.donorKind === 'named' ? `<details class="work-fold" open><summary>Show donor details</summary><div class="work-fold-body"><form method="get" action="${e(receiptUrl(r.id))}" data-donor-reveal>${select('purpose', 'Why do you need them?', purposes)}<button type="submit" class="btn-secondary">Show name, mobile and address</button></form><p class="note">Every look is recorded with your reason.</p></div></details>` : '';
  const remittance = view.remittance ? `<dt>Bank deposit</dt><dd>${e(view.remittance.reference)} · ${e(view.remittance.status.replace('_', ' '))}</dd>` : '';
  const fresh = r.status === 'issued' && Date.now() - new Date(r.issuedAt).getTime() < 10 * 60_000;
  const next = r.status === 'voided' ? 'This receipt was cancelled. It is not valid; use the replacement if there is one.'
    : r.reconciledAt ? 'Banked. Nothing more to do.' : r.remittanceId ? 'In a bank deposit that is being checked.'
    : `Not banked yet. The accountant${people['accountant']?.[0] ? ' (' + people['accountant'][0].name + ')' : ''} adds it to the next bank deposit.`;
  const left = `<div data-receipt-result><p class="work-big">${money(r.amountMinor)}</p><p>${e(next)}</p></div>` +
    `<dl data-receipt-number="${e(r.number)}" data-receipt-amount="${r.amountMinor}"><dt>Number</dt><dd>${copyNumber(r.number)}</dd><dt>Fund</dt><dd>${e(r.fund.name)}${r.fund.kind === 'designated' ? ' (for a set purpose)' : ''}</dd>` +
    `<dt>Paid by</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ref ' + e(r.paymentReference) : ''}</dd>` +
    `<dt>Donor</dt><dd>${e(r.donorKind === 'anonymous' ? 'Anonymous' : r.donorDisplay)}</dd><dt>Given</dt><dd>${e(ist(r.issuedAt))}, ${e(counterName(r.counter))}, ${e(r.shift)} shift</dd><dt>Bank</dt><dd>${e(receiptWords(r))}</dd>${remittance}` +
    `<dt>Entry</dt><dd data-admission="none">None. A donation receipt is not a darshan or seva ticket.</dd>` +
    (r.verifyRef ? `<dt>Check online</dt><dd data-verify-ref><a href="${e(receiptVerifyUrl(r.verifyRef))}" target="_blank" rel="noopener">${e(receiptVerifyUrl(r.verifyRef))}</a></dd>` : '') + `</dl>` + reveal;
  const right = `<div class="work-next">${view.canRevealDonor ? `<a class="button" href="${e(receiptPrintUrl(r.id))}" data-receipt-print>Print receipt</a>` : ''}` +
    (fresh ? `<a class="button btn-secondary" data-opens-drawer href="${newDonationUrl}">New donation</a>` : '') + `<a class="button btn-secondary" href="${donationsUrl}">Back to today’s list</a></div>` +
    fold('Photo of the cheque or slip', extra.photo ?? '') + fold('Certificate for the donor', extra.certificate ?? '');
  return drawer({ id: 'donation-receipt-title', title: (fresh ? 'Receipt given: ' : 'Receipt ') + plainNumber(r.number), subtitle: r.number, close: donationsUrl,
    body: work(workCols(left, right) + fold('Fix a mistake', extra.corrections ?? '', 'data-receipt-fix')) });
}
export function receiptPrintPage(r: DonationReceipt, donor: DonorDetail | null, printedBy: string, printedAt: string, copy = 1) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Donation receipt ${e(r.number)} · mytemple</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-donation-print="${e(r.number)}">` +
    `<div class="toolbar"><p>Donation receipt for a regular A4 printer, or Save as PDF. No thermal or physical printer integration is needed.</p><button type="button" data-a4-print>Print donation receipt (A4)</button><a href="${e(donationsUrl)}">Back to donations</a></div>` +
    `<main class="sheet">${stateHeader}<header><div><p class="temple">${e(r.templeName)}</p><p class="code">Registry code ${e(r.registryCode)}</p></div><div class="title"><h1>Donation receipt${copy > 1 ? ' — DUPLICATE' : ''}</h1><p class="number">${e(r.number)}</p></div></header>` +
    `<section class="details"><dl><dt>Received from</dt><dd>${donor ? e(donor.name) : r.donorKind === 'anonymous' ? 'Anonymous donor' : e(r.donorDisplay)}</dd>` +
    `<dt>Fund</dt><dd>${e(r.fund.name)}</dd><dt>Amount</dt><dd class="total">${rupees(r.amountMinor)}</dd><dt>Payment</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ' + e(r.paymentReference) : ''}</dd>` +
    `<dt>Issued</dt><dd>${e(ist(r.issuedAt))} · counter ${e(r.counter)}</dd></dl></section>` +
    (copy > 1 ? `<p class="sample" data-duplicate-print>DUPLICATE · COPY ${copy} · the original was printed earlier · NOT A NEW RECEIPT · NO NEW PAYMENT</p>` : '') +
    (r.status === 'voided' ? `<p class="sample" data-voided-print>VOIDED${r.replacedBy ? ' · REPLACED BY ' + e(r.replacedBy.number) : ''} · NOT VALID AS A RECEIPT</p>` : '') +
    (r.replaces ? `<p class="note">Replaces voided receipt ${e(r.replaces.number)}.</p>` : '') +
    (r.image ? `<figure class="photo"><img src="/temple/donations/receipts/${encodeURIComponent(r.id)}/image?v=${r.image.version}" alt="Photo attached to receipt ${e(r.number)}"><figcaption>Receipt photo, version ${r.image.version}</figcaption></figure>` : '') +
    (r.verifyRef ? `<p class="note" data-verify-ref>To check this receipt, open <b>${e(receiptVerifyUrl(r.verifyRef))}</b> on the temple website.</p>` : '') +
    `<p class="refunded" data-no-admission>This is a donation receipt. It confers no darshan, seva or any other admission.</p>` +
    `${a4Foot(true)}<footer><p>Printed ${e(ist(printedAt))} by ${e(printedBy)} · mytemple fund collection · synthetic local build</p></footer></main><script src="/staff/receipt-a4.js"></script></body></html>`;
}

// ---------------- Reconciliation ----------------
type Reconciliation = Awaited<ReturnType<ReturnType<typeof makeFunds>['reconciliation']>>;
type HundiSummary = Awaited<ReturnType<ReturnType<typeof makeHundi>['summary']>>;
const statusChip = (s: Remittance['status']) => s === 'matched' ? chip('Matches', 'ok') : s === 'variance_accepted' ? chip('Difference accepted', 'warn') : s === 'variance_review' ? chip('Difference being checked', 'danger') : chip('Sent back', 'neutral');
export function reconcilePage(report: Reconciliation, hundi: HundiSummary, templeName: string, extra = '', people: People = {}, viewer: { login?: string } = {}) {
  const range = `<form class="filters filters-inline" method="get" action="${reconcileUrl}"><label>From (IST) <input type="date" name="from" value="${e(report.from)}"></label><label>To (IST) <input type="date" name="to" value="${e(report.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const g = (title: string, rows: Reconciliation['byFund'], head: string[], split = (k: string) => [k]) => `<h4>${e(title)}</h4>` + table({ caption: title, head: [...head, 'Receipts', 'Amount', 'Banked'],
    rows: rows.map(r => [...split(r.key).map(x => e(modeLabel[x] ?? nameOf(people, x))), String(r.count), rupees(r.amountMinor), rupees(r.reconciledMinor)]), numeric: [head.length, head.length + 1, head.length + 2], empty: 'None.' });
  const cashLike = ['cash', 'cheque', 'demand_draft'];
  const groupOf = (list: DonationReceipt[], title: string, hint: string) => list.length ? `<li class="fund-remit-group"><b>${e(title)}, ${money(list.reduce((n, r) => n + r.amountMinor, 0))}</b><small>${e(hint)}</small><ul class="links">` +
    list.map(r => `<li><label class="check work-tick"><input type="checkbox" name="receipts[]" value="${e(r.id)}" data-remit-receipt="${e(r.number)}" data-paise="${r.amountMinor}"><span><b>${e(plainNumber(r.number))}</b><small>${e(modeLabel[r.mode])}, ${e(r.fund.name)}, ${e(r.businessDay)}</small></span><strong>${money(r.amountMinor)}</strong></label></li>`).join('') + '</ul></li>' : '';
  const cash = report.unremitted.filter(r => cashLike.includes(r.mode)), online = report.unremitted.filter(r => !cashLike.includes(r.mode));
  const unbanked = report.unremitted.reduce((n, r) => n + r.amountMinor, 0);
  const deciderCards = peopleCards(people, deciders(people), 'If the amounts differ, this person decides', [], 2);
  const record = report.canRecord && report.module.state === 'active' && report.unremitted.length ? form('/v1/funds/remittances', 'remittance-record',
    `<div class="work-a"><fieldset><legend>Tick the receipts in this deposit</legend><ul class="links fund-remit" data-unremitted>${groupOf(cash, 'Cash, cheques and demand drafts', 'These go in a bank deposit.')}${groupOf(online, 'UPI, card and transfers', 'These arrive as a settlement.')}</ul></fieldset>` +
    `<p class="work-ticked" data-ticked-total aria-live="polite" hidden><span></span><strong class="work-big"></strong></p></div><div class="work-b">` +
    select('kind', 'What is it?', [['bank_deposit', 'Cash, cheque or draft deposit'], ['settlement', 'UPI, card or transfer settlement']]) +
    `<label>Deposit slip or settlement number <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="As printed on the slip or bank statement"></label>` +
    `<div class="work-pair"><label>Date it reached the bank <input type="date" name="depositedOn" required value="${e(report.to)}"></label><label>Amount in the bank (₹) <input name="amount" inputmode="decimal" required placeholder="For example: 1502"></label></div>` +
    '<p class="work-match" data-ticked-match role="status"></p><p class="work-note">Each receipt can be in one deposit only. If the amount is different, the deposit waits for the person named below.</p></div>', 'Save the deposit') : '';
  const review = report.remittances.filter(r => r.status === 'variance_review');
  const remRows = report.remittances.map(r => [`<a data-opens-drawer href="${e(remittanceUrl(r.id))}" data-remittance="${e(r.reference)}">${e(r.reference)}</a>`, e(r.kind === 'bank_deposit' ? 'Bank deposit' : 'Settlement'), e(r.depositedOn),
    rupees(r.amountMinor), rupees(r.receiptsTotalMinor), `<span data-variance="${r.varianceMinor}">${rupees(r.varianceMinor)}</span>`, statusChip(r.status)]);
  const remTable = table({ caption: 'Remittances', head: ['Slip or settlement', 'Kind', 'Date', 'Amount', 'Receipts', 'Difference', 'Status'], rows: remRows, numeric: [3, 4, 5], empty: 'No bank deposits recorded yet.', attrs: 'data-remittances' });
  const hundiRows = hundi.openings.map(o => [`<a href="${e(openingUrl(o.id))}">${e(shortNumber(o.number))}</a>`, e(o.boxCode), e(openingStatus[o.status]), o.count ? rupees(effectiveTotal(o)) : '—',
    o.remittance ? rupees(o.remittance.amountMinor) : '—', o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  const others = review.filter(r => r.createdBy !== viewer.login);
  const queue = report.canReview && !report.canRecord ? workQueue(things(others.length, 'deposit needs', 'deposits need'), others.map(r => ({ title: r.varianceMinor < 0 ? `${money(-r.varianceMinor)} less in the bank` : `${money(r.varianceMinor)} more in the bank`, note: 'Slip ' + r.reference, href: remittanceUrl(r.id) })))
    : workQueue(report.unremitted.length ? `${report.unremitted.length} receipt${report.unremitted.length === 1 ? '' : 's'} to bank, ${money(unbanked)}` : 'All receipts are banked', report.remittances.map(r => ({ title: money(r.amountMinor), note: `Slip ${r.reference}, ${r.status === 'matched' ? 'matches' : r.status === 'variance_review' ? 'being checked' : r.status === 'variance_accepted' ? 'difference accepted' : 'sent back'}`, href: remittanceUrl(r.id) })), 5, true);
  const card = report.module.state !== 'active' ? '' : report.canRecord
    ? jobCard({ kicker: 'Accounts · bank the money', eyebrow: report.unremitted.length ? 'Your turn' : 'All banked', title: report.unremitted.length ? `Bank ${report.unremitted.length} donation${report.unremitted.length === 1 ? '' : 's'}` : 'Every receipt is in a bank deposit',
        lead: report.unremitted.length ? `<strong>${money(unbanked)}</strong> is not banked yet. Take the money to the bank, then save the slip here.` : 'Nothing is waiting to be banked. New receipts from the counter appear here.',
        act: record || undefined, people: report.unremitted.length ? deciderCards : '', help: needHelp(people, ['finance-approver', 'executive-officer'], 'if the bank amount does not match the receipts or a receipt is missing.') })
    : report.canReview ? jobCard({ kicker: 'Accounts · decisions', eyebrow: review.length ? 'Needs your decision' : 'Nothing waiting', title: review.length ? `${review.length} deposit${review.length === 1 ? '' : 's'} with a difference` : 'No deposit is waiting for you',
        lead: review.length ? 'Open each one, check the slip against the receipts, then accept the difference or send it back.' : 'Deposits whose amount matches the receipts close by themselves. A difference comes to you here.',
        act: review.length ? `<ul class="fund-rows">${review.map(r => `<li><a data-opens-drawer href="${e(remittanceUrl(r.id))}"><b>${e(r.reference)}</b><span>Difference ${rupees(r.varianceMinor)}</span><small>Recorded by ${e(nameOf(people, r.createdBy))}</small></a></li>`).join('')}</ul>` : undefined,
        people: peopleCards(people, ['accountant'], 'Who records deposits'), help: needHelp(people, ['accountant', 'executive-officer'], 'if a slip is missing or unreadable.') }) : '';
  const totals = `<dl class="settlement-totals" data-reconcile-totals data-total="${report.total}" data-reconciled="${report.reconciled}" data-in-review="${report.inReview}" data-open="${report.open}"><dt>Donations</dt><dd>${rupees(report.total)}</dd><dt>Banked</dt><dd>${rupees(report.reconciled)}</dd>` +
    `<dt>Being checked</dt><dd>${rupees(report.inReview)}</dd><dt>Not banked yet</dt><dd>${rupees(report.open)}</dd></dl>` +
    `<p data-reconcile-check="${report.balanced ? 'balanced' : 'mismatch'}">${report.balanced ? 'Every receipt is banked, being checked or not banked yet: nothing is missing.' : 'Some receipts do not add up. Tell the finance approver.'}</p>`;
  return drawer({ id: 'page-title', title: 'Bank deposits', subtitle: `${templeName} · ${report.from}${report.to !== report.from ? ' to ' + report.to : ''}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: queue + moduleBanner(report.module.state) + card + `<div class="fund-list"><h3>Deposits and settlements</h3>${totals}${remTable}</div>` +
      moreDetails(range + extra + `<h4>Reports</h4>` + g('By day, counter and shift', report.byDayCounterShift, ['Day', 'Counter', 'Shift'], k => k.split('|')) + g('By counter worker', report.byCashier, ['Counter worker']) + g('By fund', report.byFund, ['Fund']) + g('By payment', report.byMode, ['Paid by']) +
        `<h4>Hundi (box money, kept apart from donation receipts)</h4><dl class="settlement-totals" data-hundi-totals data-counted="${hundi.countedMinor}" data-remitted="${hundi.remittedMinor}"><dt>Counted</dt><dd>${rupees(hundi.countedMinor)}</dd><dt>Banked</dt><dd>${rupees(hundi.remittedMinor)}</dd><dt>Difference</dt><dd>${rupees(hundi.varianceMinor)}</dd></dl>` +
        table({ caption: 'Hundi openings', head: ['Count', 'Box', 'Status', 'Counted', 'Deposited', 'Difference'], rows: hundiRows, numeric: [3, 4, 5], empty: 'No hundi counts in this range.' }), 'More details: other days, reports, hundi totals, alerts') });
}
export function remittanceDrawer(r: Remittance, receipts: DonationReceipt[], canReview: boolean, personId: string, people: People = {}) {
  const own = r.createdBy === personId;
  const decide = r.status === 'variance_review' && canReview && !own;
  const gap = r.varianceMinor < 0 ? `${money(-r.varianceMinor)} less` : `${money(r.varianceMinor)} more`;
  const decision = r.status !== 'variance_review' ? `<p>${r.status === 'matched' ? 'The bank amount matches the receipts. Nothing more to do.' : r.status === 'variance_accepted' ? 'The difference was accepted. Nothing more to do.' : 'This deposit was sent back. Its receipts must be banked again.'}</p>` : decide
    ? `<div class="path-act decide-act">` +
      form('/v1/funds/remittances/review', 'remittance-accept', hidden('remittance', r.id) + hidden('decision', 'accept') + '<label>Your reason <input name="reason" minlength="5" maxlength="300" required placeholder="For example: bank refused one torn ₹50 note"></label>', 'Accept the difference') +
      `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/funds/remittances/review', 'remittance-reject', hidden('remittance', r.id) + hidden('decision', 'reject') + '<label>What is wrong? <input name="reason" minlength="5" maxlength="300" required placeholder="Tell the person who recorded it what to fix"></label>', 'Send back, bank the receipts again', true)}</details></div><p class="work-note">The reason is saved with your decision. Accepting marks every receipt in it as banked.</p>`
    : `${own ? '<p data-own-remittance>You recorded this deposit, so someone else must decide the difference.</p>' : '<p>Waiting for a decision on the difference.</p>'}${peopleCards(people, deciders(people), 'Waiting for', [r.createdBy])}<p class="path-wait"><b>While you wait</b> Keep the deposit slip ready; they may call to check it.</p>`;
  const recorder = decide ? Object.entries(people).flatMap(([role, list]) => list.filter(p => p.login === r.createdBy).map(() => role))[0] : undefined;
  return drawer({ id: 'remittance-title', title: decide ? `Accept ${gap} in the bank?` : 'Slip ' + r.reference, subtitle: `${decide ? 'Slip ' + r.reference + ', ' : ''}${r.kind === 'bank_deposit' ? 'bank deposit' : 'settlement'}, ${r.depositedOn}`, close: reconcileUrl,
    body: work(workCols(`<dl data-remittance-status="${r.status}"><dt>Receipts</dt><dd>${money(r.receiptsTotalMinor)}</dd><dt>In the bank</dt><dd>${money(r.amountMinor)}</dd><dt>Difference</dt><dd><strong>${r.varianceMinor ? gap : 'None'}</strong></dd>` +
      `<dt>Status</dt><dd>${statusChip(r.status)}</dd><dt>Recorded</dt><dd>${e(ist(r.createdAt))} by ${e(nameOf(people, r.createdBy))}</dd>${r.review ? `<dt>Decision</dt><dd>${e(r.review.decision === 'accept' ? 'Accepted' : 'Sent back')}: ${e(r.review.reason)}, ${e(ist(r.review.at))}</dd>` : ''}</dl>` +
      (recorder ? peopleCards({ [recorder]: people[recorder]!.filter(p => p.login === r.createdBy) }, [recorder], 'Recorded the deposit') : '') +
      `<h3>${receipts.length} receipt${receipts.length === 1 ? '' : 's'} in this deposit</h3><ul class="work-lines">${receipts.map(x => `<li><span>${e(x.number)}<small>${e(modeLabel[x.mode])}${x.replacedBy ? ', replaced by ' + e(x.replacedBy.number) : ''}</small></span><strong>${money(x.amountMinor)}</strong></li>`).join('')}</ul>` +
      (r.adjustments?.length ? `<h3>Money that came back after this deposit</h3><ul data-remittance-adjustments>${r.adjustments.map(x => `<li>${e(x.receiptNumber.split('/').pop() ?? x.receiptNumber)}: ${e(rupees(x.amountMinor))} (${e(x.type.replace('_', ' '))}, reference ${e(x.reference)}), ${e(ist(x.at))}. The deposit itself is unchanged.</li>`).join('')}</ul>` : '') +
      (r.substitutions?.length ? `<h3>Corrected receipts</h3><ul data-substitutions>${r.substitutions.map(x => `<li>${e(x.fromNumber)} → ${e(x.toNumber)}, ${e(ist(x.at))}</li>`).join('')}</ul>` : ''), decision)) });
}

// ---------------- Hundi ----------------
const problemWords: Record<string, string> = { seal_discrepancy: 'Broken or different seal', witness_dispute: 'The witness does not agree', remittance_variance: 'The bank amount is different' };
type HundiOverview = Awaited<ReturnType<ReturnType<typeof makeHundi>['overview']>>;
const openingStatus: Record<HundiOpening['status'], string> = { counting: 'Being counted', awaiting_witness: 'Waiting for a witness', ready: 'Witnessed, needs a new seal', finalized: 'Closed, not banked yet', remitted: 'Banked' };
// Who acts next on a count, by its status: a witness, the counter (reseal), the accountant (bank it), nobody (banked).
const nextOnCount = (o: HundiOpening, people: People = {}): { roles: string[]; text: string } => o.status === 'counting' ? { roles: ['hundi-counter'], text: o.draft ? money(o.draft.totalMinor) + ' so far, saved ' + time(o.draft.savedAt) : 'Being counted' }
  : o.status === 'awaiting_witness' ? { roles: witnessesAt(people), text: 'Waiting for a witness' } : o.status === 'ready' ? { roles: ['hundi-counter'], text: 'Witnessed · reseal the box' }
  : o.status === 'finalized' ? { roles: bankersAt(people), text: people.accountant?.length || people['hundi-administrator']?.length ? 'Counted · waiting to be banked' : 'Counted · waiting to be banked. Nobody can bank it yet: the Executive Officer adds an accountant under Users and roles' } : { roles: [], text: 'Banked' };
export function hundiPage(view: HundiOverview, templeName: string, extra = '', guidance?: string, people: People = {}, viewer: { witness?: boolean; review?: boolean; bank?: boolean; audit?: boolean } = {}, schedule = '') {
  const active = view.moduleState === 'active';
  const counter = view.canRecord && active;
  const actions = counter ? `<a class="button btn-secondary" data-opens-drawer href="${newBoxUrl}">Register box</a>` : '';
  const live = view.boxes.filter(b => b.status !== 'retired');
  const openingOf = (id?: string) => id ? view.openings.find(o => o.id === id) : undefined;
  const boxCard = (b: HundiOverview['boxes'][number]) => {
    const o = openingOf(b.openOpeningId);
    const next = o ? nextOnCount(o, people) : null;
    const button = b.status === 'retired' ? '<span class="chip chip-neutral">No longer used</span>'
      : o ? `<a class="button${o.status === 'awaiting_witness' && !counter ? '' : o.status === 'awaiting_witness' ? ' btn-secondary' : ''}" href="${e(openingUrl(o.id))}" data-opens-drawer>${o.status === 'counting' ? 'Continue the count' : o.status === 'awaiting_witness' ? 'See the count' : o.status === 'ready' ? 'Reseal the box' : 'See the count'}</a>`
      : counter ? `<a class="button" data-opens-drawer href="${e(openBoxUrl(b.id))}" data-open-box="${e(b.code)}">Open box</a>` : chip('Sealed', 'ok');
    return `<li class="fund-box" data-box="${e(b.code)}"><div><b>Box ${e(b.code)}</b><small>${e(b.location)} · ${e(b.fund.name)}</small><small>Seal on record: <span data-seal="${e(b.seal.number)}">${e(b.seal.number)}</span></small>` +
      (next ? `<span class="fund-box-state">${e(next.text)}</span>` : '<span class="fund-box-state">Sealed</span>') + `</div><div class="fund-box-act">${button}` +
      (counter && b.status !== 'retired' ? `<a class="fund-quiet" data-opens-drawer href="/temple/hundi/boxes/${encodeURIComponent(b.id)}/edit" data-edit-box="${e(b.code)}">Change box details</a>` : '') + '</div></li>';
  };
  // What this person can do next, first in line: decide a problem, sign as witness, reseal or carry on counting, bank, then open a sealed box.
  const mine: QueueItem[] = !active ? [] : [
    ...view.openings.filter(o => viewer.review && o.exceptions.some(x => x.status === 'open') && o.preparedBy !== view.personId).map(o => ({ title: 'Decide: box ' + o.boxCode, note: problemWords[o.exceptions.find(x => x.status === 'open')!.kind] ?? 'A problem', href: openingUrl(o.id) })),
    ...view.openings.filter(o => viewer.witness && o.status === 'awaiting_witness' && ![o.preparedBy, o.count?.countedBy].includes(view.personId) && !o.exceptions.some(x => x.status === 'open' && x.kind === 'witness_dispute')).map(o => ({ title: 'Witness box ' + o.boxCode, note: money(effectiveTotal(o)), href: openingUrl(o.id) })),
    ...(counter ? [...view.openings.filter(o => o.status === 'ready').map(o => ({ title: 'Reseal box ' + o.boxCode, note: money(effectiveTotal(o)) + ', witnessed', href: openingUrl(o.id) })),
      ...view.openings.filter(o => o.status === 'counting').map(o => ({ title: 'Count box ' + o.boxCode, note: nextOnCount(o).text, href: openingUrl(o.id) }))] : []),
    ...view.openings.filter(o => viewer.bank && o.status === 'finalized' && !o.remittance).map(o => ({ title: 'Bank box ' + o.boxCode, note: money(effectiveTotal(o)), href: openingUrl(o.id) })),
    ...(counter ? live.filter(b => !b.openOpeningId).map(b => ({ title: 'Open box ' + b.code, note: 'Seal ' + b.seal.number, href: openBoxUrl(b.id) })) : []),
  ];
  const waiting = view.openings.filter(o => o.status !== 'remitted' && o.status !== 'counting');
  const waitRows = waiting.map(o => { const n = nextOnCount(o, people); const who = n.roles.flatMap(r => (people[r] ?? []).filter(p => !p.you && !(o.status === 'awaiting_witness' && [o.preparedBy, ...(o.count ? [o.count.countedBy] : [])].some(id => id === p.login || id === p.personId))).map(p => p.name));
    return `<li><a data-opens-drawer href="${e(openingUrl(o.id))}"><b>Box ${e(o.boxCode)}${o.count ? ', ' + money(effectiveTotal(o)) : ''}</b><span>${e(n.text)}</span><small>${who.length ? 'Who can do it: ' + e([...new Set(who)].slice(0, 3).join(', ')) : e(n.roles.map(r => roleLabel(r)).join(' or '))}</small></a></li>`; }).join('');
  const awaiting = view.valuables.filter(v => v.status === 'awaiting_custody');
  const custody = awaiting.map(v => `<li class="work-item work" data-work data-valuable="${e(v.id)}"><div><h3>${e(v.description)}</h3><p>${v.quantity} ${e((categoryWords[v.category] ?? v.category.replace(/_/g, ' ')).toLowerCase())}${v.weightMilligrams !== undefined ? ', ' + String(v.weightMilligrams / 1000) + ' g' : ''}, from box ${e(v.boxCode)}, count ${e(shortNumber(v.openingNumber))}</p></div>` +
    (view.canCustody ? form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + '<label>Page or number in the valuables register <input name="registerRef" required maxlength="64"></label>', 'I have taken it') : '') + '</li>').join('');
  const card = !active ? '' : counter
    ? jobCard({ kicker: 'Hundi', eyebrow: 'Your turn', title: live.length ? 'Count a hundi box' : 'Register your first box',
        lead: live.length ? 'Pick the box, check its seal, count with a witness beside you, then put a new seal on it.' : 'Write down the box’s place, its fund and the seal number on it. You count it later.',
        act: live.length ? `<ul class="fund-boxes" data-hundi-boxes>${view.boxes.map(boxCard).join('')}</ul>` : `<a class="button path-action" data-opens-drawer href="${newBoxUrl}">Register a box →</a>`,
        people: live.length ? peopleCards(people, witnessesAt(people), 'Who can witness a count (never the person counting)', [view.personId], 4) : '',
        help: needHelp(people, ['executive-officer', 'accountant'], 'if a seal is broken, the numbers do not match, or nobody can witness.') })
    : jobCard({ kicker: 'Hundi', title: 'Hundi boxes and counts', lead: 'Boxes are counted by the hundi counter with a witness. Open a count to see it or to sign as witness.',
        act: live.length ? `<ul class="fund-boxes" data-hundi-boxes>${view.boxes.map(boxCard).join('')}</ul>` : '<p>No boxes registered yet.</p>',
        people: peopleCards(people, ['hundi-counter'], 'Who counts the hundi'), help: needHelp(people, ['hundi-counter', 'executive-officer'], 'if a count is stuck.') });
  const waitList = waiting.length ? `<div class="fund-list"><h3>Counts waiting on someone</h3><ul class="fund-rows">${waitRows}</ul></div>` : '';
  const custodyBlock = awaiting.length ? `<div class="fund-list" id="custody"><h3>Gold, silver and other items waiting for a custodian</h3><ul data-valuables>${custody}</ul>${!view.canCustody ? peopleCards(people, custodians(people), 'Who takes them into custody') : ''}</div>` : '';
  const openings = view.openings.map(o => [`<a data-opens-drawer href="${e(openingUrl(o.id))}" data-opening="${e(o.number)}">${e(viewer.audit ? o.number : shortNumber(o.number))}</a>`, e(o.boxCode), e(ist(o.openedAt)),
    `<span data-opening-status="${o.status}">${chip(openingStatus[o.status], o.status === 'remitted' ? 'ok' : o.status === 'awaiting_witness' ? 'warn' : 'neutral')}</span>`, o.count ? rupees(effectiveTotal(o)) : '—', `${o.witnesses.length}/${view.policy.hundi.witnessesRequired}`,
    String(o.exceptions.filter(x => x.status === 'open').length), o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  return drawer({ id: 'page-title', title: 'Hundi', subtitle: templeName + ' · offering boxes', close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: (active ? workQueue(things(mine.length, 'box needs', 'boxes need'), mine) : guidance ?? moduleBanner(view.moduleState)) + card + (active ? schedule : '') + waitList + custodyBlock +
      moreDetails(extra + countLinks('Hundi activity', [[live.length, 'Boxes in use', 'boxes'], [view.openings.filter(o => o.status === 'awaiting_witness').length, 'Waiting for a witness', 'openings'],
          [view.openings.filter(o => o.status === 'finalized').length, 'Waiting to be banked', 'openings'], [awaiting.length, 'Finds to take into custody', 'custody']]) +
        `<p class="note">Hundi money is anonymous: no donor receipt is given and its totals are kept apart from donation receipts. Every count needs ${view.policy.hundi.witnessesRequired} witness${view.policy.hundi.witnessesRequired > 1 ? 'es' : ''} who did not count it, before the box is resealed. Rules version ${e(view.policy.version)}.</p>` +
        `<h4 id="openings">All counts</h4>` + table({ caption: 'Hundi openings', head: ['Count', 'Box', 'Opened', 'Status', 'Counted', 'Witnesses', 'Open problems', 'Bank difference'], rows: openings, numeric: [4, 7], empty: 'No counts yet.', attrs: 'data-hundi-openings' }) +
        `<p><a href="/temple/hundi/valuables" data-valuables-link>Open the valuables register</a> (custody history, transfers, valuation, checks, disposal).</p>`, 'More details: all counts, alerts, rules, valuables register') });
}
export function newBoxDrawer(policy: FundPolicy) {
  return drawer({ id: 'box-new-title', title: 'Register a new box', subtitle: 'Do this once for each hundi', close: hundiUrl,
    body: work(form('/v1/hundi/boxes', 'box-register', `<div class="work-a"><label>Box name or number <input name="code" required maxlength="20" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,19}" autocomplete="off" placeholder="Letters, numbers and hyphens"></label>` +
      `<label>Where is it? <input name="location" required maxlength="120" placeholder="For example: main shrine, left side"></label></div><div class="work-b">` + select('fund', 'Money goes to', policy.funds.map(f => [f.id, f.name])) +
      `<label>Number on the seal <input name="seal" required maxlength="40" autocomplete="off" spellcheck="false"></label></div>`, 'Save the box')) });
}
const countSteps = (current: number) => stageStrip(['Open', 'Count', 'Witness', 'Reseal', 'Bank'], current, 'Where this count is');
export function openBoxDrawer(box: { id: string; code: string; seal: { number: string; appliedAt: string } }, early?: { dueOn: string }) {
  return drawer({ id: 'box-open-title', title: 'Open box ' + box.code, subtitle: 'Check the seal before you break it, with your witness beside you', close: hundiUrl,
    body: work(countSteps(0) + form('/v1/hundi/openings', 'box-open', hidden('box', box.id) + hidden('requestKey', 'hun-' + key()) +
        `<div class="work-a"><p>Seal on record: <strong data-expected-seal>${e(box.seal.number)}</strong>, put on ${e(ist(box.seal.appliedAt))}</p><label class="work-amount">Number on the seal you found <input name="sealFound" required maxlength="40" autocomplete="off" spellcheck="false"></label>` +
        `<fieldset class="yes-no"><legend>Is the seal whole?</legend><label><input type="radio" name="sealIntact" value="yes" checked> Yes, whole</label><label><input type="radio" name="sealIntact" value="no"> No, broken</label></fieldset>` +
        `<label>What did you see? (needed if something is wrong) <input name="note" maxlength="300"></label>` +
        (early ? `<div class="note" data-early-opening><p><b>This box is not due until ${e(early.dueOn)}.</b> You may still open it early if there is a reason. The Executive Officer will see the reason.</p><label>Why open it early? <input name="earlyReason" required minlength="5" maxlength="250" autocomplete="off"></label></div>` : '') + `</div>` +
        `<div class="work-b"><div class="hundi-photo-pick" data-open-photo><p><b>Photo of the seal (optional)</b><span>Most useful when the seal looks wrong. JPEG or PNG, up to 5 MB.</span></p>` +
        `<label class="btn btn-secondary file-pick">Take or choose a photo<input type="file" accept="image/jpeg,image/png,image/*" capture="environment" data-open-photo-file></label>` +
        `<p class="hundi-photo-chosen" data-open-photo-name aria-live="polite"></p></div>` +
        `<p class="note">If the seal is broken or the number is different, someone else must decide before the box can be closed. You can still count.</p></div>`, 'Open and start counting')) });
}
const categoryWords: Record<string, string> = { gold: 'Gold', silver: 'Silver', jewellery: 'Jewellery', foreign_currency: 'Foreign money', cheque_or_instrument: 'Cheque or draft', other: 'Other' };
type OpeningView = Awaited<ReturnType<ReturnType<typeof makeHundi>['opening']>>;
export function openingDrawer(view: OpeningView, stepUp?: { fresh: boolean; verifiedAt?: string }, extra = '', people: People = {}, photo = '') {
  const o = view.opening, c = view.can, p = view.policy;
  const busy = [o.preparedBy, ...(o.count ? [o.count.countedBy] : [])];
  const reason = (ph: string) => `<label>Your reason <input name="reason" minlength="5" maxlength="300" required placeholder="${ph}"></label>`;
  type Problem = HundiOpening['exceptions'][number];
  const of = (x: Problem, decision: string) => hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', decision);
  const acceptIt = (x: Problem, label: string, ph: string, second = false) => form('/v1/hundi/exceptions/review', 'exception-accept', of(x, 'accept') + reason(ph), label, second);
  const recountIt = (x: Problem, label: string, ph: string) => form('/v1/hundi/exceptions/review', 'exception-recount', of(x, 'recount') + reason(ph), label);
  const rejectIt = (x: Problem, label: string, ph: string) => form('/v1/hundi/exceptions/review', 'exception-reject', of(x, 'reject') + reason(ph), label, true);
  const back = (label: string, body: string) => `<details class="decide-back"><summary>${label}</summary>${body}</details>`;
  const exc = o.exceptions.map(x => `<li class="work-item work" data-work data-exception="${x.kind}" data-exception-status="${x.status}"><h3>${e(problemWords[x.kind] ?? x.kind.replaceAll('_', ' '))}</h3><p>${e(x.detail)}` +
    `${x.evidenceRefs?.length ? ', evidence ' + x.evidenceRefs.map(e).join(', ') : ''}</p>${x.status === 'open' ? '' : `<p class="work-state">${chip(x.status === 'accepted' ? 'Accepted' : x.status.replaceAll('_', ' '), 'neutral')}${x.decisionReason ? ' ' + e(x.decisionReason) : ''}</p>`}` +
    (x.status === 'open' && c.review ? `<div class="decide-act">` + (x.kind === 'seal_discrepancy'
      ? acceptIt(x, 'Accept it and let them close the box', 'For example: checked the photo')
      : x.kind === 'witness_dispute'
        ? recountIt(x, 'Ask for a new count', 'For example: the photo shows one note less') + back('Accept the first count instead', acceptIt(x, 'Accept the first count', 'For example: checked the photo', true))
        : acceptIt(x, 'Accept the difference', 'For example: bank refused one torn ₹50 note') + back('Send it back instead', rejectIt(x, 'Send back, enter the deposit again', 'Tell them what to fix'))) + '</div><p class="work-note">The reason is saved with your decision.</p>'
      : x.status === 'open' ? c.self ? '<p>You worked on this count, so someone else decides.</p>' + peopleCards(people, deciders(people), 'Waiting for', busy, 2) : peopleCards(people, deciders(people), 'Waiting for', busy, 2) : '') + '</li>').join('');
  // The count (like the paper hundi sheet): pieces of each note and coin, the amount of each row, notes and coins totals, the grand total and
  // the amount in words, added up in the browser as pieces are typed (the server computes the count it records). Save draft keeps the
  // pieces typed so far on the opening, and they are filled in again when the drawer is opened.
  const draft = o.status === 'counting' ? o.draft : undefined;
  const piecesTable = (kind: 'n' | 'c', title: string) => `<div class="hundi-count-col"><table data-denominations="${kind === 'n' ? 'notes' : 'coins'}"><caption>${title}</caption><thead><tr><th scope="col">${kind === 'n' ? 'Note' : 'Coin'}</th><th scope="col">Pieces</th><th scope="col" class="num">Amount</th></tr></thead><tbody>` +
    denominations.filter(d => d.key.startsWith(kind)).map(d => { const n = draft?.lines[d.key]; return `<tr><th scope="row">${e(d.label.replace(/ (note|coin)$/, ''))}</th><td><input name="lines.${d.key}" inputmode="numeric" pattern="\\d{0,7}" size="7" aria-label="${e(d.label)} pieces" data-paise="${d.paise}" data-keypad="pieces" placeholder="0"${n ? ` value="${n}"` : ''}></td><td class="num" data-line-amount>${money((n ?? 0) * d.paise)}</td></tr>`; }).join('') +
    `</tbody><tfoot><tr><th scope="row" colspan="2">${title} total</th><td class="num" data-${kind === 'n' ? 'notes' : 'coins'}-total><strong>₹0.00</strong></td></tr></tfoot></table></div>`;
  const findRow = (i: number) => { const f = draft?.finds[i - 1]; return `<fieldset class="work-find"><legend>Item ${i}</legend>` + select(`finds.${i}.category`, 'What is it?', [['', 'None'], ...findCategories.map(x => [x, categoryWords[x] ?? x.replaceAll('_', ' ')] as [string, string])], false, f?.category) +
    `<label>Describe it <input name="finds.${i}.description" maxlength="160" value="${e(f?.description ?? '')}"></label><div class="work-pair"><label>How many <input name="finds.${i}.quantity" inputmode="numeric" maxlength="4" value="${f ? f.quantity : ''}"></label>` +
    `<label>Weight in grams (optional) <input name="finds.${i}.weightGrams" inputmode="decimal" maxlength="10" value="${f?.weightMilligrams !== undefined ? String(f.weightMilligrams / 1000) : ''}"></label></div><label>Photo number (optional) <input name="finds.${i}.evidenceRef" maxlength="64" value="${e(f?.evidenceRef ?? '')}"></label></fieldset>`; };
  const draftNote = draft ? `<div class="fund-draft" data-count-draft="${e(draft.savedAt)}"><p><b>Saved</b> ${e(ist(draft.savedAt))} by ${e(nameOf(people, draft.savedBy))}. Carry on where you stopped.</p></div>` : '';
  const countForm = o.status === 'counting' && c.count ? draftNote + form('/v1/hundi/openings/count', 'hundi-count', hidden('opening', o.id) +
    `<div class="work-a"><div class="hundi-count-grid">${piecesTable('n', 'Notes')}${piecesTable('c', 'Coins')}</div></div>` +
    '<div class="work-b"><div data-count-pad></div><div class="fund-running hundi-grand" data-count-running aria-live="polite"><span>Box total</span> <strong>₹0.00</strong><span data-count-words></span></div></div>' +
    `<div class="work-wide"><details class="work-fold fund-finds"${draft?.finds.length ? ' open' : ''}><summary>Add gold, silver or other items</summary><div class="work-fold-body"><div class="work-finds">${[1, 2].map(findRow).join('')}</div></div></details>` +
    (photo ? `<details class="work-fold"><summary>Photo of the count (optional)</summary><div class="work-fold-body">${photo}</div></details>` : '') + '</div>' +
    '', 'Send the count to the witness').replace('<p role="alert" data-form-error>',
    // After the main button, so Enter in a pieces box still sends the count only when the person means it (the footer shows both).
    '<button type="submit" class="btn-secondary" name="intent" value="draft" formnovalidate data-footer-extra data-save-draft>Save and finish later</button><p role="alert" data-form-error>') : '';
  const lines = o.count ? Object.entries(o.count.lines).map(([k, n]) => { const d = denominations.find(x => x.key === k)!; return [e(d.label), String(n), money(n * d.paise)]; }) : [];
  const countSummary = o.count ? `<h3>${e(nameOf(people, o.count.countedBy))} counted</h3><p class="work-big" data-count-total="${o.count.totalMinor}">${money(o.count.totalMinor)}</p>` +
    table({ caption: 'Count', head: ['Note or coin', 'How many', 'Value'], rows: lines, numeric: [1, 2], empty: 'No money in the box.' }) : '';
  const finds = o.count?.finds.length ? `<dt>Other items</dt><dd><ul data-finds>${o.count.finds.map(f => `<li>${f.quantity} ${e(f.description)}${f.weightMilligrams !== undefined ? ', ' + f.weightMilligrams / 1000 + ' g' : ''} (${e((categoryWords[f.category] ?? f.category).toLowerCase())})</li>`).join('')}</ul></dd>` : '';
  const purpose = 'hundi-witness:' + o.id;
  const earlyNote = o.early ? `<p class="note" data-early-note>Opened early, before ${e(o.early.dueOn)}: ${e(o.early.reason)}</p>` : '';
  const stepUpBox = p.hundi.witnessStepUp && stepUp && !stepUp.fresh ? `<div class="step-up" data-step-up data-purpose="${e(purpose)}" data-step-up-state="required"><p><strong>First, show your face</strong><br>Look at the camera, then turn your head slowly. Simple sign-ins used for testing skip this check.</p>` +
    `<button type="button" data-step-up-start>Start camera</button><div data-step-up-panel hidden><video data-step-up-preview playsinline muted aria-label="Live camera preview"></video><p data-step-up-instruction aria-live="polite"></p>` +
    `<button type="button" data-step-up-capture>Start camera</button></div><p role="alert" data-step-up-error></p></div>` : '';
  const witnessForm = o.status === 'awaiting_witness' && c.witness ? stepUpBox + form('/v1/hundi/openings/witness', 'hundi-witness', hidden('opening', o.id) +
    `<label class="work-amount">What total did you count? (₹) <input name="observedTotal" inputmode="decimal" autocomplete="off"></label>` +
    `<fieldset class="yes-no"><legend>Does it match the count on this screen?</legend><label><input type="radio" name="decision" value="attest" checked> Yes, I sign</label><label><input type="radio" name="decision" value="dispute"> It does not match</label></fieldset>` +
    `<label data-dispute-reason>What is different? (needed if it does not match) <input name="reason" maxlength="300" placeholder="For example: one ₹500 note less"></label>`, 'Sign as witness') : '';
  const witnesses = `<h3>Witnesses (${o.witnesses.length} of ${p.hundi.witnessesRequired})</h3>` + (o.witnesses.length ? `<ul data-witnesses>${o.witnesses.map(w => `<li>${e(nameOf(people, w.personId))}, ${e(roleLabel(w.role))}, ${e(ist(w.at))}, ${w.stepUp === 'verified' ? 'face verified' : 'development sign-in'}</li>`).join('')}</ul>` : '<p>Nobody has signed yet.</p>') +
    (o.status === 'awaiting_witness' && c.self ? '<p data-self-witness>You opened or counted this box, so someone else must witness it.</p>' : '');
  const finalize = o.status === 'ready' && c.finalize ? form('/v1/hundi/openings/finalize', 'hundi-finalize', hidden('opening', o.id) + '<label class="work-amount">Number on the new seal <input name="newSeal" required maxlength="40" autocomplete="off"></label>', 'Reseal and close the count') : '';
  const remit = o.status === 'finalized' && !o.remittance && c.remit ? form('/v1/hundi/openings/remit', 'hundi-remit', hidden('opening', o.id) +
    `<label>Slip number <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off"></label><div class="work-pair"><label>Date <input type="date" name="depositedOn" required></label>` +
    `<label>Amount in the bank (₹) <input name="amount" inputmode="decimal" required data-expected-paise="${effectiveTotal(o)}"></label></div><p class="work-match" data-amount-match role="status"></p><p class="work-note">If the amount is different, someone else must decide.</p>`, 'Save the deposit') : '';
  const remittance = o.remittance ? `<h3>In the bank</h3><dl data-hundi-remittance="${o.remittance.status}" data-variance="${o.remittance.varianceMinor}"><dt>Slip</dt><dd>${e(o.remittance.reference)}, ${e(o.remittance.depositedOn)}</dd><dt>Counted</dt><dd>${money(effectiveTotal(o))}</dd><dt>In the bank</dt><dd>${money(o.remittance.amountMinor)}</dd>` +
    `<dt>Difference</dt><dd><strong>${o.remittance.varianceMinor ? money(Math.abs(o.remittance.varianceMinor)) + (o.remittance.varianceMinor < 0 ? ' less' : ' more') : 'None'}</strong></dd><dt>Status</dt><dd>${statusChip(o.remittance.status)}</dd></dl>` : '';
  const valuables = view.valuables.length ? `<h3>Where the other items are</h3><ul>${view.valuables.map(v => `<li data-valuable-status="${v.status}">${e(v.description)}: ${v.status === 'awaiting_custody' ? 'waiting for a custodian' : v.status === 'disposed' ? 'left the temple' : 'with a custodian' + (v.custodyRef ? ' (register ' + e(v.custodyRef) + ')' : '')}</li>`).join('')}</ul>` : '';
  const mine = (o.status === 'counting' && c.count) || (o.status === 'awaiting_witness' && c.witness) || (o.status === 'ready' && c.finalize) || (o.status === 'finalized' && !o.remittance && c.remit);
  const nextRoles = o.status === 'awaiting_witness' ? witnessesAt(people) : o.status === 'finalized' ? ['accountant'] : ['hundi-counter'];
  const openProblem = o.exceptions.find(x => x.status === 'open'), deciding = !!openProblem && c.review;
  const name = e(nameOf(people, o.count?.countedBy ?? o.preparedBy));
  const turn = mine && !deciding;
  const title = deciding ? openProblem.kind === 'witness_dispute' ? 'Which count is right?' : openProblem.kind === 'seal_discrepancy' ? 'Accept the seal problem?' : `Accept ${money(Math.abs(o.remittance?.varianceMinor ?? 0))} ${(o.remittance?.varianceMinor ?? 0) < 0 ? 'less' : 'more'} in the bank?`
    : turn ? o.status === 'counting' ? 'Count box ' + o.boxCode : o.status === 'awaiting_witness' ? 'Witness box ' + o.boxCode : o.status === 'ready' ? 'Put a new seal on the box' : 'Bank box ' + o.boxCode : 'Box ' + o.boxCode;
  const lead = turn ? o.status === 'counting' ? 'Type how many of each note and coin.' : o.status === 'awaiting_witness' ? `Count the cash yourself while ${nameOf(people, o.count?.countedBy)} watches.` : o.status === 'ready' ? 'The count is witnessed.' : 'Take the money to the bank, then save the slip.' : openingStatus[o.status];
  const whoActs = turn || o.status === 'remitted' || openProblem ? '' : `<div class="fund-who" data-who-acts="others"><p>${
    o.status === 'counting' ? 'The box is being counted.' : o.status === 'awaiting_witness' ? (c.self ? 'Call someone to witness the count. Any one of these people can sign.' : 'Someone who did not count must check it and sign.')
    : o.status === 'ready' ? 'The box needs a new seal.' : 'The money goes to the bank next.'}</p>${peopleCards(people, nextRoles, '', o.status === 'awaiting_witness' ? busy : [], 3)}</div>`;
  const facts = `<dl data-opening-state="${o.status}"><dt>Count</dt><dd>${copyNumber(o.number)}</dd><dt>Now</dt><dd>${e(openingStatus[o.status])}</dd><dt>Opened</dt><dd>${e(ist(o.openedAt))} by ${e(nameOf(people, o.preparedBy))}</dd>` +
      `<dt>Seal</dt><dd>${e(o.sealFound)}, ${o.sealIntact ? 'whole' : 'broken'}${o.sealFound === o.expectedSeal ? '' : `. The record says ${e(o.expectedSeal)}`}</dd>${finds}${o.recounts ? `<dt>Counted again</dt><dd>${o.recounts} time${o.recounts === 1 ? '' : 's'}</dd>` : ''}${o.countHistory?.length ? `<dt>Earlier counts (kept)</dt><dd data-count-history>${o.countHistory.map(h => `${rupees(h.totalMinor)} counted by ${e(nameOf(people, h.countedBy))}, set aside: ${e(h.reason)}`).join('<br>')}</dd>` : ''}${o.newSeal ? `<dt>New seal</dt><dd>${e(o.newSeal)}</dd>` : ''}</dl>`;
  const ack = o.acknowledgementNumber ? `<p class="work-next"><a class="button btn-secondary" href="/temple/hundi/openings/${encodeURIComponent(o.id)}/acknowledgement" data-ack-link="${e(o.acknowledgementNumber)}">Print the count slip</a></p>` : '';
  const stage = ({ counting: 1, awaiting_witness: 2, ready: 3, finalized: 4, remitted: 5 } as Record<string, number>)[o.status] ?? 0;
  const problems = exc ? `<ul class="links" data-exceptions>${exc}</ul>` : '';
  const counting = o.status === 'counting' && c.count;
  return drawer({ id: 'opening-title', title, subtitle: `${title.includes(o.boxCode) ? '' : 'Box ' + o.boxCode + '. '}${lead}`, close: hundiUrl,
    body: work(countSteps(stage) + earlyNote + (counting ? problems + countForm + fold('Seal and opening details', facts)
      : workCols(countSummary + facts + valuables + photo, (deciding ? problems + witnessForm : witnessForm + problems) + finalize + remit + remittance + whoActs + (o.count ? witnesses : '') + ack)) + fold('Found a mistake in this count?', extra, 'data-count-fix')) });
}

// ---------------- Ministry ----------------
type MinistryView = Awaited<ReturnType<ReturnType<typeof makeFunds>['ministryView']>>;
const FUND_PROPOSE_REASON = 'The temple wants to take donations and count its hundi in mytemple. Proposing to switch it on.';
const FUND_APPROVE_REASON = 'Checked the temple and the proposal. Approved.';
const stateWords: Record<string, string> = { not_requested: 'Not switched on', active: 'On', suspended: 'Paused', retired: 'Closed' };
// One card per temple with the one action this Ministry officer takes (propose, approve, or wait), people named with phones.
function ministryTempleCard(r: MinistryView['rows'][number], view: MinistryView, people: People) {
  const change = r.pendingChange;
  const t = r.temple;
  const eo = peopleCards(people, ['executive-officer'], 'Temple contact', [], 1);
  const reason = (value: string) => `<label>Reason (you can change it) <textarea name="reason" minlength="5" maxlength="250" required>${e(value)}</textarea></label>`;
  const wrap = (eyebrow: string, title: string, body: string, kind: string) => `<section class="work fund-temple" data-work id="funds-${e(t.id)}" data-ministry-card="funds-${kind}"><span class="work-kicker">${e(eyebrow)}</span>` +
    `<h2><span data-funds-temple="${e(t.id)}">${e(t.name)}</span>: ${title}</h2><p class="ministry-facts">${e(templeIdentifier(t))} · ${e(districtName(t.jurisdiction))} · Donations and hundi: <span data-funds-state="${e(r.module.state)}">${e(stateWords[r.module.state] ?? r.module.state)}</span></p>${body}</section>`;
  const stat = (value: string, label: string) => `<div><strong>${value}</strong><span>${label}</span></div>`;
  const summary = r.module.state === 'not_requested' ? '' : `<div class="work-stats">${stat(money(r.donations.totalMinor), `${r.donations.count} donation${r.donations.count === 1 ? '' : 's'}`)}${stat(money(r.donations.unremittedMinor), 'Donations not banked')}` +
    `${stat(money(r.hundi.countedMinor), 'Hundi counted')}${stat(String(r.hundi.awaitingWitness), 'Counts need a witness')}${stat(String(r.remittancesInReview + r.hundi.openExceptions), 'Open problems')}</div>`;
  if (change) {
    const to = stateWords[change.to] ?? change.to;
    const by = nameOf(people, change.proposedBy);
    const quote = `<p class="ministry-facts" data-funds-pending="${e(change.from)}:${e(change.to)}">Proposed: ${e(stateWords[change.from] ?? change.from)} → ${e(to)} · by ${e(by)} on ${e(ist(change.proposedAt))} · “${e(change.reason)}”</p>`;
    if (view.canDecide && (change.proposedBy !== view.personId || view.sole)) {
      return wrap('Donations and hundi · needs your decision', change.to === 'active' ? 'switch on donations and hundi?' : `change to “${e(to)}”?`,
        workCols(`${quote}<p>${change.to === 'active' ? 'It opens at once when you approve: the counter can give receipts and the hundi can be counted.' : 'The change happens at once when you approve.'}</p>${peopleCards(people, ['registry-operator'], 'Proposed by', [], 1)}${eo}`,
        `<div class="path-act decide-act">${form('/v1/funds/module/decide', 'funds-module-approve', hidden('change', change.id) + hidden('decision', 'approve') + reason(FUND_APPROVE_REASON), 'Approve')}` +
        `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/funds/module/decide', 'funds-module-reject', hidden('change', change.id) + hidden('decision', 'reject') + '<label>Why it goes back <textarea name="reason" minlength="5" maxlength="250" required placeholder="Tell the proposer what to check"></textarea></label>', 'Send back', true)}</details></div>`) + summary, 'decide');
    }
    return wrap('Donations and hundi · with the approver', `waiting for approval (${e(to)})`,
      `${quote}${change.proposedBy === view.personId ? '<p>You proposed it, so a different registry approver decides.</p>' : ''}${peopleCards(people, ['registry-approver'], 'Waiting for', [change.proposedBy], 2)}${eo}${summary}`, 'waiting');
  }
  const next: [string, string][] = r.module.state === 'active' ? [['suspended', 'Pause (suspend)'], ['retired', 'Close (retire)']] : r.module.state === 'suspended' ? [['active', 'Switch back on'], ['retired', 'Close (retire)']] : [['active', 'Switch on']];
  const propose = (label: string, state: string, value: string) => form('/v1/funds/module/propose', 'funds-module-propose', hidden('temple', t.id) + hidden('state', state) + reason(value), label);
  if (view.canPropose && ministryCascade() && r.module.state === 'not_requested') {
    return wrap('Donations and hundi · your turn', 'switch on donations and hundi',
      workCols(`<p>Call the Executive Officer first to check that the temple is ready. ${view.sole ? 'You then approve it here: you are the only Ministry officer.' : 'A different registry approver switches it on.'}</p>${eo}${peopleCards(people, ['registry-approver'], 'Goes to', [view.personId], 1)}`,
      `<div class="path-act">${propose('Propose switching on', 'active', FUND_PROPOSE_REASON)}</div>`), 'propose');
  }
  const changeForm = view.canPropose && ministryCascade() ? fold(r.module.state === 'active' ? 'Pause or close donations and hundi' : 'Change the module', form('/v1/funds/module/propose', 'funds-module-propose', hidden('temple', t.id) + select('state', 'Change to', next) +
    '<label>Reason <textarea name="reason" minlength="5" maxlength="250" required></textarea></label>', 'Propose the change')) : '';
  return wrap('Donations and hundi', r.module.state === 'not_requested' ? 'not switched on' : r.module.state === 'active' ? 'on' : e(stateWords[r.module.state] ?? r.module.state), summary + eo + changeForm, r.module.state);
}
export function ministryFundsPage(view: MinistryView, escalated: { temple: string; alerts: { id: string; source: { kind: string; ref: string }; amountMinor?: number; raisedAt: string; escalatedAt?: string; status: string }[] }[] = [], canAcknowledge = false, peopleFor: Record<string, People> = {}) {
  const rows = view.rows.map(r => {
    const change = r.pendingChange;
    return [`<span data-funds-row="${e(r.temple.id)}">${e(r.temple.name)}</span><br><small>${e(templeIdentifier(r.temple))} · ${e(districtName(r.temple.jurisdiction))}</small>`,
      `<span>${e(r.module.state.replace('_', ' '))}</span>${change ? ` · pending ${e(change.from)} → ${e(change.to)}` : ''}`,
      `${r.donations.count} · ${rupees(r.donations.totalMinor)}`, rupees(r.donations.reconciledMinor), rupees(r.donations.unremittedMinor), String(r.remittancesInReview),
      `${r.hundi.openings} · ${rupees(r.hundi.countedMinor)}`, rupees(r.hundi.remittedMinor), `${r.hundi.awaitingWitness} / ${r.hundi.openExceptions} / ${r.hundi.variances}`];
  });
  // Cards: temples that need this officer first, then the rest.
  const needs = (r: MinistryView['rows'][number]) => (r.pendingChange && view.canDecide && (r.pendingChange.proposedBy !== view.personId || view.sole)) || (!r.pendingChange && view.canPropose && r.module.state === 'not_requested');
  const ordered = [...view.rows.filter(needs), ...view.rows.filter(r => !needs(r))];
  const cards = ordered.map(r => ministryTempleCard(r, view, peopleFor[r.temple.id] ?? {})).join('');
  const alerts = escalated.some(t => t.alerts.length) ? `<ul class="links" data-ministry-alerts>${escalated.flatMap(t => t.alerts.map(a => `<li class="work-item work" data-work id="alert-${e(a.id)}" data-alert="${e(a.id)}"><div><h3>${e(alertLabel[a.source.kind as keyof typeof alertLabel] ?? a.source.kind.replaceAll('_', ' '))}${a.amountMinor !== undefined ? ': ' + money(a.amountMinor) : ''}</h3><p>${e(t.temple)}, ${e(a.source.ref)}. Sent up ${e(ist(a.escalatedAt ?? a.raisedAt))}. ${e(a.status === 'open' ? 'Open' : a.status)}</p></div>` +
    (canAcknowledge && a.status === 'open' ? form('/v1/funds/alerts/acknowledge', 'alert-acknowledge', hidden('alert', a.id) + '<label>What are you doing about it? <input name="note" minlength="5" maxlength="300" required placeholder="For example: asked the bank branch to confirm"></label>', 'I have seen this', true) : '') + '</li>')).join('')}</ul>` : '<p class="empty" data-ministry-alerts-empty>No escalated alerts.</p>';
  const openAlerts = canAcknowledge ? escalated.flatMap(t => t.alerts.filter(a => a.status === 'open').map(a => ({ title: alertLabel[a.source.kind as keyof typeof alertLabel] ?? 'Alert', note: t.temple + (a.amountMinor !== undefined ? ', ' + money(a.amountMinor) : ''), href: '#alert-' + a.id, drawer: false }))) : [];
  const mine: QueueItem[] = [...openAlerts, ...view.rows.filter(needs).map(r => ({ title: r.pendingChange ? `Decide: ${stateWords[r.pendingChange.to] ?? r.pendingChange.to}` : 'Switch on?', note: r.temple.name, href: '#funds-' + r.temple.id, drawer: false }))];
  return drawer({ id: 'page-title', title: 'Donations and hundi', subtitle: 'Temples in your area', close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: workQueue(things(mine.length), mine) + `<div class="fund-temples">${cards || '<p class="empty">No temples in your area.</p>'}</div>` +
      `<div class="fund-list" id="fund-alerts"><h3>Alerts from temples</h3><p><a href="/ministry/notices/funds" data-ministry-fund-notices-link>Your alert notices</a></p>${alerts}</div>` +
      moreDetails(`<p class="note">Totals per temple only: no donor details and no receipt rows. Switching on, pausing or closing needs one officer to propose and a different officer with the district to approve.</p>` +
        `<h4 id="fund-totals">All temples</h4>` + table({ caption: 'Fund collection by temple', head: ['Temple', 'Fund module', 'Donations', 'Banked', 'Not banked', 'Deposits with a difference', 'Hundi counted', 'Hundi banked', 'Waiting for witness / open problems / differences'],
          rows, numeric: [2, 3, 4, 5, 6, 7], empty: 'No temples in scope.', attrs: 'data-funds-oversight' }) +
        `<h4>Rules waiting for the department to confirm</h4><ul data-pending-confirmation>${view.pendingConfirmation.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>` +
        `<h4>Other decisions waiting outside mytemple</h4><ul data-pending-external>${view.pendingExternal.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>`, 'More details: all temples table, rules waiting for confirmation') });
}

// ---------------- Audit lineage ----------------
const actionWords = (a: string) => { const w = a.split('.').slice(1).join(' ').replace(/[_-]/g, ' '); return w ? w[0].toUpperCase() + w.slice(1) : a; };
export function fundsLineagePage(institution: string, chainOk: boolean, trace: ReturnType<typeof traceFund> | null, ref: string) {
  const lookup = `<form class="filters filters-inline" method="get" action="${fundsLineageUrl}" role="search"><label>Full receipt or count number <input name="ref" value="${e(ref)}" required maxlength="80" spellcheck="false"></label><button type="submit">Follow it</button></form>`;
  const rows = (trace?.events ?? []).map((x: EvidenceEvent) => [String(x.seq), e(ist(x.at)), `${e(actionWords(x.action))}<small>${e(x.action)}</small>`, x.outcome === 'allowed' ? chip('Done', 'ok') : chip('Refused', 'danger') + `<small>${e(x.outcome + (x.reason ? ': ' + x.reason : ''))}</small>`, e(x.actor), e(x.role ?? '')]);
  return drawer({ id: 'page-title', title: 'Follow a receipt or count', subtitle: institution, close: '/audit', back: '/audit', backLabel: 'Audit evidence',
    body: lookup + `<p data-chain="${chainOk ? 'ok' : 'broken'}">${chainOk ? 'The record is complete. Nothing was changed or removed.' : 'The record does not check out. Tell the audit officer.'}</p>` +
      (ref ? trace ? section(`What happened to ${trace.ref}`, table({ caption: 'Funds lineage', head: ['No.', 'When', 'What happened', 'Result', 'Who', 'Role'], rows, empty: 'No events.', attrs: 'data-funds-trail' }))
        : '<p class="empty" data-funds-trail-empty>No receipt or count with that number in your area.</p>' : '') });
}
export { pendingConfirmation };
