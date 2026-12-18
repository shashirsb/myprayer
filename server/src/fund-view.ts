import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
import { guide } from './workflow.ts';
// Fund collection screens: donation counter page, record-donation and receipt drawers, the printable donation receipt (A4, browser print,
// no physical printer dependency), the reconciliation page with remittance review drawers, the hundi page with box, opening and count
// drawers, the Ministry fund oversight page and the auditor's funds lineage. Forms submit through drawer.js (JSON, server-authorized).
import { randomBytes } from 'node:crypto';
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
import { deciders, facts, recorders, jobCard, moreDetails, nameOf, needHelp, peopleCards, stageStrip, witnessRoles } from './fund-ux.ts';
import type { People } from './fund-ux.ts';
import { roleLabel } from './module-milestones.ts';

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
const receiptState = (r: DonationReceipt) => r.status === 'voided' ? chip(r.replacedBy ? 'Voided · replaced' : 'Voided', 'neutral') : r.reconciledAt ? chip('Reconciled', 'ok') : r.remittanceId ? chip('In remittance review', 'warn') : chip('Not yet remitted', 'neutral');

// ---------------- Donations ----------------
type CounterView = Awaited<ReturnType<ReturnType<typeof makeFunds>['counterView']>>;
// A receipt's state in words, with who acts next (the accountant banks it; a reviewer decides a difference).
const receiptWords = (r: DonationReceipt) => r.status === 'voided' ? (r.replacedBy ? 'Cancelled · replaced by ' + r.replacedBy.number.split('/').pop() : 'Cancelled')
  : r.reconciledAt ? 'Banked' : r.remittanceId ? 'Bank deposit being checked' : 'Not banked yet';
const shortNumber = (n: string) => n.split('/').slice(-2).join('/');
const time = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(iso));
const counterName = (station?: string) => station?.replace(/^syn-counter-0*/, 'Counter ') ?? '';
export function donationsPage(view: CounterView, templeName: string, guidance?: string, people: People = {}) {
  const active = view.module.state === 'active';
  const canRecord = view.canIssue && active;
  const actions = '';
  const today = view.businessDay === new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const filter = `<form class="filters filters-inline" method="get" action="${donationsUrl}"><label>Show another day (IST) <input type="date" name="day" value="${e(view.businessDay)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const rows = view.receipts.map(r => [`<a data-opens-drawer href="${e(receiptUrl(r.id))}" data-donation-receipt="${e(r.number)}"><b>${e(shortNumber(r.number))}</b></a><small>${e(time(r.issuedAt))} · ${e(r.fund.name)}</small>`,
    `${e(r.donorKind === 'anonymous' ? 'Anonymous' : r.donorDisplay)}`, rupees(r.amountMinor), e(modeLabel[r.mode]), `<span data-receipt-state>${chip(receiptWords(r), r.status === 'voided' ? 'neutral' : r.reconciledAt ? 'ok' : r.remittanceId ? 'warn' : 'neutral')}</span>`]);
  const totals = (title: string, list: [string, number][]) => table({ caption: title, head: [title, 'Amount'], rows: list.map(([k, v]) => [e(modeLabel[k] ?? k), rupees(v)]), numeric: [1], empty: 'None.' });
  const strip = `<dl class="settlement-totals fund-today" data-donation-total="${view.total}"><dt>${today ? 'Today' : e(view.businessDay)}</dt><dd>${view.counted} receipt${view.counted === 1 ? '' : 's'}${view.receipts.length !== view.counted ? ` (+${view.receipts.length - view.counted} cancelled)` : ''}</dd><dt>Total</dt><dd><strong>${rupees(view.total)}</strong></dd></dl>`;
  const list = `<div class="fund-list"><h3>${today ? 'Today’s receipts' : 'Receipts on ' + e(view.businessDay)}</h3>` + table({ caption: 'Donation receipts', head: ['Receipt', 'Donor', 'Amount', 'Paid by', 'Status'], rows, numeric: [2],
    empty: today ? 'No receipts yet today. Each donation you record appears here.' : 'No receipts on this day. Pick another day under More details.', attrs: 'data-donation-list' }) + '</div>';
  const card = !active ? '' : canRecord
    ? jobCard({ kicker: 'Donations' + (view.station ? ' · ' + counterName(view.station) : ''), eyebrow: 'Your turn', title: 'Record a donation',
        lead: 'Take the money first, then record it here and hand over the receipt. Check today’s list below so nobody gets two receipts.',
        act: `<a class="button path-action" data-opens-drawer href="${newDonationUrl}">Record a donation →</a>${strip}`,
        tail: `<p class="path-wait"><b>After you record</b> The accountant${people['accountant']?.[0] ? ', ' + e(people['accountant'][0].name) + ',' : ''} puts the day’s money in the bank. A wrong receipt is fixed by asking for a correction, never by recording it twice.</p>`,
        help: needHelp(people, ['accountant', 'executive-officer'], 'if the receipt does not appear, the amount is wrong, or the counter cannot record.') })
    : jobCard({ kicker: 'Donations', title: 'Donations received', lead: 'Open a receipt to check it or print it. Donations are recorded at the counter.',
        act: strip, people: peopleCards(people, recorders(people), 'Who records donations'), help: needHelp(people, ['accountant', 'executive-officer'], 'if a receipt looks wrong.') });
  const more = moreDetails(`<div class="day-tools">${filter}</div>` +
    `<p class="note">Receipts are numbered by temple and year. They have no QR code and do not let anyone in for darshan or seva. Donor names are partly hidden; showing them needs a reason and is recorded.</p>` +
    `<div class="paired-sections"><div><h4>By fund</h4>${totals('Fund', view.byFund)}</div><div><h4>By payment</h4>${totals('Mode', view.byMode)}</div></div>` + (guidance && active ? guidance : ''), 'More details: other days, totals by fund and payment');
  return drawer({ id: 'page-title', title: 'Donations', subtitle: `${templeName} · ${today ? 'today' : view.businessDay}`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: (active ? '' : guidance ?? moduleBanner(view.module.state)) + card + list + more });
}
export function newDonationDrawer(view: CounterView) {
  const p = view.policy;
  const fundName = (f: FundPolicy['funds'][number]) => f.kind === 'designated' ? f.name + ' (for a set purpose)' : f.name;
  const body = view.canIssue && view.module.state === 'active' ? form('/v1/funds/donations', 'donation-issue', hidden('requestKey', 'don-' + key()) +
    `<p class="donation-step"><strong>1 · Check the money</strong>${view.station ? ' · ' + e(counterName(view.station)) : ''}<br>Record only money you already have in hand or on the screen. Pick the fund the donor asked for.</p>` +
    select('fund', 'Fund', p.funds.map(f => [f.id, fundName(f)])) +
    `<label>Amount (₹) <input name="amount" aria-describedby="donation-range" inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" required autocomplete="off" placeholder="e.g. 501"><small id="donation-range">From ${rupees(p.donation.minAmountMinor)} to ${rupees(p.donation.maxAmountMinor)}. Numbers only, no commas.</small></label>` +
    select('mode', 'Paid by', p.donation.modes.map(m => [m, modeLabel[m]])) +
    `<label><span data-reference-label>Payment reference (leave blank for cash)</span> <input name="reference" data-required-modes="${e(p.donation.referenceRequired.join(','))}" maxlength="64" autocomplete="off" spellcheck="false" placeholder="UPI or card reference on the payment screen"></label>` +
    `<fieldset class="yes-no"><legend>2 · Whose name goes on the receipt?</legend><label><input type="radio" name="donorKind" value="named" checked> The donor’s name</label><label><input type="radio" name="donorKind" value="anonymous"> Anonymous (nothing about the donor is kept)</label></fieldset>` +
    `<label>Donor name <input name="donor.name" minlength="2" maxlength="120" autocomplete="off" placeholder="As the donor wants it printed"></label><label>Donor mobile${p.donation.donorPhoneRequired ? '' : ' (optional)'} <input name="donor.phone"${p.donation.donorPhoneRequired ? ' required' : ''} inputmode="tel" maxlength="16" autocomplete="off" placeholder="10 digits, e.g. 9000099001"></label>` +
    `<label>Donor address (optional) <input name="donor.address" maxlength="200" autocomplete="off"></label>` +
    `<div class="donation-review"><strong>3 · Check, then issue</strong><p data-donation-preview aria-live="polite">Check the fund, amount, payment and name.</p><small>The receipt number cannot be changed later. If the screen shows a network error, press Issue again on this same form: it will not make a second receipt.</small></div>`, 'Issue the receipt')
    : '<p data-cannot-issue>Recording donations needs a counter role at a counter of this temple, and donations must be switched on. Ask your Executive Officer.</p>';
  return drawer({ id: 'donation-new-title', title: 'Record a donation', subtitle: 'Gives the donor a numbered receipt (not a darshan or seva ticket)', close: donationsUrl, body });
}
type ReceiptView = Awaited<ReturnType<ReturnType<typeof makeFunds>['receipt']>>;
const purposeLabel: Record<string, string> = { receipt_print: 'To print the receipt', reconciliation_query: 'To check a bank deposit', donor_request: 'The donor asked', statutory_certificate: 'For a tax certificate' };
export function receiptDrawer(view: ReceiptView, donor?: { donor: DonorDetail | null; purpose: string }, extra = '', people: People = {}) {
  const r = view.receipt;
  const purposes = donorPurposes.map(p => [p, purposeLabel[p] ?? p.replaceAll('_', ' ')] as [string, string]);
  const reveal = donor ? `<h3>Donor details</h3><dl data-donor-revealed="${e(donor.purpose)}">${donor.donor ? `<dt>Name</dt><dd>${e(donor.donor.name)}</dd>${donor.donor.phone ? `<dt>Mobile</dt><dd>${e(donor.donor.phone)}</dd>` : ''}${donor.donor.address ? `<dt>Address</dt><dd>${e(donor.donor.address)}</dd>` : ''}` : '<dt>Donor</dt><dd>Anonymous: nothing about the donor was kept</dd>'}</dl><p class="note">Shown because: ${e(purposeLabel[donor.purpose] ?? donor.purpose.replaceAll('_', ' '))}. This was recorded.</p>`
    : view.canRevealDonor && r.donorKind === 'named' ? `<h3>Donor details</h3><form method="get" action="${e(receiptUrl(r.id))}" data-donor-reveal>${select('purpose', 'Why do you need the donor’s details?', purposes)}<button type="submit" class="btn-secondary">Show donor details</button></form><p class="note">Every look at donor details is recorded with its reason.</p>` : '';
  const remittance = view.remittance ? `<dt>Bank deposit</dt><dd>${e(view.remittance.reference)} · ${e(view.remittance.status.replace('_', ' '))}</dd>` : '';
  const fresh = r.status === 'issued' && Date.now() - new Date(r.issuedAt).getTime() < 10 * 60_000;
  const next = r.status === 'voided' ? 'This receipt was cancelled. It is not valid; use the replacement if there is one.'
    : r.reconciledAt ? 'Banked. Nothing more to do.' : r.remittanceId ? 'In a bank deposit that is being checked.'
    : `Not banked yet. The accountant${people['accountant']?.[0] ? ' (' + people['accountant'][0].name + ')' : ''} adds it to the next bank deposit.`;
  const top = `<div class="fund-result" data-receipt-result>${fresh ? '<span class="path-eyebrow">Receipt issued</span>' : ''}<p class="fund-amount"><strong>${rupees(r.amountMinor)}</strong> · ${e(r.fund.name)} · ${e(modeLabel[r.mode])}</p>` +
    `<p>${e(next)}</p><div class="fund-next">${view.canRevealDonor ? `<a class="button" href="${e(receiptPrintUrl(r.id))}" data-receipt-print>Print receipt</a>` : ''}` +
    (fresh ? `<a class="button btn-secondary" data-opens-drawer href="${newDonationUrl}">Record another</a>` : '') + `<a class="button btn-secondary" href="${donationsUrl}">Back to today’s list</a></div></div>`;
  return drawer({ id: 'donation-receipt-title', title: 'Donation receipt', subtitle: r.number, close: donationsUrl,
    body: top + `<dl data-receipt-number="${e(r.number)}" data-receipt-amount="${r.amountMinor}"><dt>Number</dt><dd>${e(r.number)}</dd><dt>Fund</dt><dd>${e(r.fund.name)}${r.fund.kind === 'designated' ? ' (for a set purpose)' : ''}</dd>` +
      `<dt>Amount</dt><dd><strong>${rupees(r.amountMinor)}</strong></dd><dt>Paid by</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ref ' + e(r.paymentReference) : ''}</dd>` +
      `<dt>Donor</dt><dd>${e(r.donorKind === 'anonymous' ? 'Anonymous' : r.donorDisplay)}</dd><dt>Issued</dt><dd>${e(ist(r.issuedAt))} at ${e(counterName(r.counter))} · ${e(r.shift)} shift</dd><dt>Status</dt><dd>${e(receiptWords(r))}</dd>${remittance}` +
      `<dt>Entry</dt><dd data-admission="none">None. A donation receipt is not a darshan or seva ticket.</dd></dl>` +
      reveal + moreDetails(extra, 'Photo, corrections and certificate') });
}
export function receiptPrintPage(r: DonationReceipt, donor: DonorDetail | null, printedBy: string, printedAt: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Donation receipt ${e(r.number)} · MyPrayer</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-donation-print="${e(r.number)}">` +
    `<div class="toolbar"><p>Donation receipt for a regular A4 printer, or Save as PDF. No thermal or physical printer integration is needed.</p><button type="button" data-a4-print>Print donation receipt (A4)</button><a href="${e(donationsUrl)}">Back to donations</a></div>` +
    `<main class="sheet"><header><div><p class="temple">${e(r.templeName)}</p><p class="code">Registry code ${e(r.registryCode)}</p></div><div class="title"><h1>Donation receipt</h1><p class="number">${e(r.number)}</p></div></header>` +
    `<section class="details"><dl><dt>Received from</dt><dd>${donor ? e(donor.name) : r.donorKind === 'anonymous' ? 'Anonymous donor' : e(r.donorDisplay)}</dd>` +
    `<dt>Fund</dt><dd>${e(r.fund.name)}</dd><dt>Amount</dt><dd class="total">${rupees(r.amountMinor)}</dd><dt>Payment</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ' + e(r.paymentReference) : ''}</dd>` +
    `<dt>Issued</dt><dd>${e(ist(r.issuedAt))} · counter ${e(r.counter)}</dd></dl></section>` +
    (r.status === 'voided' ? `<p class="sample" data-voided-print>VOIDED${r.replacedBy ? ' · REPLACED BY ' + e(r.replacedBy.number) : ''} · NOT VALID AS A RECEIPT</p>` : '') +
    (r.replaces ? `<p class="note">Replaces voided receipt ${e(r.replaces.number)}.</p>` : '') +
    (r.image ? `<figure class="photo"><img src="/temple/donations/receipts/${encodeURIComponent(r.id)}/image?v=${r.image.version}" alt="Photo attached to receipt ${e(r.number)}"><figcaption>Receipt photo, version ${r.image.version}</figcaption></figure>` : '') +
    `<p class="refunded" data-no-admission>This is a donation receipt. It confers no darshan, seva or any other admission.</p>` +
    `<footer><p>Printed ${e(ist(printedAt))} by ${e(printedBy)} · MyPrayer fund collection · synthetic local build</p></footer></main><script src="/staff/receipt-a4.js"></script></body></html>`;
}

// ---------------- Reconciliation ----------------
type Reconciliation = Awaited<ReturnType<ReturnType<typeof makeFunds>['reconciliation']>>;
type HundiSummary = Awaited<ReturnType<ReturnType<typeof makeHundi>['summary']>>;
const statusChip = (s: Remittance['status']) => s === 'matched' ? chip('Matches', 'ok') : s === 'variance_accepted' ? chip('Difference accepted', 'warn') : s === 'variance_review' ? chip('Difference being checked', 'danger') : chip('Sent back', 'neutral');
export function reconcilePage(report: Reconciliation, hundi: HundiSummary, templeName: string, extra = '', people: People = {}) {
  const range = `<form class="filters filters-inline" method="get" action="${reconcileUrl}"><label>From (IST) <input type="date" name="from" value="${e(report.from)}"></label><label>To (IST) <input type="date" name="to" value="${e(report.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const g = (title: string, rows: Reconciliation['byFund'], head: string[], split = (k: string) => [k]) => `<h4>${e(title)}</h4>` + table({ caption: title, head: [...head, 'Receipts', 'Amount', 'Banked'],
    rows: rows.map(r => [...split(r.key).map(x => e(modeLabel[x] ?? nameOf(people, x))), String(r.count), rupees(r.amountMinor), rupees(r.reconciledMinor)]), numeric: [head.length, head.length + 1, head.length + 2], empty: 'None.' });
  const cashLike = ['cash', 'cheque', 'demand_draft'];
  const groupOf = (list: DonationReceipt[], title: string, hint: string) => list.length ? `<li class="fund-remit-group"><b>${e(title)} · ${rupees(list.reduce((n, r) => n + r.amountMinor, 0))}</b><small>${e(hint)}</small><ul class="links">` +
    list.map(r => `<li><label class="check"><input type="checkbox" name="receipts[]" value="${e(r.id)}" data-remit-receipt="${e(r.number)}"> ${e(shortNumber(r.number))} · ${rupees(r.amountMinor)} · ${e(modeLabel[r.mode])} · ${e(r.businessDay)}</label></li>`).join('') + '</ul></li>' : '';
  const cash = report.unremitted.filter(r => cashLike.includes(r.mode)), online = report.unremitted.filter(r => !cashLike.includes(r.mode));
  const unbanked = report.unremitted.reduce((n, r) => n + r.amountMinor, 0);
  const deciderCards = peopleCards(people, deciders(people), 'If the amounts differ, this person decides', [], 2);
  const record = report.canRecord && report.module.state === 'active' && report.unremitted.length ? form('/v1/funds/remittances', 'remittance-record',
    select('kind', 'What are you recording?', [['bank_deposit', 'A bank deposit (cash, cheque, demand draft)'], ['settlement', 'A settlement (UPI, card, bank transfer)']]) +
    `<label>Deposit slip or settlement number <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="As printed on the slip or bank statement"></label>` +
    `<label>Date it reached the bank <input type="date" name="depositedOn" required value="${e(report.to)}"></label><label>Amount on the slip or statement (₹) <input name="amount" inputmode="decimal" required placeholder="e.g. 1502"></label>` +
    `<fieldset><legend>Tick the receipts in this deposit</legend><ul class="links fund-remit" data-unremitted>${groupOf(cash, 'Cash, cheques and demand drafts', 'These go in a bank deposit.')}${groupOf(online, 'UPI, card and transfers', 'These arrive as a settlement.')}</ul></fieldset>` +
    '<p class="note">Each receipt can be in one deposit only. If the amount differs from the ticked receipts, the deposit waits for the person named below.</p>', 'Record the deposit') : '';
  const review = report.remittances.filter(r => r.status === 'variance_review');
  const remRows = report.remittances.map(r => [`<a data-opens-drawer href="${e(remittanceUrl(r.id))}" data-remittance="${e(r.reference)}">${e(r.reference)}</a>`, e(r.kind === 'bank_deposit' ? 'Bank deposit' : 'Settlement'), e(r.depositedOn),
    rupees(r.amountMinor), rupees(r.receiptsTotalMinor), `<span data-variance="${r.varianceMinor}">${rupees(r.varianceMinor)}</span>`, statusChip(r.status)]);
  const remTable = table({ caption: 'Remittances', head: ['Slip or settlement', 'Kind', 'Date', 'Amount', 'Receipts', 'Difference', 'Status'], rows: remRows, numeric: [3, 4, 5], empty: 'No bank deposits recorded yet.', attrs: 'data-remittances' });
  const hundiRows = hundi.openings.map(o => [`<a href="${e(openingUrl(o.id))}">${e(shortNumber(o.number))}</a>`, e(o.boxCode), e(openingStatus[o.status]), o.count ? rupees(effectiveTotal(o)) : '—',
    o.remittance ? rupees(o.remittance.amountMinor) : '—', o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  const card = report.module.state !== 'active' ? '' : report.canRecord
    ? jobCard({ kicker: 'Accounts · bank the money', eyebrow: report.unremitted.length ? 'Your turn' : 'All banked', title: report.unremitted.length ? 'Bank today’s donations' : 'Every receipt is in a bank deposit',
        lead: report.unremitted.length ? `<strong>${rupees(unbanked)}</strong> from ${report.unremitted.length} receipt${report.unremitted.length === 1 ? ' is' : 's are'} not banked yet. Deposit the money, then record the slip here.` : 'Nothing is waiting to be banked. New receipts from the counter appear here.',
        act: record || undefined, people: report.unremitted.length ? deciderCards : '', help: needHelp(people, ['finance-approver', 'executive-officer'], 'if the bank amount does not match the receipts or a receipt is missing.') })
    : report.canReview ? jobCard({ kicker: 'Accounts · decisions', eyebrow: review.length ? 'Needs your decision' : 'Nothing waiting', title: review.length ? `${review.length} deposit${review.length === 1 ? '' : 's'} with a difference` : 'No deposit is waiting for you',
        lead: review.length ? 'Open each one, check the slip against the receipts, then accept the difference or send it back.' : 'Deposits whose amount matches the receipts close by themselves. A difference comes to you here.',
        act: review.length ? `<ul class="fund-rows">${review.map(r => `<li><a data-opens-drawer href="${e(remittanceUrl(r.id))}"><b>${e(r.reference)}</b><span>Difference ${rupees(r.varianceMinor)}</span><small>Recorded by ${e(nameOf(people, r.createdBy))}</small></a></li>`).join('')}</ul>` : undefined,
        people: peopleCards(people, ['accountant'], 'Who records deposits'), help: needHelp(people, ['accountant', 'executive-officer'], 'if a slip is missing or unreadable.') }) : '';
  const totals = `<dl class="settlement-totals" data-reconcile-totals data-total="${report.total}" data-reconciled="${report.reconciled}" data-in-review="${report.inReview}" data-open="${report.open}"><dt>Donations</dt><dd>${rupees(report.total)}</dd><dt>Banked</dt><dd>${rupees(report.reconciled)}</dd>` +
    `<dt>Being checked</dt><dd>${rupees(report.inReview)}</dd><dt>Not banked yet</dt><dd>${rupees(report.open)}</dd></dl>` +
    `<p data-reconcile-check="${report.balanced ? 'balanced' : 'mismatch'}">${report.balanced ? 'Every receipt is banked, being checked or not banked yet: nothing is missing.' : 'Some receipts do not add up. Tell the finance approver.'}</p>`;
  return drawer({ id: 'page-title', title: 'Bank deposits', subtitle: `${templeName} · ${report.from}${report.to !== report.from ? ' to ' + report.to : ''}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: moduleBanner(report.module.state) + card + `<div class="fund-list"><h3>Deposits and settlements</h3>${totals}${remTable}</div>` +
      moreDetails(range + extra + `<h4>Reports</h4>` + g('By day, counter and shift', report.byDayCounterShift, ['Day', 'Counter', 'Shift'], k => k.split('|')) + g('By counter worker', report.byCashier, ['Counter worker']) + g('By fund', report.byFund, ['Fund']) + g('By payment', report.byMode, ['Paid by']) +
        `<h4>Hundi (box money, kept apart from donation receipts)</h4><dl class="settlement-totals" data-hundi-totals data-counted="${hundi.countedMinor}" data-remitted="${hundi.remittedMinor}"><dt>Counted</dt><dd>${rupees(hundi.countedMinor)}</dd><dt>Banked</dt><dd>${rupees(hundi.remittedMinor)}</dd><dt>Difference</dt><dd>${rupees(hundi.varianceMinor)}</dd></dl>` +
        table({ caption: 'Hundi openings', head: ['Count', 'Box', 'Status', 'Counted', 'Deposited', 'Difference'], rows: hundiRows, numeric: [3, 4, 5], empty: 'No hundi counts in this range.' }), 'More details: other days, reports, hundi totals, alerts') });
}
export function remittanceDrawer(r: Remittance, receipts: DonationReceipt[], canReview: boolean, personId: string, people: People = {}) {
  const own = r.createdBy === personId;
  const decide = r.status === 'variance_review' && canReview && !own;
  const decision = r.status !== 'variance_review' ? '' : decide
    ? `<div class="path-act decide-act"><p><b>Difference of ${rupees(r.varianceMinor)}.</b> Check the slip against the receipts below. Accepting marks every receipt in it as banked.</p>` +
      form('/v1/funds/remittances/review', 'remittance-accept', hidden('remittance', r.id) + hidden('decision', 'accept') + '<label>Why the difference is acceptable <input name="reason" minlength="5" maxlength="300" required placeholder="e.g. Bank charge of ₹10 on the cheque"></label>', 'Accept the difference') +
      `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/funds/remittances/review', 'remittance-reject', hidden('remittance', r.id) + hidden('decision', 'reject') + '<label>What is wrong <input name="reason" minlength="5" maxlength="300" required placeholder="Tell the accountant what to fix"></label>', 'Send back (receipts become unbanked again)', true)}</details></div>`
    : `<div class="path-act">${own ? '<p data-own-remittance>You recorded this deposit, so someone else must decide the difference.</p>' : '<p>Waiting for a decision on the difference.</p>'}${peopleCards(people, deciders(people), 'Waiting for', [r.createdBy])}<p class="path-wait"><b>While you wait</b> Keep the deposit slip ready; they may call to check it.</p></div>`;
  return drawer({ id: 'remittance-title', title: 'Deposit ' + r.reference, subtitle: (r.kind === 'bank_deposit' ? 'Bank deposit' : 'Settlement') + ' · ' + r.depositedOn, close: reconcileUrl,
    body: decision + `<dl data-remittance-status="${r.status}"><dt>Amount</dt><dd>${rupees(r.amountMinor)}</dd><dt>Receipts total</dt><dd>${rupees(r.receiptsTotalMinor)}</dd><dt>Difference</dt><dd><strong>${rupees(r.varianceMinor)}</strong></dd>` +
      `<dt>Status</dt><dd>${statusChip(r.status)}</dd><dt>Recorded</dt><dd>${e(ist(r.createdAt))} by ${e(nameOf(people, r.createdBy))}</dd>${r.review ? `<dt>Decision</dt><dd>${e(r.review.decision === 'accept' ? 'Accepted' : 'Sent back')} · ${e(r.review.reason)} · ${e(ist(r.review.at))}</dd>` : ''}</dl>` +
      `<h3>Receipts (${receipts.length})</h3><ul>${receipts.map(x => `<li>${e(x.number)} · ${rupees(x.amountMinor)} · ${e(modeLabel[x.mode])}${x.replacedBy ? ' · replaced by ' + e(x.replacedBy.number) : ''}</li>`).join('')}</ul>` +
      (r.substitutions?.length ? `<h3>Substitutions</h3><ul data-substitutions>${r.substitutions.map(x => `<li>${e(x.fromNumber)} → ${e(x.toNumber)} · ${e(ist(x.at))} (approved correction)</li>`).join('')}</ul>` : '') });
}

// ---------------- Hundi ----------------
type HundiOverview = Awaited<ReturnType<ReturnType<typeof makeHundi>['overview']>>;
const openingStatus: Record<HundiOpening['status'], string> = { counting: 'Counting', awaiting_witness: 'Awaiting witness', ready: 'Witnessed · ready to finalize', finalized: 'Finalized · awaiting remittance', remitted: 'Remitted' };
// Who acts next on a count, by its status: a witness, the counter (reseal), the accountant (bank it), nobody (banked).
const nextOnCount = (o: HundiOpening): { roles: string[]; text: string } => o.status === 'counting' ? { roles: ['hundi-counter'], text: o.draft ? 'Draft saved ' + ist(o.draft.savedAt) + ' · ' + rupees(o.draft.totalMinor) + ' so far' : 'Being counted' }
  : o.status === 'awaiting_witness' ? { roles: witnessRoles, text: 'Waiting for a witness' } : o.status === 'ready' ? { roles: ['hundi-counter'], text: 'Witnessed · reseal the box' }
  : o.status === 'finalized' ? { roles: ['accountant'], text: 'Counted · waiting to be banked' } : { roles: [], text: 'Banked' };
export function hundiPage(view: HundiOverview, templeName: string, extra = '', guidance?: string, people: People = {}) {
  const active = view.moduleState === 'active';
  const counter = view.canRecord && active;
  const actions = counter ? `<a class="button btn-secondary" data-opens-drawer href="${newBoxUrl}">Register box</a>` : '';
  const live = view.boxes.filter(b => b.status !== 'retired');
  const openingOf = (id?: string) => id ? view.openings.find(o => o.id === id) : undefined;
  const boxCard = (b: HundiOverview['boxes'][number]) => {
    const o = openingOf(b.openOpeningId);
    const next = o ? nextOnCount(o) : null;
    const button = b.status === 'retired' ? '<span class="chip chip-neutral">No longer used</span>'
      : o ? `<a class="button${o.status === 'awaiting_witness' && !counter ? '' : o.status === 'awaiting_witness' ? ' btn-secondary' : ''}" href="${e(openingUrl(o.id))}" data-opens-drawer>${o.status === 'counting' ? 'Continue the count' : o.status === 'awaiting_witness' ? 'See the count' : o.status === 'ready' ? 'Reseal the box' : 'See the count'} →</a>`
      : counter ? `<a class="button" data-opens-drawer href="${e(openBoxUrl(b.id))}" data-open-box="${e(b.code)}">Open box →</a>` : chip('Sealed', 'ok');
    return `<li class="fund-box" data-box="${e(b.code)}"><div><b>Box ${e(b.code)}</b><small>${e(b.location)} · ${e(b.fund.name)}</small><small>Seal on record: <span data-seal="${e(b.seal.number)}">${e(b.seal.number)}</span></small>` +
      (next ? `<span class="fund-box-state">${e(next.text)}</span>` : '<span class="fund-box-state">Sealed</span>') + `</div><div class="fund-box-act">${button}` +
      (counter && b.status !== 'retired' ? `<a class="fund-quiet" data-opens-drawer href="/temple/hundi/boxes/${encodeURIComponent(b.id)}/edit" data-edit-box="${e(b.code)}">Change box details</a>` : '') + '</div></li>';
  };
  const waiting = view.openings.filter(o => o.status !== 'remitted' && o.status !== 'counting');
  const waitRows = waiting.map(o => { const n = nextOnCount(o); const who = n.roles.flatMap(r => (people[r] ?? []).filter(p => !p.you && !(o.status === 'awaiting_witness' && [o.preparedBy, ...(o.count ? [o.count.countedBy] : [])].includes(p.login ?? ''))).map(p => p.name));
    return `<li><a data-opens-drawer href="${e(openingUrl(o.id))}"><b>Box ${e(o.boxCode)} · ${o.count ? rupees(effectiveTotal(o)) : 'not counted'}</b><span>${e(n.text)}</span><small>${who.length ? 'Who can do it: ' + e([...new Set(who)].slice(0, 3).join(', ')) : e(n.roles.map(r => roleLabel(r)).join(' or '))}</small></a></li>`; }).join('');
  const awaiting = view.valuables.filter(v => v.status === 'awaiting_custody');
  const custody = awaiting.map(v => `<li data-valuable="${e(v.id)}">${e(v.category.replace('_', ' '))} · ${e(v.description)} · qty ${v.quantity}${v.weightMilligrams !== undefined ? ' · ' + (v.weightMilligrams / 1000).toFixed(3) + ' g' : ''} · from count ${e(shortNumber(v.openingNumber))}` +
    (view.canCustody ? form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + '<label>Valuables register page or number <input name="registerRef" required maxlength="64"></label>', 'Take into custody') : '') + '</li>').join('');
  const card = !active ? '' : counter
    ? jobCard({ kicker: 'Hundi', eyebrow: 'Your turn', title: live.length ? 'Count a hundi box' : 'Register your first box',
        lead: live.length ? 'Pick the box, check its seal, count with a witness beside you, then put a new seal on it.' : 'Write down the box’s place, its fund and the seal number on it. You count it later.',
        act: live.length ? `<ul class="fund-boxes" data-hundi-boxes>${view.boxes.map(boxCard).join('')}</ul>` : `<a class="button path-action" data-opens-drawer href="${newBoxUrl}">Register a box →</a>`,
        people: live.length ? peopleCards(people, witnessRoles, 'Who can witness a count (never the person counting)', [view.personId], 4) : '',
        help: needHelp(people, ['executive-officer', 'accountant'], 'if a seal is broken, the numbers do not match, or nobody can witness.') })
    : jobCard({ kicker: 'Hundi', title: 'Hundi boxes and counts', lead: 'Boxes are counted by the hundi counter with a witness. Open a count to see it or to sign as witness.',
        act: live.length ? `<ul class="fund-boxes" data-hundi-boxes>${view.boxes.map(boxCard).join('')}</ul>` : '<p>No boxes registered yet.</p>',
        people: peopleCards(people, ['hundi-counter'], 'Who counts the hundi'), help: needHelp(people, ['hundi-counter', 'executive-officer'], 'if a count is stuck.') });
  const waitList = waiting.length ? `<div class="fund-list"><h3>Counts waiting on someone</h3><ul class="fund-rows">${waitRows}</ul></div>` : '';
  const custodyBlock = awaiting.length ? `<div class="fund-list" id="custody"><h3>Gold, silver and other finds to take into custody</h3><ul data-valuables>${custody}</ul>${!view.canCustody ? peopleCards(people, ['asset-custodian'], 'Who takes them into custody') : ''}</div>` : '';
  const openings = view.openings.map(o => [`<a data-opens-drawer href="${e(openingUrl(o.id))}" data-opening="${e(o.number)}">${e(shortNumber(o.number))}</a>`, e(o.boxCode), e(ist(o.openedAt)),
    `<span data-opening-status="${o.status}">${chip(openingStatus[o.status], o.status === 'remitted' ? 'ok' : o.status === 'awaiting_witness' ? 'warn' : 'neutral')}</span>`, o.count ? rupees(effectiveTotal(o)) : '—', `${o.witnesses.length}/${view.policy.hundi.witnessesRequired}`,
    String(o.exceptions.filter(x => x.status === 'open').length), o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  return drawer({ id: 'page-title', title: 'Hundi', subtitle: templeName + ' · offering boxes', close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: (active ? '' : guidance ?? moduleBanner(view.moduleState)) + card + waitList + custodyBlock +
      moreDetails(extra + countLinks('Hundi activity', [[live.length, 'Boxes in use', 'boxes'], [view.openings.filter(o => o.status === 'awaiting_witness').length, 'Waiting for a witness', 'openings'],
          [view.openings.filter(o => o.status === 'finalized').length, 'Waiting to be banked', 'openings'], [awaiting.length, 'Finds to take into custody', 'custody']]) +
        `<p class="note">Hundi money is anonymous: no donor receipt is given and its totals are kept apart from donation receipts. Every count needs ${view.policy.hundi.witnessesRequired} witness${view.policy.hundi.witnessesRequired > 1 ? 'es' : ''} who did not count it, before the box is resealed. Rules version ${e(view.policy.version)}.</p>` +
        `<h4 id="openings">All counts</h4>` + table({ caption: 'Hundi openings', head: ['Count', 'Box', 'Opened', 'Status', 'Counted', 'Witnesses', 'Open problems', 'Bank difference'], rows: openings, numeric: [4, 7], empty: 'No counts yet.', attrs: 'data-hundi-openings' }) +
        `<p><a href="/temple/hundi/valuables" data-valuables-link>Open the valuables register</a> (custody history, transfers, valuation, checks, disposal).</p>`, 'More details: all counts, alerts, rules, valuables register') });
}
export function newBoxDrawer(policy: FundPolicy) {
  return drawer({ id: 'box-new-title', title: 'Register hundi box', subtitle: 'Records the box and the seal applied to it', close: hundiUrl,
    body: form('/v1/hundi/boxes', 'box-register', `<label>Box code <input name="code" required maxlength="20" pattern="[A-Za-z0-9][A-Za-z0-9-]{1,19}" autocomplete="off"></label>` +
      `<label>Location <input name="location" required maxlength="120"></label>` + select('fund', 'Fund', policy.funds.map(f => [f.id, f.name])) +
      `<label>Seal number applied <input name="seal" required maxlength="40" autocomplete="off" spellcheck="false"></label>`, 'Register box') });
}
export function openBoxDrawer(box: { id: string; code: string; seal: { number: string; appliedAt: string } }) {
  return drawer({ id: 'box-open-title', title: 'Open box ' + box.code, subtitle: 'Check the seal before you break it', close: hundiUrl,
    body: `<div class="fund-result"><p class="fund-amount">Seal on record: <strong data-expected-seal>${e(box.seal.number)}</strong></p><p>Put on ${e(ist(box.seal.appliedAt))}. Read the number on the box with your witness beside you.</p></div>` +
      form('/v1/hundi/openings', 'box-open', hidden('box', box.id) + hidden('requestKey', 'hun-' + key()) +
        `<label>Seal number you see on the box <input name="sealFound" required maxlength="40" autocomplete="off" spellcheck="false" placeholder="${e(box.seal.number)}"></label>` +
        `<fieldset class="yes-no"><legend>Is the seal whole?</legend><label><input type="radio" name="sealIntact" value="yes" checked> Yes, whole</label><label><input type="radio" name="sealIntact" value="no"> No, broken or tampered</label></fieldset>` +
        `<div class="hundi-photo-pick" data-open-photo><p><b>Photo of the seal (optional)</b><span>Take one if you like, most useful when the seal looks wrong. JPEG or PNG, up to 5 MB.</span></p>` +
        `<label class="btn btn-secondary file-pick">Take or choose a photo<input type="file" accept="image/jpeg,image/png,image/*" capture="environment" data-open-photo-file></label>` +
        `<p class="hundi-photo-chosen" data-open-photo-name aria-live="polite"></p></div>` +
        `<label>What is wrong (only if the seal is broken or the number differs) <input name="note" maxlength="300"></label>` +
        `<p class="consequence">A different number or a broken seal is noted as a seal problem. You can still count, but the box cannot be resealed until the seal problem is decided.</p>`, 'Open the box and start counting') });
}
type OpeningView = Awaited<ReturnType<ReturnType<typeof makeHundi>['opening']>>;
export function openingDrawer(view: OpeningView, stepUp?: { fresh: boolean; verifiedAt?: string }, extra = '', people: People = {}, photo = '') {
  const o = view.opening, c = view.can, p = view.policy;
  const exc = o.exceptions.map(x => `<li data-exception="${x.kind}" data-exception-status="${x.status}"><strong>${e(x.kind.replaceAll('_', ' '))}</strong> · ${e(x.status)} · ${e(x.detail)}` +
    `${x.evidenceRefs?.length ? ' · evidence ' + x.evidenceRefs.map(e).join(', ') : ''}${x.decisionReason ? ' · decision: ' + e(x.decisionReason) : ''}` +
    (x.status === 'open' && c.review ? x.kind === 'seal_discrepancy'
      ? form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Accept discrepancy (count may proceed)')
      : x.kind === 'witness_dispute'
        ? form('/v1/hundi/exceptions/review', 'exception-recount', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'recount') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Order recount') +
          form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Count stands', true)
        : form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Explanation <input name="reason" minlength="5" maxlength="300" required></label>', 'Accept variance') +
          form('/v1/hundi/exceptions/review', 'exception-reject', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Reject deposit entry', true)
      : x.status === 'open' && c.self ? '<p>You prepared this count; an independent reviewer decides this exception.</p>' : '') + '</li>').join('');
  // The count (like the paper hundi sheet): pieces of each note and coin, the amount of each row, notes and coins totals, the grand total and
  // the amount in words, added up in the browser as pieces are typed (the server computes the count it records). Save draft keeps the
  // pieces typed so far on the opening, and they are filled in again when the drawer is opened.
  const draft = o.status === 'counting' ? o.draft : undefined;
  const piecesTable = (kind: 'n' | 'c', title: string) => `<div class="hundi-count-col"><table data-denominations="${kind === 'n' ? 'notes' : 'coins'}"><caption>${title}</caption><thead><tr><th scope="col">${kind === 'n' ? 'Note' : 'Coin'}</th><th scope="col">Pieces</th><th scope="col" class="num">Amount</th></tr></thead><tbody>` +
    denominations.filter(d => d.key.startsWith(kind)).map(d => { const n = draft?.lines[d.key]; return `<tr><th scope="row">${e(d.label.replace(/ (note|coin)$/, ''))}</th><td><input name="lines.${d.key}" inputmode="numeric" pattern="\\d{0,7}" size="7" aria-label="${e(d.label)} pieces" data-paise="${d.paise}" placeholder="0"${n ? ` value="${n}"` : ''}></td><td class="num" data-line-amount>${rupees((n ?? 0) * d.paise)}</td></tr>`; }).join('') +
    `</tbody><tfoot><tr><th scope="row" colspan="2">${title} total</th><td class="num" data-${kind === 'n' ? 'notes' : 'coins'}-total><strong>₹0.00</strong></td></tr></tfoot></table></div>`;
  const findRow = (i: number) => { const f = draft?.finds[i - 1]; return select(`finds.${i}.category`, `Find ${i} category`, [['', '—'], ...findCategories.map(x => [x, x.replaceAll('_', ' ')] as [string, string])], false, f?.category) +
    `<label>Description <input name="finds.${i}.description" maxlength="160" value="${e(f?.description ?? '')}"></label><label>Quantity <input name="finds.${i}.quantity" inputmode="numeric" maxlength="4" value="${f ? f.quantity : ''}"></label>` +
    `<label>Weight (g, optional) <input name="finds.${i}.weightGrams" inputmode="decimal" maxlength="10" value="${f?.weightMilligrams !== undefined ? String(f.weightMilligrams / 1000) : ''}"></label><label>Photo number <input name="finds.${i}.evidenceRef" maxlength="64" value="${e(f?.evidenceRef ?? '')}"></label>`; };
  const draftNote = draft ? `<div class="fund-draft" data-count-draft="${e(draft.savedAt)}"><p><b>Draft saved</b> ${e(ist(draft.savedAt))} by ${e(nameOf(people, draft.savedBy))}. Your numbers are filled in below. Carry on where you left off.</p></div>` : '';
  const countForm = o.status === 'counting' && c.count ? draftNote + form('/v1/hundi/openings/count', 'hundi-count', hidden('opening', o.id) +
    `<div class="hundi-count-grid">${piecesTable('n', 'Notes')}${piecesTable('c', 'Coins')}</div>` +
    '<div class="fund-running hundi-grand" data-count-running aria-live="polite"><span>Total so far</span> <strong>₹0.00</strong><span data-count-words></span></div>' +
    `<details class="fund-finds"${draft?.finds.length ? ' open' : ''}><summary>Add gold, silver or other non-cash finds</summary><fieldset><legend>Non-cash finds (optional)</legend>${[1, 2].map(findRow).join('')}</fieldset></details>` +
    photo +
    `<p class="note">Save draft keeps your numbers on this count, so you or another hundi counter can close the drawer and carry on later from <b>Continue the count</b>. Nothing goes to the witness until you send it.</p>` +
    '', 'Send the count to the witness').replace('<p role="alert" data-form-error>',
    // After the main button, so Enter in a pieces box still sends the count only when the person means it (the footer shows both).
    '<button type="submit" class="btn-secondary" name="intent" value="draft" formnovalidate data-footer-extra data-save-draft>Save draft</button><p role="alert" data-form-error>') : '';
  const lines = o.count ? Object.entries(o.count.lines).map(([k, n]) => { const d = denominations.find(x => x.key === k)!; return [e(d.label), String(n), rupees(n * d.paise)]; }) : [];
  const countSummary = o.count ? `<h3>Count</h3>` + table({ caption: 'Count', head: ['Denomination', 'Pieces', 'Value'], rows: lines, numeric: [1, 2], empty: 'No cash denominations recorded.' }) +
    `<p data-count-total="${o.count.totalMinor}">Total cash: <strong>${rupees(o.count.totalMinor)}</strong> · counted ${e(ist(o.count.countedAt))}</p>` +
    (o.count.finds.length ? `<ul data-finds>${o.count.finds.map(f => `<li>${e(f.category.replaceAll('_', ' '))} · ${e(f.description)} · qty ${f.quantity}</li>`).join('')}</ul>` : '') : '';
  const purpose = 'hundi-witness:' + o.id;
  const stepUpBox = p.hundi.witnessStepUp && stepUp && !stepUp.fresh ? `<div class="step-up" data-step-up data-purpose="${e(purpose)}" data-step-up-state="required"><p>A fresh face and liveness check is required before signing as witness (a development sign-in is exempt, as for every step-up except printing).</p>` +
    `<button type="button" data-step-up-start>Verify face to witness</button><div data-step-up-panel hidden><video data-step-up-preview playsinline muted aria-label="Live camera preview"></video><p data-step-up-instruction aria-live="polite"></p>` +
    `<button type="button" data-step-up-capture>Start camera</button></div><p role="alert" data-step-up-error></p></div>` : '';
  const witnessForm = o.status === 'awaiting_witness' && c.witness ? stepUpBox + form('/v1/hundi/openings/witness', 'hundi-witness', hidden('opening', o.id) +
    `<p class="note">Count the cash yourself and enter the total you observed. If it differs, dispute the count with a reason.</p>` +
    `<fieldset class="yes-no"><legend>Statement</legend><label><input type="radio" name="decision" value="attest" checked> I attest this count</label><label><input type="radio" name="decision" value="dispute"> I dispute this count</label></fieldset>` +
    `<label>Total I observed (₹) <input name="observedTotal" inputmode="decimal"></label><label>Reason (for a dispute) <input name="reason" maxlength="300"></label>`, 'Sign as witness') : '';
  const witnesses = `<h3>Witnesses (${o.witnesses.length} of ${p.hundi.witnessesRequired})</h3>` + (o.witnesses.length ? `<ul data-witnesses>${o.witnesses.map(w => `<li>${e(nameOf(people, w.personId))} · ${e(roleLabel(w.role))} · ${e(ist(w.at))} · ${w.stepUp === 'verified' ? 'face verified' : 'development sign-in'}</li>`).join('')}</ul>` : '<p>None yet.</p>') +
    (o.status === 'awaiting_witness' && c.self ? '<p data-self-witness>You opened or counted this box, so someone else must witness it.</p>' : '') + witnessForm;
  const finalize = o.status === 'ready' && c.finalize ? form('/v1/hundi/openings/finalize', 'hundi-finalize', hidden('opening', o.id) + '<label>Number on the new seal <input name="newSeal" required maxlength="40" autocomplete="off"></label>', 'Reseal the box and close the count') : '';
  const remit = o.status === 'finalized' && !o.remittance && c.remit ? form('/v1/hundi/openings/remit', 'hundi-remit', hidden('opening', o.id) +
    `<label>Bank deposit reference <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off"></label><label>Deposited on <input type="date" name="depositedOn" required></label>` +
    `<label>Amount deposited (₹) <input name="amount" inputmode="decimal" required></label>`, 'Record remittance') : '';
  const remittance = o.remittance ? `<h3>Remittance</h3><dl data-hundi-remittance="${o.remittance.status}" data-variance="${o.remittance.varianceMinor}"><dt>Reference</dt><dd>${e(o.remittance.reference)}</dd><dt>Deposited</dt><dd>${rupees(o.remittance.amountMinor)} on ${e(o.remittance.depositedOn)}</dd>` +
    `<dt>Counted</dt><dd>${rupees(effectiveTotal(o))}</dd><dt>Variance</dt><dd><strong>${rupees(o.remittance.varianceMinor)}</strong></dd><dt>Status</dt><dd>${e(o.remittance.status.replace('_', ' '))}</dd></dl>` : '';
  const valuables = view.valuables.length ? `<h3>Non-cash finds</h3><ul>${view.valuables.map(v => `<li data-valuable-status="${v.status}">${e(v.category.replaceAll('_', ' '))} · ${e(v.description)} · ${v.status === 'in_custody' ? 'in custody (' + e(v.custodyRef ?? '') + ')' : 'awaiting custodian'}</li>`).join('')}</ul>` : '';
  const busy = [o.preparedBy, ...(o.count ? [o.count.countedBy] : [])];
  const mine = (o.status === 'counting' && c.count) || (o.status === 'awaiting_witness' && c.witness) || (o.status === 'ready' && c.finalize) || (o.status === 'finalized' && !o.remittance && c.remit);
  const nextRoles = o.status === 'awaiting_witness' ? witnessRoles : o.status === 'finalized' ? ['accountant'] : ['hundi-counter'];
  const whoActs = o.status === 'remitted' ? '' : `<div class="fund-who" data-who-acts="${mine ? 'you' : 'others'}"><span class="path-eyebrow">${mine ? 'Your turn' : 'Waiting on'}</span><p>${
    o.status === 'counting' ? (mine ? 'Type the number of notes and coins of each kind. The total adds up as you type.' : 'The box is being counted.')
    : o.status === 'awaiting_witness' ? (mine ? 'Count the cash yourself while the counter watches, then sign below.' : 'A witness who did not count must check it and sign.')
    : o.status === 'ready' ? (mine ? 'Put a new seal on the box and type its number.' : 'The hundi counter puts a new seal on the box.')
    : (mine ? 'Deposit the money in the bank and record the slip.' : 'The accountant deposits the money and records the slip.')}</p>${mine ? '' : peopleCards(people, nextRoles, '', o.status === 'awaiting_witness' ? busy : [], 3)}</div>`;
  return drawer({ id: 'opening-title', title: 'Hundi count', subtitle: 'Box ' + o.boxCode + ' · ' + shortNumber(o.number), close: hundiUrl,
    body: stageStrip(['Open', 'Count', 'Witness', 'Reseal', 'Bank'], ({ counting: 1, awaiting_witness: 2, ready: 3, finalized: 4, remitted: 5 } as Record<string, number>)[o.status] ?? 0, 'Where this count is') + whoActs +
      `<dl data-opening-state="${o.status}"><dt>Status</dt><dd>${e(openingStatus[o.status])}</dd><dt>Opened</dt><dd>${e(ist(o.openedAt))} by ${e(nameOf(people, o.preparedBy))}</dd>` +
      `<dt>Seal</dt><dd>expected ${e(o.expectedSeal)} · found ${e(o.sealFound)} · ${o.sealIntact ? 'intact' : 'broken'}</dd>${o.recounts ? `<dt>Recounts</dt><dd>${o.recounts}</dd>` : ''}${o.newSeal ? `<dt>New seal</dt><dd>${e(o.newSeal)}</dd>` : ''}</dl>` +
      (exc ? `<h3>Exceptions</h3><ul data-exceptions>${exc}</ul>` : '') + countForm + countSummary + (o.count ? witnesses : '') + finalize + remittance + remit + valuables + (o.status === 'counting' && c.count ? '' : photo) + moreDetails(extra, 'Corrections') +
      (o.acknowledgementNumber ? `<p><a href="/temple/hundi/openings/${encodeURIComponent(o.id)}/acknowledgement" data-ack-link="${e(o.acknowledgementNumber)}">Print count and remittance acknowledgement ${e(o.acknowledgementNumber)} (A4)</a></p>` : '') });
}

// ---------------- Ministry ----------------
type MinistryView = Awaited<ReturnType<ReturnType<typeof makeFunds>['ministryView']>>;
const FUND_PROPOSE_REASON = 'The temple wants to take donations and count its hundi in MyPrayer. Proposing to switch it on.';
const FUND_APPROVE_REASON = 'Checked the temple and the proposal. Approved.';
const stateWords: Record<string, string> = { not_requested: 'Not switched on', active: 'On', suspended: 'Paused', retired: 'Closed' };
// One card per temple with the one action this Ministry officer takes (propose, approve, or wait), people named with phones.
function ministryTempleCard(r: MinistryView['rows'][number], view: MinistryView, people: People) {
  const change = r.pendingChange;
  const t = r.temple;
  const eo = peopleCards(people, ['executive-officer'], 'Temple contact', [], 1);
  const reason = (value: string) => `<label>Reason (you can change it) <textarea name="reason" minlength="5" maxlength="250" required>${e(value)}</textarea></label>`;
  const wrap = (eyebrow: string, title: string, body: string, kind: string) => `<section class="eticket-path ministry-card" data-ministry-card="funds-${kind}"><span class="path-kicker">${e(eyebrow)}</span>` +
    `<h2><span data-funds-temple="${e(t.id)}">${e(t.name)}</span>: ${title}</h2><p class="ministry-facts">${e(templeIdentifier(t))} · ${e(t.jurisdiction)} · Donations and hundi: <span data-funds-state="${e(r.module.state)}">${e(stateWords[r.module.state] ?? r.module.state)}</span></p>${body}</section>`;
  const summary = r.module.state === 'not_requested' ? '' : `<p>${r.donations.count} donation${r.donations.count === 1 ? '' : 's'} · ${rupees(r.donations.totalMinor)} collected · ${rupees(r.donations.unremittedMinor)} not banked yet` +
    `${r.remittancesInReview ? ` · ${r.remittancesInReview} bank deposit${r.remittancesInReview === 1 ? '' : 's'} with a difference` : ''} · Hundi ${rupees(r.hundi.countedMinor)} counted${r.hundi.awaitingWitness ? `, ${r.hundi.awaitingWitness} waiting for a witness` : ''}${r.hundi.openExceptions ? `, ${r.hundi.openExceptions} open problem${r.hundi.openExceptions === 1 ? '' : 's'}` : ''}.</p>`;
  if (change) {
    const to = stateWords[change.to] ?? change.to;
    const by = nameOf(people, change.proposedBy);
    const quote = `<p class="ministry-facts" data-funds-pending="${e(change.from)}:${e(change.to)}">Proposed: ${e(stateWords[change.from] ?? change.from)} → ${e(to)} · by ${e(by)} on ${e(ist(change.proposedAt))} · “${e(change.reason)}”</p>`;
    if (view.canDecide && (change.proposedBy !== view.personId || view.sole)) {
      return wrap('Donations and hundi · needs your decision', change.to === 'active' ? 'switch on donations and hundi?' : `change to “${e(to)}”?`,
        `<div class="person-grid">${peopleCards(people, ['registry-operator'], 'Proposed by', [], 1)}${eo}</div>${quote}` +
        `<p>${change.to === 'active' ? 'Approving switches it on at once: the counter can issue receipts and the hundi can be counted.' : 'Approving makes the change at once.'}</p>` +
        `<div class="path-act decide-act">${form('/v1/funds/module/decide', 'funds-module-approve', hidden('change', change.id) + hidden('decision', 'approve') + reason(FUND_APPROVE_REASON), 'Approve')}` +
        `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/funds/module/decide', 'funds-module-reject', hidden('change', change.id) + hidden('decision', 'reject') + '<label>Why it goes back <textarea name="reason" minlength="5" maxlength="250" required placeholder="Tell the proposer what to check"></textarea></label>', 'Send back', true)}</details></div>` + summary, 'decide');
    }
    return wrap('Donations and hundi · with the approver', `waiting for approval (${e(to)})`,
      `${quote}${change.proposedBy === view.personId ? '<p>You proposed it, so a different registry approver decides.</p>' : ''}${peopleCards(people, ['registry-approver'], 'Waiting for', [change.proposedBy], 2)}${eo}${summary}`, 'waiting');
  }
  const next: [string, string][] = r.module.state === 'active' ? [['suspended', 'Pause (suspend)'], ['retired', 'Close (retire)']] : r.module.state === 'suspended' ? [['active', 'Switch back on'], ['retired', 'Close (retire)']] : [['active', 'Switch on']];
  const propose = (label: string, state: string, value: string) => form('/v1/funds/module/propose', 'funds-module-propose', hidden('temple', t.id) + hidden('state', state) + reason(value), label);
  if (view.canPropose && ministryCascade() && r.module.state === 'not_requested') {
    return wrap('Donations and hundi · your turn', 'switch on donations and hundi',
      `<div class="person-grid">${eo}${peopleCards(people, ['registry-approver'], 'Goes to', [view.personId], 1)}</div><p>The temple cannot ask for this itself: call the Executive Officer to confirm they are ready, then propose it. ${view.sole ? 'You then approve it here: you are the only Ministry officer.' : 'A different registry approver switches it on.'}</p>` +
      `<div class="path-act">${propose('Propose switching on', 'active', FUND_PROPOSE_REASON)}</div>`, 'propose');
  }
  const changeForm = view.canPropose && ministryCascade() ? moreDetails(form('/v1/funds/module/propose', 'funds-module-propose', hidden('temple', t.id) + select('state', 'Change to', next) +
    '<label>Reason <textarea name="reason" minlength="5" maxlength="250" required></textarea></label>', 'Propose the change'), r.module.state === 'active' ? 'Pause or close donations and hundi' : 'Change the module') : '';
  return wrap('Donations and hundi', r.module.state === 'not_requested' ? 'not switched on' : r.module.state === 'active' ? 'on' : e(stateWords[r.module.state] ?? r.module.state), eo + summary + changeForm, r.module.state);
}
export function ministryFundsPage(view: MinistryView, escalated: { temple: string; alerts: { id: string; source: { kind: string; ref: string }; amountMinor?: number; raisedAt: string; escalatedAt?: string; status: string }[] }[] = [], canAcknowledge = false, peopleFor: Record<string, People> = {}) {
  const rows = view.rows.map(r => {
    const change = r.pendingChange;
    return [`<span data-funds-row="${e(r.temple.id)}">${e(r.temple.name)}</span><br><small>${e(templeIdentifier(r.temple))} · ${e(r.temple.jurisdiction)}</small>`,
      `<span>${e(r.module.state.replace('_', ' '))}</span>${change ? ` · pending ${e(change.from)} → ${e(change.to)}` : ''}`,
      `${r.donations.count} · ${rupees(r.donations.totalMinor)}`, rupees(r.donations.reconciledMinor), rupees(r.donations.unremittedMinor), String(r.remittancesInReview),
      `${r.hundi.openings} · ${rupees(r.hundi.countedMinor)}`, rupees(r.hundi.remittedMinor), `${r.hundi.awaitingWitness} / ${r.hundi.openExceptions} / ${r.hundi.variances}`];
  });
  // Cards: temples that need this officer first, then the rest.
  const needs = (r: MinistryView['rows'][number]) => (r.pendingChange && view.canDecide && (r.pendingChange.proposedBy !== view.personId || view.sole)) || (!r.pendingChange && view.canPropose && r.module.state === 'not_requested');
  const ordered = [...view.rows.filter(needs), ...view.rows.filter(r => !needs(r))];
  const cards = ordered.map(r => ministryTempleCard(r, view, peopleFor[r.temple.id] ?? {})).join('');
  const alerts = escalated.some(t => t.alerts.length) ? `<ul class="links" data-ministry-alerts>${escalated.flatMap(t => t.alerts.map(a => `<li data-alert="${e(a.id)}">${e(t.temple)} · ${e(a.source.kind.replaceAll('_', ' '))} · ${e(a.source.ref)}${a.amountMinor !== undefined ? ' · ' + rupees(a.amountMinor) : ''} · escalated ${e(ist(a.escalatedAt ?? a.raisedAt))} · ${e(a.status)}` +
    (canAcknowledge && a.status === 'open' ? form('/v1/funds/alerts/acknowledge', 'alert-acknowledge', hidden('alert', a.id) + '<label>Note <input name="note" minlength="5" maxlength="300" required></label>', 'Acknowledge', true) : '') + '</li>')).join('')}</ul>` : '<p class="empty" data-ministry-alerts-empty>No escalated alerts.</p>';
  return drawer({ id: 'page-title', title: 'Donations and hundi', subtitle: 'Temples in your area', close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: (cards || '<p class="empty">No temples in your area.</p>') +
      `<div class="fund-list" id="fund-alerts"><h3>Alerts sent up from temples</h3><p><a href="/ministry/notices/funds" data-ministry-fund-notices-link>Your alert notices</a></p>${alerts}</div>` +
      moreDetails(`<p class="note">Totals per temple only: no donor details and no receipt rows. Switching on, pausing or closing needs one officer to propose and a different officer with the district to approve.</p>` +
        `<h4 id="fund-totals">All temples</h4>` + table({ caption: 'Fund collection by temple', head: ['Temple', 'Fund module', 'Donations', 'Banked', 'Not banked', 'Deposits with a difference', 'Hundi counted', 'Hundi banked', 'Waiting for witness / open problems / differences'],
          rows, numeric: [2, 3, 4, 5, 6, 7], empty: 'No temples in scope.', attrs: 'data-funds-oversight' }) +
        `<h4>Rules waiting for the department to confirm</h4><ul data-pending-confirmation>${view.pendingConfirmation.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>` +
        `<h4>Other decisions waiting outside MyPrayer</h4><ul data-pending-external>${view.pendingExternal.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>`, 'More details: all temples table, rules waiting for confirmation') });
}

// ---------------- Audit lineage ----------------
export function fundsLineagePage(institution: string, chainOk: boolean, trace: ReturnType<typeof traceFund> | null, ref: string) {
  const lookup = `<form class="filters filters-inline" method="get" action="${fundsLineageUrl}" role="search"><label>Donation receipt or hundi opening number <input name="ref" value="${e(ref)}" required maxlength="80" spellcheck="false"></label><button type="submit">Trace</button></form>`;
  const rows = (trace?.events ?? []).map((x: EvidenceEvent) => [String(x.seq), e(ist(x.at)), `<code>${e(x.action)}</code>`, x.outcome === 'allowed' ? chip('allowed', 'ok') : chip(x.outcome + (x.reason ? ': ' + x.reason : ''), 'danger'), e(x.actor), e(x.role ?? '')]);
  return drawer({ id: 'page-title', title: 'Funds lineage', subtitle: institution, close: '/audit', back: '/audit', backLabel: 'Audit evidence',
    body: lookup + `<p data-chain="${chainOk ? 'ok' : 'broken'}">${chainOk ? 'Chain verified.' : 'Chain verification failed.'}</p>` +
      (ref ? trace ? section(`Trail of ${trace.ref} (${trace.kind})`, table({ caption: 'Funds lineage', head: ['Seq', 'At', 'Action', 'Outcome', 'Actor', 'Role'], rows, empty: 'No events.', attrs: 'data-funds-trail' }))
        : '<p class="empty" data-funds-trail-empty>No donation receipt or hundi opening with that number in your scope.</p>' : '') });
}
export { pendingConfirmation };
